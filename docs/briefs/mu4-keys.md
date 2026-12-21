Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a desktop app and a hosted app. Each workspace's account tokens and agent API keys must be sealed so that one workspace's key cannot open another's, an agent key can never open an account token, a database dump opens nothing, and deleting a workspace makes its secrets unreadable everywhere, backups included.

## Read

`docs/design/multi-user.md` (decision 3), `packages/publisher/src/vault.ts` and `settings.ts`, `docs/guide/going-live.md` (token keys and rotation), and `pv1-agent-providers`'s sealing of agent keys once merged. AWS: https://docs.aws.amazon.com/kms/latest/APIReference/API_GenerateDataKey.html, https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html. Node: https://nodejs.org/api/crypto.html#class-cipheriv. Cite them in comments.

## Yours

A new package `packages/keys/` (key providers, data keys, seal and open), a new migration `00NN_mu4_workspace_keys.sql`, the seal and open functions inside `packages/publisher/src/vault.ts` (route them through `packages/keys`; leave consent and the OAuth flow alone), a new CLI command `apps/cli/src/commands/keys.ts`, and their tests. Not yours: the rest of `vault.ts`, `packages/agents` (after `pv1` merges, change only the one call that seals or opens an agent key).

## Build

1. **KEK providers**, one interface, chosen by config: `env` (today's `VAULT_KEY` and `VAULT_PREVIOUS_KEYS`, for development and tests), `file` (desktop: raw key bytes handed in by the shell, which keeps them in `safeStorage`), `aws-kms` (hosted, one key id per purpose). Purposes are a closed type: `account_token`, `agent_key`.
2. **Data keys.** Table `workspace_keys (workspace_id, purpose, version, wrapped_dek, created_at, retired_at)` under row security. Created on first use. On `aws-kms`, wrapped with encryption context `{ workspace_id, purpose }`. Cache unwrapped keys in memory for a short time only.
3. **Seal and open.** AES-256-GCM, with additional data `workspace_id|purpose|record_id|version`. Existing account tokens migrate on first open: an envelope without a version is opened with the old scheme and re-sealed. Nothing needs reconnecting.
4. **Rotation and shredding.** `pnpm studio keys rotate [--workspace <id>]` adds a DEK version, re-seals every secret of that purpose, then retires the old one; rerunning it converges. `shredWorkspaceKeys(workspaceId)` deletes the data keys (mu9 calls it). `pnpm studio keys status` prints versions and counts, never a key.
5. **Who can open what.** The publisher builds `keys` only for `account_token`; the agent runner only for `agent_key`. Construction of the other purpose from either place is a type error, and on `aws-kms` it is also an IAM refusal (write the policy JSON in `packages/keys/iam/` for `mu11`).

## Tests

- Isolation: a token sealed in A, with its ciphertext copied into a row of B, does not open in B; the same ciphertext moved to another record in A does not open; an `agent_key` handle cannot open an `account_token`.
- B's handle cannot read A's `workspace_keys` rows.
- After `shredWorkspaceKeys(A)`, A's secrets fail to open with a typed error, and B's still open.
- Rotation: after `keys rotate`, every secret opens, all carry the new version, and a second run changes nothing.
- A legacy envelope from today's vault opens and comes back re-sealed.
- `aws-kms` provider against a fake KMS that enforces the encryption context exactly.
- No key, token or DEK in any log line or error message (assert on captured logs).
