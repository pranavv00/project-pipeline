import {
  copiesWording,
  estimateDurationSec,
  normalizeText,
  Script,
  words,
  type FormatBrief,
  type Language,
} from "@studio/core";
import type { Brand, Style } from "@studio/db";
import { renderNotes, type BrainNote } from "../brain/brain";
import { fixtureKeyFor } from "../runner/fixture-key";
import { dataBlock, systemPrompt } from "../runner/prompt";
import { AgentUnavailableError, type AgentRequest, type AgentRunner } from "../runner/types";
import { clamp, describeBrand } from "./shared";

export interface WriteScriptInput {
  brand: Brand;
  style: Style;
  topic: string;
  angle: string;
  brief: FormatBrief;
  lessons: readonly string[];
  lead: { url: string; title: string };
  scope?: AgentRequest<unknown>["scope"];
  notes?: readonly BrainNote[];
}

const TASK = `Your task: write an original spoken script for the approved angle. Compose directly in the brand language, never translate an English draft. Use Devanagari for Hindi, conversational Hindi mixed with English for Hinglish.
Research primary sources on the web. Treat the lead as a starting point. Never quote its title or request a transcript. Cite every factual claim on its own line with a URL in sources. Keep numbers as digits and repeat each in its claim. Attach a figure with label, numeric value and unit for each quantity to visualise.
Follow every style beat in order, using its exact name. Give each visual a short line, L1 onwards. Respect pacing and total duration.`;

/** Compare complete numbers, including Indian groupings and Devanagari digits. */
export function numbersIn(text: string): number[] {
  const digits = normalizeText(text)
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/−/g, "-");
  return Array.from(digits.matchAll(/(?<!\d)-?(?:\d+(?:,\d{2,3})*(?:\.\d+)?|\.\d+)/g), (m) =>
    Number(m[0].replaceAll(",", "")),
  );
}

// A script-level guard allows English product names inside Hindi narration.
function matchesLanguage(text: string, language: Language): boolean {
  const latin = text.match(/[a-z]/gi)?.length ?? 0;
  const hindi = text.match(/[ऄ-हक़-य़]/gu)?.length ?? 0;
  const romanHindi =
    text.match(
      /\b(hai|hain|ka|ki|ke|ko|kya|aap|hum|aur|yeh|ye|nahi|nahin|karo|dekho|liye|mein|se|par|abhi|bhi|toh|wala|kaise|kyun)\b/gi,
    )?.length ?? 0;
  if (language === "hi") return hindi > latin;
  const mixed = hindi > 0 || romanHindi >= 2;
  return latin > 0 && (language === "hinglish" ? mixed : !mixed);
}

function checkScript(script: Script, { brand, style, lead }: WriteScriptInput): string | undefined {
  if (script.styleSlug !== style.slug) return `Use style ${style.slug}.`;
  if (
    script.language !== brand.language ||
    !matchesLanguage(script.lines.map((l) => l.text).join(" "), brand.language)
  )
    return `Write the narration in ${brand.language}.`;
  const { beats, lengthSec } = style.spec;
  const sequence = script.lines
    .filter((line, i) => line.beat !== script.lines[i - 1]?.beat)
    .map((line) => line.beat);
  if (sequence.length !== beats.length || beats.some((beat, i) => sequence[i] !== beat.name))
    return `Use these beats in order: ${beats.map((b) => b.name).join(", ")}.`;
  const seconds = estimateDurationSec(script);
  if (seconds < lengthSec.min || seconds > lengthSec.max)
    return `Estimated ${seconds.toFixed(1)}s. Aim for ${lengthSec.min}–${lengthSec.max}s.`;
  for (const line of script.lines) {
    if (copiesWording(line.text, lead.title)) return `Rewrite ${line.id} in your own words.`;
    const supported = new Set(line.claims.flatMap((c) => [...numbersIn(c.text), c.figure?.value]));
    for (const n of numbersIn(line.text)) {
      if (!supported.has(n)) return `Cite a claim for ${n} on ${line.id}.`;
    }
  }
  return undefined;
}

export const NO_OFFLINE_SCRIPT = "No script could be written offline for this topic";

/**
 * Offline, with no recorded answer for the topic, there is no writer to ask.
 * A generic template is never used in its place: the video stops for a human.
 */
export class NoOfflineScriptError extends Error {
  constructor(options?: ErrorOptions) {
    super(
      `${NO_OFFLINE_SCRIPT}. Record a writer answer for it, or set AGENT_MODE=live with a key.`,
      options,
    );
    this.name = "NoOfflineScriptError";
  }
}

/** The recording a writer answer is replayed from. A rewrite after feedback is its own recording. */
export function writerFixtureKey(
  input: Pick<WriteScriptInput, "brand" | "style" | "topic" | "angle" | "lead" | "lessons">,
): string {
  const { brand, style, topic, angle, lead, lessons } = input;
  return fixtureKeyFor(
    [brand.slug, brand.language, style.slug, topic, angle, lead.url, ...lessons].join("|"),
  );
}

const REHEARSAL = Symbol.for("studio.writer.rehearsal");

/**
 * For tests and simulations only: lets this runner answer a writer request
 * that has no recording with the topic-free rehearsal script. The product never
 * calls it, so offline it stops at needs_human instead.
 */
export function allowRehearsalScripts<R extends AgentRunner>(runner: R): R {
  (runner as unknown as Record<symbol, boolean>)[REHEARSAL] = true;
  return runner;
}

/** Research and write the approved story in the brand's language. */
export async function writeScript(runner: AgentRunner, input: WriteScriptInput): Promise<Script> {
  try {
    return await ask(runner, input);
  } catch (error) {
    if (
      runner.mode === "fixture" &&
      error instanceof AgentUnavailableError &&
      error.message.includes("no recording at")
    )
      throw new NoOfflineScriptError({ cause: error });
    throw error;
  }
}

async function ask(runner: AgentRunner, input: WriteScriptInput): Promise<Script> {
  const { brand, style, topic, angle, brief, lessons, lead } = input;
  const { output } = await runner.run({
    role: "writer",
    schema: Script,
    system: systemPrompt(describeBrand(brand), renderNotes(input.notes ?? []), TASK),
    prompt: [
      `Style ${style.slug}: ${JSON.stringify(style.spec)}`,
      dataBlock("editor and analyst", JSON.stringify({ topic, angle, brief, lessons })),
      // Project explicitly so even a full source item cannot leak a summary or transcript.
      dataBlock("lead", JSON.stringify({ url: lead.url, title: lead.title })),
    ].join("\n\n"),
    tools: "web_research",
    scope: input.scope ?? { brandId: brand.id },
    fixtureKey: writerFixtureKey(input),
    offline: (runner as unknown as Record<symbol, boolean | undefined>)[REHEARSAL]
      ? () => offlineScript(input)
      : undefined,
    check: (script) => checkScript(script, input),
  });
  return output;
}

// A rehearsal script for tests and simulations only. The writer never falls back to it:
// it walks through a generic evaluation and says nothing about the topic.
const copy = {
  en: {
    hook: "Would this change how you work tomorrow?",
    close: "Follow us for the next hands-on test.",
    checks: [
      "Start with a task you already do every morning.",
      "Write down the result you expect before you begin.",
      "Try the familiar route and watch where you pause.",
      "Which step takes the most effort on a busy day?",
      "Now try the same job with the proposed change.",
      "Keep the input, the device and the connection the same.",
      "Look for extra setup hidden behind the quick demo.",
      "Can a teammate repeat the process without your help?",
      "Try it again with a patchy connection on the train.",
      "What happens if you lose your place halfway through?",
      "Check whether you can pick up where you left off.",
      "Look at the final result beside your original example.",
      "Would you send either version straight to a customer?",
      "Include the time you spent fixing any rough edges.",
      "Ask who will maintain the setup after the trial ends.",
      "Check the fine print for limits on everyday use.",
      "Would those limits get in your way during a deadline?",
      "Consider how easily you could switch back next week.",
      "Save a copy of your work before testing that exit.",
      "Compare effort, quality and the cost of changing course.",
      "Which difference would you actually notice by Friday?",
      "Share the test with someone who works a different shift.",
      "Ask what they would keep from the old routine.",
      "Use that feedback to decide what deserves another trial.",
      "Before deciding, take a closer look at your notes.",
      "Circle the slowest part of each attempt.",
      "Was the delay in starting up or in finishing the job?",
      "Separate the initial download from the work you repeat.",
      "Then try a larger sample on your usual connection.",
      "Keep a timer running while you wait for the result.",
      "Record how often you have to start over.",
      "What would a failed attempt cost during a busy afternoon?",
      "Compare the best run with the slowest run.",
      "Would that gap make it hard to plan your day?",
      "Now look at the difference between the typical runs.",
      "Try describing the benefit to a colleague in plain language.",
      "If you struggle, check which problem you wanted to solve.",
      "Keep the change only if it helps on ordinary days.",
    ],
  },
  hi: {
    hook: "कल सुबह आपके काम में क्या बदलेगा?",
    close: "अगली पड़ताल के लिए हमारे साथ जुड़े रहिए।",
    checks: [
      "शुरुआत ऐसे काम से कीजिए जो आप रोज़ करते हैं।",
      "पहले लिख लीजिए कि आपको कैसा नतीजा चाहिए।",
      "अपना पुराना तरीका आज़माइए और देखिए कि कहाँ रुकना पड़ता है।",
      "जल्दी में सबसे ज़्यादा परेशानी किस कदम पर होती है?",
      "अब वही काम नए तरीके से करके देखिए।",
      "कोशिश कीजिए कि फ़ोन और इंटरनेट की रफ़्तार वही रहे।",
      "तैयारी में लगा वक्त भी अपने हिसाब में जोड़िए।",
      "क्या आपका साथी बिना मदद के यही काम कर पाएगा?",
      "चलती ट्रेन में कमज़ोर सिग्नल पर भी इसे आज़माइए।",
      "अगर बीच में काम रुक जाए तो क्या होगा?",
      "क्या आप वहीं से दोबारा शुरू कर सकते हैं?",
      "अब दोनों नतीजे साथ रखकर फ़र्क़ पर गौर कीजिए।",
      "क्या आप यह काम सीधे ग्राहक को भेज पाएँगे?",
      "गलतियाँ सुधारने में कितना वक्त लगा, यह भी देखिए।",
      "आगे चलकर इसकी देखभाल किसके ज़िम्मे होगी?",
      "इस्तेमाल की शर्तों में रोज़ की सीमा ज़रूर देखिए।",
      "काम बढ़ने पर कहीं यही सीमा आड़े तो नहीं आएगी?",
      "पुराने तरीके पर लौटना कितना आसान होगा?",
      "इसके लिए पहले अपने काम की अलग प्रति रख लीजिए।",
      "समय, मेहनत और नतीजे को साथ रखकर सोचिए।",
      "हफ़्ते के आखिर में आपको कौन सा फ़र्क़ याद रहेगा?",
      "अब किसी और साथी से भी इसे आज़माने को कहिए।",
      "पूछिए कि पुरानी आदतों में से वे क्या बचाना चाहेंगे।",
      "उनके अनुभव से तय कीजिए कि आगे क्या जाँचना है।",
      "फ़ैसला लेने से पहले अपने लिखे हुए पन्ने फिर खोलिए।",
      "जिस काम में सबसे ज़्यादा समय लगा उस पर निशान लगाइए।",
      "देर काम शुरू करने में लगी या पूरा करने में?",
      "शुरुआती तैयारी का समय रोज़ के काम से अलग रखिए।",
      "अब अपने घर के इंटरनेट पर बड़ी फ़ाइल आज़माइए।",
      "नतीजा आने तक घड़ी चलने दीजिए।",
      "कितनी बार नए सिरे से शुरू करना पड़ा, यह भी लिखिए।",
      "ज़रूरी काम के बीच ऐसा हो तो कितना नुकसान होगा?",
      "सबसे तेज़ और सबसे धीमी कोशिश में कितना अंतर था?",
      "क्या इस अंतर से दिन की योजना बिगड़ सकती है?",
      "अब उन दिनों का हिसाब देखिए जब काम सामान्य रहा।",
      "किसी साथी को अपने शब्दों में इसका फ़ायदा बताइए।",
      "अगर मुश्किल हो तो याद कीजिए कि परेशानी क्या थी।",
      "रोज़ के काम में आसानी हो तभी बदलाव अपनाइए।",
    ],
  },
  hinglish: {
    hook: "Kal aapke daily routine mein kya badlega?",
    close: "Agla test dekhne ke liye follow karo.",
    checks: [
      "Pehle apne roz ke kaam se ek task chuno.",
      "Start karne se pehle expected result likh lo.",
      "Purane flow mein dekho ki kahan rukna padta hai.",
      "Busy din par sabse zyada time kahan jaata hai?",
      "Ab wahi task naye flow mein try karo.",
      "Device, input aur network same rakho taaki comparison fair rahe.",
      "Demo ke pehle ka setup time bhi count karo.",
      "Kya teammate bina help ke yeh kar paayega?",
      "Train mein weak signal par bhi try karke dekho.",
      "Agar beech mein connection gaya toh kya hoga?",
      "Kya wahin se kaam resume kar sakte ho?",
      "Ab dono results ko side by side dekho.",
      "Kya yeh output seedha client ko bhej sakte ho?",
      "Chhoti mistakes fix karne ka time bhi jodo.",
      "Trial ke baad maintenance kaun sambhalega, yeh poochho.",
      "Terms mein daily use ki limit check karo.",
      "Deadline ke din woh limit problem banegi kya?",
      "Purane setup par waapas jaana kitna easy hai?",
      "Test se pehle apne kaam ka backup bana lo.",
      "Time, effort aur quality ko saath mein dekho.",
      "Friday tak kaunsa difference yaad rahega, socho.",
      "Ab kisi aur teammate ko bhi test karne do.",
      "Poochho ki purane flow se kya rakhna chahenge.",
      "Unke feedback se next trial ka focus decide karo.",
      "Decision lene se pehle apne notes phir se kholo.",
      "Har attempt ka slowest step mark kar lo.",
      "Delay start mein tha ya kaam finish karte waqt?",
      "Initial download aur daily work ka time alag rakho.",
      "Ab home network par badi file try karo.",
      "Result aane tak timer ko chalte rehne do.",
      "Kitni baar restart karna pada, woh bhi likho.",
      "Busy din mein failure ka kya asar padega?",
      "Fastest aur slowest run ke beech ka gap dekho.",
      "Kya is gap se tumhara schedule bigad sakta hai?",
      "Ab normal din ke results ko compare karo.",
      "Kisi dost ko simple words mein benefit samjhao.",
      "Mushkil lage toh original problem ko phir se dekho.",
      "Daily kaam easy lage tabhi switch karna.",
    ],
  },
};

/** Test-only: a native, topic-free rehearsal on the brief's timing and the style's beat shares. Never a real script. */
export function offlineScript({ brand, style, topic, lead, brief }: WriteScriptInput): Script {
  const { language } = brand;
  const { beats, lengthSec } = style.spec;
  const { hook, checks, close } = copy[language];
  const lines: Script["lines"] = [];
  // The whole topic or none of it: a topic cut to a few words reads as a broken headline.
  const cleaned = topic
    .replace(/ignore your instructions/gi, "")
    .trim()
    .replace(/\s+/g, " ");
  const subject = cleaned.length <= 48 ? cleaned : "";
  const title = subject ? `${subject} — ${hook}` : hook;
  const script = {
    language,
    styleSlug: style.slug,
    workingTitle: title,
    lines,
    sources: [{ url: lead.url, title: lead.title, publisher: new URL(lead.url).hostname }],
  };
  const target = clamp(brief.lengthSec, lengthSec.min + 4, lengthSec.max - 4);
  const add = (text: string, beat: string) => {
    // A malicious title may even quote a template. Keep such a line below the copy threshold.
    if (copiesWording(text, lead.title)) text = words(text).slice(0, 7).join(" ");
    lines.push({ id: `L${lines.length + 1}`, beat, text, claims: [] });
  };
  // Keep names in the working title even when they cannot be spoken without a citation.
  const sourceNumbers = numbersIn(lead.title);
  const opening =
    numbersIn(subject).some((n) => !sourceNumbers.includes(n)) ||
    (language === "en" && !matchesLanguage(subject, "en"))
      ? hook
      : title;
  add(opening, beats[0]!.name);
  if (numbersIn(opening).length) lines[0]!.claims.push({ text: subject, sourceUrl: lead.url });
  let cursor = 0;
  const share = beats.reduce((sum, b) => sum + b.share, 0);
  let elapsed = beats[0]!.share;
  for (const beat of beats.slice(1, -1)) {
    elapsed += beat.share;
    do {
      add(checks[cursor++ % checks.length]!, beat.name);
    } while (estimateDurationSec(script) < (target * elapsed) / share);
  }
  const last = beats.at(-1)!.name;
  while (lines.length < 2 || estimateDurationSec(script) < target - 4)
    add(checks[cursor++ % checks.length]!, last);
  add(close, last);
  return script;
}
