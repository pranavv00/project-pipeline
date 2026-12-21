import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { ManualClock } from "@studio/core";
import { DEMO_BRAND_ID, ensureAccount } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { consent, createPublisher } from "../src";
import { arrival } from "../src/simulation";

it("edits only the title, preserves mutable snippet fields and charges each actual API call", async () => {
  const db = await createTestDb();
  const dir = await mkdtemp(join(tmpdir(), "variant-http-"));
  const clock = new ManualClock("2026-12-01T12:00Z");
  const store = new DiskStore(dir);
  try {
    vi.stubEnv("PUBLISH_MODE", "live");
    vi.stubEnv("VAULT_KEY", randomBytes(32).toString("base64"));
    const client = {
      clientId: "test",
      clientSecret: "test",
      redirectUri: "https://example.org/return",
    };
    const scope = new URL(consent("youtube", client, "state")).searchParams.get("scope");
    expect(scope).toContain("youtube.force-ssl");
    const snippet = {
      categoryId: "28",
      description: "Keep this",
      tags: ["tech"],
      defaultLanguage: "en",
      defaultAudioLanguage: "hi",
    };
    const video = {
      id: "post",
      snippet: { ...snippet, channelId: "own", publishedAt: clock.now().toISOString() },
      status: { privacyStatus: "public", uploadStatus: "processed" },
    };
    const replies = [
      { access_token: "test", scope, expires_in: 3600, refresh_token: "refresh" },
      { items: [{ id: "own" }] },
      { items: [video] },
      { id: "post" },
      { items: [video] },
      { items: [{}] },
    ];
    const http = vi.fn<typeof fetch>(() => Promise.resolve(Response.json(replies.shift())));
    const publisher = createPublisher({ db, clock, store, clients: { youtube: client }, http });
    const a = await ensureAccount(db, DEMO_BRAND_ID, "youtube", "live");
    await publisher.connect!(a.id, "code", "state", "state");
    await store.put("demo.mp4", Buffer.from("test"));
    await store.put("cover.jpg", Buffer.from([255, 216, 255, 217]));
    await store.put("a.jpg", Buffer.from([255, 216, 255, 217]));
    const id = await arrival(db, clock, 4);
    const yt = (await publisher.schedule(id)).find((p) => p.platform === "youtube")!;
    await db.query(
      "UPDATE publications SET platform_post_id='post',published_at=$2,status='confirmed' WHERE id=$1",
      [yt.id, clock.now()],
    );
    for (const kind of ["title", "cover"]) {
      const { rows } = await db.query<{ id: string }>(
        `
        INSERT INTO variant_tests(brand_id,mode,publication_id,series,kind,variants,minutes,created_at,claimed_at)
        VALUES($1,'live',$2,'style',$3,$4::jsonb,60,$5,$5) RETURNING id`,
        [
          DEMO_BRAND_ID,
          yt.id,
          kind,
          JSON.stringify(kind === "title" ? ["New title", "B"] : ["a.jpg", "b.jpg"]),
          clock.now(),
        ],
      );
      const test = rows[0]!.id;
      await publisher.changeVariant(test, 0);
      await expect(publisher.changeVariant(test, 0)).rejects.toThrow("state");
      await db.query("UPDATE variant_tests SET finished_at=$2 WHERE id=$1", [test, clock.now()]);
    }
    expect(http.mock.calls[3]![0]).toMatch(/videos\?part=snippet$/);
    expect(http.mock.calls[3]![1]).toMatchObject({
      method: "PUT",
      body: JSON.stringify({ id: "post", snippet: { title: "New title", ...snippet } }),
    });
    expect(http.mock.calls[5]![0]).toMatch(/thumbnails\/set.*videoId=post$/);
    expect(http.mock.calls[5]![1]).toMatchObject({ method: "POST" });
    expect(http.mock.calls[5]![1]?.body).toBeInstanceOf(Blob);
    expect(
      (
        await db.query(
          "SELECT kind,sum(units) AS units FROM quota_ledger GROUP BY kind ORDER BY kind",
        )
      ).rows,
    ).toEqual([
      { kind: "channels.list", units: 1 },
      { kind: "thumbnails.set", units: 50 },
      { kind: "videos.list", units: 2 },
      { kind: "videos.update", units: 50 },
    ]);
  } finally {
    vi.unstubAllEnvs();
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
