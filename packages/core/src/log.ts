/**
 * Structured logging with secrets removed. Every log line in the system goes
 * through `redact`, so a token that reaches a log call still does not reach disk.
 */

const REDACTED = "[redacted]";

/** A field with one of these names never has its value logged. */
const SECRET_FIELD =
  /token|secret|password|passwd|authorization|api[-_]?key|cookie|credential|vault[-_]?key|private[-_]?key/i;

/** Secret-looking substrings inside any string, whatever field it is in. */
const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g,
  /\bya29\.[A-Za-z0-9._-]{10,}/g, // Google access token
  /\b1\/\/[A-Za-z0-9._-]{20,}/g, // Google refresh token
  /\bAIza[A-Za-z0-9_-]{30,}/g, // Google API key
  /\bEAA[A-Za-z0-9]{20,}/g, // Meta access token
  /\bIG[A-Z][A-Za-z0-9_-]{30,}/g, // Instagram user token
  /\bsk-[A-Za-z0-9_-]{16,}/g, // Anthropic and similar API keys
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
];

/** `access_token=abc` in a URL or form body. The name is kept, the value is not. */
const SECRET_PARAM =
  /\b((?:access|refresh|id)_token|client_secret|api_key|key|token|password|signature)=([^&\s"'<>]+)/gi;

function redactString(text: string): string {
  let out = text.replace(SECRET_PARAM, `$1=${REDACTED}`);
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

export function redact(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      stack: value.stack ? redactString(value.stack) : undefined,
      ...(value.cause !== undefined ? { cause: redact(value.cause, seen) } : {}),
    };
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));

  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    out[key] = SECRET_FIELD.test(key) ? REDACTED : redact(field, seen);
  }
  return out;
}

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds these fields to every line. */
  child(fields: LogFields): Logger;
}

export type LogSink = (line: string, level: LogLevel) => void;

const stderrSink: LogSink = (line) => {
  // stdout is kept for command output, so logs go to stderr.
  process.stderr.write(line + "\n");
};

export function createLogger(sink: LogSink = stderrSink, base: LogFields = {}): Logger {
  const write = (level: LogLevel, msg: string, fields?: LogFields) => {
    const record = redact({ time: new Date().toISOString(), level, msg, ...base, ...fields });
    sink(JSON.stringify(record), level);
  };
  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (fields) => createLogger(sink, { ...base, ...fields }),
  };
}
