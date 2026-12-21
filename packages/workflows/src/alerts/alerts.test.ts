import { createLogger, ManualClock } from "@studio/core";
import { listOpenAlerts, raiseAlert } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { expect, it, vi } from "vitest";
import { deliverAlerts, FakeAlertSink, startAlertDelivery, telegramSink } from "./index";

it("sends a redacted alert once across worker and CLI passes without acknowledging it", async () => {
  const db = await createTestDb();
  const rt = { db, clock: new ManualClock("2026-12-21"), log: createLogger(vi.fn()) };
  try {
    await raiseAlert(db, {
      level: "warning",
      kind: "auth",
      message: "Reconnect Bearer secretTest12345",
    });
    expect(await deliverAlerts(rt, telegramSink({}))).toEqual({ sent: 0, failed: 0 });
    const sink = new FakeAlertSink();
    const stop = startAlertDelivery(rt, sink);
    await Promise.all([stop(), deliverAlerts(rt, sink)]);
    expect(await deliverAlerts(rt, sink)).toEqual({ sent: 0, failed: 0 });
    expect(sink.messages).toEqual(["[warning] auth — Reconnect [redacted]"]);
    expect(await listOpenAlerts(db)).toHaveLength(1);
    await raiseAlert(db, { level: "critical", kind: "stopped", message: "Research stopped" });
    expect((await deliverAlerts(rt, { send: () => Promise.resolve(false) })).failed).toBe(1);
    expect((await deliverAlerts(rt, sink)).sent).toBe(1);
    await raiseAlert(db, { level: "critical", kind: "unknown", message: "Unknown outcome" });
    expect(
      (await deliverAlerts(rt, { send: () => Promise.reject(new Error("timeout")) })).failed,
    ).toBe(1);
    expect((await deliverAlerts(rt, sink)).sent).toBe(0);
  } finally {
    await db.close();
  }
});

it("posts plain text to sendMessage and checks Telegram's response", async () => {
  const post = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(Response.json({ ok: false }));
  vi.stubGlobal("fetch", post);
  try {
    const sink = telegramSink({ TELEGRAM_BOT_TOKEN: "fixture", TELEGRAM_CHAT_ID: "-42" })!;
    expect(await sink.send("Test")).toBe(true);
    expect(post).toHaveBeenCalledWith(
      "https://api.telegram.org/botfixture/sendMessage",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ chat_id: "-42", text: "Test" }),
      }),
    );
    expect(await sink.send("Test")).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
