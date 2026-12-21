import { afterAll, beforeAll, expect, it } from "vitest";
import { getBrandBySlug, listBrandStyles, type Brand, type Db, type Style } from "@studio/db";
import { createTestDb } from "@studio/db/testing";
import { createOfflineRunner } from "../runner/index";
import {
  NO_OFFLINE_SCRIPT,
  NoOfflineScriptError,
  allowRehearsalScripts,
  offlineScript,
  writeScript,
  type WriteScriptInput,
} from "./write-script";

let db: Db;
let brand: Brand;
let style: Style;
beforeAll(async () => {
  db = await createTestDb();
  brand = (await getBrandBySlug(db, "demo"))!;
  style = (await listBrandStyles(db, brand.id)).find((s) => s.slug === "news-in-24-hours")!;
});
afterAll(() => db.close());

const input = (): WriteScriptInput => ({
  brand,
  style,
  topic: "Foldable phones get cheaper",
  angle: "What a buyer gives up at the lower price",
  lessons: [],
  lead: { url: "https://news.example/foldables", title: "Foldables drop in price" },
  brief: {
    hook: "Open on the price tag.",
    beats: style.spec.beats.map(({ name, purpose }) => ({ name, purpose })),
    lengthSec: 55,
    titlePattern: style.spec.titlePattern,
    thumbnailPattern: "One phone, one price.",
    whyItWorks: "Prices moved.",
    gap: "Nobody compared what changed.",
    styleSlug: style.slug,
  },
});

it("never passes the generic rehearsal off as a script for an unrecorded topic", async () => {
  const runner = createOfflineRunner({ db });
  const attempt = writeScript(runner, input());
  await expect(attempt).rejects.toBeInstanceOf(NoOfflineScriptError);
  await expect(attempt).rejects.toThrow(NO_OFFLINE_SCRIPT);
  const { rows } = await db.query<{ status: string; model: string | null }>(
    "SELECT status, model FROM agent_runs WHERE role='writer'",
  );
  expect(rows).toEqual([{ status: "error", model: null }]);
});

it("rehearses only for a runner a test opted in", async () => {
  const script = await writeScript(allowRehearsalScripts(createOfflineRunner({ db })), input());
  expect(script).toEqual(offlineScript(input()));
  // The rehearsal keeps the whole topic in its opening, never a cut-off fragment.
  expect(script.lines[0]!.text).toBe(
    "Foldable phones get cheaper — Would this change how you work tomorrow?",
  );
});
