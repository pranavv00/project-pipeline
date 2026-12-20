import { MINUTE, redact } from "@studio/core";
import type { Alert } from "@studio/db";
import type { Runtime } from "../runtime";

export interface AlertSink {
  /** Return false only for a definite rejection. Throw if acceptance is unknown. */
  send(text: string): Promise<boolean>;
}

export class FakeAlertSink implements AlertSink {
  readonly messages: string[] = [];
  send(text: string) {
    this.messages.push(text);
    return Promise.resolve(true);
  }
}

/** Use plain text and never propagate a fetch error containing the bot URL. */
export function telegramSink(env: NodeJS.ProcessEnv): AlertSink | undefined {
  const token = env.TELEGRAM_BOT_TOKEN?.trim();
  const chat_id = env.TELEGRAM_CHAT_ID?.trim();
  if (!token || !chat_id) return undefined;
  // https://core.telegram.org/bots/api#sendmessage
  return {
    async send(text) {
      try {
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id, text: Array.from(text).slice(0, 4096).join("") }),
          signal: AbortSignal.timeout(10000),
          redirect: "error",
        });
        const body = (await response.json()) as { ok?: boolean };
        if (body.ok === false) return false;
        if (response.ok && body.ok === true) return true;
      } catch {
        // The request may already have been accepted.
      }
      throw new Error("Telegram delivery unconfirmed");
    },
  };
}

/** Share the redacted message between stdout and notifications. */
export function alertText(alert: Pick<Alert, "level" | "kind" | "message">) {
  return String(redact(`[${alert.level}] ${alert.kind} — ${alert.message}`)).replace(
    /\d{6,}:[\w-]{30,}/g,
    "[redacted]",
  );
}

type AlertRuntime = Pick<Runtime, "db" | "clock" | "log">;

/** Commit the claim before I/O so overlapping workers and CLI runs cannot double-send. */
export async function deliverAlerts(rt: AlertRuntime, sink?: AlertSink) {
  let sent = 0;
  let failed = 0;
  if (!sink) return { sent, failed };
  const { db, clock } = rt;
  const { rows } = await db.query<Pick<Alert, "id" | "level" | "kind" | "message">>(
    `SELECT id,level,kind,message FROM alerts
     WHERE acknowledged_at IS NULL AND delivery_claimed_at IS NULL ORDER BY created_at,id`,
  );
  for (const alert of rows) {
    const claim = await db.query(
      `UPDATE alerts SET delivery_claimed_at=$2
       WHERE id=$1 AND delivery_claimed_at IS NULL AND acknowledged_at IS NULL`,
      [alert.id, clock.now()],
    );
    if (!claim.rowCount) continue;
    let accepted: boolean;
    try {
      accepted = await sink.send(alertText(alert));
    } catch {
      // sendMessage has no idempotency key. Keep ambiguous attempts claimed.
      rt.log.warn("Alert delivery unconfirmed. Inspect Telegram before retrying.", {
        id: alert.id,
      });
      failed++;
      continue;
    }
    if (!accepted) {
      await db.query("UPDATE alerts SET delivery_claimed_at=NULL WHERE id=$1", [alert.id]);
      failed++;
      break;
    }
    await db.query("UPDATE alerts SET delivered_at=$2 WHERE id=$1", [alert.id, clock.now()]);
    sent++;
  }
  return { sent, failed };
}

/** Poll independently of publication work and drain the current pass before DB shutdown. */
export function startAlertDelivery(rt: AlertRuntime, sink?: AlertSink) {
  if (!sink) return () => Promise.resolve();
  const poll = async () => {
    try {
      const { failed } = await deliverAlerts(rt, sink);
      if (failed) rt.log.warn("Alert delivery failed", { failed });
    } catch {
      rt.log.warn("Could not process open alerts");
    }
  };
  let running: Promise<void> | undefined;
  const tick = () => {
    running ??= poll().finally(() => {
      running = undefined;
    });
  };
  tick();
  const timer = setInterval(tick, MINUTE);
  return () => {
    clearInterval(timer);
    return running ?? Promise.resolve();
  };
}
