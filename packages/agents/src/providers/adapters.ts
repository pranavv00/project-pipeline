import { readFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { z } from "zod";
import { NO_USAGE, retryNote, type Attempt, type Rejection } from "../runner/attempts";
import { createLiveRunner, type LiveRunnerOptions } from "../runner/sdk-runner";
import type { AgentRequest, AgentUsage } from "../runner/types";
import { descriptors, presets, type Enabled } from "./catalog";
import { wireSchema } from "./schema";
import { invoke, ProviderFailure, type Limits } from "./process";
import { canResearch, type Instance } from "./settings";

const object = z.record(z.string(), z.unknown());
function json(s: string): unknown {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return undefined;
  }
}
function decode(text: unknown) {
  if (typeof text !== "string") return undefined;
  const clean = text
    .trim()
    .replace(/^\x60{3}(?:json)?\s*/i, "")
    .replace(/\s*\x60{3}$/, "");
  return json(clean);
}
const tokens = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);
function usage(value: unknown, fallback: AgentUsage) {
  const u = object.safeParse(value).data;
  if (!u) return fallback;
  return {
    inputTokens:
      tokens(u.input_tokens ?? u.prompt_tokens) +
        tokens(u.cache_read_input_tokens ?? u.cache_read_tokens) +
        tokens(u.cache_creation_input_tokens) || fallback.inputTokens,
    cachedInputTokens: tokens(u.cache_read_input_tokens ?? u.cache_read_tokens),
    outputTokens: tokens(u.output_tokens ?? u.completion_tokens) || fallback.outputTokens,
    costUsd: fallback.costUsd,
  };
}
function answer(raw: unknown, usage: AgentUsage): Attempt {
  return raw === undefined
    ? { kind: "invalid", problem: "Return a single valid JSON answer.", usage }
    : { kind: "answer", raw, usage };
}
function failed(code: ProviderFailure["code"], message: string, usage = NO_USAGE): Attempt {
  return { kind: "unavailable", message, cause: new ProviderFailure(code, message), usage };
}

// https://developers.openai.com/codex/noninteractive/ and https://code.claude.com/docs/en/headless
function cliAnswer(d: Enabled, output: string, estimate: AgentUsage): Attempt {
  if (d.format === "text") return answer(decode(output), estimate);
  if (d.format === "result") {
    const result = object.safeParse(json(output)).data;
    const used = usage(result?.usage, estimate);
    if (typeof result?.total_cost_usd === "number") used.costUsd = result.total_cost_usd;
    if (result?.subtype === "error_max_budget_usd")
      return { kind: "over_budget", message: "Attempt spend cap reached.", usage: used };
    if (result?.is_error || (typeof result?.status === "string" && result.status !== "SUCCESS")) {
      if (d.loginError.test(output)) return failed("not_signed_in", "CLI is not signed in.", used);
      if (result.subtype === "error_max_structured_output_retries") return answer(undefined, used);
      return failed("refused", "CLI refused the request.", used);
    }
    return answer(result?.structured_output ?? decode(result?.result ?? result?.response), used);
  }
  let text = "",
    used = estimate;
  for (const line of output.split("\n")) {
    const event = object.safeParse(json(line)).data;
    if (!event) continue;
    if (event.type === "turn.failed" || event.type === "error") {
      if (d.loginError.test(line)) return failed("not_signed_in", "CLI is not signed in.", used);
      return failed("unavailable", "CLI reported an error.", used);
    }
    if (event.type === "turn.completed") used = usage(event.usage, estimate);
    const item = object.safeParse(event.item).data;
    if (
      event.type === "item.completed" &&
      item?.type === "agent_message" &&
      typeof item.text === "string"
    )
      text = item.text;
    const part = object.safeParse(event.part).data;
    if (event.type === "text" && typeof part?.text === "string") text += part.text;
    if (event.type === "step_finish" && part?.tokens) {
      const t = object.safeParse(part.tokens).data;
      if (t) used = usage({ input_tokens: t.input, output_tokens: t.output }, estimate);
    }
  }
  return answer(decode(text), used);
}

async function image(path: string) {
  const type = extname(path).slice(1).toLowerCase().replace(/^jpg$/, "jpeg");
  if (!["png", "jpeg", "webp", "gif"].includes(type))
    throw new ProviderFailure("refused", "Unsupported image type.");
  return {
    type: "image_url",
    image_url: {
      url: "data:image/" + type + ";base64," + (await readFile(path)).toString("base64"),
    },
  };
}

// https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
async function chat(
  p: Instance,
  key: string | undefined,
  system: string,
  prompt: string,
  images: string[],
  schema: string,
  limits: Limits,
  estimate: AgentUsage,
): Promise<Attempt> {
  const structured = presets[p.kind]?.schema;
  const text = structured ? prompt : prompt + "\nReturn only JSON matching this schema: " + schema;
  const content = images.length
    ? [{ type: "text", text }, ...(await Promise.all(images.map(image)))]
    : text;
  const signal = AbortSignal.timeout(limits.timeoutMs);
  try {
    const response = await fetch(p.baseUrl!.replace(/\/$/, "") + "/chat/completions", {
      method: "POST",
      signal,
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      body: JSON.stringify({
        model: p.model,
        messages: [
          { role: "system", content: system },
          { role: "user", content },
        ],
        reasoning_effort: p.effort,
        response_format: structured
          ? { type: "json_schema", json_schema: { name: "studio", schema: json(schema) } }
          : undefined,
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403)
        return failed("not_signed_in", "API authentication failed.");
      return failed(
        response.status >= 500 || response.status === 429 ? "unavailable" : "refused",
        "Provider returned HTTP " + response.status + ".",
      );
    }
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    if (response.body)
      for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
        bytes += chunk.length;
        if (bytes > limits.maxBytes)
          return failed("refused", "HTTP output size limit exceeded.", estimate);
        chunks.push(chunk);
      }
    const raw = Buffer.concat(chunks).toString();
    const body = object.safeParse(json(raw)).data;
    const used = usage(body?.usage, { ...estimate, outputTokens: Math.ceil(raw.length / 4) });
    const first = z.array(object).safeParse(body?.choices).data?.[0];
    const message = object.safeParse(first?.message).data;
    if (message?.refusal || first?.finish_reason === "content_filter")
      return failed("refused", "Provider refused the request.", used);
    return answer(decode(message?.content), used);
  } catch {
    return signal.aborted
      ? failed("timed_out", "HTTP request timed out.")
      : failed("unavailable", "HTTP provider unavailable.");
  }
}

export type Options = LiveRunnerOptions & { maxBytes?: number };
/** Make exactly one bounded attempt. No transport diagnostics reach the run log. */
export async function askProvider<T>(
  p: Instance,
  request: AgentRequest<T>,
  options: Options,
  rejected?: Rejection,
): Promise<Attempt> {
  const limits = {
    env: options.env ?? process.env,
    timeoutMs: options.timeoutMs ?? 300000,
    maxBytes: options.maxBytes ?? 4 * 1024 * 1024,
  };
  const key = p.keyEnv ? limits.env[p.keyEnv]?.trim() : undefined;
  const model = p.model;
  async function ask(): Promise<Attempt> {
    const images = request.images?.map((path) => resolve(path)) ?? [];
    if (images.length && !p.images)
      return failed(
        "refused",
        "This provider cannot accept images required by " + request.role + ".",
      );
    if (request.tools === "web_research" && !canResearch(p))
      return failed(
        "refused",
        "This provider cannot research the web, which " + request.role + " requires.",
      );
    const isLoopback =
      p.baseUrl !== undefined &&
      ["localhost", "127.0.0.1", "[::1]"].includes(new URL(p.baseUrl).hostname);
    if (p.keyEnv && !key && !(presets[p.kind]?.local && isLoopback))
      return failed("not_signed_in", "Provider API key is missing.");
    if (p.kind === "anthropic") {
      const sdk = createLiveRunner({
        ...options,
        model,
        effort: p.effort === "none" ? undefined : p.effort,
        env: { PATH: limits.env.PATH, ANTHROPIC_API_KEY: key },
      });
      const result = await sdk.ask(request, rejected);
      if (result.kind === "unavailable") {
        if (/timed out/i.test(result.message))
          return failed("timed_out", "SDK timed out.", result.usage);
        if (/auth|401|api key/i.test(result.message))
          return failed("not_signed_in", "SDK authentication failed.", result.usage);
        return failed("unavailable", "SDK unavailable.", result.usage);
      }
      return result;
    }
    const cli = descriptors[p.kind];
    const { schema, note, wrapped } = wireSchema(
      request.schema,
      cli?.enabled === true && cli.format === "events",
    );
    const prompt =
      (rejected ? request.prompt + "\n\n" + retryNote(rejected) : request.prompt) + note;
    const estimate = {
      inputTokens: Math.ceil((prompt.length + request.system.length + schema.length) / 4),
      outputTokens: 0,
      costUsd: 0,
    };

    if (cli?.enabled) {
      const stdout = await invoke(
        cli,
        { model, effort: p.effort, system: request.system, prompt, schema, images },
        limits,
      );
      estimate.outputTokens = Math.ceil(stdout.length / 4);
      const result = cliAnswer(cli, stdout, estimate);
      if (wrapped && result.kind === "answer")
        return answer(decode(object.safeParse(result.raw).data?.json), result.usage);
      return result;
    }
    return chat(p, key, request.system, prompt, images, schema, limits, estimate);
  }
  try {
    const result = await ask();
    const serialized = JSON.stringify(result);
    if (Buffer.byteLength(serialized) > limits.maxBytes && result.kind === "answer")
      return failed("refused", "Answer size limit exceeded.", result.usage);
    if (key && serialized.includes(JSON.stringify(key).slice(1, -1)))
      return failed("refused", "Provider echoed credentials.", result.usage);
    return { ...result, model };
  } catch (e) {
    if (e instanceof ProviderFailure) return { ...failed(e.code, e.message), model };
    return { ...failed("unavailable", "Provider unavailable."), model };
  }
}
