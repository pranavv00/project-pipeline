import { expect, it } from "vitest";
import { prepareSpeech } from "../src";

const cases = [
  ["1,50,000", "one lakh fifty thousand", "एक लाख पचास हज़ार"],
  ["१,००,००,०००", "one crore", "एक करोड़"],
  ["₹1,000 crore", "one thousand crore rupees", "एक हज़ार करोड़ रुपये"],
  ["Rs. 2 lakh", "two lakh rupees", "दो लाख रुपये"],
  ["$3.05", "three point zero five dollars", "तीन दशमलव शून्य पाँच डॉलर"],
  ["12.5%", "twelve point five percent", "बारह दशमलव पाँच प्रतिशत"],
  ["2026", "twenty twenty six", "दो हज़ार छब्बीस"],
  ["1998", "nineteen ninety eight", "एक हज़ार नौ सौ अट्ठानवे"],
  ["5–10 km", "five to ten kilometres", "पाँच से दस किलोमीटर"],
  ["8GB", "eight gigabytes", "आठ गीगाबाइट"],
  ["1 ms", "one millisecond", "एक मिलीसेकंड"],
  ["21st", "twenty first", "इक्कीसवाँ"],
  ["3:05 PM", "three oh five PM", "तीन बजकर पाँच मिनट PM"],
  ["2 million 3 billion", "two million three billion", "दो million तीन billion"],
] as const;

it.each(cases)("voices %s in all three languages", (input, en, hi) => {
  expect(prepareSpeech(input, "hi").spokenText).toBe(hi);
  for (const language of ["en", "hinglish"] as const)
    expect(prepareSpeech(input, language).spokenText).toBe(en);
});

it("only replaces whole words on the spoken side", () => {
  const result = prepareSpeech("GPT, ChatGPT और भारत भारतीय", "hi", {
    GPT: "जी पी टी",
    भारत: "इंडिया",
  });
  expect(result.spokenText).toBe("जी पी टी, ChatGPT और इंडिया भारतीय");
  expect(result.tokens.map((t) => t.text).join(" ")).toBe("GPT, ChatGPT और भारत भारतीय");
});

it("keeps a hyphenated product model distinct from a negative amount", () => {
  const line = prepareSpeech("GPT-4 costs -₹5", "en", { GPT: "gee pee tee" });
  expect(line.spokenText).toBe("gee pee tee four costs minus five rupees");
  expect(line.tokens.map((t) => t.text)).toEqual(["GPT-4", "costs", "-₹5"]);
});

const headlines = [
  [
    "en",
    "Recall notice for batch ID 81234567",
    "Recall notice for batch ID eight one two three four five six seven",
  ],
  ["hi", "ओटीपी १२३४५६ है", "ओटीपी एक दो तीन चार पाँच छह है"],
  ["en", "Prices range from ₹60–$1", "Prices range from sixty rupees to one dollar"],
  ["hi", "स्कोर ४ था", "स्कोर चार था"],
  ["en", "App gains 2.5GHz support", "App gains two point five gigahertz support"],
  ["hi", "भारत २१वें स्थान पर", "भारत इक्कीसवें स्थान पर"],
  ["en", "Losses hit -$1.25 million", "Losses hit minus one point two five million dollars"],
  [
    "en",
    "Update 5.2.1 ships on 2026-12-21.",
    "Update five point two point one ships on twenty first December twenty twenty six.",
  ],
  ["en", "Launch at 3:05:09 PM", "Launch at three oh five oh nine PM"],
  ["en", "Budget rises to ₹1.5 lakh crore", "Budget rises to one point five lakh crore rupees"],
  ["en", "Fees vary from $5–₹10", "Fees vary from five dollars to ten rupees"],
  ["en", "Trial costs ₹1.0", "Trial costs one point zero rupees"],
  ["en", "Call 9876543210", "Call nine eight seven six five four three two one zero"],
  [
    "en",
    "Helpline +91 98765 43210",
    "Helpline plus nine one nine eight seven six five four three two one zero",
  ],
  ["en", "Ticket 001205 reopens", "Ticket zero zero one two zero five reopens"],
  [
    "en",
    "Order 123456789012345678 shipped",
    "Order one two three four five six seven eight nine zero one two three four five six seven eight shipped",
  ],
  ["en", "Fund crosses ₹1000000000", "Fund crosses one hundred crore rupees"],
  [
    "en",
    "Inflation hits ३.०५% in 2024–2026",
    "Inflation hits three point zero five percent in twenty twenty four to twenty twenty six",
  ],
  ["en", "Solar powers 3/4 of campus", "Solar powers three quarters of campus"],
  ["en", "Delay of 1 1/2 hours", "Delay of one and one half hours"],
  ["hi", "२०२६-०१-०५ को लॉन्च", "पाँच जनवरी दो हज़ार छब्बीस को लॉन्च"],
  ["hi", "रॉकेट ९:०२:०३ पर उड़ा", "रॉकेट नौ बजकर दो मिनट तीन सेकंड पर उड़ा"],
  ["hi", "भारत का १ला और २रा पदक", "भारत का पहला और दूसरा पदक"],
  ["hi", "६वीं बार जीत, २१वाँ खिताब", "छठी बार जीत, इक्कीसवाँ खिताब"],
  ["hi", "बजट ₹१.५ लाख करोड़", "बजट एक दशमलव पाँच लाख करोड़ रुपये"],
  ["hi", "शेयर में २.०५% की गिरावट", "शेयर में दो दशमलव शून्य पाँच प्रतिशत की गिरावट"],
  ["hi", "बाँध ३/४ भरा", "बाँध तीन चौथाई भरा"],
  [
    "hinglish",
    "Naya phone १२८GB aur 120Hz ke saath",
    "Naya phone one hundred twenty eight gigabytes aur one hundred twenty hertz ke saath",
  ],
  ["hinglish", "Balance ₹-12.50 hua", "Balance minus twelve point five zero rupees hua"],
  [
    "hinglish",
    "Growth −०.७५% se 2.5% tak",
    "Growth minus zero point seven five percent se two point five percent tak",
  ],
  [
    "hinglish",
    "2023–2025 mein 5km ka track bana",
    "twenty twenty three to twenty twenty five mein five kilometres ka track bana",
  ],
] as const;

it.each(headlines)("%s headline: %s", (language, text, spoken) => {
  const result = prepareSpeech(text, language);
  expect(result.spokenText).toBe(spoken);
  expect(result.tokens.map((token) => token.text).join(" ")).toBe(text);
});

it("prefers literal punctuated names over shorter entries without changing captions", () => {
  const result = prepareSpeech("Next.js, NEXT.JS! NextXjs C++", "en", {
    Next: "next",
    "Next.js": "next jay ess",
    "C++": "see plus plus",
  });
  expect(result.spokenText).toBe("next jay ess, next jay ess! NextXjs see plus plus");
  expect(result.tokens[0]?.text).toBe("Next.js,");
});
