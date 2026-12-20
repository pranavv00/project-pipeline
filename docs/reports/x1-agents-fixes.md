All six assigned findings are fixed. **`pnpm check` passed, and `pnpm test:pg` passed twice consecutively**, with 421 tests across 32 files.

### Findings

| Finding | Fix |
|---|---|
| 3. Budget race | Transaction-scoped Postgres advisory locks serialize budget checks through the usage write for each video and brand. |
| 4. Agent environment | Only `PATH` and `ANTHROPIC_API_KEY` are inherited. Operator configuration paths, alternate credentials and proxy settings are excluded. |
| 5. Editor rules | Foreign candidate IDs are dropped. Keyword aliases catch both reported paraphrases, with the limits of keyword matching documented in code. |
| 6. Data blocks | Unicode normalization and delimiter escaping prevent disguised closing tags. |
| 8. Zero vectors | Exact duplicate headlines are folded. Candidates without usable embeddings remain pending for a later poll. |
| 9. Scene props | `line_chart` now uses `z.strictObject`, preserving every existing prop. |

### Verification

The concurrency tests synchronized ten distinct Postgres connections before checking each budget. Exactly one agent call started and nine were refused and logged. Removing the locks allowed all ten to start.

I also deliberately broke and restored the following behaviors. Each corresponding new test failed as intended.

- Cache-read and cache-creation token accounting
- Summary copy detection
- Beat copy detection
- Duplicate editor IDs
- Unknown editor IDs
- Unsafe fixture-key rejection
- Instagram's prohibition on direct HTTP calls

Additional tests cover stale polls, unrelated zero vectors, mixed tag disguises and environment filtering.

Both verifier files are byte-for-byte identical to commit `95fb66a`. I extracted them with `git show` because the sandbox blocked Git's shared index lock. No assertions were changed.

### Remaining considerations

The budget lock holds a database connection throughout an agent attempt. This guarantees serialization at the cost of concurrency within the same budget scope. Keyword matching remains a conservative lexical safeguard with limited vocabulary.

An initial Postgres teardown error was addressed by isolating the race-test connection pool. Both subsequent full Postgres runs passed cleanly.

All changes are uncommitted in the working tree. No files outside the assigned scope were modified.