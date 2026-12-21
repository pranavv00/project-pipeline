import { z } from "zod";
import { lateFrame, refuse, text, type Manifest } from "./shared";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(32),
    people: z.strictObject({ person: text(16), machine: text(16) }),
    messages: z
      .array(z.strictObject({ from: z.enum(["person", "machine"]), text: text(120) }))
      .min(1)
      .max(5)
      .describe("Our own words, never a real transcript"),
    msPerKey: z.int().min(12).max(200).default(32),
  })
  .superRefine((p, ctx) => {
    if (p.messages.reduce((n, m) => n + m.text.length, 0) > 320)
      refuse(ctx, "Keep the whole chat to 320 letters", ["messages"]);
  });
type Props = z.infer<typeof schema>;
const segments = new Intl.Segmenter("hi", { granularity: "grapheme" });
const PAUSE_MS = 420;
/** Every key struck, message by message. An anchored message waits for its word. */
export function chatKeys(p: Props, actions: readonly TimedAction[]) {
  const said = actions.filter((a) => a.action === "message").map((a) => a.atMs);
  let now = 500;
  return p.messages.map((m, i) => {
    now = Math.max(now, said[i] ?? 0);
    const keys = Array.from(segments.segment(m.text.replace(/\s+/g, " ")), ({ segment }, k) => ({
      segment,
      atMs: now + k * p.msPerKey,
    }));
    now = keys.at(-1)!.atMs + PAUSE_MS;
    return keys;
  });
}
const lastKey = (p: Props, a: readonly TimedAction[]) => chatKeys(p, a).at(-1)!.at(-1)!.atMs;
export const manifest: Manifest<"chat_window", Props> = {
  id: "chat_window",
  kind: "language",
  note: "A drawn chat between a person and a machine, typed in key by key, in our own words.",
  actions: ["message"],
  cues: (p, a) =>
    chatKeys(p, a).flatMap((keys) => keys.map(({ atMs }) => ({ name: "type_key", atMs }))),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, lastKey(p, a)),
  needsMs: (p, a) => lastKey(p, a) + 900,
  minMs: 2400,
  maxPerChapter: 3,
};
