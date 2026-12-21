import { brandDay, startOfDay } from "@studio/workflows";
import { getBrandBySlug, listAgentUsage, type AgentUsageLine } from "@studio/db";
import { DAY, HOUR } from "@studio/core";
import type { Command } from "../command";

/** One aligned table: calls, tokens, the share read from cache, and cost. */
export function usageTable(title: string, lines: readonly AgentUsageLine[]): string {
  const rows = lines.map((l) => [
    l.name.length > 44 ? l.name.slice(0, 43).trimEnd() + "…" : l.name,
    String(l.runs),
    l.inputTokens.toLocaleString("en-US"),
    l.inputTokens ? Math.round((100 * l.cachedInputTokens) / l.inputTokens) + "%" : "-",
    l.outputTokens.toLocaleString("en-US"),
    "$" + l.costUsd.toFixed(2),
  ]);
  const table = [[title, "calls", "input", "cached", "output", "cost"], ...rows];
  const widths = table[0]!.map((_, i) => Math.max(...table.map((row) => row[i]!.length)));
  return table
    .map((row) =>
      row.map((cell, i) => (i ? cell.padStart(widths[i]!) : cell.padEnd(widths[i]!))).join("  "),
    )
    .join("\n");
}

export const usageCommand: Command = {
  name: "usage",
  usage: "usage --brand <slug> [--day YYYY-MM-DD]",
  summary: "Show agent tokens and cost for a day, by role and by video.",
  options: { brand: { type: "string" }, day: { type: "string" } },
  async run({ values, rt, out, fail }) {
    if (typeof values.brand !== "string") return fail("usage needs --brand <slug>");
    const brand = await getBrandBySlug(rt.db, values.brand);
    if (!brand) return fail("Unknown brand " + values.brand);
    const day = typeof values.day === "string" ? values.day : brandDay(rt.clock.now(), brand);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)))
      return fail("--day takes a date such as 2026-12-22");
    // One of these UTC hours falls on that day in every time zone.
    const at = [12, 0, 23]
      .map((hour) => new Date(Date.parse(day) + hour * HOUR))
      .find((time) => brandDay(time, brand) === day)!;
    const from = startOfDay(at, brand);
    const range = { from, to: new Date(from.getTime() + DAY) };
    const roles = await listAgentUsage(rt.db, brand.id, range, "role");
    if (!roles.length) {
      out(`No agent calls for ${brand.slug} on ${day}`);
      return 0;
    }
    out(usageTable("role", roles));
    out("");
    out(usageTable("video", await listAgentUsage(rt.db, brand.id, range, "video")));
    const cost = roles.reduce((sum, l) => sum + l.costUsd, 0);
    out("");
    out(`${brand.slug} ${day}: $${cost.toFixed(2)}`);
    return 0;
  },
};
