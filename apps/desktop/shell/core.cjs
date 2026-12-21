/* global process, console */
// https://www.electronjs.org/docs/latest/api/utility-process

const port = process.parentPort;
let stopping = false;
let running;

port.on("message", ({ data }) => {
  if (data.type === "stop") {
    stopping = true;
    void Promise.resolve(running)
      .then((stop) => stop?.())
      .then(
        () => process.exit(0),
        () => process.exit(1),
      );
    return;
  }
  if (stopping || running || data.type !== "boot") return;
  running = boot(data);
  void running.catch((error) => {
    console.error("Studio core failed", error.name, error.code);
    process.exit(1);
  });
});

async function boot(data) {
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const { freePort } = await import("./lifecycle.mjs");
  const { join } = await import("node:path");
  const { pathToFileURL } = await import("node:url");
  const { runtime } = data;
  await import(pathToFileURL(join(runtime, "register.mjs")));
  const { start } = await import(pathToFileURL(join(runtime, "packages/workflows/desktop.mjs")));
  const stop = await start(data, PGLiteSocketServer, await freePort());
  port.postMessage("ready");
  return stop;
}
