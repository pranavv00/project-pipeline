import { loadBreaker, saveBreaker, type Brand } from "@studio/db";
import type { SourceKind, SourceItem } from "@studio/core";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { breakerHeld } from "../breaker";
import { Limited, requestWithin, Unconfigured, type Ledger } from "../quota";
import type { ResearchSource } from "../types";
import { base, burner, cleanupStale, installed, worker, WorkerFailure, type Kind } from "./process";
export { base, cleanPath, installed, model, root, versions, type Kind } from "./process";

const limits = { video: 6, instagram: 0, x: 2, linkedin: 1 };
const last = z.object({ at: z.iso.datetime(), result: z.string().max(100) });
type Env = Record<string, string | undefined>;

/** Strip tracking parameters and reject arbitrary URLs before starting a downloader. */
export function publicVideo(input: string) {
  const u = URL.parse(input);
  if (!u || u.protocol !== "https:" || u.port || u.username || u.password) return;
  const host = u.hostname.replace(/^(www|m|mobile)\./, "");
  const path = u.pathname;
  if (host === "youtube.com" || host === "youtu.be") {
    const id =
      host === "youtu.be"
        ? path.slice(1)
        : path === "/watch"
          ? u.searchParams.get("v")
          : path.match(/^\/shorts\/([\w-]+)\/?$/)?.[1];
    if (id && /^[\w-]{11}$/.test(id)) return "https://www.youtube.com/watch?v=" + id;
  }
  if (host === "instagram.com" && /^\/(reel|p)\/[\w-]+\/?$/.test(path))
    return "https://www.instagram.com" + path;
  if ((host === "x.com" || host === "twitter.com") && /^\/(\w+|i\/web)\/status\/\d+\/?$/.test(path))
    return "https://x.com" + path;
  if (
    host === "linkedin.com" &&
    /^\/(posts\/[\w-]+|feed\/update\/urn:li:activity:\d+)\/?$/.test(path)
  )
    return "https://www.linkedin.com" + path;
}

const LINKEDIN_COMPANY = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,99}$/;
const INSTAGRAM_ACCOUNT = /^(?!\.+$)[\w.]{1,30}$/;
const INSTAGRAM_HASHTAG = /^#[\p{L}\p{M}\p{N}_]{1,100}$/u;
const X_ACCOUNT = /^@\d{1,25}$/;

function hasControlChar(value: string) {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/** Validate and normalise every collector target before checking quota or spawning a worker. */
function validateTarget(kind: Kind, target: string): string {
  switch (kind) {
    case "video": {
      const canonical = publicVideo(target);
      if (!canonical) throw new WorkerFailure("invalid video URL");
      return canonical;
    }
    case "linkedin":
      if (!LINKEDIN_COMPANY.test(target)) throw new WorkerFailure("invalid linkedin target");
      return target;
    case "instagram":
      if (!INSTAGRAM_ACCOUNT.test(target) && !INSTAGRAM_HASHTAG.test(target))
        throw new WorkerFailure("invalid instagram target");
      return target;
    case "x":
      if (target.startsWith("@")) {
        if (!X_ACCOUNT.test(target)) throw new WorkerFailure("invalid x target");
        return target;
      }
      if (!target || target !== target.trim() || target.length > 500 || hasControlChar(target))
        throw new WorkerFailure("invalid x target");
      return target;
  }
}

function identity(item: SourceItem) {
  const url = publicVideo(item.url) ?? item.url;
  return url.replace("/p/", "/reel/").replace(/\/$/, "");
}
function targets(kind: Exclude<Kind, "video">, brand: Brand) {
  const s = brand.profile.sources;
  switch (kind) {
    case "x":
      return [...(s.xAccountIds ?? []).map((id) => "@" + id), ...(s.queries ?? [])];
    case "instagram":
      return [
        ...s.instagramAccounts.filter((name) => /^[\w.]{1,30}$/.test(name)),
        ...(s.instagramHashtags ?? []).map((t) => "#" + t),
      ];
    case "linkedin":
      return s.linkedinCompanies ?? [];
  }
}

/** Bind only the master switch and research-only session paths, never Studio credentials. */
export function collectors(ledger: Ledger, env: Env, dispatch = worker, stateDir = base) {
  const seen = new Map<string, Set<string>>();
  const observed = (brand: Brand, item: SourceItem) =>
    seen.get(brand.id + ":" + item.source)?.has(item.sourceItemId);
  const official = new WeakMap<Brand, Map<string, Promise<SourceItem[]>>>();
  function withOfficial(sources: readonly ResearchSource[]) {
    return sources.map((source) => {
      if (!["instagram", "x", "linkedin"].includes(source.kind)) return source;
      return {
        ...source,
        poll(b: Brand, media?: Map<string, string>, completed: SourceItem[] = []) {
          const pending = official.get(b) ?? new Map<string, Promise<SourceItem[]>>();
          official.set(b, pending);
          const result = source.poll(b, media, completed);
          pending.set(
            source.kind,
            result.catch(() => completed),
          );
          return result;
        },
      };
    });
  }
  const enabled = env.COLLECTORS_ENABLED === "true";
  const paths = { x: env.X_BURNER_SESSION, linkedin: env.LINKEDIN_BURNER_SESSION };
  const session = (kind: Kind) =>
    kind === "x" || kind === "linkedin" ? burner(paths[kind]) : undefined;
  async function cooldown(kind: Kind, b: Brand) {
    const { rows } = await ledger.db.query<{ until: Date | null }>(
      "SELECT retry_at AS until FROM research_windows WHERE bucket=$1",
      ["collector:" + kind + ":" + b.id],
    );
    const until = rows[0]?.until;
    return until && until > ledger.clock.now() ? until : undefined;
  }
  function reason(kind: Kind, brand: Brand) {
    if (kind === "instagram") return "disabled: logged-out reels require login (HTTP 401)";
    if (!enabled) return "COLLECTORS_ENABLED is off";
    if (brand.paused) return "brand paused";
    if (!brand.profile.collectors?.[kind]) return "disabled for brand";
    if ((kind === "x" || kind === "linkedin") && !session(kind))
      return (
        "missing or unsafe " + kind.toUpperCase() + "_BURNER_SESSION (private file outside repo)"
      );
    if (dispatch === worker && !installed(kind)) return "not installed";
  }
  const file = (kind: Kind, b: Brand) => join(stateDir, kind, b.id + ".json");
  async function status(kind: Kind, b: Brand) {
    try {
      return last.parse(JSON.parse(await readFile(file(kind, b), "utf8")));
    } catch {
      return;
    }
  }
  async function record(kind: Kind, b: Brand, result: string) {
    await mkdir(join(stateDir, kind), { recursive: true, mode: 0o700 });
    await writeFile(
      file(kind, b),
      JSON.stringify({ at: ledger.clock.now().toISOString(), result }),
      { mode: 0o600 },
    );
  }
  async function run(kind: Kind, b: Brand, target: string, destination?: string) {
    const why = reason(kind, b);
    if (why) throw new Unconfigured(why);
    await cleanupStale(stateDir);
    target = validateTarget(kind, target);
    const bucket = "collector:" + kind + ":" + b.id;
    // The existing breaker table uses text keys. A smoke call must respect the same
    // failures as research, including for downloads outside scout polling.
    const key = ("collector:" + kind) as SourceKind;
    const held = breakerHeld.getStore() === key;
    if (!held) {
      const now = ledger.clock.now();
      await ledger.db.transaction(async (tx) => {
        const state = await loadBreaker(tx, b.id, key);
        if (state.retryAt && state.retryAt > now) throw new Limited(state.retryAt);
      });
    }
    let value: SourceItem[] | number | undefined;
    let failure = "";
    try {
      await requestWithin(ledger, bucket, limits[kind], async () => {
        try {
          const path = session(kind);
          if ((kind === "linkedin" || kind === "x") && !path) throw new Unconfigured();
          // Only scene jobs return cut times, and those never pass through here.
          value = (await dispatch({ kind, target, session: path }, destination)) as
            SourceItem[] | number;
          return { status: 200, body: "" };
        } catch (e) {
          failure =
            e instanceof WorkerFailure
              ? e.message
              : e instanceof z.ZodError
                ? "invalid worker output"
                : "unexpected " + (e instanceof Error ? e.name : "failure");
          // Public Shorts worked logged out, but the media host intermittently returned
          // 403. Stop immediately and use the ledger's 15-minute default for this case.
          if (failure === "media refused") return { status: 429, body: "" };
          if (!/^(HTTP (401|403|429|999)|login or challenge|LoginRequiredException)$/.test(failure))
            throw new WorkerFailure(failure);
          // A challenge must stop this source immediately, even across process restarts.
          return { status: 429, headers: { "retry-after": "86400" }, body: "" };
        }
      });
    } catch (e) {
      if (failure) {
        await record(kind, b, failure);
        if (!held) {
          await ledger.db.transaction(async (tx) => {
            const state = await loadBreaker(tx, b.id, key);
            const failures = state.failures + 1;
            const retryAt =
              e instanceof Limited
                ? e.until
                : failures >= 3
                  ? new Date(+ledger.clock.now() + 900000)
                  : null;
            await saveBreaker(tx, b.id, key, { failures, retryAt });
          });
        }
      }
      throw e;
    }
    if (value === undefined) throw new Error("Missing collector result");
    if (!held) await saveBreaker(ledger.db, b.id, key, { failures: 0, retryAt: null });
    await record(kind, b, typeof value === "number" ? value + " bytes" : value.length + " items");
    return value;
  }
  function source(kind: Exclude<Kind, "video">): ResearchSource {
    return {
      kind,
      tier: "collector",
      origin: "live",
      timeoutMs: limits[kind] * 121000,
      isConfigured: (b) => !reason(kind, b) && targets(kind, b).length > 0,
      async poll(b, _media, completed = []) {
        const key = b.id + ":" + (kind === "instagram" ? "instagram" : "rss");
        const ids = seen.get(key) ?? new Set<string>();
        seen.set(key, ids);
        for (const target of new Set(targets(kind, b).slice(0, limits[kind]))) {
          const items = await run(kind, b, target);
          if (!Array.isArray(items)) continue;
          // Graph media IDs and Instagram public media IDs can differ for the same shortcode.
          const upstream = (await official.get(b)?.get(kind)) ?? [];
          const unique = new Set(
            [...upstream, ...completed].flatMap((i) => [i.sourceItemId, identity(i)]),
          );
          for (const item of items) {
            if (
              kind === "instagram" &&
              b.profile.sources.watchMediaIds?.includes(item.sourceItemId)
            )
              continue;
            if (unique.has(item.sourceItemId) || unique.has(identity(item))) continue;
            unique.add(item.sourceItemId);
            unique.add(identity(item));
            if (ids.size >= 200) ids.clear();
            ids.add(item.sourceItemId);
            completed.push(item);
          }
        }
        return completed;
      },
    };
  }
  return {
    enabled,
    cooldown,
    reason,
    observed,
    withOfficial,
    status,
    run,
    record,
    sources: enabled ? [source("instagram"), source("x"), source("linkedin")] : [],
  };
}
export type Collectors = ReturnType<typeof collectors>;

/** Describe a failed smoke without printing worker diagnostics or remote text. */
export async function failureMessage(service: Collectors, kind: Kind, b: Brand, error: unknown) {
  if (error instanceof Limited)
    return (
      ((await service.status(kind, b))?.result ?? "daily limit") +
      " (back off until " +
      error.until.toISOString() +
      ")"
    );
  return error instanceof WorkerFailure ? error.message : "analysis unavailable";
}
