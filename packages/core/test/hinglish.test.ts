import { describe, it, expect } from "vitest";
import { romanise, canonicalHinglish } from "../src";
import fixture from "./fixtures/roman_tests.json";

const sentences = [
  ["AI के खुद के पास जोब नहीं है अभी तक", "AI ke khud ke paas job nahi hai abhi tak"],
  ["वो कहां से आपकी जोब लेगा?", "wo kahan se aapki job lega?"],
  ["मैं आपको एक बात बताता हूँ।", "main aapko ek baat batata hoon."],
  ["क्या आप AI का use करते हो?", "kya aap AI ka use karte ho?"],
  ["मुझे नहीं पता कि ये कैसे काम करता है", "mujhe nahi pata ki ye kaise kaam karta hai"],
  ["हमारी कंपनी में बहुत ज़्यादा लोग हैं", "hamari company mein bahut zyada log hain"],
  ["पहले मैं सोचता था कि ये मुश्किल है", "pehle main sochta tha ki ye mushkil hai"],
  ["अच्छा, तो फिर क्या हुआ?", "accha, to phir kya hua?"],
  ["मेरा कमरा बहुत छोटा है", "mera kamra bahut chhota hai"],
  ["हम सब मिलकर इसे समझना चाहते हैं", "hum sab milkar ise samajhna chahte hain"],
  ["रोज़ सुबह दो घंटे पढ़ाई करो", "roz subah do ghante padhai karo"],
  ["ये टी-शर्ट किसी मशीन ने बनाई है", "ye T-shirt kisi machine ne banai hai"],
  ["इंटरनेट पे हर दिन नई न्यूज़ आती है", "internet pe har din nayi news aati hai"],
  [
    "क्योंकि जब कैलकुलेटर का इन्वेंशन हुआ था, तब भी लोग डरे थे",
    "kyunki jab calculator ka invention hua tha, tab bhi log dare the",
  ],
  [
    "आपका टाइम भी सेव होता है और मेहनत भी कम लगती है",
    "aapka time bhi save hota hai aur mehnat bhi kam lagti hai",
  ],
  ["उसने मुझसे इंटरव्यू में सवाल पूछा", "usne mujhse interview mein sawaal poocha"],
  ["दुनिया बदल रही है, हमें भी बदलना पड़ेगा", "duniya badal rahi hai, humein bhi badalna padega"],
  ["ज़िंदगी में कुछ नया सीखते रहो", "zindagi mein kuch naya seekhte raho"],
  ["इस वीडियो को लाइक और शेयर ज़रूर करना", "is video ko like aur share zaroor karna"],
  ["सिर्फ १५ मिनट में काम ख़त्म हो गया।", "sirf 15 minute mein kaam khatam ho gaya."],
];

// These rows describe recognition errors. Their caption targets can conflict
// even for the same input (आभी → ab and abhi). Pin roman.py's word readings.
const misheardReadings: Record<string, string> = {
  गिसा: "gisa",
  आदे: "aade",
  पीटा: "peeta",
  लोग: "log",
  आभी: "abhi",
  बज़ता: "bazta",
  मिर्ट: "mirt",
  लिका: "lika",
  सीया: "seeya",
  अच्छिव: "acchiv",
  आखे: "aakhe",
  ऐसे: "aise",
  कभभी: "kabhbhi",
  कहने: "kehne",
  कहा: "kaha",
  काने: "kaane",
  गरता: "garta",
  "गिसा-पिटा": "gisa-pita",
  चीजे: "cheeje",
  थक: "thak",
  पड़ो: "pado",
  पिटार: "pitaar",
  पीटर: "peetar",
  पीटार: "peetaar",
  बुला: "bula",
  बोलोगी: "bologi",
  मसीन: "maseen",
  मैथमेटीशन: "mathematician",
  वर्फलो: "warphalo",
  सीयोगे: "seeyoge",
};

describe("kinoedits", () => {
  for (const group of ["pairs", "manual"] as const) {
    it.each(fixture[group])(group + " $dev → $roman", ({ dev, roman }) =>
      expect(romanise(dev)).toBe(roman),
    );
  }
  it.each(fixture.misheard)("misheard $dev (caption $roman)", ({ dev }) => {
    expect(romanise(dev)).toBe(misheardReadings[dev]);
  });
  it.each(sentences)("%s", (input, expected) => expect(romanise(input)).toBe(expected));
});

const examples = [
  ["English words and spacing survive", "Did he  call me?", "Did he  call me?"],
  ["Hindi uses the caption spellings", "मैं घर में हूँ।", "main ghar mein hoon."],
  ["digits change while currency and separators stay", "₹१,२००.५० + $3॥", "₹1,200.50 + $3."],
  ["a name follows the vowel rules", "रीना", "reena"],
  ["an abbreviation keeps its capitals", "एआई और GPT", "AI aur GPT"],
  ["empty input stays empty", "", ""],
  ["script boundaries add no spaces", "AIवाला", "AIwala"],
  ["Roman corrections are opt-in", "main toh nhi jaata!", "main toh nhi jaata!"],
  ["known compounds precede splitting", "टी-शर्ट और घर-घर", "T-shirt aur ghar-ghar"],
  ["loanwords may expand", "थैंक्यू सॉफ्टवेयर इंजीनियर्स", "thank you software engineers"],
  ["nukta and joiner variants agree", "इज्ज़त इज्ज़त इज्\u200dज़त", "izzat izzat izzat"],
  ["conjuncts affect final schwas", "मित्र धर्म विज्ञान", "mitra dharm vigyaan"],
  ["nasals and visarga depend on position", "संभल दुःख नमः ॐ", "sambhal dukh namah om"],
  ["long vowels match caption examples", "खाली बारे पूछ लेना", "khaali baare pooch lena"],
];
it.each(examples)("%s", (_, input, expected) => expect(romanise(input)).toBe(expected));

const spellings: [string, string, string[]][] = [
  ["नहीं", "nahi", ["nahin", "nhi"]],
  ["है", "hai", ["he"]],
  ["हैं", "hain", ["hein"]],
  ["क्या", "kya", ["kyaa"]],
  ["मैं", "main", []],
  ["में", "mein", ["me"]],
  ["हूँ", "hoon", ["hu", "hun"]],
  ["बहुत", "bahut", ["bohot"]],
  ["क्योंकि", "kyunki", ["kyonki"]],
  ["तो", "to", ["toh"]],
  ["भी", "bhi", []],
  ["ही", "hi", []],
  ["करते", "karte", ["krte"]],
  ["करना", "karna", ["krna"]],
];
it.each(spellings)("caption spelling for %s", (dev, required, rejected) => {
  expect(romanise(dev)).toBe(required);
  for (const word of [required, ...rejected]) expect(canonicalHinglish(word)).toBe(required);
});
it("leaves unfamiliar words alone", () => expect(canonicalHinglish("ChatGPT")).toBe("ChatGPT"));

it("romanising twice is stable across word and script boundaries", () => {
  const words = [...fixture.pairs, ...fixture.manual, ...fixture.misheard].map((row) => row.dev);
  const fragments = ["", "AI", "-", "।", "₹१२", "हैं", "क्", "\u200d", "🙂"];
  for (const word of words) {
    for (const fragment of fragments) {
      const once = romanise(fragment + word + fragment);
      expect(romanise(once)).toBe(once);
    }
  }
});

it("spells the English words Hindi speakers use, however the recogniser wrote them", () =>
  expect(romanise("मेरी सेलरी 20 मिनत का वीदियो रोज एक पेज किचन रूपये प्रतिशत")).toBe(
    "meri salary 20 minute ka video roz ek page kitchen rupaye pratishat",
  ));
