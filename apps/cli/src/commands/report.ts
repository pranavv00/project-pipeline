import { weeklyReport } from "@studio/workflows";
import type { Command } from "../command";

export const reportCommand: Command = {
  name: "report",
  usage: "report --brand <slug> [--week YYYY-Www]",
  summary: "Print and save a brand's weekly performance report.",
  options: { brand: { type: "string" }, week: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("report needs --brand <slug>");
    out(
      await weeklyReport(
        rt,
        values.brand,
        typeof values.week === "string" ? values.week : undefined,
      ),
    );
    return 0;
  },
};
