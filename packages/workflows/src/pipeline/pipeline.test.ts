import { expect, it } from "vitest";
import { allowRehearsalScripts } from "@studio/agents";
import type { ReviewCheck } from "@studio/core";
import { listPublications, listReviews, setPublishingPaused, getVideo } from "@studio/db";
import { temporary } from "../../../media/src/ffmpeg/run";
import { offlineSources } from "../review/checks";
import { setup } from "./fixture";
import { runPipeline } from "./local";

function scenario(
  work: (s: Awaited<ReturnType<typeof setup>>) => Promise<void>,
  failures: ReviewCheck[] = [],
) {
  return temporary(async (dir) => {
    const s = await setup(dir, failures);
    try {
      await work(s);
    } finally {
      await s.rt.db.close();
    }
  });
}

it("joins duplicate research-to-measured runs and captures three ages per platform", () =>
  scenario(async ({ rt, id, options, driver }) => {
    const first = runPipeline(rt, id, options);
    expect(runPipeline(rt, id, options)).toBe(first);
    expect(await first).toEqual({ videoId: id, state: "measured" });
    expect(await runPipeline(rt, id, options)).toEqual(await first);
    expect(driver).toHaveBeenCalledTimes(1);
    const events = await rt.db.query<{ to_state: string }>(
      "SELECT to_state FROM video_events WHERE video_id=$1 ORDER BY id",
      [id],
    );
    expect(events.rows.map((row) => row.to_state)).toEqual([
      "candidate",
      "approved",
      "scripted",
      "planned",
      "rendered",
      "packaged",
      "packaged",
      "reviewed",
      "scheduled",
      "published",
      "measured",
    ]);
    expect(rt.publisher.fake!.youtube.posts).toHaveLength(1);
    expect(rt.publisher.fake!.instagram.posts).toHaveLength(1);
    const posts = await listPublications(rt.db, id);
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      const metrics = await rt.db.query<{ checkpoint: string }>(
        "SELECT checkpoint FROM metrics WHERE publication_id=$1 ORDER BY captured_at",
        [post.id],
      );
      expect(metrics.rows.map((m) => m.checkpoint)).toEqual(["24h", "72h", "7d"]);
    }
  }));
it("repairs the writer's rejected script and renders a new version", () =>
  scenario(
    async ({ rt, id, options, driver }) => {
      // Only the test rewrite cites the research lead directly.
      allowRehearsalScripts(rt.agents);
      const result = await runPipeline(rt, id, {
        ...options,
        review: {
          ...options.review,
          readSource: (url) =>
            url === "https://www.reddit.com/r/technology/comments/demo0/"
              ? Promise.resolve("Recorded source for the app store decision in India.")
              : offlineSources(url),
        },
      });
      expect(result, result.reason).toMatchObject({ state: "measured" });
      expect(driver).toHaveBeenCalledTimes(2);
      expect(await listReviews(rt.db, id)).toMatchObject([
        { sendBackTo: "writer" },
        { verdict: "pass" },
      ]);
    },
    ["facts"],
  ));
it("stops after three packaging send-backs", () =>
  scenario(
    async ({ rt, id, options, driver }) => {
      const result = await runPipeline(rt, id, options);
      expect(result.state).toBe("needs_human");
      expect(result.reason).toContain("review_exhausted");
      expect((await getVideo(rt.db, id))?.reworkCount).toBe(3);
      expect(driver).toHaveBeenCalledTimes(1);
      expect(await listPublications(rt.db, id)).toHaveLength(0);
    },
    ["policy", "policy", "policy", "policy"],
  ));
it("resumes past a crash, honors the switch at delivery and resumes on release", () =>
  scenario(async ({ rt, id, options, driver, clock }) => {
    await expect(
      runPipeline(rt, id, {
        ...options,
        onStage: (stage) => {
          if (stage === "publishing") throw new Error("crash");
        },
      }),
    ).rejects.toThrow("crash");
    const result = await runPipeline(rt, id, {
      ...options,
      wait: async (at) => {
        await setPublishingPaused(rt.db, true, clock.now());
        return options.wait(at);
      },
    });
    expect(result).toMatchObject({
      state: "scheduled",
      stoppedAt: "publishing",
    });
    expect(result.reason).toContain("kill switch");
    expect(rt.publisher.fake!.youtube.posts).toHaveLength(0);
    expect(rt.publisher.fake!.instagram.posts).toHaveLength(0);
    await setPublishingPaused(rt.db, false, clock.now());
    expect(await runPipeline(rt, id, options)).toMatchObject({ state: "measured" });
    expect(driver).toHaveBeenCalledTimes(1);
    expect(await listReviews(rt.db, id)).toHaveLength(1);
  }));

it.each(["quality", "sameness"] as const)("repairs %s without rewriting the script", (check) =>
  scenario(
    async ({ rt, id, options, driver }) => {
      expect(await runPipeline(rt, id, options)).toMatchObject({ state: "measured" });
      expect(driver).toHaveBeenCalledTimes(2);
      const { rows } = await rt.db.query<{ kind: string }>(
        "SELECT kind FROM artifacts WHERE video_id=$1",
        [id],
      );
      expect(rows.filter((a) => a.kind === "script")).toHaveLength(1);
      expect(rows.filter((a) => a.kind === "scene_plan")).toHaveLength(check === "quality" ? 1 : 2);
    },
    [check],
  ),
);

it("does not reapprove a topic returned to the editor", () =>
  scenario(
    async ({ rt, id, options }) => {
      const result = await runPipeline(rt, id, options);
      expect(result.state).toBe("needs_human");
      expect(result.reason).toContain("Repair brand_fit");
      expect(await listPublications(rt.db, id)).toHaveLength(0);
    },
    ["brand_fit"],
  ));
