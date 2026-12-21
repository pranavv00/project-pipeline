"""One job per process. Stdout is a single JSON document, never third-party logs."""
import asyncio
import contextlib
import json
import os
import random
import re
import resource
import sys
import time
import threading
from datetime import timezone
from itertools import islice
from pathlib import Path
from urllib.parse import urlsplit

# https://docs.python.org/3/library/resource.html
resource.setrlimit(resource.RLIMIT_FSIZE, (128 << 20,) * 2)
resource.setrlimit(resource.RLIMIT_CPU, (90, 90))
if sys.platform == "linux":
    resource.setrlimit(resource.RLIMIT_AS, (2 << 30,) * 2)

def check_memory():
    # Darwin reports peak RSS in bytes and does not enforce RLIMIT_AS.
    while True:
        if resource.getrusage(resource.RUSAGE_SELF).ru_maxrss > 2 << 30:
            os._exit(6)
        time.sleep(0.25)


if sys.platform == "darwin":
    threading.Thread(target=check_memory, daemon=True).start()

job = json.load(sys.stdin)
kind = job["kind"]
target = job["target"]
requests_left = 10
challenge = re.compile(r'challenge_required|checkpoint_required|login_required|"require_login"\s*:\s*true|feedback_required|please wait a few minutes|confirm you.re not a bot|captcha required|/accounts/login/|/checkpoint/', re.I)


class Stop(BaseException):
    """Do not let a library catch a block and issue another request."""


def before(url, domains):
    global requests_left
    parts = urlsplit(str(url))
    host = parts.hostname or ""
    if (parts.scheme != "https" or parts.port not in (None, 443)
            or not any(host == d or host.endswith("." + d) for d in domains)):
        trace("denied", parts.scheme, host)
        raise Stop("host denied")
    if challenge.search(str(url)):
        raise Stop("login or challenge")
    requests_left -= 1
    if requests_left < 0:
        raise Stop("request cap")
    time.sleep(random.uniform(3, 6))


def trace(*parts):
    # Stderr is discarded by Studio; this only helps a person running the worker by hand.
    print("[collector]", *parts, file=sys.stderr)


def check(status, body):
    if status in (401, 403, 429, 999):
        trace("blocked with HTTP", status)
        raise Stop("HTTP " + str(status))
    match = challenge.search(body)
    if match:
        trace("challenge marker", repr(match.group(0)), "with HTTP", status)
        raise Stop("login or challenge")


# https://instaloader.github.io/module/structures.html
def instagram():
    import instaloader as ig
    import requests
    send = requests.adapters.HTTPAdapter.send

    def guarded(self, request, **kwargs):
        before(request.url, ["instagram.com"])
        response = send(self, request, **kwargs)
        trace(request.method, urlsplit(request.url).path, response.status_code,
              response.headers.get("content-type", ""), len(response.content),
              response.text if response.status_code >= 400 and len(response.content) < 400 else "")
        # Every public HTML page links to /accounts/login/, so only redirects and API
        # (JSON) bodies can signal a login wall or challenge.
        json_body = "json" in response.headers.get("content-type", "")
        check(response.status_code, response.headers.get("location", "")
              + (response.text if json_body else ""))
        return response

    requests.adapters.HTTPAdapter.send = guarded
    ctx = ig.Instaloader(quiet=True, max_connection_attempts=1, request_timeout=15,
                         iphone_support=False).context
    if target.startswith("#"):
        posts = ig.Hashtag.from_name(ctx, target[1:]).get_posts_resumable()
    else:
        posts = ig.Profile.from_username(ctx, target).get_reels()
    rows = []
    for post in islice(posts, 5):
        if not post.is_video or (target.startswith("#") and post._node.get("product_type") != "clips"):
            continue
        likes, comments = post.likes, post.comments
        stats = dict(likes=likes, comments=comments, points=likes + comments)
        with contextlib.suppress(KeyError):
            views = post.video_view_count
            if views is not None:
                stats["views"] = views
        rows.append(dict(source="instagram", sourceItemId=str(post.mediaid),
                         url=f"https://www.instagram.com/reel/{post.shortcode}/",
                         title=(post.caption or "Instagram reel")[:512],
                         authorId=str(post.owner_id), stats=stats,
                         publishedAt=post.date_utc.isoformat() + "Z"))
    return rows


# https://github.com/vladkens/twscrape/tree/v0.21.1#usage
async def twitter():
    import httpx
    from twscrape import API
    send = httpx.AsyncHTTPTransport.handle_async_request

    async def guarded(self, request):
        before(request.url, ["x.com", "abs.twimg.com"])
        if request.url.host != "x.com" and not request.url.host.endswith(".x.com"):
            for key in ["cookie", "authorization", "x-csrf-token"]:
                request.headers.pop(key, None)
        response = await send(self, request)
        check(response.status_code, response.headers.get("location", ""))
        if response.status_code >= 300:
            raise Stop("login or challenge")
        await response.aread()
        check(response.status_code, response.text)
        if "application/json" in response.headers.get("content-type", "") and re.search(
                r'"code"\s*:\s*(32|64|88|89|179|215|226|326)\b', response.text):
            raise Stop("login or challenge")
        if response.headers.get("x-rate-limit-remaining") == "0":
            raise Stop("HTTP 429")
        return response

    httpx.AsyncHTTPTransport.handle_async_request = guarded
    session = json.loads(Path(job["session"]).read_text())
    if set(session) != {"auth_token", "ct0"} or not all(isinstance(v, str) and v for v in session.values()):
        raise Stop("invalid burner file")
    cookies = {k: session[k] for k in ("auth_token", "ct0")}
    api = API("research.db", raise_when_no_account=True)
    await api.pool.add_account_cookies("burner", json.dumps(cookies))
    stream = (api.user_tweets(int(target[1:]), limit=5) if target.startswith("@")
              else api.search(target, limit=5))
    rows = []
    async for t in stream:
        stats = dict(likes=t.likeCount, comments=t.replyCount,
                     points=t.likeCount + t.replyCount + t.quoteCount + t.retweetCount)
        if t.viewCount is not None:
            stats["views"] = t.viewCount
        rows.append(dict(source="rss", sourceItemId=f"x:{t.id}", title=t.rawContent[:512],
                         url=f"https://x.com/i/web/status/{t.id}", authorId=str(t.user.id),
                         publishedAt=t.date.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                         stats=stats))
        if len(rows) == 5:
            break
    return rows


# https://github.com/yt-dlp/yt-dlp/blob/2026.12.12/README.md#embedding-yt-dlp
def video():
    import yt_dlp
    import requests
    from yt_dlp.networking.exceptions import HTTPError

    class Logger:
        def debug(self, msg):
            pass

        def warning(self, msg):
            print(msg, file=sys.stderr)
            if re.search(r"login required|sign in|challenge|not a bot|captcha|HTTP Error (401|403|429)", msg, re.I):
                raise Stop("login or challenge")

        error = warning

    domains = ["youtube.com", "youtu.be", "googlevideo.com", "ytimg.com", "youtubei.googleapis.com",
               "instagram.com", "cdninstagram.com", "fbcdn.net", "x.com", "twitter.com",
               "twimg.com", "linkedin.com", "licdn.com"]
    media_hosts = ["googlevideo.com", "cdninstagram.com", "fbcdn.net", "video.twimg.com", "licdn.com"]
    send = requests.adapters.HTTPAdapter.send

    def guarded(self, request, **kwargs):
        before(request.url, domains)
        response = send(self, request, **kwargs)
        query = dict(p.split("=", 1) for p in (urlsplit(request.url).query or "").split("&") if "=" in p)
        trace(request.method, urlsplit(request.url).hostname, response.status_code,
              "itag=" + query.get("itag", "-"), "range=" + request.headers.get("Range", query.get("range", "-")))
        host = urlsplit(request.url).hostname or ""
        # A media CDN occasionally refuses a signed URL. That is not a block of the site,
        # so the ledger applies a shorter cooldown and stops this batch.
        if response.status_code == 403 and any(host.endswith(d) for d in media_hosts):
            raise Stop("media refused")
        check(response.status_code, response.headers.get("location", ""))
        return response

    requests.adapters.HTTPAdapter.send = guarded

    class Downloader(yt_dlp.YoutubeDL):
        def urlopen(self, req):
            url = req if isinstance(req, str) else req.url
            if urlsplit(url).scheme != "https":
                raise Stop("host denied")
            try:
                return super().urlopen(req)
            except HTTPError as error:
                check(error.status, "")
                raise

    ffmpeg = next((p for p in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg") if os.access(p, os.X_OK)), None)

    def short(info, *, incomplete):
        if not incomplete and not 0 < (info.get("duration") or 0) <= 180:
            raise Stop("duration unavailable or over cap")

    opts = dict(logger=Logger(), quiet=True, noprogress=True, cachedir=False, noplaylist=True,
                retries=0, fragment_retries=0, extractor_retries=0, socket_timeout=15,
                js_runtimes={}, remote_components=set(), enable_file_urls=False,
                # Without a JS runtime YouTube serves only separate DASH streams, so merge
                # an H.264 video stream with an AAC audio stream locally with FFmpeg.
                # Frames are analysed at 360 px wide, so 480p is plenty. YouTube refuses single
                # unranged requests for DASH files over about 10 MB, hence the size filter.
                format="bv*[ext=mp4][protocol=https][vcodec^=avc1][height<=854][filesize<?10M]"
                "+ba[ext=m4a][protocol=https][filesize<?10M]"
                "/best[protocol=https][ext=mp4][height<=1280]/best[protocol=https][ext=mp4]",
                merge_output_format="mp4", ffmpeg_location=ffmpeg,
                max_filesize=64 << 20, match_filter=short, outtmpl="clip.mp4",
                fixup="never", allowed_extractors=["Youtube", "Instagram", "Twitter", "LinkedIn"])
    with Downloader(opts) as downloader:
        # Use only the transport whose redirects are guarded above.
        director = downloader._request_director
        director.handlers = {"Requests": director.handlers["Requests"]}
        downloader.extract_info(target)
    return Path("clip.mp4").stat().st_size


# Fixed categories only: the remote message itself never leaves the worker.
reasons = [
    (r"not a bot|captcha|challenge|checkpoint", "login or challenge"),
    (r"login required|log in|sign in|rate-limit reached|cookies", "login or challenge"),
    (r"HTTP Error 429|Too Many Requests", "HTTP 429"),
    (r"HTTP Error 403", "HTTP 403"),
    (r"HTTP Error 401", "HTTP 401"),
    (r"Requested format is not available", "format unavailable"),
    (r"private|members.only|age.restricted|confirm your age", "restricted video"),
    (r"not available in your country|geo.restrict", "geo restricted"),
    (r"Video unavailable|removed|does not exist|404", "not found"),
    (r"No video formats found|There is no video", "no video in post"),
    (r"timed out|Connection|resolve", "network error"),
    (r"File is larger than max-filesize", "over size cap"),
]


def describe(exc):
    text = str(exc)
    for pattern, reason in reasons:
        if re.search(pattern, text, re.I):
            return reason
    return type(exc).__name__


def run():
    if kind == "instagram":
        raise Stop("login or challenge")  # Logged-out reels returned HTTP 401 require_login.
    if kind == "x":
        return asyncio.run(twitter())
    if kind == "scenes":
        # https://www.scenedetect.com/docs/latest/api.html
        from scenedetect import detect, ContentDetector
        # Cut times in seconds: the start of every scene after the first.
        return [round(scene[0].get_seconds(), 2) for scene in detect(target, ContentDetector())[1:]]
    if kind == "video":
        return video()
    raise Stop("invalid job")


with contextlib.redirect_stdout(sys.stderr):
    try:
        result = {"value": run()}
    except Stop as exc:
        result = {"error": str(exc)}
    except Exception as exc:
        result = {"error": describe(exc)}
print(json.dumps(result))
