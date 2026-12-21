Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end, plus `pnpm test:temporal`. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a desktop app and a hosted app. After `mu1`, the database refuses cross-workspace access, but the worker still runs as if there were one operator. Make every workflow, activity, schedule and sweep carry its workspace, so a job for one creator can only ever read, write or start work in that creator's workspace.

## Read

`docs/design/multi-user.md` (decisions 1 and 5), `mu1`'s report and its `forWorkspace` in `packages/db/src/client.ts`, all of `packages/workflows/src/temporal/`, `packages/workflows/src/runtime.ts`, `local.ts`, and how each orchestration in `packages/workflows/src/*/` receives its activities. Temporal: https://docs.temporal.io/production-deployment/multi-tenant-patterns, https://docs.temporal.io/namespaces, and the TypeScript SDK pages for search attributes and schedules. Cite them in comments.

## Yours

`packages/workflows/src/temporal/` (all files), `packages/workflows/src/runtime.ts`, `local.ts`, a new `packages/workflows/src/workspace.ts`, a new migration `00NN_mu2_due_work.sql`, and the input types of each workflow (add `workspaceId`). Change orchestration and activity bodies only to thread `workspaceId`. Not yours: `packages/db/src/*.ts` query functions, `packages/publisher`, `packages/agents`, `apps/`.

## Build

1. **A scoped runtime.** `forWorkspaceRuntime(rt, workspaceId)` returns the `Runtime` activities already use, with `db` bound by `forWorkspace` and seams for the store, publisher keys and agent keys that `mu4` and `mu6` fill in (pass them through unchanged for now). Activities are constructed per call from the input's `workspaceId`; no activity touches `rt.db` unbound.
2. **Every input carries `workspaceId`**, parsed as a branded `WorkspaceId` at the activity boundary. A video id from another workspace finds nothing and returns the existing "not found" outcome; it does not throw into a retry loop.
3. **Ids.** Every workflow id and schedule id starts with `ws:<workspaceId>:`, so two workspaces never collide and listing one workspace's schedules is a prefix match. Register a `WorkspaceId` search attribute and set it on every start.
4. **Sweeps without a bypass.** The dispatch, health, learning and research-schedule sync stop reading across tables. They call `SECURITY DEFINER` functions (your migration) that return only `(workspace_id, id)` pairs due now, then handle each through the scoped runtime. Each function is owned by the migration role, granted `EXECUTE` to `studio_app`, has `SET search_path`, and returns no other column.
5. **Desktop and the CLI keep working** with the local workspace as the default, through `local.ts` and the CLI runtime.
6. **Heartbeat** goes to `service_flags`, using `mu1`'s helper.

## Tests

- Two workspaces from `createTwoWorkspaces()`: each workflow and activity started with B's id on A's video, brand or publication changes nothing in A and returns not found.
- The dispatch sweep with due publications in both workspaces sends each one exactly once, each under its own workspace binding (assert the binding seen by the publisher fake).
- Workflow and schedule ids for the same brand-day in two workspaces differ; schedule sync for A neither removes nor changes B's schedules.
- The `SECURITY DEFINER` functions return only the two columns, and calling them grants no read of any other column (a test that tries).
- The 14-day simulation still shows zero missed and zero doubled posts, now with two workspaces running together.
