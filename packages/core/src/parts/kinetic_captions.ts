import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  /** Words from the line to set in the accent colour. */
  highlight: z.array(text(24)).max(6).default([]),
});
export const manifest: Manifest<"kinetic_captions", z.infer<typeof schema>> = {
  id: "kinetic_captions",
  kind: "text",
  note: "The words themselves, large. For a line with no better visual.",
  actions: [],
  cues: () => [{ name: "tick", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
