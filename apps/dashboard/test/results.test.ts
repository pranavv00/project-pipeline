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
  query: vi.fn().mockResolvedValue({
    rows: [
      {
        enabled: true,
        post: "one",
        cover: "chosen",
        url: "https://www.youtube.com/watch?v=abc",
      },
    ],
  }),
};
const runtime = vi.fn((_scope?: string) => ({ db, clock, mode: "dry_run" }));
vi.mock("../src/runtime", () => ({ runtime: (scope: string) => runtime(scope) }));
vi.mock("../src/reads", () => ({
  brands: () => [brand, { ...brand, slug: "other", name: "Other" }],
}));
vi.mock("../src/ui/shell-client", () => ({ Snapshot: () => null, useLive: () => ({}) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@studio/db", async (importOriginal) => ({
  ...(await importOriginal<typeof Database>()),
  brandResults: vi.fn(),
  setResultSlots: vi.fn(),
}));

const post = {
  publicationId: "one",
  videoId: "video-one",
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
    [{ ageHours: 23.99, views: null }, "First count after a day"],
    [{ views: null }, "No reading yet"],
    [{ sample: null }, "Counted too late to compare"],
    [{ sample: 9 }, "9 of 10 posts needed"],
    [{ median: 0 }, "Usual is zero"],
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
  const rows = html.match(/<li class="result-grid".*?<\/li>/gs)!;
  expect(rows).toHaveLength(2);
  expect(html).toContain("Simulated figures, not real viewers.");
  expect(html).toContain("1 of 2 posts beat the usual");
  expect(rows[0]).toMatch(/Second.*Moved by operator.*0.50×.*Worst/s);
  expect(rows[1]).toMatch(/chosen\?size=strip.*First.*median of 120.*2.00×.*Best/s);
  expect(html).toMatch(/By day.*13 Dec.*300.*By week.*7 Dec.*300/s);
});

it("opens each post's details from its cover, and the post itself only when it is really out", async () => {
  const second = { ...post, publicationId: "two", videoId: "video-two" } as PostResult;
  const results = { posts: [post, second], best: post, worst: post, daily: [], weekly: [] };
  vi.mocked(brandResults).mockResolvedValue(results);
  const dry = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  expect(dry).toContain("/today?brand=demo&amp;open=video-one");
  expect(dry).toContain("Dry run");
  expect(dry).not.toContain("youtube.com");

  runtime.mockReturnValueOnce({ db, clock, mode: "live" });
  const live = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  const rows = live.match(/<li class="result-grid".*?<\/li>/gs)!;
  expect(rows[0]).toContain('href="https://www.youtube.com/watch?v=abc"');
  // No stored address: the details still open, and there is no dead link.
  expect(rows[1]).toContain("open=video-two");
  expect(rows[1]).not.toMatch(/Watch it|Dry run/);
});

it("says when a young post will be counted and keeps it in the list", async () => {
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
  expect(html).toMatch(/New.*Slot chosen from results · 15 posts.*First count after a day/s);
  expect(html).not.toMatch(/Best so far|Worst so far/);
});

it("opens a dozen posts at a time and keeps the brand in the link for more", async () => {
  const posts = Array.from({ length: 15 }, (_, i) => ({ ...post, publicationId: "p" + i }));
  const results = { posts, best: post, worst: post, daily: [], weekly: [] };
  vi.mocked(brandResults).mockResolvedValue(results);
  const first = renderToStaticMarkup(await ResultsScreen({ slug: "demo" }));
  expect(first.match(/class="result-grid"/g)).toHaveLength(12);
  expect(first).toContain("/results?brand=demo&amp;show=36");
  const all = renderToStaticMarkup(await ResultsScreen({ slug: "demo", show: 36 }));
  expect(all.match(/class="result-grid"/g)).toHaveLength(15);
  expect(all).not.toContain("Show more");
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
