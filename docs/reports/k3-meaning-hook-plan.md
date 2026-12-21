# k3 meaning, hook and plan — report

## Status table

| Step | Status | Summary |
| --- | --- | --- |
| 1 | done | Baseline recorded: vitest `Tests  12 passed (12)` (2 files), `@studio/core` typecheck exited 0, eslint clean. |
| 2 | done | Updated the comment in `packages/core/test/meaning/icons.test.ts` to reference `ICONS` in `packages/render/src/remotion/icons/data.ts` (135 names). |
| 3 | done | Added unpunctuated 40-word beat-splitting test in `packages/core/test/meaning/meaning.test.ts` (`<= 18` words/beat, full coverage, one hook candidate per beat). |
| 4 | done | Added clip-timed hook-candidate test across a 1 s silence at 2000 ms (`sourceStartMs`/`sourceEndMs`, `0 <= total <= 1`, `"Aur phir"` < `"Kya aap"`). |
| 5 | done | Exported `WindowResult` and updated `chooseWindow` in `packages/core/src/meaning/window.ts` to return `{ ok: false, reason }` instead of throwing; re-exported `type WindowResult` from `packages/core/src/meaning/index.ts`; updated callers in `meaning.test.ts`. |
| 6 | done | Added 3-minute (60 × 6 × 500 ms = 180 000 ms) to 60 s window test opening on word 120, ending on `"gayi."`, valid `Transcript`, `outside_window` removals, and consistent re-analysis. |
| 7 | done | Updated `chooseLook` in `packages/core/src/meaning/look.ts` to throw only on empty `available` or non-drawable `requested`, and to return the operator's drawable look with its missing requirement noted so `buildEditPlan` returns `{ ok: false, reason }`; updated tests and added refusal test. |
| 8 | done | Filtered `aspects` in `buildEditPlan` (`packages/core/src/meaning/index.ts`) to `LOOKS[look.id].aspects`, refusing when none remain and recording dropped aspects as a `look`/`aspects` decision; added 16:9 test. |
| 9 | done | Fixed `opening` in `packages/core/src/meaning/picture.ts` to return `firstCutMs: null` when no word starts in `[1500, 3600]` ms (test failed first with `8000`, then passed after fix); updated the hold reason text and checked title strip bounds. |
| 10 | done | Added two sound tests in `meaning.test.ts`: unmapped changes produce silence with `"No table entry"` decisions, and every cue hits 33 ms after its picture change before `cutDurationMs`. |
| 11 | done | Added determinism test across three transcripts and revision-1 targeted card-variant test (`"new variant for C1"`). |
| 12 | done | Regenerated `packages/core/test/meaning/example.json` via `tsx` and formatted with Prettier; formatted `look.ts` and `meaning.test.ts` so `prettier --check` passes on all matched files. |
| 13 | done | Fixed two `@typescript-eslint/no-unsafe-assignment` errors on `expect.stringMatching(...)` in `meaning.test.ts` using type-safe `ok: false` narrowing; ESLint and `@studio/core` typecheck pass cleanly. |

## `pnpm check` result

Last 5 lines (with the preceding `Tests` summary line for context):

```text
      Tests  3 failed | 2281 passed | 3 expected fail (2287)
   Start at  19:13:43
   Duration  221.38s (tests 91%, import 7%, transform 2%)

[ELIFECYCLE] Test failed. See above for more details.
[ELIFECYCLE] Command failed with exit code 1.
```

ESLint, typecheck across all packages, and 116 of 118 test files passed (including all 21 meaning tests). The 3 failures are in two files not owned by k3 and all fail for the same sandbox reason (`connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)` where the tests assert `ECONNREFUSED`): `apps/cli/src/commands/run-day.test.ts` (2 tests) and `packages/workflows/src/review/review.test.ts` (1 test). Re-running those two files alone reproduced the exact same 3 `EPERM` failures (27 passed, 3 failed).

## Final message

What changed, file by file:

- `packages/core/src/meaning/window.ts` — Added and exported `WindowResult` (`{ ok: true; cut; transcript; analysis } | { ok: false; reason }`); `chooseWindow` now returns `{ ok: false, reason: "No complete, resolved sentence fits in <targetMs> ms" }` instead of throwing `RangeError`.
- `packages/core/src/meaning/look.ts` — `chooseLook` throws only when `available` is empty or `requested` is outside `available`; when the operator requests a drawable look whose `requires` are not met, it returns the operator `LookChoice` with a note in `reason` so `buildEditPlan` can refuse it cleanly.
- `packages/core/src/meaning/index.ts` — Re-exported `type WindowResult`; filtered `aspects` in `buildEditPlan` to `LOOKS[look.id].aspects`, returning `{ ok: false, reason }` if none remain and recording dropped aspects as a `look`/`aspects` `PlanDecision` while keeping `framing` intact.
- `packages/core/src/meaning/picture.ts` — Fixed `opening` so `firstCutMs` is `null` (instead of falling back to the opening emphasis word) when no word starts in `[1500, 3600]` ms, and updated the hold reason text.
- `packages/core/test/meaning/icons.test.ts` — Updated the comment above `icons` to cite `ICONS` in `packages/render/src/remotion/icons/data.ts` (135 names).
- `packages/core/test/meaning/meaning.test.ts` — Updated the `chooseWindow` and `chooseLook` assertions as specified in steps 5 and 7, replaced `expect.stringMatching` inside two object assertions with type-safe `ok === false` narrowing to satisfy ESLint, and added 9 new tests covering beat splitting, hook timing, 3-minute windowing, operator-look refusal, aspect filtering, first-cut bounds, sound omission/offset, and determinism/revision isolation.
- `packages/core/test/meaning/example.json` — Regenerated from `buildEditPlan` and formatted with Prettier (content unchanged from prior fixture; only formatting differed).

Contracts/schemas changed: None in `packages/core/src/footage.ts` (and `packages/core/src/index.ts` was untouched). Added `export type WindowResult` in `packages/core/src/meaning/window.ts` (re-exported via `packages/core/src/meaning/index.ts`).

Commands run and results:

- Step 1 baseline: `pnpm exec vitest run packages/core/test/meaning` → `Test Files  2 passed (2)`, `Tests  12 passed (12)`; `pnpm --filter @studio/core typecheck` → exit 0 (`$ tsc --noEmit -p .`); `pnpm exec eslint packages/core/src/meaning packages/core/test/meaning` → exit 0, no output.
- Step 9 red-green check: `pnpm exec vitest run packages/core/test/meaning` failed on `"puts the first cut on a spoken word between 1.5 and 3.6 s, or holds"` with `AssertionError: expected 8000 to be null`, then passed after updating `picture.ts`.
- Step 12 `git diff --stat packages/core/test/meaning/example.json` → `fatal: gitfile does not point to a valid repository: /Users/apple/Developer/Next Startup/piepline-wt/k3-meaning-hook-plan/.git` (`git` cannot access the parent repo inside the sandbox; read the file before overwriting and the existing equality test passed prior to regeneration).
- Step 12/13 final unit checks: `pnpm exec vitest run packages/core/test/meaning` → `Test Files  2 passed (2)`, `Tests  21 passed (21)`; `pnpm --filter @studio/core typecheck` → exit 0; `pnpm exec eslint packages/core/src/meaning packages/core/test/meaning` → exit 0, no output; `pnpm exec prettier --check packages/core/src/meaning packages/core/test/meaning` → `All matched files use Prettier code style!`.
- Finishing `pnpm check` → lint passed, typecheck passed in every package, tests `2 failed | 116 passed (118)` (`3 failed | 2281 passed | 3 expected fail (2287)`), exit 1.
- Unrelated failures re-run alone: `pnpm exec vitest run apps/cli/src/commands/run-day.test.ts packages/workflows/src/review/review.test.ts` → `Test Files  2 failed (2)`, `Tests  3 failed | 27 passed (30)`, all failing with `connect EPERM 127.0.0.1:1 - Local (0.0.0.0:0)` instead of `ECONNREFUSED`.

Left undone or unverified:

- Could not run `git diff --stat packages/core/test/meaning/example.json` because the sandbox blocks access to the worktree's parent `.git` directory.
- Could not run the 3 failing unrelated tests on `main` (`/Users/apple/Developer/Next Startup/piepline` is outside the sandbox) or without sandbox loopback blocking; they fail only because the sandbox returns `EPERM` instead of `ECONNREFUSED` for `127.0.0.1:1`.
- Changes are left uncommitted in the working tree as instructed.

## Concept table (43 entries)

Source: `packages/core/src/meaning/concepts.ts` (43 distinct concept names, 43 icon names, all verified against the 135 keys of `ICONS` in `packages/render/src/remotion/icons/data.ts` by `packages/core/test/meaning/icons.test.ts`):

| # | Concept | Icon |
| --- | --- | --- |
| 1 | `money` | `money` |
| 2 | `salary` | `salary` |
| 3 | `time` | `clock` |
| 4 | `calendar` | `calendar` |
| 5 | `growth` | `growth` |
| 6 | `decline` | `decline` |
| 7 | `data` | `bar-chart` |
| 8 | `ai` | `ai` |
| 9 | `code` | `code` |
| 10 | `tech` | `laptop` |
| 11 | `phone` | `phone` |
| 12 | `news` | `news` |
| 13 | `social` | `chat` |
| 14 | `people` | `people` |
| 15 | `team` | `team` |
| 16 | `person` | `person` |
| 17 | `work` | `briefcase` |
| 18 | `company` | `company` |
| 19 | `learn` | `learn` |
| 20 | `idea` | `idea` |
| 21 | `success` | `trophy` |
| 22 | `fail` | `cross` |
| 23 | `warning` | `warning` |
| 24 | `health` | `health` |
| 25 | `fitness` | `dumbbell` |
| 26 | `food` | `food` |
| 27 | `travel` | `plane` |
| 28 | `home` | `home` |
| 29 | `speed` | `speed` |
| 30 | `automation` | `gear` |
| 31 | `manual` | `hand` |
| 32 | `free` | `free` |
| 33 | `limit` | `limit` |
| 34 | `love` | `heart` |
| 35 | `happy` | `smile` |
| 36 | `sad` | `sad` |
| 37 | `india` | `india` |
| 38 | `world` | `globe` |
| 39 | `security` | `lock` |
| 40 | `launch` | `rocket` |
| 41 | `steps` | `steps` |
| 42 | `question` | `question` |
| 43 | `truth` | `check` |

## Hook scoring formula

`total = 0.40 × strength + 0.25 × standalone + 0.20 × payoff + 0.15 × delivery`, rounded to 3 decimals.

- **strength**: the highest matching signal among direct question `0.93`, contrast or before/after `0.88`, a number in the first 2 s `0.86`, an unexpected claim `0.82`, a one-line instruction `0.80`, otherwise `0.28`. Multiplied by `0.35` when the line needs earlier context (starts with `aur`, `and`, `but`, `lekin`, `so`, `toh`, ...), is an unfinished list or thought, or has a stumble (`um`, `uh`, a word said twice).
- **standalone**: `0.15` for those same three faults, `0.55` for a one-word line, else `0.95`.
- **payoff**: `0.10` for a fragment; else `0.95` if one of the next three non-question beats shares a concept, says a number or gives a verdict; `0.72` if there is such a beat with none of those; `0.10` for a question with no answer after it; `0.60` for a self-contained close.
- **delivery**: `0.6 × mean confidence + 0.25 × closeness of pace to 3 words/s + 0.15 / (1 + pauses over 350 ms) − 0.35 if a stumble`, clamped to 0 to 1. Pitch, volume and eye contact cannot be measured from a transcript; each candidate's `reasons` says so.

## Look-chooser rules (in order)

1. `data` — at least two `number` kinds
2. `explainer` — at least two `process`/`list` kinds, or a `learn`, `steps`, or `idea` concept
3. `wine` — `money`, `salary`, `company`, or `growth` concept
4. `marquee` — `ai`, `tech`, `code`, `phone`, `data`, or `internet` concept
5. `retro` — at least three `verdict_yes`, `verdict_no`, or `emphasis` kinds
6. `editorial` — at least two `question` kinds
7. `cinematic` — always (default)
8. `minimal` — always (fallback)

Every rule is written into `reason` as `matched`, `failed`, or `matched but unavailable or ineligible` / `failed but unavailable or ineligible`. In automatic mode, the first rule that matches **and** names a look in `available` whose `requires` the beats meet wins (else the first eligible look in `available`; throws `RangeError` if none is eligible).

**Operator's choice (after step 7):**

- If `available` is empty, `chooseLook` throws `RangeError("No look can be drawn: the available list is empty")`.
- If `requested` is not in `available`, `chooseLook` throws `RangeError("<requested> cannot be drawn today. Drawable: ...")`.
- If `requested` is in `available`, `chooseLook` returns `{ id: requested, how: "operator", rule: "operator", reason }` even when `missingRequirement(analysis, requested)` is non-null, noting `"It needs a <missing> beat and the speech has none, so the plan builder will refuse it."` followed by the rule trace. `buildEditPlan` then returns `{ ok: false, reason: "<look> requires a <missing> beat" }`.

## Example plan JSON (`packages/core/test/meaning/example.json`)

```json
{
  "schemaVersion": 1,
  "clipSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "cut": {
    "schemaVersion": 1,
    "sourceSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    "sourceDurationMs": 5500,
    "cutDurationMs": 5500,
    "settings": {
      "silenceThresholdDb": -32,
      "minSilenceMs": 450,
      "padMs": 120,
      "minKeepMs": 250,
      "joinFadeMs": 10
    },
    "kept": [
      {
        "sourceStartMs": 0,
        "sourceEndMs": 5500,
        "cutStartMs": 0
      }
    ],
    "removed": [],
    "verified": null
  },
  "transcript": {
    "schemaVersion": 1,
    "engine": {
      "name": "fake",
      "model": "manual",
      "modelSha256": null
    },
    "language": "hinglish",
    "cutDurationMs": 5500,
    "words": [
      {
        "heard": "Kya",
        "roman": "Kya",
        "language": "hi",
        "sourceStartMs": 0,
        "sourceEndMs": 460,
        "cutStartMs": 0,
        "cutEndMs": 460,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "aap",
        "roman": "aap",
        "language": "hi",
        "sourceStartMs": 500,
        "sourceEndMs": 960,
        "cutStartMs": 500,
        "cutEndMs": 960,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "jaante",
        "roman": "jaante",
        "language": "hi",
        "sourceStartMs": 1000,
        "sourceEndMs": 1460,
        "cutStartMs": 1000,
        "cutEndMs": 1460,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "hain",
        "roman": "hain",
        "language": "hi",
        "sourceStartMs": 1500,
        "sourceEndMs": 1960,
        "cutStartMs": 1500,
        "cutEndMs": 1960,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "kitna",
        "roman": "kitna",
        "language": "hi",
        "sourceStartMs": 2000,
        "sourceEndMs": 2460,
        "cutStartMs": 2000,
        "cutEndMs": 2460,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "paisa",
        "roman": "paisa",
        "language": "hi",
        "sourceStartMs": 2500,
        "sourceEndMs": 2960,
        "cutStartMs": 2500,
        "cutEndMs": 2960,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "bacha",
        "roman": "bacha",
        "language": "hi",
        "sourceStartMs": 3000,
        "sourceEndMs": 3460,
        "cutStartMs": 3000,
        "cutEndMs": 3460,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "hai?",
        "roman": "hai?",
        "language": "hi",
        "sourceStartMs": 3500,
        "sourceEndMs": 3960,
        "cutStartMs": 3500,
        "cutEndMs": 3960,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "40",
        "roman": "40",
        "language": "hi",
        "sourceStartMs": 4000,
        "sourceEndMs": 4460,
        "cutStartMs": 4000,
        "cutEndMs": 4460,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "lakh",
        "roman": "lakh",
        "language": "hi",
        "sourceStartMs": 4500,
        "sourceEndMs": 4960,
        "cutStartMs": 4500,
        "cutEndMs": 4960,
        "confidence": 0.95,
        "corrected": false
      },
      {
        "heard": "rupaye.",
        "roman": "rupaye.",
        "language": "hi",
        "sourceStartMs": 5000,
        "sourceEndMs": 5460,
        "cutStartMs": 5000,
        "cutEndMs": 5460,
        "confidence": 0.95,
        "corrected": false
      }
    ],
    "gaps": []
  },
  "aspects": ["9:16"],
  "framing": [
    {
      "schemaVersion": 1,
      "aspect": "9:16",
      "detector": "centre",
      "confidence": 1,
      "sourceWidth": 1080,
      "sourceHeight": 1920,
      "keys": [
        {
          "sourceMs": 0,
          "crop": {
            "left": 0,
            "top": 0,
            "right": 1,
            "bottom": 1
          },
          "face": null
        }
      ]
    }
  ],
  "beats": [
    {
      "id": "B1",
      "words": {
        "first": 0,
        "last": 7
      },
      "kinds": ["question"],
      "emphasis": 5,
      "numbers": [],
      "items": [],
      "comparison": null,
      "concepts": [
        {
          "name": "money",
          "icon": "money",
          "word": 5
        }
      ]
    },
    {
      "id": "B2",
      "words": {
        "first": 8,
        "last": 10
      },
      "kinds": ["number"],
      "emphasis": 8,
      "numbers": [
        {
          "words": {
            "first": 8,
            "last": 10
          },
          "value": 4000000,
          "unit": "rupees",
          "display": "40 lakh rupaye"
        }
      ],
      "items": [],
      "comparison": null,
      "concepts": [
        {
          "name": "money",
          "icon": "money",
          "word": 10
        }
      ]
    }
  ],
  "hook": {
    "candidates": [
      {
        "sourceStartMs": 0,
        "sourceEndMs": 3960,
        "firstWords": "Kya aap jaante hain kitna paisa bacha hai?",
        "scores": {
          "strength": 0.93,
          "standalone": 0.95,
          "payoff": 0.95,
          "delivery": 0.888
        },
        "total": 0.933,
        "reasons": [
          "Direct question",
          "Following statement B2 offers a possible payoff",
          "2.0 words/s, confidence 0.95, 0 pauses. Pitch, volume and eye contact unavailable."
        ]
      },
      {
        "sourceStartMs": 4000,
        "sourceEndMs": 5460,
        "firstWords": "40 lakh rupaye.",
        "scores": {
          "strength": 0.86,
          "standalone": 0.95,
          "payoff": 0.6,
          "delivery": 0.891
        },
        "total": 0.835,
        "reasons": [
          "Concrete number in the first two seconds",
          "Self-contained close",
          "2.1 words/s, confidence 0.95, 0 pauses. Pitch, volume and eye contact unavailable."
        ]
      }
    ],
    "chosen": 0,
    "title": {
      "first": 4,
      "last": 7
    },
    "firstCutMs": 2500
  },
  "look": {
    "id": "minimal",
    "how": "operator",
    "rule": "operator",
    "reason": "Operator chose minimal. data (two number beats) failed but unavailable or ineligible. explainer (two process/list kinds or learning, steps or idea) failed but unavailable or ineligible. wine (money, salary, company or growth) matched but unavailable or ineligible. marquee (technology concept) failed but unavailable or ineligible. retro (three verdict or emphasis kinds) failed but unavailable or ineligible. editorial (two questions) failed but unavailable or ineligible. cinematic (default) matched but unavailable or ineligible. minimal (fallback) matched"
  },
  "captions": {
    "mode": "phrase",
    "groups": [
      {
        "words": {
          "first": 0,
          "last": 1
        },
        "startMs": 0,
        "endMs": 960,
        "keyWords": []
      },
      {
        "words": {
          "first": 2,
          "last": 3
        },
        "startMs": 1000,
        "endMs": 1960,
        "keyWords": []
      },
      {
        "words": {
          "first": 4,
          "last": 5
        },
        "startMs": 2000,
        "endMs": 2960,
        "keyWords": [5]
      },
      {
        "words": {
          "first": 6,
          "last": 7
        },
        "startMs": 3000,
        "endMs": 3960,
        "keyWords": []
      },
      {
        "words": {
          "first": 8,
          "last": 9
        },
        "startMs": 4000,
        "endMs": 4960,
        "keyWords": [8]
      },
      {
        "words": {
          "first": 10,
          "last": 10
        },
        "startMs": 5000,
        "endMs": 5500,
        "keyWords": []
      }
    ]
  },
  "cutaways": [
    {
      "id": "C1",
      "beat": "B2",
      "graphic": "stat",
      "startMs": 4000,
      "endMs": 5500,
      "variant": 0
    }
  ],
  "camera": [],
  "sounds": [
    {
      "id": "S1",
      "effect": "pop",
      "hitMs": 2533,
      "gainDb": -8,
      "cause": {
        "change": "hook_cut",
        "ref": "B1"
      }
    },
    {
      "id": "S2",
      "effect": "click",
      "hitMs": 4033,
      "gainDb": -8,
      "cause": {
        "change": "cutaway_in",
        "ref": "C1"
      }
    },
    {
      "id": "S3",
      "effect": "sparkle",
      "hitMs": 5433,
      "gainDb": -14,
      "cause": {
        "change": "number_land",
        "ref": "B2"
      }
    }
  ],
  "decisions": [
    {
      "stage": "window",
      "subject": "cut",
      "choice": "whole cut",
      "reason": "Keep the supplied edit intact",
      "rejected": ["trimming"]
    },
    {
      "stage": "hook",
      "subject": "B1",
      "choice": "Kya aap jaante hain kitna paisa bacha hai?",
      "reason": "Direct question. Following statement B2 offers a possible payoff. 2.0 words/s, confidence 0.95, 0 pauses. Pitch, volume and eye contact unavailable.",
      "rejected": ["40 lakh rupaye. (score 0.835, outside opening)"]
    },
    {
      "stage": "hook",
      "subject": "title",
      "choice": "kitna paisa bacha hai?",
      "reason": "Contiguous opening words around emphasis",
      "rejected": ["rewritten promise"]
    },
    {
      "stage": "hook",
      "subject": "first cut",
      "choice": "2500 ms",
      "reason": "Spoken onset in the hook interval, preferring emphasis",
      "rejected": ["off-word cut"]
    },
    {
      "stage": "beat",
      "subject": "B1",
      "choice": "question",
      "reason": "Emphasis on paisa by negation, number, concept and word length. money at word 5.",
      "rejected": ["plain statement"]
    },
    {
      "stage": "beat",
      "subject": "B2",
      "choice": "number",
      "reason": "Emphasis on 40 by negation, number, concept and word length. 40 lakh rupaye = 4000000, money at word 10.",
      "rejected": ["plain statement"]
    },
    {
      "stage": "look",
      "subject": "look",
      "choice": "minimal",
      "reason": "Operator chose minimal. data (two number beats) failed but unavailable or ineligible. explainer (two process/list kinds or learning, steps or idea) failed but unavailable or ineligible. wine (money, salary, company or growth) matched but unavailable or ineligible. marquee (technology concept) failed but unavailable or ineligible. retro (three verdict or emphasis kinds) failed but unavailable or ineligible. editorial (two questions) failed but unavailable or ineligible. cinematic (default) matched but unavailable or ineligible. minimal (fallback) matched",
      "rejected": ["automatic selection"]
    },
    {
      "stage": "caption",
      "subject": "captions",
      "choice": "phrase",
      "reason": "Use supplied groups and framing unchanged",
      "rejected": ["regrouping"]
    },
    {
      "stage": "cutaway",
      "subject": "B1",
      "choice": "hold footage",
      "reason": "Protect the opening face",
      "rejected": ["question"]
    },
    {
      "stage": "cutaway",
      "subject": "C1",
      "choice": "stat variant 0",
      "reason": "B2 leads with number",
      "rejected": ["plain footage"]
    },
    {
      "stage": "camera",
      "subject": "minimal",
      "choice": "hold",
      "reason": "No eligible phrase boundary",
      "rejected": ["punch"]
    },
    {
      "stage": "sound",
      "subject": "B1 hook_cut at 2500 ms",
      "choice": "S1 pop",
      "reason": "Table gain, one frame after the visible change",
      "rejected": ["on-frame transient"]
    },
    {
      "stage": "sound",
      "subject": "C1 cutaway_in at 4000 ms",
      "choice": "S2 click",
      "reason": "Table gain, one frame after the visible change",
      "rejected": ["on-frame transient"]
    },
    {
      "stage": "sound",
      "subject": "B2 number_tick at 4000 ms",
      "choice": "silence",
      "reason": "No table entry",
      "rejected": ["unmapped effect"]
    },
    {
      "stage": "sound",
      "subject": "B2 number_land at 5400 ms",
      "choice": "S3 sparkle",
      "reason": "Table gain, one frame after the visible change",
      "rejected": ["on-frame transient"]
    },
    {
      "stage": "sound",
      "subject": "C1 cutaway_out at 5500 ms",
      "choice": "silence",
      "reason": "No table entry",
      "rejected": ["unmapped effect"]
    }
  ]
}
```

## Contract problems in `packages/core/src/footage.ts`

None. No changes were needed or made to `packages/core/src/footage.ts`.
