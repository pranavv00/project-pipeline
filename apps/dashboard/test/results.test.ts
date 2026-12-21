import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type * as Database from "@studio/db";
import { ManualClock } from "@studio/core";
import { brandResults, DEMO_BRAND_ID, setResultSlots, type PostResult } from "@studio/db";
import { ResultsScreen, unavailable } from "../src/screens/results/results";
import { resultSlots } from "../src/actions";
import { SCREENS, screenOf } from "../src/ui/screens";

const brand = {
  id: DEMO_BRAND_ID,
  slug: "demo",
  name: "Desk",
  profile: { timezone: "Asia/Kolkata" },
};
const clock = new ManualClock("2026-12-15T00:00:00Z");
const db = {
  query: vi.fn().mockResolvedValue({ rows: [{ enabled: true, post: "one", cover: "chosen" }] }),
};
const runtime = vi.fn((_scope?: string) => ({ db, clock, mode: "dry_run" }));
vi.mock("../src/runtime", () => ({ runtime: (scope: string) => runtime(scope) }));
vi.mock("../src/reads", () => ({
  brands: () => [brand, { ...brand, slug: "other", name: "Other" }],
}));
vi.mock("../src/ui/shell-client", () => ({ Snapshot: () => null, UpdatedAgo: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@studio/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Database>()),
  brandResults: vi.fn(),
  setResultSlots: vi.fn(),
}));

const post = {
  publicationId: "one",
  title: "First",
  platform: "youtube",
  slotRule: "configured",
  ageHours: 48,
  publishedAt: "2026-12-13T00:00:00Z",
  capturedAt: "2026-12-14T00:00:00Z",
  checkpoint: "24h",
  sample: 10,
  median: 120,
  views: 240,
  viewsPerHour: 10,
  multiple: 2,
} as PostResult;
it("uses the shared rail and palette registry with a unique shortcut", () => {
  expect(screenOf("/results")).toBe("results");
  expect(SCREENS.filter((s) => s.jump === "r").map((s) => s.key)).toEqual(["results"]);
});

it("explains missing multiples at each evidence boundary", () => {
  for (const [fields, words] of [
    [{ ageHours: 23.99, views: null }, "Under 24 hours"],
    [{ views: null }, "No reading yet"],
    [{ sample: null }, "Outside checkpoint"],
    [{ sample: 9 }, "9 of 10 comparable posts"],
    [{ median: 0 }, "Zero median"],
  ] as const)
    expect(unavailable({ ...post, ...fields, multiple: null })).toBe(words);
});

it("shows the selected brand, newest first, with mode, comparison and local totals", async () => {
  const other = {
    ...post,
    publicationId: "two",
    title: "Second",
    publishedAt: "2026-12-13T01:00:00Z",
    views: 60,
    multiple: 0.5,
    slotRule: "operator" as const,
  };
  const total = {
    start: "2026-12-13",
    platform: "youtube" as const,
    posts: 2,
    measured: 2,
    views: 300,
  };
  vi.mocked(brandResults).mockResolvedValueOnce({
    posts: [post, other],
    best: post,
    worst: other,
    daily: [total],
    weekly: [{ ...total, start: "2026-12-07" }],
  });
  const html = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  expect(brandResults).toHaveBeenCalledTimes(1);
  expect(brandResults).toHaveBeenCalledWith(
    db,
    { brandId: brand.id, mode: "dry_run" },
    clock.now(),
  );
  expect(html).toContain("/results?brand=other");
  const rows = html.match(/<li .*?<\/li>/gs)!;
  expect(rows).toHaveLength(2);
  expect(rows.every((row) => row.includes("Simulated"))).toBe(true);
  expect(rows[0]).toMatch(/Second.*Moved by operator.*Worst.*0.50×/s);
  expect(rows[1]).toMatch(/chosen\?size=row.*First.*Best.*median of 120.*2.00×/s);
  expect(html).toMatch(/By day.*2026-12-13.*300.*By week.*2026-12-07.*300/s);
});

it("keeps young posts visible by default and marks only those without a comparison for filtering", async () => {
  const recent = {
    ...post,
    publicationId: "recent",
    title: "New",
    publishedAt: "2026-12-14T21:00:00Z",
    ageHours: 3,
    capturedAt: null,
    checkpoint: null,
    sample: null,
    views: null,
    viewsPerHour: null,
    median: null,
    multiple: null,
    slotRule: "results" as const,
    slotSample: 15,
  };
  vi.mocked(brandResults).mockResolvedValueOnce({
    posts: [recent, post],
    best: post,
    worst: post,
    daily: [],
    weekly: [],
  });
  const html = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  expect(html).toContain("Show only posts with a comparison");
  expect(html.match(/data-unranked/g)).toHaveLength(1);
  expect(html).toMatch(
    /data-unranked="true".*Slot chosen from results · 15 posts.*Under 24 hours/s,
  );
  expect(html).not.toMatch(/>Best<|>Worst</);
});

it("requests only live data in live mode and keeps the switch available when empty", async () => {
  runtime.mockReturnValueOnce({ db, clock, mode: "live" });
  vi.mocked(brandResults).mockResolvedValueOnce({
    posts: [],
    best: null,
    worst: null,
    daily: [],
    weekly: [],
  });
  const html = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  expect(brandResults).toHaveBeenLastCalledWith(
    db,
    { brandId: brand.id, mode: "live" },
    clock.now(),
  );
  expect(html).toContain("No confirmed posts");
  expect(html).not.toMatch(/simulated/i);
  expect(html).toContain('role="switch"');
});

it("authorizes writes and sends explicit on/off values through the CLI helper", async () => {
  const data = new FormData();
  data.set("brand", brand.id);
  await expect(resultSlots(data)).rejects.toThrow("Invalid slot setting");
  expect(setResultSlots).not.toHaveBeenCalled();
  vi.mocked(setResultSlots).mockResolvedValue(true);
  for (const value of ["off", "on"]) {
    data.set("slots", value);
    await resultSlots(data);
    expect(runtime).toHaveBeenLastCalledWith("action");
    expect(setResultSlots).toHaveBeenLastCalledWith(db, brand.id, value === "on");
  }
});

it("keeps promises and forecast view counts out of Results copy", () => {
  for (const path of [
    "screens/results/results.tsx",
    "app/(console)/results/loading.tsx",
    "app/(console)/results/page.tsx",
  ]) {
    const source = readFileSync(new URL("../src/" + path, import.meta.url), "utf8").replace(
      /\s+/g,
      " ",
    );
    expect(source).not.toMatch(
      /guarantee|promise[ds]?\b(?![.<])|\b(?:will|expect\w*|projected|target|forecast|reach|deliver|earn|get|at least)\b.{0,50}\bviews?\b|\b\d[\d,.]*[km]?\+? views?\b/i,
    );
  }
});
