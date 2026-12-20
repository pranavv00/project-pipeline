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
