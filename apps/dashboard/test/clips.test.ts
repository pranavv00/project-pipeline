import type * as ChildProcess from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST as again, PUT } from "../src/app/api/clip/[id]/route";
import { POST as create } from "../src/app/api/clip/route";
import { clips } from "../src/clips";

// The copy, stopping and removing are the podcast's, tested there. The edit is tested in
// @studio/workflows. Here a stand-in finishes at once.
const spawned = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => {
  const real = await load<typeof ChildProcess>();
  return {
    ...real,
    spawn: (node: string, args: string[], options: object) => {
      spawned(args, options);
      return real.spawn(node, ["-e", STAND_IN, ...args.slice(2)], options);
    },
  };
});
const STAND_IN = `
  const [, folder] = process.argv.slice(1);
  const fs = require("node:fs");
  const { look } = JSON.parse(fs.readFileSync(folder + "/clip.json"));
  fs.writeFileSync(folder + "/n", JSON.stringify({ state: "done", made: look ?? "data", durationMs: 1, removedMs: 0, sensitive: [] }));
  fs.renameSync(folder + "/n", folder + "/status.json");
`;

let home: string;
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "clips-"));
  await writeFile(join(home, "model.bin"), "");
  vi.stubEnv("WHISPER_MODEL", join(home, "model.bin"));
  vi.stubEnv("STUDIO_CLIP_DIR", join(home, "clips"));
  vi.stubEnv("PORT", "3210");
  vi.stubEnv("DASHBOARD_PASSPHRASE", "");
  vi.stubEnv("STUDIO_SURFACE", "desktop");
  vi.stubEnv("ANTHROPIC_API_KEY", "secret");
  vi.spyOn(process, "cwd").mockReturnValue(join(import.meta.dirname, ".."));
  spawned.mockClear();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(home, { recursive: true, force: true });
});

const host = "localhost:3210";
const ask = (method: string, path: string, body?: BodyInit) =>
  new Request("http://" + host + path, {
    method,
    body,
    headers: { host, origin: "http://" + host },
  });
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const video = Buffer.concat([Buffer.from("\0\0\0\x18ftypisom"), Buffer.alloc(88, 7)]);
const begin = (choices: object) =>
  create(
    ask(
      "POST",
      "/api/clip",
      JSON.stringify({ name: "me.mov", size: video.length, own: true, ...choices }),
    ),
  );

it("edits a clip in the look asked for, then again in another", async () => {
  const { id } = (await (await begin({ look: "tape", language: "en" })).json()) as { id: string };
  await PUT(ask("PUT", `/api/clip/${id}?from=0`, new Uint8Array(video)), at(id));
  expect(await clips.list()).toMatchObject([
    { id, name: "me.mov", language: "en", state: "done", made: "tape" },
  ]);
  const remake = (look: string) =>
    again(ask("POST", "/x", JSON.stringify({ look, language: "hi" })), at(id));
  expect((await remake("nonsense")).status).toBe(400);
  expect((await remake("kinetic")).status).toBe(204);
  expect(await clips.list()).toMatchObject([{ language: "hi", state: "done", made: "kinetic" }]);
  expect(await readFile(join(home, "clips", id, "source"))).toEqual(video);
  expect(spawned).toHaveBeenCalledTimes(2);
  const { env } = spawned.mock.calls[0]![1] as { env: Record<string, string> };
  expect(env).toMatchObject({ WHISPER_MODEL: join(home, "model.bin") });
  expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
});

it("refuses a look or a language it does not know before copying anything", async () => {
  expect((await begin({ look: "billboard" })).status).toBe(400);
  expect((await begin({ language: "fr" })).status).toBe(400);
  expect(await clips.list()).toEqual([]);
});
