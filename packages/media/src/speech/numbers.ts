import type { Language } from "@studio/core";

const english =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const tens = "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const hindi = [
  "शून्य एक दो तीन चार पाँच छह सात आठ नौ",
  "दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस",
  "बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस",
  "तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस",
  "चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास",
  "पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ",
  "साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर",
  "सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्नासी",
  "अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सतासी अट्ठासी नवासी",
  "नब्बे इक्यानवे बानवे तिरानवे चौरानवे पंचानवे छियानवे सत्तानवे अट्ठानवे निन्यानवे",
]
  .join(" ")
  .split(" ");

const scales = [
  [10000000, "crore", "करोड़"],
  [100000, "lakh", "लाख"],
  [1000, "thousand", "हज़ार"],
  [100, "hundred", "सौ"],
] as const;

function cardinal(value: number, hi: boolean): string {
  if (!Number.isSafeInteger(value)) throw new Error("Number too large for precise speech");
  for (const [factor, enName, hiName] of scales) {
    if (value < factor) continue;
    const count = cardinal(Math.floor(value / factor), hi);
    const remainder = value % factor;
    return [count, hi ? hiName : enName, remainder ? cardinal(remainder, hi) : ""].join(" ").trim();
  }
  if (hi) return hindi[value]!;
  if (value < 20) return english[value]!;
  return (tens[Math.floor(value / 10)] + " " + (value % 10 ? english[value % 10] : "")).trim();
}

function ordinal(n: number, words: string, hi: boolean) {
  if (hi) {
    const special = ["शून्यवाँ", "पहला", "दूसरा", "तीसरा", "चौथा", "पाँचवाँ", "छठा"];
    return special[n] ?? words + "वाँ";
  }
  const irregular: Record<string, string> = {
    one: "first",
    two: "second",
    three: "third",
    five: "fifth",
    eight: "eighth",
    nine: "ninth",
    twelve: "twelfth",
  };
  return words.replace(/\w+$/, (last) => irregular[last] ?? last.replace(/y$/, "ie") + "th");
}

const units: Record<string, [string, string]> = {
  gb: ["gigabyte", "गीगाबाइट"],
  mb: ["megabyte", "मेगाबाइट"],
  tb: ["terabyte", "टेराबाइट"],
  km: ["kilometre", "किलोमीटर"],
  ms: ["millisecond", "मिलीसेकंड"],
  kg: ["kilogram", "किलोग्राम"],
  "%": ["percent", "प्रतिशत"],
  lakh: ["lakh", "लाख"],
  crore: ["crore", "करोड़"],
  लाख: ["लाख", "लाख"],
  करोड़: ["करोड़", "करोड़"],
};

function readValue(raw: string, hi: boolean, year: boolean) {
  const [whole, decimal] = raw.replaceAll(",", "").split(".");
  const n = Number(whole);
  if (decimal) {
    const digits = [...decimal].map((d) => cardinal(Number(d), hi));
    return [cardinal(n, hi), hi ? "दशमलव" : "point", ...digits].join(" ");
  }
  if (year && !hi && ((n >= 1100 && n < 2000) || (n >= 2010 && n < 2100))) {
    const tail = n % 100;
    const end = tail ? (tail < 10 ? "oh " : "") + cardinal(tail, false) : "hundred";
    return cardinal(Math.floor(n / 100), false) + " " + end;
  }
  return cardinal(n, hi);
}

/** Expand a matched numeric expression, retaining explicitly written Western scales. */
export function expandNumber(groups: Record<string, string>, language: Language): string {
  // Hinglish tech scripts use English quantities alongside Hindi grammar, including lakh and crore.
  const hi = language === "hi";
  const { currency, amount, upper, suffix, minutes, meridiem, sign } = groups;
  const n = Number(amount);
  if (minutes) {
    const minute = Number(minutes);
    const hour = cardinal(n, hi);
    const clock = hi
      ? hour + " बजकर " + cardinal(minute, true) + " मिनट"
      : hour + (minute < 10 ? " oh " : " ") + cardinal(minute, false);
    const exact = hi ? hour + " बजे" : hour + (meridiem ? "" : " o'clock");
    return [minute ? clock : exact, meridiem?.toUpperCase()].filter(Boolean).join(" ");
  }
  const unit = suffix?.toLowerCase();
  const year = !currency && !suffix && !amount!.includes(",");
  let words = readValue(amount!, hi, year);
  if (upper) words += (hi ? " से " : " to ") + readValue(upper, hi, year && !upper.includes(","));
  if (sign) words = (hi ? "ऋण " : "minus ") + words;
  const plural = n !== 1 || !!upper;
  if (unit && /^(st|nd|rd|th)$/.test(unit)) return ordinal(n, words, hi);
  if (unit && suffix) {
    const names = units[unit];
    const name = names ? names[hi ? 1 : 0] : suffix;
    const inflect = !hi && plural && /^(gb|mb|tb|km|kg|ms)$/.test(unit);
    words += " " + name + (inflect ? "s" : "");
  }
  if (currency) {
    const many = plural || !!unit;
    if (currency === "$") words += hi ? " डॉलर" : many ? " dollars" : " dollar";
    else words += hi ? (many ? " रुपये" : " रुपया") : many ? " rupees" : " rupee";
  }
  return words;
}
