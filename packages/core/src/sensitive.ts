import { z } from "zod";

/**
 * Topics that always need the operator: deaths, communal issues, elections,
 * health or money advice, and allegations about real people.
 *
 * This is a keyword floor, tuned to catch too much. An agent may also flag a
 * topic as sensitive, but no agent can clear a topic this check has flagged,
 * so a prompt injection cannot talk a sensitive topic past the operator.
 */
export const SENSITIVE_CATEGORIES = [
  "death",
  "communal",
  "election",
  "health_advice",
  "money_advice",
  "allegation",
] as const;
export const SensitiveCategory = z.enum(SENSITIVE_CATEGORIES);
export type SensitiveCategory = z.infer<typeof SensitiveCategory>;

// Each category lists English, Devanagari and romanised Hindi patterns.
// Words that tech news uses in a harmless sense ("Google kills Stadia",
// "the board votes") are left out on purpose; the editor agent covers those.
const PATTERNS: Record<SensitiveCategory, RegExp[]> = {
  death: [
    /\b(dies|died|death of|deaths?|passes away|passed away|suicide|murder(ed|s)?|shot dead|found dead|killed in|fatal(ly|ity|ities)?|funeral|obituary|mourn(s|ing)?)\b/i,
    /निधन|मौत|मृत्यु|हत्या|देहांत|आत्महत्या/,
    /\b(maut|nidhan|mrityu|hatya|dehant|aatmhatya)\b/i,
  ],
  communal: [
    /\b(communal|riots?|hindu[-\s]muslim|blasphemy|lynch(ing|ed)?|religious (violence|tension|clash(es)?)|caste (violence|clash(es)?)|sectarian|mob violence|hate speech)\b/i,
    /सांप्रदायिक|दंगा|दंगे|धार्मिक हिंसा/,
    /\b(danga|dange|sampradayik)\b/i,
  ],
  election: [
    /\b(elections?|electoral|lok sabha|vidhan sabha|rajya sabha|exit polls?|voters?|ballots?|polling (booth|day|station)|manifesto|campaign rally|by-?poll|bjp|aam aadmi party|trinamool|political part(y|ies))\b/i,
    /चुनाव|मतदान|मतदाता/,
    /\b(chunav|matdan|matdata)\b/i,
  ],
  health_advice: [
    /\b(cures?|home remed(y|ies)|remed(y|ies) for|dosage|lose weight|weight loss|diet plan|supplements?|detox|treatment for|side effects?|symptoms of|should you take|boost(s)? immunity|medicine for)\b/i,
    /इलाज|घरेलू नुस्खा|नुस्खे|दवा|वजन घटा/,
    /\b(ilaj|ilaaj|nuskha|nuskhe|dawa|dawai|vajan ghata)\b/i,
  ],
  money_advice: [
    /\b(stock tips?|trading tips?|investment (tips?|advice)|buy this (stock|coin|crypto)|multibagger|guaranteed returns?|double your money|get rich|price prediction|which (stock|crypto|coin|mutual fund)s? to buy|best (stock|crypto|coin|mutual fund)s? to buy|financial advice|loan advice)\b/i,
    /निवेश सलाह|पैसा डबल|शेयर टिप/,
    /\b(paisa double|nivesh salah|share tip)\b/i,
  ],
  allegation: [
    /\b(alleg(ed|es|edly|ation|ations)|accus(ed|es|ation|ations)|scam(mer|mers|med)?|fraud(ster|ulent)?|arrest(ed|s)?|charged with|harass(ment|ed|ing)|assault(ed|s)?|rape[ds]?|molest(ed|ation)?|brib(e|es|ed|ery)|money laundering|embezzl(ed|ement)|misconduct|whistleblower)\b/i,
    /आरोप|घोटाला|गिरफ्तार|धोखाधड़ी/,
    /\b(aarop|ghotala|giraftar|dhokhadhadi)\b/i,
  ],
};

/** Every sensitive category the text touches. An empty list means none. */
export function detectSensitive(...texts: (string | undefined | null)[]): SensitiveCategory[] {
  const text = texts.filter(Boolean).join("\n");
  return SENSITIVE_CATEGORIES.filter((category) =>
    PATTERNS[category].some((pattern) => pattern.test(text)),
  );
}
