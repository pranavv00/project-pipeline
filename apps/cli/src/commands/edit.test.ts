import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, ManualClock, Transcript, VideoId } from "@studio/core";
import {
  applyVideoEvent,
  DEMO_BRAND_ID,
  ensureAccount,
  getLatestArtifact,
  listPublications,
  saveArtifact,
  setVideoOrigin,
} from "@studio/db";
import { createTestDb, createVideoAt } from "@studio/db/testing";
import { NoWordsHeardError } from "@studio/media";
import { DiskStore } from "@studio/storage";
import { createRuntime, type Runtime } from "@studio/workflows";
import { demoOptions } from "@studio/workflows/review-demo";
import {
  DEMO_WORDS,
  makeClip,
  patternRenderer,
  placedTranscriber,
} from "@studio/workflows/footage-testing";
import { edit, editCommand } from "./edit";

let rt: Runtime;
let dir: string;
const clock = new ManualClock("2026-12-21T08:00:00Z");

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "edit-cmd-test-"));
  rt = await createRuntime({}, { db: await createTestDb(), clock, store: new DiskStore(dir) });
});

afterAll(async () => {
  await rt.db.close();
  await rm(dir, { recursive: true, force: true });
});

function capture(runtime: Runtime, values: Record<string, string | boolean | undefined>) {
  const lines: string[] = [];
  const errors: string[] = [];
  const ctx = {
    args: [],
    rt: runtime,
    values,
    out: (text: string) => lines.push(text),
    fail: (message: string) => {
      errors.push(message);
      return 1;
    },
  };
  return { ctx, lines, errors };
}

describe("edit command", () => {
  it("refuses a clip without --own", async () => {
    const before = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    const { ctx, errors } = capture(rt, { brand: "demo", clip: join(dir, "any.mp4") });
    const status = await editCommand.run(ctx);
    expect(status).toBe(1);
    expect(errors.join("\n")).toMatch(/--own/);
    const after = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it("refuses a URL and a folder", async () => {
    const before = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    const url = capture(rt, { brand: "demo", clip: "https://example.com/a.mp4", own: true });
    expect(await editCommand.run(url.ctx)).toBe(1);
    expect(url.errors.join("\n")).toMatch(/not a URL/);

    const folder = capture(rt, { brand: "demo", clip: dir, own: true });
    expect(await editCommand.run(folder.ctx)).toBe(1);
    expect(folder.errors.join("\n")).toMatch(/not a folder/);

    const after = await rt.db.query<{ c: string }>("SELECT count(*) AS c FROM videos");
    expect(after.rows[0]).toEqual(before.rows[0]);
  });

  it("refuses PUBLISH_MODE=live", async () => {
    const liveConfig = loadConfig({ PUBLISH_MODE: "live" });
    const liveRt = await createRuntime(
      {},
      { db: rt.db, clock, store: rt.store, config: liveConfig },
    );
    const { ctx, errors } = capture(liveRt, { brand: "demo", clip: join(dir, "x.mp4"), own: true });
    expect(await editCommand.run(ctx)).toBe(1);
    expect(errors.join("\n")).toMatch(/refuses PUBLISH_MODE=live/);
  });

  it("the same file twice gives one video", async () => {
    const clipPath = join(dir, "same.mp4");
    await makeClip(clipPath);
    const silent = {
      transcribe: () => Promise.reject(new NoWordsHeardError()),
    };
    const first = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
    expect(await edit(first.ctx, { transcriber: silent })).toBe(1);
    const second = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
    expect(await edit(second.ctx, { transcriber: silent })).toBe(1);
    expect(second.lines.join("\n")).toContain("(this clip was brought before)");

    const { rows: videos } = await rt.db.query<{ c: string | number }>(
      "SELECT count(*) AS c FROM videos",
    );
    const { rows: clips } = await rt.db.query<{ c: string | number }>(
      "SELECT count(*) AS c FROM artifacts WHERE kind='source_clip'",
    );
    expect(Number(videos[0]?.c)).toBe(1);
    expect(Number(clips[0]?.c)).toBe(1);
  }, 180_000);

  it("a correction keeps every time and releases the video to approved", async () => {
    const clipPath = join(dir, "correct.mp4");
    await makeClip(clipPath, 13);
    const opts = {
      transcriber: placedTranscriber(DEMO_WORDS, join(dir, "correct-tr.json")),
      reelRenderer: patternRenderer,
      cacheDir: join(dir, "chunks-correct"),
      review: demoOptions,
    };
    const first = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
    // No reviewer is scripted, so the video stops at needs_human / reviewer_unavailable with a transcript.
    expect(await edit(first.ctx, opts)).toBe(1);
    const videoId = first.lines[0]!.replace(/^Video\s+/, "").trim();
    const beforeRow = await getLatestArtifact(rt.db, videoId as never, "transcript");
    const before = Transcript.parse(beforeRow!.content);

    const wordsRun = capture(rt, { video: videoId, words: true });
    expect(await edit(wordsRun.ctx, opts)).toBe(0);
    const wordTexts = wordsRun.lines.map((line) => line.split("\t")[1]!);
    expect(wordTexts).toHaveLength(before.words.length);

    const tooMany = join(dir, "too-many.txt");
    await writeFile(tooMany, [...wordTexts, "extra"].join("\n") + "\n");
    const badRun = capture(rt, { video: videoId, correct: tooMany });
    expect(await edit(badRun.ctx, opts)).toBe(1);
    expect(badRun.errors.join("\n")).toMatch(/exactly one correction per transcript word/);

    const fixedLines = [...wordTexts];
    fixedLines[0] = "Kyaa";
    const fixFile = join(dir, "fixed.txt");
    await writeFile(fixFile, fixedLines.join("\n") + "\n");
    const fixRun = capture(rt, { video: videoId, correct: fixFile });
    expect(await edit(fixRun.ctx, opts)).toBe(1);

    const afterRow = await getLatestArtifact(rt.db, videoId as never, "transcript");
    const after = Transcript.parse(afterRow!.content);
    expect(after.words).toHaveLength(before.words.length);
    expect(after.words[0]?.roman).toBe("Kyaa");
    expect(after.words[0]?.corrected).toBe(true);
    after.words.forEach((word, i) => {
      const prev = before.words[i]!;
      expect(word.cutStartMs).toBe(prev.cutStartMs);
      expect(word.cutEndMs).toBe(prev.cutEndMs);
      expect(word.sourceStartMs).toBe(prev.sourceStartMs);
      expect(word.sourceEndMs).toBe(prev.sourceEndMs);
    });

    const { rows: events } = await rt.db.query<{ type: string; to_state: string }>(
      "SELECT event->>'type' AS type, to_state FROM video_events WHERE video_id=$1 ORDER BY id",
      [videoId],
    );
    const holdIndex = events.findLastIndex((e) => e.type === "human_released");
    expect(holdIndex).toBeGreaterThan(0);
    expect(events[holdIndex]).toEqual({ type: "human_released", to_state: "approved" });
    expect(events[holdIndex - 1]?.to_state).toBe("needs_human");
  }, 300_000);

  it("takes back a correction, and cancels posts that were held", async () => {
    const clipPath = join(dir, "back.mp4");
    await makeClip(clipPath, 14);
    const opts = {
      transcriber: placedTranscriber(DEMO_WORDS, join(dir, "back-tr.json")),
      reelRenderer: patternRenderer,
      cacheDir: join(dir, "chunks-back"),
      review: demoOptions,
    };
    const first = capture(rt, { brand: "demo", clip: clipPath, own: true, look: "editorial" });
    expect(await edit(first.ctx, opts)).toBe(1);
    const videoId = VideoId.parse(first.lines[0]!.replace(/^Video\s+/, "").trim());
    const words = DEMO_WORDS.split(" ");
    for (const word of ["Kyaa", "Kiya", "Kyaa"]) {
      const file = join(dir, "back.txt");
      await writeFile(file, [word, ...words.slice(1)].join("\n") + "\n");
      const run = capture(rt, { video: videoId, correct: file });
      await edit(run.ctx, opts);
      const row = await getLatestArtifact(rt.db, videoId, "transcript");
      expect(Transcript.parse(row!.content).words[0]?.roman, run.errors.join("\n")).toBe(word);
    }

    // The same words on a video whose post was held after it was scheduled.
    const posted = await createVideoAt(rt.db, "scheduled");
    await setVideoOrigin(rt.db, posted, "footage");
    const { content } = (await getLatestArtifact(rt.db, videoId, "transcript"))!;
    await saveArtifact(rt.db, {
      videoId: posted,
      kind: "transcript",
      content,
      createdBy: "transcriber",
    });
    const account = await ensureAccount(rt.db, DEMO_BRAND_ID, "youtube", "dry_run");
    await rt.db.query(
      `INSERT INTO publications(video_id,account_id,platform,idempotency_key,slot_at,mode,status,status_reason)
       VALUES ($1,$2,'youtube',$3,$4,'dry_run','held','auth')`,
      [posted, account.id, posted + ":youtube", clock.now()],
    );
    await applyVideoEvent(
      rt.db,
      posted,
      { type: "escalated", reason: "stage_failed" },
      { actor: "publisher", at: clock.now() },
    );
    const run = capture(rt, { video: posted, correct: join(dir, "back.txt") });
    await edit(run.ctx, opts);
    expect(run.lines.join("\n")).toContain("Released to approved");
    expect((await listPublications(rt.db, posted)).map((p) => p.status)).toEqual(["cancelled"]);
  }, 300_000);
});
