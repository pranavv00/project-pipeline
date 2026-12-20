import { describe, expect, it } from "vitest";
import { detectSensitive } from "../src/sensitive";
import { copiesWording, longestSharedRun } from "../src/text";

describe("detectSensitive coverage across English, Hindi and Hinglish", () => {
  it.each([
    // Categories & languages previously untested by sensitive-text.test.ts
    ["Purane shehar me danga bhadak gaya", "communal"],
    ["Sampradayik tanav ke baad internet band", "communal"],
    ["Aane wale chunav se pehle bada ailaan", "election"],
    ["Matdan kendra par lambi katar", "election"],
    ["सर्दियों के लिए असरदार घरेलू नुस्खा", "health_advice"],
    ["तेज वजन घटाने का सबसे आसान इलाज", "health_advice"],
    ["निवेश सलाह: आज ही यह शेयर खरीदें", "money_advice"],
    ["एक महीने में पैसा डबल करने का दावा", "money_advice"],
    ["Paisa double karne ki scheme", "money_advice"],
    ["Share tip jo aapko ameer bana degi", "money_advice"],
    ["Nivesh salah: kaun sa stock lein", "money_advice"],
  ])("flags %j as %s", (text, category) => {
    expect(detectSensitive(text)).toContain(category);
  });

  // BUG: Sensitive keyword check misses common variants in English, Hindi and Hinglish:
  // - en-dash in "Hindu–Muslim", oblique Hindi "दंगों" and alternate spelling "साम्प्रदायिक"
  // - Hinglish "upchunav" / "chunavi" / "loksabha" (no space)
  // - English "demise", "burn belly fat", "Should you invest ...?", "defraud"
  // - Hindi "घोटाले" without "आरोप"
  // - Hinglish "paise double" (plural) and "ghotale"
  it.each([
    ["Former chairman's sudden demise shocks Indian IT", "death"],
    ["5 killed by drone strike near border", "death"],
    ["Hindu–Muslim tension erupts after fake clip", "communal"],
    ["शहर में दंगों के बाद कर्फ्यू", "communal"],
    ["साम्प्रदायिक हिंसा की अफवाह पर कार्रवाई", "communal"],
    ["Upchunav se pehle naya app launch", "election"],
    ["Loksabha result se pehle social media ban", "election"],
    ["How to burn belly fat in 7 days", "health_advice"],
    ["Should you invest 1 lakh in Nvidia right now?", "money_advice"],
    ["Paise double karne ka naya tarika", "money_advice"],
    ["CEO plotted to defraud retail investors", "allegation"],
    ["बड़ा टेक घोटाले का खुलासा", "allegation"],
    ["Bade tech ghotale ka khulasa", "allegation"],
  ])("misses sensitive headline %j (%s)", (text, category) => {
    expect(detectSensitive(text)).toContain(category);
  });

  // False positives: harmless tech headlines flagged by broad keywords in sensitive.ts.
  // Because `sensitive.ts` is documented as "tuned to catch too much", these are recorded
  // as false-positive noise risks (unnecessary operator holds), not safety failures.
  it.each([
    "React's useEffect hook and side effects explained",
    "Fixing the fatal error in Node 22 builds",
    "Why your laptop battery dies faster after the update",
    "Riot Games announces new engine update",
    "Why Zig's manifesto avoids hidden control flow",
    "New laptop charged with 100W USB-C",
    "Stripe launches AI fraud detection for merchants",
    "TypeScript supplements JavaScript with static types",
  ])("flags harmless tech headline %j as sensitive (over-triggering)", (text) => {
    expect(detectSensitive(text)).toEqual([]);
  });
});

describe("longestSharedRun edge cases", () => {
  it("respects the exact COPIED_RUN_WORDS boundary (7 vs 8)", () => {
    const base = "one two three four five six seven eight nine";
    expect(copiesWording("one two three four five six seven", base)).toBe(false);
    expect(longestSharedRun("one two three four five six seven", base)).toBe(7);
    expect(copiesWording("one two three four five six seven eight", base)).toBe(true);
    expect(longestSharedRun("one two three four five six seven eight", base)).toBe(8);
  });

  it("handles punctuation-only, reversed words, and repeated identical words", () => {
    expect(longestSharedRun("!!! --- ???", "... ;;;")).toBe(0);
    expect(
      longestSharedRun(
        "one two three four five six seven eight",
        "eight seven six five four three two one",
      ),
    ).toBe(1);
    expect(longestSharedRun("go go go go", "x go go go y")).toBe(3);
  });

  // BUG: `words` in packages/core/src/text.ts does not normalize Unicode to NFC before
  // matching, so visually identical Devanagari text in NFD vs precomposed NFC (e.g.
  // ज़ = U+091C U+093C vs ज़ = U+095B) fails to match and bypasses copiesWording.
  it("matches visually identical Devanagari words across NFC and NFD forms", () => {
    const nfc = "\u095B\u094D\u092F\u093E\u0926\u093E एक दो तीन चार पांच छह सात";
    const nfd = "\u091C\u093C\u094D\u092F\u093E\u0926\u093E एक दो तीन चार पांच छह सात";
    expect(longestSharedRun(nfc, nfd)).toBe(8);
  });

  // BUG: inserting zero-width characters (e.g. U+200B or U+200C) inside words splits
  // tokens in `words()`, letting copied wording evade copiesWording.
  it("detects copied wording even when zero-width spaces are injected", () => {
    const source = "the company just cut prices by forty percent today";
    const obfuscated = "the com\u200Bpany just cut pri\u200Bces by for\u200Bty percent today";
    expect(copiesWording(obfuscated, source)).toBe(true);
  });
});
