// Exercise the staged Next server, normal PGlite lock, socket and worker without opening a GUI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { request } from "node:http";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { coreEnv, freePort, startTemporal } from "../shell/lifecycle.mjs";

const desktop = resolve(import.meta.dirname, "..");
const bin = join(desktop, "out/bin");
const runtime = join(desktop, "out/runtime");
const cli = join(desktop, "shell/cli.mjs");
const run = promisify(execFile);

function status(port, host, cookie = "") {
  return new Promise((resolve, reject) => {
    const req = request(
      { hostname: "127.0.0.1", port, path: "/today", headers: { host, cookie } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
}

test(
  "desktop session, loopback socket CLI and direct CLI after shutdown",
  { timeout: 180000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-core-"));
    const temporal = await startTemporal(
      join(bin, process.platform === "win32" ? "temporal.exe" : "temporal"),
      dir,
    );
    try {
      const note = join(dir, "brain/demo/niche.md");
      for (const crash of [true, false]) {
        const port = await freePort();
        const token = randomBytes(32).toString("hex");
        // A Node child supplies just Electron's parentPort API. Secrets are sent over IPC.
        const child = spawn(
          process.execPath,
          [
            "-e",
            `
 process.parentPort={
   on:(_,handler)=>process.on("message",data=>{
     if (data.type === "boot") {
       const dump=JSON.stringify([process.argv, process.env]);
       if (/KEK|VAULT_KEY|TOKEN/.test(dump) || dump.includes(data.STUDIO_SHELL_TOKEN)) process.exit(2);
     }
     handler({data});
   }),
   postMessage:msg=>process.send(msg)
 };
 require(process.argv[1]);
 `,
            join(desktop, "shell/core.cjs"),
          ],
          {
            cwd: dir,
            env: coreEnv({}, dir, bin, port, temporal.address),
            stdio: ["ignore", "inherit", "inherit", "ipc"],
            serialization: "advanced",
          },
        );
        const exit = once(child, "exit");
        const inbox = async () => {
          const { stdout } = await run(process.execPath, [cli, "inbox"], {
            env: { ...process.env, STUDIO_USER_DATA: dir },
          });
          assert.match(stdout, /Inbox empty/);
        };
        try {
          const ready = once(child, "message");
          child.send({
            type: "boot",
            runtime,
            STUDIO_SHELL_TOKEN: token,
            keys: { account_token: randomBytes(32), agent_key: randomBytes(32) },
          });
          assert.equal((await Promise.race([ready, exit]))[0], "ready");
          const local = "127.0.0.1:" + port;
          let code;
          for (let i = 0; i < 100 && !code; i++) {
            code = await status(port, local).catch(() => null);
            if (!code) await delay(100);
          }
          assert.equal(code, 401);
          assert.equal(await status(port, "outside.example"), 403);
          assert.equal(await status(port, local, "studio-operator=" + token), 200);
          if (crash) {
            await writeFile(note, "creator edit");
            child.kill("SIGKILL");
            await exit;
            continue;
          }
          assert.equal(await readFile(note, "utf8"), "creator edit");
          await inbox();
          child.send({ type: "stop" });
          assert.equal((await exit)[0], 0);
          await inbox();
        } finally {
          if (child.exitCode === null) child.kill("SIGKILL");
          await exit;
        }
      }
    } finally {
      await temporal.stop();
      await rm(dir, { recursive: true, force: true });
    }
  },
);
