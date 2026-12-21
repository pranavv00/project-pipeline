Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end, plus `pnpm test:temporal`. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a hosted app. One creator must not be able to starve the others of renders or agent time, every metered thing a creator uses is counted exactly once, and a billing provider can be plugged in later without touching the pipeline. The provider and the prices are the operator's to choose; build the seams, not the plans.

## Read

`docs/design/multi-user.md` (decisions 5 and 8), `mu2`'s scoped runtime and ids, `packages/db/src/quota.ts` (the append-only ledger pattern to copy), the render activities in `packages/workflows/src/production/`. Temporal: https://docs.temporal.io/develop/task-queue-priority-fairness, https://docs.temporal.io/production-deployment/multi-tenant-patterns, https://docs.temporal.io/cloud/limits. Cite them.

## Yours

A new `packages/workflows/src/capacity/` (leases, entitlements), a new package `packages/billing/` (usage events, `BillingProvider` interface and a fake), a new migration `00NN_mu7_capacity.sql` (`usage_events`, `entitlements`, `leases`), a new render worker entry `packages/workflows/src/temporal/render-main.ts`, and the activity options that route render activities to the `render` queue and set the fairness key (coordinate the one-line changes in `mu2`'s files with the lead at merge). Not yours: the render code itself, `apps/dashboard`.

## Build

1. **Fairness.** Every task carries fairness key `workspaceId`. Self-hosted needs `matching.enableFairness=true`; Temporal Cloud needs the paid namespace toggle. Document both in your report; tests run with whatever the test server supports.
2. **Hard caps.** `acquireLease(workspace, kind)` before a render or an agent run, against the workspace's entitlement (renders at once, agent runs at once, uploads per day, storage bytes, brands). Leases expire, so a crashed worker frees its slot. Over the limit, the activity waits with a reason the creator can see (`waiting_for_capacity`), never fails a video.
3. **Render queue.** Render activities run on task queue `render`, served by `render-main.ts`, which can scale apart from the main worker. Desktop keeps one worker serving both queues.
4. **Usage events.** Append-only, `UNIQUE (workspace_id, kind, ref)`: render seconds at render completion, managed agent tokens from `mu5`'s `UsageSink`, storage GB-days from a nightly sweep using `mu6`'s `storageBytes`, upload GB at upload completion. A retry records once.
5. **Billing seam.** `BillingProvider { pushUsage, onPlanChanged }` with a fake. Entitlements are a table the provider writes; the pipeline reads only the table. On desktop nothing in this package is constructed.

## Tests

- Isolation: A's leases and usage never count against B; B cannot read A's usage or entitlements.
- With A holding its render cap, B's render starts at once.
- A crashed lease frees after its expiry; a retried render records usage once.
- Over the limit the video shows `waiting_for_capacity` and continues when capacity frees.
- The 14-day simulation with two workspaces, one with a cap of one render, shows zero missed and zero doubled posts.
