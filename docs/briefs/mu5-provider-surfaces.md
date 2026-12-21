Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a desktop app and a hosted app. Agents run through provider instances (`pv1`). On desktop any kind is allowed, including the creator's signed-in CLIs. On hosted only API kinds are allowed, a creator's CLI sign-in never reaches our servers, a creator's base URL can never make our servers call our own network, and our own managed key is metered to the workspace that used it.

## Read

`docs/design/multi-user.md` (decision 4), `docs/briefs/pv1-agent-providers.md` and its merged code in `packages/agents/src/providers/` and `runner/`, `mu4`'s `packages/keys`. Node DNS: https://nodejs.org/api/dns.html#dnspromiseslookuphostname-options. IP ranges: https://www.iana.org/assignments/iana-ipv4-special-registry/ and the IPv6 registry. Cite them.

## Yours

New files in `packages/agents/src/providers/`: `surface.ts`, `egress.ts`, `managed.ts`, and the single registration point where adapters are built (edit only that). Provider instance and routing rows get `workspace_id` through `mu1`'s defaults; if `pv1` added a provider table, its migration is already covered by `mu1`'s coverage test. Not yours: the adapters' internals, role prompts, `apps/dashboard`.

## Build

1. **Kinds per surface** in `surface.ts`, as data: desktop allows `cli`, `api`, `openai_compatible`; hosted allows `api`, `openai_compatible`, `studio_managed`. The hosted build never imports the CLI adapter module (check it with a test over the module graph, not only a runtime flag). Saving an instance of a refused kind fails with a sentence naming the surface.
2. **Egress guard** in `egress.ts`, hosted only: base URL must be `https`; resolve the host and refuse loopback, private, link-local, carrier-grade NAT, multicast, unique-local IPv6 and the cloud metadata address; connect to the address you checked, so a DNS answer cannot change between check and call; no redirects followed.
3. **Managed provider** in `managed.ts`: our key from the server environment, never stored in a workspace; every call reports `(workspace, model, input tokens, output tokens, ref)` to a `UsageSink` interface that `mu7` implements (a fake here). Refused when the workspace's plan does not include it (interface from `mu7`; stub returns refused).
4. **Keys per workspace.** API keys come from the workspace's sealed `agent_key` secrets through `packages/keys`, never from the server's environment on hosted. On desktop, `.env` variable names keep working.
5. **Fail before the run.** A hosted workspace with no usable instance for a role finds out when it saves routing and when it starts a day, not halfway through a video.

## Tests

- Isolation: workspace B cannot route to, read or test A's provider instance; A's key never opens in B's runner.
- Hosted refuses a `cli` instance at save and at build; the hosted entry's module graph contains no CLI adapter.
- Egress: `http://`, `127.0.0.1`, `10.x`, `169.254.169.254`, `[::1]`, `fd00::/8`, and a hostname resolving to a private address are refused; a public `https` host passes; a redirect is not followed.
- Managed: one call records one usage event with the right workspace; a retry with the same ref records once.
- The reviewer-family rule from `pv1` still holds on both surfaces.
