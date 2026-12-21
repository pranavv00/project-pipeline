const consonants: Record<string, string> = {
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "n",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "n",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  ळ: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
};
const nukta: Record<string, string> = {
  क: "k",
  ख: "kh",
  ग: "g",
  ज: "z",
  ड: "d",
  ढ: "dh",
  फ: "f",
  य: "y",
  न: "n",
  र: "r",
  ळ: "l",
};
const vowels: Record<string, string> = {
  अ: "a",
  आ: "aa",
  इ: "i",
  ई: "ee",
  उ: "u",
  ऊ: "oo",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
  ऑ: "o",
  ऍ: "e",
  ऎ: "e",
  ऒ: "o",
  ॲ: "e",
};
const matras: Record<string, string> = {
  "ा": "aa",
  "ि": "i",
  "ी": "ee",
  "ु": "u",
  "ू": "oo",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e",
  "ॆ": "e",
  "ॊ": "o",
};

type Letter = { base: string; sound: string };
interface Akshara {
  cluster: Letter[];
  vowel: string; // Empty after a final halant or schwa deletion.
  nasal?: string;
  visarga?: boolean;
  raw?: string;
}

function parse(word: string): Akshara[] {
  const units: Akshara[] = [];
  let i = 0;
  while (i < word.length) {
    const ch = word[i]!;
    if (consonants[ch]) {
      const cluster: Letter[] = [];
      let vowel = "a";
      while (true) {
        const base = word[i++]!;
        let sound = consonants[base]!;
        if (word[i] === "़") {
          sound = nukta[base] ?? sound;
          i++;
        }
        cluster.push({ base, sound });
        if (word[i] === "्") {
          i++;
          if (consonants[word[i]!]) continue;
          vowel = "";
        } else if (matras[word[i]!]) {
          vowel = matras[word[i++]!]!;
        }
        break;
      }
      units.push({ cluster, vowel });
    } else {
      i++;
      const vowel = vowels[ch] ?? matras[ch];
      if (vowel) units.push({ cluster: [], vowel });
      else if (ch === "ं" || ch === "ँ" || ch === "ः") {
        const prev = units.at(-1);
        if (!prev || prev.raw) continue;
        if (ch === "ः") prev.visarga = true;
        else prev.nasal = ch;
      } else if (ch !== "्" && ch !== "़") {
        units.push({ cluster: [], vowel: "", raw: ch });
      }
    }
  }
  return units;
}

function bareSchwa(unit: Akshara): boolean {
  return unit.vowel === "a" && unit.cluster.length > 0 && !unit.nasal && !unit.visarga;
}

function deleteSchwas(units: Akshara[]) {
  const last = units.at(-1);
  if (last && units.length > 1 && bareSchwa(last)) {
    const bases = last.cluster.map((letter) => letter.base).join("");
    // मित्र retains its last vowel, धर्म loses it.
    if (bases.length < 2 || !/(?:[रयव]|शन)$/u.test(bases)) last.vowel = "";
  }
  // Right to left so a deleted vowel cannot license another deletion to its left.
  for (let i = units.length - 2; i > 0; i--) {
    const unit = units[i]!;
    if (!bareSchwa(unit) || unit.cluster.length !== 1) continue;
    const prev = units[i - 1]!,
      next = units[i + 1]!;
    if (!prev.vowel || prev.visarga || !next.vowel || !next.cluster.length) continue;
    if (next.cluster.length === 1 && ["ह", "य"].includes(next.cluster[0]!.base)) continue;
    unit.vowel = "";
  }
}

function clusterText(unit: Akshara, first: boolean, last: boolean): string {
  const parts = unit.cluster.map(({ base, sound }, i, letters) => {
    if (base === "व") {
      if (i > 0) sound = "w";
      else sound = letters.length > 1 || ["i", "ee", "ri", ""].includes(unit.vowel) ? "v" : "w";
    } else if (base === "छ" && !(first && i === 0)) sound = "ch";
    else if (base === "फ" && last && !unit.vowel && i === letters.length - 1) sound = "f";
    return { base, sound };
  });
  let text = "";
  for (let i = 0; i < parts.length; i++) {
    const { base, sound } = parts[i]!;
    const next = parts[i + 1];
    if (base === "ज" && next?.base === "ञ") text += "gy";
    else if (next?.base === base && next.sound !== sound) text += next.sound.repeat(2);
    else if (base === "च" && (next?.base === "च" || next?.base === "छ")) text += "cch";
    else {
      text += sound;
      continue;
    }
    i++;
  }
  return text;
}

function vowelText(units: Akshara[], i: number, voiced: Akshara[]): string {
  const unit = units[i]!,
    prev = units[i - 1],
    next = units[i + 1];
  const independent = !unit.cluster.length;
  const precedingVowel = independent && prev && !prev.nasal ? prev.vowel : "";
  const lastVowel = unit === voiced.at(-1);
  switch (unit.vowel) {
    case "a":
      if (
        !independent &&
        !unit.nasal &&
        next?.cluster.length === 1 &&
        next.cluster[0]!.base === "ह" &&
        !next.vowel &&
        (i + 2 < units.length || units.length === 2)
      )
        return "e";
      return "a";
    case "aa":
      if (!next) return voiced.length === 1 && (independent || unit.nasal) ? "aa" : "a";
      if (!next.cluster.length && !next.raw && !unit.nasal && !(independent && i === 0)) return "a";
      return lastVowel || unit === voiced[0] ? "aa" : "a";
    case "ee":
      if (precedingVowel === "a" && !next) return "yi";
      return lastVowel && (!next || unit.nasal) ? "i" : "ee";
    case "oo":
      if (!next) return unit.nasal ? "oo" : "u";
      return unit.nasal || precedingVowel ? "u" : "oo";
    case "e":
      if (unit.nasal && !next) return "ein";
      return ["a", "aa", "i", "ee"].includes(precedingVowel) ? "ye" : "e";
    default:
      return unit.vowel;
  }
}

function nasalText(unit: Akshara, next?: Akshara): string {
  if (!unit.nasal || (unit.vowel === "e" && !next)) return "";
  const base = next?.cluster[0]?.base;
  if (base && ["न", "म", "ण"].includes(base)) return "";
  return unit.nasal === "ं" && base && ["प", "फ", "ब", "भ"].includes(base) ? "m" : "n";
}

/** Apply Hindi pronunciation rules to a normalized word absent from the dictionaries. */
export function transliterate(word: string): string {
  const units = parse(word);
  if (!units.length) return word;
  deleteSchwas(units);
  const voiced = units.filter((unit) => unit.vowel);
  return units
    .map((unit, i) => {
      if (unit.raw) return unit.raw === "ॐ" ? "om" : unit.raw === "ऽ" ? "" : unit.raw;
      const next = units[i + 1];
      return (
        clusterText(unit, i === 0, !next) +
        vowelText(units, i, voiced) +
        nasalText(unit, next) +
        (unit.visarga && !next ? "h" : "")
      );
    })
    .join("");
}
