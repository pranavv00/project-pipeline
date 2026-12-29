# How Studio works

A video is one row in `videos` that moves through 12 states. Stages are designed for replay, and one orchestration function per workflow calls them in order, either in-process (the CLI) or inside Temporal (the worker).
This page follows a video Studio writes itself. [Footage](footage.md) and [films](films.md) use the same states with their own steps.
Read this when something stops and you need to know which stage owns it, what it read, what it wrote and why it gave up.

## The 12 states

```
candidate → approved → scripted → planned → rendered → packaged → reviewed → scheduled → published → measured
                                                                                         (plus failed, needs_human)
```

| State | Means | Moved on by | Event |
| --- | --- | --- | --- |
| `candidate` | An idea the scout shortlisted | Editor-in-chief or operator approves | `topic_approved` |
| `approved` | Topic accepted, no script yet | Writer saves a script | `script_written` |
| `scripted` | Script saved | Scene planner saves a plan | `scenes_planned` |
| `planned` | Scene plan saved | Render plus frame check pass (`render_completed`), or the frame check fails and the planner goes again (`visual_check_failed`, back to `scripted`) | |
| `rendered` | Both MP4s exist | Packager saves a package | `package_built` |
| `packaged` | Title, description, tags, thumbnails saved | Reviewer records a review (`review_recorded`, stays `packaged`), then passes (`review_passed`) or sends back (`review_sent_back`) | |
| `reviewed` | A passing review of this exact package is on file | Scheduler books a slot | `slot_assigned` |
| `scheduled` | Publications booked per platform | At least one post confirmed public and the rest settled (`publish_confirmed`), or pulled back (`unscheduled`) | |
| `published` | Live on at least one platform | 7-day metrics collected for every confirmed post | `metrics_collected` |
| `measured` | Finished | Terminal | |
| `failed` | Rejected by the editor or operator, or an error no retry will fix | Terminal; the reason is kept | `rejected`, `failed` |
| `needs_human` | Held for us. Remembers `held_from` and a `hold_reason` | Operator: `approve`, `release --to`, `reject` | `escalated`, `human_released` |

Rules, all in `packages/core/src/video-state.ts`:

- Any active state (`candidate` to `scheduled`) can be escalated to `needs_human` with a reason, or rejected or failed to `failed`.
- A send-back puts the video in the state the blamed stage consumes: editor-in-chief to `candidate`, writer to `approved`, scene planner to `scripted`, producer to `planned`, packager to `rendered`. At most 3 send-backs (`MAX_REWORKS`); the fourth failure holds it as `review_exhausted`.
- A held video may be released to the state it was held at (run the stage again), any earlier active state, past the topic gate (`approved`, only when held at `candidate`), or past the review gate (`reviewed`, only when held at `packaged` and an independent review of the current package passed).
- An unsure review never opens the review gate. Run the review again, send the video back or reject it.
- Going back to any state before `packaged` clears the review on file. A release resets the send-back count to 0.

Only `applyVideoEvent` in `packages/db/src/video-state.ts` writes a state. It asks `transition` first and sets a transaction flag; a database trigger (`videos_state_guard`, migration 0008) refuses any change to `state`, `held_from`, `hold_reason`, `rework_count`, `review_on_file` or `cleared_package_id` made without that flag, even by hand in `psql`. Every change is appended to `video_events` (append-only) with an actor, a detail and an idempotency key, so applying the same event twice does nothing.

## Stages

Each row: what the stage reads, what it writes, and what happens when it fails. File paths are under `packages/`.

### 1. Scout

- Code: `workflows/src/research/activities.ts` (`scout`), `agents/src/scout/`.
- Reads: the brand's sources from its profile (YouTube tracked channels and the most-popular chart, RSS feeds, subreddits, Hacker News, Instagram Business Discovery), past topics.
- Does: polls sources concurrently with a default 10 s timeout and per-source overrides, including 180 s for live adapters; embeds titles; scores each item with weights outlier 35, velocity 20, fit 30, novelty 15. Outlier is views divided by the channel's median at the same age. Items within cosine distance 0.2 of an earlier topic are dropped as repeats.
- Writes: `candidates`, `scout_reads`, `scout_polls` (one row per poll, which the Autopilot screen shows), `view_history`; opens a `videos` row in `candidate` for the top `dailyTopics.max × 2` ideas.
- Fails: each source has its own circuit breaker (`scout_breakers`): 3 failures in a row open it for 15 minutes, then one trial poll. One source failing never stops the others. If the fit-rating agent fails, ranking continues without fit. A paused brand is skipped.

### 2. Analyst

- Code: `agents/src/roles/format-brief.ts`.
- Reads: one shortlisted item's title, description and signals. No transcript text.
- Writes: a `brief` artifact (hook, beats, length, title pattern, thumbnail idea, why it works, our gap) and the video's style.
- Fails: a brief that copies the source's wording is retried. A brief that still fails drops that idea (`rejected`). Over budget stops the whole day's research and raises an alert `research_stopped`.

### 3. Editor-in-chief

- Code: `agents/src/roles/decide-topics.ts`, `workflows/src/research/activities.ts` (`admitIdea`).
- Reads: the shortlist with briefs, topics from the last 30 days, active lessons, how many were approved today.
- Code rules no agent answer can override: banned topics are rejected; the keyword check forces `sensitive`; approvals are capped at `dailyTopics.max` minus those already approved today.
- Then for each approved idea: reject if it repeats a past topic; take a `topic_locks` lock for the freshness window (if another brand holds it, reject); set `priority` and `freshness_deadline`; then
  - sensitive topic: hold `sensitive_topic`;
  - brand on `approve_all`: hold `awaiting_approval`;
  - otherwise: `topic_approved`.
- Writes: a `ruling` artifact per idea. A retried editor activity returns the saved ruling and spends nothing more.
- Fails: if the editor cannot answer, ideas stay as candidates and an alert is raised.

Research is recorded in `research_runs`, one per brand per day. A second run the same day returns the stored result and polls nothing.

### 4. Writer

- Code: `agents/src/roles/write-script.ts`, `workflows/src/production/activities.ts`.
- Reads: topic, angle, brief, the brand profile and notes, the lead URL.
- Writes: a `script` artifact: lines with beats, and claims each with a source URL. Web research tools are read-only.
- Fails: a sensitive topic is held `sensitive_topic` until you release that hold. Your release counts as the yes, so the writer then goes ahead. If the review later sends the video back to the writer, it asks again. Invalid output is retried; after 3 attempts the video is held `stage_failed`.
- Offline production stops before rendering if no writer recording matches. Only simulations and specific tests opt into rehearsal scripts.

### 5. Scene planner

- Code: `agents/src/roles/plan-scenes.ts`, schema in `core/src/scene.ts`.
- Reads: the script and the style. It is shown only the style's components.
- When you release a held video with a note, the writer, the scene planner and the frame check get that note as an instruction. What a review said is passed as data.
- Writes: a `scene_plan` artifact. `validateScenePlan` checks every component is in the style, props pass their schema, every script line is covered once in order, no component appears more than twice in a row, and one `end_card` is last if the style allows it.

### 6. Producer

- Code: `workflows/src/production/activities.ts`, `media/`, `render/src/driver/`.
- Voice: `VOICE_PROVIDER` (`fake`, `say`, `elevenlabs` or `kokoro`), after the brand's pronunciation dictionary and numbers written out in words (lakh and crore handled). Writes `voice` and `captions` artifacts. Voice lines are cached in object storage. Kokoro is an open-source model that runs on this machine and speaks English only.
- Music: always synthesised in-house by the score engine (`media/src/music`), mixed under the voice and normalised to -14 LUFS.
- Render: Remotion renders each scene for each aspect in a child process. Finished scenes are cached in `.studio/scenes/` by a hash of their inputs, so a rerun skips them. A short’s scenes stay there after it renders, so a repair draws only the scenes that changed. A film’s scenes are deleted once it passes its frame check. A return straight to `planned` keeps the plan, so it draws every scene again. A scene no render has used for 7 days is deleted at the start of the next render. Each step has a 180 s limit; a hung renderer is killed. Clips are joined, muxed and preflighted (9:16 for Instagram Reels and YouTube Shorts, 16:9 for YouTube long), and dimensions and duration are checked.
- Writes: `render` artifacts (one per aspect, with the stills per scene in `meta`), the MP4s and stills in object storage.
- Frame check: the `vision_check` role looks at one still per scene, at most 960 px on the long side with live agents. Problems send the video back to `scripted` for a new plan; after two repairs it is held `stage_failed` ("Frame check failed after two repairs"). Writes `frame_check` artifacts.
- A persistent production error holds the video at `stage_failed`. The detail keeps the underlying error, and names the object store or the database when one of them cannot be reached. Agent budget exhaustion gives `budget_exceeded`.

### 7. Packager

- Code: `agents/src/roles/package-video.ts`, `workflows/src/review/activities.ts` (`buildPackage`).
- Reads: the script, and the reviewer’s reason when the last package for the same renders was sent back.
- Writes: three `thumbnail` artifacts (Remotion stills, stored at `<videoId>/covers/<i>-<sha>.png`) and a `package` artifact: title chosen from the scored variants, description with the sources, tags, hashtags, caption, and both render ids. `prepareDelivery` appends a `[ref <hash>]` marker to the YouTube description and Instagram caption, used to find a post after a lost response.
- Checks cover numbers, URLs, clickbait, tags and hashtags. Figures in Devanagari digits are checked too. The brand name is allowed as a label.
- An offline package can be built from the script if the packager has no answer. The CLI labels this fallback. Invalid packages can still stop at `stage_failed`. Budget exhaustion holds and flags the video.

### 8. Reviewer (the controller)

- Code: `agents/src/roles/review-video.ts`, `workflows/src/review/`.
- Sees only: one frame per scene (up to 40, spread evenly), captions, the text drawn on screen, the package (the winning title and all three cover images with their text) and the cited source pages. Not the script's history, not the brief.
- Source pages: with live agents, `review/pages.ts` fetches each cited page from the public web. It reads HTML and plain text up to 3 MB, and refuses private addresses. It cannot read PDFs. With recorded agents, only the five pages in `review/checks.ts` exist. A long page is cut to the parts that bear on its claims before the reviewer sees it. The code checks read up to the first 200,000 characters.
- Scores six checks from 1 to 5 with a reason each: facts, originality, policy, brand fit, quality, sameness. A check passes at 4 or more. Code then cross-checks the facts against the source pages and media quality (`review/checks.ts`).
- Routing: any score under 4 sends the video to the stage that owns the check: facts and script originality to the writer, visual originality to the scene planner, policy to the packager, brand fit to the editor-in-chief, quality to the producer, sameness to the scene planner. The earliest owning stage wins.
- Holds: not confident: `reviewer_unsure`; sensitive, including words that appear only on screen: `sensitive_topic`; send-backs used up: `review_exhausted`; pass on `approve_all`, or pass of a flagged video on `approve_flagged`: `awaiting_approval`. Otherwise `review_passed`.
- The stored review names the model that gave the accepted answer.
- Fails: unavailable agent: `reviewer_unavailable`; invalid output: `reviewer_unsure`; a cited page that cannot be read: `reviewer_unsure` "Missing evidence for <url>" before the agent is called; over budget: `budget_exceeded`. With `PUBLISH_MODE=live` and recorded agents: `reviewer_unavailable` "Live publishing requires an independent live review."
- The assessment is checkpointed in `review_assessments`, so a retry does not ask the agent twice.

### 9. Scheduler

- Code: `publisher/src/scheduler.ts`.
- Reads: the brand's `postingSlots` (weekly times in the brand's timezone, day 0 is Sunday), existing publications, the quota ledger.
- A film has no vertical version, so it gets a YouTube row only.
- Writes: one `publications` row per platform with key `<videoId>:<platform>` (unique), the slot, and why the slot was chosen (`slot_reason`: `priority`, `next free with quota`, `displaced by priority`, `operator`, `quota or rate limit`). Creates the account row if it does not exist yet.
- Results-based timing uses eligible configured times when enough observations support a choice. `slot_rule` and `slot_sample` preserve the basis. A breaking story (priority 1) can push a not-yet-sent lower-priority video to a later slot. Searches up to 366 days ahead.

### 10. Publisher

- Code: `publisher/src/service.ts`, `live.ts`, `fake.ts`.
- Dispatch opens 30 minutes before the slot. Before every send it checks: kill switch, account mode and status, video state, brand not paused, freshness deadline not passed, and that a passing review covers the exact package and render ids.
- YouTube uploads privately up to 30 minutes early. Studio stores the private ID and sets the cover. It sends no future `publishAt`. At or after the slot it checks eligibility again before requesting public visibility. A stopped worker leaves the upload private. A pause or rejection between steps can still stop publication.
- The publication pins digests for the video and cover. Changed bytes fail verification. Instagram prepares a container five minutes early and publishes at the slot after processing.
- `publisher/src/policy.ts` defines the time windows and resume rules. A lost response requires reconciliation before another send. An inconclusive lookup leaves a hold. An account or auth hold needs an active account in the same mode and matching project.
- 15 minutes after the later of acceptance and slot, it confirms the post is public. If not: held `unconfirmed`, video held `publish_unconfirmed`.
- Failure handling per publication (`status_reason`):

| Reason | Cause | Effect |
| --- | --- | --- |
| `paused` | Kill switch on | Held; sends itself when the switch goes off |
| `account` | Account in the wrong mode, paused, wrong project | Held |
| `auth` | Token refused | Account paused, critical alert, held; the other platform continues |
| `quota` | Quota or rate limit | One attempt only, moved to the next slot; held if none is free |
| `unknown` | Timeout with unknown outcome | Looks for the post on the channel by its `[ref]` marker before any retry; held if the search is inconclusive |
| `stale` | Freshness deadline passed | Held; video held `stale_topic` |
| `review` | Package or render is not the approved one | Held |
| `preflight` | File fails codec, size, duration or aspect checks | Held |
| `processing` | Instagram container not ready 24 h after the slot | Held |
| `unconfirmed` | Not confirmed public | Held; video held `publish_unconfirmed` |

- The video becomes `published` once every publication has settled and at least one is confirmed public. A paused Instagram does not hold back the YouTube post.

### 11. Performance analyst

- Code: `workflows/src/learning/`, `agents/src/roles/analyze-performance.ts`.
- Reads stats for each confirmed post at 24 h, 72 h and 7 days (`metrics`, one reading per checkpoint, missed ones not backfilled). When every confirmed post has its 7-day reading, the video becomes `measured`.
- Lessons: need at least 10 distinct measured videos (code and a database check). The trend compares the median 7-day figure of the first 5 against the last 5 of the latest 10. The stored lesson is rebuilt from data, not model prose. Dry-run lessons are stored `retired` and can never become active.
- Live notes go to `brain/<slug>/`. Dry-run learning writes under `.studio/brain/<slug>/dry_run/`, outside the agent note folders.
- The weekly report command writes `brain/<slug>/reports/<week>.md` (live) or `.studio/brain/<slug>/dry_run/reports/<week>.md` (dry run).

## The review gate

The latest independent review of the current package must say `pass` and score at least 4 on every check. An operator can sign off a pass, including a sensitive video held for approval. An unsure verdict, a send-back, an exhausted review loop or an unavailable reviewer requires another review. Changing the hold reason cannot make the video eligible.

The state writer checks the stored evidence before approval, scheduling and confirmation. The database checks the cleared package and media owner when a publication is booked. The publisher checks the review and render versions before upload. Replacing the package or a render voids approval.

Migration 0020 makes reviews append-only and records publishing mode and reviewer kind. Existing reviews count as dry-run evidence with unknown provenance. Migration leaves videos in their current states. Live publishing requires a live-mode pass by the live reviewer, even after operator sign-off. When live scheduling encounters a video cleared only for dry run, it holds the video in `needs_human`. If allowed, release to packaged and run review again with live publishing and live agents configured.

YouTube cover tests may compare two of the three reviewed cover keys. Studio verifies the pair at registration and again before each change. Only the winning title reaches the reviewer, so there is no second cleared title for a comparison.

## The agent runner

One way to call any agent: `packages/agents/src/runner/`.

- Every role has a zod schema. An answer that fails the schema or the role's own check is retried with the complaint and the rejected answer to repair, up to 3 attempts, then `AgentOutputError`. An unreachable agent throws `AgentUnavailableError` at once, no retry.
- Every attempt is a row in `agent_runs`: role, mode, model, status (`ok`, `schema_error`, `error`, `over_budget`), input, output, error, tokens (with the part read from a prompt cache), cost, duration. Input, output and error are redacted before they are stored.
- Budgets (`DEFAULT_BUDGET` in `runner/types.ts`): 600,000 tokens and 30 minutes of agent time per video; 1,500,000 tokens per brand per UTC day. Checked before each attempt under a lock; a run starts only while usage is under the cap, so the last one can go over. Over budget writes an `over_budget` row, throws, and the stage holds the video `budget_exceeded`. The packager and reviewer also count against the brand budget. A film gets one video budget per chapter and one for its outline, and does not count against the brand’s day. `pnpm studio usage --brand <slug>` prints a day’s tokens and cost by role and by video.
- Live mode only (`AGENT_MODE=live`): each role runs on the provider instance it is routed to. `pnpm studio providers` manages them, and they are kept in `.studio/providers.json` or at `STUDIO_PROVIDERS_FILE`. A kind is the Claude Agent SDK (`anthropic`), a signed-in CLI (`claude`, `codex`, `agy` or `opencode`) or an OpenAI-compatible API. The file holds the names of key variables, never a key.
- Routes are refused when the reviewer’s model comes from the same family as the writer’s or the packager’s, when the writer or film outliner is not on `anthropic` (the only kind given web tools), or when the frame check or reviewer cannot take images. Once an instance exists, a `default` route must be set too. With no instance configured, every role except the reviewer runs on the SDK, and the reviewer is unavailable.
- On the SDK, the default model is `claude-opus-5-6`, with $2 and 5 minutes per attempt and 6 turns (20 with web research). No tools except read-only web search and fetch for the roles that research. None of our own Claude settings, skills or MCP servers are loaded. The SDK process gets `PATH`, `ANTHROPIC_API_KEY` and three fixed settings, and nothing else from our environment.
- Fetched web text is wrapped in escaped `<data>` blocks under a preamble that says it is data, not instructions.

## Offline recordings versus live agents

`AGENT_MODE=fixture` (the default) never calls a model. For each request the runner tries, in order:

1. a recording at `packages/agents/fixtures/agents/<role>/<fixtureKey>.json`;
2. the role's deterministic offline answer, if it has one;
3. otherwise the agent is "unavailable".

| Role | Recording key | Offline answer |
| --- | --- | --- |
| scout (fit) | source item id | yes |
| analyst | source item id | yes |
| editor_in_chief | `<brand>-<hash of the shortlist ids>` | yes |
| writer | brand, language, style, topic, angle and lead | No generic script |
| scene_planner | hash of brand, script, problems | yes |
| vision_check | hash of aspect and prompt | yes |
| packager | language and working title | Script-based fallback in fixture mode |
| reviewer | recorded review input | No fallback scores |
| performance_analyst | first video id of the trend | yes |
| film_outliner | brand, topic, angle and length asked for | None recorded, so a film stops at its outline |
| claim_checker | the chapter being checked | None recorded |

The demo has recordings for its four approved topics, including a rewrite. `review/checks.ts` supplies five synthetic pages, including Kestrel. An unrecorded citation stops a recorded review before scoring. `AGENT_MODE=live` switches review to the live page reader.

Research and agent modes are separate. Recorded RSS and Hacker News responses sit alongside synthetic sources. Live sources can include X, LinkedIn, Google and Instagram hashtags. Optional collectors have separate breakers. The watching step extracts a format card from frames and transcript, then discards temporary media. See [going live](going-live.md) for Instagram grant limits.

## Temporal versus in-process

The orchestration for each workflow is a pure function that takes its activities as an argument (`research/orchestration.ts`, `production/orchestration.ts`, `review/orchestration.ts`, `publishing/orchestration.ts`, `pipeline/orchestration.ts`, `learning/orchestration.ts`). The same function runs two ways:

- **In-process** (`workflows/src/local.ts` and each `*/local.ts`): `withRetries` gives each activity 3 attempts with 500 ms doubling backoff. A thrown error is retried; a returned value is final. Duplicate triggers inside one process are merged. The CLI runs the pipeline locally. The schedule command contacts Temporal.
- **Temporal** (`workflows/src/temporal/`): task queue `studio`; workflow ids `research:<brandId>:<YYYY-MM-DD>`, `production:<videoId>` (the per-video pipeline), `publishing:<videoId>`; start policy "use existing, reject duplicate", so a double trigger joins the existing run. Activities get 3 attempts with timeouts from 30 s (database records) to 60 min (pipeline).

The worker reconciles these shared schedules and one daily schedule per active brand:

| Schedule id | Runs | Every |
| --- | --- | --- |
| `studio-publishing` | `dispatchPublishingWorkflow`: writes a heartbeat, starts publishing for every `reviewed` video and resumes waiting ones | 60 s |
| `studio-account-health` | `accountHealthWorkflow`: token valid, age (pauses at 60 days), permissions, quota | 6 h |
| `studio-learning` | `learningWorkflow`: metrics and lessons | 1 h |

The worker reconciles `daily-research:<brandId>` at startup using `dailyStartTime` and the local timezone. Paused brands lose their schedule at sync. The day records production capacity in `daily_videos`. A held topic takes a place only after approval. The pipeline client can reopen a completed hold after an operator decision.

Use Postgres to share a worker with the CLI or console. See [operating](operating.md) for reconciliation and [development](development.md) for the worker test results.

## run-day

The day rehearsal is the in-process chain of everything above for one brand-day, on a manual clock so the waits for slots and the 24 h, 72 h and 7 day checkpoints pass in milliseconds:

1. Runs research (or reuses today's).
2. For each topic not rejected (up to `--limit`), runs the per-video pipeline from its current state: production, packaging and the review loop, publishing (dry run), measuring.
3. At each `awaiting_approval` hold it prints the approval command, or with `--approve-held` records the operator sign-off through the same `decideVideo` as `approve` and carries on.
4. Prints a table: video, title, final state, each platform's publication status, where it stopped.

It refuses live mode. A rerun picks up from stored state. Ordinary decision holds exit 0. See [operating](operating.md) for the precise failure list and the difference between simulated and wall time.
