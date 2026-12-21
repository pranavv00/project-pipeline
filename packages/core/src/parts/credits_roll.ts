import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  title: text(60),
  sections: z
    .array(
      z.strictObject({
        heading: text(48),
        rows: z
          .array(z.strictObject({ name: text(120), detail: text(80).optional() }))
          .min(1)
          .max(80),
      }),
    )
    .min(1)
    .max(8),
  /** Comes to rest in the middle of the frame when the roll ends. */
  closing: text(80),
});
type Props = z.infer<typeof schema>;

const cut = (s: string, max: number) => {
  const clean = s.trim().replace(/\s+/g, " ");
  return clean.length <= max ? clean : clean.slice(0, max - 1).trimEnd() + "…";
};

/** The credits of a film: every source it cites, once, under the words the caller supplies. */
export function creditsFrom(
  sources: readonly { url: string; title: string; publisher: string }[],
  words: { title: string; sources: string; closing: string },
  before: Props["sections"] = [],
): Props {
  const once = [...new Map(sources.map((s) => [s.url, s])).values()];
  const rows = once.map((s) => ({ name: cut(s.title, 120), detail: cut(s.publisher, 80) }));
  return schema.parse({
    title: words.title,
    sections: [...before, { heading: words.sources, rows }],
    closing: words.closing,
  });
}

export const manifest: Manifest<"credits_roll", Props> = {
  id: "credits_roll",
  kind: "structure",
  note: "The film's sources rolling up, filled from the script.",
  actions: [],
  cues: () => [{ name: "projector_start", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.4,
  // Under half a second a source is too fast to catch even one name.
  needsMs: (p) => 3000 + 500 * p.sections.reduce((n, s) => n + s.rows.length, 0),
  minMs: 4000,
  maxPerChapter: 1,
  filledByCode: true,
};
