import { expect, it } from "vitest";
import { ManualClock } from "@studio/core";
import { createTestDb } from "@studio/db/testing";
import { DiskStore } from "../../../../packages/storage/src/index";
import { createRuntime } from "@studio/workflows";
import { temporary } from "../../../../packages/media/src/ffmpeg/run";
import { produceCommand } from "./produce";

it("stops an unrecorded topic offline with the offline message and renders nothing", () =>
  temporary(async (dir) => {
    const db = await createTestDb();
    try {
      const rt = await createRuntime(
        {},
        { db, clock: new ManualClock("2026-12-21T08:00:00Z"), store: new DiskStore(dir) },
      );
      const lines: string[] = [];
      const errors: string[] = [];
      const status = await produceCommand.run({
        args: [],
        rt,
        values: { brand: "demo", topic: "Foldable phones get cheaper", verbose: true },
        out: (text) => lines.push(text),
        fail: (message) => {
          errors.push(message);
          return 1;
        },
      });
      expect(status).toBe(1);
      expect(errors.join("\n")).toContain(
        "needs_human — No script could be written offline for this topic",
      );
      expect(lines.join("\n")).toContain("stopped before any rendering");
      expect(lines.join("\n")).toContain("no recording at");
      expect(lines.join("\n")).toContain("Took ");
      expect(lines.join("\n")).not.toMatch(/Script written|Rendering/);
      const { rows } = await db.query(
        "SELECT kind FROM artifacts WHERE kind IN ('script','scene_plan','render')",
      );
      expect(rows).toEqual([]);
      const video = await db.query<{ state: string; hold_reason: string }>(
        "SELECT state, hold_reason FROM videos",
      );
      expect(video.rows).toEqual([{ state: "needs_human", hold_reason: "stage_failed" }]);
    } finally {
      await db.close();
    }
  }));
