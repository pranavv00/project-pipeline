import { applyLookPack, type DesignTokens, type LookPackId, type QuotedScene } from "@studio/core";
import { LOOK_PACKS } from "./looks/registry";

/**
 * Sample content for the illustrated film parts. The simulations are real: the
 * machine halts, the points separate, and every move is legal. The race's
 * figures are invented for the demo and say so.
 */

/** Loudness that rises and falls like speech: syllables inside phrases, with breaths between. */
const levels = Array.from({ length: 120 }, (_, i) => {
  const syllable = Math.abs(Math.sin(i * 0.61)) * (0.62 + 0.38 * Math.sin(i * 1.73));
  const phrase = Math.max(0, Math.sin((i % 47) / 15)) ** 0.5;
  return Math.round(Math.max(0.03, Math.min(1, syllable * phrase)) * 100) / 100;
});

const beaver = {
  tape: "0",
  start: "A",
  rules: [
    { state: "A", read: "0", write: "1", move: "R", next: "B" },
    { state: "A", read: "1", write: "1", move: "L", next: "B" },
    { state: "B", read: "0", write: "1", move: "L", next: "A" },
    { state: "B", read: "1", write: "1", move: "R", next: "HALT" },
  ],
} as const;

const points = [
  { x: -0.75, y: 0.1, label: 0 },
  { x: -0.4, y: 0.85, label: 0 },
  { x: -0.85, y: -0.45, label: 0 },
  { x: -0.1, y: 0.62, label: 0 },
  { x: 0.4, y: 0.9, label: 0 },
  { x: -0.45, y: 0.35, label: 0 },
  { x: -0.55, y: -0.25, label: 0 },
  { x: 0.8, y: 0.3, label: 1 },
  { x: 0.35, y: 0.12, label: 1 },
  { x: 0.1, y: -0.2, label: 1 },
  { x: 0.6, y: -0.5, label: 1 },
  { x: -0.1, y: -0.75, label: 1 },
  { x: 0.75, y: -0.1, label: 1 },
] as const;

// A pocket that opens toward the start, so the search has to back out of it.
const map = [
  "....................",
  "......#########.....",
  "..............#..#..",
  "..............#..#..",
  "..S...........#..#.G",
  "..............#..#..",
  "..............#..#..",
  "......#########..#..",
  ".................#..",
];

const code = `export function trainPerceptron(points, rate, maxUpdates) {
  let w = [0, 0];
  let b = 0;
  const misread = (p) => target(p) * (w[0] * p.x + w[1] * p.y + b) <= 1e-12;
  const states = [{ w, b, wrong: wrong(), point: null }];
  for (let i = 0; states.at(-1).wrong.length > 0; i = (i + 1) % points.length) {
    if (states.length > maxUpdates) return { states, settled: false };
    const p = points[i];
    if (!misread(p)) continue;
    const step = rate * target(p);
    w = [w[0] + step * p.x, w[1] + step * p.y];
    b += step;
    states.push({ w, b, wrong: wrong(), point: i });
  }
  return { states, settled: true };
}

/** Whether any straight line puts the two classes on opposite sides. */
export function linearlySeparable(points) {
  const ones = points.filter((p) => p.label);
  const zeros = points.filter((p) => !p.label);
  if (!ones.length || !zeros.length) return true;
  const apart = (nx, ny) => {
    const along = (ps) => ps.map((p) => p.x * nx + p.y * ny);
    const [a, z] = [along(ones), along(zeros)];
    return Math.min(...a) > Math.max(...z) || Math.min(...z) > Math.max(...a);
  };
  // If the hulls are apart, one of these directions separates them.
  return points.some((p, i) =>
    points.slice(i + 1).some((q) => {
      const [dx, dy] = [q.x - p.x, q.y - p.y];
      return apart(dx, dy) || apart(-dy, dx);
    }),
  );
}
`;

const goMoves = ["Q16", "D4", "Q3", "D16", "R5", "C10", "O17", "K4", "K10"];

export const FILM_ENGLISH = {
  portrait_initials: {
    props: {
      people: [
        { name: "Gottfried Leibniz", dates: "1646–1716", role: "Philosopher" },
        { name: "Ada Lovelace", dates: "1815–1852", role: "Mathematician" },
        { name: "Alan Turing", dates: "1912–1954", role: "Computer scientist" },
      ],
    },
    narration: "Leibniz, Lovelace and Turing each asked it in their own way.",
  },
  script_scroll: {
    props: {
      title: "How this film was written",
      lines: [
        { heading: "Hook", text: "Everything you are about to see was drawn by code." },
        { text: "Every word was written by a machine." },
        { text: "And this voice? It is not human either." },
        {
          heading: "1. The dream of reckoning",
          text: "Three centuries ago a philosopher imagined settling every argument by arithmetic.",
        },
        {
          text: "He built a machine of brass wheels that could add, subtract, multiply and divide.",
        },
        { text: "Each wheel carried its tens to the next, the way an odometer still does." },
        { text: "It jammed often. The idea did not." },
        {
          heading: "2. The imitation game",
          text: "Then came a tape, a head and a table of rules.",
        },
        { text: "With those three things a machine could compute anything that can be computed." },
        { text: "Nobody had built one yet." },
      ],
    },
    narration: "Every word was written by a machine.",
  },
  press_clipping: {
    props: {
      dateline: "Washington, July 1958",
      headline: "Navy shows a machine that learns by doing",
      deck: "After fifty tries it told left from right without being told how",
      mark: "learns by doing",
    },
    narration: "The papers called it a machine that learns by doing.",
  },
  year_rewind: { props: { from: 2026, to: 1950 }, narration: "Rewind to 1950." },
  odometer: {
    props: {
      label: "Errors on ImageNet in 2012, down from 26 the year before",
      value: 15.3,
      decimals: 1,
      unit: "percent of pictures",
    },
    narration: "The error rate fell to 15.3 percent.",
  },
  flash_montage: {
    props: {
      staticMs: 400,
      firstMs: 700,
      flashes: [
        { sceneId: "S901", frame: 70, year: "1703" },
        { sceneId: "S902", frame: 90, year: "1958" },
        { sceneId: "S903", frame: 100, year: "1966" },
        { sceneId: "S904", frame: 110, year: "2017" },
      ],
    },
    narration: "Three hundred years in four pictures.",
  },
  credits_roll: {
    props: {
      title: "How we taught machines to think",
      sections: [
        {
          heading: "Sources",
          rows: [
            { name: "Computing Machinery and Intelligence", detail: "Mind, 1950" },
            {
              name: "A Logical Calculus of the Ideas Immanent in Nervous Activity",
              detail: "Bulletin of Mathematical Biophysics, 1943",
            },
            { name: "Attention Is All You Need", detail: "NeurIPS, 2017" },
            { name: "Learning Representations by Back-propagating Errors", detail: "Nature, 1986" },
          ],
        },
      ],
      closing: "Drawn entirely in code",
    },
    narration: "These are the sources.",
  },
  code_scroll: {
    props: { files: [{ path: "packages/core/src/sim/perceptron.ts", code }] },
    narration: "Everything you are about to see was drawn by code.",
  },
  waveform_reveal: {
    props: { levels, word: "Not human" },
    narration: "And this voice? It is not human either.",
  },
  tape_machine: {
    props: { title: "Two states, four ones", ...beaver },
    narration: "Read a symbol, write a symbol, move one cell.",
  },
  state_machine: {
    props: {
      title: "A turnstile",
      states: ["Locked", "Open"],
      transitions: [
        { from: "Locked", on: "coin", to: "Open" },
        { from: "Open", on: "push", to: "Locked" },
        { from: "Locked", on: "push", to: "Locked" },
        { from: "Open", on: "coin", to: "Open" },
      ],
      start: "Locked",
      accept: ["Open"],
      inputs: ["push", "coin", "coin", "push", "coin"],
    },
    narration: "A coin opens it, and a push locks it again.",
  },
  gear_train: {
    props: {
      title: "Carrying the tens",
      gears: [
        { teeth: 10, label: "Units" },
        { teeth: 40, label: "Carry" },
        { teeth: 16, label: "Idler" },
        { teeth: 32, label: "Tens" },
      ],
    },
    narration: "Turn the small wheel and the large one follows.",
  },
  relay_bank: {
    props: { title: "Counting with switches", relays: 6, from: 35, steps: 8 },
    narration: "Every click is one more.",
  },
  neuron: {
    props: {
      title: "Should I take a coat?",
      inputs: [{ label: "Rain" }, { label: "Cold" }, { label: "Indoors", weight: -2 }],
      threshold: 2,
      output: "Coat",
      cases: [
        [1, 0, 0],
        [0, 1, 0],
        [1, 1, 1],
        [1, 1, 0],
      ],
    },
    narration: "It fires only when enough of its inputs do.",
  },
  perceptron: {
    props: {
      title: "Learning a line",
      classes: ["Left marks", "Right marks"],
      points: points.map((p) => ({ ...p })),
    },
    narration: "Every mistake moves the line a little.",
  },
  layered_net: {
    props: {
      title: "One pass forward",
      layers: [5, 7, 6, 3],
      layerNames: ["Pixels", "Edges", "Shapes", "Answer"],
      outputs: ["Cat", "Dog", "Bird"],
      inputs: [0.9, -0.4, 0.7, 0.2, -0.8],
      weightSeed: 5,
    },
    narration: "The signal passes from layer to layer.",
  },
  graph_search: {
    props: { title: "Finding a way through", map },
    narration: "It looks where the goal seems nearest first.",
  },
  board: {
    props: {
      title: "Straight to the middle",
      game: "go",
      moves: goMoves,
      mark: { move: 9, label: "Nobody expected it" },
      msPerMove: 420,
    },
    narration: "Then it played a move nobody expected.",
  },
  attention_arcs: {
    props: {
      title: "What does it refer to?",
      words: ["The", "cat", "sat", "because", "it", "was", "tired"],
      queries: [
        { word: 2, weights: [0.05, 0.6, 0.15, 0.05, 0.05, 0.02, 0.08] },
        { word: 4, weights: [0.04, 0.62, 0.06, 0.04, 0.08, 0.04, 0.12] },
      ],
    },
    narration: "To read it, the model looks back at the cat.",
  },
  token_stream: {
    props: {
      title: "One word at a time",
      prompt: "It all began with a single",
      steps: [
        {
          candidates: [
            { word: "question", p: 0.46 },
            { word: "idea", p: 0.21 },
            { word: "machine", p: 0.11 },
            { word: "step", p: 0.08 },
          ],
          chosen: "question",
        },
        {
          candidates: [
            { word: "about", p: 0.38 },
            { word: "that", p: 0.24 },
            { word: "in", p: 0.12 },
            { word: "asked", p: 0.09 },
          ],
          chosen: "about",
        },
        {
          candidates: [
            { word: "thinking", p: 0.33 },
            { word: "machines", p: 0.29 },
            { word: "numbers", p: 0.1 },
            { word: "language", p: 0.07 },
          ],
          chosen: "thinking",
        },
      ],
    },
    narration: "It only ever guesses the next word.",
  },
  chat_window: {
    props: {
      title: "Terminal 4",
      people: { person: "Visitor", machine: "Program" },
      messages: [
        { from: "person", text: "I feel nobody listens to me." },
        { from: "machine", text: "Why do you feel nobody listens to you?" },
        { from: "person", text: "You just did." },
      ],
    },
    narration: "It only turned her words around.",
  },
  bar_race: {
    props: {
      title: "Papers a year, by field",
      unit: "thousands",
      years: [2010, 2013, 2016, 2019, 2022],
      series: [
        { name: "Expert systems", values: [9, 8, 7, 6, 5] },
        { name: "Robotics", values: [7, 9, 12, 16, 21] },
        { name: "Neural networks", values: [3, 6, 15, 38, 64], highlight: true },
        { name: "Search", values: [6, 7, 8, 9, 10] },
        { name: "Vision", values: [5, 8, 14, 24, 33] },
      ],
      source: "demo figures",
      msPerYear: 600,
    },
    narration: "Then neural networks overtook everything.",
  },
} as const;

export const FILM_HINDI = {
  portrait_initials: {
    props: {
      people: [
        { name: "गॉटफ़्रीड लाइबनित्स", dates: "1646–1716", role: "दार्शनिक" },
        { name: "एडा लवलेस", dates: "1815–1852", role: "गणितज्ञ" },
        { name: "एलन ट्यूरिंग", dates: "1912–1954", role: "कंप्यूटर वैज्ञानिक" },
      ],
    },
    narration: "तीनों ने यही सवाल अपने ढंग से पूछा।",
  },
  script_scroll: {
    props: {
      title: "यह फ़िल्म कैसे लिखी गई",
      lines: [
        { heading: "शुरुआत", text: "जो आप देखने वाले हैं वह सब कोड ने बनाया है।" },
        { text: "हर शब्द एक मशीन ने लिखा है।" },
        { text: "और यह आवाज़? यह भी इंसान की नहीं है।" },
        {
          heading: "1. गणना का सपना",
          text: "तीन सदी पहले एक दार्शनिक ने हर बहस को गणित से सुलझाने का सपना देखा।",
        },
        { text: "उसने पीतल के पहियों की एक मशीन बनाई जो जोड़ और घटा सकती थी।" },
        { text: "मशीन अक्सर अटकती थी। विचार नहीं अटका।" },
      ],
    },
    narration: "हर शब्द एक मशीन ने लिखा है।",
  },
  press_clipping: {
    props: {
      dateline: "वॉशिंगटन, जुलाई 1958",
      headline: "नौसेना ने दिखाई करके सीखने वाली मशीन",
      deck: "पचास कोशिशों के बाद उसने बाएँ और दाएँ का फ़र्क़ पहचाना",
      mark: "सीखने वाली मशीन",
    },
    narration: "अख़बारों ने इसे सीखने वाली मशीन कहा।",
  },
  year_rewind: { props: { from: 2026, to: 1950 }, narration: "चलिए 1950 में लौटते हैं।" },
  odometer: {
    props: { label: "2012 में तस्वीरें पहचानने में ग़लती", value: 15.3, decimals: 1, unit: "प्रतिशत" },
    narration: "ग़लती घटकर 15.3 प्रतिशत रह गई।",
  },
  flash_montage: FILM_ENGLISH.flash_montage,
  credits_roll: {
    props: {
      title: "मशीनों ने सोचना कैसे सीखा",
      sections: [{ heading: "स्रोत", rows: FILM_ENGLISH.credits_roll.props.sections[0].rows }],
      closing: "पूरी तरह कोड से बनी",
    },
    narration: "ये रहे हमारे स्रोत।",
  },
  code_scroll: { ...FILM_ENGLISH.code_scroll, narration: "जो आप देख रहे हैं वह सब कोड ने बनाया है।" },
  waveform_reveal: {
    props: { levels, word: "इंसान नहीं" },
    narration: "और यह आवाज़? यह भी इंसान की नहीं है।",
  },
  tape_machine: {
    props: { title: "दो अवस्थाएँ, चार इक्के", ...beaver },
    narration: "एक अंक पढ़ो, एक लिखो, एक ख़ाना आगे बढ़ो।",
  },
  state_machine: {
    props: {
      title: "घूमने वाला गेट",
      states: ["बंद", "खुला"],
      transitions: [
        { from: "बंद", on: "सिक्का", to: "खुला" },
        { from: "खुला", on: "धक्का", to: "बंद" },
        { from: "बंद", on: "धक्का", to: "बंद" },
      ],
      start: "बंद",
      accept: ["खुला"],
      inputs: ["धक्का", "सिक्का", "धक्का", "सिक्का"],
    },
    narration: "सिक्का गेट खोलता है और धक्का उसे फिर बंद करता है।",
  },
  gear_train: {
    props: {
      title: "दहाई आगे बढ़ाना",
      gears: [
        { teeth: 12, label: "इकाई" },
        { teeth: 36, label: "दहाई" },
        { teeth: 24, label: "सैकड़ा" },
      ],
    },
    narration: "छोटा पहिया घुमाओ और बड़ा साथ चलता है।",
  },
  relay_bank: {
    props: { title: "स्विच से गिनती", relays: 5, from: 9, steps: 6 },
    narration: "हर क्लिक के साथ एक और।",
  },
  neuron: {
    props: {
      title: "एक न्यूरॉन",
      inputs: [{ label: "बारिश" }, { label: "ठंड" }],
      threshold: 2,
      output: "कोट",
      cases: [
        [0, 1],
        [1, 0],
        [1, 1],
      ],
    },
    narration: "यह तभी जागता है जब दोनों इनपुट मिलें।",
  },
  perceptron: {
    props: {
      title: "एक रेखा सीखना",
      classes: ["बाएँ निशान", "दाएँ निशान"],
      points: points.map((p) => ({ ...p })),
    },
    narration: "हर ग़लती रेखा को थोड़ा खिसकाती है।",
  },
  layered_net: {
    props: {
      title: "परत दर परत",
      layers: [4, 6, 3],
      layerNames: ["पिक्सल", "आकार", "जवाब"],
      outputs: ["बिल्ली", "कुत्ता", "चिड़िया"],
      inputs: [0.9, -0.4, 0.7, 0.2],
      weightSeed: 5,
    },
    narration: "संकेत एक परत से दूसरी परत में जाता है।",
  },
  graph_search: {
    props: { title: "रास्ता ढूँढना", map },
    narration: "यह पहले वहाँ देखता है जहाँ मंज़िल पास लगे।",
  },
  board: {
    props: {
      title: "एक अनोखी चाल",
      game: "chess",
      moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"],
      mark: { move: 5, label: "हमला शुरू" },
      msPerMove: 420,
    },
    narration: "फिर उसने ऐसी चाल चली जो किसी ने नहीं सोची थी।",
  },
  attention_arcs: {
    props: {
      title: "वह कौन है?",
      words: ["बिल्ली", "सो", "गई", "क्योंकि", "वह", "थकी", "थी"],
      queries: [{ word: 4, weights: [0.62, 0.06, 0.04, 0.04, 0.08, 0.12, 0.04] }],
    },
    narration: "वह को समझने के लिए मॉडल बिल्ली को देखता है।",
  },
  token_stream: {
    props: {
      title: "एक बार में एक शब्द",
      prompt: "यह सब शुरू हुआ एक छोटे से",
      steps: [
        {
          candidates: [
            { word: "सवाल", p: 0.46 },
            { word: "विचार", p: 0.21 },
            { word: "कमरे", p: 0.11 },
          ],
          chosen: "सवाल",
        },
        {
          candidates: [
            { word: "से", p: 0.71 },
            { word: "पर", p: 0.12 },
            { word: "के", p: 0.08 },
          ],
          chosen: "से",
        },
      ],
    },
    narration: "यह बस अगला शब्द बूझता है।",
  },
  chat_window: {
    props: {
      title: "टर्मिनल 4",
      people: { person: "मेहमान", machine: "प्रोग्राम" },
      messages: [
        { from: "person", text: "मेरी कोई नहीं सुनता।" },
        { from: "machine", text: "आपको क्यों लगता है कि कोई नहीं सुनता?" },
      ],
    },
    narration: "इसने बस बात को घुमा दिया।",
  },
  bar_race: {
    props: {
      title: "हर साल छपे शोध पत्र",
      unit: "हज़ार",
      years: [2010, 2016, 2022],
      series: [
        { name: "रोबोटिक्स", values: [7, 12, 21] },
        { name: "न्यूरल नेटवर्क", values: [3, 15, 64], highlight: true },
        { name: "खोज", values: [6, 8, 10] },
        { name: "विज़न", values: [5, 14, 33] },
      ],
      source: "डेमो आँकड़े",
    },
    narration: "फिर न्यूरल नेटवर्क सबसे आगे निकल गए।",
  },
} as const;

/** The scenes the flash_montage sample shows, each in the look of its own era. */
export const QUOTED: {
  id: string;
  look: LookPackId;
  component: "chapter_title" | "press_clipping" | "chat_window" | "layered_net";
}[] = [
  { id: "S901", look: "engraving", component: "chapter_title" },
  { id: "S902", look: "photo_print", component: "press_clipping" },
  { id: "S903", look: "crt_green", component: "chat_window" },
  { id: "S904", look: "neural_navy", component: "layered_net" },
];
export function quotedLook(
  brand: DesignTokens,
  look: LookPackId,
): Pick<QuotedScene, "tokens" | "texture"> {
  return applyLookPack(brand, LOOK_PACKS[look]);
}
