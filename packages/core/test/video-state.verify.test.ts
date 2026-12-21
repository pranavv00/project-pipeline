import { describe, expect, it } from "vitest";
import {
  ACTIVE_STATES,
  HOLD_REASONS,
  MAX_REWORKS,
  releaseTargets,
  transition,
  type ActiveState,
  type HoldReason,
  type VideoEvent,
  type VideoPosition,
} from "../src/video-state";

const held = (
  heldFrom: ActiveState,
  holdReason: HoldReason,
  reworkCount = 0,
  reviewOnFile = false,
): VideoPosition => ({ state: "needs_human", heldFrom, holdReason, reworkCount, reviewOnFile });

// The gate no longer depends on the hold reason, so these build release targets
// for a video with no review on file, which is what each test is about.
const unreviewedTargets = (heldFrom: ActiveState) =>
  releaseTargets({ heldFrom, reviewOnFile: false });

describe("video-state adversarial checks", () => {
  it("never lets a packaged video held for non-review reasons approve directly to reviewed", () => {
    for (const reason of [
      "reviewer_unavailable",
      "budget_exceeded",
      "stage_failed",
      "stale_topic",
      "publish_unconfirmed",
      "operator_correction",
    ] as const) {
      expect(unreviewedTargets("packaged"), reason).not.toContain("reviewed");
      expect(
        transition(held("packaged", reason), { type: "human_released", to: "reviewed" }).ok,
        reason,
      ).toBe(false);
    }
  });

  it("never lets a hold from any state before packaged jump to reviewed or scheduled", () => {
    const prePackaged: ActiveState[] = ["candidate", "approved", "scripted", "planned", "rendered"];
    for (const from of prePackaged) {
      for (const reason of HOLD_REASONS) {
        const targets = unreviewedTargets(from);
        expect(targets, `${from}:${reason}`).not.toContain("reviewed");
        expect(targets, `${from}:${reason}`).not.toContain("scheduled");
      }
    }
  });

  it("cannot jump straight from packaged to scheduled or published via release", () => {
    for (const reason of HOLD_REASONS) {
      const targets = unreviewedTargets("packaged");
      expect(targets, reason).not.toContain("scheduled");
    }
  });

  it("hardcodes the send-back cap at 3 even if MAX_REWORKS were changed", () => {
    let pos: VideoPosition = { state: "packaged", reworkCount: 0, reviewOnFile: true };
    for (let i = 1; i <= 3; i++) {
      const r = transition(pos, { type: "review_sent_back", to: "packager" });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.next.reworkCount).toBe(i);
      const rebuilt = transition(r.next, { type: "package_built" });
      expect(rebuilt.ok).toBe(true);
      if (!rebuilt.ok) return;
      // A rebuilt package needs its own review before the reviewer can rule again.
      const reviewed = transition(rebuilt.next, { type: "review_recorded" });
      expect(reviewed.ok).toBe(true);
      if (!reviewed.ok) return;
      pos = reviewed.next;
    }
    expect(MAX_REWORKS).toBe(3);
    expect(transition(pos, { type: "review_sent_back", to: "packager" }).ok).toBe(false);
  });

  it("keeps holdReason and heldFrom intact on escalation from every active state", () => {
    for (const state of ACTIVE_STATES) {
      for (const reason of HOLD_REASONS) {
        const r = transition(
          { state, reworkCount: 2, reviewOnFile: false },
          { type: "escalated", reason },
        );
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.next).toEqual({
            state: "needs_human",
            heldFrom: state,
            holdReason: reason,
            reworkCount: 2,
            reviewOnFile: false,
          });
        }
      }
    }
  });

  it("refuses human_released with a non-active state even if forced past TypeScript", () => {
    const badEvent = { type: "human_released", to: "published" } as unknown as VideoEvent;
    for (const from of ACTIVE_STATES) {
      for (const reason of HOLD_REASONS) {
        expect(transition(held(from, reason), badEvent).ok).toBe(false);
      }
    }
  });

  // Found by the verifier, now fixed: VideoPosition did not track whether a completed review exists. A video
  // held at `packaged` because the reviewer was unavailable can be released back
  // to `packaged`, then re-escalated with `sensitive_topic` (or `awaiting_approval`,
  // `reviewer_unsure`, `review_exhausted`) without the reviewer ever running, and
  // then approved straight to `reviewed` -> `scheduled` -> `published`.
  it("cannot bypass an unavailable reviewer by releasing to packaged and re-escalating with sensitive_topic", () => {
    const step1 = transition(held("packaged", "reviewer_unavailable"), {
      type: "human_released",
      to: "packaged",
    });
    expect(step1.ok).toBe(true);
    if (!step1.ok) return;

    const step2 = transition(step1.next, { type: "escalated", reason: "sensitive_topic" });
    expect(step2.ok).toBe(true);
    if (!step2.ok) return;

    const bypass = transition(step2.next, { type: "human_released", to: "reviewed" });
    expect(bypass.ok).toBe(false);
  });

  // Found by the verifier, now fixed: `transition` did not validate `reworkCount` against NaN or negative values.
  // Passing `reworkCount: NaN` slips past `reworkCount >= MAX_REWORKS` because
  // `NaN >= 3` is false, allowing infinite send-backs.
  it("refuses review_sent_back when reworkCount is NaN or negative", () => {
    expect(
      transition(
        { state: "packaged", reworkCount: Number.NaN, reviewOnFile: true },
        { type: "review_sent_back", to: "writer" },
      ).ok,
    ).toBe(false);
    expect(
      transition(
        { state: "packaged", reworkCount: -1, reviewOnFile: true },
        { type: "review_sent_back", to: "writer" },
      ).ok,
    ).toBe(false);
  });
});
