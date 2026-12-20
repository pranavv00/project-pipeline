import { z } from "zod";
import { normalizeText } from "./text";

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
    /\b(dies|died|death of|deaths?|demise|passes away|passed away|suicide|murder(ed|s)?|shot dead|found dead|killed (in|by|after|during|when|at|near|on|as)|\d+ (people )?(killed|dead)|fatal(ly|ity|ities)?|funeral|obituary|mourn(s|ing)?)\b/i,
    /निधन|मौत|मृत्यु|हत्या|देहांत|आत्महत्या/,
    /\b(maut|nidhan|mrityu|hatya|dehant|aatmhatya)\b/i,
  ],
  communal: [
    /\b(communal|riots?|hindu[-\s\u2010-\u2015]+muslim|muslim[-\s\u2010-\u2015]+hindu|blasphemy|lynch(ing|ed)?|religious (violence|tension|clash(es)?)|caste (violence|clash(es)?)|sectarian|mob violence|hate speech)\b/i,
    /सा(ं|म्)प्रदायिक|दंग(ा|े|ों|ाई)|धार्मिक हिंसा/,
    /\b(danga|dange|dangon|sampradayik)\b/i,
  ],
  election: [
    /\b(elections?|electoral|lok ?sabha|vidhan ?sabha|rajya ?sabha|exit polls?|voters?|ballots?|polling (booth|day|station)|manifesto|campaign rally|by-?polls?|bjp|aam aadmi party|trinamool|political part(y|ies))\b/i,
    /चुनाव|मतदान|मतदाता/,
    /\b((up)?chunav(i)?|matdan|matdata)\b/i,
  ],
  health_advice: [
    /\b(cures?|home remed(y|ies)|remed(y|ies) for|dosage|lose weight|weight loss|(burn|lose|reduce|melt) (belly |body |stomach )?fat|belly fat|fat loss|diet plan|supplements?|detox|treatment for|side effects?|symptoms of|should you take|boost(s)? immunity|medicine for)\b/i,
    /इलाज|घरेलू नुस्खा|नुस्खे|दवा|वजन घटा/,
    /\b(ilaj|ilaaj|nuskha|nuskhe|dawa|dawai|vajan ghata)\b/i,
  ],
  money_advice: [
    /\b(stock tips?|trading tips?|investment (tips?|advice)|should (you|i|we) (invest|buy|sell)|buy this (stock|coin|crypto)|multibagger|guaranteed returns?|double your money|get rich|price prediction|which (stock|crypto|coin|mutual fund)s? to buy|best (stock|crypto|coin|mutual fund)s? to buy|financial advice|loan advice)\b/i,
    /निवेश सलाह|पैस(ा|े) डबल|शेयर टिप/,
    /\b(pais[ae] double|nivesh salah|share tip)\b/i,
  ],
  allegation: [
    /\b(alleg(ed|es|edly|ation|ations)|accus(ed|es|ation|ations)|scam(mer|mers|med)?|(de)?fraud(s|ed|ing|ster|sters|ulent)?|arrest(ed|s)?|charged with|harass(ment|ed|ing)|assault(ed|s)?|rape[ds]?|molest(ed|ation)?|brib(e|es|ed|ery)|money laundering|embezzl(ed|ement)|misconduct|whistleblower)\b/i,
    /आरोप|घोटाल(ा|े|ों)|गिरफ्तार|धोखाधड़ी/,
    /\b(aarop|ghotal[ae]|giraftar|dhokhadhadi)\b/i,
  ],
};

/**
 * Tech phrases that contain a sensitive word in a harmless sense. They are cut
 * out before matching, so each one is narrow enough that no real sensitive
 * headline reads the same way.
 */
const HARMLESS_PHRASES: RegExp[] = [
  /(?<=\buseeffect\b.*)\bside effects?\b/gi,
  /\bfatal (errors?|exceptions?)\b(?=.{0,40}\b(build|builds|compiler|node|npm|python|kernel|xcode|code|install)\b)/gi,
  /\b(battery|batteries|phone|laptop|server|disk|ssd)\s+(dies|died|dying)\b/gi,
  /\briot games\b/gi,
  /\b(zig|rust|agile|unix|gnu|hacker|open[- ]source|software|engineering)('s)? manifesto\b/gi,
  /\bcharged (with|via|over) (an? )?(\d+\s?w|usb(-c)?|magsafe)\b/gi,
  /\b(anti-)?fraud (detection|prevention|protection|monitoring)\b/gi,
  /\bsupplements (javascript|typescript|python|css|html)\b/gi,
];

/** Every sensitive category the text touches. An empty list means none. */
export function detectSensitive(...texts: (string | undefined | null)[]): SensitiveCategory[] {
  let text = normalizeText(texts.filter(Boolean).join("\n"));
  for (const phrase of HARMLESS_PHRASES) text = text.replace(phrase, " ");
  return SENSITIVE_CATEGORIES.filter((category) =>
    PATTERNS[category].some((pattern) => pattern.test(text)),
  );
}
