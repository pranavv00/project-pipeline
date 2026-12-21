**Both findings fixed. `pnpm check` passed with 458 tests across 33 files.** All 18 verifier tests pass unchanged.

### Finding 2 — Storage

- DiskStore rejects symlinks at the root, intermediate directories and object files, including dangling links.
- Reads and writes use `O_NOFOLLOW` for the final file.
- Both stores reject drive prefixes, encoded traversal and control characters through `assertSafeKey`.
- Added direct key-validation tests and symlink tests covering every disk operation.

### Finding 10 — Speech

Fixed all eight reported cases, including versions, ISO dates, compound Indian scales, identifiers, mixed currencies, decimal amounts, punctuated pronunciation keys and oversized integers.

Added **31 reviewed headlines** across English, Hindi and Hinglish covering seconds, Hindi ordinals, negative amounts, fractions, attached units, year ranges, decimal percentages and Devanagari digits.

Additional bugs caught and fixed include interpreting the end of “powers” as `Rs` and treating the Hindi verb “था” as an ordinal suffix.

### Mutation proof

I deliberately broke each behaviour below, observed the corresponding new tests fail, and restored it.

| Mutation | Result |
|---|---|
| Disable Reels video codec check | Caught |
| Disable Reels audio codec check | Caught |
| Disable YouTube audio codec check | Caught |
| Remove long-form duration limit | Caught |
| Remove Shorts duration limit | Caught |
| Remove Reels size limit | Caught |
| Force loudness offset to zero | Caught |

### Verification and remaining limits

- Both verifier files are byte-identical to commit `95fb66a`. I used `git show` because the sandbox blocked the shared Git index lock.
- No database changes, network-dependent tests or commits.
- DiskStore checks directory components individually. Concurrent hostile replacement of an already-checked parent directory remains a filesystem race limitation.
- Speech uses heuristics for ambiguous identifiers, including bare strings of ten or more digits.

All changes are confined to `packages/media/` and `packages/storage/` and remain in the working tree for the lead.