Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted. `PUBLISH_MODE` stays `dry_run`; nothing in this unit calls a real Google or Meta endpoint.

Goal: Studio is offered to many creators on a desktop app and a hosted app, publishing through one reviewed Google project and one reviewed Meta app. Creators connect their own channels, see in plain words what they grant and why, can disconnect and delete, share the YouTube project quota fairly, and one workspace's connection, kill switch or quota can never act for another.

## Read

`docs/design/multi-user.md` (decision 6, with every policy link: read each page again yourself), `apps/dashboard/src/oauth.ts`, `packages/publisher/src/vault.ts` (consent and scopes), `settings.ts`, `budget.ts`, `packages/db/src/quota.ts`, `flags.ts`, the publish guard in `packages/workflows/src/publishing/`. Also https://developers.google.com/identity/protocols/oauth2/native-app and https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login. Cite each.

## Yours

`apps/dashboard/src/oauth.ts`, a new `apps/dashboard/src/broker/` (OAuth broker routes), a new `apps/dashboard/src/app/api/meta/data-deletion/route.ts`, the consent and scope parts of `vault.ts`, `packages/publisher/src/settings.ts`, `budget.ts`, `packages/db/src/quota.ts`, the guard's pause check in `packages/workflows/src/publishing/`, the Accounts screen files under `apps/dashboard/src/screens/`, a new migration `00NN_mu8_connections.sql`. Not yours: seal and open in `vault.ts` (`mu4`), `access.ts` (`mu3`).

## Build

1. **Two kill switches.** The guard refuses when the workspace's `publishing_paused` is not `false` or the service's is not `false`. A new workspace has no row, so it starts paused.
2. **OAuth broker.** Hosted routes `/broker/start` and `/broker/callback` for both providers, used by hosted and desktop. Desktop sends a one-time X25519 public key; the broker exchanges the code with our secret, seals the tokens to that key, returns them once, and keeps nothing (no row, no log). PKCE on Google. State is one-use and bound to the workspace and the browser. Check whether Instagram's `refresh_access_token` needs the app secret; if it does, add a broker refresh route on the same pattern.
3. **YouTube quota shares.** The `youtube_project` ledger stays service-wide and records the spending workspace. Each workspace gets a daily share of `videos.insert` calls and units (a setting, default from the plan). Desktop uploads lease from the hosted service before `videos.insert`; a refused lease moves the post to the next slot, as a quota error does today.
4. **Disclosure and control on Accounts**: per connection, the scopes in plain words and what Studio does with each, links to the YouTube Terms, Google's privacy policy, our privacy policy and Google's permissions page, a Disconnect button that revokes at the provider and deletes the sealed tokens, and Delete my data (calls `mu9`). Express consent before the first connection.
5. **Meta data deletion callback**: verifies `signed_request` with the app secret, starts deletion of that Instagram account's data in the workspace that holds it, returns `{ url, confirmation_code }`, and the status URL shows progress.
6. **The 30-day rules**: stored API data is refreshed or deleted after 30 days and authorisation re-checked every 30 days (extend the health check).

## Tests

- Isolation: B cannot start a connection into A, complete A's OAuth state, see A's connections, revoke A's tokens or spend from A's quota share; B's kill switch does not pause A, the service switch pauses both.
- Broker: the response opens only with the desktop's private key; nothing about the token is stored or logged (assert tables and captured logs).
- A workspace over its share moves its post to the next slot; another workspace still posts.
- Disconnect revokes (fake provider sees the revoke) and deletes the sealed tokens.
- Deletion callback with a bad signature is refused; a good one deletes only that account's data.
