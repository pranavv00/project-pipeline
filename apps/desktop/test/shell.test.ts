import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { localDoctor, claim, loginEnv, coreEnv, unlock } from "../shell/lifecycle.mjs";

it("only the first process launches services, and a second launch focuses it", () => {
  const events = new EventEmitter();
  const quit = vi.fn(),
    focus = vi.fn(),
    start = vi.fn();
  const app = Object.assign(events, {
    quit,
    requestSingleInstanceLock: vi
      .fn()
      .mockReturnValueOnce(true)
      .mockImplementation(() => {
        events.emit("second-instance");
        return false;
      }),
  });
  for (let i = 0; i < 2; i++) if (claim(app, focus)) start();
  expect(start).toHaveBeenCalledTimes(1);
  expect(focus).toHaveBeenCalledTimes(1);
  expect(quit).toHaveBeenCalledTimes(1);
});

it("dumps a fake CLI's actual environment for each descriptor and for the core", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-env-"));
  try {
    const fake = join(dir, "fake.cjs");
    await writeFile(fake, "console.log(JSON.stringify(process.env))");
    const shell = {
      PATH: "/bin",
      HOME: "/home",
      CODEX_HOME: "/codex",
      CLAUDE_CONFIG_DIR: "/claude",
      VAULT_KEY: "secret",
      STUDIO_SHELL_TOKEN: "secret",
      ACCOUNT_KEK: "secret",
      GITHUB_TOKEN: "secret",
      OPENAI_API_KEY: "secret",
      DATABASE_URL: "secret",
      UNRELATED: "secret",
    };
    const descriptors = {
      codex: { env: ["HOME", "CODEX_HOME"] },
      claude: { env: ["HOME", "CLAUDE_CONFIG_DIR"] },
      bad: {
        env: [
          "VAULT_KEY",
          "ACCOUNT_KEK",
          "GITHUB_TOKEN",
          "STUDIO_SHELL_TOKEN",
          "DATABASE_URL",
          "OPENAI_API_KEY",
        ],
      },
    };
    const env = coreEnv(loginEnv(shell, descriptors), dir, "/bin", 3000, "127.0.0.1:7233");
    for (const child of [env, ...Object.values(descriptors).map((d) => loginEnv(env, { d }))]) {
      const dump = execFileSync(process.execPath, [fake], { env: child, encoding: "utf8" });
      expect(dump).not.toMatch(/secret|KEK|VAULT|TOKEN|DATABASE_URL|API_KEY|UNRELATED/);
      expect(dump).toContain("PATH");
    }
    expect(loginEnv(env, { codex: descriptors.codex })).not.toHaveProperty("CLAUDE_CONFIG_DIR");
    expect(loginEnv(env, { claude: descriptors.claude })).not.toHaveProperty("CODEX_HOME");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("rejects basic_text before writing and reopens two independent keys without rotating on corruption", async () => {
  const dir = await mkdtemp(join(tmpdir(), "studio-keys-"));
  try {
    const store = {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: vi.fn(() => "basic_text"),
      encryptString: vi.fn((s: string) => Buffer.from(s)),
      decryptString: (b: Buffer) => b.toString(),
    };
    await expect(unlock(dir, store, "linux")).rejects.toThrow("keychain");
    expect(store.encryptString).not.toHaveBeenCalled();
    store.getSelectedStorageBackend.mockReturnValue("kwallet");
    const keys = await unlock(dir, store, "linux");
    expect(keys.agent_key).toHaveLength(32);
    expect(keys.account_token).not.toEqual(keys.agent_key);
    expect(await unlock(dir, store, "linux")).toEqual(keys);
    const file = join(dir, "keys.enc");
    await writeFile(file, "corrupt");
    await expect(unlock(dir, store, "linux")).rejects.toThrow();
    expect(await readFile(file, "utf8")).toBe("corrupt");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it("applies dashboard host checks even without a shell cookie", async () => {
  const path = pathToFileURL(join(process.cwd(), "apps/dashboard/src/access.ts")).href;
  const { authorize } = (await import(path)) as {
    authorize: (headers: Headers, protocol: string, write: boolean) => number;
  };
  expect(authorize(new Headers({ host: "outside.example" }), "http:", false)).toBe(403);
});

it.skipIf(process.platform === "win32")(
  "runs sign-in probes with only their own sign-in paths",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "studio-doctor-"));
    try {
      for (const name of ["claude", "codex"]) {
        await writeFile(
          join(dir, name),
          `#!/bin/sh
/usr/bin/env > "$HOME/${name}.env"
echo "untrusted probe output"
`,
          { mode: 0o700 },
        );
      }
      const status = await localDoctor({
        HOME: dir,
        PATH: dir,
        CLAUDE_CONFIG_DIR: "claude-only",
        CODEX_HOME: "codex-only",
        STUDIO_SHELL_TOKEN: "secret",
        VAULT_KEY: "secret",
        KEK: "secret",
      });
      expect(status).toEqual(["claude — installed, signed in", "codex — installed, signed in"]);
      for (const name of ["claude", "codex"]) {
        const dump = await readFile(join(dir, name + ".env"), "utf8");
        expect(dump).toContain(name + "-only");
        expect(dump).not.toMatch(/TOKEN|KEK|VAULT|secret/);
        expect(dump).not.toContain(name === "claude" ? "codex-only" : "claude-only");
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
