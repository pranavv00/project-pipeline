/* global require */
// https://www.electronjs.org/docs/latest/tutorial/sandbox
// The dashboard uses HTTP exclusively. Expose no native handles or IPC methods.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- sandboxed preloads use CommonJS.
const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("studioDesktop", Object.freeze({ desktop: true }));
