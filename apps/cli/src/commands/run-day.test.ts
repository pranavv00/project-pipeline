import { it, expect } from "vitest";
import { listReviews } from "@studio/db";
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
