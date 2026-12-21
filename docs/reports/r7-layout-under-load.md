**Fixed and verified.** The TypeScript demo passed on its first scene plan under deliberate delays. All 3,478 decoded video frames across both aspect ratios matched the lead’s successful rerun.

## Cause

The saved production records revealed two separate problems.

- **The initial failure was an image decode.** S2 passed. S3 landscape returned `Cannot decode frame` after 10,409 ms, against a 10,000 ms FFmpeg timeout. The successful rerun took 406 ms. I reproduced the failure by delaying FFmpeg for 11 seconds on the identical PNG. The original checker discarded the process error, so the historical timeout remains strongly supported but unconfirmed.
- **The repairs introduced the broken headline.** The recorded `source_card` became a `headline_card`. At 132 px, `experimental` measured 867.34 px in an 863 px column. The fitter accepted the split. At 125 px, the word fits whole.

Delaying bundled fonts by 600 ms produced identical layout at both speeds. The existing font-loading mechanism worked correctly.

## Changes

| File | Change |
|---|---|
| `packages/agents/src/roles/check-frames.ts` | Retry the identical image once on decoder timeout or temporary startup failure. Surface persistent process errors. |
| `packages/agents/test/production-roles.test.ts` | Verify recovery and persistent timeout handling. |
| `packages/render/src/layout/text.ts` | Add optional `keepWords` fitting and prevent balancing from introducing splits. |
| `packages/render/src/remotion/components/headline-card.tsx` | Enable whole-word fitting for headlines. |
| `packages/render/test/layout.test.ts` | Cover the exact headline and minimum-size behavior. |
| `packages/render/test/layout-load.render.ts` | Compare browser boxes, line breaks, actual fonts and decoded H.264 frames under delayed font loading. Verify missing fonts stop rendering. |
| `packages/render/docs/layout-under-load.md` | Record the investigation, reproduction and production evidence. |

No persisted schemas changed.

## Verification

| Command | Result |
|---|---|
| `pnpm typecheck` | Passed |
| `pnpm check` | 111 files passed, 1,734 tests passed, 3 expected failures |
| `pnpm test:render` | 8 files passed, 847 tests passed |

The browser regression failed before the fix with `experiment al` and passed afterward.

I ran the demo with 600 ms font delays and an 11-second delay on S3’s landscape decode.

```sh
pnpm studio produce --brand demo --video fb9e1a63-d779-4296-883e-9266f2849327
```

The actual output included:

```text
Rendered 9:16 and 16:9
Frame check passed
```

```text
Took 3 min 33 s
```

All 22 stills matched byte for byte. The decoder retried the same S3 PNG exactly once.

## Repairs and remaining scope

The first repair received only the S3 decode finding. The second received `EXPERIMENT / AL`, but `offlinePlan` rebuilds the scenes and selects alternatives without measuring word widths. Both selected the same replacement headline.

I left planner behavior unchanged, as requested. `packages/agents/src/roles/plan-scenes.ts` should preserve unaffected scenes and exclude previously failed choices.

I did not compare audio, exercise live agents or publishing, or rerun the entire four-topic day. The production verification covered the requested TypeScript topic in dry-run mode.

Changes remain uncommitted in the worktree.