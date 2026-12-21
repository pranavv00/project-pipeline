import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { runTuring } from "../sim/turing";
import type { CueAt, TimedAction } from "../cues";

/** More steps than this lose the viewer before the machine halts. */
const MAX_STEPS = 40;
const symbol = z.string().regex(/^[^\s]$/u, "One visible character");
const state = text(5);
export const schema = z
  .strictObject({
    title: text(50).optional(),
    tape: z
      .string()
      .regex(/^\S{1,24}$/)
      .describe("One character per cell; the rest of the tape is blank"),
    head: z.int().min(-8).max(31).default(0),
    blank: symbol.default("0"),
    start: state,
    halt: state.default("HALT"),
    rules: z
      .array(
        z.strictObject({
          state,
          read: symbol,
          write: symbol,
          move: z.enum(["L", "R", "N"]),
          next: state,
        }),
      )
      .min(1)
      .max(8),
    msPerStep: z.int().min(240).max(1500).default(520),
  })
  .superRefine((p, ctx) => {
    const cases = p.rules.map((r) => r.state + " " + r.read);
    const twice = cases.findIndex((c, i) => cases.indexOf(c) !== i);
    if (twice >= 0)
      return refuse(ctx, `State ${cases[twice]} has two rules, so the machine cannot choose`, [
        "rules",
        twice,
      ]);
    const run = runTuring(p, MAX_STEPS);
    if (run.missing)
      refuse(ctx, `No rule for state ${run.missing.state} reading ${run.missing.read}`, ["rules"]);
    else if (!run.halted) refuse(ctx, `The machine must halt within ${MAX_STEPS} steps`, ["rules"]);
  });
type Props = z.infer<typeof schema>;
/** The whole run, from the starting tape to the halt. */
export const tapeRun = (p: Props) => runTuring(p, MAX_STEPS).configs;
export const tapeTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(tapeRun(p).length - 1, p.msPerStep, actions);
const haltsAt = (p: Props, actions: readonly TimedAction[]) =>
  (tapeTimes(p, actions).at(-1) ?? 0) + p.msPerStep;
export const manifest: Manifest<"tape_machine", Props> = {
  id: "tape_machine",
  kind: "system",
  note: "A Turing machine that really runs the given rule table until it halts.",
  actions: ["step"],
  cues: (p, a): CueAt[] => [
    ...tapeTimes(p, a).map((atMs) => ({ name: "tape_step" as const, atMs })),
    { name: "bell", atMs: haltsAt(p, a) },
  ],
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, haltsAt(p, a)),
  needsMs: (p, a) => haltsAt(p, a) + 800,
  minMs: 3000,
  maxPerChapter: 2,
};
