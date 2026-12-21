import { it, expect } from "vitest";
import type { VideoId } from "@studio/core";
import { listPublications, listReviews } from "@studio/db";
import { temporary } from "../../../../packages/media/src/ffmpeg/run";
import { setup } from "../../../../packages/workflows/src/pipeline/fixture";
import { runDay } from "./run-day";

it("shows the gate, records both approvals and leaves a second dry day unchanged", () =>
  temporary(async (dir) => {
    const { rt, id, options, driver } = await setup(dir, [], false);
    try {
      const command = async (approve: boolean) => {
        const lines: string[] = [];
        const status = await runDay(
          {
            args: [],
            rt,
            values: { brand: "demo", day: "2026-12-21", limit: "1", "approve-held": approve },
            out: (text) => lines.push(text),
            fail: (message) => {
              throw new Error(message);
            },
          },
          options,
        );
        expect(status).toBe(0);
        return lines.join("\n");
      };
      expect(await command(false)).toContain("pnpm studio approve " + id);
      expect(driver).not.toHaveBeenCalled();
      const first = await command(true);
      expect(first).toContain("operator sign-off recorded — approved");
      expect(first).toContain("operator sign-off recorded — reviewed");
      expect(first).toMatch(/measured\s+confirmed\s+confirmed/);
      expect((await listReviews(rt.db, id)).at(-1)?.reviewer).toBe("operator");
      const snapshot = async () =>
        Promise.all(
          ["video_events", "artifacts", "reviews", "publications", "metrics", "agent_runs"].map(
            async (table) => (await rt.db.query("SELECT * FROM " + table + " ORDER BY id")).rows,
          ),
        );
      const before = await snapshot();
      expect(await command(true)).toContain("Nothing changed.");
      expect(await snapshot()).toEqual(before);
      expect(driver).toHaveBeenCalledTimes(1);
      rt.config.publishMode = "live";
      await expect(command(true)).rejects.toThrow("PUBLISH_MODE=live");
    } finally {
      await rt.db.close();
    }
  }));

it("takes the whole demo slate from research to measured offline on recorded agents", () =>
  temporary(async (dir) => {
    // Rendering is stubbed here; everything else replays the recordings a real run uses.
    const { rt, options, driver } = await setup(dir, [], false, true);
    try {
      const lines: string[] = [];
      const run = () =>
        runDay(
          {
            args: [],
            rt,
            values: { brand: "demo", day: "2026-12-21", "approve-held": true },
            out: (text) => lines.push(text),
            fail: (message) => {
              throw new Error(message);
            },
          },
          options,
        );
      expect(await run(), lines.join("\n")).toBe(0);
      const output = lines.join("\n");
      const videos = await rt.db.query<{ id: VideoId; state: string }>(
        "SELECT id, state FROM videos WHERE state <> 'candidate' AND state <> 'failed' ORDER BY id",
      );
      expect(videos.rows.map((v) => v.state)).toEqual(Array(4).fill("measured"));
      for (const { id } of videos.rows) {
        const posts = await listPublications(rt.db, id);
        expect(posts.map((p) => [p.platform, p.status]).sort()).toEqual([
          ["instagram", "confirmed"],
          ["youtube", "confirmed"],
        ]);
        for (const post of posts) {
          const metrics = await rt.db.query<{ checkpoint: string }>(
            "SELECT checkpoint FROM metrics WHERE publication_id=$1 ORDER BY captured_at",
            [post.id],
          );
          expect(metrics.rows.map((m) => m.checkpoint)).toEqual(["24h", "72h", "7d"]);
        }
      }
      // One topic was sent back after review and passed once fixed.
      const reviews = await rt.db.query<{ verdict: string; send_back_to: string | null }>(
        "SELECT verdict, send_back_to FROM reviews WHERE reviewer <> 'operator' ORDER BY id",
      );
      expect(reviews.rows.filter((r) => r.verdict === "send_back")).toEqual([
        { verdict: "send_back", send_back_to: "scene_planner" },
      ]);
      expect(driver).toHaveBeenCalledTimes(5);
      // No writer, planner, packager or reviewer answer came from a fallback.
      const fallbacks = await rt.db.query(
        `SELECT role FROM agent_runs WHERE model='offline'
         AND role IN ('writer','scene_planner','packager','reviewer')`,
      );
      expect(fallbacks.rows).toEqual([]);
      expect(output).not.toContain("Stopped on a failure");
      const renders = driver.mock.calls.length;
      lines.length = 0;
      expect(await run(), lines.join("\n")).toBe(0);
      expect(lines.join("\n")).toContain("Nothing changed.");
      expect(driver).toHaveBeenCalledTimes(renders);
    } finally {
      await rt.db.close();
    }
  }));

it("names a failed video and returns a nonzero status", () =>
  temporary(async (dir) => {
    const { rt, id, options } = await setup(dir, [], false, true);
    try {
      const lines: string[] = [];
      const status = await runDay(
        {
          args: [],
          rt,
          values: { brand: "demo", limit: "1", "approve-held": true },
          out: (text) => lines.push(text),
          fail: (message) => {
            throw new Error(message);
          },
        },
        {
          ...options,
          production: { driver: () => Promise.reject(new Error("Browser unavailable")) },
        },
      );
      expect(status).toBe(1);
      expect(lines).toContain("Stopped on a failure: 1");
      expect(lines.at(-1)).toContain(id);
      expect(lines.at(-1)).toContain("Browser unavailable");
      expect(await listPublications(rt.db, id)).toEqual([]);
    } finally {
      await rt.db.close();
    }
  }));
