Implemented the research expansion, preserving the unfinished work. Changes are uncommitted in the working tree.

**Verification passed.** `pnpm check` completed with 74 test files passed, 856 tests passed and 30 expected failures. The offline demo read 57 items across 11 sources, approved four topics and watched zero videos.

## What was built

| File | Changes |
|---|---|
| `packages/core/src/brand.ts` | Added queries, X account and list IDs, LinkedIn feeds, Google topics and Trends region, Instagram hashtags, cleared media IDs, paging and daily watch budget. |
| `packages/agents/src/scout/types.ts` | Extended the source interface with provenance tiers, recorded/live origin, response headers and temporary media references. |
| `scout/breaker.ts`, `http.ts`, `quota.ts` | Added daily request accounting, provider reset handling, immediate auth cooldown, partial-page preservation and rolling hashtag reservations. |
| `scout/sources/feeds.ts` | Added X search and timelines, Google Search, News RSS, Trends RSS and publisher-syndicated LinkedIn content. |
| `scout/sources/instagram.ts` | Added Business Discovery pagination, hashtag lookup, top/recent media and explicitly cleared owned-video discovery. |
| `scout/sources/youtube.ts`, `reddit.ts`, `rss.ts` | Added search and pagination, cursor handling and response validation. |
| `scout/scout.ts`, `watching.ts` | Added engagement-based ranking, watch selection, daily reservations and separate watched counts. |
| `packages/agents/src/watch/index.ts` | Added temporary video processing, FFmpeg frame extraction, local Whisper support, structured format cards and transcript-overlap rejection. |
| `packages/workflows/src/research/` | Added the publisher-vault-backed Graph reader, analyst format references, extended reports and an integration test. |
| `packages/workflows/src/runtime.ts` | Connected live and recorded adapters and the new fixture recordings. |
| `packages/db/migrations/0013_research.sql` | Extended poll records and quota accounting. Added the `research_daily` view and request-window state. |
| `packages/agents/fixtures/http/wide/` | Added synthetic provider-shaped responses and corresponding offline fit recordings, without modifying existing fixtures. |
| `packages/agents/test/scout-wide.test.ts` | Added adapter, quota, breaker, watch, cleanup, originality and scale tests. |
| `apps/cli/src/commands/research.ts`, `.env.example` | Added per-source reporting, tier totals and credential configuration. |

No collectors were installed or implemented. Publishing defaults remain unchanged.

## Credentials, pricing and capacity

Documentation checked on **21 December 2026**.

| Source | Credentials and access | Cost and limits |
|---|---|---|
| X | Approved developer app, `X_BEARER_TOKEN`, prepaid API credits | [Official pricing](https://docs.x.com/x-api/getting-started/pricing) lists $0.005 per post read. The reference product's 32 posts/day would cost approximately $0.16/day or $4.80 per 30 days. The implemented 50-request daily ceiling permits up to 5,000 returned posts, approximately $25/day before applicable deduplication. |
| LinkedIn | `linkedinFeeds` containing company-published RSS or Atom feeds that link to public LinkedIn posts or articles | No platform API subscription for this route. Coverage depends entirely on publisher syndication. The [official Posts API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) requires authorised access for organisation content. It does not provide unrestricted public-post search. |
| Google Search | Existing Programmable Search customer, `GOOGLE_CSE_KEY` and `GOOGLE_CSE_ID` | [Official pricing](https://developers.google.com/custom-search/v1/overview) gives 100 free queries daily, then $5 per 1,000 queries. The implementation caps usage at 100/day. Google has closed registration to new customers and schedules discontinuation for 1 January 2027. |
| Google News | Separate permission covering Studio's use, then `GOOGLE_NEWS_RSS_LICENSED=true` | The [public feed](https://news.google.com/rss/search?q=technology) explicitly restricts use to personal, noncommercial readers. Live access defaults to disabled. I found no published commercial licence price. |
| Google Trends | `googleTrendsRegion`, e.g. `IN` | Uses the official [Trending Now RSS export](https://support.google.com/trends/answer/3076011?hl=en-IN). No API subscription required. The broader [Trends API](https://developers.google.com/search/apis/trends) remains restricted to approved alpha participants. |
| Instagram | Meta app credentials, vault encryption key, an active connected professional account, Facebook discovery OAuth grant, `instagram_basic`, `instagram_manage_insights`, `pages_read_engagement`, and Instagram Public Content Access approval | No published per-request price. Actual throughput depends on Meta's app and user limits. |
| YouTube | `YOUTUBE_API_KEY`, plus the matching Google project ID for shared quota accounting | [Current quota documentation](https://developers.google.com/youtube/data/determine_quota_cost) gives 100 search requests/day and 10,000 general units/day. No per-request charge within quota. |
| Reddit | Approved application, `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET`, `REDDIT_USER_AGENT` | [Reddit's Data API rules](https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki) specify 100 queries/minute per eligible OAuth client, averaged over ten minutes. Commercial access requires approval. I found no applicable public commercial price. |
| Watching | FFmpeg, FFprobe, `/opt/homebrew/bin/whisper-cli`, optional local `WHISPER_MODEL`, existing live agent credentials | Local extraction and transcription have no API charge. Vision analysis incurs the configured agent's token charges. Actual costs require live usage measurements. |

### Instagram capacity

Meta documents a maximum of 30 unique hashtags per rolling seven-day period and up to 50 results per hashtag page. Repeating an existing hashtag does not extend its original seven-day window.

With two pages each of top and recent media:

- 30 hashtag lookups.
- 120 media-page requests.
- Up to **6,000 returned media records** in 150 requests.

Alternatively, 45 tracked accounts at two full pages each can return **4,500 records in 90 requests**. The new offline scale test exercised that exact case.

Studio conservatively limits Graph requests to 200/hour and 4,800/day per connected account. The arithmetic ceiling at 50 results per request is 240,000 records/day before lookup overhead.

**That is not a guaranteed Instagram allowance.** Meta's [rate-limit documentation](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/) says the 200-times-users formula is app-level and individual user-token limits are undisclosed. Results also include images, duplicates and potentially unavailable videos.

[Business Discovery](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery/) and [Hashtag Search](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/hashtag-search/) documentation informed the cursor and weekly-budget implementation.

### YouTube capacity

For four tracked channels, one search query and two pages per search, the configured approach uses up to:

- 10 search calls.
- One channel lookup.
- Eight upload-playlist page requests.
- Up to 18 video-detail requests.
- Two chart requests.

That is **10 of 100 daily search calls and up to 29 of 10,000 general units**.

YouTube's [search API](https://developers.google.com/youtube/data/reference/rest/v3/search/list) uses a short-duration filter. The adapter further limits search-only candidates to 180 seconds. Duration alone cannot establish that a video is a vertical Short.

## Watching and originality

The watch budget defaults to 20 per brand per day.

Only explicitly cleared owned Instagram videos with an official media URL are eligible. Public discovery and hashtag results do not automatically confer permission to download footage.

The watcher:

1. Reserves a daily slot before fetching.
2. Downloads to a private temporary directory.
3. Checks duration and extracts frames and scene-change measurements.
4. Runs local Whisper when available.
5. Reduces speech to categorical cues and pacing measurements.
6. Produces a validated structural format card.
7. Deletes temporary media, frames, audio and transcript on success or failure.

The transcript never enters the agent prompt. Format cards reject overlaps exceeding five consecutive transcript words. The analyst can use a card as a structural reference for another topic.

The writer isolation test passed.

## Contracts and limitations

- Migration **0013** adds poll origin, tier, duplicate counts, watched counts, watch reservations and format cards.
- Source tiers support `official`, `licensed` and `collector`.
- The existing shared candidate enum lives outside the assigned files. I preserved that boundary by using namespaced feed candidate IDs for the five new providers. Their breakers, poll records and CLI counts are separate. The shared candidate schema still represents them internally as feed items.
- I limited agent fit evaluation to 80 candidates per large poll to control agent expenditure. All observations still enter scoring.
- The new provider fixtures are synthetic. No paid credentials or live account permissions were available for end-to-end verification.
- Real FFmpeg processing was tested. Whisper transcription was exercised with a simulated CLI response and missing-executable handling. I did not verify transcription quality against a trained local model.
- No official interface can guarantee that an account will never be suspended. Provider approval, permitted use, retention obligations and actual limits still require operator verification.
- During isolated demo verification, pnpm rewrote generated dependency links. I restored the local links, verified zero temporary-directory references remained, and reran the focused tests successfully. The tracked lockfile is unchanged.

## Test results

```text
pnpm typecheck
  All packages passed

VITEST_MAX_WORKERS=1 pnpm check
  Test Files  74 passed (74)
       Tests  856 passed | 30 expected fail (886)
    Duration  111.07s

== ci passed
```

Post-restoration verification:

```text
Test Files  3 passed (3)
     Tests  11 passed (11)
```

Test suites ran serially. The reset test that initially failed passed on its isolated rerun. The demo recording regression was corrected and verified.

I did not run the separate Docker, Temporal-server or headless-render suites.

## Offline demo output

`pnpm studio research --brand demo`

```text
Research for demo, 2026-12-21

Sources
  youtube_channel  10 read (10 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.762Z
  youtube_chart    2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.723Z
  rss              20 read (20 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.734Z
  reddit           2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.747Z
  hackernews       10 read (10 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.749Z
  instagram        2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.740Z
  x                4 read (4 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.760Z
  google           2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.753Z
  google_news      2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | licensed | recorded | last success 2026-12-20T22:58:45.756Z
  google_trends    1 read (1 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.743Z
  linkedin         2 read (2 new, 0 refreshed), 0 duplicate, 0 watched | official | recorded | last success 2026-12-20T22:58:45.757Z
  official total  55 read, 0 watched
  licensed total  2 read, 0 watched
  1 repeats and duplicates dropped

Topics the editor-in-chief approved: 4

1. India’s rules for app stores explained
   APPROVED BY THE EDITOR, WAITING FOR YOU
   Angle: Walk a team shipping on Friday through one requirement, from the effective date to the checkbox on its release checklist.
   Why: Lead tonight with the decision facing Indian publishers. Confirm the store, scope and start date in the official notice before telling teams to change a build.
   Seen as: "New rules for app stores in India" (reddit)
   https://www.reddit.com/r/technology/comments/demo0/
   Signals: score 100/100, fit 10.0/10
   Brief (news-in-24-hours, about 57 s)
     Hook: Freeze a release just before upload. Does Friday’s build fall under the new rule?
     Beats: hook > rundown > why it matters > sign-off
     Title pattern: India’s app review checklist + 2 more | Tech in 24
     Thumbnail: An Indian storefront selector above a release button. Circle the effective date on a calendar.
     Why it works: A rule change lands differently when a build is already waiting for review. That deadline gives a product team a reason to watch tonight.
     Our gap: Take one release through the official notice. Identify the affected store, the first applicable submission and the exact step an engineer owns.

2. Testing Hindi support in open speech models
   APPROVED BY THE EDITOR, WAITING FOR YOU
   Angle: Compare Hindi and mixed Hindi-English voice notes, scoring the six-digit PIN separately from the sentence.
   Why: Averages can hide the one error that sends a parcel across town. Commission the paired recordings and publish the counts alongside the model version.
   Seen as: "Open speech models add Hindi support" (reddit)
   https://www.reddit.com/r/artificial/comments/demo1/
   Signals: score 100/100, fit 10.0/10
   Brief (explainer-with-charts, about 112 s)
     Hook: Say a delivery address in Hindi with an English street name. Would the parcel reach the right PIN code?
     Beats: hook > context > the numbers > what it means > sign-off
     Title pattern: Why Hindi dictation needs a PIN code test, in 2 charts
     Thumbnail: A waveform above two delivery pins. Highlight the one digit that moved.
     Why it works: A familiar voice note gives everyone a way to judge a model. A single wrong digit can matter more than several missing filler words.
     Our gap: Test whether the transcript preserves a PIN code when the speaker switches languages mid-address. Report the sample size and keep the conclusion specific to that test.

3. India’s satellite internet launch and network coverage
   APPROVED BY THE EDITOR, WAITING FOR YOU
   Angle: Try one PIN code outside a fibre footprint and show what a household can book today, including any upfront kit price in rupees.
   Why: The tracked video drew 9.7 lakh views, well above its channel’s norm. Capture a dated availability result before the evening slot and label any waitlist clearly.
   Seen as: "India launches a satellite internet network" (youtube_channel)
   https://www.youtube.com/watch?v=fixture0000
   Signals: score 100/100, outlier 165.7x, fit 10.0/10
   Brief (news-in-24-hours, about 60 s)
     Hook: Open on a blinking PIN code field. Can you book satellite internet here yet?
     Beats: hook > rundown > why it matters > sign-off
     Title pattern: Can you order satellite broadband? + 2 more | Tech in 24
     Thumbnail: A dish facing a map of India, with one PIN code box and a question mark.
     Why it works: The tracked upload drew 9.7 lakh views. The useful question behind the launch is whether a household can actually book a connection.
     Our gap: Check one address against the operator’s coverage tool and distinguish an installation appointment from a place on a waiting list.

4. TypeScript’s Content Mapper and the misplaced error underline
   APPROVED BY THE EDITOR, WAITING FOR YOU
   Angle: Follow a single type error from generated code back to the template a developer can edit.
   Why: This is a tooling change viewers can test in one file. Reproduce the diagnostic on a named compiler and plugin build before showing the comparison.
   Seen as: "TypeScript's new Content Mapper API is a big deal" (hackernews)
   https://colinhacks.com/essays/typescript-content-mappers
   Signals: score 95/100, fit 9.5/10
   Brief (news-in-24-hours, about 54 s)
     Hook: Put a type error on line three, then open the file the developer actually wrote. Where did the underline go?
     Beats: hook > rundown > why it matters > sign-off
     Title pattern: Where should TypeScript underline this? + 2 more | Tech in 24
     Thumbnail: Two stacked code panes with a red squiggle and an arrow back to the original line.
     Why it works: An editor pointing at the wrong line needs no API lecture. The 117 comments suggest developers have questions about the practical effect.
     Our gap: Use a tiny template and its generated code to check where a diagnostic lands. Label the exact tool versions and whether the feature is experimental.

Rejected: 6
  - Block Anthropic traffic from your websites: The crawler debate drew 517 comments, but the link alone gives us no measured effect on readers. Revisit with a test log that separates automated fetches from human visits.
  - Is Anthropic restricting AI research for safety — or to ‘kneecap’ its competitors?: The report raises a question about Anthropic’s motives without identifying an affected experiment in the excerpt. Get the eligibility terms and one reproducible example before covering it.
  - Mistral 5 Architecture Notes: The Mistral notes are already three days old. Bring this back with a fresh memory measurement on a GPU a small team can rent.
  - 3FS: High Performance Distributed Filesystem: A repository link gives us no basis for comparing 3FS across workloads. Wait for results that specify request size, concurrency and cluster hardware.
  - Luxir: Open-source, Full-text, vector and faceted search with analytics engine: Luxir has just four comments on the submission and no comparative results here. Reconsider when a catalogue test shows a search it handles better than an existing stack.
  - Smaller language models learn to read charts: The post names neither a checkpoint nor an accuracy result. Get a model card and paired chart examples before claiming smaller models can read the axes reliably.

4 topics are waiting for your approval before anything is made.
```

A second invocation correctly returned the saved result without polling again.