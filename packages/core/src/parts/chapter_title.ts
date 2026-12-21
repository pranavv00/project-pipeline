import { z } from "zod";
import { text, type Manifest } from "./shared";
export const YearRange = z
  .strictObject({ from: z.int(), to: z.int() })
  .refine((y) => y.from <= y.to, "Years must run forward");
export const schema = z
  .strictObject({
    number: z.int().positive(),
    title: text(48),
    years: YearRange.optional(),
    ruler: YearRange,
  })
  .refine(
    (p) =>
      p.ruler.from < p.ruler.to &&
      (!p.years || (p.years.from >= p.ruler.from && p.years.to <= p.ruler.to)),
    "Keep the chapter years within a nonempty ruler",
  );
export const manifest: Manifest<"chapter_title", z.infer<typeof schema>> = {
  id: "chapter_title",
  kind: "structure",
  note: "Generated chapter number, title and years on the film ruler.",
  actions: ["slide"],
  cues: (p, a) =>
    p.years
      ? [
          { name: "card_in", atMs: 0 },
          { name: "ruler_slide", atMs: a[0]?.atMs ?? 420 },
        ]
      : [{ name: "card_in", atMs: 0 }],
  busiestAt: (_, durationMs, a) =>
    Math.min(durationMs - 1, Math.max(durationMs * 0.84, (a.at(-1)?.atMs ?? 0) + 360)),
  minMs: 1800,
  maxPerChapter: 1,
};
