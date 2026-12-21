import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import {
  COMPONENT_IDS,
  LookPackId,
  Script,
  ScenePlan,
  YearRange,
  chapterTitle,
  filmPlan,
  validateFilm,
  validateScenePlan,
} from "@studio/core";
import {
  FakeVoice,
  SayVoice,
  ScoreEngine,
  buildVoiceTrack,
  mixFilmAudio,
  muxAudio,
  preflight,
} from "@studio/media";
import { scorePlanForFilm } from "@studio/core/score";
import { temporary } from "@studio/media/ffmpeg";
import { loadTokens } from "@studio/render";
import { LOOK_PACKS, chapterInputs, renderFilm } from "@studio/render/driver";
import { DiskStore } from "@studio/storage";
import type { Command } from "../command";

export const filmProofCommand: Command = {
  name: "film-proof",
  usage: "film-proof --fixture <path> [--benchmark]",
  summary: "Render and mix one documentary chapter with the offline voice.",
  options: { fixture: { type: "string" }, benchmark: { type: "boolean" } },
  async run({ values, out, fail }) {
    if (typeof values.fixture !== "string") return fail("film-proof needs --fixture <path>");
    const fixture = JSON.parse(await readFile(values.fixture, "utf8")) as {
      script: unknown;
      ruler: unknown;
      scenes: unknown[];
    };
    const script = Script.parse(fixture.script);
    const ruler = YearRange.parse(fixture.ruler);
    const chapter = script.chapters?.[0];
    if (script.chapters?.length !== 1 || chapter?.kind !== "chapter")
      return fail("The proof fixture needs one numbered chapter");
    const filmOptions = {
      excerpt: true,
      lookPacks: LookPackId.options.filter((id) => LOOK_PACKS[id]),
    };
    const outlineProblems = validateFilm(script, ruler, undefined, filmOptions);
    if (outlineProblems.length)
      return fail(outlineProblems.map(({ problem }) => problem).join("\n"));
    const plan = ScenePlan.parse({
      styleSlug: script.styleSlug,
      scenes: [
        {
          id: "S1",
          component: "chapter_title",
          props: chapterTitle(chapter, ruler),
          lineIds: [script.lines[0]!.id],
        },
        ...fixture.scenes,
      ],
    });
    const style = { components: COMPONENT_IDS };
    const problems = [
      ...validateFilm(script, ruler, plan, filmOptions),
      ...validateScenePlan(plan, script, style),
    ];
    if (problems.length)
      return fail(
        problems
          .map(({ sceneId, problem }) => [sceneId, problem].filter(Boolean).join(" "))
          .join("\n"),
      );

    const root = resolve(".studio/proofs/film-proof");
    const store = new DiskStore(join(root, "audio-cache"));
    const voiceId = script.language === "hi" ? "Lekha" : "Samantha";
    const voiceOptions = {
      script,
      store,
      pronunciation: { Leibniz: "Lype-nits", Lovelace: "Love-lace", Boole: "Bool" },
    };
    const voice = await buildVoiceTrack({
      ...voiceOptions,
      provider: new SayVoice(),
      voiceId,
    }).catch((error: Error) => {
      const sayMissing = (error.cause as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
      if (!sayMissing && !error.message.startsWith("macOS say returned empty audio")) throw error;
      out(
        sayMissing
          ? "say is unavailable, using fake voice"
          : "say produced no audio, using fake voice",
      );
      return buildVoiceTrack({ ...voiceOptions, provider: new FakeVoice(), voiceId: "fake" });
    });
    out(`Voiced ${chapter.title} with ${voice.provider} (${voice.voiceId})`);
    const film = filmPlan(script, plan, voice, LOOK_PACKS);
    const timedProblems = validateScenePlan(plan, script, style, film.chapters[0]!.scenes);
    if (timedProblems.length)
      return fail(
        timedProblems
          .map(({ sceneId, problem }) => [sceneId, problem].filter(Boolean).join(" "))
          .join("\n"),
      );

    const brand = loadTokens("demo");
    const inputs = chapterInputs(
      film,
      voice,
      { ...brand, captions: { ...brand.captions, uppercase: false } },
      script.language,
      "16:9",
    );
    await mkdir(root, { recursive: true });
    return temporary(async (dir) => {
      const picture = join(dir, "picture.mp4");
      const stillsDir = join(root, "stills");
      const render = await renderFilm({
        inputs,
        output: picture,
        stillsDir,
        cacheDir: values.benchmark ? join(dir, "with-texture-cache") : join(root, "checkpoints"),
        progress: out,
      });
      const narration = join(dir, "narration.wav");
      const music = join(dir, "music.wav");
      const audio = join(dir, "mix.wav");
      await store.getToFile(voice.audioKey, narration);
      await new ScoreEngine().generate(scorePlanForFilm(film, voice.durationMs), music);
      const mix = await mixFilmAudio(film, {
        voice: narration,
        words: voice.lines.flatMap((line) => line.words),
        music,
        durationMs: voice.durationMs,
        output: audio,
      });
      const output = join(root, "chapter-1.mp4");
      const cues = join(root, "cues.json");
      const candidate = join(dir, "chapter-1.mp4");
      await muxAudio(picture, audio, candidate);
      const check = await preflight(candidate, "youtube_long");
      if (!check.ok) return fail(check.errors.join("\n"));
      await copyFile(candidate, output);
      await writeFile(
        cues,
        JSON.stringify(
          { planned: film.chapters.flatMap((entry) => entry.cues), placed: mix.placed },
          null,
          2,
        ) + "\n",
      );

      out(
        `${relative(process.cwd(), output)} (${(check.info.durationMs / 1000).toFixed(2)} s, ${check.info.width}×${check.info.height})`,
      );
      out(`${relative(process.cwd(), stillsDir)} (${plan.scenes.length} stills)`);
      out(
        `${relative(process.cwd(), cues)} (${mix.placed.length} effects placed, ${mix.lufs} LUFS, ${mix.truePeakDbtp} dBTP)`,
      );
      if (values.benchmark) {
        const baseline = await renderFilm({
          inputs: inputs.map((input) => ({ ...input, texture: undefined })),
          output: join(dir, "without-texture.mp4"),
          stillsDir: join(dir, "without-texture-stills"),
          cacheDir: join(dir, "without-texture-cache"),
        });
        for (const [label, result] of [
          ["with", render],
          ["without", baseline],
        ] as const)
          out(
            `${label} texture: ${(result.videoMs / 1000 / result.frames).toFixed(4)} s/frame (${result.frames} frames in ${(result.videoMs / 1000).toFixed(2)} s)`,
          );
      }
      return 0;
    });
  },
};
