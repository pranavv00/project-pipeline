# G3 collectors: verification log

Work log (times are local IST, 2026-12-21; UTC is still 2026-12-20 for the first entries).

## 04:48 Start
- Read the briefs, collectors/README.md, the collector, watch, worker and CLI code. Base commit ebcb2e8.
- `collectors status` showed instagram and video last result "invalid response" with 24-hour cooldowns.

## 04:49 Root cause of every sandbox failure
- `collectors/worker.py` did not even import: lines `from datetime import time` / `import threadingzone`
  (a corrupted `from datetime import timezone`). Every job crashed before running, printed no JSON,
  and the TS side reported "invalid response". The import also shadowed the `time` module.
- Fixed the import. Run by hand, the video job then failed with yt-dlp "Requested format is not available".

## 04:50 YouTube without a JS runtime
- With JS runtimes disabled (kept disabled on purpose), YouTube now serves only separate DASH
  video and audio streams (visionOS client), no combined MP4. Changed the format selector to
  H.264 video ≤1280 + AAC audio, merged locally by FFmpeg (`ffmpeg_location` set explicitly
  because the worker PATH is /usr/bin:/bin). Per-format size cap 64 MB.
- One video job = 5 HTTPS requests (page, player API, m3u8, video, audio), 3–6 s apart.
- Error reporting: the worker now maps exceptions to fixed categories (format unavailable,
  restricted video, not found, network error, ...) or the Python class name, never remote text;
  a non-zero exit reports its exit code; unparseable output reports "worker printed no result".

## 04:51 Cooldowns cleared, demo brand enabled
- Cleared `research_windows.retry_at` for collector:instagram and collector:video; status files removed.
  (`quota_ledger` is append-only, so the two sandbox attempts still count against today's budget.)
- Demo brand: `profile.collectors = {"instagram": true, "video": true}`.

## 04:52 First real `collectors test`
- video: 1 watched, but the format card was all "unknown" (offline analyst). To fix.
- instagram: "login or challenge".

## 04:53 Instagram, what it really returns
- False positive found: the worker scanned the 850 KB public profile HTML for `/accounts/login/`,
  which every public Instagram page links to. Now only redirects and JSON bodies are scanned.
- After that fix, logged out, for nasa and natgeo (one attempt each, 60 s apart):
  `GET /<account>/` 200 HTML, `GET /` 200 HTML, then
  `POST /graphql/query` **401** `{"message":"Please wait a few minutes before you try again.","require_login":true,...}`.
  So instaloader's logged-out profile/reels query hits a login wall today.

## 04:54–05:01 Format cards and YouTube media
- Offline analyst returned all-"unknown" cards. Built a deterministic structural reading
  (`packages/agents/src/watch/structure.ts`) from measurements: Whisper segment timing (CSV,
  timing only), FFmpeg/PySceneDetect cut times, per-frame faces and text boxes from Apple's
  on-device Vision framework (`collectors/frame-signals.swift`, compiled to
  `.studio/collectors/bin/frame-signals`). Cards carry `reading`, `refine` and numeric `signals`.
  Without a live model the structural reading is the card (a recorded fixture would describe some
  other clip); with a live model the reading is passed to the analyst to confirm or correct.
- Picked three current shorts with a flat listing (3 entries per channel tab, 5 s apart):
  MKBHD E-LHnS-93Do, CNBC 3i9-lTXrmro, BBC News 8xdeoWuR0IU.
- First real CLI attempt on E-LHnS-93Do: "host denied". Manual worker runs then got HTTP 403 from
  googlevideo.com on the media request three times, then succeeded (206, ranged) on the fourth.
  The 403 looks intermittent on signed CDN URLs. Changes: 480p cap (frames are analysed at 360 px),
  size filter under 10 MB, default ranged requests instead of one unranged request, and a 403 from a
  media CDN now reports "media refused" (ordinary breaker failure) instead of a 24-hour site block.
