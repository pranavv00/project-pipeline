import { listOpenAlerts } from "@studio/db";
import { alertText, deliverAlerts, telegramSink } from "@studio/workflows";
import type { Command } from "../command";

export const alertsCommand: Command = {
  name: "alerts",
  usage: "alerts [--send]",
  summary: "List open alerts and optionally send unsent alerts to Telegram.",
  options: { send: { type: "boolean" } },
  async run({ rt, args, values, out, fail }) {
    if (args.length) return fail("Usage: alerts [--send]");
    const alerts = await listOpenAlerts(rt.db);
    if (!alerts.length) out("No open alerts.");
    for (const alert of alerts) out(alert.id + "  " + alertText(alert));
    if (values.send) {
      const sink = telegramSink(process.env);
      const { sent, failed } = await deliverAlerts(rt, sink);
      out(sink ? `Sent ${sent} alerts.` : "Telegram is not configured. Nothing sent.");
      if (failed) return fail(`${failed} alert deliveries failed or were unconfirmed.`);
    }
    return 0;
  },
};
