import { it, expect, vi } from "vitest";
import { VideoId } from "@studio/core";
import { serviceError } from "../pipeline/failure";
import { withRetries } from "../local";
import { produceVideo } from "./orchestration";
import type { ProductionActivities, Problem } from "./types";

const input = { videoId: VideoId.parse("00000000-0000-4000-8000-000000000002") };
const problems: Problem[] = [
  { sceneId: "S1", ok: false, issues: [{ kind: "low_contrast", detail: "Dark title" }] },
];
function fake(failures = 0) {
  const ok = () => Promise.resolve({ ok: true as const });
  return {
    write: vi.fn(ok),
    plan: vi.fn(ok),
    voice: vi.fn(ok),
    render: vi.fn(() => Promise.resolve({ ok: true as const, files: [] })),
    check: vi.fn(() =>
      Promise.resolve({ ok: true as const, problems: failures-- > 0 ? problems : [] }),
    ),
    replan: vi.fn(),
    complete: vi.fn(),
    hold: vi.fn(),
  } satisfies ProductionActivities;
}

it.each([0, 1, 2, 3])("handles %i failed checks with at most two replans", async (failures) => {
  const acts = fake(failures);
  const result = await produceVideo(acts, input);
  expect(acts.write).toHaveBeenCalledOnce();
  expect(acts.voice).toHaveBeenCalledOnce();
  expect(acts.replan).toHaveBeenCalledTimes(Math.min(2, failures));
  expect(acts.render).toHaveBeenCalledTimes(Math.min(3, failures + 1));
  if (failures) expect(acts.plan).toHaveBeenNthCalledWith(2, { ...input, revision: 1, problems });
  if (failures === 3) {
    expect(result).toMatchObject({
      state: "needs_human",
      reason: "stage_failed",
    });
    if (result.state === "needs_human") expect(result.detail).toContain("Dark title");
    expect(acts.complete).not.toHaveBeenCalled();
    expect(acts.hold).toHaveBeenCalledOnce();
  } else {
    expect(result.state).toBe("rendered");
    expect(acts.complete).toHaveBeenCalledOnce();
    expect(acts.hold).not.toHaveBeenCalled();
  }
});

it.each(["write", "plan", "check"] as const)(
  "holds on a budget or schema stop at %s",
  async (stage) => {
    for (const reason of ["budget_exceeded", "stage_failed"] as const) {
      const spies = fake();
      const acts: ProductionActivities = spies;
      acts[stage] = () => Promise.resolve({ ok: false, reason, detail: "agent stopped" });
      expect(await produceVideo(acts, input)).toMatchObject({
        state: "needs_human",
        reason,
        detail: "agent stopped",
      });
      expect(spies.hold).toHaveBeenCalledOnce();
      expect(spies.complete).not.toHaveBeenCalled();
    }
  },
);

it("holds only after the runtime exhausts stage retries", async () => {
  const acts = fake();
  acts.render.mockRejectedValue(new Error("Encoder stalled"));
  const result = await produceVideo(withRetries(acts, { attempts: 3, backoffMs: 0 }), input);
  if (result.state === "needs_human") expect(result.detail).toContain("Encoder stalled");
  expect(acts.render).toHaveBeenCalledTimes(3);
  expect(acts.hold).toHaveBeenCalledOnce();
  expect(result).toMatchObject({
    state: "needs_human",
    reason: "stage_failed",
  });
});

it("keeps the class and connection code through a blank aggregate and an activity wrapper", async () => {
  const acts = fake();
  const cause = new AggregateError(
    [Object.assign(new TypeError(""), { code: "ECONNREFUSED" })],
    "",
  );
  acts.voice.mockRejectedValue(new Error("Activity failed", { cause }));
  const result = await produceVideo(withRetries(acts, { attempts: 2, backoffMs: 0 }), input);
  if (result.state !== "needs_human") throw new Error("Expected voice hold");
  expect(result.detail).toMatch(
    /Voicing the script failed after retries\. Activity failed.*AggregateError.*TypeError.*ECONNREFUSED/,
  );
});

it("keeps timeout guidance and strips database credentials through a serialized activity error", async () => {
  const acts = fake();
  const timeout = Object.assign(new Error("socket stalled"), { name: "TimeoutError" });
  const error = serviceError("database", "postgres://user:private@db.example/studio", timeout);
  if (!(error instanceof Error)) throw new Error("Expected an error");
  acts.write.mockRejectedValue(new Error("Activity failed", { cause: new Error(error.message) }));
  const result = await produceVideo(acts, input);
  if (result.state !== "needs_human") throw new Error("Expected a hold");
  expect(result.detail).toMatch(
    /database at db.example:5432.*pnpm stack:up.*DATABASE_URL.*TimeoutError.*socket stalled/,
  );
  expect(result.detail).not.toContain("private");
});
