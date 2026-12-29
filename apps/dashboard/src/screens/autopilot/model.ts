// Autopilot's counts and words, kept free of React so they can be tested on their own.
import type { readResearch } from "@studio/db";
import { count, label } from "../../ui/format";
import type { Tone } from "../../ui/tone";

export type Research = Awaited<ReturnType<typeof readResearch>>;
type Item = Research["ideas"][number];

const VERDICT: Record<string, [Tone, string]> = {
  approved: ["done", "Approved"],
  shortlisted: ["pending", "Shortlisted"],
  pending: ["working", "With the editor"],
  rejected: ["danger", "Passed on"],
};

/**
 * What happened to one item. Research reads far more than the editor rules on, so once its day is
 * over an item without a ruling was not picked. Only while research runs can one still be ruled on.
 */
export function verdictWords(
  item: Pick<Item, "verdict" | "ruled">,
  { today, run }: { today: boolean; run: Pick<NonNullable<Research["run"]>, "status"> | undefined },
): [Tone, string] {
  if (item.verdict === "pending" && !(today && run?.status === "running"))
    return today && !run ? ["neutral", "Waiting for research"] : ["neutral", "Not picked"];
  // The scout sets repeats aside before the editor sees them.
  if (item.verdict === "rejected" && !item.ruled) return ["neutral", "Repeat"];
  return VERDICT[item.verdict] ?? ["neutral", label(item.verdict)];
}

/** The answer at the top: how many ideas the editor ruled on today, never how many items were read. */
export function ideasTitle({
  ruled,
  read,
  runs,
}: {
  ruled: number;
  read: number;
  runs: (Research["run"] | undefined)[];
}) {
  if (ruled) return `${count(ruled)} ${ruled === 1 ? "idea" : "ideas"} today`;
  if (runs.some((r) => r?.status === "running")) return "Research is running";
  return read || runs.some(Boolean) ? "No ideas today" : "Research has not run today";
}
