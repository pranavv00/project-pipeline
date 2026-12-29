# Going live

**Live setup, consent, external delivery and publication were not run for this guide.** This page describes Studio’s own configuration and checks. A recorded demo cannot establish provider acceptance or verify claims in a new script.

## What still blocks a live video

- Live review needs a second agent provider. The reviewer must run on a model from a different family than the writer and the packager. With no provider instances configured, a live review holds with `reviewer_unavailable`. Add instances and routes with `pnpm studio providers`. The comments at the end of `.env.example` show the commands. The writer must stay on an `anthropic` instance, the only kind that can search the web.
- With live agents, the reviewer reads the cited pages from the public web (`packages/workflows/src/review/pages.ts`). It reads HTML and plain text only. A PDF, a page over 3 MB or a page that does not answer within 15 seconds returns `Missing evidence for <url>` and holds as `reviewer_unsure`. With recorded agents it reads only the five recorded pages in `review/checks.ts`.
- The latest independent review of the current package and renders must pass in live mode with a live reviewer. Fixture agents give `reviewer_unavailable`. An operator sign-off cannot convert dry-run evidence. For a held migration-era or dry-run video, return to packaged if the inbox allows it. Run review again with live agents and live publishing configured. Recheck the scores before approving.
- Instagram needs an HTTPS URL its servers can fetch. Disk URLs and the Compose MinIO HTTP address do not meet that requirement. The separate Facebook discovery grant for research is not provided by Instagram publishing consent.
- The CLI day rehearsal and `pnpm studio edit` refuse live publishing. The worker can start a real day, including work already waiting for dispatch. Keep publishing paused while configuring it.

## Shared infrastructure

Use Postgres for shared access, Temporal for schedules and an object store accessible to the publisher. The local stack command starts Postgres, MinIO and Temporal. The copy command below ran only in a disposable checkout. Preserve an existing environment file.

```bash
pnpm stack:up
```

Exit 0.

```text
 Container studio-minio-1 Healthy
 Container studio-temporal-1 Healthy
 Container studio-postgres-1 Healthy
```

```bash
cp .env.example .env
```

Exit 0. No output.

The template selects local Postgres and MinIO. Check `DATABASE_URL`, `TEMPORAL_ADDRESS` and `TEMPORAL_NAMESPACE` before migration and startup. Use the same values on all hosts. Set `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` and `S3_BUCKET` together. Without all three connection fields the store defaults to disk. Changing the database does not change storage.

Set `DASHBOARD_PASSPHRASE` before starting with Postgres, a non-loopback listener or live mode. See [signing in](dashboard.md#start-and-sign-in) for host and session checks. Apply migrations and check the global publishing pause on the **target database** before starting a live worker. An embedded pause has no effect on Postgres.

## Token keys

Generate a fresh key privately. The output below is deliberately withheld. Never use a key copied from a manual.

```bash
openssl rand -base64 32
```

Exit 0. Random key omitted.

Use canonical base64 for exactly 32 random bytes in `VAULT_KEY`. The publisher seals tokens with AES-256-GCM bound to the account ID. Keep backups of the keys outside the repository.

For rotation, place the old key and any still-needed older keys in comma-separated `VAULT_PREVIOUS_KEYS`. Install the new active key on every process that constructs a publisher, including the dashboard. Restart them together. Earlier keys allow reads. New writes use the active key. Merely changing settings does not re-encrypt every stored token. Retain old keys until all dependent tokens and backups have been accounted for. There is no bulk rotation CLI. Reconnect accounts whose tokens can no longer be read.

## YouTube

1. Enable YouTube Data API v3 in the Google project. Configure a web OAuth client and register the dashboard address with path `/oauth/callback` exactly. Check consent, verification, upload audit and public visibility restrictions with the provider before using a real channel.
2. Set `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI` and a consistent `GOOGLE_PROJECT_ID` for shared quota accounting.
3. Studio requests `youtube.upload`, `youtube.readonly` and **`https://www.googleapis.com/auth/youtube.force-ssl`**. An already connected channel with the old two scopes must reconnect through Accounts and consent again to the same channel. Refreshing the old token does not grant the missing permission. Check the stored scopes and account health. A connection alone does not prove that the wider scope was granted.
4. Studio uploads privately, sets the verified cover and asks YouTube to change visibility only after a fresh check at the slot. That update needs the wider grant even with experiments off. If the worker stops, the private upload waits. Check for existing private media before acting on a failed send.

Only the winning title was reviewed. Title tests are refused. A YouTube cover test can compare two distinct covers from the three reviewed keys. The package and pair are checked again before a change. No experiment command appears in CLI help.

## Instagram

Use a professional account and configure Instagram Login with `META_APP_ID`, `META_APP_SECRET` and `META_REDIRECT_URI` using the same callback path. The publisher requests `instagram_business_basic` and `instagram_business_content_publish`. It prepares a container from a signed media URL, waits for processing and publishes at the slot. Reconnect a disconnected account on Accounts.

The Business Discovery and hashtag path needs its own Facebook authorization. The dashboard offers Google and Instagram publishing consent. Do not assume a connected Instagram account can read competitor data. With live publishing even fixture source mode can try the discovery reader for configured Instagram accounts. Omit those accounts and hashtags until the grant exists.

## Other settings

| Purpose | Variables and defaults |
| --- | --- |
| Publishing | `PUBLISH_MODE=dry_run`. Only exact `live` selects real adapters. This switch alone does not disable paid agents, external research, storage or Telegram. |
| Agents | `AGENT_MODE=fixture` or `live`. An `anthropic` instance uses `ANTHROPIC_API_KEY`. A signed-in CLI needs no key. OpenAI-compatible services use their own variables, listed in `.env.example`. `STUDIO_PROVIDERS_FILE` moves the instance list from `.studio/providers.json`. `pnpm studio providers doctor` shows which CLIs and keys it finds. |
| Sources | `SOURCES_MODE=fixture` or `live`. Replace demo IDs. Use `YOUTUBE_API_KEY`, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USER_AGENT`, `X_BEARER_TOKEN`, `GOOGLE_CSE_KEY` and `GOOGLE_CSE_ID` as applicable. `GOOGLE_NEWS_RSS_LICENSED` defaults to false. |
| Collectors | `COLLECTORS_ENABLED=false`. Research needs the master switch, live sources and the brand’s individual opt-ins. `WHISPER_MODEL` selects a local model. |
| Voice | `VOICE_PROVIDER=fake` plays tones. Other options are `say`, `elevenlabs` with `ELEVENLABS_API_KEY`, and `kokoro`, an open-source English voice that runs on this machine. Download its model with `pnpm test:voice`. `KOKORO_CACHE` moves it from `.studio/kokoro`. |
| Embeddings | `EMBEDDINGS_PROVIDER=fake` or `voyage` with `VOYAGE_API_KEY` |
| Alerts | `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` together enable external delivery, including from a dry-run worker. |
| Footage and podcasts | `WHISPER_MODEL` also names the speech model for your own clips. `STUDIO_MODEL_DIR` and `STUDIO_MODEL_URL` set where Your clip saves its download and where it gets it. `PODCAST_MODELS` moves the podcast editor’s models from `~/.cache/studio/podcast`. |
| Surface | `STUDIO_SURFACE=desktop` or `hosted`. The clip, shorts and podcast editors refuse to run on `hosted`. |
| Local paths | `STUDIO_EMBEDDED_DIR` and `STUDIO_OBJECT_DIR` set the shared CLI, worker and dashboard paths relative to the Studio root. `STUDIO_PODCAST_DIR`, `STUDIO_CLIP_DIR` and `STUDIO_SHORTS_DIR` set where the dashboard keeps podcast recordings, your own clips, long recordings and what is made from them. `REMOTION_BROWSER_EXECUTABLE` chooses the renderer browser. |
| Test connections | `STUDIO_TEST_DATABASE_URL` and `STUDIO_TEST_S3_ENDPOINT` belong to integration tests. |

Collector installation downloads a model, pinned wheels and browser binaries for Apple Silicon and CPython 3.15. It does not enable collection. X and LinkedIn use absolute paths in `X_BURNER_SESSION` and `LINKEDIN_BURNER_SESSION` to owner-only files outside the repository. Use separate disposable research accounts and profiles. Never supply a publishing session. Instagram reel collection stays disabled. Public video analysis keeps a format card and removes temporary media. Read the [collector notes](../../collectors/README.md) before opting in.

## First connection

Keep the switch paused. Set the modes explicitly, restart processes and sign in. Use Accounts to connect the intended channels. Verify mode, account, project, permissions and the worker heartbeat. Check the brand timezone, daily schedule and both slots. Review one package and its actual media. Resuming affects every brand and can release due work immediately. Inspect each destination and the confirmation check after the later of acceptance and slot plus 15 minutes. Do not retry an ambiguous send without reconciliation.
