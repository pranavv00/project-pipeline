import type { SpokenNumber, TranscriptWord } from "../footage";
import { normalizeText } from "../text";

const values = new Map<string, number>();
function register(row: string, step = 1) {
  row.split(" ").forEach((name, i) => values.set(normalizeText(name), i * step));
}
register(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen",
);
register("zero ten twenty thirty forty fifty sixty seventy eighty ninety", 10);
register(
  [
    "shunya ek do teen chaar paanch chhe saat aath nau",
    "das gyarah barah terah chaudah pandrah solah satrah atharah unnis",
    "bees ikkis bais teis chaubis pachis chhabbis sattais atthais untis",
    "tees ikattis battis teintis chauntis paintis chhattis saintis adtis untalis",
    "chaalis iktalis bayalis taintalis chavalis paintalis chhiyalis saintalis adtalis unchaas",
    "pachaas ikyavan bavan tirpan chauvan pachpan chhappan sattavan atthavan unsath",
    "saath iksath baasath tirsath chaunsath painsath chhiyasath sadsath adsath unhattar",
    "sattar ikhattar bahattar tihattar chauhattar pachhattar chhihattar satahattar athahattar unnasi",
    "assi ikyasi bayasi tirasi chaurasi pachasi chhiyasi sattasi atthasi navasi",
    "nabbe ikyanve banve tiranve chauranve pachanve chhiyanve sattanve atthanve ninyanve",
  ].join(" "),
);
register(
  [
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
  ].join(" "),
);
for (const [value, names] of [
  [4, "char"],
  [5, "panch पांच"],
  [6, "che chhah"],
  [12, "baara bara बारा"],
  [15, "pandra पंद्रा"],
  [20, "bis"],
  [25, "pachchees pachees"],
  [40, "chalis chaalees"],
  [50, "pachas"],
  [60, "sath"],
  [100, "hundred sau सौ"],
  [1000, "thousand hazaar hazar हज़ार हजार"],
  [100000, "lakh lakhs lac laakh लाख"],
  [1000000, "million"],
  [10000000, "crore crores karod karor करोड़ करोड"],
  [1000000000, "billion"],
] as const)
  for (const name of names.split(" ")) values.set(normalizeText(name), value);

const units = new Map<string, string>();
for (const row of [
  "% percent pratishat प्रतिशत feesadi फीसदी",
  "rupees ₹ rs inr rupaye rupay rupee rupaiye रुपये रुपए रुपया",
  "dollars $ dollar usd डॉलर",
  "years year saal साल",
  "months month mahina mahine महीने",
  "days day din दिन",
  "weeks week hafte",
  "hours hour ghanta ghante घंटे",
  "minutes minute min mins मिनट",
  "seconds second sec सेकंड",
  "times x baar",
  "people log लोग",
  "followers",
  "subscribers",
  "kg kilograms kilogram",
  "km kilometre kilometres kilometer kilometers",
  "gb gigabytes gigabyte",
  "mb megabytes megabyte",
  "tb terabytes terabyte",
  "ghz gigahertz",
  "ms milliseconds millisecond",
  "hz hertz",
  "mhz megahertz",
]) {
  const names = row.split(" ");
  for (const name of names) units.set(name, names[0]!);
}
function clean(s: string) {
  return normalizeText(s)
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 2406))
    .replace(/^[("'“]+|[.,!?।:;"”')]+$/gu, "");
}
function token(w: TranscriptWord) {
  const roman = clean(w.roman),
    heard = clean(w.heard);
  // What the operator wrote replaces what was heard.
  if (w.corrected) return roman;
  return values.has(heard) || units.has(heard) || /\d/.test(heard) ? heard : roman;
}

const DECIMAL_POINT = /^(point|dashamlav|दशमलव)$/;

/** The single digits said from a word on, one per word. A comma ends the run. */
function spokenDigits(words: TranscriptWord[], tokens: string[], from: number): string {
  let digits = "";
  for (let i = from; i < tokens.length; i++) {
    const digit = values.get(tokens[i]!) ?? (/^\d$/.test(tokens[i]!) ? Number(tokens[i]) : NaN);
    if (!(digit <= 9)) break;
    digits += String(digit);
    if (/,$/.test(words[i]!.roman)) break;
  }
  return digits;
}

/** Units that make even a small count worth a number card. "Two people" is speech, "2 GB" is a figure. */
const measures = new Set(
  "% rupees dollars followers subscribers kg km gb mb tb ghz ms hz mhz lakh crore million billion".split(
    " ",
  ),
);
const spans = new Set("years months days weeks hours minutes seconds times".split(" "));

/**
 * Whether a spoken number is a figure a viewer should read as a statistic.
 * A small bare count ("one", "two people", "ek din") or a calendar year is
 * ordinary speech and gets no number graphic, sound or hook credit.
 */
export function isStatistic({ value, unit }: SpokenNumber): boolean {
  const size = Math.abs(value);
  if (!Number.isInteger(value) || (unit !== undefined && measures.has(unit))) return true;
  if (unit !== undefined && spans.has(unit)) return size >= 2;
  if (unit === undefined && size >= 1900 && size < 2100 && size % 100 !== 0) return false;
  return size >= 10;
}

/** Parse a cardinal and its spoken unit, preserving the exact Roman words for display. */
export function spokenNumbers(words: TranscriptWord[], offset: number): SpokenNumber[] {
  const tokens = words.map(token);
  const result: SpokenNumber[] = [];
  for (let start = 0; start < words.length; start++) {
    let i = start;
    let unit = units.get(tokens[i]!);
    if (unit === "rupees" || unit === "dollars") i++;
    else unit = undefined;
    const minus = /^(minus|negative|rin|ऋण)$/.test(tokens[i] ?? "");
    if (minus) i++;
    let total = 0,
      group = 0,
      hasNumber = false,
      afterScale = false,
      tens = false;
    let scaleName: string | undefined;
    for (; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (hasNumber && /,$/.test(words[i - 1]!.roman)) break;
      if (
        afterScale &&
        t === "and" &&
        values.has(tokens[i + 1]!) &&
        scaleName &&
        values.get(scaleName) === 100
      )
        continue;
      const literal =
        /^([₹$]?)(-?\d[\d,]*(?:\.\d+)?)(%|x|k|kg|km|gb|mb|ms|ghz|hz|tb|lakh|crore)?$/.exec(t);
      const n = literal ? Number(literal[2]!.replaceAll(",", "")) : values.get(t);
      if (n === undefined || !Number.isFinite(n)) break;
      if (
        (t === "saath" || t === "sath") &&
        !words[i]!.corrected &&
        words[i]!.heard.includes("साथ")
      )
        break;
      if (!literal && n >= 100) {
        if (n === 100) group = (hasNumber ? group : 1) * 100;
        else {
          if (afterScale && group === 0) total *= n;
          else total += (hasNumber ? group : 1) * n;
          group = 0;
        }
        scaleName = n === 100000 ? "lakh" : n === 10000000 ? "crore" : t;
        afterScale = true;
      } else {
        if (hasNumber && !afterScale && !(tens && n > 0 && n < 10)) break;
        if (
          (t === "do" || t === "ek" || t === "saath" || t === "sath") &&
          !hasNumber &&
          !/^(things|cheez|cheezein|steps|jobs|tips|reasons)$/.test(tokens[i + 1] ?? "") &&
          !DECIMAL_POINT.test(tokens[i + 1] ?? "") &&
          !units.has(tokens[i + 1]!) &&
          (values.get(tokens[i + 1]!) ?? 0) < 100
        )
          break;
        group += n;
        tens = !literal && n >= 20 && n % 10 === 0 && /ty$/.test(t);
        afterScale = false;
        if (literal?.[1]) unit = units.get(literal[1]);
        if (literal?.[3]) {
          const suffix = literal[3];
          group *= suffix === "k" ? 1000 : (values.get(suffix) ?? 1);
          unit = units.get(suffix) ?? unit ?? suffix;
          hasNumber = true;
          i++;
          break;
        }
      }
      if (DECIMAL_POINT.test(tokens[i + 1] ?? "")) {
        const fraction = spokenDigits(words, tokens, i + 2);
        if (fraction) {
          group += Number("0." + fraction);
          i += 1 + fraction.length;
          afterScale = false;
        }
      }
      hasNumber = true;
    }
    if (!hasNumber) continue;
    if (units.has(tokens[i]!) && !/,$/.test(words[i - 1]!.roman)) unit = units.get(tokens[i++]!);
    unit ??= scaleName;
    const value = (minus ? -1 : 1) * (total + group);
    const raw = words
      .slice(start, i)
      .map((w) => w.roman)
      .join(" ")
      .replace(/[.,!?;:]+$/, "");
    const display = raw.length <= 24 ? raw : String(value);
    if (Number.isFinite(value) && display && display.length <= 24 && !display.includes("e+"))
      result.push({
        words: { first: start + offset, last: i - 1 + offset },
        value,
        ...(unit ? { unit } : {}),
        display,
      });
    start = i - 1;
  }
  return result;
}
