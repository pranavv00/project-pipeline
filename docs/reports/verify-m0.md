### 1. `pnpm check` and `pnpm test:pg`

- **`pnpm check` (baseline, before adding verify tests):** passed (exit 0). `eslint .`, `pnpm -r --no-bail typecheck` (4 packages), and `vitest run` (`9 passed (9)`, `108 passed (108)` in `852ms`).
- **`pnpm test:pg`:** failed in the sandbox (exit 1). All 3 DB suites (`records.test.ts`, `schema.test.ts`, `video-state.test.ts`) could not connect to Postgres on localhost (`connect EPERM ::1:5432` and `connect EPERM 127.0.0.1:5432`), leaving `32 skipped`, `76 passed`, plus `afterAll` throwing `TypeError: Cannot read properties of undefined (reading 'close')` because `db` was never initialized. Moved on as instructed.
- **After adding `*.verify.test.ts` (and restoring every mutation):** `pnpm lint` passed (exit 0), `pnpm typecheck` passed (exit 0), original 9 test files all passed (`108 passed, 0 failed`), and SHA-256 checksums of all 46 existing files under `packages/core`, `packages/db`, and `packages/workflows` matched the baseline byte-for-byte.

---

### 2. Requirement mutation matrix

| Requirement | Covering test(s) | Mutation made | Caught? | Verdict |
| --- | --- | --- | --- | --- |
| No code outside state machine changes video state (trigger) | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L200-L220) | `0001_init.sql`: drop `NEW.state IS DISTINCT FROM OLD.state` | Yes (`rejects a state change made with plain SQL`) | **weak** |
| — guard `held_from`, `hold_reason`, `rework_count` individually | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L200-L220) | `0001_init.sql`: drop `OR NEW.held_from ...`; drop `OR NEW.hold_reason ...`; drop `OR NEW.rework_count ...`; drop `OR NEW.rework_count <> 0` on INSERT | **No** (all 4 survived) | **missing** |
| — `studio.state_writer` flag is transaction-local | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L200-L220) | `packages/db/src/video-state.ts:82`: `set_config(..., true)` → `false` | Yes (on PGlite single connection) | **weak** (not proven on pooled Postgres) |
| No code outside state machine changes video state (source scan) | [state-writer-only.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/state-writer-only.test.ts#L56-L71) | `packages/db/src/videos.ts:154`: add `state = 'published'` to `UPDATE videos` | Yes (`happen only in the state writer`) | **weak** (regex misses valid Postgres SQL forms; see §3) |
| Cannot reach `scheduled`/`published` without review; unavailable reviewer not clickable | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L93-L115), [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L205-L249), [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L131-L157) | `packages/core/src/video-state.ts`: add `slot_assigned: "scheduled"` on `packaged`; add `publish_confirmed: "published"` on `reviewed`; add `"reviewer_unavailable"`, `"budget_exceeded"`, or `"stage_failed"` to `REVIEW_GATE_HOLDS`; bypass `transition()` in `db/src/video-state.ts:119` | Yes (all 6 caught) | **weak** (core test skips `escalated` and `VideoPosition` has no review-completed bit; see §3) |
| At most 3 send-backs from reviewer, then human | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L133-L144), [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L159-L180) | `packages/core/src/video-state.ts:206`: `reworkCount >= MAX_REWORKS` → `>` | Yes | **weak** (`MAX_REWORKS = 3` → `4` survived because tests import the constant instead of asserting `3`) |
| `needs_human` keeps `heldFrom`/`holdReason` and checks release targets | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L159-L265), [schema.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/schema.test.ts#L137-L147) | Overwrite `holdReason`, overwrite `heldFrom`, skip `releaseTargets()` check, keep `reworkCount` on release | Yes (all 4 caught) | **weak** (`0001_init.sql` removing `hold_reason` CHECK survived because test leaves both NULL; removing `state_detail` clearing in `db/src/video-state.ts:127` survived) |
| Terminal states accept nothing | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L268-L287) | `packages/core/src/video-state.ts:195,202`: remove `if (!isActive(pos.state))` on `escalated` and `rejected`/`failed` | Yes (both caught) | **proven** |
| Same idempotency key applies once (state events and artifacts) | [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/video-state.test.ts#L86-L95), [records.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/records.test.ts#L67-L80), [records.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/records.test.ts#L171-L185) | Remove SELECT dedupe check in `db/src/video-state.ts:111-117` and `db/src/artifacts.ts:75-81`; drop `alerts_open_dedupe` UNIQUE | Yes (all 3 caught) | **weak** (dropping `publications.idempotency_key` UNIQUE survived; `""` key bugs; `FOR UPDATE` removal in `artifacts.ts:73` and `video-state.ts:103` survived on PGlite single connection) |
| One publication per video per platform, one video per slot per account | [schema.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/schema.test.ts#L101-L125) | `0001_init.sql`: remove `UNIQUE (video_id, platform)`; remove `publications_slot` UNIQUE; remove `WHERE status NOT IN ('failed', 'cancelled')` | `publications_slot` UNIQUE caught; **other 2 survived** | **weak** (test reuses `${videoId}:youtube` as `idempotency_key`, so `UNIQUE (video_id, platform)` and `UNIQUE (idempotency_key)` mask each other; slot reuse after failed/cancelled untested) |
| New brands start on `approve_all` | [schema.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/schema.test.ts#L61-L91) | `0001_init.sql:14`: `DEFAULT 'approve_all'` → `'automatic'`; `seed.ts:182`: overwrite `autonomy_mode` on conflict | Yes (both caught) | **proven** |
| `PUBLISH_MODE` is `dry_run` unless exact `live`, else error | [config-log.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/config-log.test.ts#L5-L25) | `config.ts:18`: default `"live"`; lowercase transform; remove `.trim()` | Yes (all 3 caught; removing `.trim()` failed `""`/`"  "` test) | **weak** (implementation trims `" live "`/`"live\n"` to `"live"` instead of erroring; see §3) |
| Logs redact Google, Meta, Anthropic tokens in fields, strings, URLs, errors | [config-log.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/config-log.test.ts#L28-L97) | Drop `EAA`, `sk-`, `1//`, `SECRET_PARAM`, `AIza`, `IG`, `eyJ`, `Bearer`, `ya29.`, `err.cause` | `EAA`, `sk-`, `1//`, `SECRET_PARAM` caught; **`AIza`, `IG`, `eyJ`, `Bearer`, `ya29.`, `err.cause` survived** | **weak** (`Bearer` and `ya29.` masked each other in one string; `AIza`, `IG`, `eyJ`, `err.cause` completely untested; multiple secret formats missed, see §3) |
| Sensitive topics flagged in English, Hindi, Hinglish | [sensitive-text.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/sensitive-text.test.ts#L5-L42) | Drop Hindi `death`; drop Hinglish `communal`, Hinglish `election`, Hindi `health_advice`, Hindi `money_advice`, Hinglish `money_advice`, English `fraud` | Hindi `death` caught; **other 6 survived** | **weak** (5 category×language regex lines have zero tests; `fraud` masked by `accused` in same sentence; false negatives and false positives in §3) |
| Lesson needs ≥10 videos of evidence | [schema.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/schema.test.ts#L127-L135) | `0001_init.sql:269`: `evidence_count >= 10` → `>= 9` | Yes | **proven** |
| Every claim in script cites a URL from script's sources | [script-scene.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/script-scene.test.ts#L59-L99) | `script.ts:69`: disable `!known.has(claim.sourceUrl)`; `script.ts:60`: disable duplicate line id check; `script.ts:53`: `lines.min(3)` → `min(1)` | First 2 caught; `lines.min(3)` survived | **weak** (core claim-source check proven, `lines.min(3)` untested, URL scheme & whitespace bugs in §3) |
| Scene plan: style's components, fitting props, every line once in order, max 2 in a row | [script-scene.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/script-scene.test.ts#L130-L216) | Disable allowed check, props check, line coverage check, `run > 2` (→ `3`), `end_card` guard; disable duplicate scene id check, allow multiple `end_card`s, allow `end_card` not last | First 5 caught; **last 3 survived** | **weak** (duplicate scene id, multiple `end_card`, non-final `end_card` untested; unknown-prop/comma-collision bugs in §3) |
| Research orchestration approves nothing on no ruling or exhausted budget | [research-orchestration.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/workflows/test/research-orchestration.test.ts#L77-L169) | Disable `over_budget` check, remove analyst alert, disable `!decided.ok`, remove editor alert, remove `dropIdea`; remove `if (briefed.length === 0) return` | First 5 caught; `briefed.length === 0` survived | **weak** (`decideTopics` `over_budget` and all-briefs-failed untested; `decisions` not validated/deduped/rank-ordered; see §3) |

Also mutated `packages/core/src/text.ts:37` (`COPIED_RUN_WORDS` → `+ 4`): **survived**, because [sensitive-text.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/sensitive-text.test.ts#L48-L53) only tests a 12-word run instead of the 7 vs 8 boundary.

---

### 3. Bugs and gaps found (most serious first)

1. **State machine allows bypassing an unavailable reviewer by re-escalating at `packaged`.**
   - **Wrong:** [video-state.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/video-state.ts#L139-L144) puts `"sensitive_topic"` (and `"awaiting_approval"`, `"review_exhausted"`, `"reviewer_unsure"`) in `REVIEW_GATE_HOLDS`, while `VideoPosition` ([video-state.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/video-state.ts#L81-L83)) never tracks whether a completed review exists. A video held at `packaged` with `reviewer_unavailable` can transition `human_released(to: "packaged")` → `escalated(reason: "sensitive_topic")` → `human_released(to: "reviewed")` → `scheduled` → `published` with no review ever running. (The existing path test in [video-state.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.test.ts#L244) explicitly skips `event.type === "escalated"`.)
   - **Test:** [video-state.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.verify.test.ts#L98-L115) (fails).
   - **Spec:** Rule 5 ("Fail closed. If the reviewer is unavailable or unsure, nothing publishes and the video goes to needs_human.") and `PROGRESS.md` change #1 (a video held because the reviewer never ran cannot be approved).

2. **`PUBLISH_MODE` silently trims whitespace/newlines, enabling live publishing on non-exact strings.**
   - **Wrong:** [config.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/config.ts#L10-L18) applies `.trim()` before validating `PublishMode`, so `" live"`, `"live "`, `" live "`, `"live\n"`, and `"\tlive"` all resolve to `"live"` instead of throwing.
   - **Test:** [config-log.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/config-log.verify.test.ts#L27-L31) (fails).
   - **Spec:** Rule 6 / `config.ts:16` ("Only the exact word 'live' publishes for real… any other value is an error at startup").

3. **Log redactor misses multiple real secret formats and leaks raw `Buffer` contents.**
   - **Wrong:** In [log.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/log.ts#L12-L26):
     - `Bearer` pattern is case-sensitive (`bearer <token>` leaks; RFC 7235 schemes are case-insensitive).
     - Missing Google OAuth client secret (`GOCSPX-...`).
     - Missing Google OAuth authorization code (`4/0A...`).
     - Missing Meta app access token (`<app_id>|<app_secret>`).
     - Missing HTTP `Basic <base64>` credentials in strings/errors.
     - Missing URI userinfo passwords (`postgres://user:pass@host/db`).
     - `SECRET_PARAM` misses `fb_exchange_token=`, `appsecret_proof=`, `code=`, and `secret=`.
     - `SECRET_PARAM` only matches `key=value`, not JSON error bodies (`{"access_token":"...","client_secret":"..."}`).
     - `Buffer` values pass through `Object.entries`, logging raw ASCII byte maps (`{"0":115,"1":107,"2":45,...}`).
   - **Test:** 9 failing tests in [config-log.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/config-log.verify.test.ts#L99-L176).
   - **Spec:** Robustness requirement ("Secrets only in .env (git-ignored) and the encrypted vault. Logs redact tokens.").

4. **Research orchestration does not validate, deduplicate, or rank-order `decideTopics` output, and drops ideas prematurely on `over_budget`.**
   - **Wrong:** [orchestration.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/workflows/src/research/orchestration.ts#L62-L64) passes every entry of `decided.decisions` directly to `admitIdea` without checking it belonged to `briefed`, without deduplicating `candidateId`, and without sorting by scout rank order (contradicting [types.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/workflows/src/research/types.ts#L80-L81): "Run in rank order, one at a time, because the daily cap and the same-day repeat check depend on what was admitted before."). Also lines 30–47 call `dropIdea` for an earlier `invalid_output` brief before seeing a later `over_budget` brief.
   - **Test:** 3 failing tests in [research-orchestration.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/workflows/test/research-orchestration.verify.test.ts#L114-L165).
   - **Spec:** Research orchestration must approve nothing unbriefed/over-budget and admit in rank order (`types.ts:80`).

5. **Unknown props ("invented layouts") and spoofed comma-joined `lineIds` pass `validateScenePlan`.**
   - **Wrong:**
     - [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/scene.ts#L16-L119) defines `COMPONENT_PROPS` without `.strict()`, and [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/scene.ts#L198-L207) discards `parsed.data` — so `{ headline: "Open", layout: "invented-split-screen", backgroundVideo: "..." }` passes validation and remains on `plan.scenes[i].props`.
     - [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/scene.ts#L212-L214) checks `covered.join(",") !== expected.join(",")` while `Scene.lineIds` accepts arbitrary strings, so `["L1,L2"]` passes for `["L1", "L2"]`.
     - [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/scene.ts#L81-L88): `code_block` accepts whitespace-only code and `highlightLines` beyond the snippet's line count.
     - [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/scene.ts#L40-L49): `bar_chart` accepts duplicate labels and all-zero bars (divide-by-zero risk in rendering).
     - `validateScenePlan` never checks `kinetic_captions.highlight` words appear in covered lines, nor that `plan.styleSlug === script.styleSlug`.
   - **Test:** 6 failing tests in [script-scene.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/script-scene.verify.test.ts#L95-L183).
   - **Spec:** Stage 5 ("Scene planner: scene JSON that picks components from the brand's style. It never invents layouts."), props fit, every line covered once in order.

6. **Sensitive-topic keyword floor misses common English, Hindi, and Hinglish variants (and over-triggers on common tech headlines).**
   - **Wrong:** [sensitive.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/sensitive.ts#L25-L55) misses 13 realistic sensitive headlines (`demise`, `killed by`, en-dash `Hindu–Muslim`, `दंगों`, `साम्प्रदायिक`, `Upchunav`, `Loksabha`, `burn belly fat`, `Should you invest ...?`, `Paise double`, `defraud`, `घोटाले` without `आरोप`, `ghotale`). It also flags 8 harmless tech headlines (`side effects`, `fatal error`, `battery dies`, `Riot Games`, `manifesto`, `charged with 100W USB-C`, `fraud detection`, `supplements JavaScript`) — expected noise under "tuned to catch too much", listed separately for operator-hold tuning.
   - **Test:** 13 false-negative + 8 over-triggering failures in [sensitive-text.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/sensitive-text.verify.test.ts#L27-L60).
   - **Spec:** Robustness requirement ("Sensitive topics (deaths, communal issues, elections, health or money advice, allegations about real people) always go to needs_human.").

7. **Copied-wording check bypassed by Devanagari NFC/NFD mismatch and zero-width characters.**
   - **Wrong:** [text.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/text.ts#L4-L6) does not normalize Unicode (`.normalize("NFC")`) or strip invisible format characters (`U+200B`/`U+200C`). Precomposed `ज़` (`U+095B`) vs decomposed `ज़` (`U+091C U+093C`) scores `0` instead of `8`, and injecting `U+200B` breaks runs so `copiesWording` returns `false`.
   - **Test:** 2 failing tests in [sensitive-text.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/sensitive-text.verify.test.ts#L84-L97).
   - **Spec:** Rule 1 ("Original content only") and Stage 2 analyst wording check.

8. **Database schema integrity gaps: no `CHECK` on `rework_count`/`held_from`/`hold_reason`, mutable `video_events`, and `publications` allowed on `candidate` videos.**
   - **Wrong:** In [0001_init.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/migrations/0001_init.sql#L112-L139):
     - `videos.rework_count` accepts negative values (e.g. `-5`); `videos.held_from` accepts `'published'`; `videos.hold_reason` accepts `'banana'`.
     - `video_events` has no trigger preventing `DELETE` or `UPDATE` of audit rows.
     - `publications` ([0001_init.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/migrations/0001_init.sql#L214-L234)) accepts rows referencing a video still in `candidate` (never reviewed).
   - **Test:** 4 failing tests in [db.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/db.verify.test.ts#L276-L315).
   - **Spec:** Data model (12 valid states, audit trail, no unreviewed video scheduled/published).

9. **Empty-string `idempotencyKey` crashes on retry instead of deduping.**
   - **Wrong:** [video-state.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/src/video-state.ts#L111) (`if (options.idempotencyKey)`) and [artifacts.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/src/artifacts.ts#L75) (`if (artifact.idempotencyKey)`) treat `""` as falsy, skip the dedupe lookup, insert `""` (not `NULL`), and throw a raw Postgres unique-constraint error on the second call.
   - **Test:** 2 failing tests in [db.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/db.verify.test.ts#L251-L272).
   - **Spec:** Robustness requirement ("Every activity is idempotent… The same key is applied once").

10. **Source-scan guard regexes miss 6 valid Postgres state-changing SQL forms.**
    - **Wrong:** [state-writer-only.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/state-writer-only.test.ts#L35-L42) fails to match `UPDATE public.videos ...`, `UPDATE ONLY videos ...`, `UPDATE "videos" SET "state" = ...`, `UPDATE videos SET (state, updated_at) = ...`, `INSERT INTO public.videos (..., state) ...`, and `MERGE INTO videos ...`. (The DB trigger *does* catch the tested update variants at runtime, confirmed by the passing test at [db.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/db.verify.test.ts#L72-L85).)
    - **Test:** [db.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/db.verify.test.ts#L320-L338) (fails).
    - **Spec:** "No code outside it may change a video's state" (review-time scan).

11. **`Script` accepts non-`http(s)` URLs and whitespace-only lines.**
    - **Wrong:** [script.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/script.ts#L19-L44) uses `z.url()` (allows `javascript:`, `file:///`, `data:`) and untrimmed `z.string().min(1)` (allows `"   "` for `ScriptLine.text`, `beat`, and `Claim.text`).
    - **Test:** 2 failing tests in [script-scene.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/script-scene.verify.test.ts#L30-L56).
    - **Spec:** Stage 4 (sourced script; every claim has a checkable source URL).

12. **`transition()` does not guard against `NaN` or negative `reworkCount`.**
    - **Wrong:** [video-state.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/src/video-state.ts#L206) checks `reworkCount >= MAX_REWORKS`. For `NaN`, `NaN >= 3` is `false`; for `-1`, it grants 4+ send-backs.
    - **Test:** [video-state.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.verify.test.ts#L120-L133) (fails).
    - **Spec:** At most 3 send-backs from the reviewer.

---

### 4. Verify test files added

| File | Passed | Failed | Total |
| --- | ---: | ---: | ---: |
| [video-state.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/video-state.verify.test.ts) | 6 | 2 | 8 |
| [config-log.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/config-log.verify.test.ts) | 5 | 10 | 15 |
| [sensitive-text.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/sensitive-text.verify.test.ts) | 13 | 23 | 36 |
| [script-scene.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/core/test/script-scene.verify.test.ts) | 3 | 8 | 11 |
| [db.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/test/db.verify.test.ts) | 13 | 7 | 20 |
| [research-orchestration.verify.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/workflows/test/research-orchestration.verify.test.ts) | 2 | 3 | 5 |
| **Total (new verify tests)** | **42** | **53** | **95** |

Existing 9 test files remain green (`108 passed, 0 failed`). Combined `vitest run`: `150 passed, 53 failed, 203 total`.

---

### 5. What could not be verified and why

- **Real Postgres parity (`pnpm test:pg`) and multi-connection concurrency:** sandbox blocked TCP connections to `127.0.0.1:5432` and `::1:5432` with `EPERM`. As a result:
  - Driver parity between `connectPostgres` and `openEmbedded` in [client.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/src/client.ts) was not verified.
  - Real concurrent transactions across pooled connections could not be tested — PGlite serializes on one connection, which is why removing `FOR UPDATE` in `packages/db/src/video-state.ts:103` and `packages/db/src/artifacts.ts:73` survived mutation testing, and why `set_config(..., false)` was only caught by shared-connection leakage rather than cross-pool testing.
  - `pg_advisory_xact_lock` contention in [migrate.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m0/packages/db/src/migrate.ts#L28) could not be tested concurrently.
- **`packages/db/src/bin/migrate.ts`:** not exercised against real Postgres or disk-backed PGlite.
- **`MERGE INTO videos` against the runtime trigger:** only verified against the static regex scan, not executed against PGlite/Postgres 17.
- **Unbuilt milestones (out of scope per kickoff):** publisher, renderer, agents, dashboard, scheduler, vault, circuit breakers, and Temporal worker wiring.
