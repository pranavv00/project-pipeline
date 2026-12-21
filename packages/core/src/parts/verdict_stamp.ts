import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z.strictObject({
  claim: text(110),
  verdict: z.enum(["false", "misleading", "partly_true", "true", "unproven"]),
  basis: text(90).optional(),
});
export const manifest: Manifest<"verdict_stamp", z.infer<typeof schema>> = {
  id: "verdict_stamp",
  kind: "document",
  note: "A popular claim and the verdict the evidence gives, with its basis.",
  actions: [],
  cues: () => [{ name: "stamp", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
