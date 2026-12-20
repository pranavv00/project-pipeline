import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createLogger, redact } from "../src/log";

describe("loadConfig", () => {
  it("defaults to dry_run and fixture agents when nothing is set", () => {
    const config = loadConfig({});
    expect(config.publishMode).toBe("dry_run");
    expect(config.agentMode).toBe("fixture");
    expect(config.databaseUrl).toBeUndefined();
    expect(config.s3).toBeUndefined();
  });

  it("treats an empty PUBLISH_MODE as unset", () => {
    expect(loadConfig({ PUBLISH_MODE: "" }).publishMode).toBe("dry_run");
    expect(loadConfig({ PUBLISH_MODE: "  " }).publishMode).toBe("dry_run");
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
