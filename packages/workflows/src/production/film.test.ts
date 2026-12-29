import { writeFile } from "node:fs/promises";
import { expect, it, vi } from "vitest";
import {
  ManualClock,
  RENDER_SIZES,
  RenderedVideo,
  REVIEW_CHECKS,
  ScenePlan,
  Script,
  VideoPackage,
  type FilmOutline,
  type FrameCheck,
  type ReviewCheck,
  type VideoId,
} from "@studio/core";
import { applyVideoEvent, getLatestArtifact, getVideo, listArtifacts } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import type { AgentRequest, ChapterDraft } from "@studio/agents";
import { DiskStore } from "@studio/storage";
import { temporary } from "@studio/media/ffmpeg";
import type { FilmRequest } from "@studio/render/driver";
import { createRuntime, type Runtime } from "../runtime";
import { runReview, type ReviewOptions } from "../review/activities";
import { runProduction } from "./local";

const chapter = (title: string, year: number, look: "engraving" | "crt_green" | "winter") => ({
  kind: "chapter" as const,
  title,
  years: { from: year, to: year },
  look,
  mood: "wonder" as const,
  seconds: 20,
  cover: ["What was built"],
});
const outline: FilmOutline = {
  title: "The Counting Machines",
  hook: "The first machine that could count was never finished.",
  ruler: { from: 1800, to: 2000 },
  chapters: [
    chapter("The Engine", 1837, "engraving"),
    chapter("The Terminal", 1964, "crt_green"),
    chapter("The Freeze", 1974, "winter"),
  ],
};
const YEARS = [1837, 1964, 1974];

/** Six sourced lines for the chapter with this id. */
function draft(id: string): ChapterDraft {
  const year = YEARS[Number(id.slice(1)) - 1]!;
  const url = "https://example.com/" + id;
  const fact = `The machine was described in ${year} by its builder.`;
  const texts = [
    `In ${year} the builder described a new machine.`,
    "It moved every number through a row of small wheels.",
    "Each wheel turned the next one after a full circle.",
    "Nobody had asked a machine to carry a number before.",
    "The workshop closed before the last wheel was cut.",
    "The drawings stayed in a drawer and waited for someone.",
  ];
  return {
    lines: texts.map((text, i) => ({
      id: `L${i + 1}`,
      text,
      claims: i ? [] : [{ text: fact, sourceUrl: url, passageId: id + "-p1" }],
    })),
    sources: [
      {
        url,
        title: "Notes on the machine",
        publisher: "Example Archive",
        passages: [{ id: id + "-p1", text: fact }],
      },
    ],
    quotes: [],
  };
}

const chapterIn = (prompt: string) => /"id":"(C\d+)"/.exec(prompt.replaceAll("&quot;", '"'))![1]!;
const sceneIds = (prompt: string) =>
  Array.from(prompt.matchAll(/"sceneId":"(S\d+)"/g), ([, id]) => id!);

interface World {
  rt: Runtime;
  calls: string[];
  render: ReturnType<typeof vi.fn<typeof fakeRender>>;
  run: () => ReturnType<typeof runProduction>;
}

async function fakeRender({ film, voice, aspect, prefix, store }: FilmRequest) {
  const scenes = film.chapters.flatMap((c) => c.scenes);
  const stills = [];
  for (const { id } of scenes) {
    const storageKey = `${prefix}/${id}.png`;
    await store.put(storageKey, Buffer.from("image"));
    stills.push({ sceneId: id, storageKey });
  }
  const storageKey = prefix + "/video.mp4";
  await store.put(storageKey, Buffer.from("movie"));
  const video = RenderedVideo.parse({
    ...RENDER_SIZES[aspect],
    aspect,
    storageKey,
    fps: 30,
    durationMs: voice.durationMs,
    videoCodec: "h264",
    audioCodec: "aac",
    sizeBytes: 5,
    loudnessLufs: -14,
    scenes: scenes.map(({ id, startMs, endMs }) => ({ sceneId: id, startMs, endMs })),
  });
  return { video, stills };
}

/** A runtime whose researched roles answer from the drafts above. `answer` overrides one call. */
async function world(
  work: (w: World) => Promise<void>,
  answer: (request: AgentRequest<unknown>, calls: string[]) => unknown = () => undefined,
) {
  await temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const rt = await createRuntime(
        {},
        { db, clock: new ManualClock("2026-12-21T08:00:00Z"), store: new DiskStore(dir) },
      );
      const real = rt.agents.run.bind(rt.agents);
      const calls: string[] = [];
      rt.agents.run = async <T>(request: AgentRequest<T>) => {
        const { role, prompt } = request;
        calls.push(role === "writer" ? "writer " + chapterIn(prompt) : role);
        let output = await answer(request as AgentRequest<unknown>, calls);
        if (output === undefined) {
          if (role === "film_outliner") output = outline;
          else if (role === "writer") output = draft(chapterIn(prompt));
          else if (role === "claim_checker") output = verdicts(prompt, () => true);
          else if (role === "vision_check") output = frames(prompt, []);
          else return real(request);
        }
        const parsed = request.schema.parse(output);
        expect(request.check?.(parsed)).toBeUndefined();
        return { output: parsed } as Awaited<ReturnType<typeof real<T>>>;
      };
      const render = vi.fn(fakeRender);
      await work({
        rt,
        calls,
        render,
        run: () =>
          runProduction(rt, {
            brandSlug: "demo",
            topic: "How machines learned to count",
            styleSlug: "documentary",
            film: { chapters: 3, minutes: 1, render },
            cacheDir: dir + "/scenes",
            retry: { attempts: 2, backoffMs: 0 },
          }),
      });
    } finally {
      await db.close();
    }
  });
}

function verdicts(prompt: string, supported: (text: string) => boolean) {
  const json = /<data source="lines">\s*(\[.*\])\s*<\/data>/s.exec(prompt)![1]!;
  const lines = JSON.parse(json) as { line: number; text: string; claims: { passage: string }[] }[];
  return {
    verdicts: lines.map(({ line, text, claims }) => ({
      line,
      verdict: !supported(text) ? "unsupported" : claims.length ? "supported" : "no_fact",
      evidence: claims.map(({ passage }) => passage.split("\n")[0]!),
      problem: "",
    })),
  };
}

function frames(prompt: string, bad: readonly string[]): FrameCheck {
  return {
    aspect: "16:9",
    scenes: sceneIds(prompt).map((sceneId) => ({
      sceneId,
      ok: !bad.includes(sceneId),
      issues: bad.includes(sceneId)
        ? [{ kind: "blank_or_broken" as const, detail: "The picture is empty" }]
        : [],
    })),
  };
}

it("takes a topic to a rendered film in chapters, and a rerun repeats nothing", async () => {
  await world(async ({ rt, calls, render, run }) => {
    const result = await run();
    expect(result).toMatchObject({ state: "rendered", files: [{ aspect: "16:9" }] });
    const script = Script.parse(
      (await getLatestArtifact(rt.db, result.videoId, "script"))!.content,
    );
    expect(script.chapters!.map((c) => c.kind)).toEqual([
      "hook",
      "chapter",
      "chapter",
      "chapter",
      "credits",
    ]);
    const plan = ScenePlan.parse(
      (await getLatestArtifact(rt.db, result.videoId, "scene_plan"))!.content,
    );
    expect(plan.scenes.filter((s) => s.component === "chapter_title")).toHaveLength(3);
    expect(plan.scenes.flatMap((s) => s.lineIds)).toEqual(script.lines.map((l) => l.id));
    const before = [calls.length, (await listArtifacts(rt.db, result.videoId)).length];
    expect(await run()).toEqual(result);
    expect([calls.length, (await listArtifacts(rt.db, result.videoId)).length]).toEqual(before);
    expect(render).toHaveBeenCalledTimes(1);
  });
});

it("resumes at the first unwritten chapter after a crash", async () => {
  let crashed = false;
  await world(
    async ({ calls, run }) => {
      expect(await run()).toMatchObject({ state: "rendered" });
      expect(calls.filter((c) => c.startsWith("writer"))).toEqual([
        "writer C1",
        "writer C2",
        "writer C2",
        "writer C3",
      ]);
      expect(calls.filter((c) => c === "film_outliner")).toHaveLength(1);
    },
    ({ role, prompt }) => {
      if (role !== "writer" || chapterIn(prompt) !== "C2" || crashed) return undefined;
      crashed = true;
      throw new Error("The process died");
    },
  );
});

it("sends an unsupported claim back to its writer, then holds the film", async () => {
  await world(
    async ({ calls, render, run }) => {
      expect(await run()).toMatchObject({
        state: "needs_human",
        detail: expect.stringContaining("do not support") as string,
      });
      expect(calls.filter((c) => c.startsWith("writer"))).toEqual([
        "writer C1",
        "writer C2",
        "writer C2",
      ]);
      expect(render).not.toHaveBeenCalled();
    },
    ({ role, prompt }) =>
      role === "claim_checker" ? verdicts(prompt, (text) => !text.includes("1964")) : undefined,
  );
});

it("drops a hook that no passage supports", async () => {
  await world(
    async ({ rt, run }) => {
      const { videoId } = await run();
      const script = Script.parse((await getLatestArtifact(rt.db, videoId, "script"))!.content);
      expect(script.chapters![0]).toMatchObject({ id: "C1", kind: "chapter" });
      expect(script.lines.map((l) => l.text)).not.toContain(outline.hook);
    },
    ({ role, prompt }) =>
      role === "claim_checker" ? verdicts(prompt, (text) => text !== outline.hook) : undefined,
  );
});

it("redraws only a failing scene, and says its line in plain type if that fails too", async () => {
  let target: string | undefined;
  await world(
    async ({ rt, render, run }) => {
      const { videoId, state } = await run();
      expect(state).toBe("rendered");
      expect(render).toHaveBeenCalledTimes(3);
      const plans = (await listArtifacts(rt.db, videoId))
        .filter((a) => a.kind === "scene_plan")
        .sort((a, b) => a.version - b.version)
        .map((a) => ScenePlan.parse(a.content).scenes);
      expect(plans).toHaveLength(3);
      for (const [before, after] of [plans.slice(0, 2), plans.slice(1)] as const)
        expect(after!.filter((s, i) => s !== before![i] && s.id !== target)).toEqual(
          before!.filter((s) => s.id !== target),
        );
      const drawn = plans.map((scenes) => scenes.find((s) => s.id === target)!);
      expect(drawn[1]!.component).not.toBe(drawn[0]!.component);
      expect(drawn[2]).toMatchObject({
        component: "kinetic_captions",
        lineIds: drawn[0]!.lineIds,
      });
    },
    ({ role, prompt }, calls) => {
      if (role === "scene_planner" && prompt.includes("Replace this one scene"))
        return {
          scenes: [
            {
              id: "S1",
              component: "bullet_list",
              props: { title: "The machine", items: ["Row of wheels", "Carries numbers"] },
              lineIds: [target!.replace("S", "L")],
            },
          ],
        };
      if (role !== "vision_check") return undefined;
      // The sampled scene in the middle of the second chapter fails twice.
      target ??= sceneIds(prompt).find((id) => id.startsWith("S3") && id !== "S301");
      const looks = calls.filter((c) => c === "vision_check").length;
      return frames(prompt, looks < 3 && target ? [target] : []);
    },
  );
});

const reviewOptions: ReviewOptions = {
  readSource: (url) =>
    Promise.resolve(draft(url.split("/").at(-1)!).sources[0]!.passages![0]!.text),
  thumbnails: (_tokens, texts, dir) =>
    Promise.all(
      texts.map(async (text, i) => {
        const path = `${dir}/${i}.png`;
        await writeFile(path, text);
        return path;
      }),
    ),
  inspect: () => Promise.resolve({ frames: ["frame.png"], quality: [] }),
};

/** The reviewer's scores, all five except the ones given. */
function scored(low: Partial<Record<ReviewCheck, string>> = {}) {
  return {
    scores: Object.fromEntries(
      REVIEW_CHECKS.map((c) => [c, { score: low[c] ? 2 : 5, reason: low[c] ?? "Good" }]),
    ),
    confident: true,
    originalityIn: "script",
    thumbnail: 1,
    summary: "Read in full",
  };
}

it("packages, reviews and schedules a finished film for YouTube alone", async () => {
  await world(
    async ({ rt, run }) => {
      const { videoId } = await run();
      const { brandId } = (await getVideo(rt.db, videoId))!;
      await rt.db.query("UPDATE brands SET autonomy_mode='automatic' WHERE id=$1", [brandId]);
      const result = await runReview(rt, videoId, reviewOptions);
      expect(result).toMatchObject({ state: "reviewed" });
      const pkg = VideoPackage.parse((await getLatestArtifact(rt.db, videoId, "package"))!.content);
      expect(Object.keys(pkg.renders)).toEqual(["youtube"]);
      expect(pkg.description).toContain("https://example.com/C3");
      expect(pkg.description).toMatch(/^0:00 The Engine$/m);
      const posts = await rt.publisher.schedule(videoId);
      expect(posts.map((p) => p.platform)).toEqual(["youtube"]);
    },
    ({ role }) => (role === "reviewer" ? scored() : undefined),
  );
});

it("rewrites only the chapter a review names, with the review in hand", async () => {
  const seen: string[] = [];
  await world(
    async ({ rt, calls, run }) => {
      const { videoId } = await run();
      const result = await runReview(rt, videoId, reviewOptions);
      expect(result).toMatchObject({ state: "approved" });
      calls.length = 0;
      expect(await run()).toMatchObject({ videoId, state: "rendered" });
      expect(calls.filter((c) => c.startsWith("writer"))).toEqual(["writer C2"]);
      expect(calls).not.toContain("film_outliner");
      expect(seen.at(-1)).toContain("L303 is vague");
    },
    ({ role, prompt }) => {
      if (role === "writer") seen.push(prompt);
      return role === "reviewer" ? scored({ facts: "L303 is vague." }) : undefined;
    },
  );
});

/** The operator lets a held film go on from an earlier stage. */
async function release(
  { rt }: World,
  videoId: VideoId,
  to: "approved" | "scripted" | "planned",
  detail?: string,
) {
  const opts = { actor: "operator", detail, at: rt.clock.now() };
  if ((await getVideo(rt.db, videoId))!.state !== "needs_human")
    await applyVideoEvent(rt.db, videoId, { type: "escalated", reason: "stage_failed" }, opts);
  await applyVideoEvent(rt.db, videoId, { type: "human_released", to }, opts);
}
const written = (calls: string[]) => calls.filter((c) => c.startsWith("writer"));

it("writes only the unfinished chapters of a held film that the operator releases", async () => {
  let refuse = true;
  await world(
    async (w) => {
      const { videoId, state } = await w.run();
      expect(state).toBe("needs_human");
      refuse = false;
      w.calls.length = 0;
      await release(w, videoId, "approved");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(w.calls)).toEqual(["writer C2", "writer C3"]);
      expect(w.calls).not.toContain("film_outliner");
    },
    ({ role, prompt }) =>
      role === "claim_checker" && refuse
        ? verdicts(prompt, (text) => !text.includes("1964"))
        : undefined,
  );
});

it("writes a finished film again when the operator sends it back to writing", async () => {
  await world(async (w) => {
    const { videoId } = await w.run();
    w.calls.length = 0;
    await release(w, videoId, "approved");
    expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
    expect(written(w.calls)).toEqual(["writer C1", "writer C2", "writer C3"]);
    expect(w.calls).not.toContain("film_outliner");
  });
});

it("replans only the chapter the operator names, and tells the planner why", async () => {
  const seen: string[] = [];
  await world(
    async (w) => {
      const { videoId } = await w.run();
      const scenes = async () =>
        ScenePlan.parse((await getLatestArtifact(w.rt.db, videoId, "scene_plan"))!.content).scenes;
      const before = await scenes();
      w.calls.length = 0;
      seen.length = 0;
      await release(w, videoId, "scripted", "S303 is dull");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(w.calls)).toEqual([]);
      expect(w.calls).not.toContain("film_outliner");
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("S303 is dull");
      expect(await scenes()).toHaveLength(before.length);
    },
    ({ role, prompt }) => {
      if (role === "scene_planner") seen.push(prompt);
      return undefined;
    },
  );
});

it("shows the frame checker the scene an operator names in a finished plan", async () => {
  const looks: string[] = [];
  await world(
    async (w) => {
      const { videoId } = await w.run();
      expect(sceneIds(looks[0]!)).not.toContain("S302");
      looks.length = 0;
      await release(w, videoId, "planned", "S302 is cut off");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(sceneIds(looks[0]!)).toContain("S302");
      expect(looks[0]).toContain("S302 is cut off");
    },
    ({ role, prompt }) => {
      if (role === "vision_check") looks.push(prompt);
      return undefined;
    },
  );
});

it("keeps the asked length for a process that continues the film without it", async () => {
  let died = false;
  const prompts: string[] = [];
  await world(
    async (w) => {
      const { rt, render, run } = w;
      const { videoId, state } = await run();
      expect(state).toBe("needs_human");
      died = true;
      await release(w, videoId, "approved");
      await runProduction(rt, { brandSlug: "demo", videoId, film: { render } });
      expect(prompts.at(-1)).toBe(prompts[0]);
    },
    ({ role, prompt, scope }) => {
      if (role !== "film_outliner") return undefined;
      expect(scope.chapters).toBe(4);
      prompts.push(prompt);
      if (!died) throw new Error("The process died");
      return undefined;
    },
  );
});

it("drops an opening the review sends back and keeps every chapter", async () => {
  await world(
    async ({ rt, calls, run }) => {
      const { videoId } = await run();
      expect(await runReview(rt, videoId, reviewOptions)).toMatchObject({ state: "approved" });
      calls.length = 0;
      expect(await run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(calls)).toEqual([]);
      const script = Script.parse((await getLatestArtifact(rt.db, videoId, "script"))!.content);
      expect(script.chapters!.map((c) => c.kind)).not.toContain("hook");
    },
    ({ role }) => (role === "reviewer" ? scored({ facts: "L101 is not supported." }) : undefined),
  );
});

it("keeps the written chapters when the check of the opening fails", async () => {
  let down = true;
  await world(
    async (w) => {
      const { videoId, state } = await w.run();
      expect(state).toBe("needs_human");
      expect(written(w.calls)).toHaveLength(3);
      down = false;
      w.calls.length = 0;
      await release(w, videoId, "approved");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(w.calls)).toEqual([]);
    },
    ({ role, prompt }) => {
      if (down && role === "claim_checker" && prompt.includes(outline.hook))
        throw new Error("The checker is down");
      return undefined;
    },
  );
});

it("follows the operator's note alone once an older review was acted on", async () => {
  const seen: string[] = [];
  await world(
    async (w) => {
      const { videoId } = await w.run();
      await runReview(w.rt, videoId, reviewOptions);
      expect(await w.run()).toMatchObject({ state: "rendered" });
      w.calls.length = 0;
      seen.length = 0;
      await release(w, videoId, "scripted", "S403 is dull");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(seen).toHaveLength(1);
      // The operator's note is an instruction, so it is never inside a data block.
      expect(seen[0]!.replace(/<data [\s\S]*?<\/data>/g, "")).toContain("S403 is dull");
      expect(seen[0]).not.toContain("L303 is vague");
    },
    ({ role, prompt }) => {
      if (role === "scene_planner") seen.push(prompt);
      return role === "reviewer" ? scored({ facts: "L303 is vague." }) : undefined;
    },
  );
});

it("redraws a scene that the finished voice leaves standing still", async () => {
  const redraws: string[] = [];
  const over = (component: string, props: object, ...lineIds: string[]) => ({
    id: "S" + lineIds[0]!.slice(1),
    component,
    props,
    lineIds,
    transition: "cut",
  });
  await world(
    async ({ rt, run }) => {
      const { videoId, state } = await run();
      expect(state).toBe("rendered");
      expect(redraws).toHaveLength(1);
      expect(redraws[0]).toMatch(/every 6 seconds\. The voice takes \d+\.\d s here/);
      const { scenes } = ScenePlan.parse(
        (await getLatestArtifact(rt.db, videoId, "scene_plan"))!.content,
      );
      expect(scenes.find((s) => s.id === "S302")!.component).toBe("typewriter_page");
    },
    ({ role, prompt }) => {
      if (role !== "scene_planner" || chapterIn(prompt) !== "C2") return undefined;
      if (prompt.includes("Replace this one scene")) {
        redraws.push(prompt);
        const page = over(
          "typewriter_page",
          { text: "Each wheel turned the next" },
          "L302",
          "L303",
        );
        const typed = { lineId: "L303", word: "turned", occurrence: 1, action: "type" };
        return { scenes: [{ ...page, anchors: [typed] }] };
      }
      return {
        scenes: [
          over("headline_card", { headline: "A row of small wheels" }, "L302", "L303"),
          over("kinetic_captions", { highlight: [] }, "L304"),
          over("headline_card", { headline: "The workshop closed" }, "L305"),
          over("kinetic_captions", { highlight: [] }, "L306"),
        ],
      };
    },
  );
});

/** Whether the check of the spoken opening is up, and which chapter's writer is down. */
interface Faults {
  opening?: boolean;
  chapter?: string;
}
const faulty =
  (faults: Faults, review?: string, seen: string[] = []) =>
  ({ role, prompt }: AgentRequest<unknown>) => {
    if (role === "writer") seen.push(prompt);
    if (role === "writer" && faults.chapter === chapterIn(prompt)) throw new Error("Writer down");
    if (role === "claim_checker" && faults.opening && prompt.includes(outline.hook))
      throw new Error("Checker down");
    return role === "reviewer" && review ? scored({ facts: review }) : undefined;
  };

it("finishes a rewrite of the whole film that stopped part way", async () => {
  const faults: Faults = {};
  await world(async (w) => {
    const { videoId } = await w.run();
    const note = "Make the whole film calmer";
    faults.chapter = "C3";
    await release(w, videoId, "approved", note);
    expect(await w.run()).toMatchObject({ state: "needs_human" });
    faults.chapter = undefined;
    w.calls.length = 0;
    await release(w, videoId, "approved", note);
    expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
    expect(written(w.calls)).toEqual(["writer C3"]);
  }, faulty(faults));
});

it("rewrites every chapter for a note about the whole film, then once is enough", async () => {
  const faults: Faults = { opening: true };
  const seen: string[] = [];
  await world(
    async (w) => {
      const { videoId, state } = await w.run();
      expect(state).toBe("needs_human");
      w.calls.length = seen.length = 0;
      await release(w, videoId, "approved", "Make the whole film calmer");
      expect(await w.run()).toMatchObject({ state: "needs_human" });
      expect(written(w.calls)).toEqual(["writer C1", "writer C2", "writer C3"]);
      expect(seen.every((p) => p.includes("whole film calmer"))).toBe(true);
      faults.opening = false;
      w.calls.length = 0;
      await release(w, videoId, "approved");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(w.calls)).toEqual([]);
    },
    faulty(faults, undefined, seen),
  );
});

it.each([
  ["The film overstates things.", ["writer C1", "writer C2", "writer C3"]],
  ["L303 is vague.", ["writer C2"]],
])(
  "keeps chapters rewritten for a review when the opening's check fails: %s",
  async (review, rewritten) => {
    const faults: Faults = {};
    await world(
      async (w) => {
        const { videoId } = await w.run();
        await runReview(w.rt, videoId, reviewOptions);
        faults.opening = true;
        w.calls.length = 0;
        expect(await w.run()).toMatchObject({ state: "needs_human" });
        expect(written(w.calls)).toEqual(rewritten);
        faults.opening = false;
        w.calls.length = 0;
        await release(w, videoId, "approved");
        expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
        expect(written(w.calls)).toEqual([]);
      },
      faulty(faults, review),
    );
  },
);

it("still follows the operator's note after a hold and a release without one", async () => {
  const seen: string[] = [];
  let down = false;
  await world(
    async (w) => {
      const { videoId } = await w.run();
      await runReview(w.rt, videoId, reviewOptions);
      expect(await w.run()).toMatchObject({ state: "rendered" });
      down = true;
      await release(w, videoId, "scripted", "S403 is dull");
      expect(await w.run()).toMatchObject({ state: "needs_human" });
      down = false;
      seen.length = 0;
      await release(w, videoId, "scripted");
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain("S403 is dull");
      expect(seen[0]).not.toContain("L303 is vague");
    },
    ({ role, prompt }) => {
      if (role === "scene_planner") {
        if (down) throw new Error("Planner down");
        seen.push(prompt);
      }
      return role === "reviewer" ? scored({ facts: "L303 is vague." }) : undefined;
    },
  );
});

it("goes on with a rewrite of a first draft that stopped part way", async () => {
  const faults: Faults = { opening: true };
  await world(async (w) => {
    const { videoId } = await w.run();
    Object.assign(faults, { opening: false, chapter: "C2" });
    await release(w, videoId, "approved", "Make the whole film calmer");
    expect(await w.run()).toMatchObject({ state: "needs_human" });
    faults.chapter = undefined;
    w.calls.length = 0;
    await release(w, videoId, "approved");
    expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
    expect(written(w.calls)).toEqual(["writer C2", "writer C3"]);
  }, faulty(faults));
});

it("gives a second note about the whole film to every chapter", async () => {
  const faults: Faults = {};
  await world(async (w) => {
    const { videoId } = await w.run();
    faults.chapter = "C3";
    await release(w, videoId, "approved", "Make the whole film calmer");
    expect(await w.run()).toMatchObject({ state: "needs_human" });
    faults.chapter = undefined;
    w.calls.length = 0;
    await release(w, videoId, "approved", "Make it funnier");
    expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
    expect(written(w.calls)).toEqual(["writer C1", "writer C2", "writer C3"]);
  }, faulty(faults));
});

it("never takes a note to the reviewer as an order to the writer", async () => {
  await world(
    async (w) => {
      const { videoId } = await w.run();
      const opts = { actor: "operator", at: w.rt.clock.now() };
      await applyVideoEvent(w.rt.db, videoId, { type: "escalated", reason: "stage_failed" }, opts);
      const detail = "L303 is right, leave it";
      await applyVideoEvent(
        w.rt.db,
        videoId,
        { type: "human_released", to: "rendered" },
        { ...opts, detail },
      );
      await runReview(w.rt, videoId, reviewOptions);
      w.calls.length = 0;
      expect(await w.run()).toMatchObject({ videoId, state: "rendered" });
      expect(written(w.calls)).toEqual(["writer C3"]);
    },
    faulty({}, "L403 is vague."),
  );
});
