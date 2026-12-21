import { describe, expect, it } from "vitest";
import {
  buildEditPlan,
  captionSpelling,
  CutList,
  CutMs,
  EditPlan,
  redact,
  SourceMs,
  TranscriptWord,
} from "../src";
import { spokenNumbers } from "../src/meaning/numbers";
import { fixture } from "./meaning/fixture";

const word = (i: number, roman: string, heard = roman): TranscriptWord =>
  TranscriptWord.parse({
    roman,
    heard,
    language: "en",
    sourceStartMs: SourceMs.parse(i * 400),
    sourceEndMs: SourceMs.parse(i * 400 + 300),
    cutStartMs: CutMs.parse(i * 400),
    cutEndMs: CutMs.parse(i * 400 + 300),
    confidence: 0.99,
  });

const words = (list: string[]) => list.map((w, i) => word(i, w));

describe("verify4 core: spoken numbers, redaction, and Hinglish/Hindi spelling", () => {
  // BUG: spokenNumbers() puts the `point`/`dashamlav` decimal parser inside the `else` branch
  // of `if (!literal && n >= 100)` (packages/core/src/meaning/numbers.ts:116-153), so scale words
  // like "five hundred point five" split into 500 and 5 instead of 500.5.
  it.fails("parses decimals after scale words (five hundred point five -> 500.5)", () => {
    const found = spokenNumbers(words(["five", "hundred", "point", "five"]), 0);
    expect(found.map((n) => n.value)).toEqual([500.5]);
  });

  // BUG: clean() strips trailing commas before decimal-digit parsing (numbers.ts:88-91,142-146),
  // so "5 point 2, 3" merges 3 into the fraction (5.23) instead of stopping at the comma.
  it.fails("stops a spoken decimal at a comma (5 point 2, 3 -> 5.2 and 3)", () => {
    const found = spokenNumbers(words(["5", "point", "2,", "3"]), 0);
    expect(found.map((n) => n.value)).toEqual([5.2, 3]);
  });

  // BUG: Number("") evaluates to 0 when clean(",") returns "", so "5 point ," swallows the comma
  // as a .0 fraction (numbers.ts:142-146), extending the number span across punctuation.
  it.fails(
    "does not swallow standalone punctuation after point into the spoken number span",
    () => {
      const found = spokenNumbers(words(["5", "point", ","]), 0);
      expect(found).toHaveLength(1);
      expect(found[0]!.words.last).toBe(0);
    },
  );

  // BUG: tokens[i + 1] === "point" is blocked by the leading "ek" guard (numbers.ts:132-139),
  // dropping the integer part of "ek point five".
  it.fails("parses ek point five as 1.5", () => {
    const found = spokenNumbers(words(["ek", "point", "five"]), 0);
    expect(found.map((n) => n.value)).toEqual([1.5]);
  });

  // BUG: madeOfSpoken() uses wordsOf() and Math.abs(value) (packages/core/src/footage.ts:817-821),
  // stripping the negative sign so a SpokenNumber with value -50 and unsigned display "50" passes.
  it.fails(
    "rejects an EditPlan SpokenNumber whose display drops the minus sign from a negative value",
    () => {
      const built = buildEditPlan(fixture("minus 50 percent drop."));
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const plan = structuredClone(built.plan);
      const beat = plan.beats.find((b) => b.numbers.length > 0)!;
      expect(beat).toBeDefined();
      expect(EditPlan.safeParse(plan).success).toBe(true);
      beat.numbers[0] = {
        ...beat.numbers[0]!,
        value: -50,
        display: "50",
      };
      expect(EditPlan.safeParse(plan).success).toBe(false);
    },
  );

  // BUG: redact() (packages/core/src/log.ts:12-35) has no Telegram bot-token pattern, so
  // Telegram URLs and error strings leak the bot token in logs, alerts, agent_runs and notes.
  it.fails("redacts Telegram bot tokens", () => {
    const token = "123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890";
    expect(redact(`https://api.telegram.org/bot${token}/sendMessage`)).not.toContain(
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890",
    );
  });

  // BUG: redact() (packages/core/src/log.ts:12-35) does not match collector burner cookie names
  // `ct0` or `li_at` used in collectors/worker.py and collectors/browser/sitecustomize.py.
  it.fails("redacts collector burner cookies ct0 and li_at", () => {
    const text = "Cookie: ct0=secretct0cookieval; li_at=AQEDARsecretlinkedincookie";
    const cleaned = String(redact(text));
    expect(cleaned).not.toContain("secretct0cookieval");
    expect(cleaned).not.toContain("AQEDARsecretlinkedincookie");
  });

  // BUG: captionSpelling() (packages/core/src/captions/index.ts:10-15) only spares English
  // "he"/"me" when language === "hinglish", rewriting them to "hai"/"mein" in language === "hi".
  it.fails("preserves English pronouns he and me in Hindi captions", () => {
    expect(captionSpelling("he", "hi")).toBe("he");
    expect(captionSpelling("me", "hi")).toBe("me");
  });

  it("keeps Devanagari digits out of TranscriptWord and rejects overlapping CutList ranges", () => {
    expect(
      TranscriptWord.safeParse({
        roman: "५०",
        heard: "५०",
        sourceStartMs: 0,
        sourceEndMs: 200,
        cutStartMs: 0,
        cutEndMs: 200,
        confidence: 0.9,
      }).success,
    ).toBe(false);
    expect(
      CutList.safeParse({
        schemaVersion: 1,
        sourceSha256: "a".repeat(64),
        sourceDurationMs: 2000,
        cutDurationMs: 2000,
        settings: { silenceDb: -35, minSilenceMs: 400, padMs: 60, joinFadeMs: 12 },
        kept: [
          { sourceStartMs: 0, sourceEndMs: 1200, cutStartMs: 0 },
          { sourceStartMs: 1000, sourceEndMs: 2000, cutStartMs: 1000 },
        ],
        removed: [],
        verified: null,
      }).success,
    ).toBe(false);
  });
});
