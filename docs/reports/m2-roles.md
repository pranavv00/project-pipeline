Implemented all three production roles. **`pnpm check` passed** with 430 tests across 31 files. Changes are uncommitted and confined to the assigned files.

| File | Delivered |
|---|---|
| `write-script.ts` | Native-language writer, source and number checks, beat ordering, duration, originality and deterministic offline scripts |
| `plan-scenes.ts` | Component selection, scene validation, sourced chart and stat checks, repair feedback and offline planning |
| `check-frames.ts` | Image attachments, exact scene coverage and offline FFmpeg checks for corrupt, incorrectly sized, flat and transparent frames |
| `roles/index.ts` | Appended exports |
| `production-roles.test.ts` | 47 tests covering retries, recordings, injection resistance and 126 offline topic/style/language combinations |
| `fixtures/agents/{writer,scene_planner}/` | Four script and plan pairs covering both demo styles, Hindi and Hinglish |

**Handoff to the lead**

- Add `ROLE_NOTES` entries for `writer`, `scene_planner` and `vision_check`. Suggested notes include controller rules, styles and the brand’s production guide, plus niche and lessons for the writer.
- `validateScenePlan` requires an end card only when the style allows one. Both demo styles include it. The core contracts remain unchanged.
- The language check uses heuristics. Offline scripts are generic rehearsals, and recordings use fictional demo sources. Live model execution and MP4 rendering were outside this worker’s scope.