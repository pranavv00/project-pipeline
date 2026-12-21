import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { CommandContext } from "../command";
import { podcastCommand } from "./podcast";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "studio-podcast-"));
  await writeFile(join(dir, "talk.mp4"), "not a video");
  await writeFile(join(dir, "talk-edit.mp4"), "an earlier edit");
});
afterAll(() => rm(dir, { recursive: true, force: true }));

async function refusal(values: CommandContext["values"]) {
  const said: string[] = [];
  const code = await podcastCommand.run({
    values,
    args: [],
    rt: undefined as never,
    out: () => {},
    fail: (message) => (said.push(message), 1),
  });
  expect(code).toBe(1);
  return said.join();
}

it("refuses to start without a clip, rights, a local file or a free place to write", async () => {
  const clip = join(dir, "talk.mp4");
  expect(await refusal({ own: true })).toContain("--clip");
  expect(await refusal({ clip })).toContain("--own");
  expect(await refusal({ clip: "https://example.com/a.mp4", own: true })).toContain("not a URL");
  expect(await refusal({ clip: join(dir, "none.mp4"), own: true })).toContain("No file");
  expect(await refusal({ clip, own: true })).toContain("already exists");
  expect(await refusal({ clip, own: true, out: join(dir, "x.mov") })).toContain(".mp4");
});
