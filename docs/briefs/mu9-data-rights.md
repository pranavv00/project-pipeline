Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end, plus `pnpm test:temporal`. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a hosted app. A creator can take their data out and have it deleted completely within 7 days; every upload carries a recorded ownership declaration; abuse is limited from the first day; and what we tell people at sign-up is recorded with their consent. The legal texts are a lawyer's; build the mechanisms and leave the wording as clearly marked placeholders.

## Read

`docs/design/multi-user.md` (decision 7, including what is unverified and what needs a lawyer), YouTube developer policies III.D.2.c and III.E.4 (https://developers.google.com/youtube/terms/developer-policies), the footage declaration in `docs/guide/footage.md` and `packages/core/src/footage.ts`, `mu4`'s `shredWorkspaceKeys`, `mu6`'s workspace store, `mu2`'s scoped runtime and ids.

## Yours

A new `packages/workflows/src/lifecycle/` (delete and export workflows and activities), a new migration `00NN_mu9_data_rights.sql` (`declarations`, `consents`, `takedowns`, `deletion_requests`, `blocked_digests`), new screens for privacy and data under `apps/dashboard/src/screens/`, a new CLI command `apps/cli/src/commands/workspace.ts`, a new `packages/core/src/limits.ts` (rate and abuse limits as data). Not yours: footage intake code (call it, do not change it), `mu8`'s Accounts screen.

## Build

1. **Delete a workspace**, as one idempotent workflow that converges after a crash at any step: pause publishing; revoke every provider token; `shredWorkspaceKeys`; delete `ws/<id>/` objects; delete rows in dependency order; terminate and remove the workspace's workflows and schedules (by `mu2`'s id prefix); keep one audit row with no personal data. Owner only, with a typed confirmation, a 7-day completion limit and an alert if it is late.
2. **Export**: a zip of the workspace's brands, videos, packages, reviews, publications, metrics, lessons and its media, delivered by a signed URL that expires.
3. **Declarations**: every footage upload records who, when, the IP, the file digest and the declaration text version. Intake refuses a digest on `blocked_digests` (filled by upheld takedowns).
4. **Takedown**: a report form, a `takedowns` row, and while one is open the named video's publishing is held with reason `takedown_review`.
5. **Consent**: sign-up records the notice version shown, the age confirmation (18+), and consent; withdrawing consent starts deletion. Notice text is a placeholder file marked "lawyer to write".
6. **Limits as data**: sign-in and invitation attempts, uploads per day, brands per workspace for new accounts, live publishing only after email verification.

## Tests

- Isolation: deleting A leaves every one of B's rows, objects, secrets and workflows intact (counts and digests before and after); B cannot export, delete or read A's declarations, consents or takedowns.
- Deletion stopped after each step and rerun ends in the same state; afterwards nothing of A remains in rows, objects or Temporal except the audit row.
- A blocked digest is refused at intake; an open takedown holds only its video.
- Export contains A's data and nothing of B's.
