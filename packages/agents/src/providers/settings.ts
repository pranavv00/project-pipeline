import { readFileSync, mkdirSync, writeFileSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { AGENT_ROLES, type AgentRole } from "../runner/types";
import { DEFAULT_MODEL } from "../runner/sdk-runner";
import { descriptors, presets } from "./catalog";

export const defaultFile = fileURLToPath(
  new URL("../../../../.studio/providers.json", import.meta.url),
);
const name = z
  .string()
  .regex(/^[a-zA-Z][\w-]{0,63}$/)
  .refine((s) => !(s in Object.prototype));
const spec = z.strictObject({
  name,
  kind: name,
  model: z
    .string()
    .regex(/^[a-zA-Z0-9][\w.:/-]{0,159}$/)
    .optional(),
  effort: z.enum(["none", "low", "medium", "high", "xhigh", "max"]).optional(),
  keyEnv: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]*_API_KEY$/)
    .optional(),
  baseUrl: z.string().optional(),
  images: z.boolean().optional(),
});
export const routeName = z.enum(["default", ...AGENT_ROLES]);
const settings = z.strictObject({
  instances: z.array(spec),
  routes: z.partialRecord(routeName, name),
});
export type Settings = z.infer<typeof settings>;
export type Instance = Settings["instances"][number] & { model: string; images: boolean };

function validRoot(value: string) {
  try {
    const u = new URL(value);
    return (
      (u.protocol === "https:" ||
        (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash
    );
  } catch {
    return false;
  }
}

/** Resolve only known settings. Validation errors never reflect submitted credentials. */
export function instance(value: unknown): Instance {
  const p = spec.safeParse(value).data;
  if (!p)
    throw new Error(
      "Invalid provider settings. Use a variable name ending in _API_KEY, never a key.",
    );
  const cli = descriptors[p.kind],
    http = presets[p.kind],
    sdk = p.kind === "anthropic";
  if (cli && !cli.enabled) throw new Error("Unverified CLI disabled. " + cli.reason);
  if (!cli && !http && !sdk)
    throw new Error("Unknown kind. Run providers doctor for supported kinds.");
  if ((!http && p.baseUrl) || (cli && p.keyEnv) || (!http && p.images !== undefined))
    throw new Error("Unsupported provider option.");
  if (
    p.baseUrl !== undefined &&
    (!validRoot(p.baseUrl) ||
      (!p.keyEnv &&
        (!http?.local ||
          !["localhost", "127.0.0.1", "[::1]"].includes(new URL(p.baseUrl).hostname))))
  )
    throw new Error(
      "Use an HTTPS or loopback base URL and an explicit key variable for custom endpoints.",
    );
  const efforts =
    cli?.efforts ??
    (sdk
      ? ["low", "medium", "high", "xhigh", "max"]
      : http?.effort
        ? ["low", "medium", "high"]
        : []);
  if (p.effort && !efforts.includes(p.effort))
    throw new Error("Unsupported effort for this provider.");
  return {
    ...p,
    model: p.model ?? cli?.model ?? http?.model ?? DEFAULT_MODEL,
    images: cli?.images ?? p.images ?? http?.images ?? true,
    keyEnv: p.keyEnv ?? http?.key ?? (sdk ? "ANTHROPIC_API_KEY" : undefined),
    baseUrl: p.baseUrl ?? http?.url,
  };
}

/** Read a fresh snapshot. A missing file is the only implicit empty configuration. */
export function readSettings(path = defaultFile): Settings {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { instances: [], routes: {} };
    throw e;
  }
  try {
    const data = settings.parse(JSON.parse(raw));
    data.instances.forEach(instance);
    if (new Set(data.instances.map((i) => i.name)).size !== data.instances.length)
      throw new Error();
    return data;
  } catch {
    throw new Error("Invalid Studio provider settings.");
  }
}

/** Resolve a configured name without using it as an object property. */
export function lookup(data: Settings, id: string) {
  const item = data.instances.find((i) => i.name === id);
  if (!item) throw new Error("Unknown provider instance.");
  return instance(item);
}

// Collapse version, hosting path and tier aliases before checking independence.
function family(i: Instance) {
  if (i.kind === "claude" || i.kind === "anthropic") return "claude";
  const model = i.model.toLowerCase().split("/").at(-1)!;
  if (/claude|opus|sonnet|haiku/.test(model)) return "claude";
  if (/gpt|codex|^o\d|astra/.test(model)) return "gpt";
  if (/gemini|helium/.test(model)) return "gemini";
  if (/mistral|mixtral|ministral|codestral/.test(model)) return "mistral";
  for (const family of ["llama", "qwen", "grok", "deepseek", "kimi", "minimax", "gemma"]) {
    if (model.includes(family)) return family;
  }
  return model.match(/[a-z]+/)?.[0] ?? "unknown";
}

/** Only the Anthropic SDK is given web tools. Anyone else would answer from memory. */
export const canResearch = (p: Instance) => p.kind === "anthropic";

/** Validate effective routes including inherited defaults, also for hand-edited files. */
export function validateRoutes(data: Settings) {
  const get = (role: AgentRole) => {
    const id = data.routes[role] ?? data.routes.default;
    return id ? lookup(data, id) : undefined;
  };
  for (const role of AGENT_ROLES) {
    const p = get(role);
    if (p && !p.images && (role === "vision_check" || role === "reviewer"))
      throw new Error(role + " requires images. This provider cannot accept them.");
  }
  const review = get("reviewer");
  for (const role of ["writer", "packager"] as const) {
    const author = get(role);
    if (
      review &&
      author &&
      (family(review) === family(author) ||
        [family(review), family(author)].some((f) =>
          ["unknown", "auto", "latest", "default"].includes(f),
        ))
    )
      throw new Error(
        "Independent review requires a reviewer from a different model family than the " +
          role +
          ". Route the reviewer before setting the default.",
      );
  }
  for (const role of ["writer", "film_outliner"] as const) {
    const p = get(role);
    if (p && !canResearch(p))
      throw new Error(
        `${role} researches the web, which only an anthropic provider can do here. Route ${role} to one.`,
      );
  }
}

/** Atomically replace the instance and routing snapshot, never credentials. */
export function saveSettings(data: Settings, path = defaultFile) {
  const checked = settings.safeParse(data).data;
  if (!checked) throw new Error("Invalid instance or role.");
  checked.instances.forEach(instance);
  validateRoutes(checked);
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + "." + randomUUID();
  writeFileSync(temp, JSON.stringify(checked, null, 2), { mode: 0o600, flag: "wx" });
  renameSync(temp, path);
}
