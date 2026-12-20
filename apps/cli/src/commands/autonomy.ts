import { AutonomyMode } from "@studio/core";
import type { Command } from "../command";
export const autonomyCommand: Command = {
  name: "autonomy",
  usage: "autonomy --brand <slug> --mode <mode>",
  summary: "Set approve_all, approve_flagged or automatic.",
  options: { brand: { type: "string" }, mode: { type: "string" } },
  async run({ values, rt, out, fail }) {
    const mode = AutonomyMode.safeParse(values.mode);
    if (typeof values.brand !== "string" || !mode.success)
      return fail("Specify --brand and --mode approve_all, approve_flagged or automatic");
    const result = await rt.db.query(
      "UPDATE brands SET autonomy_mode=$2,updated_at=$3 WHERE slug=$1",
      [values.brand, mode.data, rt.clock.now()],
    );
    if (!result.rowCount) return fail("Unknown brand");
    out(values.brand + " " + mode.data);
    return 0;
  },
};
