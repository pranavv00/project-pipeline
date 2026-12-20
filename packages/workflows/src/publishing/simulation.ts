// https://nodejs.org/api/fs.html#fspromisesmkdtempprefix-options
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DAY, ManualClock, loadConfig, type Platform, type VideoId } from "@studio/core";
import { listPublications, setPublishingPaused } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "@studio/storage";
import { arrival, fixture } from "../../../publisher/src/simulation";
import { runPublishing } from "./local";
import { bindPublisher } from "./publisher";

/** Feed daily arrivals into the real timer loop, counting posts from independent fake histories. */
export async function simulatePublishing(days = 14, faults = false) {
  if (!Number.isSafeInteger(days) || days < 1)
    throw new Error("Expected a positive number of days");
  const db = await createTestDb();
  const dir = await mkdtemp(join(tmpdir(), "studio-days-"));
  try {
    const size = await fixture(dir);
    const clock = new ManualClock("2026-12-01T00:00:00Z");
    const start = +clock.now();
    const publisher = bindPublisher(db, clock, new DiskStore(dir), loadConfig({}), {});
    const fake = publisher.fake!;
    const ids: VideoId[] = [];
    const pending = new Set<VideoId>();
    // A quota move displaces subsequent arrivals. Drain one extra day.
    for (let day = 0; day < days + (faults ? 1 : 0); day++) {
      const midnight = start + day * DAY;
      clock.set(new Date(midnight));
      if (faults) {
        if (day === 1) fake.youtube.script.push("timeout_made");
        if (day === 2) fake.instagram.script.push("timeout_absent");
        if (day === 3) fake.youtube.script.push("quota");
        if (day === 5) fake.instagram.script.push("auth");
        if (day === 8)
          await db.query(
            "UPDATE accounts SET status='active',status_reason=NULL WHERE platform='instagram'",
          );
        if (day === 10 || day === 11) await setPublishingPaused(db, day === 10, clock.now());
      }
      if (day < days) {
        const id = await arrival(db, clock, size, day + 1);
        ids.push(id);
        pending.add(id);
      }
      // Interleave timers across videos without advancing one past another's gate.
      const wakes = new Map([...pending].map((id) => [id, midnight] as const));
      while (wakes.size) {
        const [id, at] = [...wakes].sort((a, b) => a[1] - b[1])[0]!;
        wakes.delete(id);
        clock.set(new Date(at));
        const result = await runPublishing({ db, clock, publisher }, id, (next) => {
          if (next < midnight + DAY) wakes.set(id, next);
          return Promise.resolve(false);
        });
        if (result.state !== "scheduled") pending.delete(id);
      }
    }
    const rows = await listPublications(db);
    function counts(platform: Platform) {
      const posts = fake[platform].posts;
      let missed = 0,
        doubled = 0,
        held = 0;
      for (const id of ids) {
        const key = id + ":" + platform;
        const n = posts.filter((post) => post.key === key).length;
        const row = rows.find((p) => p.idempotency_key === key);
        doubled += Math.max(0, n - 1);
        if (row?.status === "held") held++;
        else if (!n || row?.status !== "confirmed") missed++;
      }
      return { expected: days, posted: posts.length, held, missed, doubled };
    }
    return { youtube: counts("youtube"), instagram: counts("instagram") };
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
}
