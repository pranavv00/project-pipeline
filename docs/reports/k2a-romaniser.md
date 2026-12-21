Implemented the pure TypeScript Hinglish romaniser. **All 305 module tests pass, and `pnpm check` passed.**

### Fixture results

| Group | Caption matches |
|---|---:|
| Whisper-aligned words | 179/179 |
| Manually entered words | 45/45 |
| Embedded sentences | 20/20 |
| Misheard words | 1/31 |

All 1,090 scored word occurrences match exactly. All 255 JSON rows have passing regression tests.

**One fixture limitation:** The 31 misheard rows contain transcription errors that the Python reference explicitly excludes from scoring. Thirty differ from their intended captions. For example, `आभी` appears with conflicting targets `ab` and `abhi`. I preserved the reference readings and tested them separately. No Unicode or regex incompatibilities were found.

### Spelling rules

All 14 required spellings agree with the Python dictionaries. No disagreements found.

`canonicalHinglish()` handles every rejected variant. I chose `me` → `mein`, consistent with the reference dictionary. Roman corrections are opt-in, preserving English words during ordinary romanisation.

### Additional examples

| Input | Expected output | Reason |
|---|---|---|
| `Did he  call me?` | `Did he  call me?` | Preserve English and spacing |
| `मैं घर में हूँ।` | `main ghar mein hoon.` | Canonical Hindi spellings |
| `₹१,२००.५० + $3॥` | `₹1,200.50 + $3.` | Convert digits and danda |
| `रीना` | `reena` | Apply vowel rules |
| `एआई और GPT` | `AI aur GPT` | Preserve abbreviations |
| `""` | `""` | Empty input |
| `AIवाला` | `AIwala` | Preserve script boundaries |
| `main toh nhi jaata!` | `main toh nhi jaata!` | Preserve existing Roman text |

### Files changed

- `packages/core/src/hinglish/index.ts` — public `romanise()` and `canonicalHinglish()` functions.
- `packages/core/src/hinglish/dictionary.ts` — Hindi, loanword and Whisper dictionaries.
- `packages/core/src/hinglish/rules.ts` — transliteration and pronunciation rules.
- `packages/core/src/index.ts` — one export line.
- `packages/core/test/hinglish.test.ts` — fixture, sentence, spelling, additional and idempotence tests.
- `packages/core/test/fixtures/roman_tests.json` — unchanged, byte-for-byte verified.

No dependencies or schema changes.

### Verification

`pnpm exec vitest run packages/core/test/hinglish.test.ts`

```text
Test Files  1 passed (1)
Tests       305 passed (305)
```

`pnpm check` — run once.

```text
Test Files  112 passed (112)
Tests       2037 passed | 3 expected fail (2040)
== ci passed
```

Direct execution through the core package printed:

```text
AI ke khud ke paas job nahi hai abhi tak.
nahi nahi kya hoon
```

The original Python was read without execution. All changes remain uncommitted in the working tree.