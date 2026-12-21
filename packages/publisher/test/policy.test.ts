import { expect, it } from "vitest";
import type { PublicationHold } from "@studio/db";
import { MINUTE } from "@studio/core";
import {
  resumable,
  GATE,
  IG_GATE,
  STALE_CLAIM,
  CONFIRM_AFTER,
  UNKNOWN_RECHECK,
} from "../src/policy";

const account = { mode: "live", status: "active" } as const;
const held = {
  mode: "live",
  status: "held",
  project: "original",
  platform_post_id: null,
  updated_at: new Date(0),
} as const;
const context = { mode: "live", paused: false, project: "original", now: 15 * MINUTE } as const;
const operator = { ...context, operator: true } as const;
const cases = {
  // automatic, explicit release
  paused: [true, false],
  auth: [true, true],
  account: [true, true],
  unknown: [true, false],
  preflight: [false, true],
  brand: [false, true],
  processing: [false, true],
  quota: [false, true],
  refused: [false, true],
  absent: [false, true],
  lookup_failed: [false, true],
  unpublished: [false, true],
  unconfirmed: [false, true],
  stale: [false, false],
  review: [false, false],
  state: [false, false],
  unexplained: [false, false],
} satisfies Record<PublicationHold, [boolean, boolean]>;

it.each(Object.keys(cases) as PublicationHold[])("applies the %s hold policy", (reason) => {
  const p = {
    ...held,
    status_reason: reason,
    platform_post_id: reason === "unconfirmed" ? "receipt" : null,
  };
  const [automatic, manual] = cases[reason];
  expect(resumable(p, account, context)).toBe(automatic);
  expect(resumable(p, account, operator)).toBe(manual);
  expect(resumable(p, account, { ...context, paused: true })).toBe(reason === "unknown");
  expect(resumable(p, account, { ...operator, paused: true })).toBe(false);
  expect(resumable(p, { ...account, mode: "dry_run" }, context)).toBe(false);
  expect(resumable({ ...p, status: "scheduled" }, account, context)).toBe(false);
  expect(
    resumable({ ...p, platform_post_id: p.platform_post_id ? null : "receipt" }, account, operator),
  ).toBe(false);
  if (reason === "account" || reason === "auth") {
    for (const resume of [context, operator]) {
      expect(resumable(p, account, { ...resume, project: "other" })).toBe(false);
      expect(resumable(p, { ...account, status: "paused" }, resume)).toBe(false);
    }
  }
});

it.each([
  [-1, false],
  [0, true],
  [1, true],
] as const)("allows lookup at deadline %+i ms", (offset, expected) => {
  expect(
    resumable({ ...held, status_reason: "unknown" }, account, {
      ...context,
      now: 15 * MINUTE + offset,
    }),
  ).toBe(expected);
});

it("keeps preparation, claim recovery, lookup and confirmation windows distinct", () => {
  expect([GATE, IG_GATE, STALE_CLAIM, UNKNOWN_RECHECK, CONFIRM_AFTER]).toEqual(
    [30, 5, 30, 15, 15].map((n) => n * MINUTE),
  );
});
