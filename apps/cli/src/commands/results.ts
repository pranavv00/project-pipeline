import { getBrandBySlug, postResults, setResultSlots } from "@studio/db";
import type { Command } from "../command";

export const resultsCommand: Command = {
  name: "results",
  summary: "Show confirmed posts and observed performance.",
  usage: "results --brand <slug> [--slots on|off]",
  options: { brand: { type: "string" }, slots: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("results needs --brand <slug>");
    const brand = await getBrandBySlug(rt.db, values.brand);
    if (!brand) return fail("Unknown brand");
    if (values.slots !== undefined) {
      if (values.slots !== "on" && values.slots !== "off") return fail("Use --slots on or off");
      await setResultSlots(rt.db, brand.id, values.slots === "on");
      out("Posting time advice " + values.slots);
    }
    const mode = rt.config.publishMode;
    const rows = await postResults(rt.db, { brandId: brand.id, mode }, rt.clock.now());
    out(brand.name + " · " + mode);
    out("Title\tPlatform\tAge\tViews\tViews per hour\tMultiple");
    for (const row of rows)
      out(
        [
          row.title.replace(/\s+/g, " "),
          row.platform,
          row.ageHours.toFixed(1) + "h",
          row.views ?? "—",
          row.viewsPerHour?.toFixed(2) ?? "—",
          row.multiple === null ? "—" : row.multiple.toFixed(2) + "x",
        ].join("\t"),
      );
    if (!rows.length) out("No confirmed posts.");
    return 0;
  },
};
