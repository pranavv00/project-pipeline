# M4 publisher handoff

**The live adapters have never been run against the real APIs.** All platform tests use fake channels or an injected HTTP stub. No account was connected and no content was sent externally.

## Integration

- Call `prepareDelivery(videoId, input)` **before storing and reviewing** the package artifact. Its default variant must contain the resulting `DeliveryPackage`. It has title, description, tags, caption, thumbnailKey, styleVersion and renders. Each of renders.youtube and renders.instagram has an aspect and the matching artifact ID. Render variants are the aspect strings and the content is core's RenderedVideo. Use immutable object keys for the reviewed bytes. The two destinations can share a render.
- The helper adds a visible, deterministic reference to each description or caption for exact recovery after a lost response. Live work without the reference is refused. The latest matching review must be a pass. An operator sign-off is a pass by reviewer `operator` against that same package. The service checks both render IDs again before dispatch. No core contract changed.
- Use `createPublisher({ db, clock, store, project })`. Pass one stable project identifier per Google API project. The default is a single shared project. Override uploads, units and posts for different allocations. Dry runs use disk storage and never initialize a vault or HTTP adapter. Use an isolated database for simulations. Dry and live work cannot reuse one video/platform row.
- Use `schedule(videoId)`, then run `tick()` at least once per minute. The tick writes a mode-specific heartbeat. It checks freshness 30 minutes ahead, starts YouTube then, prepares Reels five minutes ahead, publishes Reels at or after the slot, and confirms both 15 minutes after the later of acceptance and slot. `publish(key)` attempts just the due dispatch. `move(key, date?)` selects a free configured slot. `pull(videoId)` cancels both before dispatch. A slot search covers up to 366 days ahead. A kill switch cannot recall a scheduled upload already accepted by YouTube.
- Call `checkHealth(accountId)` every six hours. `stats(accountId, postId)` reads metrics. `discovery(accountId)` returns the function to hand to the scout. Health uses saved grant scopes, provider calls and a local project ledger. Account pauses require operator resolution. Use `accounts.mode`, `publications.mode`, confirmed rows, the brand's timezone, profile and autonomy mode, and `system_flags.publisher_heartbeat:<mode>` for dashboard records.
- The operator must opt into exact `PUBLISH_MODE=live`. Set VAULT_KEY to canonical base64 of 32 random bytes outside the database. Pass prior keys in previousKeys during rotation and call `rotate(accountId)` before retiring them. Clients are keyed by youtube, instagram and optionally discovery. Each has clientId, clientSecret and redirectUri. Only inject a trusted HTTP client that never logs requests, URLs, headers or bodies.
- For an operator-initiated connection use `ensureAccount(db, brandId, platform, "live")`, then `consent(provider, client, state)`. The dashboard should generate and consume a one-use state bound to the operator, provider and account. Pass the returned state and the stored state to `connect(accountId, code, state, expectedState)`. For the optional Facebook discovery grant pass the linked Instagram professional node ID as a fifth argument. It is a different grant from Instagram Login. Renew the Facebook grant separately on expiry or after reconnecting Instagram.
- A stale claim or unknown outcome allows channel lookup only. An inconclusive lookup remains held and raises an alert. Lookup covers the most recent uploads playlist page or Instagram media page. A YouTube session can resume once after a channel search and a positive incomplete-session response. Thumbnail errors after acceptance alert separately. A confirmed post may settle the video beside a held peer. A global pause stays resumable.

## Files

| Path | Work |
| --- | --- |
| packages/publisher/package.json | Source export and workspace dependencies |
| packages/publisher/tsconfig.json | Shared strict TypeScript settings for source and tests |
| pnpm-lock.yaml | New workspace importer only |
| packages/publisher/src/index.ts | Composition, mode gate, workflow and dashboard entry points |
| packages/publisher/src/contracts.ts | Delivery schema, reconciliation reference, review binding and channel interfaces |
| packages/publisher/src/vault.ts | Consent, exchange, account identity, AES-256-GCM envelope authenticated against account ID, key rotation and token refresh |
| packages/publisher/src/http.ts | Injected transport, runtime mode check, blocked redirects, sanitized errors and response parsing |
| packages/publisher/src/live.ts | YouTube and Instagram uploads, lookup, confirmation, quota, health, stats and discovery |
| packages/publisher/src/fake.ts | Independent in-memory post histories, fault scripts and processing polls |
| packages/publisher/src/budget.ts | Project buckets and rolling account reservations against actual spend |
| packages/publisher/src/scheduler.ts | Zoned wall times, allocation, priority displacement, move and pull |
| packages/publisher/src/service.ts | Claims, gates, FFmpeg preflight, recovery, alerts, health and settlement events |
| packages/publisher/src/simulation.ts | Isolated demo database, real MP4 fixture, reviewed arrivals and post counts |
| packages/publisher/test/publisher.test.ts | Scheduling, duplicate delivery, safety gates, faults, health and both simulations |
| packages/publisher/test/live.test.ts | Stubbed OAuth, vault, error hygiene, Reels, resumable upload and discovery |
| packages/db/migrations/0006_publisher.sql | Adds accounts.mode and publications.mode, slot_reason, weekday, style_version, package_id, render_id, container_id, check_at, project. Guards publication identity and ownership, blocks ledger updates and deletes, seeds the kill switch without overriding it |
| packages/db/src/accounts.ts | Safe account metadata, placeholders and deduplicated incident alerts |
| packages/db/src/publications.ts | Queue transaction shared with applyVideoEvent, reads and compare-and-set claim |
| packages/db/src/quota.ts | Spend receipts and per-window sums. videos.insert uses the separate uploads counter |
| packages/db/src/flags.ts | Kill switch and mode-specific heartbeat |
| packages/db/src/index.ts | Exports the four new modules |
| packages/db/test/publisher.test.ts | Ownership, quota windows, append-only receipts and fail-closed flags |
| packages/publisher/README.md | Integration notes, verification and sources |

## Official references checked

| Reference | Finding |
| --- | --- |
| [YouTube quota calculator](https://developers.google.com/youtube/v3/determine_quota_cost) | Pacific midnight reset. Separate default 100 upload calls and 100 searches per day. Other methods share 10,000 units. Thumbnail 50, video, channel and playlist-item lists 1 each. |
| [videos.insert](https://developers.google.com/youtube/v3/docs/videos/insert) | One dedicated upload unit per call. The upload scope permits insertion. Include snippet and status in part. Category may use the default. |
| [Video resource](https://developers.google.com/youtube/v3/docs/videos) | Set privacyStatus private and publishAt on a never-public video. Past times publish immediately. |
| [Revision history](https://developers.google.com/youtube/data/revision_history?hl=en) | Unverified projects created after July 28, 2020 have uploads locked private until audited. |
| [Resumable upload](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol) | POST metadata, PUT bytes to Location, probe with empty PUT, use the returned Range on 308. |
| [thumbnails.set](https://developers.google.com/youtube/v3/docs/thumbnails/set) | Media upload with videoId and upload scope. |
| [videos.list](https://developers.google.com/youtube/v3/docs/videos/list) | Read status, snippet and statistics by video ID. |
| [channels.list](https://developers.google.com/youtube/v3/docs/channels/list) | mine with readonly scope identifies the channel and its uploads playlist. |
| [playlistItems.list](https://developers.google.com/youtube/v3/docs/playlistItems/list) | The playlist query supports up to 50 items per page, including snippet and resource IDs. |
| [YouTube errors](https://developers.google.com/youtube/v3/docs/errors) | Both quota and rate failures can be 403. Inspect the reason. |
| [Google OAuth](https://developers.google.com/identity/protocols/oauth2) | External testing projects get seven-day refresh tokens for these scopes. The basic-profile exception does not apply. |
| [Web server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) | Offline consent, authorization code exchange and refresh at the token endpoint. |
| [Instagram Business Login](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/business-login/) | Code exchange returns short credentials and grants. Exchange for 60 days. Refresh an unexpired token at least 24 hours old with ig_refresh_token. The service refreshes at 30 days or near expiry. |
| [Instagram getting started](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-instagram-login/get-started/) | Resolve the professional user_id using me, read that user's media edge. |
| [Content publishing](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing) | Create a container, check status and POST creation_id to media_publish. The reference describes 50 posts in a moving day. |
| [Media creation](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) | REELS accepts video_url, caption and cover_url. Containers expire at 24 hours. Creation limit is 400 per rolling day. |
| [Container](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-container) | IN_PROGRESS waits, FINISHED permits publication, PUBLISHED requires reconciliation, ERROR and EXPIRED stop. |
| [Publishing limit](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/) | quota_usage and config.quota_total over quota_duration of 86,400 seconds. Field table and response use config, while the example request says rate_limit_settings. The adapter uses config and checks before each post. No universal 100-post limit assumed. |
| [Instagram media](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/) | Caption, permalink, timestamp, comments, likes and Reels views. The owner-visible permalink and timestamp are the confirmation signal. The reference did not establish an unrestricted, logged-out visibility flag or a separate exact public-time field. |
| [Business Discovery](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/) | Facebook Login is required. Expand business_discovery.username and media. Permissions are instagram_basic, instagram_manage_insights and pages_read_engagement. Business Manager role grants may also require an ads permission, which the default flow does not request. |
| [Facebook Login](https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow/) | Consent dialog, scopes, state and code exchange for the optional discovery grant. |
| [Facebook long-lived access](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived/) | The Facebook exchange uses fb_exchange_token. |
| [Instagram errors](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes/) | Publishing-limit failures include code 9 and subcode 2207042. |
| [Graph throttling](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/) | App, user, page and custom throttles include codes 4, 17, 32 and 613. |

Some Meta references returned errors through the search reader. I checked their official Markdown endpoints directly. The [IGUser reference](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/) and [limit edge](https://developers.facebook.com/docs/graph-api/reference/shadow-ig-user/content_publishing_limit/) also confirmed the Graph fields and edge. I could not independently retrieve a usable [general Graph error table](https://developers.facebook.com/documentation/graph-api/guides/error-handling/) for every OAuth error variant.

## Simulation and limitations

From the repository root with FFmpeg and ffprobe available, run the following command.

```sh
node --import tsx --input-type=module -e "import {simulate} from './packages/publisher/src/index.ts'; console.log(await simulate()); console.log(await simulate(true))"
```

| Run | Platform | Expected | Made | Confirmed | Held | Unaccounted misses | Doubles |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Clean | YouTube | 14 | 14 | 14 | 0 | 0 | 0 |
| Clean | Instagram | 14 | 14 | 14 | 0 | 0 | 0 |
| Faults | YouTube | 14 | 14 | 14 | 0 | 0 | 0 |
| Faults | Instagram | 14 | 10 | 10 | 4 | 0 | 0 |

The fault run injects a successful timeout, an absent timeout, a quota move, three days of Instagram auth downtime, a day under the kill switch and duplicated ticks. It drains the displaced YouTube slot on day 15 after 14 arrivals. Instagram has one unresolved timeout, one auth hold and two paused-account holds. These four posts were never sent successfully. Held outcomes are counted separately from unexplained misses.

Temporal timers, dashboard callbacks and the studio simulate CLI remain with the lead. Real account permissions, audit status, live quotas, strikes or restrictions, public media reachability, thumbnail eligibility and external consumption of Google project quota were not tested. The local ledger knows only recorded spend. The design PDF's optional YouTube playlist assignment and separate pre-publication processing loop are outside the requested upload and thumbnail flow. Processing status is checked at confirmation. The service cannot establish end-to-end exactly-once delivery on a remote API after an inconclusive response. It preserves the hold for investigation instead of submitting a duplicate.

## Verification

Both `pnpm check` and `pnpm test:pg` passed all 408 tests in 32 files. The former also passed lint and workspace typechecking. The latter used throwaway databases on localhost:5432. No test contacted Google or Meta.
