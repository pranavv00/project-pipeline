Batch 1 mutation testing is running in the background. I'll wait for it to finish before running Batch 2 and writing the `*.verify2.test.ts` files.
Batch 2 mutation testing is running in the background; I'll wait for it to finish before running Batch 3.
### 1. `pnpm check` result

- **Baseline (before adding `*.verify2.test.ts`):** passed (exit 0). `eslint .`, `pnpm -r --no-bail typecheck` (6 packages: `core`, `db`, `storage`, `agents`, `media`, `workflows`), and `vitest run` (`29 passed (29)`, `372 passed (372)` in `2.48s`). Ends with `== ci passed`.
- **After adding `*.verify2.test.ts` (and restoring all mutations):** `pnpm lint && pnpm typecheck` passed (exit 0), all 29 original test files passed (`372 passed, 0 failed`), and SHA-256 checksums of all 80 files under `packages/*/src/` and `packages/*/migrations/` match the baseline.

---

### 2. Part A re-check (what is still wrong)

The pure state machine review gate (including the pass-1 `reviewer_unavailable` → `escalated("sensitive_topic")` → `human_released("reviewed")` bypass), `PUBLISH_MODE`, redactor, sensitive-topic floor, script validation, copied-wording check, and research orchestration fixes hold in the cases re-checked. Remaining gaps:

1. **`slot_assigned` and `publish_confirmed` do not re-check that the newest package has a review.** If a package v2 artifact is saved after package v1 was reviewed, `applyVideoEvent` allows `reviewed` → `scheduled` (`review_on_file` stays `true`). Shown by [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L71-L94) (fails).
2. **`review_passed` accepts any review row for the current package, including `verdict: "send_back"` (min score 1).** [hasReviewOfCurrentPackage](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/src/reviews.ts#L103-L117) checks `EXISTS` without checking `verdict = 'pass'` for `review_passed`. Shown by [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L96-L114) (fails).
3. **`publications_need_review` trigger allows inserting a publication for a `reviewed` video whose newest package has no review.** [0005_review_gate.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/migrations/0005_review_gate.sql#L66-L76) checks only `video_state IN ('reviewed', 'scheduled')`. Shown by [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L135-L163) (fails).
4. **`reviews.package_artifact_id` can reference another video's artifact or a non-package artifact.** [0005_review_gate.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/migrations/0005_review_gate.sql#L12-L13) has only `REFERENCES artifacts (id)`. Shown by [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L116-L133) (fails).
5. **`line_chart` uses `z.object` instead of `z.strictObject`.** Unlike the other 14 components, unknown props (`layout`, `extraProp`) pass `validateScenePlan` in [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/core/src/scene.ts#L61-L72). Shown by [core.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/core/test/core.verify2.test.ts#L101-L137) (fails).

---

### 3. Part B mutation matrix

| Requirement | Covering test(s) | Mutation made | Caught? | Verdict |
| --- | --- | --- | --- | --- |
| Agents never see account tokens (env filter; no publisher dep/import) | [runner.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/runner.test.ts#L228-L265), [boundaries.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/boundaries.test.ts) | `sdk-runner.ts:152`: bypass `ENV_ALLOWED.test(key)` | Yes | **weak** (`CLAUDE_CONFIG_DIR` is allowed through) |
| Tool allowance per role; no file/shell/publish tools; operator Claude Code settings not loaded | [runner.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/runner.test.ts#L228-L280) | Add `Bash` to `web_research`; add `Read` to `none`; `settingSources: ["user"]`; drop `"mcp__*"` from `disallowedTools`; `permissionMode: "default"`; `strictMcpConfig: false`; `persistSession: true`; non-empty `plugins` | Yes (all 8 caught) | **proven** |
| Fetched web text is data; block cannot close early; editor rules hold under injection | [roles.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/roles.test.ts#L239-L317) | `prompt.ts:15`: remove `</data` escaping; `decide-topics.ts`: skip banned/sensitive enforcement | Yes (all 3 caught) | **weak** (zero-width/spaced/fullwidth closing tags not escaped) |
| Zod schema validation, up to 3 attempts, then fail | [runner.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/runner.test.ts#L50-L92) | `attempts.ts`: `MAX_ATTEMPTS` `3` → `2`, `3` → `4`; skip `request.schema.safeParse` | Yes (all 3 caught) | **proven** |
| Per-video token/time budget & per-brand-day budget stop before start and log | [runner.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/runner.test.ts#L126-L185) | `budget.ts`: disable video token check, video time check, brand daily check; change `>=` → `>`; `sdk-runner.ts:192`: drop cache tokens | First 4 caught; **cache tokens survived** | **weak** (cache tokens untested; concurrent runs can race past budget) |
| Every agent attempt logged with secrets redacted | [agent-runs.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/agent-runs.test.ts#L45-L62) | `agent-runs.ts`: skip `redact` on `input`/`output`; skip `redact` on `error`; change `< $3` → `<= $3` | Yes (all 3 caught) | **proven** |
| Analyst brief never carries source wording | [roles.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/roles.test.ts#L80-L138) | `format-brief.ts`: disable `copied` check; omit `item.summary`; omit `brief.beats` | First caught; **summary and beats survived** | **weak** |
| Editor-in-chief: banned rejected, sensitive flagged, daily max enforced | [roles.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/roles.test.ts#L140-L237) | `decide-topics.ts`: disable banned check, sensitive check, daily max cap, `approvedToday`; skip duplicate id check; skip unknown id check | First 4 caught; **duplicate id & unknown id survived** | **weak** (also `matchBannedTopic` misses paraphrases; `enforceEditorRules` passes foreign ids) |
| Topic lock: two brands cannot both take, racing, near-duplicates, expiry | [candidates.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/candidates.test.ts#L28-L62) | `candidates.ts`: remove `LOCK TABLE`; skip expiry delete; `<` → `<=` on expiry; skip embedding check | Last 3 caught; **`LOCK TABLE` survived** (single-connection PGlite) | **weak** (real multi-connection race cannot be proven on PGlite) |
| Circuit breaker per source; opens after failures, skips while open, one trial after cooldown, isolated | [scout.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/scout.test.ts#L60-L141) | `breaker.ts`: threshold `3` → `4`; skip `retryAt > now`; don't reserve trial; don't reset `failures` on success | Yes (all 4 caught) | **proven** |
| Offline replay refuses unrecorded URL | [scout.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/scout.test.ts#L53-L58) | `http.ts:36`: return `{ status: 200, body: "{}" }` instead of throwing | Yes | **proven** |
| Second poll updates without duplicating; decided items don't return; cross-source duplicate folded | [scout.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/scout.test.ts#L143-L343) | `scout.ts`: skip `verdict !== "pending"`, skip duplicate folding; `candidates.ts`: remove scout verdict guard, remove `polled_at <= excluded.polled_at` | First 2 caught; **last 2 survived** | **weak** (DB-level verdict guard & stale-poll guard untested) |
| Instagram uses only injected Business Discovery reader | [scout.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/scout.test.ts#L168-L210) | Verified by source inspection of `instagram.ts` (no `fetch`/HTTP import) and mocked `fetch` test in `agents.verify2.test.ts` | N/A | **weak** (no direct unit test asserting no `fetch` before verify2) |
| Numbers in words (lakh/crore, en/hi/hinglish); pronunciation dictionary spoken-only | [speech.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/speech.test.ts) | `speech/index.ts`: skip Devanagari digits; `numbers.ts`: remove crore; `speech/index.ts`: apply pronunciation to display text | Yes (all 3 caught) | **weak** (many real formats broken; see §4) |
| Caption tokens align with spoken words; numbers highlighted | [voice.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/voice.test.ts#L34-L74) | `speech/index.ts`: set highlight `false` on numbers; `index += 1` instead of `index += token.words.length` | Yes (both caught) | **proven** |
| Preflight catches wrong codec, aspect ratio, duration, size per platform | [ffmpeg.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/ffmpeg.test.ts#L56-L147) | `preflight.ts`: skip YT videoCodec, Reels minMs, size, Shorts ratio, **Reels videoCodec**, **Reels audioCodec**, **YT audioCodec**, **YT long maxMs**, **YT Shorts maxMs (180s)**, **Reels maxBytes (300MB)** | First 4 caught; **last 6 survived** | **weak** |
| Loudness within 1 LU of -14 LUFS | [ffmpeg.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/ffmpeg.test.ts#L25-L33) | `ffmpeg/index.ts`: target `-18`; `offset=0` | `-18` caught; `offset=0` survived | **proven** (pure sine converges even with `offset=0`) |
| Object storage refuses keys that could escape store | [storage.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/storage/test/storage.test.ts#L69-L115) | `storage/src/index.ts`: allow `\`, leading `/`, `..`, `\0`, empty part, `.`, `>512` chars | `\`, empty part, `.` caught; **leading `/`, `..`, `\0`, `>512` survived** | **weak** (`assertSafeKey` not tested directly on bad keys; symlinks escape `DiskStore`) |

Also survived: `offline-runner.ts:71` (`isSafeFixtureKey` check skipped).

---

### 4. Bugs and gaps found (most serious first)

1. **Review gate gaps allow `scheduled`/publications on an unreviewed newer package, and `review_passed` on a `send_back` review.**
   - **Wrong:**
     - [packages/db/src/video-state.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/src/video-state.ts#L86-L92) (`reliesOnAReview`) omits `slot_assigned` and `publish_confirmed`, so adding package v2 after v1 was reviewed leaves `review_on_file = true` and lets the video reach `scheduled`.
     - [packages/db/src/reviews.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/src/reviews.ts#L103-L117) (`hasReviewOfCurrentPackage`) ignores `verdict`, so `review_passed` succeeds when the only stored review has `verdict: "send_back"` and `min_score: 1`.
     - [0005_review_gate.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/migrations/0005_review_gate.sql#L66-L76) (`publications_need_review`) checks only `video_state IN ('reviewed', 'scheduled')`, not whether the newest package has a review.
     - [0005_review_gate.sql](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/migrations/0005_review_gate.sql#L12-L13) lacks a constraint ensuring `reviews.package_artifact_id` belongs to the same `video_id` and has `kind = 'package'`.
   - **Tests:** 4 failing tests in [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L71-L163).
   - **Spec:** Rule 5 (fail closed) and `PROGRESS.md` change #1b (a passing review is bound to the exact package version; replacing it voids approval).

2. **`DiskStore` follows symlinks outside the store root, and `assertSafeKey` allows drive prefixes, encoded traversal, and control characters.**
   - **Wrong:** [packages/storage/src/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/storage/src/index.ts#L69-L75) checks lexical `path.startsWith(this.root + sep)` without `realpath`, so a symlink inside `root` reads files outside `root`. [assertSafeKey](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/storage/src/index.ts#L50-L59) accepts `C:secret.txt`, `C:/Windows/win.ini`, `%2e%2e/secret.txt`, `..%2fsecret.txt`, `a/%2e%2e/b`, `a\nb.txt`, and `a\rb.txt`.
   - **Tests:** 2 failing tests in [storage.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/storage/test/storage.verify2.test.ts#L46-L70).
   - **Spec:** Object storage must refuse keys that could escape the store.

3. **Concurrent agent runs can race past the brand-day token budget.**
   - **Wrong:** [attempts.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/runner/attempts.ts#L97-L108) calls `overBudgetReason()` without locking or reserving budget before invoking the LLM; two concurrent runs (`Promise.all`) both pass the check when `used = 0` and both execute.
   - **Test:** [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts#L288-L310) (fails: `ran` is `2`, expected `1`).
   - **Spec:** Budget over limit stops the run before it starts and logs it.

4. **`CLAUDE_CONFIG_DIR` passes through the agent env filter.**
   - **Wrong:** [sdk-runner.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/runner/sdk-runner.ts#L41-L42) includes `CLAUDE_CONFIG_DIR` in `ENV_ALLOWED`, exposing the operator's Claude Code config path to the subprocess despite `settingSources: []`.
   - **Test:** [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts#L168-L178) (fails).
   - **Spec:** Operator's own Claude Code settings are not loaded; minimal env forwarded.

5. **`enforceEditorRules` passes through foreign `candidateId`s unguarded, and `matchBannedTopic` misses paraphrased banned topics.**
   - **Wrong:**
     - [decide-topics.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/roles/decide-topics.ts#L147-L148) returns `d` unchanged when `candidateId` is not in `shortlist`, bypassing banned/sensitive rules if called directly.
     - [shared.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/roles/shared.ts#L60-L69) requires 2 stemmed exact-word hits (stripping only trailing `s`), so `"Bitcoin will hit $200k this year: analyst forecast"` and `"Leaked DMs expose founder's private texts"` pass `demo`'s banned topics (`"crypto price predictions"`, `"unverified leaks about named people"`).
   - **Tests:** 2 failing tests in [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts#L418-L465).
   - **Spec:** Banned topics rejected whatever the agent said.

6. **`dataBlock` does not neutralize zero-width, spaced, or fullwidth closing tags.**
   - **Wrong:** [prompt.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/runner/prompt.ts#L15) matches only `/<\/?data\b/gi`, leaving `<\u200B/data>`, `< /data>`, `</\u200Bdata>`, and `＜/data＞` unchanged.
   - **Test:** [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts#L263-L272) (fails).
   - **Spec:** Fetched web text cannot close its data block early.

7. **`setCandidateVerdict` lets `'scout'` overwrite an editor's `'rejected'` verdict.**
   - **Wrong:** [candidates.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/src/candidates.ts#L153) guards `verdict <> 'approved'` instead of `verdict = 'pending'`. (Note: `runScout` skips non-pending rows before calling it, so this requires a direct caller.)
   - **Test:** [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts#L244-L277) (fails).
   - **Spec:** Items the editor already ruled on do not come back as new ideas.

8. **Zero-vector embeddings prevent duplicate folding in `runScout`.**
   - **Wrong:** [scout.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/src/scout/scout.ts#L21) divides by `Math.sqrt(aSquared * bSquared)` with no zero guard, yielding `NaN`, so `NaN <= REPEAT_DISTANCE` is `false` and identical headlines are not folded.
   - **Test:** [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts#L540-L585) (fails).
   - **Spec:** Same story from two sources is folded.

9. **`line_chart` allows unknown props ("invented layouts").**
   - **Wrong:** [scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/core/src/scene.ts#L61-L72) uses `z.object` instead of `z.strictObject`.
   - **Test:** [core.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/core/test/core.verify2.test.ts#L101-L137) (fails).
   - **Spec:** Scene planner never invents layouts; props must strictly match component schema.

10. **Eight speech-expansion bugs in [speech/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/src/speech/index.ts#L4-L53) and [numbers.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/src/speech/numbers.ts#L30-L122):**
    - `"5.2.1"` → `"five point two. one"` (version split into decimal + stray dot-digit).
    - `"2026-12-21"` → `"twenty twenty six to twelve minus twenty one"` (ISO date parsed as range + negative).
    - `"₹1.5 lakh crore"` → `"one point five lakh rupees crore"` (`rupees` inserted between `lakh` and `crore`).
    - `"Call 9876543210"` → `"Call nine hundred eighty seven crore ..."` (10-digit phone read with crore/lakh scales).
    - `"$5-₹10"` → `"five to ten dollars"` (second currency `₹` dropped).
    - `"₹1.0"` → `"one point zero rupee"` (singular; `Number("1.0") === 1`). Note: `Number(amount)` on line 90 also gives `NaN` for comma-formatted numbers like `"1,000st"`.
    - Pronunciation key with punctuation (`"Next.js"`) never matches because the regex tokenizes only `/[\p{L}\p{M}\p{N}_]+/gu`.
    - Huge integers (`"123456789012345678"`) throw `"Number too large for precise speech"` instead of speaking digits.
    - **Tests:** 8 failing tests in [media.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/media.verify2.test.ts#L66-L115).
    - **Spec:** Numbers written out in words before voice with lakh/crore and pronunciation dictionary applied.

*(Minor note: `state-writer-only.test.ts:15` resolves `REPO_ROOT` three levels up to `packages/`, not the repo root; once `apps/` exists it will not be scanned unless changed to `../../../..`.)*

---

### 5. `*.verify2.test.ts` files added

| File | Passed | Failed | Total |
| --- | ---: | ---: | ---: |
| [core.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/core/test/core.verify2.test.ts) | 8 | 1 | 9 |
| [db.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/db/test/db.verify2.test.ts) | 7 | 5 | 12 |
| [agents.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/agents/test/agents.verify2.test.ts) | 11 | 6 | 17 |
| [storage.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/storage/test/storage.verify2.test.ts) | 2 | 2 | 4 |
| [media.verify2.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/verify-m1/packages/media/test/media.verify2.test.ts) | 6 | 8 | 14 |
| **Total** | **34** | **22** | **56** |

---

### 6. What could not be verified and why

- **Real Postgres (`pnpm test:pg`) and multi-connection races:** sandbox cannot connect to Postgres on localhost; all DB checks ran on embedded single-connection PGlite. In particular, removing `LOCK TABLE topic_locks` survived mutation testing because PGlite serializes transactions on one connection.
- **`S3Store` / MinIO contract:** no MinIO endpoint in the sandbox; only `DiskStore` and `assertSafeKey` were executed.
- **Live Claude Agent SDK subprocess execution and live HTTP/ElevenLabs/macOS `say`:** no network or paid keys; live runner was verified through `buildOptions` and injected `QueryFn` stubs.
- **Preflight 300 MB file-size / 15-minute / 12-hour video boundaries:** not synthesized in tests due to runtime and disk size; tested via exact `maxDurationMs` / `maxBytes` override boundaries instead.
- **Git status:** git does not work in the sandbox; cleanliness of all 80 source and migration files was verified via SHA-256 against the pre-pass baseline.
