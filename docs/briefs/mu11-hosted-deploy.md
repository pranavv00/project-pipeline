Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted. Deploy nothing: this unit produces images, configuration and a local staging stack. Deploying is the operator's step.

Goal: Studio is offered to creators as a hosted web app. Produce what it takes to run the shared core on servers: images for the web app, the worker and the render worker; a database where the app's role cannot bypass row security; migrations run by a separate owner role; keys in KMS with only the right process able to decrypt; and a local staging stack that runs it all with two workspaces.

## Read

`docs/design/multi-user.md` (all decisions), `docker-compose.yml`, `.env.example`, `packages/core/src/config.ts`, `mu1`'s roles, `mu3`'s auth settings, `mu4`'s IAM policy JSON, `mu10`'s standalone setting in `apps/dashboard/next.config.*`. https://nextjs.org/docs/app/api-reference/config/next-config-js/output, https://www.postgresql.org/docs/current/sql-createrole.html, https://docs.temporal.io/production-deployment, AWS KMS key policies. Cite each.

## Yours

A new `deploy/` (Dockerfiles, a staging `compose.hosted.yml`, an SQL bootstrap for roles, IAM and KMS policy files, a runbook), additions to `packages/core/src/config.ts` (`STUDIO_SURFACE` already exists from `mu1`; add `DATABASE_OWNER_URL`, KMS key ids, auth settings; parsed and validated, hosted refusing a missing one at startup), additions to `.env.example`, and a new `packages/db/src/bin/migrate-owner.ts`. Not yours: application code in other packages.

## Build

1. **Images**: web (Next.js standalone, copying `public` and `.next/static` as the docs say), worker, render worker (with chrome-headless-shell and FFmpeg). Non-root user, no `.env` baked in.
2. **Database roles**: an owner login used only by the migration job, and `studio_app` as a login that is not a superuser, has no `BYPASSRLS` and owns no table. The app refuses to start on hosted if `SELECT rolbypassrls, rolsuper` for its own role is true for either, or if it owns any table.
3. **Config**: `STUDIO_SURFACE=hosted` requires Postgres, S3, Temporal, both KMS key ids, the auth secret and URL, and mail settings; refuses `AGENT_MODE` keys from the server env except the managed key; refuses CLI provider settings.
4. **Keys**: KMS key policies where only the publisher's role can decrypt with the `account_token` key and only the agent runner's role with the `agent_key` key; no human principal has `kms:Decrypt`; a break-glass role exists and is alarmed.
5. **Staging**: `compose.hosted.yml` runs the three images with Postgres, MinIO, Temporal (fairness on) and a fake KMS, and a script creates two workspaces with the demo world in each.
6. **Runbook** in `deploy/README.md`: first deploy, migrations, rotating keys, restoring a backup, the backup retention the operator chooses.

## Tests

- Isolation on staging: signed in as a member of B, every page and API route returns nothing of A (a scripted crawl of every route with A's ids).
- The web and worker images refuse to start when the app role can bypass row security or owns a table.
- Config: each missing hosted setting fails startup with its name; a CLI provider setting on hosted fails startup.
- The images run with a read-only root filesystem except their data paths.
