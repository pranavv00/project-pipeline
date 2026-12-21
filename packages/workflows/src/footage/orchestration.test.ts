import { describe, expect, it, vi } from "vitest";
import { VideoId } from "@studio/core";
import { withRetries } from "../local";
import type { Problem } from "../production/types";
import { editFootage } from "./orchestration";
import type { FootageActivities, FootageStart } from "./types";

const input = { videoId: VideoId.parse("00000000-0000-4000-8000-000000000006") };
const problems: Problem[] = [
  { sceneId: "S1", ok: false, issues: [{ kind: "low_contrast", detail: "Dark title" }] },
];

function fake(
  options: {
    start?: Partial<FootageStart>;
    failures?: number;
    crashOnce?: keyof FootageActivities;
  } = {},
) {
  const events: string[] = [];
  const eventKeys = new Set<string>();
  const artifacts = new Set<string>();
  let crashed = false;
  let failures = options.failures ?? 0;

  function recordEvent(name: string, revision = 0) {
    const key = `${name}:${revision}`;
    if (!eventKeys.has(key)) {
      eventKeys.add(key);
      events.push(name);
    }
  }
  function maybeCrash(name: keyof FootageActivities) {
    if (options.crashOnce === name && !crashed) {
      crashed = true;
      throw new Error("crash");
    }
  }

  const acts = {
    start: vi.fn<FootageActivities["start"]>(() =>
      Promise.resolve({
        state: "approved" as const,
        feedback: null,
        blocked: null,
        released: false,
        ...options.start,
      }),
    ),
    prepare: vi.fn<FootageActivities["prepare"]>(() => {
      artifacts.add("cut");
      artifacts.add("framing");
      artifacts.add("transcript");
      recordEvent("script_written");
      maybeCrash("prepare");
      return Promise.resolve({ ok: true });
    }),
    plan: vi.fn<FootageActivities["plan"]>(({ revision }) => {
      artifacts.add(`plan:${revision}`);
      artifacts.add(`subtitles:${revision}`);
      artifacts.add(`plan-check:${revision}`);
      recordEvent("scenes_planned", revision);
      maybeCrash("plan");
      return Promise.resolve({ ok: true });
    }),
    render: vi.fn<FootageActivities["render"]>(({ revision }) => {
      artifacts.add(`render:${revision}`);
      artifacts.add(`sound_mix:${revision}`);
      artifacts.add(`render-check:${revision}`);
      maybeCrash("render");
      return Promise.resolve({ ok: true, files: [] });
    }),
    check: vi.fn<FootageActivities["check"]>(({ revision }) => {
      artifacts.add(`frame-check:${revision}`);
      maybeCrash("check");
      return Promise.resolve({ ok: true, problems: failures-- > 0 ? problems : [] });
    }),
    replan: vi.fn<FootageActivities["replan"]>(({ revision }) => {
      recordEvent("visual_check_failed", revision);
      maybeCrash("replan");
      return Promise.resolve();
    }),
    complete: vi.fn<FootageActivities["complete"]>(({ revision }) => {
      recordEvent("render_completed", revision);
      maybeCrash("complete");
      return Promise.resolve();
    }),
    hold: vi.fn<FootageActivities["hold"]>(({ reason }) => {
      recordEvent(`escalated:${reason}`);
      maybeCrash("hold");
      return Promise.resolve();
    }),
  } satisfies FootageActivities;

  return { events, artifacts, acts };
}

function run(acts: FootageActivities) {
  return editFootage(withRetries(acts, { attempts: 3, backoffMs: 0 }), input);
}

describe("editFootage", () => {
  it("applies script_written, scenes_planned and render_completed in order on the happy path", async () => {
    const { events, acts } = fake();
    const result = await run(acts);
    expect(result).toEqual({ ...input, state: "rendered", files: [] });
    expect(events).toEqual(["script_written", "scenes_planned", "render_completed"]);
  });

  it.each(["prepare", "plan", "render", "check", "complete"] as const)(
    "a crash in %s after it wrote writes nothing twice",
    async (stage) => {
      const { events, artifacts, acts } = fake({ crashOnce: stage });
      const result = await run(acts);
      expect(result.state).toBe("rendered");
      expect(events).toEqual(["script_written", "scenes_planned", "render_completed"]);
      expect(artifacts.size).toBe(10);
    },
  );

  it("holds operator_correction when the start is blocked", async () => {
    const { acts } = fake({ start: { blocked: "Fix the words" } });
    const result = await run(acts);
    expect(result).toMatchObject({
      state: "needs_human",
      reason: "operator_correction",
      detail: "Fix the words",
    });
    expect(acts.prepare).not.toHaveBeenCalled();
  });

  it("holds a prepare refusal with its sentence", async () => {
    const { acts } = fake();
    acts.prepare.mockResolvedValue({
      ok: false,
      reason: "stage_failed",
      detail: "Choose a recording with a microphone track.",
    });
    const result = await run(acts);
    expect(result).toMatchObject({
      state: "needs_human",
      reason: "stage_failed",
      detail: "Choose a recording with a microphone track.",
    });
    expect(acts.plan).not.toHaveBeenCalled();
  });

  it("holds sensitive_topic from prepare and passes checkSensitive false after a release", async () => {
    const first = fake();
    first.acts.prepare.mockResolvedValue({
      ok: false,
      reason: "sensitive_topic",
      detail: "x",
    });
    expect(await run(first.acts)).toMatchObject({
      state: "needs_human",
      reason: "sensitive_topic",
    });
    expect(first.acts.prepare).toHaveBeenCalledWith({ ...input, checkSensitive: true });

    const second = fake({ start: { released: true } });
    expect((await run(second.acts)).state).toBe("rendered");
    expect(second.acts.prepare).toHaveBeenCalledWith({ ...input, checkSensitive: false });
  });

  it("a failing plan check holds before rendering", async () => {
    const { acts } = fake();
    acts.plan.mockResolvedValue({
      ok: false,
      reason: "stage_failed",
      detail: "The plan broke 1 craft rule: caption_group_size (x).",
    });
    const result = await run(acts);
    expect(result).toMatchObject({
      state: "needs_human",
      reason: "stage_failed",
      detail: "The plan broke 1 craft rule: caption_group_size (x).",
    });
    expect(acts.render).not.toHaveBeenCalled();
  });

  it.each([0, 1, 2, 3])(
    "handles %i failed frame checks with at most two replans",
    async (failures) => {
      const { acts } = fake({ failures });
      const result = await run(acts);
      expect(acts.replan).toHaveBeenCalledTimes(Math.min(2, failures));
      expect(acts.render).toHaveBeenCalledTimes(Math.min(3, failures + 1));
      if (failures === 3) {
        expect(result.state).toBe("needs_human");
        if (result.state === "needs_human") {
          expect(result.reason).toBe("stage_failed");
          expect(result.detail.startsWith("Frame check failed after two repairs. ")).toBe(true);
        }
      } else {
        expect(result.state).toBe("rendered");
      }
      if (failures === 1) {
        expect(acts.plan).toHaveBeenNthCalledWith(2, {
          ...input,
          revision: 1,
          feedback: "S1 Dark title",
        });
      }
    },
  );

  it("at planned without feedback renders the stored plan without planning", async () => {
    const { acts } = fake({ start: { state: "planned" } });
    const result = await run(acts);
    expect(result.state).toBe("rendered");
    expect(acts.plan).not.toHaveBeenCalled();
    expect(acts.render).toHaveBeenCalledOnce();
  });

  it("a send-back to the scene planner plans revision 1 with the reviewer's reason", async () => {
    const { acts } = fake({
      start: { state: "scripted", feedback: "sameness: Repair sameness" },
    });
    const result = await run(acts);
    expect(result.state).toBe("rendered");
    expect(acts.plan).toHaveBeenNthCalledWith(1, {
      ...input,
      revision: 1,
      feedback: "sameness: Repair sameness",
    });
  });
});
