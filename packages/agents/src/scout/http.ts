import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { HttpClient, HttpResponse } from "./types";

export interface PostClient extends HttpClient {
  post(url: string, body: string, headers: Record<string, string>): Promise<HttpResponse>;
}

export function fetchHttp(timeoutMs = 8000): PostClient {
  async function request(url: string, headers?: Record<string, string>, body?: string) {
    const response = await fetch(url, {
      headers,
      method: body === undefined ? "GET" : "POST",
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await response.text() };
  }
  return {
    get: (url, options) => request(url, options?.headers),
    post: (url, body, headers) => request(url, headers, body),
  };
}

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

export function checked(response: HttpResponse) {
  if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
  return response.body;
}
export async function getJson(
  http: HttpClient,
  url: string,
  headers?: Record<string, string>,
): Promise<unknown> {
  return JSON.parse(checked(await http.get(url, { headers }))) as unknown;
}
