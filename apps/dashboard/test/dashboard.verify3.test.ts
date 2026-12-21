// Adversarial checks of the dashboard's server side (third verification pass).
// https://vitest.dev/api/vi.html#vi-mock
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ManualClock, type HoldReason, type VideoId } from "@studio/core";
import {
  DEMO_BRAND_ID,
  NEWS_STYLE_ID,
  applyVideoEvent,
  createVideo,
  getVideoPosition,
  listReviews,
  listPublications,
  readBoard,
  saveArtifact,
  saveReview,
  setPublishingPaused,
  type Db,
} from "@studio/db";
import { createTestDb, PASSING_SCORES } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import type * as Runtime from "../src/runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Actions } from "../src/screens/today/card";
import { inboxCommand } from "../../cli/src/commands/inbox";
import { approveCommand } from "../../cli/src/commands/approve";
import { releaseCommand } from "../../cli/src/commands/release";
import { decide } from "../src/actions";
import { prepareDelivery, approved } from "../../../packages/publisher/src/contracts";
import { createPublisher } from "../../../packages/publisher/src/index";
import { arrival, fixture } from "../../../packages/publisher/src/simulation";
import {
  createRuntime,
  decideVideo,
  operatorActions,
  runPublishing,
  type Runtime as StudioRuntime,
} from "../../../packages/workflows/src/index";

let db: Db, dir: string, size: number;
const clock = new ManualClock("2026-12-01T00:00:00Z");
const start = +clock.now();
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../src/runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof Runtime>();
  return { ...actual, runtime: () => ({ db, mode: "dry_run", clock }) };
});
beforeAll(async () => {
  db = await createTestDb();
  dir = await mkdtemp(join(tmpdir(), "dashboard-v3-"));
  size = await fixture(dir);
});
beforeEach(async () => {
  await db.exec("TRUNCATE videos, accounts, quota_ledger, alerts CASCADE");
  clock.set(new Date(start));
  await setPublishingPaused(db, false, clock.now());
});
afterAll(async () => {
  await db.close();
  await rm(dir, { recursive: true, force: true });
});

/** A packaged video with a real delivery package and render, held after a stored review. */
async function heldAfterReview(
  verdict: "pass" | "needs_human",
  reason: HoldReason,
): Promise<VideoId> {
  const options = { actor: "test", at: clock.now() };
  const { videoId } = await createVideo(
    db,
    { brandId: DEMO_BRAND_ID, styleId: NEWS_STYLE_ID, topic: "Held topic" },
    options,
  );
  for (const type of ["topic_approved", "script_written", "scenes_planned"] as const)
    await applyVideoEvent(db, videoId, { type }, options);
  const { artifact } = await saveArtifact(db, {
    videoId,
    kind: "render",
    variant: "9:16",
    storageKey: "demo.mp4",
    createdBy: "test",
    content: {
      aspect: "9:16",
      storageKey: "demo.mp4",
      width: 270,
      height: 480,
      fps: 30,
      durationMs: 4000,
      videoCodec: "h264",
      audioCodec: "aac",
      sizeBytes: size,
      loudnessLufs: -14,
      scenes: [],
    },
  });
  await applyVideoEvent(db, videoId, { type: "render_completed" }, options);
  const ref = { aspect: "9:16", id: artifact.id } as const;
  const pkg = await saveArtifact(db, {
    videoId,
    kind: "package",
    createdBy: "test",
    content: prepareDelivery(videoId, {
      title: "Held",
      description: "Tech news",
      tags: ["tech"],
      caption: "Held",
      thumbnailKey: "cover.jpg",
      styleVersion: "news-v1",
      renders: { youtube: ref, instagram: ref },
    }),
  });
  await applyVideoEvent(db, videoId, { type: "package_built" }, options);
  await saveReview(db, {
    videoId,
    attempt: 1,
    scores: PASSING_SCORES,
    packageArtifactId: pkg.artifact.id,
    reviewer: "claude",
    verdict,
    summary: "Reviewer said " + verdict,
    at: clock.now(),
  });
  await applyVideoEvent(db, videoId, { type: "review_recorded" }, options);
  await applyVideoEvent(db, videoId, { type: "escalated", reason }, options);
  return videoId;
}

async function displayed(id: VideoId, target: string) {
  const card = (await readBoard(db, "dry_run", clock.now())).find((c) => c.id === id)!;
  return { id, revision: card.revision, packageId: card.package_id, target };
}

it("CLI refuses to approve past an unavailable reviewer", async () => {
  const id = await heldAfterReview("pass", "reviewer_unavailable");
  await expect(decideVideo(db, id, { type: "approve" }, clock.now())).rejects.toThrow();
  await expect(
    decideVideo(db, id, { type: "release", to: "reviewed" }, clock.now()),
  ).rejects.toThrow();
});

// BUG: the dashboard's decide() skips operatorActions, so it releases a reviewer_unavailable hold through the review gate that the CLI refuses.
it("dashboard refuses to approve past an unavailable reviewer", async () => {
  const id = await heldAfterReview("pass", "reviewer_unavailable");
  expect((await decide(await displayed(id, "reviewed"))).ok).toBe(false);
  expect((await getVideoPosition(db, id)).state).toBe("needs_human");
});

async function expectUnsureHold(id: VideoId) {
  expect(await getVideoPosition(db, id)).toMatchObject({
    state: "needs_human",
    holdReason: "reviewer_unsure",
  });
  expect(await listReviews(db, id)).toMatchObject([{ reviewer: "claude", verdict: "needs_human" }]);
  expect(await approved(db, id)).toBeUndefined();
  const publisher = createPublisher({ db, clock, store: new DiskStore(dir), dryRun: true });
  await expect(publisher.schedule(id)).rejects.toThrow("Current review required");
  expect(await listPublications(db, id)).toEqual([]);
}

it("CLI refuses unsure approval and offers another review, rework or rejection", async () => {
  const id = await heldAfterReview("needs_human", "reviewer_unsure");
  const out = vi.fn();
  const ctx = { rt: await studio(), args: [id], values: {}, out, fail: () => 1 };
  await inboxCommand.run({ ...ctx, args: [] });
  const inbox = out.mock.calls[0]![0] as string;
  expect(inbox).toContain("Run the review again");
  expect(inbox).toContain("release " + id + " --to packaged");
  expect(inbox).toContain("review --video " + id);
  expect(inbox).toContain("rendered");
  expect(inbox).toContain("reject " + id);
  expect(inbox).not.toContain("approve " + id);
  await expect(approveCommand.run(ctx)).rejects.toThrow(/Approval refused.*reviewer was unsure/);
  await expectUnsureHold(id);
  expect(await releaseCommand.run({ ...ctx, values: { to: "packaged" } })).toBe(0);
  expect((await getVideoPosition(db, id)).state).toBe("packaged");
});

it("dashboard refuses unsure approval and offers another review, rework or rejection", async () => {
  const id = await heldAfterReview("needs_human", "reviewer_unsure");
  const card = (await readBoard(db, "dry_run", clock.now())).find((c) => c.id === id)!;
  const actions = await operatorActions(db, id);
  // The decision's buttons on Today, from the same helper the CLI uses.
  const html = renderToStaticMarkup(
    createElement(Actions, {
      card: { ...card, ...actions, name: "Demo", slug: "demo", zone: "Asia/Kolkata" },
      onAct: () => {},
      onReject: () => {},
      rejecting: false,
    }),
  );
  expect(html).toContain("Run the review again");
  expect(html).toContain("Package again");
  expect(html).toContain("Reject");
  expect(html).not.toContain("Approve video");
  for (const target of ["approve", "reviewed"]) {
    const result = await decide(await displayed(id, target));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toMatch(/Approval refused.*reviewer was unsure/);
  }
  await expectUnsureHold(id);
  expect(await decide(await displayed(id, "packaged"))).toEqual({ ok: true });
  expect((await getVideoPosition(db, id)).state).toBe("packaged");
});

async function studio(): Promise<StudioRuntime> {
  return createRuntime({}, { db, clock, store: new DiskStore(dir) });
}
const wake = (at: number) => {
  clock.set(new Date(at));
  return Promise.resolve(true);
};

// BUG: dashboard release to scheduled does not reopen held publications, so a visibility hold is re-escalated instead of re-checked.
it("dashboard release of a visibility hold re-checks and settles without resending", async () => {
  const rt = await studio();
  const id = await arrival(db, clock, size);
  const fake = rt.publisher.fake!;
  fake.youtube.script.push("private");
  fake.instagram.script.push("private");
  expect((await runPublishing(rt, id, wake)).state).toBe("needs_human");
  fake.youtube.posts[0]!.visible = true;
  expect(await decide(await displayed(id, "scheduled"))).toEqual({ ok: true });
  expect((await runPublishing(rt, id, wake)).state).toBe("published");
  expect(fake.youtube.posts).toHaveLength(1);
});

it("dashboard release after a replaced render still uploads nothing", async () => {
  const rt = await studio();
  const id = await arrival(db, clock, size);
  await rt.publisher.schedule(id);
  await saveArtifact(db, {
    videoId: id,
    kind: "render",
    variant: "9:16",
    storageKey: "demo.mp4",
    createdBy: "test",
    content: { aspect: "9:16", storageKey: "demo.mp4" },
  });
  expect((await runPublishing(rt, id, wake)).state).toBe("needs_human");
  const result = await decide(await displayed(id, "scheduled"));
  if (result.ok) await runPublishing(rt, id, wake);
  expect(rt.publisher.fake!.youtube.calls).toEqual([]);
  expect(rt.publisher.fake!.instagram.calls).toEqual([]);
});

it("refuses a decision from a stale screen", async () => {
  const id = await heldAfterReview("pass", "awaiting_approval");
  const input = await displayed(id, "reviewed");
  await applyVideoEvent(db, id, { type: "human_released", to: "packaged" }, { actor: "other" });
  await applyVideoEvent(db, id, { type: "escalated", reason: "awaiting_approval" }, { actor: "x" });
  expect((await decide(input)).ok).toBe(false);
  expect((await getVideoPosition(db, id)).state).toBe("needs_human");
});

// BUG: the Accounts page renders the OAuth authorization code into the page HTML as a hidden input.
it("never renders an OAuth code into a dashboard page", async () => {
  // Every file that renders the Accounts screen, including the shared channels table.
  for (const file of [
    "../src/app/(console)/accounts/page.tsx",
    "../src/screens/accounts/accounts.tsx",
    "../src/screens/channels/channels.tsx",
  ]) {
    const page = await readFile(resolve(import.meta.dirname, file), "utf8");
    expect(page).not.toMatch(/name="code"/);
  }
});

it("refuses to release an unsure review even when the hold names a sensitive topic", async () => {
  const id = await heldAfterReview("needs_human", "sensitive_topic");
  for (const target of ["approve", "reviewed"]) {
    const result = await decide(await displayed(id, target));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain("Release unavailable");
  }
  expect(await listReviews(db, id)).toHaveLength(1);
});
