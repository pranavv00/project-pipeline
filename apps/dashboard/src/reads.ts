import { cache } from "react";
import { listBrands, publishingPaused } from "@studio/db";
import { runtime } from "./runtime";

/** Reads the shell and the screen both need, done once per request however many ask. */
export const brands = cache(async () => listBrands((await runtime()).db));
export const paused = cache(async () => publishingPaused((await runtime()).db));
