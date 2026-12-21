import { z } from "zod";
import { lateFrame, stepTimes, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z.strictObject({
  people: z
    .array(z.strictObject({ name: text(40), dates: text(20), role: text(40) }))
    .min(2)
    .max(4),
});
type Props = z.infer<typeof schema>;
/** When each person arrives. */
export const portraitTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.people.length, 420, actions, "reveal", 160);
export const manifest: Manifest<"portrait_initials", Props> = {
  id: "portrait_initials",
  kind: "people",
  note: "Two to four people side by side as initials, name, dates and role. Never a face.",
  actions: ["reveal"],
  cues: (p, a) => portraitTimes(p, a).map((atMs) => ({ name: "card_in", atMs })),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, portraitTimes(p, a).at(-1)! + 400),
  needsMs: (p, a) => portraitTimes(p, a).at(-1)! + 1200,
  minMs: 2400,
  maxPerChapter: 2,
};
