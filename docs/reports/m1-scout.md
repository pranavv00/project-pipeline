**Scout is implemented and verified on both database drivers.** All changes are in the working tree, uncommitted for the lead to merge.

### Verification

| Check | Result |
|---|---|
| `pnpm ci` | Passed clean installation |
| `pnpm run ci` | Passed lint, typecheck and 89 tests |
| `pnpm test:pg` | Passed all 89 tests against localhost Postgres |
| Demo fixture replay | 46 items read, one repeat rejected, 45 ranked |

The installed pnpm treats `pnpm ci` as a clean install, so I also ran the repository's CI script explicitly.

### Files built

| File | Implementation |
|---|---|
| `packages/db/migrations/0002_scout.sql` | Daily reads, persistent breakers, view history and candidate metadata. |
| `packages/db/src/candidates.ts` | Candidate upserts, scores, verdicts, counters, historical baselines, nearest topics and race-safe topic locks. |
| `packages/db/src/index.ts` | Exports the new queries. |
| `scout/http.ts` | Timeout-bound fetch and strict offline URL replay. |
| `scout/sources/youtube.ts` | Tracked uploads and regional most-popular charts. Batched requests, no search calls. |
| `scout/sources/rss.ts` | RSS 2.0 and Atom parsing. |
| `scout/sources/reddit.ts` | Official OAuth application authentication and hot listings. |
| `scout/sources/hackernews.ts` | Top story IDs and individual story retrieval. |
| `scout/sources/instagram.ts` | Injected Business Discovery reader. No Meta requests or account tokens. |
| `scout/sources/index.ts` | Live and fixture source factories. |
| `scout/breaker.ts` | Persistent three-failure breaker, 15-minute cooldown and exclusive trial call. |
| `scout/scoring.ts` | Outlier, velocity, novelty and weighted scoring with missing signals excluded. |
| `scout/embeddings.ts` | Deterministic offline embeddings and Voyage live embeddings. |
| `scout/scout.ts`, `scout/index.ts` | Concurrent polling, persistence, scoring, repeat rejection and ranked reports. |
| `packages/agents/fixtures/http/` | Recorded Hacker News, TechCrunch and Verge responses, synthetic authenticated sources, URL manifest and README. |
| `scout.test.ts`, `scout-scoring.test.ts`, `candidates.test.ts` | Twelve new tests covering the requested robustness cases and scoring behavior. |

### Contracts and schema

All existing Scout contracts and `packages/core` remain unchanged. Added `PostClient` extending `HttpClient` for Reddit OAuth and Voyage requests.

Migration `0002_scout.sql` adds three tables — `scout_reads`, `scout_breakers`, `view_history` — and three candidate columns — `author_id`, `duration_sec`, `outlier_method`.

Implementation choices:

- Daily counters count distinct items in the brand's timezone.
- Near-repeat threshold is cosine distance `0.2`.
- Scoring weights are 35% outlier, 20% velocity, 30% fit and 15% novelty.
- Cold-start estimates use square-root growth, with the method stored alongside the score.

### Official API checks

| Documentation verified | Finding |
|---|---|
| [YouTube channels.list](https://developers.google.com/youtube/v3/docs/channels/list), [channels resource](https://developers.google.com/youtube/v3/docs/channels) | Upload playlist IDs come from `contentDetails.relatedPlaylists.uploads`. Channel IDs can be batched. |
| [playlistItems.list](https://developers.google.com/youtube/v3/docs/playlistItems/list), [playlistItems resource](https://developers.google.com/youtube/v3/docs/playlistItems) | Video IDs are available directly in `contentDetails.videoId`. Maximum 50 results per page. |
| [videos.list](https://developers.google.com/youtube/v3/docs/videos/list), [videos resource](https://developers.google.com/youtube/v3/docs/videos) | Statistics arrive as strings. Chart filters use `regionCode` and `videoCategoryId`. |
| [YouTube quota costs](https://developers.google.com/youtube/v3/determine_quota_cost), [Google API keys](https://cloud.google.com/docs/authentication/api-keys-use) | All three list methods cost one unit. API keys can travel in the request header. |
| [RSS specification](https://www.rssboard.org/rss-specification), [Atom RFC 4287](https://www.rfc-editor.org/rfc/rfc4287) | Atom links use attributes, and feed dates and identifiers require different handling. |
| [Hacker News API](https://github.com/HackerNews/API) | Top stories returns IDs. Individual stories supply scores and `descendants` comment counts. |
| [Reddit API](https://www.reddit.com/dev/api/#GET_hot), [OAuth](https://github.com/reddit-archive/reddit/wiki/OAuth2), [JSON fields](https://github.com/reddit-archive/reddit/wiki/JSON), [Data API requirements](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki) | Registered OAuth access and a descriptive User-Agent are required. `raw_json=1` avoids legacy escaping. |
| [Instagram Business Discovery](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery/) | Media comes through nested field expansion. Authentication remains with the injected publisher adapter. |
| [Voyage embeddings API](https://docs.voyageai.com/reference/embeddings-api), [model guide](https://docs.voyageai.com/docs/embeddings) | `voyage-4-lite` supports 1024-dimensional output. Selected it to match the existing `VOYAGE_API_KEY` setting. |

### Remaining verification

Authenticated live YouTube, Reddit, Instagram and Voyage calls were not exercised because credentials are unavailable. Their offline paths are covered. Hacker News and both public feeds were recorded from live endpoints.

The agent runner, editor decisions and CLI integration remain with their respective workers and the lead. No protected files were changed.