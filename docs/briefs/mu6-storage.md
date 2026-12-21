Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

Several workers run at once. While you iterate, run only the test files you touch, and run the full `pnpm check` once, at the end, plus `pnpm test:stack`. You cannot commit from your sandbox; leave changes uncommitted.

Goal: Studio is offered to many creators on a desktop app and a hosted app. Every file a creator owns (renders, covers, uploads, brain notes) must live under their workspace, so no code path can read or write another workspace's files, and hosted creators can upload footage straight to storage within a size and quota limit.

## Read

`docs/design/multi-user.md` (decision 5), `packages/storage/src/index.ts`, `packages/workflows/src/learning/brain.ts` and the learning activities that write notes, `DEFAULT_BRAIN_DIR` in `packages/agents`, `docs/guide/data.md`, `docs/guide/footage.md`. AWS: https://docs.aws.amazon.com/AmazonS3/latest/API/sigv4-HTTPPOST.html, https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html, multipart upload. Check MinIO's support for POST policies before relying on it in `pnpm test:stack`. Cite each.

## Yours

`packages/storage/src/` (new files plus additions to `index.ts`), `packages/workflows/src/learning/brain.ts`, a new `NoteStore` in `packages/storage/src/notes.ts`, a new upload route `apps/dashboard/src/app/api/uploads/route.ts`, a new migration `00NN_mu6_uploads.sql` (an `uploads` table: workspace, key, declared size, digest, declaration id, state). Not yours: the footage intake logic in `packages/media`, `runtime.ts` files (`mu2` wires your store into the scoped runtime through its seam).

## Build

1. **`workspaceStore(store, workspaceId)`** returns an `ObjectStore` that prefixes every key with `ws/<id>/` and refuses any key that would escape it (`..`, absolute, encoded separators), building on `assertSafeKey`. Signed URLs it returns are for prefixed keys only. Existing desktop objects stay where they are: on desktop the local workspace's prefix maps to today's layout, so nothing moves.
2. **Brain notes** go through `NoteStore`: the folder on desktop as today, the workspace's store prefix on hosted. The learning code calls `NoteStore` and stops building file paths.
3. **Uploads (hosted).** `POST /api/uploads` with the ownership declaration and the file's size: checks the role (`mu3`'s `authorize`), the workspace's storage quota (interface from `mu7`, stub allows), and the plan's single-file limit; then returns a presigned POST whose policy fixes the exact key under `ws/<id>/uploads/` and `content-length-range`, or a multipart plan above 100 MB. Completion records the digest and hands the key to footage intake.
4. **Storage usage**: `storageBytes(workspaceId)` for `mu7`'s nightly sweep.

## Tests

- Isolation: B's store cannot read, list, overwrite, delete or sign a URL for any of A's keys, including through `..`, `%2e%2e`, absolute keys and keys that start with A's prefix text.
- B's notes never appear in A's brain and the reverse.
- An upload above the limit is refused by the policy (S3 or MinIO returns an error), and a key outside the fixed one is refused.
- An expired upload URL is refused.
- Existing desktop data is found at its old place with no migration.
