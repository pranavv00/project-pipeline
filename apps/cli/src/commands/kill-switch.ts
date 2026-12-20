import { publishingPaused, setPublishingPaused } from "@studio/db";
import type { Command } from "../command";
export const killSwitchCommand: Command = {
  name: "kill-switch",
  usage: "kill-switch on|off|status",
  summary: "Pause or resume publishing across all brands.",
  async run({ args, rt, out, fail }) {
    const [value] = args;
    if (args.length !== 1 || !value || !["on", "off", "status"].includes(value))
      return fail("Use on, off or status");
    if (value !== "status") await setPublishingPaused(rt.db, value === "on", rt.clock.now());
    out(
      (await publishingPaused(rt.db))
        ? "Kill switch on. Publishing paused."
        : "Kill switch off. Publishing enabled.",
    );
    return 0;
  },
};
