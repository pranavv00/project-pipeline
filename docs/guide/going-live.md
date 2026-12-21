# Going live

What we must create and set, in order, to connect real YouTube and Instagram accounts and publish for real.
None of this has ever been run. The live adapters, OAuth flows, token refresh, live agents and live sources are tested only against stubbed HTTP. Expect the first live run to find problems; do it with one pilot brand, the kill switch on, and a video we are happy to see public.

## What is blocking today, before any setup

Read these first. Each one stops a live post even with every key in place.

1. **No real topic reaches `reviewed`.** Offline, every real topic stops at packaging (see [troubleshooting](troubleshooting.md#unable-to-build-a-valid-package)). With `AGENT_MODE=live` the packager would be a real agent, but that has never been called.
2. **Live publishing needs live agents.** With `PUBLISH_MODE=live` and `AGENT_MODE=fixture`, every review is held `reviewer_unavailable` "Live publishing requires an independent live review." (`packages/workflows/src/review/activities.ts`). That hold can never be approved.
3. **The reviewer cannot read real sources.** It reads cited pages through `offlineSources`, which knows only `https://kestrel.example/release`. Nothing passes a real page reader, so any real script is held `reviewer_unsure` "Missing evidence for <url>". This needs code before going live.
4. **Instagram needs public HTTPS media URLs.** Reels are created from a URL. The publisher refuses any URL that is not `https:` and holds the post with `preflight`. Local disk gives `file://`; the compose MinIO gives `http://localhost:9000`. We need S3-compatible storage reachable from the internet over HTTPS.
5. **`run-day` refuses live mode**, and nothing schedules research or production. In live mode a day is: `research`, `approve`, `produce`, `review`, `approve`, then the worker publishes every `reviewed` video. That means Postgres and `pnpm worker` must be running.
6. **Instagram research breaks in live mode.** With `PUBLISH_MODE=live`, the Instagram research source switches to Business Discovery whatever `SOURCES_MODE` says, and nothing in the product connects the Facebook grant it needs. For any brand that lists `instagramAccounts`, that source fails ("Connect the brand's Instagram account for Business Discovery") and its circuit breaker opens. Other sources carry on. Remove the brand's `instagramAccounts` until this is built.

## Order of work

### 1. Postgres, storage and the worker

```bash
pnpm stack:up            # Postgres, MinIO, Temporal; waits until healthy
cp .env.example .env
pnpm db:migrate
pnpm worker              # leave running
```

Check: `pnpm studio kill-switch status` works without `DATABASE_URL=` and the Temporal UI at http://localhost:8233 lists the schedules `studio-publishing`, `studio-account-health` and `studio-learning`. The Controller screen shows a publisher heartbeat under a minute old. (We did not run the worker for this guide.)

Then point `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` at storage that serves HTTPS publicly (blocker 4). All three of endpoint, key id and secret must be set or the code silently uses local disk.

**Turn the kill switch on now** and leave it on until step 7: `pnpm studio kill-switch on`.

### 2. VAULT_KEY

```bash
openssl rand -base64 32
```

Put the output in `.env` as `VAULT_KEY=`. It must be the canonical base64 of exactly 32 bytes; anything else fails with `VAULT_KEY must be 32 bytes encoded as base64` when the live publisher starts, and the dashboard shows "missing: VAULT_KEY (32 random bytes, base64)" instead of a Connect button.

Tokens are sealed with AES-256-GCM, bound to the account id. **Back the key up outside the repo.** If it changes, every stored token becomes unreadable and each account is paused as an auth failure. The code can rotate keys (`previousKeys` and `rotate()` in the publisher), but nothing in the CLI, worker or dashboard exposes that, so in practice changing the key means reconnecting every account.

The key is read by the dashboard (to connect accounts), the worker and the CLI (when they first publish). `.env.example` says only the publisher process reads it; that is out of date.

### 3. Google Cloud project for YouTube

1. Create a Google Cloud project. Enable **YouTube Data API v3**.
2. Configure the OAuth consent screen. While the app is in "Testing", refresh tokens expire after 7 days, so the account will pause weekly. Move it to "In production" (Google may require verification for the YouTube scopes).
3. Request the **YouTube API compliance audit**. Until the project is audited, uploads from projects created after 28 July 2020 are locked private. Our uploads are private with `publishAt`, so an unaudited project will never go public, and the 15-minute confirmation will hold every YouTube post as `unconfirmed`.
4. Create an **OAuth client**, type Web application. Add the authorised redirect URI exactly: `http://127.0.0.1:<dashboard port>/oauth/callback` (the dashboard only listens on 127.0.0.1; whether Google accepts this for a production app we have not checked).
5. Put in `.env`:
   - `GOOGLE_OAUTH_CLIENT_ID`
   - `GOOGLE_OAUTH_CLIENT_SECRET`
   - `GOOGLE_OAUTH_REDIRECT_URI` (the same URI, path must be exactly `/oauth/callback`)
   - `GOOGLE_PROJECT_ID` (optional; only names the quota bucket in `quota_ledger`, default `default`. Set one value per Google project.)

Scopes requested: `youtube.upload` and `youtube.readonly`, with offline access and forced consent. Default quota: 100 `videos.insert` calls a day, and 10,000 units for everything else (thumbnail 50, lists 1), reset at midnight Pacific. These match Google's quota page as of today; the limits are hard-coded in `packages/workflows/src/publishing/publisher.ts`.

Check: on the Accounts screen in live mode the YouTube row shows **Connect via Google**, not a list of missing settings.

### 4. Meta app for Instagram

1. The pilot Instagram account must be a **professional** account (Business or Creator).
2. Create a Meta app and add the **Instagram** product, "API setup with Instagram login". Under "Set up Instagram business login", add the OAuth redirect URI `http(s)://<host>/oauth/callback` exactly. Meta may require HTTPS here; our dashboard only serves plain HTTP on 127.0.0.1, so this may need a tunnel or proxy. Not tested.
3. Add the pilot account as a tester or owned account (Standard Access covers accounts we own or manage).
4. Put in `.env`:
   - `META_APP_ID`: **the Instagram App ID** from App Dashboard > Instagram > API setup with Instagram login > Business login settings. Not the top-level Meta App ID. Meta's docs say the Instagram Login endpoints take the Instagram app ID and secret; the variable name suggests the other one.
   - `META_APP_SECRET`: the Instagram app secret from the same page.
   - `META_REDIRECT_URI`: the same URI, path `/oauth/callback`.

Scopes requested: `instagram_business_basic`, `instagram_business_content_publish`. The short token is exchanged for a 60-day token, refreshed after 30 days or when under 12 hours remain. An expired Instagram token cannot be refreshed; the account pauses and must be reconnected.

The same three variables are also used for the Facebook Login grant that Business Discovery research would need. That grant is not wired (blocker 6), and if it were, it would need the Meta app's own id and secret, not the Instagram ones. Fixing this means separate variables.

Check: the Instagram row shows **Connect via Instagram**.

### 5. Live agents and sources

- `AGENT_MODE=live` and `ANTHROPIC_API_KEY`. Model `claude-opus-5-5`, fixed in code. Up to $2 and 5 minutes per attempt, 3 attempts per call. Make one cheap call first: `pnpm studio research --brand demo --day <a new day>` with live agents and fixture sources. Never run.
- `SOURCES_MODE=live`, with:
  - `YOUTUBE_API_KEY` (tracked channels and the most-popular chart; without it both YouTube sources are skipped silently);
  - `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USER_AGENT` (all three, or Reddit returns nothing; none of them is in `.env.example`);
  - RSS and Hacker News need nothing.
- Replace the demo brand's fixture channel ids and Instagram accounts with real ones (see [brands.md](brands.md)).
- Optional: `VOICE_PROVIDER=elevenlabs` with `ELEVENLABS_API_KEY` (model `eleven_multilingual_v2`, voice from the brand profile's `voice.voiceId`), or `VOICE_PROVIDER=say` for the macOS voice. `EMBEDDINGS_PROVIDER=voyage` with `VOYAGE_API_KEY` (model `voyage-4-lite`; a missing key stops every command at startup).

### 6. Switch to live and connect

1. Set `PUBLISH_MODE=live` in `.env`. Exactly `live`: no quotes, no spaces. Any other value stops every command at startup with `Invalid option: expected one of "dry_run"|"live"`.
2. Restart the dashboard and the worker.
3. Accounts screen: **Connect via Google** for the brand, consent, come back to `/accounts?result=connected`. Then **Connect via Instagram**.
4. Check: `pnpm studio accounts` shows each account `live  active`, a token age of 0d and a last health check. The outcome `taken` means the channel is already on another brand; `different` means the brand already has another channel.

Dry-run and live accounts are separate rows. Dry-run publications and metrics never count as live.

### 7. First live post

1. Kill switch still on. Run one video by hand to `reviewed` with live agents.
2. The worker books slots and, at the slot, holds the publications with `paused`. Check on Today that both are booked for the right times.
3. `pnpm studio kill-switch off`. Watch Today and `pnpm studio inbox`. 15 minutes after the slot each post should be confirmed public.
4. If anything is held, see [operating.md](operating.md#when-a-post-is-held). An `unknown` hold means look at the channel before anything else.

## Every environment variable

Checked against the code (`packages/core/src/config.ts` and every direct `process.env` read) and `.env.example`.

| Variable | Default | Read by | In `.env.example` |
| --- | --- | --- | --- |
| `PUBLISH_MODE` | `dry_run` | all; publisher re-checks the raw value | yes |
| `AGENT_MODE` | `fixture` | all | yes |
| `SOURCES_MODE` | `fixture` | CLI, worker, dashboard | yes |
| `DATABASE_URL` | unset = embedded `.studio/pglite` | all | yes (set to the compose Postgres) |
| `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | unset = local disk `.studio/objects` | all | yes |
| `S3_REGION` | `us-east-1` | all | yes |
| `S3_BUCKET` | `studio` | all | yes |
| `TEMPORAL_ADDRESS` | `localhost:7233` | worker | yes |
| `TEMPORAL_NAMESPACE` | `default` | worker | yes |
| `VAULT_KEY` | none | publisher (CLI, worker), dashboard | yes |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | none | publisher, dashboard | yes |
| `GOOGLE_OAUTH_REDIRECT_URI` | none (dashboard requires it) | publisher, dashboard | **no** |
| `GOOGLE_PROJECT_ID` | `default` | publisher (quota bucket name) | **no** |
| `META_APP_ID`, `META_APP_SECRET` | none | publisher, dashboard | yes |
| `META_REDIRECT_URI` | none (dashboard requires it) | publisher, dashboard | **no** |
| `ANTHROPIC_API_KEY` | none | agent runner, live only | yes |
| `YOUTUBE_API_KEY` | none | YouTube research sources | yes |
| `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USER_AGENT` | none | Reddit research source | **no** |
| `VOICE_PROVIDER` | `fake` (`fake`, `say`, `elevenlabs`) | production | yes (does not mention `say`) |
| `ELEVENLABS_API_KEY` | none | ElevenLabs voice | yes |
| `EMBEDDINGS_PROVIDER` | `fake` (`fake`, `voyage`) | scout | yes |
| `VOYAGE_API_KEY` | none | Voyage embeddings | yes |
| `STUDIO_EMBEDDED_DIR` | `.studio/pglite` | dashboard only | no |
| `STUDIO_OBJECT_DIR` | `.studio/objects` | dashboard media previews only | no |
| `REMOTION_BROWSER_EXECUTABLE` | cached headless shell, then installed Chrome | renderer, thumbnails | no |
| `STUDIO_TEST_DATABASE_URL`, `STUDIO_TEST_S3_ENDPOINT` | none | tests only (`test:pg`, `test:stack`) | no |
| `PEXELS_API_KEY` | | **nothing reads it** | yes |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | | **nothing reads them**; alerts are only stored in the `alerts` table | yes |

Mismatches found:

- `.env.example` lacks `GOOGLE_OAUTH_REDIRECT_URI` and `META_REDIRECT_URI`, which the dashboard requires to connect any account, although a comment in `apps/dashboard/src/oauth.ts` says the three must be kept in step. It also lacks `GOOGLE_PROJECT_ID` and the three Reddit variables.
- `.env.example` lists `PEXELS_API_KEY`, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, which no code reads. There is no stock footage provider and no alert sender.
- `.env.example` says only the publisher process reads `VAULT_KEY`; the dashboard reads it too.
- `META_APP_ID` and `META_APP_SECRET` must hold the Instagram app's id and secret for Instagram Login, but the same values are reused for the Facebook Login client.
- `VOICE_PROVIDER` is trimmed by the config but read raw by the ElevenLabs voice, which refuses to run unless it is exactly `elevenlabs`. `VOICE_PROVIDER="elevenlabs "` selects ElevenLabs and then fails with `Set VOICE_PROVIDER=elevenlabs to enable live speech`.

## What has never been tested live

Everything on this page. Specifically: Google and Meta consent and token exchange; YouTube resumable upload, thumbnail, `publishAt`, the channel search after a timeout, the public check; Instagram container, polling, publish, the publishing-limit read, the public check; token refresh for both; the 6-hourly health check against real accounts; stats reads for metrics; the Claude Agent SDK runner; live YouTube, Reddit, RSS and Hacker News polling; ElevenLabs; Voyage; S3 outside local MinIO; the worker against a real stack in live mode.
