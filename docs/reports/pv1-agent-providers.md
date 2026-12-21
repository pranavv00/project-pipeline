# pv1-agent-providers report

Finished and verified the uncommitted agent-provider implementation in this worktree. Changes are left uncommitted (no `git` commands were run to commit; `git status --short` returned `fatal: gitfile does not point to a valid repository` inside the sandbox).

## Changes made in this continuation

- [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/process.ts#L49): changed `env: env as NodeJS.ProcessEnv` to `env: env as unknown as NodeJS.ProcessEnv` (matching existing repo convention in [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/scout/collectors/process.ts#L263) and [index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/watch/index.ts#L77)) to fix `@typescript-eslint/no-unnecessary-type-assertion` while preserving `apps/dashboard` typecheck under Next's augmented `ProcessEnv`.
- [providers.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/test/providers.test.ts): formatted with Prettier.
- [.env.example](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/.env.example#L109-L130): added a `# <description>` comment line directly above each of the 11 OpenAI-compatible preset API keys (previously failed `env-example.test.ts`).
- [env-example.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/core/test/env-example.test.ts#L21-L24): added matching for `key: "<NAME>_API_KEY"` so preset API keys in `catalog.ts` are checked alongside `EnvSchema` and `OAUTH_ENV`.
- Temporary `.studio/providers.json` created while testing CLI commands was deleted afterward.

## Files in the feature (from the earlier run + this continuation)

- [catalog.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/catalog.ts): data-driven table of 12 CLI descriptors (4 enabled: `claude`, `codex`, `agy`, `opencode`; 8 disabled/unverified with doc URL and reason) and 11 OpenAI-compatible HTTP presets.
- [schema.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/schema.ts): `wireSchema` prepares JSON Schema for strict Structured Outputs (closes objects or wraps non-strict schemas in `{ json: string }` while keeping the role's Zod schema intact).
- [process.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/process.ts): isolated temp `cwd`, scrubbed allowlist env, no shell, process-group kill on timeout/output-limit, `ProviderFailure`, `invoke`, and `diagnose`.
- [settings.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/settings.ts): instance/route validation, model-family independence check (reviewer vs writer and packager, including inherited defaults), image-capability check for `vision_check` and `reviewer`, atomic `0o600` settings file writes (never stores API keys).
- [adapters.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/adapters.ts): unified `askProvider` routing to Anthropic SDK, descriptor-driven CLI invocation, or OpenAI-compatible `/chat/completions`, with size caps, credential-echo refusal, and image data-URL encoding.
- [index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/providers/index.ts): `routedRunner` (pins validated snapshot per worker; refuses unconfigured live `reviewer` on Anthropic family) and `manageProviders` (`list`, `add`, `remove`, `test`, `route`, `doctor`).
- [runner/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/runner/index.ts): exports `manageProviders`/`ProviderFailure` and routes `agentMode === "live"` through `routedRunner`; fixture mode stays the default.
- [sdk-runner.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/src/runner/sdk-runner.ts): exports `ask` alongside `run` and forwards optional `effort` for reuse by the `anthropic` provider path.
- [config.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/core/src/config.ts): adds optional `STUDIO_PROVIDERS_FILE` (`Config.providersFile`).
- [workflows/src/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/workflows/src/index.ts): re-exports `manageProviders` from `@studio/agents`.
- [providers.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/apps/cli/src/commands/providers.ts) and [commands/index.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/apps/cli/src/commands/index.ts): adds `pnpm studio providers <list|add|remove|test|route|doctor>`.
- [.env.example](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/.env.example): documents `STUDIO_PROVIDERS_FILE` usage and the 11 preset `*_API_KEY` variable names with one-line descriptions.
- [providers.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/agents/test/providers.test.ts): 14 tests covering catalog/presets, CLI lockdown against fake scripts, OpenAI-compatible HTTP adapter against a fake loopback server, retries/timeouts/auth/size limits, credential redaction, routing independence, image refusal, fixture mode, SDK key selection/sanitization, and `wireSchema`.
- [env-example.test.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/pv1-agent-providers/packages/core/test/env-example.test.ts): checks preset `key: "..._API_KEY"` entries alongside other env vars.

## Contracts and schema changes

- No database migration was added. Provider instances and role routes live in local JSON (default `.studio/providers.json`, overridable via `STUDIO_PROVIDERS_FILE`), mode `0o600`, referencing API keys strictly by `*_API_KEY` variable name.
- `Config` adds optional `providersFile?: string` from `STUDIO_PROVIDERS_FILE`.
- `createAgentRunner` accepts `Pick<Config, "agentMode" | "providersFile">`.
- `createLiveRunner` returns `ask` in addition to `AgentRunner`, and `LiveRunnerOptions` accepts `effort`.
- CLI adds `providers <list|add|remove|test|route|doctor>`.

## Provider capabilities and verification

| Kind | Adapter | Images | Effort | Structured output | How verified |
| --- | --- | --- | --- | --- | --- |
| `anthropic` | Claude Agent SDK | Yes | `low`, `medium`, `high`, `xhigh`, `max` | Native (`outputFormat: json_schema`) | Stubbed SDK tests in `runner.test.ts` and `providers.test.ts`; live API key unset here (not called). |
| `claude` | CLI (enabled) | No | `low`, `medium`, `high`, `xhigh`, `max` | Native (`--output-format json --json-schema`) | Fake CLI test + `providers doctor` + live `providers test test-claude` passed. |
| `codex` | CLI (enabled) | Yes (`-i`) | `low`, `medium`, `high`, `xhigh` | Native (`--json --output-schema`, `wireSchema` strict/wrapped) | `codex exec --help`, `codex login status`, fake CLI test + `providers doctor` + live `providers test test-codex` passed on standalone run (see note below). |
| `agy` | CLI (enabled) | No | `none`, `low`, `medium`, `high`, `xhigh`, `max` | Native (`--output-format json --json-schema`) | `agy --help`, `agy usage --help`, fake CLI test + `providers doctor` + live `providers test test-agy` passed. |
| `opencode` | CLI (enabled) | Yes (`--file`) | None | Prompt JSON extracted from JSONL (`--format json`) | `opencode auth list --format json --standalone`, `opencode models --standalone`, fake CLI test + `providers doctor`. Live `providers test` reached upstream APIs but failed on account/quota errors (details below). |
| `grok`, `cursor`, `gemini`, `qwen`, `copilot`, `amp`, `kimi`, `aider` | CLI (disabled, unverified) | N/A | N/A | N/A | Descriptor table test checks `unverified: true`, reason, and `https:` doc URL. `doctor` flagged `grok` installed/not signed in and `cursor-agent` belonging to another CLI (`/Users/apple/.grok/bin/agent-host`). |
| `openai` | OpenAI-compatible HTTP | Yes | `low`, `medium`, `high` | Native (`response_format: json_schema`) | Fake loopback HTTP server test in `providers.test.ts`; live key unset. |
| `google` | OpenAI-compatible HTTP | Yes | `low`, `medium`, `high` | Prompt JSON | Preset test + docs comment in `catalog.ts`; live key unset. |
| `xai`, `mistral`, `openrouter` | OpenAI-compatible HTTP | Yes | None | Prompt JSON | Preset test + docs comments in `catalog.ts`; live keys unset. |
| `groq`, `deepseek`, `together`, `fireworks` | OpenAI-compatible HTTP | No | None | Prompt JSON | Preset test + docs comments in `catalog.ts`; live keys unset. |
| `ollama`, `lmstudio` | OpenAI-compatible HTTP (local) | No (`--images` overrides) | None | Prompt JSON | Preset test + remote-URL missing-key test in `providers.test.ts`; no local server tested. |

## CLI outputs run on this machine

### `pnpm studio providers doctor` (outside sandbox)

```text
$ node --env-file-if-exists=.env --import tsx apps/cli/src/main.ts providers doctor
.env not found. Continuing without it.
claude — installed, signed in
codex — installed, signed in
agy — installed, signed in
opencode — installed, signed in
grok (disabled, unverified) — installed, not signed in
cursor (disabled, unverified) — executable belongs to another CLI
gemini (disabled, unverified) — not installed
qwen (disabled, unverified) — not installed
copilot (disabled, unverified) — not installed
amp (disabled, unverified) — not installed
kimi (disabled, unverified) — not installed
aider (disabled, unverified) — not installed
ANTHROPIC_API_KEY — unset
OPENAI_API_KEY — unset
XAI_API_KEY — unset
GROQ_API_KEY — unset
DEEPSEEK_API_KEY — unset
MISTRAL_API_KEY — unset
OPENROUTER_API_KEY — unset
TOGETHER_API_KEY — unset
FIREWORKS_API_KEY — unset
GEMINI_API_KEY — unset
OLLAMA_API_KEY — unset
LM_STUDIO_API_KEY — unset
```

(Inside the sandbox, `doctor` reported `probe failed` for `claude` and several others due to Seatbelt `EPERM` on symlink targets outside the sandbox, and `installed, sign-in unknown` for `codex`, `agy`, and `opencode`.)

### `pnpm studio providers list` (with temporary test instances added)

```text
Kinds: anthropic, openai, xai, groq, deepseek, mistral, openrouter, together, fireworks, google, ollama, lmstudio, claude, codex, agy, opencode
test-claude claude sonnet text
test-codex codex gpt-6.3-astra images
test-agy agy gemini-helium-xhigh text
test-opencode opencode openai/gpt-5-mini images
No default route. Recordings are the default with AGENT_MODE=fixture.
```

### `pnpm studio providers test` (outside sandbox, for every signed-in CLI)

`test-claude` (exit 0):
```text
This test makes one real call and may spend money or subscription quota.
sonnet 4654 ms
{"answer":"ok"}
```

`test-agy` (exit 0):
```text
This test makes one real call and may spend money or subscription quota.
gemini-helium-xhigh 16718 ms
{"answer":"ok"}
```

`test-codex` — first run (launched concurrently with the other three, exit 1):
```text
This test makes one real call and may spend money or subscription quota.
gpt-6.3-astra 305 ms
CLI is not signed in.
```

`test-codex` — standalone retry (exit 0):
```text
This test makes one real call and may spend money or subscription quota.
gpt-6.3-astra 5119 ms
{"answer":"ok"}
```

`test-opencode` (default `openai/gpt-5-mini`, exit 1):
```text
This test makes one real call and may spend money or subscription quota.
openai/gpt-5-mini 776 ms
CLI failed. Check model, permissions and sign-in.
```
Direct diagnostic showed `{"type":"provider.no-route","message":"Model unavailable: openai/gpt-5-mini"}`; `opencode auth list --format json --standalone` showed only `anthropic` configured. Additional probes with available models also failed upstream on account/quota:
- `test-opencode-anthropic` (`anthropic/claude-haiku-4-5`, exit 1, `3695 ms`): diagnostic returned `Your credit balance is too low to access the Anthropic API.` (HTTP 400).
- `test-opencode-free` (`opencode/deepseek-v4.1-flash-free`, exit 1, `3397 ms`): diagnostic returned `Free usage limit reached.` (HTTP 429).

### Other CLI checks

- `pnpm studio providers add ...` -> `Saved. Restart live workers to apply provider changes.` (exit 0)
- `pnpm studio providers remove test-opencode-free` -> `Saved. Restart live workers to apply provider changes.` (exit 0)
- `pnpm studio providers route reviewer test-claude` -> `reviewer requires images. This provider cannot accept them.` (exit 1)
- `pnpm studio providers route reviewer test-codex` -> `Saved. Restart live workers to apply provider changes.` (exit 0)
- `pnpm studio providers route default test-codex` -> `Independent review requires a reviewer from a different model family than the writer. Route the reviewer before setting the default.` (exit 1)

## Test and check results

- `pnpm check` was started once sandboxed, but cancelled after 9m34s inside `eslint .` with no further output under heavy machine load. All three stages of `scripts/ci.sh` were then run directly:
  - **Lint:** `pnpm exec eslint packages/core packages/agents apps/cli` passed (2m5s); `pnpm exec eslint packages/db packages/storage packages/media packages/publisher packages/render packages/workflows apps/dashboard` passed (4m4s); `pnpm exec eslint packages/core/test/env-example.test.ts` passed. Zero errors.
  - **Typecheck:** `pnpm typecheck` passed across all 10 workspace packages (4m38s).
  - **Tests:** `pnpm test` sandboxed ran 134 files: 122 passed, 12 failed (23 failed | 2449 passed | 3 expected fail, 836.17s). Every failure was resolved or verified:
    - `packages/core/test/env-example.test.ts` (real bug fixed above) -> re-run passed (1/1).
    - `packages/agents/test/providers.test.ts` (3 loopback `EPERM` failures in sandbox) -> re-run outside sandbox after Prettier formatting passed (14/14).
    - `packages/workflows/src/review/review.test.ts` (1 loopback `EPERM` in sandbox) and `apps/cli/src/commands/run-day.test.ts` (1 loopback `EPERM` + 4 load timeouts) -> re-run outside sandbox passed (2 files, 30/30 in 19.45s).
    - `pipeline.test.ts`, `activities.test.ts`, `production-review.verify3.test.ts`, `robustness-render.test.ts`, `robustness-secrets.test.ts`, `publishing.test.ts`, `footage.test.ts` (12 load timeouts) -> re-run with `--maxWorkers=1` passed (7 files, 55/55 in 253.68s).
    - `packages/workflows/src/demo/world.test.ts` (1 load timeout at 600s) -> re-run alone passed (2/2 in 180.79s).

## Left undone or unverified

- `scripts/ci.sh` (`pnpm check`) was not completed as one uninterrupted invocation after the `.env.example` fix because `eslint .` stalled past 9 minutes on the busy machine and loopback tests hit sandbox `EPERM`.
- `opencode` did not complete a live `{"answer":"ok"}` round-trip because the configured `anthropic` account had insufficient credit and the tested free model hit a 429 limit; its JSONL event parsing and `opencode.json` policy denial are verified against the fake CLI script only.
- Why the first concurrent `providers test test-codex` run exited in `305 ms` with `CLI is not signed in.` was not captured because `process.ts` suppresses raw CLI stderr by design; the standalone retry succeeded.
- Live HTTP calls against OpenAI, xAI, Groq, DeepSeek, Mistral, OpenRouter, Together, Fireworks, Google, Ollama, LM Studio, and the Anthropic SDK were not run (no keys/servers configured on this machine).
- `git status` / `git diff` could not run inside the sandbox because `.git` points outside it.
- Note on `opencode`: `providers test` verified that `opencode.json` did not block reaching the upstream model request, but live tool-blocking behaviour (beyond the fake CLI assertion) was not exercised against an active paid model.
- `pnpm test:render` and `pnpm test:temporal` were not run (outside scope of this change).
