Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a desktop app and a hosted app. Give both one way to decide who is asking and what they may do: real sign-in on hosted, the person at the machine on desktop, and one authorisation path that every page and action goes through.

## Read

`docs/design/multi-user.md` (decision 2), `mu1`'s report, `apps/dashboard/src/access.ts`, `proxy.ts`, `runtime.ts`, `actions.ts`, `next.config.*`, and the access-control findings in `PROGRESS.md` (two reviews got through the first version of the dashboard's access control; read why). Better Auth: https://www.better-auth.com/docs/installation, the Postgres adapter page, https://www.better-auth.com/docs/plugins/magic-link, the Google provider page. Cite each in a comment.

## Yours

`apps/dashboard/src/access.ts`, `proxy.ts`, `runtime.ts`, new `apps/dashboard/src/auth/` (Better Auth setup, principal resolution), a new `packages/core/src/authz.ts` (`Principal`, `Action`, `can`), a new migration `00NN_mu3_identity.sql` (Better Auth tables, `invitations`, and the foreign key from `memberships.user_id`), new screens for sign-in, members and invitations under `apps/dashboard/src/app/` and `screens/`, and one-line edits to call `authorize` in `actions.ts`. Not yours: `oauth.ts` (mu8), anything in `packages/` except `authz.ts`.

## Build

1. **`can(role, action)`** as a table in `packages/core/src/authz.ts`: every action the dashboard can take, and for each the lowest role allowed. Viewers read; editors approve, reject, edit brands and schedule; owners also connect accounts, manage secrets and members, pause publishing and delete the workspace.
2. **One path.** `authorize(request, action)` resolves a `Principal`, checks `can`, and returns `forWorkspace(db, principal.workspaceId, principal.userId)`. `runtime("action")` and every route use it. A denied request gets 404 for another workspace's resource and 403 for an action above the role.
3. **Hosted** (`STUDIO_SURFACE=hosted`): Better Auth with email magic link and Google, database sessions, secure cookies. Active workspace in the session; switching re-checks membership. Invitations: owner enters an email and a role, a hashed one-use token valid 48 hours, accepting creates the membership. A new user with no invitation gets a new workspace they own.
4. **Desktop** (the default): principal is `local-owner` of the local workspace when the request carries the shell's per-launch cookie (env `STUDIO_SHELL_TOKEN`, checked in constant time). Without it, today's host, origin and passphrase rules apply unchanged.
5. Sessions, failures and rate limits live in the database on hosted (several server instances), and in memory on desktop as today.

## Tests

- `can` table: every action listed, each role checked.
- Isolation: a member of workspace B asking for A's brand, video, publication or alert by id gets 404 and A's rows are unchanged; a viewer's approve is refused with 403; a removed member's live session is refused on its next request.
- Invitation token: works once, expires, cannot be used for another email, cannot raise its own role.
- Desktop: without the shell token and without a passphrase the dashboard refuses a non-loopback host exactly as today (keep the existing access tests green).
- Hosted sign-in end to end against a fake mail sink: magic link signs in, the session lands in the user's own workspace.
