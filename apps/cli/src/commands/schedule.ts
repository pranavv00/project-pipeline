import { failure, serviceError, manageSchedules } from "@studio/workflows";
import type { Command } from "../command";

export const scheduleCommand: Command = {
  name: "schedule",
  usage: "schedule status | sync",
  summary: "Inspect or reconcile daily brand schedules in Temporal.",
  async run({ args, rt, out, fail, values }) {
    const [action] = args;
    if (args.length !== 1 || (action !== "sync" && action !== "status"))
      return fail("Usage: pnpm studio schedule status | sync");
    try {
      const lines = await manageSchedules(rt.db, rt.config.temporal, action === "sync");
      out(lines.join("\n") || "No brands");
      return 0;
    } catch (error) {
      const problem = failure(serviceError("Temporal", rt.config.temporal.address, error));
      if (values.verbose && problem.stack) out(problem.stack);
      return fail(problem.detail);
    }
  },
};
