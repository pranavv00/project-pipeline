import { z } from "zod";
import { Fault } from "./contracts";

export type Http = typeof fetch;
const errorBody = z.object({
  error: z.object({
    code: z.number().optional(),
    errors: z.array(z.object({ reason: z.string() })).optional(),
  }),
});

/** Never propagate HTTP exceptions, response bodies, signed URLs or request objects. */
export async function request(http: Http, url: string, options: RequestInit = {}, access?: string) {
  let response: Response;
  try {
    const headers = new Headers(options.headers);
    if (access) headers.set("Authorization", "Bearer " + access);
    response = await http(url, {
      ...options,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(10 * 60_000),
    });
  } catch (error) {
    if (error instanceof Fault && error.kind === "paused") throw error;
    throw new Fault("unknown");
  }
  if (response.ok || (response.status === 308 && options.method === "PUT")) return response;
  if (response.status >= 500) throw new Fault("unknown");
  // https://developers.google.com/youtube/v3/docs/errors
  // https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes/
  // https://developers.facebook.com/docs/graph-api/overview/rate-limiting/
  let code: number | undefined;
  let reason: string | undefined;
  try {
    const body: unknown = await response.json();
    if (z.object({ error: z.literal("invalid_grant") }).safeParse(body).success)
      reason = "invalid_grant";
    const e = errorBody.safeParse(body).data?.error;
    code = e?.code;
    reason ??= e?.errors?.[0]?.reason;
  } catch {
    /* HTTP status alone may classify the failure. */
  }
  if (
    response.status === 429 ||
    [4, 9, 17, 32, 613].includes(code ?? 0) ||
    ["quotaExceeded", "rateLimitExceeded", "uploadLimitExceeded", "userRateLimitExceeded"].includes(
      reason ?? "",
    )
  )
    throw new Fault("quota");
  if (
    response.status === 401 ||
    code === 190 ||
    code === 10 ||
    [
      "invalid_grant",
      "insufficientPermissions",
      "accountDelegationForbidden",
      "authenticatedUserAccountSuspended",
      "youtubeSignupRequired",
    ].includes(reason ?? "")
  )
    throw new Fault("auth", "Authorization denied by provider");
  if (response.status >= 400 && response.status < 500) {
    // Never echo arbitrary platform text, which can include credentials.
    const field = [
      "invalidTitle",
      "invalidDescription",
      "invalidTags",
      "invalidCategoryId",
      "invalidPublishAt",
      "forbiddenPrivacySetting",
      "invalidVideoMetadata",
    ].includes(reason ?? "")
      ? reason
      : undefined;
    throw new Fault("refused", "HTTP " + response.status + (field ? " " + field : ""));
  }
  throw new Fault("unknown");
}

/** Parse only allowlisted response fields and discard validation details. */
export async function read<T>(response: Response, schema: z.ZodType<T>) {
  try {
    return schema.parse(await response.json());
  } catch {
    throw new Fault("unknown");
  }
}

export const remoteId = z.string().regex(/^[a-zA-Z0-9_-]+$/);
export const idBody = z.object({ id: remoteId });
