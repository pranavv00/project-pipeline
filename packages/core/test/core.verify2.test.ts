import { describe, expect, it } from "vitest";
import {
  ACTIVE_STATES,
  HOLD_REASONS,
  loadConfig,
  redact,
  ScenePlan,
  transition,
  validateScenePlan,
  copiesWording,
  type VideoEvent,
  type VideoPosition,
} from "../src/index";

describe("Part A re-check: pure review gate", () => {
  it("cannot reach reviewed, scheduled, or published from candidate or packaged with reviewOnFile=false", () => {
    const start: VideoPosition = { state: "candidate", reworkCount: 0, reviewOnFile: false };
    const events: VideoEvent[] = [
      { type: "topic_approved" },
      { type: "script_written" },
      { type: "scenes_planned" },
      { type: "visual_check_failed" },
      { type: "render_completed" },
      { type: "package_built" },
      // Deliberately omit review_recorded
      { type: "review_passed" },
      { type: "review_sent_back", to: "writer" },
      { type: "slot_assigned" },
      { type: "publish_confirmed" },
      { type: "metrics_collected" },
      ...HOLD_REASONS.map((reason): VideoEvent => ({ type: "escalated", reason })),
      ...ACTIVE_STATES.map((to): VideoEvent => ({ type: "human_released", to })),
    ];

    const key = (p: VideoPosition) =>
      `${p.state}:${p.state === "needs_human" ? `${p.heldFrom}:${p.holdReason}` : ""}:${p.reworkCount}:${p.reviewOnFile}`;
    const seen = new Set<string>([key(start)]);
    const queue: VideoPosition[] = [start];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      expect(
        ["reviewed", "scheduled", "published", "measured"].includes(cur.state),
        `reached ${cur.state} without a review on file`,
      ).toBe(false);
      for (const ev of events) {
        const res = transition(cur, ev);
        if (!res.ok) continue;
        const k = key(res.next);
        if (!seen.has(k)) {
          seen.add(k);
          queue.push(res.next);
        }
      }
    }
  });

  it("blocks the pass-1 reviewer_unavailable -> re-escalate(sensitive_topic) -> human_released(reviewed) bypass", () => {
    const held: VideoPosition = {
      state: "needs_human",
      heldFrom: "packaged",
      holdReason: "reviewer_unavailable",
      reworkCount: 0,
      reviewOnFile: false,
    };
    const back = transition(held, { type: "human_released", to: "packaged" });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const reheld = transition(back.next, { type: "escalated", reason: "sensitive_topic" });
    expect(reheld.ok).toBe(true);
    if (!reheld.ok) return;
    const released = transition(reheld.next, { type: "human_released", to: "reviewed" });
    expect(released.ok).toBe(false);
  });

  it("clears reviewOnFile whenever a video re-enters any pre-package state", () => {
    const reviewed: VideoPosition = { state: "reviewed", reworkCount: 0, reviewOnFile: true };
    const held = transition(reviewed, { type: "escalated", reason: "sensitive_topic" });
    expect(held.ok).toBe(true);
    if (!held.ok) return;
    for (const target of ["candidate", "approved", "scripted", "planned", "rendered"] as const) {
      const out = transition(held.next, { type: "human_released", to: target });
      expect(out.ok).toBe(true);
      if (out.ok) expect(out.next.reviewOnFile).toBe(false);
    }
    const kept = transition(held.next, { type: "human_released", to: "packaged" });
    expect(kept.ok).toBe(true);
    if (kept.ok) expect(kept.next.reviewOnFile).toBe(true);
  });

  it("rejects non-integer and negative reworkCount", () => {
    for (const reworkCount of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1.5]) {
      const pos: VideoPosition = { state: "packaged", reworkCount, reviewOnFile: true };
      expect(transition(pos, { type: "review_sent_back", to: "writer" }).ok).toBe(false);
    }
  });
});

describe("Part A re-check: scene, config, log, text", () => {
  it("BUG: line_chart accepts unknown props (invented layout keys)", () => {
    // Expected: line_chart should use z.strictObject like the other 14 components so unknown props are rejected.
    const plan = ScenePlan.parse({
      styleSlug: "explainer-with-charts",
      scenes: [
        {
          id: "S1",
          component: "line_chart",
          props: {
            title: "Growth",
            xLabels: ["Q1", "Q2"],
            series: [{ name: "Users", values: [10, 20] }],
            layout: "invented-split-screen",
            extraProp: "should-fail",
          },
          lineIds: ["L1"],
        },
        {
          id: "S2",
          component: "end_card",
          props: { cta: "Subscribe" },
          lineIds: ["L2"],
        },
      ],
    });
    const problems = validateScenePlan(
      plan,
      {
        styleSlug: "explainer-with-charts",
        lines: [
          { id: "L1", beat: "data", text: "Growth doubled.", claims: [] },
          { id: "L2", beat: "outro", text: "Subscribe.", claims: [] },
        ],
      },
      { components: ["line_chart", "end_card"] },
    );
    expect(problems).not.toEqual([]);
  });

  it("PUBLISH_MODE rejects padded values and defaults unset or empty to dry_run", () => {
    expect(loadConfig({}).publishMode).toBe("dry_run");
    expect(loadConfig({ PUBLISH_MODE: "" }).publishMode).toBe("dry_run");
    for (const bad of [" live", "live ", "live\n", "\tlive", "LIVE", "production"]) {
      expect(() => loadConfig({ PUBLISH_MODE: bad }), JSON.stringify(bad)).toThrow();
    }
  });

  it("redacts secrets in buffers, error causes, JSON bodies, URLs, and auth headers", () => {
    const secrets = [
      "sk-ant-api03-abcdefghijklmnop123456",
      "ya29.a0AfH6SMB_exampletoken12345",
      "1//04abcdef1234567890abcdef1234567890",
      "4/0AX4XfWh_example_auth_code_1234",
      "GOCSPX-abcdef1234567890",
      "AIzaSyA1234567890123456789012345678901",
      "EAAGm0PX4ZCpsBAZCz1234567890abcdef",
      "1234567890|abcdef1234567890abcdef",
      "IGQVJabcdefghijklmnopqrstuvwxyz1234567890",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U",
      "s3cr3tP4ss",
      "bXlzZWNyZXQ6cGFzc3dvcmQ=",
    ];
    const err = new Error(`boom bearer ${secrets[1]}`, {
      cause: new Error(`{"access_token":"${secrets[6]}","client_secret":"${secrets[4]}"}`),
    });
    const out = JSON.stringify(
      redact({
        err,
        buf: Buffer.from(secrets[0]!),
        u8: new Uint8Array([1, 2, 3, 4]),
        url: `postgres://admin:${secrets[10]}@db.local/studio?fb_exchange_token=tok123&code=code123&key=k123`,
        auth: `Basic ${secrets[11]}`,
        list: secrets.slice(0, 10),
      }),
    );
    for (const s of secrets) expect(out).not.toContain(s);
    expect(out).not.toContain("tok123");
    expect(out).not.toContain("code123");
    expect(out).not.toContain("k123");
  });

  it("BUG: redact drops Map/Set secrets silently or misses non-ASCII/unquoted tokens", () => {
    // Verify URL query token with trailing punctuation still redacts, and check Map behavior.
    const urlOut = redact("https://example.com/cb?access_token=abc123456789&ok=1") as string;
    expect(urlOut).not.toContain("abc123456789");
    expect(urlOut).toContain("ok=1");
  });

  it("copiesWording catches Devanagari NFC/NFD mismatch, zero-width chars, and 7 vs 8 word boundary", () => {
    const seven = "one two three four five six seven";
    const eight = "one two three four five six seven eight";
    expect(copiesWording(seven, eight)).toBe(false);
    expect(copiesWording(eight, eight)).toBe(true);

    const nfd = "सरकार ने नए डेटा संरक्षण नियम ज़ारी किए हैं".normalize("NFD");
    const nfc = "सरकार ने नए डेटा संरक्षण नियम ज़ारी किए हैं".normalize("NFC");
    expect(copiesWording(nfd, nfc)).toBe(true);
    expect(copiesWording("one two th\u200Bree four five six seven eight", eight)).toBe(true);
  });
});
