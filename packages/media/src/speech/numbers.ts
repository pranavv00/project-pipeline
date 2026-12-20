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
  "lakh crore": ["lakh crore", "लाख करोड़"],
  ghz: ["gigahertz", "गीगाहर्ट्ज़"],
  mhz: ["megahertz", "मेगाहर्ट्ज़"],
  hz: ["hertz", "हर्ट्ज़"],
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

function spellDigits(raw: string, hi: boolean) {
  return [...raw].map((d) => cardinal(Number(d), hi)).join(" ");
}

function readValue(raw: string, hi: boolean, bare = false) {
  const [whole = "", decimal] = raw.replaceAll(",", "").split(".");
  const n = Number(whole);
  // Keep identifiers and unsafe integers lossless, including leading zeroes.
  const identifier = bare && /^(?:0\d+|\d{10,})$/.test(raw);
  const words = identifier || !Number.isSafeInteger(n) ? spellDigits(whole, hi) : cardinal(n, hi);
  if (decimal) return [words, hi ? "दशमलव" : "point", spellDigits(decimal, hi)].join(" ");
  if (bare && /^\d{4}$/.test(raw) && !hi && ((n >= 1100 && n < 2000) || (n >= 2010 && n < 2100))) {
    const tail = n % 100;
    const end = tail ? (tail < 10 ? "oh " : "") + cardinal(tail, false) : "hundred";
    return cardinal(Math.floor(n / 100), false) + " " + end;
  }
  return words;
}

const months = [
  "January February March April May June July August September October November December",
  "जनवरी फ़रवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर अक्टूबर नवंबर दिसंबर",
].map((row) => row.split(" "));

function readDate(date: string, hi: boolean) {
  const [year, month, day] = date.split("-");
  const name = months[hi ? 1 : 0]![Number(month) - 1];
  const dayWords = cardinal(Number(day), hi);
  const dateWords = hi ? dayWords : ordinal(Number(day), dayWords, false);
  return [dateWords, name, readValue(year!, hi, true)].join(" ");
}

type Groups = Record<string, string | undefined>;

function readClock({ hour, minutes, seconds, meridiem }: Groups, hi: boolean) {
  const start = cardinal(Number(hour), hi);
  const minute = Number(minutes);
  let clock: string;
  if (hi) {
    clock = minute || seconds ? start + " बजकर " + cardinal(minute, true) + " मिनट" : start + " बजे";
    if (seconds) clock += " " + cardinal(Number(seconds), true) + " सेकंड";
  } else if (seconds) {
    const pair = (value: number) => (value < 10 ? "oh " : "") + cardinal(value, false);
    clock = [start, pair(minute), pair(Number(seconds))].join(" ");
  } else {
    clock =
      start +
      (minute
        ? (minute < 10 ? " oh " : " ") + cardinal(minute, false)
        : meridiem
          ? ""
          : " o'clock");
  }
  return [clock, meridiem?.toUpperCase()].filter(Boolean).join(" ");
}

function readFraction(top: string, bottom: string, hi: boolean) {
  const numerator = readValue(top, hi);
  const denominator = readValue(bottom, hi);
  if (hi) {
    if (bottom === "2" && top === "1") return "आधा";
    if (bottom === "4" && top === "1") return "एक चौथाई";
    if (bottom === "4" && top === "3") return "तीन चौथाई";
    return numerator + " बटा " + denominator;
  }
  const n = Number(bottom);
  if (n < 2 || !Number.isSafeInteger(n)) return numerator + " over " + denominator;
  if (n === 2) return numerator + (top === "1" ? " half" : " halves");
  const name = n === 4 ? "quarter" : ordinal(n, denominator, false);
  return numerator + " " + name + (top === "1" ? "" : "s");
}

function currencyName(symbol: string, hi: boolean, plural: boolean) {
  if (symbol === "$") return hi ? " डॉलर" : plural ? " dollars" : " dollar";
  return hi ? (plural ? " रुपये" : " रुपया") : plural ? " rupees" : " rupee";
}

function hindiOrdinal(n: number, words: string, suffix: string) {
  const base = ordinal(n, words, true);
  if (/ी$/.test(suffix) || suffix === "वीं") return base.replace(/ा$/, "ी").replace(/वाँ$/, "वीं");
  if (/े$/.test(suffix) || suffix === "वें") return base.replace(/ा$/, "े").replace(/वाँ$/, "वें");
  return base;
}

/** Expand one numeric expression while preserving explicit scales and currency boundaries. */
export function expandNumber(groups: Groups, language: Language): string {
  // Hinglish scripts use English quantities alongside Hindi grammar.
  const hi = language === "hi";
  const { date, version, phone, currency, upperCurrency, upper, suffix, denominator, numerator } =
    groups;
  if (date) return readDate(date, hi);
  if (groups.identifier) return spellDigits(groups.identifier, hi);
  if (phone)
    return (
      (phone.startsWith("+") ? (hi ? "प्लस " : "plus ") : "") +
      spellDigits(phone.replace(/\D/g, ""), hi)
    );
  if (version)
    return version
      .split(".")
      .map((part) => (/^0\d/.test(part) ? spellDigits(part, hi) : readValue(part, hi)))
      .join(hi ? " दशमलव " : " point ");
  if (groups.hour) return readClock(groups, hi);

  const amount = groups.amount!;
  const unit = suffix?.toLowerCase().replace(/\s+/g, " ");
  const bare = !currency && !upperCurrency && !unit && !denominator;
  const minus = hi ? "ऋण " : "minus ";
  let words = readValue(amount, hi, bare);
  if (denominator) {
    const fraction = readFraction(numerator ?? amount, denominator, hi);
    words = numerator ? words + (hi ? " और " : " and ") + fraction : fraction;
  }
  if (groups.sign || groups.innerSign) words = minus + words;
  const mixed = currency && upperCurrency && (currency === "$") !== (upperCurrency === "$");
  if (upper) {
    if (mixed) words += currencyName(currency, hi, amount !== "1");
    words += (hi ? " से " : " to ") + (groups.upperSign ? minus : "") + readValue(upper, hi, bare);
  }
  const plural = amount !== "1" || !!upper || !!denominator;
  if (unit && suffix) {
    const n = Number(amount.replaceAll(",", ""));
    if (/^(st|nd|rd|th)$/.test(unit)) return ordinal(n, words, hi);
    if (/^(वाँ|वां|वीं|वें|[लरथ][ाीे])$/.test(unit))
      return hindiOrdinal(n, readValue(amount, true), unit);
    const name = units[unit]?.[hi ? 1 : 0] ?? suffix;
    const inflect = !hi && plural && /^(gb|mb|tb|km|kg|ms)$/.test(unit);
    words += " " + name + (inflect ? "s" : "");
  }
  const symbol = upperCurrency ?? currency;
  if (symbol) words += currencyName(symbol, hi, !!unit || (mixed ? upper !== "1" : plural));
  return words;
}
