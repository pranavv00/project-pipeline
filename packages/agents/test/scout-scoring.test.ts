import { expect, it } from "vitest";
import {
  createEmbedder,
  FakeEmbedder,
  novelty,
  outlier,
  totalScore,
  velocity,
  VoyageEmbedder,
} from "../src/scout/index";

it("uses a same-age median and projects other ages only at cold start", () => {
  const history = [10, 30, 400].map((views) => ({ ageHours: 24, views }));
  expect(outlier(120, 24, [...history, { ageHours: 100, views: 800 }])).toEqual({
    value: 4,
    method: "history",
  });
  expect(outlier(120, 6, history)).toEqual({ value: 8, method: "growth_curve" });
  expect(outlier(undefined, 1, history).value).toBeNull();
  expect(velocity(20, 30, 1)).toBe(0);
  expect(velocity(20, 10, 0)).toBeNull();
  expect(novelty()).toBeNull();
  expect(novelty(-1e-8)).toBe(0);
});
it("renormalizes available signals and bounds the total", () => {
  const feed = { fit: 8, velocity: null, novelty: null, outlier: null };
  expect(totalScore(feed)).toBe(80);
  expect(totalScore({ ...feed, fit: null })).toBe(50);
  expect(totalScore({ fit: 10, velocity: 1e9, outlier: 100, novelty: 2 })).toBe(100);
});
it("makes deterministic unit vectors with close paraphrases and distant unrelated stories", async () => {
  const fake = createEmbedder({});
  expect(fake).toBeInstanceOf(FakeEmbedder);
  const texts = [
    "India launches new AI phones",
    "Artificial intelligence smartphones unveiled in India",
    "Sourdough bread baking",
  ];
  const vectors = await fake.embed(texts);
  expect(vectors).toEqual(await fake.embed(texts));
  const first = vectors[0]!;
  expect(first).toHaveLength(1024);
  expect(Math.hypot(...first)).toBeCloseTo(1);
  const dot = (v: number[]) => v.reduce((sum, x, i) => sum + x * first[i]!, 0);
  expect(dot(vectors[1]!)).toBeGreaterThan(0.85);
  expect(dot(vectors[2]!)).toBeLessThan(0.2);
});
it("maps Voyage results by index and refuses malformed vectors offline", async () => {
  const [a, b] = await new FakeEmbedder().embed(["hello", "world"]);
  const provider = new VoyageEmbedder("fixture", {
    get: () => {
      throw new Error();
    },
    post: () =>
      Promise.resolve({
        status: 200,
        body: JSON.stringify({
          data: [
            { index: 1, embedding: b },
            { index: 0, embedding: a },
          ],
        }),
      }),
  });
  expect(await provider.embed(["hello", "world"])).toEqual([a, b]);
  await expect(provider.embed(["hello"])).rejects.toThrow();
});
