import { redact } from "@studio/core";

export type Service = "object store" | "database" | "Temporal";
export interface Diagnostics {
  stack?: string;
  service?: Service;
}

// Temporal wraps the activity error in cause. SDK transport failures can be
// Node AggregateErrors with no message and one child per resolved address.
// https://typescript.temporal.io/api/classes/common.ActivityFailure#cause
// https://aws.amazon.com/blogs/developer/service-error-handling-modular-aws-sdk-js/
// https://nodejs.org/api/net.html#socketconnectoptions-connectlistener
function chain(error: unknown) {
  const seen = new Set<unknown>();
  const messages = new Set<string>();
  const stacks: string[] = [];
  let service: Service | undefined;
  function visit(value: unknown) {
    if (seen.has(value) || seen.size >= 16) return;
    seen.add(value);
    if (value === null || typeof value !== "object") {
      messages.add(typeof value === "string" && value.trim() ? value : "Unknown error");
      return;
    }
    const e = value as Error & { code?: string | number; errors?: unknown[] };
    if (value instanceof ServiceError) service = value.service;
    const name =
      typeof e.name === "string" && e.name && e.name !== "Error"
        ? e.name
        : (e.constructor?.name ?? "Error");
    let message = (typeof e.message === "string" && e.message.trim()) || name;
    if (name === "TimeoutError" && message !== name) message = name + ": " + message;
    if (e.code != null && !message.includes(String(e.code))) message += " (" + e.code + ")";
    messages.add(message);
    if (typeof e.stack === "string") stacks.push(e.stack);
    if (e.cause !== undefined) visit(e.cause);
    if (Array.isArray(e.errors)) e.errors.slice(0, 8).forEach(visit);
  }
  visit(error);
  return {
    message: String(redact([...messages].join(" — "))),
    ...(stacks.length
      ? { stack: String(redact(stacks.reverse().join("\n"))).slice(0, 16000) }
      : {}),
    ...(service ? { service } : {}),
  };
}

/** Keep the operator sentence short and the trace separate for verbose diagnostics. */
export function failure(error: unknown, sentence = "") {
  const { message, ...diagnostics } = chain(error);
  // A long outer validation error must leave room for the underlying cause.
  const text = [sentence, message].filter(Boolean).join(" ");
  const detail = text.length > 1500 ? text.slice(0, 900) + " … " + text.slice(-597) : text;
  return { detail, ...diagnostics };
}

class ServiceError extends Error {
  constructor(
    readonly service: Service,
    message: string,
    stack?: string,
  ) {
    // Keep the transport code in the message even when a worker serializes
    // only standard Error fields and drops the SDK's code and errors fields.
    super(message);
    if (stack) this.stack = stack;
  }
}

/** Attach recovery advice only at the boundary that knows which service was called. */
export function serviceError(service: Service, address: string, error: unknown) {
  const { message, service: known, stack } = chain(error);
  if (
    known ||
    !/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ECONNRESET|TimeoutError|connection refused|timed? ?out|deadline exceeded|failed to connect|no connection established/i.test(
      message,
    )
  )
    return error;
  const url = address.includes("://") ? URL.parse(address) : undefined;
  const endpoint = url
    ? url.host + (service === "database" && !url.port ? ":5432" : "")
    : address.includes("://")
      ? "configured address"
      : address;
  const fallback = {
    "object store": " or unset S3_ENDPOINT to use the local folder",
    database: " or unset DATABASE_URL to use the embedded database",
    Temporal: " or check TEMPORAL_ADDRESS",
  };
  return new ServiceError(
    service,
    String(
      redact(
        `Cannot reach ${service} at ${endpoint}. Run pnpm stack:up${fallback[service]}. ${message}`,
      ),
    ),
    stack,
  );
}
