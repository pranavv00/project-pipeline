/**
 * Structured logging with secrets removed. Every log line in the system goes
 * through `redact`, so a token that reaches a log call still does not reach disk.
 */

const REDACTED = "[redacted]";

/**
 * A field, URL parameter or JSON key with one of these names never has its value
 * logged, whatever the value looks like.
 */
const SECRET_FIELD =
  /token|secret|password|passwd|authorization|api[-_]?key|access[-_]?key|cookie|credential|vault[-_]?key|private[-_]?key|signature|proof|^(?:ct0|li_at)$/i;

/**
 * URL parameters that carry secrets under names too common to mask as object
 * fields, where `code` is usually an error code and `key` a storage path.
 */
const SECRET_PARAM = /^(?:key|code|sig)$/i;

/** Secret-looking substrings inside any string, whatever field it is in. */
const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  // Base64 user:pass. The lookahead, which needs this pattern case-sensitive,
  // spares plain words such as "basic examples".
  /\b(?:[Bb]asic|BASIC)\s+(?=[A-Za-z0-9+/]*[A-Z0-9+/])[A-Za-z0-9+/]{8,}={0,2}/g,
  /\bya29\.[A-Za-z0-9._-]{10,}/g, // Google access token
  /\b1\/\/[A-Za-z0-9._-]{20,}/g, // Google refresh token
  /\b4\/[A-Za-z0-9._-]{10,}/g, // Google authorization code
  /\bGOCSPX-[A-Za-z0-9_-]{10,}/g, // Google OAuth client secret
  /\bAIza[A-Za-z0-9_-]{30,}/g, // Google API key
  /\bEAA[A-Za-z0-9]{20,}/g, // Meta access token
  /\b\d{8,}\|[A-Za-z0-9_-]{16,}/g, // Meta app token, app_id|app_secret
  /\bIG[A-Z][A-Za-z0-9_-]{30,}/g, // Instagram user token
  /\bsk-[A-Za-z0-9_-]{16,}/g, // Anthropic and similar API keys
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  // Telegram bot token, with or without the URL bot prefix. A digit run starts
  // only where no digit precedes it, so a long run is scanned once.
  /(?:\bbot|(?<!\d))\d{6,}:[A-Za-z0-9_-]{30,}/g,
];

/**
 * `access_token=abc` in a URL, form body or Cookie header. The name is kept, the
 * value is not. A match starts only where a run of name characters starts, so a
 * long run without `=` is scanned once rather than once per dot.
 */
// A value ends at `?` too, so a URL given as a value still shows its own parameters to this check.
const PARAM = /(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]+)=([^&?\s;"'<>]+)/g;

/** Where a parameter name starts inside a run: a letter at the start or after `.` or `-`. */
const NAME_START = /(?:^|[.-])[A-Za-z]/;

/** `"client_secret":"abc"` in JSON text, such as an API error body inside a message. */
const JSON_STRING_FIELD = /"([^"\\]{1,64})"(\s*:\s*)"(?:[^"\\]|\\.)*"/g;

/**
 * `scheme://user:password@host`. The user is kept, the password is not. A scheme
 * starts only where no scheme character precedes it, which keeps the scan linear.
 */
const URL_PASSWORD = /(?<![a-z0-9+.-])([a-z][a-z0-9+.-]*:\/\/[^\s:@/]*:)[^\s@/]+@/gi;

function redactString(text: string): string {
  let out = text
    .replace(URL_PASSWORD, `$1${REDACTED}@`)
    .replace(PARAM, (all, run: string) => {
      const start = NAME_START.exec(run);
      if (!start) return all;
      const at = start.index + start[0].length - 1;
      const name = run.slice(at);
      return SECRET_FIELD.test(name) || SECRET_PARAM.test(name)
        ? `${run.slice(0, at)}${name}=${REDACTED}`
        : all;
    })
    .replace(JSON_STRING_FIELD, (all, name: string, colon: string) =>
      SECRET_FIELD.test(name) ? `"${name}"${colon}"${REDACTED}"` : all,
    );
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

export function redact(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") return redactString(value);
  if (value === null || typeof value !== "object") return value;
  // Raw bytes could hold anything, so only their size is logged.
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return `[binary ${value.byteLength} bytes]`;
  }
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
