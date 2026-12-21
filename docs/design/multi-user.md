# Studio for many creators: one core, two surfaces

Goal: other creators get Studio both as a desktop app and as a hosted web app, from the start, on one shared core (decision of 2026-12-21 in `PROGRESS.md`). This document makes the nine decisions that shape that core, gives the reason for each and the alternatives it rejects, and orders the work into units `mu1` to `mu11` that Astra workers can build side by side. It changes no code.

The facts below were checked on 2026-12-21. Each external fact cites its page. "Measured" marks something run on this machine. "Unverified" marks something no official page confirmed, and the unit that relies on it must check it first.

## The shape in one picture

```mermaid
flowchart TB
  subgraph Desktop["Desktop app (Electron, one person, one machine)"]
    Shell["Electron main: window, updater, keychain, PATH discovery"]
    Core1["Core process (utilityProcess): Next.js server + Temporal worker"]
    PG1[("PGlite in app data, one local workspace")]
    T1["Temporal dev server sidecar (SQLite file)"]
    Files1["Local folder: objects, brain notes, render cache"]
    CLIs["User's signed-in CLIs: claude, codex, agy, opencode..."]
    Shell --> Core1
    Core1 --> PG1
    Core1 --> T1
    Core1 --> Files1
    Core1 --> CLIs
  end

  subgraph Hosted["Hosted app (our servers, many workspaces)"]
    Web["Next.js standalone: sign-in, dashboard, upload URLs"]
    Workers["Temporal workers: studio queue (fairness key = workspace)"]
    Render["Render workers: render queue, autoscaled"]
    PG2[("Postgres + pgvector, row-level security per workspace")]
    TC["Temporal (one namespace)"]
    S3[("S3, prefix ws/<id>/")]
    KMS["KMS: two keys, account tokens and agent keys"]
    Broker["OAuth broker: Google and Meta apps, reviewed once"]
    Web --> PG2
    Workers --> PG2
    Render --> S3
    Workers --> TC
    Workers --> S3
    Workers --> KMS
    Web --> Broker
  end

  subgraph Shared["Shared core (packages/*), identical on both"]
    Tenancy["Tenancy: WorkspaceId, forWorkspace(db), RLS policies"]
    Authz["Authorisation: Principal + can(role, action)"]
    Keys["Key hierarchy: KEK -> per-workspace DEK -> sealed secret"]
    Pipeline["State machine, activities, orchestration, publisher, agents"]
  end

  Desktop -. "connect YouTube or Instagram" .-> Broker
  Core1 --- Shared
  Web --- Shared
  Workers --- Shared
```

What differs between the surfaces is a short list, and each item is decided once, in config, by a `Surface` value (`desktop` or `hosted`): how a person is identified, where the key-encryption key lives, which provider kinds may be built, where the database, files and Temporal live, and whether billing runs. Everything else (state machine, activities, review gate, publisher, quota ledger, agents) is the same code.

## Decision 1. Tenancy

**Decision.** One shared database schema. A `workspaces` table is the root. Every table that holds a creator's data gets `workspace_id uuid NOT NULL`, and Postgres row-level security enforces it. Users belong to workspaces through `memberships (workspace_id, user_id, role)` with role `owner`, `editor` or `viewer`. A workspace owns brands. Desktop has exactly one local workspace. Hosted has many.

How every query is scoped, with the smallest change to today's code:

- The app connects as a role `studio_app` that owns nothing and has no `BYPASSRLS`. Migrations run as the table owner. Every tenant table has `ENABLE` and `FORCE ROW LEVEL SECURITY` and one policy: `workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid`, used for both `USING` and `WITH CHECK`. Table owners and superusers bypass row security unless it is forced, and roles with `BYPASSRLS` always bypass it ([Postgres: row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)).
- `workspace_id` has the column default `nullif(current_setting('app.workspace_id', true), '')::uuid`. So the existing `INSERT` statements (about 120 in `packages/` and `apps/`, counted with grep) keep working unchanged and land in the bound workspace, and the policy's check refuses any row naming another.
- One function, `forWorkspace(db, workspaceId): Db`, returns a handle whose every `query` and `transaction` first runs `set_config('app.workspace_id', $1, true)` inside the same transaction. The setting ends with the transaction, so a pooled connection never carries one workspace's binding into another request ([Postgres: SET](https://www.postgresql.org/docs/current/sql-set.html)). Query functions in `packages/db/src/` keep taking a `Queryable` and do not change.
- An unbound handle sees no rows and can write none. Measured on PGlite 0.6.3 (Postgres 19.0) on this machine: as a non-superuser role with the policy above, an unbound read returned 0 rows, a read bound to workspace 1 returned only workspace 1's row, an insert naming workspace 2 was refused with "new row violates row-level security policy", and an update of workspace 2's rows changed 0 rows. The same run showed the trap the `nullif` avoids: after a transaction-local setting ends, `current_setting(..., true)` returns `''`, not `NULL`, and a bare `::uuid` cast then fails every query.
- Rows reached through a foreign key cannot cross workspaces. Referential-integrity checks bypass row security ([Postgres: row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)), so a row in workspace B could point at a brand id from workspace A. Every parent gets `UNIQUE (workspace_id, id)` and every foreign key between tenant tables becomes composite, `(workspace_id, x_id) REFERENCES parent (workspace_id, id)`. The illegal row then cannot exist.
- The two views, `delivery_holds` and `research_daily`, are recreated `WITH (security_invoker = true)`. By default a view applies its owner's row-security policies, which here would bypass them ([Postgres: CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html)).
- Work that must find due items across all workspaces (the publishing dispatch, the six-hourly health check, learning, schedule sync) does not get a bypass role. It calls `SECURITY DEFINER` functions that return only `(workspace_id, id)` pairs, then handles each item through `forWorkspace`. The bypass surface is a handful of reviewed SQL functions that return identifiers and nothing else.
- Existing trigger checks (`publication_owner`, `reviews_are_of_own_package`, the media digest check, lesson evidence) run as the invoker, so under row security they see only the bound workspace. A cross-workspace reference fails them closed.

Tables that stay outside tenancy, on an explicit list a test enforces: `schema_migrations`; `workspaces` (policy by membership); `memberships` (policy: your own rows, or rows of the bound workspace); `service_flags` (new: our global kill switch and the worker heartbeat); `research_windows` (rate windows of our own research keys); `styles` gains a nullable `workspace_id`, where `NULL` is a built-in style everyone can read and no one can write; `quota_ledger` rows for `youtube_project` stay service-wide (decision 6) with the spending workspace recorded beside them.

Unique keys that are global today and must become per workspace: `brands.slug`, `alerts` open `dedupe_key`, `topic_locks.topic_key`, `media_owners.digest`, `publications.idempotency_key`, `system_flags.key`. The cross-brand topic lock and "the same video never goes to two of our own channels" (rule 3) become rules inside a workspace: two creators may cover the same news. One key stays global on purpose: `accounts (platform, external_id)`, so one real channel cannot be connected to two workspaces. The error for that case says the channel is connected to another Studio workspace and names nothing else.

`system_flags` becomes per workspace. A workspace with no `publishing_paused` row reads as paused, because `publishingPaused` already fails closed. So a new workspace starts with publishing paused, and the OAuth state rows that `apps/dashboard/src/oauth.ts` keeps there become per workspace with no change to that file.

**Migrating today's data.** One migration creates the first workspace with a fixed id (`00000000-0000-4000-8000-000000000001`, named after the operator's install) and a membership for the local owner. Each tenant column is added `NOT NULL DEFAULT '<first id>'`, which fills every existing row in place, and the default is then switched to the session expression. Nothing is copied, so nothing can be lost. A test fills every table (the demo world), migrates, and compares row counts and a digest of every row except the new column, before and after. Desktop and the operator's own install keep running unchanged because `openDb` returns a handle bound to the local workspace when the surface is `desktop`. That is the desktop's target behaviour, not a bridge.

**Alternatives rejected.**

- Scope in code only, adding `workspace_id = $n` to every query. The operator's brief asks for enforcement in the database, and one forgotten clause leaks a tenant. The binding plus row security fails closed instead.
- A schema per workspace, or a database per workspace. Every migration would run N times, the cross-workspace sweeps become N queries, and a desktop-sized test suite cannot exercise it. The isolation it adds over forced row security is not worth that at this stage.
- A `BYPASSRLS` role for the sweeps. It would make the busiest code paths the unscoped ones. The `SECURITY DEFINER` identifier functions keep them scoped.

## Decision 2. Identity

**Decision.** One `Principal = { userId, workspaceId, role }` and one pure function `can(role, action): boolean` backed by a table of actions (`brand.edit`, `video.approve`, `publishing.pause`, `account.connect`, `secret.write`, `member.invite`, `workspace.delete`, and so on). Every server action and route asks `authorize(principal, action)` and then gets `forWorkspace(db, principal.workspaceId)`. Only the way a request becomes a principal differs by surface:

- **Hosted.** Better Auth for sign-in: email magic link and Google, with database sessions. Its organization plugin offers invitations and roles ([organization plugin](https://www.better-auth.com/docs/plugins/organization), [magic link](https://www.better-auth.com/docs/plugins/magic-link)). We use Better Auth for authentication only (users, sessions, linked sign-in accounts, verification tokens) and keep `workspaces`, `memberships` and `invitations` in our own tables, so the tenancy root does not depend on a library's schema. Invitations are a hashed one-use token with an email, a role and a 48-hour expiry. The active workspace is part of the session, and switching it re-checks membership.
- **Desktop.** The person at the machine is the owner of the local workspace. The shell sets a random per-launch cookie on its own window, so only that window is let in without a passphrase. Anything else that reaches the port, such as another browser or another device on the network, goes through today's host, origin and `DASHBOARD_PASSPHRASE` rules in `apps/dashboard/src/access.ts`, unchanged.

**Why Better Auth.** Auth.js now says it is part of Better Auth and receives security patches and urgent fixes only, and Better Auth is recommended for new projects ([announcement, 22 September 2025](https://better-auth.com/blog/authjs-joins-better-auth), [authjs.dev](https://authjs.dev/)). Writing our own session and magic-link code would add a security surface for no product gain.

**Rejected.** Using Better Auth's organization tables as the workspace root: it couples every tenant foreign key to an auth library's migrations. A separate code path for desktop authorisation: the `can` table must be one thing, or a role check will drift between surfaces.

## Decision 3. Secrets per workspace

**Decision.** A three-level key hierarchy, the same code on both surfaces:

1. A **key-encryption key (KEK)** per secret purpose: `account_token` and `agent_key`. Hosted: two AWS KMS keys. Desktop: two 32-byte keys created on first launch and kept with Electron `safeStorage`, which uses the Keychain on macOS and DPAPI on Windows ([safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)). On Linux, when `getSelectedStorageBackend()` returns `basic_text` the key would be effectively unprotected, so the app refuses to store secrets and says why. Development and tests keep `VAULT_KEY` from `.env`.
2. A **data key (DEK)** per workspace and purpose, in a new table `workspace_keys (workspace_id, purpose, version, wrapped_dek, created_at, retired_at)`. Hosted wraps it with KMS `GenerateDataKey` under an encryption context `{workspace_id, purpose}`. Decrypting with any other context fails with `InvalidCiphertextException`, and the context is written to CloudTrail on every use ([GenerateDataKey](https://docs.aws.amazon.com/kms/latest/APIReference/API_GenerateDataKey.html)).
3. Each **secret** is sealed with AES-256-GCM under its workspace's DEK, as the vault already does, with the additional data extended from the account id to `workspace_id | purpose | record id | dek version`. Moving a ciphertext to another row, purpose or workspace fails to open.

Who can open what: only the publisher process holds permission to decrypt with the `account_token` KMS key, and only the agent runner holds it for `agent_key`. An agent key can never open an account token, and rule 4 (agents never see account tokens) holds at the KMS level as well as in code.

**What "our operators cannot read them" can honestly mean.** The publisher has to post at a creator's slot while they sleep, so the service must be able to decrypt without the creator present. No design gives both. What we can promise and enforce: no human IAM principal has `kms:Decrypt` on either key; every decryption is logged in CloudTrail with the workspace in the context; a database dump or backup alone opens nothing; break-glass access is a separate, alarmed role. The privacy policy says exactly this.

**Rotation.** KMS rotates its key material without rewrapping ([AWS KMS key rotation](https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html)). DEKs rotate by adding a version. New seals use the newest version, and a `studio keys rotate` job re-seals every secret of a workspace and then retires the old version. Desktop KEK rotation rewraps the local DEKs. **Deleting a workspace destroys its DEKs**, so every token and key it had becomes unreadable at once, including copies in backups (decision 7).

**Rejected.** One global `VAULT_KEY` for all workspaces (one leak opens every creator). User-held keys or passphrase-derived keys (the worker could not publish unattended). A third-party secrets manager per workspace (cost and limits at thousands of tenants, with no isolation gain over per-workspace DEKs under KMS encryption context).

## Decision 4. Providers per surface

**Decision.** The provider layer from `pv1-agent-providers` stays one layer. The surface decides which kinds can be built at all:

| Kind | Desktop | Hosted |
| --- | --- | --- |
| Signed-in CLI (claude, codex, agy, opencode and the rest of the descriptor table) | Yes | **Never.** The CLI adapter is not registered in the hosted build, so no setting can turn it on. |
| User's own API key (Anthropic, OpenAI-compatible presets) | Yes, sealed under `agent_key` | Yes, sealed under `agent_key` |
| `studio` managed key (ours, metered to the workspace) | No | Optional, per plan |
| OpenAI-compatible with a custom base URL | Any, including `localhost` (Ollama, LM Studio) | Only `https`, and the resolved address must be public: no loopback, private, link-local or metadata ranges, checked at connect time after DNS resolution. Otherwise a base URL is a way to make our servers call our own network. |

A user's CLI sign-in never reaches our servers, because nothing on the hosted side can run a CLI. The reviewer still runs on a different model family from the writer and the packager on both surfaces. On hosted, a workspace with no key of its own and no managed plan cannot run agents, and it says so before the first run rather than during it.

**Rejected.** Letting a desktop app relay hosted jobs to its local CLIs. It would blur which machine ran an agent, put a user's subscription behind our service and against its terms, and make hosted runs depend on someone's laptop being awake.

## Decision 5. Storage, rendering and work queues

| | Desktop | Hosted |
| --- | --- | --- |
| Database | PGlite in the app data folder, opened by the one core process | Postgres with pgvector, managed |
| Files | `DiskStore` in the app data folder | S3, one bucket, every key under `ws/<workspace_id>/` |
| Brain notes | App data folder `brain/` | The object store under `ws/<id>/brain/` |
| Workflows | Temporal dev server sidecar with `--db-filename` | Temporal, one namespace |
| Render | In the core process, as today | Separate `render` task queue on autoscaled render workers |

**One process owns PGlite on desktop.** PGlite has a single exclusive connection ([PGlite docs](https://pglite.dev/docs/)), and Studio already refuses a second opener. So the desktop core process runs the Next.js server and the Temporal worker together and holds the one handle. The CLI, when the app is open, talks to it through `pglite-socket`, which multiplexes connections over the Postgres wire protocol ([pglite-socket](https://pglite.dev/docs/pglite-socket)). PGlite is the only embedded option confirmed to load pgvector ([PGlite extensions](https://pglite.dev/extensions/)). `embedded-postgres` runs real Postgres binaries, but its README says nothing about pgvector ([embedded-postgres](https://github.com/leinelissen/embedded-postgres)).

**Temporal on desktop.** Live publishing runs only in the Temporal worker today: the publishing workflow sleeps until the slot, and `run-day` refuses live mode. Rewriting that in-process would give the product two orchestration paths. So desktop bundles the Temporal CLI and runs `temporal server start-dev --db-filename <app data>/temporal.db` on loopback, which keeps workflow state across restarts ([Temporal CLI server](https://docs.temporal.io/cli/server)). Temporal states that the dev server "is not intended for production use". The risk for one person on one machine is upgrades and support, not scale. The desktop unit must prove that state survives an app restart and an app update. If that fails, the fallback is a database-driven local scheduler, and that is the lead's call.

**Temporal on hosted.** One namespace, not one per workspace. Temporal ranks a single task queue with fairness keys first among multi-tenant patterns, and describes a namespace per tenant as practical only below about 50 tenants ([multi-tenant patterns](https://docs.temporal.io/production-deployment/multi-tenant-patterns)). Every workflow and activity input carries `workspaceId`. Every workflow id and schedule id starts with `ws:<id>:`. Tasks carry fairness key `workspaceId`, so one busy workspace cannot starve the rest. Fairness is a paid namespace feature in Temporal Cloud and needs `matching.enableFairness=true` self-hosted ([priority and fairness](https://docs.temporal.io/develop/task-queue-priority-fairness)). Fairness is probabilistic, so hard caps sit in our database: a per-workspace concurrency lease for renders and agent runs, checked before an activity starts.

**Footage uploads.** The browser uploads straight to S3 with a presigned POST whose policy fixes the key under `ws/<id>/uploads/` and limits the size with `content-length-range`. Large files use multipart, with 5 MiB to 5 GiB per part and at most 10,000 parts ([S3 limits](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)). Our server issues the URL only after the ownership declaration and the storage quota check. The S3 POST policy page did not return its text when fetched, so the uploads unit reads it before coding against it ([POST policy](https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-HTTPPOST.html)). Desktop footage stays a local file, as today.

**Rejected.** Remotion Lambda for hosted renders: a second renderer configuration and a second set of limits, where the existing worker already renders and resumes per scene. A Temporal namespace per workspace: see above.

## Decision 6. Publishing to other people's channels

**One Google project and one Meta app, both reviewed, serve both surfaces.** Each creator connecting their own Google project or Meta app is not workable: Advanced Access on Meta needs App Review and Business Verification per app ([Meta business verification](https://developers.facebook.com/docs/development/release/business-verification)). The operator's own install keeps the option of its own OAuth client, as today.

**Desktop connects through an OAuth broker on the hosted service.** The Instagram short-lived to long-lived token exchange includes the app secret and "must be made in server-side code" ([Instagram business login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login)). A desktop app cannot keep a secret ([Google OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app)). So the desktop app opens the consent page in the browser with a broker redirect URI. Before that, it creates a one-time X25519 key pair and sends the public half with the request. The broker exchanges the code, seals the tokens to that public key, hands them back once, and stores nothing. The desktop seals them again under its local `account_token` key. Refresh runs on the desktop for Google. For Instagram, whether `refresh_access_token` needs the secret is unverified, so the broker exposes refresh too and the publishing unit checks which one is needed.

**What Google requires.**

- Verification. An unverified app is capped at 100 new users over the project's lifetime, and the cap cannot be reset ([unverified apps](https://support.google.com/cloud/answer/15549945)). Sensitive-scope verification takes "up to 10 days" and needs a demo video ([sensitive scopes](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification)). Restricted scopes need a CASA security assessment taking several weeks, renewed yearly ([restricted scopes](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification)). Whether `youtube.upload` and `youtube.force-ssl` are sensitive or restricted is not stated on the scopes page. The operator reads the label in the Cloud Console consent screen before filing.
- Quota. The project's quota is shared by every user of it. The current default is 100 `videos.insert` calls a day in their own bucket, plus 10,000 units for everything else. `videos.update` and `thumbnails.set` cost 50 each ([quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)). One creator posting one video a day uses one upload, one thumbnail (50) and one visibility update (50). So the default supports roughly 100 creator-videos a day, and even fewer once health checks and metrics take their share. A quota extension needs the compliance audit first ([audits](https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits)). The `youtube_project` ledger stays service-wide, each spend records its workspace, and each workspace gets a daily share. Desktop uploads lease units from the hosted service before calling `videos.insert`, because a desktop app shares our project's quota. Whether a per-user quota limit can be set in the Cloud Console is unverified.
- Private-until-audited no longer applies. Since 2 November 2026, uploads from unverified projects are not forced private, and an unset `privacyStatus` defaults to public ([revision history](https://developers.google.com/youtube/v3/revision_history)). Studio already sets visibility explicitly at the slot, so this is not a behaviour change for us.
- What the product must show ([developer policies](https://developers.google.com/youtube/terms/developer-policies)): a link to the YouTube Terms of Service and a statement that users are bound by them (III.A.1); a privacy policy that links Google's privacy policy and says what is collected and shared (III.A.2); how to revoke at https://security.google.com/settings/security/permissions (A.2.h); a revoke button inside Studio (D.2.c.i); express consent before acting for the user (E.3.d). Data rules: delete authorised data within 7 days of an in-app revoke and within 30 days of a revoke in Google's settings (D.2.c); refresh or delete stored API data after 30 days, and re-check authorisation every 30 days (E.4); finish deletion requests within 7 days (E.4.g). Google's Limited Use rules apply on top ([user data policy](https://developers.google.com/terms/api-services-user-data-policy)).

**What Meta requires.** Instagram Login (`instagram_business_basic`, `instagram_business_content_publish`), professional accounts only. Advanced Access for users without an app role needs App Review and Business Verification ([Instagram platform overview](https://developers.facebook.com/docs/instagram-platform/overview)). A data deletion callback is required: an HTTPS endpoint that verifies the `signed_request` and returns a status URL and confirmation code ([data deletion callback](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback)). The publishing limit is per account: 100 API posts in a moving 24 hours, though the same page says 50 in its carousel section ([content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing)). Studio posts one a day, so either figure is far away. Media must be on a public server when it is published, so hosted serves it from S3 through a short-lived signed URL. Desktop posts to Instagram need a public URL too, so a desktop Instagram post uploads its media through the hosted service for the minutes of the post. That is a dependency the creator is told about when they connect.

**What to file and when.** Before the first outside creator: Google verification with a demo video, Meta Business Verification, then App Review with a screencast. Before passing about 100 videos a day across creators: the YouTube compliance audit with a quota extension. The Accounts screen shows, per connection: the scopes requested in plain words, what Studio does with each, links to the terms and privacy policy, Disconnect (which revokes at the provider and deletes the tokens), and Delete my data.

## Decision 7. Safety and law

- **Original content (rule 1) for uploads.** Keep the ownership declaration, and record it as a row: who declared, when, from which IP, and the file's SHA-256. Add a refusal list of digests from upheld takedown notices, a report-abuse address on every page, and a takedown process that holds the workspace's publishing while a notice is reviewed. The reviewer's originality check still runs. A declaration is not proof, and the process says so.
- **Abuse limits.** New workspaces start with publishing paused (decision 1) and every brand on `approve_all`, as today. Per-workspace caps on brands, uploads per day, storage, renders running at once and agent spend come from the plan (decision 8). Live publishing on hosted needs a verified email. Sign-in and invitation endpoints are rate limited.
- **Deleting a user's data.** "Delete workspace" is an idempotent workflow. It revokes provider tokens, destroys the workspace's DEKs (crypto-shredding: sealed secrets in backups become unreadable), deletes `ws/<id>/` from storage, deletes rows in dependency order, terminates and forgets the workspace's Temporal workflows, and keeps only an audit row with no personal data. It must finish within 7 days to meet YouTube E.4.g. Backups age out on a fixed retention, which the privacy policy states.
- **India's DPDP Act 2023 and Rules 2025.** The official MeitY pages refused automated fetches, so everything in this bullet comes from secondary sources and is **unverified until a lawyer reads the Gazette text**. The Rules were reportedly notified in November 2025, and the core duties of a data fiduciary reportedly apply from about 13 May 2027 ([summary of the Rules](https://en.wikipedia.org/wiki/Digital_Personal_Data_Protection_Rules,_2025)). What we build in any case, because it is good practice and cheap now: a notice at sign-up in plain language listing what is collected and why; recorded consent with a way to withdraw it; export and erasure on request; a named grievance contact; sign-up limited to adults (18+), since processing children's data needs verifiable parental consent; breach runbooks that tell affected people without delay and report to the Data Protection Board (reportedly within 72 hours).
- **Needs a lawyer:** the DPDP obligations and dates above; whether the hosted service is an intermediary under India's IT Rules 2021 and needs a grievance officer and takedown timelines; the terms of service and privacy policy (Google requires the privacy policy, Meta needs it for review); responsibility for what creators publish; the takedown policy; transfers of data outside India; GST and invoicing for subscriptions.

## Decision 8. Billing (hosted only)

**What is metered:** render minutes (output seconds rendered, by aspect); agent tokens on the managed `studio` provider only, by model; storage in GB-days; footage uploaded in GB. A user's own keys and CLIs are not metered by us.

**Where it plugs in.** One append-only `usage_events (workspace_id, kind, quantity, ref, at)` table with `UNIQUE (workspace_id, kind, ref)`, so a retried activity records once, the same way `quota_ledger` works today. It is written at render completion, after each managed agent call, and by a nightly storage sweep. An `entitlements` read (plan limits) is checked before work starts, by the same lease that enforces concurrency (decision 5). Over the limit, the work waits with a reason the creator can see. It is not silently dropped. A `BillingProvider` interface pushes usage and receives plan changes, with a fake for tests. Desktop has no billing code path.

**Open, for the operator:** the provider (Stripe, Razorpay, or Paddle as merchant of record), the plans and their prices, whether there is a free tier, the price per managed-agent token, and whether the desktop app is paid.

## Decision 9. The desktop shell

**Electron, not Tauri.** Studio's core is Node: the Next.js server, the Temporal TypeScript worker, PGlite, Remotion and FFmpeg. Electron ships Node, and `utilityProcess.fork` runs a Node child with a message port to the main process ([utilityProcess](https://www.electronjs.org/docs/latest/api/utility-process)). Tauri would need Node bundled as a separately compiled sidecar binary ([Tauri Node sidecar](https://v2.tauri.app/learn/sidecar-nodejs/)), so it would not save the Node runtime, and it would add Rust to the stack. T3 Code, the model the operator named, is an Electron app (electron 44, electron-builder, electron-updater) that bundles its server ([T3 Code](https://flaviocopes.com/t3-code), [desktop package](https://github.com/pingdotgg/t3code/blob/main/apps/desktop/package.json)).

**How it starts.** The main process (1) reads the login shell's environment once with `shell-env`, because macOS GUI apps do not inherit the PATH from dotfiles, which is how the user's CLIs are found ([shell-env](https://github.com/sindresorhus/shell-env), [fix-path](https://github.com/sindresorhus/fix-path)); (2) unlocks the KEKs from `safeStorage`; (3) starts the Temporal dev server sidecar on a free loopback port; (4) forks the core process with `utilityProcess` (Next.js standalone `server.js` with `PORT` and `HOSTNAME=127.0.0.1` ([Next.js output](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)), plus the worker), passing only the variables each part needs; (5) waits for a health check, sets the per-launch cookie, and opens the window. On quit it drains the worker, then stops the sidecar. The CLI provider `doctor` from `pv1` runs on first launch, and its result becomes the first-run screen.

**Updates.** `electron-updater` with signed builds on GitHub Releases, or a static bucket. The built-in `autoUpdater` and update.electronjs.org need a public repository and only cover macOS and Windows ([Electron updates](https://www.electronjs.org/docs/latest/tutorial/updates)).

**Signing.** macOS needs a paid Apple Developer Program membership, a Developer ID certificate, a hardened runtime and notarisation. `safeStorage` and the updater depend on a consistent signature ([code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)). Windows needs either Azure Artifact Signing (formerly Trusted Signing, available in some countries) or an EV certificate on hardware or cloud signing ([code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)). Linux ships as an AppImage, unsigned, with the `basic_text` refusal from decision 3.

**Size.** Electron, a headless Chromium for Remotion, FFmpeg and the Temporal CLI. The whisper model downloads on first use of footage mode. Builds are per platform and architecture.

## Order of work

Each unit owns files no other unit owns. The briefs are `docs/briefs/mu1-*.md` to `mu11-*.md`.

| Wave | Unit | Builds | Needs |
| --- | --- | --- | --- |
| 0 | `mu1-tenancy` | Workspaces, memberships, `workspace_id` and row security on every table, composite foreign keys, `forWorkspace`, the migration of today's data, the table-coverage test | nothing |
| 0 | `mu10-desktop-shell` | `apps/desktop`: Electron, core process, Temporal sidecar, PATH, keychain, updates, signing config | nothing (talks to the core through env and HTTP) |
| 1 | `mu2-scoped-jobs` | `workspaceId` in every workflow and activity, scoped runtime, prefixed ids, the due-work functions, `service_flags` | mu1 |
| 1 | `mu3-identity` | Principal, `can`, Better Auth on hosted, local owner on desktop, invitations, members screen | mu1 |
| 1 | `mu4-keys` | KEK providers, per-workspace DEKs, sealing with the new additional data, rotation, shredding | mu1 |
| 1 | `mu6-storage` | Prefixed object store, brain notes in the store, presigned uploads with limits | mu1 |
| 2 | `mu5-provider-surfaces` | Kinds per surface, base URL guard, managed provider with metering hook | pv1 merged, mu4 |
| 2 | `mu7-capacity-and-billing` | Leases, fairness keys, render queue, usage events, entitlements, billing interface | mu2 |
| 2 | `mu8-publishing-for-creators` | OAuth broker, quota shares and leases, consent screens, revoke, Meta deletion callback, per-workspace kill switch in the guard | mu2, mu3, mu4 |
| 2 | `mu9-data-rights` | Delete and export workspace, retention, consent records, upload declarations, abuse limits | mu2, mu4, mu6 |
| 2 | `mu11-hosted-deploy` | Standalone build, images, roles, migrations as owner, KMS and S3 wiring, staging | mu1, mu3 |

Every unit ends in tests that prove isolation between two workspaces for what it owns: rows (mu1), jobs (mu2), requests (mu3), secrets (mu4), provider settings (mu5), files (mu6), leases and usage (mu7), connections and quota (mu8), deletion (mu9). `mu1` adds `createTwoWorkspaces()` to `packages/db/src/testing.ts` for the others to use.

**Migration numbers.** Other workers add migrations at the same time (footage, providers). Each unit writes its migration as `00NN_mu<k>_<name>.sql` with the next free number in its worktree, and the lead renumbers at merge. Nothing has shipped to another machine, so renaming an unapplied migration is safe. After `mu1` lands, its coverage test fails any new table without `workspace_id` and row security, including tables from other workers' branches. That is intended.

## What only the operator can do or decide

- Register a company, or decide to apply as an individual. Meta Business Verification needs a registered business, and Google verification needs a verified domain and a public privacy policy.
- Buy the product domain, and set up email that can send sign-in links from it.
- Choose the hosting provider and region (AWS is assumed here for KMS and S3), and open the accounts in the company's name.
- File Google OAuth verification for the YouTube scopes, with a demo video. Read the sensitive or restricted label of `youtube.upload` and `youtube.force-ssl` in the Cloud Console first, because a restricted label also means a paid CASA assessment.
- File the YouTube API compliance audit and quota extension before outside creators together pass about 100 uploads a day.
- File Meta Business Verification and App Review for `instagram_business_basic` and `instagram_business_content_publish`, with a screencast. Set the data deletion callback URL in the App Dashboard.
- Pay for and hold the Apple Developer Program membership and the Windows signing identity (Azure Artifact Signing, if the company's country qualifies, or an EV certificate).
- Pick the billing provider, the plans, the prices, any free tier, the price of managed agent use, and whether the desktop app costs money.
- Decide whether the hosted service offers our own agent keys at launch, and which models.
- Have a lawyer review: DPDP Act and Rules duties and dates, the IT Rules 2021 intermediary question, the terms of service, the privacy policy, the takedown policy, cross-border data transfer, and tax on subscriptions.
- Name a grievance contact and a security contact, and decide the backup retention period that the privacy policy will state.
- Decide whether Temporal Cloud (fairness is paid there) or self-hosted Temporal runs the hosted service.
