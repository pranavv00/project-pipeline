import { query } from "@anthropic-ai/claude-agent-sdk";
import { systemClock } from "@studio/core";
import type { Db } from "@studio/db";
import { z } from "zod";
import { runAttempts } from "../runner/attempts";
import { AgentUnavailableError, DEFAULT_BUDGET, type AgentRunner } from "../runner/types";
import { askProvider, type Options } from "./adapters";
import { descriptors, presets } from "./catalog";
import { diagnose } from "./process";
import {
  instance,
  lookup,
  readSettings,
  saveSettings,
  validateRoutes,
  routeName,
  type Instance,
} from "./settings";

export { ProviderFailure } from "./process";

/** Pin a validated routing snapshot for the lifetime of a worker. */
export function routedRunner(
  path: string | undefined,
  options: Omit<Options, "query">,
): AgentRunner {
  let snapshot: ReturnType<typeof readSettings> | undefined;
  return {
    mode: "live",
    async run(request) {
      let p: Instance;
      try {
        const data = (snapshot ??= readSettings(path));
        validateRoutes(data);
        if (!data.instances.length) {
          if (request.role === "reviewer")
            throw new Error(
              "Independent review requires a different model family from the Anthropic writer and packager.",
            );
          p = instance({ name: "legacy", kind: "anthropic", model: options.model });
        } else {
          if (!data.routes.default)
            throw new Error(
              "Set a default provider and an independent reviewer before running live.",
            );
          p = lookup(data, data.routes[request.role] ?? data.routes.default);
        }
      } catch (error) {
        throw new AgentUnavailableError(
          request.role,
          error instanceof Error ? error.message : "Invalid routing.",
        );
      }
      return runAttempts(
        {
          mode: "live",
          db: options.db,
          budget: options.budget ?? DEFAULT_BUDGET,
          clock: options.clock ?? systemClock,
        },
        request,
        (feedback) => askProvider(p, request, { ...options, query }, feedback),
      );
    },
  };
}

/** Manage local configuration. Only the explicit test verb may contact a model. */
export async function manageProviders(
  path: string | undefined,
  db: Db,
  args: string[],
  flags: Record<string, string | boolean | undefined>,
  out: (line: string) => void,
  env = process.env,
) {
  const [action, id, target, extra] = args;
  const data = readSettings(path);
  // Refuse a pasted credential even when it was supplied in a metadata field.
  const metadata = JSON.stringify([args, flags, data]);
  if (
    Object.entries(env).some(
      ([k, v]) =>
        k.endsWith("_API_KEY") &&
        v &&
        v.length >= 8 &&
        metadata.includes(JSON.stringify(v).slice(1, -1)),
    )
  )
    throw new Error("Use an API key variable name, never its value.");
  if (action === "doctor") {
    for (const line of await diagnose(env)) out(line);
    const keys = new Set(["ANTHROPIC_API_KEY", ...Object.values(presets).map((p) => p.key)]);
    for (const item of data.instances) if (item.keyEnv) keys.add(item.keyEnv);
    for (const key of keys) out(key + " — " + (env[key]?.trim() ? "set" : "unset"));
    return;
  }
  if (action === "list") {
    out(
      "Kinds: " +
        [
          "anthropic",
          ...Object.keys(presets),
          ...Object.keys(descriptors).filter((k) => descriptors[k]?.enabled),
        ].join(", "),
    );
    for (const item of data.instances) {
      const p = instance(item);
      out(
        [p.name, p.kind, p.model, p.effort, p.images ? "images" : "text", p.keyEnv]
          .filter(Boolean)
          .join(" "),
      );
    }
    for (const [role, name] of Object.entries(data.routes)) out(role + " -> " + name);
    if (!data.routes.default)
      out("No default route. Recordings are the default with AGENT_MODE=fixture.");
    return;
  }
  if (!id || extra)
    throw new Error(
      "Use providers add NAME --kind KIND, remove NAME, test NAME, or route ROLE NAME.",
    );
  if (action === "test") {
    const p = lookup(data, id);
    out("This test makes one real call and may spend money or subscription quota.");
    const start = performance.now();
    const schema = z.object({ answer: z.literal("ok") });
    const attempt = await askProvider(
      p,
      {
        role: "scout",
        schema,
        system: "Respond in JSON.",
        prompt: 'Return {"answer":"ok"}.',
        tools: "none",
        scope: {},
        fixtureKey: "provider-test",
      },
      { db, query, env, timeoutMs: 60000 },
    );
    const parsed = attempt.kind === "answer" ? schema.safeParse(attempt.raw).data : undefined;
    out(p.model + " " + Math.round(performance.now() - start) + " ms");
    if (!parsed)
      throw new Error(
        attempt.kind === "unavailable" || attempt.kind === "over_budget"
          ? attempt.message
          : "Invalid test answer.",
      );
    out(JSON.stringify(parsed));
    return;
  }
  if (action === "add") {
    if (data.instances.some((p) => p.name === id)) throw new Error("Provider name already exists.");
    const item = {
      name: id,
      kind: flags.kind ?? target,
      model: flags.model,
      effort: flags.effort,
      keyEnv: flags["key-env"],
      baseUrl: flags["base-url"],
      images: flags.images,
    };
    const p = instance(item);
    data.instances.push({
      ...p,
      images: typeof flags.images === "boolean" ? flags.images : undefined,
      baseUrl: typeof item.baseUrl === "string" ? item.baseUrl : undefined,
    });
  } else if (action === "remove") {
    lookup(data, id);
    data.instances = data.instances.filter((p) => p.name !== id);
    for (const role of routeName.options) if (data.routes[role] === id) delete data.routes[role];
  } else if (action === "route" && target) {
    const role = routeName.safeParse(id.replaceAll("-", "_")).data;
    if (!role) throw new Error("Choose a role: " + routeName.options.join(", "));
    data.routes[role] = lookup(data, target).name;
  } else throw new Error("Use list, add, remove, test, route or doctor.");
  saveSettings(data, path);
  out("Saved. Restart live workers to apply provider changes.");
}
