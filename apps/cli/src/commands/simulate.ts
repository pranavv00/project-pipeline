import { simulatePublishing } from "@studio/workflows";
import type { Command } from "../command";
export const simulateCommand: Command = {
  name: "simulate",
  usage: "simulate --days 14 [--faults]",
  summary: "Run isolated dry-run arrivals on a manual clock.",
  options: { days: { type: "string" }, faults: { type: "boolean" } },
  async run({ values, out, fail }) {
    const days = Number(values.days ?? 14);
    if (!Number.isSafeInteger(days) || days < 1) return fail("Use a positive whole number of days");
    const report = await simulatePublishing(days, values.faults === true);
    const { recovered, ...totals } = report;
    if (values.faults)
      out("instagram  recovered " + recovered + " held posts after account restoration");
    for (const [platform, r] of Object.entries(totals))
      out(
        `${platform}  expected ${r.expected}  posted ${r.posted}  held ${r.held}  missed ${r.missed}  doubled ${r.doubled}`,
      );
    return Object.values(totals).some((r) => r.missed || r.doubled) ? 1 : 0;
  },
};
