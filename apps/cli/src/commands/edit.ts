import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { Language, Transcript, VideoId, correctTranscript, type LookId } from "@studio/core";
import { getLatestArtifact, getVideo, getVideoOrigin, saveArtifact } from "@studio/db";
import {
  IMPLEMENTED_REEL_LOOKS,
  checkStorage,
  decideVideo,
  failure,
  footageSummary,
  runFootage,
  startFootage,
  type FootageOptions,
  type ReviewOptions,
} from "@studio/workflows";
import type { Command, CommandContext } from "../command";

export const editCommand: Command = {
  name: "edit",
  usage:
    'edit --brand <slug> --clip <file> --own [--look <name>] [--topic "<text>"] [--language hinglish|hi|en] [--length <seconds>] | edit --video <id> [--words | --correct <file>]',
  summary: "Edit a clip you filmed into a reviewed reel.",
  options: {
    brand: { type: "string" },
    clip: { type: "string" },
    own: { type: "boolean" },
    look: { type: "string" },
    topic: { type: "string" },
    language: { type: "string" },
    length: { type: "string" },
    video: { type: "string" },
    words: { type: "boolean" },
    correct: { type: "string" },
  },
  run: (ctx) => edit(ctx),
};

/** Run edit with injectable media and review options for tests. */
export async function edit(
  { values, rt, out, fail }: CommandContext,
  options: FootageOptions & { review?: ReviewOptions } = {},
): Promise<number> {
  if (rt.config.publishMode !== "dry_run") return fail("edit refuses PUBLISH_MODE=live");
  try {
    let videoId: VideoId;

    if (values.video !== undefined) {
      const parsed = VideoId.safeParse(values.video);
      if (!parsed.success) return fail("edit needs --video <id> with a valid video UUID");
      const current = await getVideo(rt.db, parsed.data);
      if (!current) return fail("No video " + parsed.data);
      if ((await getVideoOrigin(rt.db, current.id)) !== "footage")
        return fail("Video " + current.id + " was not made from a clip");
      videoId = current.id;

      if (values.words && values.correct !== undefined)
        return fail("Use --words to list the words or --correct to change them, not both.");
      if (values.words) {
        const row = await getLatestArtifact(rt.db, videoId, "transcript");
        if (!row) return fail("No transcript for " + videoId);
        const transcript = Transcript.parse(row.content);
        transcript.words.forEach((w, i) => out(`${i}\t${w.roman}`));
        return 0;
      }

      if (values.correct !== undefined) {
        if (typeof values.correct !== "string") return fail("edit needs --correct <file>");
        const row = await getLatestArtifact(rt.db, videoId, "transcript");
        if (!row) return fail("No transcript for " + videoId);
        const prev = Transcript.parse(row.content);
        const text = await readFile(values.correct, "utf8");
        const lines = text.split("\n");
        if (lines.at(-1) === "") lines.pop();
        let next: Transcript;
        try {
          next = correctTranscript(prev, lines);
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error));
        }
        if (current.state !== "needs_human") {
          return fail(`Only a held video takes a correction. This one is ${current.state}.`);
        }
        if (current.holdReason === "sensitive_topic") {
          return fail(
            "This video is held because its subject is sensitive. Decide that first with approve or reject.",
          );
        }
        const sha = createHash("sha256").update(text).digest("hex");
        await saveArtifact(rt.db, {
          videoId,
          kind: "transcript",
          content: next,
          meta: { ...row.meta, corrected: true },
          createdBy: "operator",
          // Going back to earlier words is a new correction, so the key names the words it replaces.
          idempotencyKey: `footage:correction:${row.id}:${sha}`,
        });
        await decideVideo(
          rt.db,
          videoId,
          { type: "release", to: "approved" },
          rt.clock.now(),
          rt.config.publishMode,
        );
        const changed = next.words.filter((w, i) => w.roman !== prev.words[i]!.roman).length;
        out(`Corrected ${changed} words. Released to approved.`);
      }
    } else {
      if (typeof values.brand !== "string" || !values.brand)
        return fail("edit needs --brand <slug>");
      if (typeof values.clip !== "string" || !values.clip) return fail("edit needs --clip <file>");
      if (!values.own) {
        return fail(
          "edit needs --own: your declaration that you filmed this clip or own every right in it.",
        );
      }
      const clip = values.clip;
      if (/^[a-z][a-z0-9+.-]*:/i.test(clip) || clip.startsWith("//")) {
        return fail("edit takes a file on this machine, not a URL.");
      }
      const info = await stat(clip).catch(() => null);
      if (!info) return fail("No file at " + clip);
      if (info.isDirectory()) return fail("edit needs a video file, not a folder: " + clip);

      let look: LookId | undefined;
      if (values.look !== undefined) {
        if (
          typeof values.look !== "string" ||
          !(IMPLEMENTED_REEL_LOOKS as readonly string[]).includes(values.look)
        ) {
          return fail(
            `--look ${String(values.look)} cannot be drawn yet. Choose ${IMPLEMENTED_REEL_LOOKS.join(" or ")}.`,
          );
        }
        look = values.look as LookId;
      }

      let language: Language | undefined;
      if (values.language !== undefined) {
        const parsedLang = Language.safeParse(values.language);
        if (!parsedLang.success) return fail("--language must be hinglish, hi or en");
        language = parsedLang.data;
      }

      let lengthSec: number | undefined;
      if (values.length !== undefined) {
        const raw = typeof values.length === "string" ? values.length : "";
        const n = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(n) || n < 5 || n > 600) {
          return fail("--length must be whole seconds from 5 to 600");
        }
        lengthSec = n;
      }

      await checkStorage(rt);
      const result = await startFootage(rt, {
        brandSlug: values.brand,
        file: clip,
        own: true,
        topic: typeof values.topic === "string" ? values.topic : undefined,
        look,
        language,
        lengthSec,
      });
      if (!result.ok) return fail(result.refusal.detail);
      videoId = result.videoId;
      out("Video " + videoId + (result.created ? "" : " (this clip was brought before)"));
    }

    await runFootage(rt, videoId, { ...options, onStage: out });
    for (const line of await footageSummary(rt.db, videoId)) out(line);
    const final = await getVideo(rt.db, videoId);
    if (final?.state === "reviewed") return 0;
    if (final?.state === "needs_human" || final?.state === "failed") return 1;
    return 0;
  } catch (error) {
    const problem = failure(error);
    if (values.verbose && problem.stack) out(problem.stack);
    return fail(problem.detail);
  }
}
