Ported **135 drawings and six aliases** to Studio, with frame-driven animation and typed mappings for all 43 concepts defined in the Python reference.

[View the contact sheet](packages/render/docs/icons/sheet.jpg) · 280,228 bytes

I inspected every labelled icon. None appeared blank, clipped, or off-centre.

### Files changed

- `icons/data.ts` — SVG geometry and aliases.
- `icons/concepts.ts` — typed concept table and `iconForConcept()`.
- `icons/index.tsx` — reusable `Icon` component with size, colour, stroke width and optional draw-on animation.
- `icons/icons.test.tsx` — geometry, centring, mapping, animation and three-size tests.
- `icons/sheet.tsx` and `test/icons.render.ts` — Remotion contact sheet and browser-only test.
- `src/index.ts` — one public export line.

No existing schemas changed. No Python runtime dependency was introduced.

### Verification

| Command | Result |
|---|---|
| `pnpm exec vitest run packages/render/src/remotion/icons/icons.test.tsx` | 147 passed |
| `pnpm test:render packages/render/test/icons.render.ts` | 1 passed |
| `pnpm check` | Lint and typecheck passed. 1,876 tests passed, three expected failures, three timeouts. |

All three timed-out files passed individually with their original timeouts — `publishing.test.ts` (6), `run-day.test.ts` (3), and `world.test.ts` (2).

The full check was run once as requested. Changes remain uncommitted.