import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PollErrorCategory } from "@studio/db";
import { ZodError } from "zod";
import type { HttpClient, HttpResponse } from "./types";

export interface PostClient extends HttpClient {
  post(url: string, body: string, headers: Record<string, string>): Promise<HttpResponse>;
}

/**
 * The most unpacked bytes one answer may hold. fetch unpacks gzip itself, so a
 * small compressed answer could otherwise fill the heap.
 */
export const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

async function readCapped(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (response.body)
    for await (const chunk of response.body as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_RESPONSE_BYTES) {
        // Leaving the loop cancels the stream, which stops the download.
        throw new RangeError("Response too large");
      }
      chunks.push(chunk);
    }
  return Buffer.concat(chunks).toString("utf8");
}

/** Create a live client with a deadline covering both headers and body. */
export function fetchHttp(timeoutMs = 8000): PostClient {
  async function request(url: string, headers?: Record<string, string>, body?: string) {
    const response = await fetch(url, {
      headers,
      redirect: "error",
      method: body === undefined ? "GET" : "POST",
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      headers: Object.fromEntries(response.headers),
      status: response.status,
      body: await readCapped(response),
    };
  }
  return {
    get: (url, options) => request(url, options?.headers),
    post: (url, body, headers) => request(url, headers, body),
  };
}

/** Replay recorded URLs only and fail closed on any missing recording. */
export function fixtureHttp(dir: string): PostClient {
  const files = new Map(
    Object.entries(
      JSON.parse(readFileSync(join(dir, "urls.json"), "utf8")) as Record<string, string>,
    ),
  );
  async function replay(url: string) {
    const file = files.get(url);
    if (!file) throw new Error("Unrecorded fixture URL");
    return { status: 200, body: await readFile(join(dir, file), "utf8") };
  }
  return { get: replay, post: replay };
}

/** Reduce HTTP, deadline and decoding failures to a safe category without exposing payloads. */
export function classifyPollError(error: unknown): PollErrorCategory {
  if (error instanceof SyntaxError || error instanceof ZodError || error instanceof RangeError)
    return "invalid_response";
  if (!(error instanceof Error)) return "other";
  if (error.name === "TimeoutError" || error.name === "AbortError") return "timeout";
  const status = Number(/^HTTP (\d{3})$/.exec(error.message)?.[1]);
  if (status === 401 || status === 403) return "not_authorised";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  if (status >= 400 && status < 500) return "http_client_error";
  if (status >= 500 && status < 600) return "http_server_error";
  return "other";
}

/** Return a successful response body or throw only its HTTP status. */
export function checked(response: HttpResponse) {
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
  return response.body;
}

/** Decode a successful JSON response without including malformed content in errors. */
export function checkedJson(response: HttpResponse): unknown {
  const body = checked(response);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new SyntaxError("Invalid JSON response");
  }
}

/** Fetch JSON and reject failed HTTP responses before decoding. */
export async function getJson(
  http: HttpClient,
  url: string,
  headers?: Record<string, string>,
): Promise<unknown> {
  return checkedJson(await http.get(url, { headers }));
}
