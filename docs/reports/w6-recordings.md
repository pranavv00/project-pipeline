Recorded the complete demo slate. A fresh offline run uses **57 recordings, zero fallbacks**, and produces four editor-approved topics awaiting operator approval.

### Files added

| Path | Changes |
|---|---|
| `packages/agents/fixtures/agents/scout/` | 46 story-specific fit ratings and reasons, including low ratings for banned, sensitive and off-brand items. |
| `packages/agents/fixtures/agents/analyst/` | 10 original briefs covering both brand styles. |
| `packages/agents/fixtures/agents/editor_in_chief/demo-df882e37181b.json` | Four approvals and six rejections, each with an actionable reason. |
| `packages/workflows/test/demo-recordings.test.ts` | Offline regression test covering recording usage, approval counts, banned topics and copied wording. |

No contracts or schemas changed. All 58 files remain uncommitted.

### Run

```bash
DATABASE_URL= pnpm -s studio research --brand demo
```

The approved topics are:

1. India’s rules for app stores explained
2. Testing Hindi support in open speech models
3. India’s satellite internet launch and network coverage
4. TypeScript’s Content Mapper and the misplaced error underline

Add `--json` for the complete report, including rejected ideas and briefs.

### Verification

- Fresh CLI replay and fixed-time replay — all 57 calls used recordings.
- New regression test and existing research end-to-end tests — **12/12 passed**.
- `pnpm check` — lint and typecheck passed, **698/699 tests passed**.

**Remaining blocker:** `packages/agents/test/recordings.test.ts:42` requires the fixture directories to contain exactly the old sample files. Adding the requested recordings necessarily breaks that assertion. The test is outside my assigned files, so I left it unchanged. The lead needs to update its directory assertions to allow additional recordings.

The synthetic source headlines remain demo material. Their briefs identify facts and measurements that require verification before production.