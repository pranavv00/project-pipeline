import { join, relative } from "node:path";
import { DEFAULT_BRAIN_DIR, noteFolder, weeklyReport } from "@studio/workflows";
import type { Command } from "../command";

export const reportCommand: Command = {
  name: "report",
  usage: "report --brand <slug> [--week YYYY-Www]",
  summary: "Print and save a brand's weekly performance report.",
  options: { brand: { type: "string" }, week: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("report needs --brand <slug>");
    const markdown = await weeklyReport(
      rt,
      values.brand,
      typeof values.week === "string" ? values.week : undefined,
    );
    out(markdown);
    // The heading names the week the report was written for, including the default week.
    const week = /· (\d{4}-W\d{2}) ·/.exec(markdown)?.[1];
    if (week) {
      const path = join(
        noteFolder(DEFAULT_BRAIN_DIR, values.brand, rt.config.publishMode),
        "reports",
        week + ".md",
      );
      out("");
      out("Saved to " + relative(process.cwd(), path));
    }
    return 0;
  },
};
