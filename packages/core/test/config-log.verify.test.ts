import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createLogger, redact } from "../src/log";

describe("loadConfig adversarial checks", () => {
  it("rejects common non-exact PUBLISH_MODE spellings", () => {
    for (const bad of [
      "dry-run",
      "dryrun",
      "LIVE",
      "Live",
      "yes",
      "1",
      "true",
      "false",
      "0",
      "staging",
      "null",
      "undefined",
    ]) {
      expect(() => loadConfig({ PUBLISH_MODE: bad }), bad).toThrow();
    }
  });

  // BUG: `optional` in packages/core/src/config.ts calls `.trim()` before matching
  // PublishMode. Values like " live " or "live\n" are not the exact word "live", yet
  // loadConfig silently accepts them and turns on live publishing.
  it("rejects PUBLISH_MODE with surrounding whitespace or newlines instead of going live", () => {
    for (const padded of [" live", "live ", " live ", "live\n", "\tlive"]) {
      expect(() => loadConfig({ PUBLISH_MODE: padded }), JSON.stringify(padded)).toThrow();
    }
  });
});

describe("redact adversarial checks", () => {
  it("redacts Google API keys, Instagram user tokens, JWTs and error causes", () => {
    const googleApiKey = "AIzaSyD-EXAMPLE_GOOGLE_API_KEY_1234567890";
    const igUserToken = "IGQVJXAbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
    const jwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
    const causeErr = new Error(`upstream rejected ${igUserToken}`);
    const err = new Error("publish failed", { cause: causeErr });

    const out = JSON.stringify(
      redact({
        msg: `keys ${googleApiKey} ${igUserToken} ${jwt}`,
        err,
      }),
    );
    for (const secret of [googleApiKey, igUserToken, jwt]) {
      expect(out).not.toContain(secret);
    }
  });

  it("redacts all configured URL query param names", () => {
    const url =
      "https://example.com/cb?access_token=s1&refresh_token=s2&id_token=s3&client_secret=s4&api_key=s5&key=s6&token=s7&password=s8&signature=s9&ok=yes";
    const out = redact(url) as string;
    for (const s of ["=s1", "=s2", "=s3", "=s4", "=s5", "=s6", "=s7", "=s8", "=s9"]) {
      expect(out).not.toContain(s);
    }
    expect(out).toContain("ok=yes");
  });

  it("redacts secret field names beyond the ones the existing test checks", () => {
    expect(
      redact({
        password: "p1",
        passwd: "p2",
        secret: "s1",
        cookie: "c1",
        "set-cookie": "c2",
        credential: "cr1",
        privateKey: "pk1",
        private_key: "pk2",
        "x-api-key": "k1",
        "anthropic-api-key": "k2",
        appsecret_proof: "ap1",
      }),
    ).toEqual({
      password: "[redacted]",
      passwd: "[redacted]",
      secret: "[redacted]",
      cookie: "[redacted]",
      "set-cookie": "[redacted]",
      credential: "[redacted]",
      privateKey: "[redacted]",
      private_key: "[redacted]",
      "x-api-key": "[redacted]",
      "anthropic-api-key": "[redacted]",
      appsecret_proof: "[redacted]",
    });
  });

  it("redacts secrets in logger messages and child base fields", () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line), {
      clientSecret: "base-secret-value",
    });
    log.error("auth failed with sk-ant-api03-ChildMsgSecretValue123");
    const out = lines.join("\n");
    expect(out).not.toContain("base-secret-value");
    expect(out).not.toContain("ChildMsgSecretValue123");
  });

  // BUG: SECRET_PATTERNS in packages/core/src/log.ts only matches capitalized `Bearer`.
  // HTTP auth schemes are case-insensitive (RFC 7235), so lowercase `bearer <token>` leaks.
  it("redacts case-insensitive bearer authorization tokens in strings", () => {
    const token = "opaque-oauth-token-value-98765";
    const out = redact(`header: bearer ${token}`) as string;
    expect(out).not.toContain(token);
  });

  // BUG: SECRET_PATTERNS misses Google OAuth client secrets (`GOCSPX-...`).
  it("redacts Google OAuth client secrets (GOCSPX-...) in strings and errors", () => {
    const secret = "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";
    const out = JSON.stringify(redact({ err: new Error(`invalid secret ${secret}`) }));
    expect(out).not.toContain(secret);
  });

  // BUG: SECRET_PATTERNS misses Meta app access tokens (`<app_id>|<app_secret>`).
  it("redacts Meta app access tokens (app_id|app_secret) in strings", () => {
    const metaAppToken = "123456789012345|aBcDeFgHiJkLmNoPqRsTuVwXyZ012345";
    const out = redact(`debug_token input=${metaAppToken}`) as string;
    expect(out).not.toContain("aBcDeFgHiJkLmNoPqRsTuVwXyZ012345");
  });

  // BUG: SECRET_PATTERNS misses Google OAuth authorization codes (`4/0A...`).
  it("redacts Google OAuth authorization codes (4/0A...) in strings", () => {
    const authCode = "4/0AeanS0ExampleAuthCodeValue1234567890";
    const out = redact(`received ${authCode}`) as string;
    expect(out).not.toContain(authCode);
  });

  // BUG: SECRET_PATTERNS misses HTTP Basic auth credentials embedded in strings/errors.
  it("redacts Basic auth credentials in strings", () => {
    const encoded = "dXNlcjpzdXBlcnNlY3JldHBhc3N3b3Jk";
    const out = redact(`Authorization: Basic ${encoded}`) as string;
    expect(out).not.toContain(encoded);
  });

  // BUG: redact does not strip userinfo passwords from database or HTTP URLs.
  it("redacts passwords inside connection URLs", () => {
    const out = redact("postgres://studio:super-secret-db-pass@localhost:5432/studio") as string;
    expect(out).not.toContain("super-secret-db-pass");
  });

  // BUG: SECRET_PARAM misses `appsecret_proof`, `code`, `oauth_token`, `fb_exchange_token`,
  // and `secret` query parameters in URLs.
  it("redacts Meta appsecret_proof, fb_exchange_token, OAuth code, and secret URL params", () => {
    const url =
      "https://graph.facebook.com/v20.0/oauth/access_token?fb_exchange_token=fbEx1234&appsecret_proof=proof5678&code=code9012&secret=sec3456";
    const out = redact(url) as string;
    for (const secret of ["fbEx1234", "proof5678", "code9012", "sec3456"]) {
      expect(out, secret).not.toContain(secret);
    }
  });

  // BUG: SECRET_PARAM only matches `key=value`, not JSON-encoded `"key":"value"` inside
  // error bodies returned by OAuth or API endpoints.
  it("redacts secrets in JSON-formatted error response strings", () => {
    const body = '{"access_token":"opaque_json_tok_999","client_secret":"json_cs_888"}';
    const out = JSON.stringify(redact(new Error(`400 ${body}`)));
    expect(out).not.toContain("opaque_json_tok_999");
    expect(out).not.toContain("json_cs_888");
  });

  // BUG: SECRET_FIELD misses `S3_ACCESS_KEY_ID` / `accessKeyId` / `signature`, and
  // Buffer objects are serialized as raw numeric byte maps (`{"0":115,"1":107,...}`) instead of redacted.
  it("redacts Buffer values containing secrets instead of logging raw byte maps", () => {
    const buf = Buffer.from("sk-ant-api03-RawBufferSecret12345");
    const out = JSON.stringify(redact({ raw: buf }));
    const byteMapPrefix = '"0":115,"1":107,"2":45'; // "sk-" in ASCII
    expect(out).not.toContain(byteMapPrefix);
  });
});
