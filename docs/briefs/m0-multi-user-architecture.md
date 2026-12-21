Goal: Studio is today a single-operator tool on one machine: one database, the operator's brands, their accounts, their signed-in agent CLIs. The operator decided on 2026-12-21 to offer it to other creators **both as a desktop app and as a hosted web app, from the start, on one shared core**. Design that core and plan the work, so Astra workers can then build it in parallel. You write a design document and briefs. You write no product code.

## Read first

- `docs/BRIEF.md` (the non-negotiable rules: original content only, official APIs only, agents never see account tokens, fail closed, dry run by default) and `PROGRESS.md` (status, decisions, review findings).
- `docs/guide/how-it-works.md`, `docs/guide/going-live.md`, `docs/guide/footage.md`, `docs/guide/data.md`.
- The data layer: `packages/db/migrations/` and `packages/db/src/` (every table, and every query that assumes one operator). The access layer: `apps/dashboard/src/access.ts`, `proxy.ts`, `oauth.ts`, `actions.ts`. Secrets: `packages/publisher/src/vault.ts`. The worker and Temporal: `packages/workflows/src/temporal/`. Configuration: `packages/core/src/config.ts`.
- The agent provider layer being built now: `docs/briefs/pv1-agent-providers.md` (CLI providers only make sense where the user's own machine runs the agent).
- For the desktop shell, how T3 Code packages a local app that drives local agent CLIs: https://flaviocopes.com/t3-code . Check current official docs for every framework you propose (Electron or Tauri, Next.js standalone output, Postgres row-level security, Temporal namespaces, Google OAuth verification and the YouTube API audit for apps used by many channels, Meta app review for Instagram), and cite them.

## Decide, with reasons

1. **Tenancy.** Workspaces that own brands; users who belong to workspaces with roles (owner, editor, viewer). How every table gets a workspace, how every query is scoped so one workspace can never read or change another's rows (enforced in the database, not only in code: consider row-level security), and how the existing single-operator data migrates into a first workspace with nothing lost.
2. **Identity.** Hosted: real sign-in (email link and Google at least), sessions, invitations. Desktop: the person at the machine is the owner of a local workspace, with the existing passphrase rules for anything that can be reached over a network. One code path for authorisation in both.
3. **Secrets per user.** Account tokens and agent API keys per workspace, sealed so that one workspace's key cannot open another's, and so that our own operators of the hosted service cannot read them in plain text. Key rotation.
4. **Providers per surface.** Desktop: any provider kind, including signed-in CLIs. Hosted: API kinds only (the user's own keys, sealed), plus optionally ours, metered. Never a user's CLI sign-in on our servers.
5. **Storage, rendering and work queues.** Desktop: embedded database, local folder, in-process worker (all exist today). Hosted: Postgres, S3, Temporal with per-workspace isolation, render workers that scale, upload of footage with size limits, and per-workspace quotas so one user cannot starve others.
6. **Publishing for other people's channels.** What Google's YouTube API audit and Meta's app review require for an app many creators connect, what the operator must file and when, and what the product must show users (scopes requested, data use, disconnect and delete).
7. **Safety and law.** The original-content rule for footage users upload (the ownership declaration exists; what else), abuse limits, deleting a user's data on request, and what India's DPDP Act asks of a hosted service. Mark clearly what needs a lawyer.
8. **Billing**, for the hosted app only: what is metered (renders, agent tokens if ours, storage), and where it plugs in. The provider and plan prices are the operator's decision; leave them as open questions.
9. **The desktop shell.** Electron or Tauri, how it starts the dashboard, worker and database locally, how it finds the user's CLIs, auto-update, signing and notarisation for macOS and Windows.

## Deliver

1. `docs/design/multi-user.md`: the decisions above, each with its reason and the alternatives you rejected, a diagram of both surfaces on the shared core, and the order of work.
2. Briefs `docs/briefs/mu1-*.md` onward, one per unit, in the style of `docs/briefs/f3-publish-timing.md`, each owning files no other owns so Astra workers can run them side by side, and each ending in tests that prove isolation (one workspace cannot see another's rows, files, secrets or jobs). The first unit must be tenancy in the database with the migration of today's data, because every other unit builds on it.
3. A list of what only the operator can do or decide (company registration for app reviews, prices, a domain, legal review), in plain sentences.

Work only in your worktree; leave changes uncommitted. Change no code. Report the decisions in a line each, the units in a line each, and the operator's list.
