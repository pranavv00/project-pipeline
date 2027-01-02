import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { Role, UserId, WorkspaceId } from "../src/ids";
import { createLogger, redact } from "../src/log";

describe("loadConfig", () => {
  it("defaults to dry_run and fixture agents when nothing is set", () => {
    const config = loadConfig({});
    expect(config.publishMode).toBe("dry_run");
    expect(config.agentMode).toBe("fixture");
    expect(config.surface).toBe("desktop");
    expect(config.databaseUrl).toBeUndefined();
    expect(config.s3).toBeUndefined();
  });

  it("parses STUDIO_SURFACE and defaults blank values to desktop", () => {
    expect(loadConfig({ STUDIO_SURFACE: "" }).surface).toBe("desktop");
    expect(loadConfig({ STUDIO_SURFACE: "desktop" }).surface).toBe("desktop");
    expect(loadConfig({ STUDIO_SURFACE: "hosted" }).surface).toBe("hosted");
    for (const bad of ["cloud", "web", "DESKTOP"]) {
      expect(() => loadConfig({ STUDIO_SURFACE: bad }), bad).toThrow();
    }
  });

  it("treats an empty PUBLISH_MODE as unset", () => {
    expect(loadConfig({ PUBLISH_MODE: "" }).publishMode).toBe("dry_run");
  });

  it("refuses a PUBLISH_MODE that is only whitespace or is padded", () => {
    for (const bad of ["  ", "\n", " live", "live\n", " dry_run "]) {
      expect(() => loadConfig({ PUBLISH_MODE: bad }), JSON.stringify(bad)).toThrow();
    }
  });

  it("accepts the exact word dry_run", () => {
    expect(loadConfig({ PUBLISH_MODE: "dry_run" }).publishMode).toBe("dry_run");
  });

  it("goes live only on the exact word", () => {
    expect(loadConfig({ PUBLISH_MODE: "live" }).publishMode).toBe("live");
    for (const typo of ["LIVE", "Live", "true", "1", "prod", "production", "on"]) {
      expect(() => loadConfig({ PUBLISH_MODE: typo })).toThrow();
    }
  });
});

describe("redact", () => {
  it("masks fields whose name says they are secret", () => {
    expect(
      redact({
        accessToken: "abc",
        refresh_token: "def",
        clientSecret: "ghi",
        Authorization: "Basic xyz",
        apiKey: "k",
        vaultKey: "v",
        channelId: "UC123",
      }),
    ).toEqual({
      accessToken: "[redacted]",
      refresh_token: "[redacted]",
      clientSecret: "[redacted]",
      Authorization: "[redacted]",
      apiKey: "[redacted]",
      vaultKey: "[redacted]",
      channelId: "UC123",
    });
  });

  it("scrubs token-shaped text from any string, at any depth", () => {
    const google = "ya29.a0AfH6SMBx-EXAMPLE_token_value";
    const refresh = "1//0gExampleRefreshTokenValue-abc_def";
    const meta = "EAAGm0PX4ZCpsBAExampleMetaToken123456";
    const anthropic = "sk-ant-api03-ExampleKeyValue";
    const out = JSON.stringify(
      redact({
        note: `sent Bearer ${google} to youtube`,
        nested: [{ detail: `refresh ${refresh}` }, { detail: `meta ${meta} key ${anthropic}` }],
        url: "https://graph.facebook.com/v1/me?fields=id&access_token=EAAsecretvalue123&x=1",
      }),
    );
    for (const secret of [google, refresh, meta, anthropic, "EAAsecretvalue123"]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain("fields=id");
    expect(out).toContain("x=1");
  });

  it("scrubs error messages and stacks", () => {
    const err = new Error("401 from upload: Bearer ya29.SuperSecretAccessToken1234");
    const out = JSON.stringify(redact({ err }));
    expect(out).not.toContain("SuperSecretAccessToken1234");
    expect(out).toContain("401 from upload");
  });

  // One secret per string, so each pattern has to catch its own format alone.
  const ALONE: [format: string, text: string, secret: string][] = [
    ["Bearer", "auth Bearer opaqueTokenValue123", "opaqueTokenValue123"],
    ["bearer, lowercase", "auth bearer opaqueTokenValue123", "opaqueTokenValue123"],
    ["Basic", "auth Basic dXNlcjpwYXNzd29yZA==", "dXNlcjpwYXNzd29yZA=="],
    ["Google access token", "got ya29.a0AfH6SMBxExampleValue", "a0AfH6SMBxExampleValue"],
    ["Google refresh token", "got 1//0gExampleRefreshTokenValue-abc", "0gExampleRefreshTokenValue"],
    ["Google auth code", "got 4/0AeanS0ExampleAuthCode12", "0AeanS0ExampleAuthCode12"],
    ["Google client secret", "got GOCSPX-1a2B3c4D5e6F7g8H9i0J", "1a2B3c4D5e6F7g8H9i0J"],
    ["Google API key", "got AIzaSyD-EXAMPLE_GOOGLE_API_KEY_1234567890", "SyD-EXAMPLE_GOOGLE"],
    ["Meta access token", "got EAAGm0PX4ZCpsBAExampleMetaToken1", "Gm0PX4ZCpsBAExampleMetaToken1"],
    ["Meta app token", "got 1234567890|abcdefABCDEF0123456789", "abcdefABCDEF0123456789"],
    ["Instagram token", "got IGQVJXAbCdEfGhIjKlMnOpQrStUvWxYz012345", "QVJXAbCdEfGhIjKlMnOp"],
    ["Anthropic key", "got sk-ant-api03-ExampleKeyValue", "ant-api03-ExampleKeyValue"],
    ["JWT", "got eyJhbGciOiJI.eyJzdWIiOiIx.dozjgNryP4J3", "eyJhbGciOiJI.eyJzdWIiOiIx"],
    ["URL password", "dial postgres://studio:hunter2pass@db:5432/x", "hunter2pass"],
    ["URL param", "GET /cb?fb_exchange_token=plainvalue1", "plainvalue1"],
    ["URL code param", "GET /cb?code=plainvalue2&state=s", "plainvalue2"],
    ["URL inside a param", "next=https://h/cb?client_secret=plainvalue4", "plainvalue4"],
    ["JSON field", '400 {"client_secret": "plainvalue3"}', "plainvalue3"],
    [
      "Telegram bot URL",
      "POST https://api.telegram.org/bot123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890/sendMessage",
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    ],
    [
      "Telegram bot token",
      "bad token 123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    ],
    ["ct0 cookie", "Cookie: ct0=secretct0val; other=ok", "secretct0val"],
    ["li_at cookie", "Cookie: li_at=AQEDARsecretliat; other=ok", "AQEDARsecretliat"],
    ["auth_token cookie", "Cookie: auth_token=secretauthval; other=ok", "secretauthval"],
    ["ct0 JSON field", '{"ct0":"secretct0json"}', "secretct0json"],
    ["li_at JSON field", '{"li_at":"secretliatjson"}', "secretliatjson"],
  ];
  for (const [format, text, secret] of ALONE) {
    it(`scrubs a ${format} on its own`, () => {
      const lines: string[] = [];
      createLogger((line) => lines.push(line)).info(text);
      const { msg: message } = JSON.parse(lines[0]!) as { msg: string };
      expect(message).toContain("[redacted]");
      expect(message).not.toContain(secret);
    });
  }

  it("keeps ordinary text, error codes and storage keys", () => {
    expect(redact("basic examples for beginners")).toBe("basic examples for beginners");
    expect(redact("GET /list?page=2&fields=id")).toBe("GET /list?page=2&fields=id");
    expect(redact('{"error":"invalid_grant","code":"E42"}')).toBe(
      '{"error":"invalid_grant","code":"E42"}',
    );
    expect(redact({ code: "ECONNREFUSED", key: "videos/v1.mp4" })).toEqual({
      code: "ECONNREFUSED",
      key: "videos/v1.mp4",
    });
  });

  it("scrubs the cause of an error", () => {
    const err = new Error("publish failed", {
      cause: new Error("got sk-ant-api03-CauseSecret1234"),
    });
    expect(JSON.stringify(redact(err))).not.toContain("CauseSecret1234");
  });

  it("logs the size of raw bytes, never the bytes", () => {
    const bytes = new TextEncoder().encode("sk-ant-api03-RawBytesSecret");
    expect(redact({ buf: Buffer.from(bytes), view: bytes, raw: bytes.buffer })).toEqual({
      buf: `[binary ${bytes.length} bytes]`,
      view: `[binary ${bytes.length} bytes]`,
      raw: `[binary ${bytes.length} bytes]`,
    });
  });

  it("survives a circular object", () => {
    const a: Record<string, unknown> = { name: "a" };
    a.self = a;
    expect(redact(a)).toEqual({ name: "a", self: "[circular]" });
  });
});

describe("createLogger", () => {
  it("writes one redacted JSON line per call", () => {
    const lines: string[] = [];
    const log = createLogger((line) => lines.push(line)).child({ brand: "demo" });
    log.info("uploaded", { token: "abc123", videoId: "v1" });
    expect(lines).toHaveLength(1);
    const record = JSON.parse(lines[0]!) as Record<string, unknown>;
    expect(record).toMatchObject({
      level: "info",
      msg: "uploaded",
      brand: "demo",
      token: "[redacted]",
      videoId: "v1",
    });
  });
});

describe("tenancy identifiers", () => {
  it("validates WorkspaceId, UserId, and Role", () => {
    expect(WorkspaceId.parse("00000000-0000-4000-8000-000000000001")).toBe(
      "00000000-0000-4000-8000-000000000001",
    );
    expect(() => WorkspaceId.parse("not-a-uuid")).toThrow();
    expect(UserId.parse("local-owner")).toBe("local-owner");
    expect(() => UserId.parse("")).toThrow();
    expect(Role.parse("owner")).toBe("owner");
    expect(Role.parse("editor")).toBe("editor");
    expect(Role.parse("viewer")).toBe("viewer");
    expect(() => Role.parse("admin")).toThrow();
  });
});
