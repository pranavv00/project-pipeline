import { z } from "zod";
import { text, type Manifest } from "./shared";
/** Drawn icons a flow_chain step may carry. */
export const FLOW_ICONS = [
  "policy",
  "bank",
  "factory",
  "store",
  "wallet",
  "rupee",
  "phone",
  "chip",
  "cloud",
  "code",
  "truck",
  "user",
  "users",
  "shield",
  "globe",
  "receipt",
] as const;
export type FlowIcon = (typeof FLOW_ICONS)[number];

export const schema = z.strictObject({
  title: text(50).optional(),
  steps: z
    .array(
      z.strictObject({
        label: text(28),
        detail: text(40).optional(),
        icon: z.enum(FLOW_ICONS).optional(),
      }),
    )
    .min(2)
    .max(4),
});
export const manifest: Manifest<"flow_chain", z.infer<typeof schema>> = {
  id: "flow_chain",
  kind: "system",
  note: "2 to 4 steps of cause and effect, such as rule, then cost, then your bill.",
  actions: [],
  cues: () => [{ name: "relay_click", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
