Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio's agents (editor-in-chief, writer, scene planner, frame checker, packager, reviewer, analyst and the others in `packages/agents/src/roles/`) run today through one route: the Claude Agent SDK with `ANTHROPIC_API_KEY`, or recorded answers offline. The operator wants them to run the way T3 Code runs coding agents: through any of several **provider instances**, each either a command-line agent the operator is already signed in to on this machine (their subscription) or an API key. They choose which provider and model each role uses, and can test a provider before using it.

## Read

`packages/agents/src/runner/` in full (the runner interface, the SDK runner, the offline runner with recordings, budgets, attempts, the prompt helpers and how untrusted text is wrapped), `packages/core/src/config.ts`, `docs/guide/going-live.md`, and how the roles call the runner. Background on the pattern: T3 Code treats each agent as a provider instance with its own launch command and environment (https://flaviocopes.com/t3-code). Check the current official docs and each CLI's own `--help` on this machine for every flag you use: Claude Code (`claude -p` with JSON output and a JSON schema, and how it reports its sign-in), Codex (`codex exec` with `--output-schema`, `--json`, `-s read-only`, `codex login status`), Gemini through the Antigravity CLI (`agy -p`, `agy models`), and the HTTP APIs of Anthropic and OpenAI. Cite the URL or the help output in a comment beside each.

## Yours

`packages/agents/src/runner/` (new files beside the existing ones; change the existing ones only to route through the new layer), a new `packages/agents/src/providers/`, `packages/core/src/config.ts` (additions), a new migration for provider settings if you store them in the database, a new `apps/cli/src/commands/providers.ts`, `.env.example`, and their tests. Not yours: `apps/dashboard` (a screen comes later), the role prompts themselves, `packages/render`, `packages/core/src/meaning/` (another worker is changing it).

## Build

1. **Provider kinds.** At least: `anthropic-api` (today's SDK route), `claude-cli` (Claude Code signed in on this machine), `codex-cli` (Codex signed in), `gemini-cli` (Antigravity `agy`), `openai-api`. Each is an adapter behind one interface that takes the runner's request (role, system text, prompt, images, the zod schema of the answer) and returns parsed, schema-checked JSON, or a typed failure (unavailable, refused, timed out, invalid answer, over budget). The existing retry, budget and recording behaviour applies to every kind unchanged.
2. **Provider instances.** An instance has a name, a kind, a model, an effort where the kind has one, and its environment (for example a base URL). An API key is never stored in plain text in the database: it comes from `.env` by variable name, or is sealed the way the publisher seals account tokens (read `packages/publisher/src/vault.ts`, and use a separate key purpose so an agent key can never open an account token).
3. **Roles to instances.** Each role is routed to an instance, with one default. **The reviewer must run on a different model family from the writer and the packager**: refuse a routing that breaks that, with a sentence saying why (independence is the point of the review gate).
4. **Command-line agents run locked down.** Read-only, no tools that touch files or the network beyond the model call itself, a scrubbed environment (no `VAULT_KEY`, no account tokens, no database URL: only what that CLI needs to find its own sign-in), a time limit, and output size limits. Untrusted text reaches them inside the same data blocks as today. Prove each of these with a test that uses a fake CLI script.
5. **`pnpm studio providers list | add | remove | test <name> | route <role> <name> | doctor`**. `doctor` finds which CLIs are installed and signed in, and which API keys are set, without printing any key. `test` makes one tiny real call and prints the answer, the time it took and the model, and is the only command here that spends money or quota: say so when it runs.
6. **Recorded mode stays the default.** With no provider configured, everything works offline from recordings exactly as today, and `pnpm check` needs no network, no CLI and no key.

## Tests

Each adapter against a fake CLI or a fake HTTP server: a valid answer parsed, an answer that fails the schema retried then refused, a timeout, a sign-in missing, output over the size limit. The locked-down environment: the fake CLI prints its environment and the test asserts no secret is in it. Routing: the reviewer on the writer's family refused. Keys: never in logs, errors, the database in plain text, or `providers list` output.

## Finishing

Run `pnpm studio providers doctor` on this machine and paste it. If `claude`, `codex` or `agy` is signed in here, run `providers test` once against it, outside the sandbox, and paste the answer. Your report says what each provider kind supports (images, effort, structured output) and how you verified it.
