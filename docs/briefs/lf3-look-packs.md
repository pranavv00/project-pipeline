Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: every Studio video, for any topic, short or long, should have the craft of a documentary built entirely in code: a look per era, every narration line animated literally, timed subtitles, an open-source voice, a generated score and a sound for every action, in a pipeline that does not break. The design is `docs/design/motion-engine.md`. Read it in full first; the section named below is your part of it.

Design section 4, and the texture part of section 1. Starts after lf1 is on `main`.

## Read

lf1's `packages/core/src/look-pack.ts`, `packages/render/src/looks/` (the texture layer, the `engraving` pack and its recipe), `render/src/remotion/transitions.tsx`, `render/src/tokens.ts`, `render/src/style-previews.ts`, and the five style looks. https://www.remotion.dev/docs/gpu and https://www.remotion.dev/docs/performance on what is slow without a GPU.

## Yours

`packages/render/src/looks/packs/` except `engraving.ts`, `looks/make-textures.ts` (new recipes only; keep `engraving` byte for byte), `packages/render/public/textures/`, `render/src/remotion/transitions.tsx` (per-pack transitions), the style looks turned into packs (`render/src/tokens.ts` and the look definitions it reads), `render/src/look-sheets.ts` (new) and its CLI command `apps/cli/src/commands/look-sheets.ts`, and their tests.

## Build

1. Packs: `photo_print` (black-and-white print, halftone grain, slow Ken Burns drift, "illustration" label on drawn images), `crt_green` (phosphor green, scanlines, slight bloom drawn as a precomputed glow image, not a blur filter), `winter` (icy blue, cold grain), `amber_crt`, `neural_navy` (dark navy, cyan and gold glow), and two packs for topics with no era: `studio_clean` and `newsroom`.
2. Each pack's textures made by its recipe with FFmpeg, deterministic, committed with output. No per-frame `filter`, `feTurbulence` or `mask-image`.
3. Per-pack transitions: an engraving page turn, a projector flicker, a CRT power-on, a glitch, a cross-dissolve. Each is a pure function of the frame.
4. The five existing style looks become packs with the same values; a test shows every existing style still renders identical stills (compare hashes before and after).
5. `pnpm studio look-sheets` renders one contact sheet per pack: every part on `main`, in both aspects, into `packages/render/docs/looks/<pack>/sheet.jpg`.

## Tests

Every pack parses and applies over a brand's tokens without losing the brand's handle or caption treatment; every pack's text and ground pass WCAG 4.5:1 contrast (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio) for body text; a texture tile at the same seed and frame is identical.

## Report, in addition to the usual

Seconds per frame of each pack's texture layer on this machine. The sheets, looked at by you, and what you changed after looking.
