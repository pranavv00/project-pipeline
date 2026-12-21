import {
  COMPONENT_IDS,
  RENDER_FPS,
  RenderInput,
  type AspectRatio,
  type CaptionToken,
  type ComponentId,
  type ComponentInput,
  type DesignTokens,
  type Language,
  type QuotedScene,
  type StyleSpec,
  type TimedScene,
  type VoicedLine,
} from "@studio/core";
import { sampleSceneMs } from "./busiest";
import { FILM_ENGLISH, FILM_HINDI, QUOTED, quotedLook } from "./samples-film";
import { previewScript, type PreviewScene } from "./style-previews";
import { tokensForStyle } from "./tokens";

/**
 * Sample content written for this project: a made-up day of tech news, so a
 * style can be previewed with no third-party material. Every figure is
 * invented for the demo and every name is generic.
 */

/** The film samples are constants, so their lists are read-only until a scene copies them. */
type Frozen<T> = T extends object ? { readonly [P in keyof T]: Frozen<T[P]> } : T;
type Sample<K extends ComponentId> = { props: Frozen<ComponentInput[K]>; narration: string };
type Samples = { [K in ComponentId]: Sample<K> };

const ENGLISH: Samples = {
  ...FILM_ENGLISH,
  chapter_title: {
    props: {
      number: 1,
      title: "The Dream of Reckoning",
      years: { from: 1703, to: 1854 },
      ruler: { from: 1600, to: 2024 },
    },
    narration: "The Dream of Reckoning",
  },
  name_card: {
    props: { name: "Ada Lovelace", role: "Writer and mathematician", dates: "1843" },
    narration: "Ada Lovelace",
  },
  typewriter_page: {
    props: { text: "A machine could weave algebra." },
    narration: "A machine could weave algebra.",
  },
  headline_card: {
    props: {
      kicker: "Today in tech",
      headline: "India's UPI crossed 20 billion payments in one month",
      subhead: "The first time any real-time payment network has done it",
    },
    narration: "India's UPI just crossed 20 billion payments in a single month.",
  },
  kinetic_captions: {
    props: { highlight: ["open", "free"] },
    narration: "The new model is open, it is free, and it runs on a laptop.",
  },
  lower_third: {
    props: { name: "Priya Raman", role: "Head of Engineering, a Pune fintech" },
    narration: "Priya Raman runs engineering at a fintech in Pune.",
  },
  stat_callout: {
    props: {
      value: "₹1,240 Cr",
      label: "Raised by Indian AI startups this quarter",
      delta: "+38% in a year",
      direction: "up",
    },
    narration: "Indian AI startups raised ₹1,240 crore this quarter, up 38 percent.",
  },
  bar_chart: {
    props: {
      title: "Developers on the platform, by city",
      unit: "lakh",
      bars: [
        { label: "Bengaluru", value: 14.2, highlight: true },
        { label: "Hyderabad", value: 9.1, highlight: false },
        { label: "Pune", value: 7.4, highlight: false },
        { label: "Delhi NCR", value: 6.8, highlight: false },
      ],
      source: "Studio demo data",
    },
    narration: "Bengaluru leads with 14.2 lakh developers, Hyderabad is next.",
  },
  line_chart: {
    props: {
      title: "Average phone data use per month",
      unit: "GB",
      xLabels: ["2019", "2020", "2021", "2022", "2023", "2024", "2025"],
      series: [
        { name: "India", values: [11, 13.5, 17, 19.5, 24, 27.5, 31] },
        { name: "Global average", values: [7, 8.5, 10, 12, 14, 16, 18] },
      ],
      source: "Studio demo data",
    },
    narration: "Data use per phone in India nearly tripled in six years.",
  },
  comparison: {
    props: {
      title: "Which laptop chip for developers?",
      left: {
        heading: "Chip A",
        points: ["18 hour battery", "Runs local models well", "Costs ₹20,000 more"],
      },
      right: {
        heading: "Chip B",
        points: ["Cheaper by a lot", "Better for gaming", "Runs hotter under load"],
      },
      verdict: "Chip A if you build, Chip B if you play",
    },
    narration: "Chip A lasts longer and runs models locally. Chip B is cheaper.",
  },
  bullet_list: {
    props: {
      title: "What changes this week",
      items: [
        "Login with passkeys is now the default",
        "Old API keys stop working on Friday",
        "Free tier gets 2x the build minutes",
      ],
    },
    narration: "Three changes: passkeys by default, old keys expire, and 2x build minutes.",
  },
  quote_card: {
    props: {
      quote:
        "We are not building a bigger model. We are building one that fits in your pocket and works without the internet.",
      attribution: "Product lead at a Bengaluru AI lab",
      source: "Launch event, 12 March",
    },
    narration: "Their product lead said the goal is a model that fits in your pocket.",
  },
  code_block: {
    props: {
      language: "typescript",
      code: 'const res = await fetch("/v2/pay", {\n  method: "POST",\n  body: JSON.stringify({ amount: 499 }),\n});\n\nif (!res.ok) throw new Error("payment failed");',
      caption: "The new endpoint needs only one call",
      highlightLines: [1],
    },
    narration: "The new version needs a single call to the payments endpoint.",
  },
  device_mockup: {
    props: {
      device: "phone",
      title: "Bill splitter",
      lines: ["Dinner at Koramangala", "₹2,400 split four ways", "Everyone pays ₹600 by UPI"],
      badge: "New in v3",
    },
    narration: "The update splits a bill and collects it by UPI in one tap.",
  },
  timeline: {
    props: {
      title: "How the outage unfolded",
      events: [
        { when: "09:12", what: "Payments start failing in two regions" },
        { when: "09:40", what: "Status page confirms the problem" },
        { when: "11:05", what: "A bad config change is rolled back" },
        { when: "11:30", what: "All services back to normal" },
      ],
    },
    narration: "Payments failed at 9:12 and were back by 11:30.",
  },
  map_callout: {
    props: { region: "india", place: "Hyderabad", note: "New data centre, live from June" },
    narration: "The new data centre is in Hyderabad and goes live in June.",
  },
  source_card: {
    props: {
      publisher: "Studio Demo Wire",
      headline: "Payments network reports a record month as small merchants sign up",
      date: "21 Dec 2026",
    },
    narration: "That figure comes from the network's own monthly report.",
  },
  end_card: {
    props: {
      cta: "Follow for tech news in 60 seconds, every day",
      nextTease: "Why your next phone may skip the SIM card",
    },
    narration: "Follow for tomorrow's update. See you then.",
  },
  flow_chain: {
    props: {
      title: "How a fee cut reaches you",
      steps: [
        { label: "Fee cut", detail: "2% to 1% on card payments", icon: "policy" },
        { label: "Shops save", detail: "₹10 on every ₹1,000", icon: "store" },
        { label: "You pay less", detail: "If shops pass it on", icon: "wallet" },
      ],
    },
    narration: "The fee is cut, shops save, and you may pay less.",
  },
  worked_math: {
    props: {
      title: "A ₹1,000 order",
      rows: [
        { label: "Order value", value: "₹1,000" },
        { label: "Old card fee at 2%", value: "₹20", op: "+" },
        { label: "New fee at 1%", value: "₹10", op: "-" },
      ],
      result: { label: "You save", value: "₹10" },
      note: "If the shop passes the whole cut on",
    },
    narration: "On a ₹1,000 order, the fee falls from ₹20 to ₹10.",
  },
  verdict_stamp: {
    props: {
      claim: "Your phone's camera is always recording you for ads",
      verdict: "false",
      basis: "Studio demo tests found no recording without the camera light on",
    },
    narration: "Is your camera always recording you? False.",
  },
  document_highlight: {
    props: {
      document: "Demo Pay Terms of Service",
      section: "§ 7.2, p. 14",
      excerpt:
        "We may use transaction data, including merchant names and amounts, to personalise offers shown to you and to our partners.",
      highlight: "shown to you and to our partners",
      plain: "What you buy can shape the ads partners show",
    },
    narration: "The terms say offers can be shown to you and to our partners.",
  },
};

const HINDI: Samples = {
  ...FILM_HINDI,
  chapter_title: {
    props: {
      number: 1,
      title: "गणना का सपना",
      years: { from: 1703, to: 1854 },
      ruler: { from: 1600, to: 2024 },
    },
    narration: "गणना का सपना",
  },
  name_card: {
    props: { name: "एडा लवलेस", role: "लेखिका और गणितज्ञ", dates: "1843" },
    narration: "एडा लवलेस",
  },
  typewriter_page: {
    props: { text: "मशीन बीजगणित बुन सकती थी।" },
    narration: "मशीन बीजगणित बुन सकती थी।",
  },
  headline_card: {
    props: {
      kicker: "आज की टेक ख़बर",
      headline: "UPI ने एक महीने में 20 अरब लेन-देन का आंकड़ा पार किया",
      subhead: "किसी भी रियल-टाइम पेमेंट नेटवर्क के लिए पहली बार",
    },
    narration: "UPI ने एक महीने में 20 अरब लेन-देन पार कर लिए।",
  },
  kinetic_captions: {
    props: { highlight: ["मुफ़्त"] },
    narration: "नया मॉडल मुफ़्त है और आपके लैपटॉप पर चलता है।",
  },
  lower_third: {
    props: { name: "प्रिया रमन", role: "इंजीनियरिंग प्रमुख, पुणे की एक फिनटेक" },
    narration: "प्रिया रमन पुणे की एक फिनटेक में इंजीनियरिंग संभालती हैं।",
  },
  stat_callout: {
    props: {
      value: "₹1,240 करोड़",
      label: "इस तिमाही भारतीय AI स्टार्टअप्स ने जुटाए",
      delta: "+38% एक साल में",
      direction: "up",
    },
    narration: "भारतीय AI स्टार्टअप्स ने इस तिमाही ₹1,240 करोड़ जुटाए।",
  },
  bar_chart: {
    props: {
      title: "शहर के हिसाब से डेवलपर",
      unit: "लाख",
      bars: [
        { label: "बेंगलुरु", value: 14.2, highlight: true },
        { label: "हैदराबाद", value: 9.1, highlight: false },
        { label: "पुणे", value: 7.4, highlight: false },
      ],
      source: "स्टूडियो डेमो डेटा",
    },
    narration: "बेंगलुरु 14.2 लाख डेवलपर के साथ सबसे आगे है।",
  },
  line_chart: {
    props: {
      title: "हर महीने फ़ोन पर औसत डेटा",
      unit: "GB",
      xLabels: ["2019", "2021", "2023", "2025"],
      series: [{ name: "भारत", values: [11, 17, 24, 31] }],
      source: "स्टूडियो डेमो डेटा",
    },
    narration: "छह साल में डेटा का इस्तेमाल लगभग तीन गुना हो गया।",
  },
  comparison: {
    props: {
      title: "डेवलपर के लिए कौन सा लैपटॉप?",
      left: { heading: "मॉडल A", points: ["18 घंटे की बैटरी", "लोकल मॉडल अच्छे चलते हैं"] },
      right: { heading: "मॉडल B", points: ["काफ़ी सस्ता", "गेमिंग के लिए बेहतर"] },
      verdict: "बनाना है तो A, खेलना है तो B",
    },
    narration: "मॉडल A ज़्यादा चलता है, मॉडल B सस्ता है।",
  },
  bullet_list: {
    props: {
      title: "इस हफ़्ते क्या बदला",
      items: [
        "पासकी से लॉगिन अब डिफ़ॉल्ट",
        "पुरानी API कुंजियाँ शुक्रवार से बंद",
        "फ़्री प्लान में 2 गुना बिल्ड मिनट",
      ],
    },
    narration: "तीन बदलाव हैं, पासकी, पुरानी कुंजियाँ और 2 गुना मिनट।",
  },
  quote_card: {
    props: {
      quote: "हम बड़ा मॉडल नहीं बना रहे। हम ऐसा मॉडल बना रहे हैं जो जेब में आ जाए और बिना इंटरनेट के चले।",
      attribution: "एक बेंगलुरु AI लैब के प्रोडक्ट प्रमुख",
    },
    narration: "उनका कहना है कि मॉडल जेब में आना चाहिए।",
  },
  code_block: {
    props: {
      language: "python",
      code: 'res = client.pay(amount=499)\nif not res.ok:\n    raise Error("भुगतान विफल")',
      caption: "नया तरीका, सिर्फ़ एक कॉल",
      highlightLines: [1],
    },
    narration: "नए वर्ज़न में सिर्फ़ एक कॉल लगती है।",
  },
  device_mockup: {
    props: {
      device: "browser",
      title: "बिल बाँटें",
      lines: ["कोरमंगला में डिनर", "₹2,400 चार लोगों में", "हर किसी के ₹600 UPI से"],
      badge: "नया",
    },
    narration: "नया अपडेट बिल को एक टैप में बाँट देता है।",
  },
  timeline: {
    props: {
      title: "आउटेज कैसे हुआ",
      events: [
        { when: "09:12", what: "दो इलाकों में पेमेंट रुके" },
        { when: "09:40", what: "स्टेटस पेज पर पुष्टि" },
        { when: "11:30", what: "सब कुछ सामान्य" },
      ],
    },
    narration: "पेमेंट 9:12 पर रुके और 11:30 तक लौट आए।",
  },
  map_callout: {
    props: { region: "india", place: "बेंगलुरु", note: "नया डेटा सेंटर, जून से चालू" },
    narration: "नया डेटा सेंटर बेंगलुरु में है।",
  },
  source_card: {
    props: {
      publisher: "स्टूडियो डेमो वायर",
      headline: "छोटे व्यापारियों के जुड़ने से पेमेंट नेटवर्क का रिकॉर्ड महीना",
      date: "21 दिसंबर 2026",
    },
    narration: "यह आंकड़ा नेटवर्क की अपनी मासिक रिपोर्ट से है।",
  },
  end_card: {
    props: {
      cta: "रोज़ की टेक ख़बर 60 सेकंड में, फ़ॉलो करें",
      nextTease: "क्या अगला फ़ोन बिना सिम कार्ड के आएगा?",
    },
    narration: "कल फिर मिलते हैं, फ़ॉलो करना न भूलें।",
  },
  flow_chain: {
    props: {
      title: "फ़ीस घटी तो आप तक कैसे पहुँचेगी",
      steps: [
        { label: "फ़ीस में कटौती", detail: "कार्ड पेमेंट पर 2% से 1%", icon: "policy" },
        { label: "दुकान की बचत", detail: "हर ₹1,000 पर ₹10", icon: "store" },
        { label: "आपका बिल घटा", detail: "अगर दुकान फ़ायदा दे", icon: "wallet" },
      ],
    },
    narration: "फ़ीस घटी, दुकान ने बचाया, और आपका बिल घट सकता है।",
  },
  worked_math: {
    props: {
      title: "₹1,000 का ऑर्डर",
      rows: [
        { label: "ऑर्डर की क़ीमत", value: "₹1,000" },
        { label: "पुरानी फ़ीस 2%", value: "₹20", op: "+" },
        { label: "नई फ़ीस 1%", value: "₹10", op: "-" },
      ],
      result: { label: "आपकी बचत", value: "₹10" },
      note: "अगर दुकान पूरी कटौती आगे बढ़ाए",
    },
    narration: "₹1,000 के ऑर्डर पर फ़ीस ₹20 से घटकर ₹10 हो जाती है।",
  },
  verdict_stamp: {
    props: {
      claim: "आपके फ़ोन का कैमरा विज्ञापनों के लिए हमेशा रिकॉर्ड करता है",
      verdict: "false",
      basis: "स्टूडियो के डेमो टेस्ट में कैमरा लाइट के बिना कोई रिकॉर्डिंग नहीं मिली",
    },
    narration: "क्या कैमरा हमेशा रिकॉर्ड करता है? ग़लत।",
  },
  document_highlight: {
    props: {
      document: "डेमो पे की सेवा शर्तें",
      section: "§ 7.2, पेज 14",
      excerpt:
        "हम लेन-देन की जानकारी, जिसमें दुकानों के नाम और रकम शामिल हैं, आपको और हमारे साझेदारों को दिखाए जाने वाले ऑफ़र के लिए इस्तेमाल कर सकते हैं।",
      highlight: "आपको और हमारे साझेदारों को दिखाए जाने वाले ऑफ़र",
      plain: "आपकी ख़रीदारी से साझेदारों के विज्ञापन तय हो सकते हैं",
    },
    narration: "शर्तों के मुताबिक़ ऑफ़र आपको और हमारे साझेदारों को दिखाए जा सकते हैं।",
  },
};

export function sampleFor<K extends ComponentId>(component: K, language: Language): Sample<K> {
  return (language === "hi" ? HINDI : ENGLISH)[component];
}

const NUMBER = /[\d₹%]/;

/**
 * A voiced line with even word timing, for previews and tests. The real
 * timings come from the voice provider. Numbers are highlighted as the
 * captions stage does, and "₹1,240 crore" stays one token.
 */
export function sampleVoicedLine(
  lineId: string,
  text: string,
  startMs: number,
  endMs: number,
): VoicedLine {
  const words = text.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const word of words) {
    const prev = tokens.at(-1);
    if (prev && NUMBER.test(prev) && /^(crore|lakh|करोड़|लाख)/i.test(word))
      tokens[tokens.length - 1] = `${prev} ${word}`;
    else tokens.push(word);
  }
  const span = (endMs - startMs) / tokens.length;
  const captions: CaptionToken[] = tokens.map((t, i) => ({
    text: t,
    startMs: Math.round(startMs + i * span),
    endMs: Math.round(startMs + (i + 1) * span),
    highlight: NUMBER.test(t),
  }));
  return {
    lineId,
    startMs,
    endMs,
    spokenText: text,
    words: captions.map(({ text: t, startMs: s, endMs: e }) => ({ text: t, startMs: s, endMs: e })),
    captions,
  };
}

/** The scenes the flash_montage sample shows, on their own clocks and in their own looks. */
function sampleQuotes({ language, tokens }: { language: Language; tokens: DesignTokens }) {
  return QUOTED.map(({ id, look, component }): QuotedScene => {
    const { props, narration } = sampleFor(component, language);
    const endMs = sampleSceneMs(component, props);
    const scene: TimedScene = {
      id,
      component,
      props,
      transition: "cut",
      lineIds: ["L901"],
      startMs: 0,
      endMs,
    };
    return {
      scene,
      lines: [sampleVoicedLine("L901", narration, 0, endMs - 200)],
      ...quotedLook(tokens, look),
    };
  });
}

/** Builds a render input from a list of components, one scene and one line each. */
export function sampleInput(options: {
  components: readonly ComponentId[];
  aspect: AspectRatio;
  tokens: DesignTokens;
  language: Language;
  captionStyle: RenderInput["captionStyle"];
  /** Left out, each scene lasts as long as its part needs to finish. */
  sceneMs?: number;
  transitions?: boolean;
}): RenderInput {
  const kinds = ["fade", "slide", "wipe", "cut"] as const;
  const scenes: TimedScene[] = [];
  const lines: VoicedLine[] = [];
  let startMs = 0;
  options.components.forEach((component, i) => {
    const sample = sampleFor(component, options.language);
    const endMs = startMs + (options.sceneMs ?? sampleSceneMs(component, sample.props));
    const lineId = `L${i + 1}`;
    lines.push(sampleVoicedLine(lineId, sample.narration, startMs + 150, endMs - 250));
    scenes.push({
      id: `S${i + 1}`,
      component,
      props: sample.props,
      transition: options.transitions === false ? "cut" : kinds[i % kinds.length]!,
      lineIds: [lineId],
      startMs,
      endMs,
    });
    startMs = endMs;
  });
  const quoted = options.components.includes("flash_montage") && sampleQuotes(options);
  return RenderInput.parse({
    ...(quoted ? { quoted } : {}),
    aspect: options.aspect,
    fps: RENDER_FPS,
    durationMs: startMs,
    language: options.language,
    tokens: options.tokens,
    captionStyle: options.captionStyle,
    scenes,
    lines,
  });
}

/**
 * How long a preview scene holds for its narration: the reading pace of an
 * explainer voice (about 2.5 words a second in English, 2.2 in Hindi), with
 * room to land and breathe, and never under 2.4 seconds.
 */
export function previewSceneMs(narration: string, language: Language): number {
  const words = narration.split(/\s+/).filter(Boolean).length;
  const pace = language === "hi" ? 2.2 : 2.5;
  return Math.max(2400, Math.round(((words / pace) * 1000 + 900) / 100) * 100);
}

/** A render input from a written script: each scene holds for its narration. */
export function scriptInput(options: {
  scenes: readonly PreviewScene[];
  aspect: AspectRatio;
  tokens: DesignTokens;
  language: Language;
  captionStyle: RenderInput["captionStyle"];
}): RenderInput {
  const scenes: TimedScene[] = [];
  const lines: VoicedLine[] = [];
  let at = 0;
  options.scenes.forEach((s, i) => {
    const length = previewSceneMs(s.narration, options.language);
    const lineId = `L${i + 1}`;
    lines.push(sampleVoicedLine(lineId, s.narration, at + 200, at + length - 500));
    scenes.push({
      id: `S${i + 1}`,
      component: s.component,
      props: s.props,
      transition: s.transition,
      lineIds: [lineId],
      startMs: at,
      endMs: at + length,
    });
    at += length;
  });
  return RenderInput.parse({
    aspect: options.aspect,
    fps: RENDER_FPS,
    durationMs: at,
    language: options.language,
    tokens: options.tokens,
    captionStyle: options.captionStyle,
    scenes,
    lines,
  });
}

/**
 * What a style looks like, from our own demo text. A style with a look plays
 * its scripted preview in the look, wearing the brand's name and handle;
 * any other style plays its components in order, ending on the end card,
 * in the brand's own tokens.
 */
export function stylePreview(
  style: Pick<StyleSpec, "components" | "captionStyle" | "look">,
  tokens: DesignTokens,
  aspect: AspectRatio,
  language: Language = "en",
): RenderInput {
  const script = style.look ? previewScript(style.look, language) : undefined;
  if (style.look && script) {
    return scriptInput({
      scenes: script,
      aspect,
      tokens: tokensForStyle(tokens, style),
      language,
      captionStyle: style.captionStyle,
    });
  }
  const body = style.components.filter((c) => c !== "end_card");
  const components = style.components.includes("end_card") ? [...body, "end_card" as const] : body;
  return sampleInput({
    components,
    aspect,
    tokens: style.look ? tokensForStyle(tokens, style) : tokens,
    language,
    captionStyle: style.captionStyle,
    sceneMs: 2500,
  });
}

/** Every component back to back, for Remotion Studio. */
export function showcaseInput(
  tokens: DesignTokens,
  aspect: AspectRatio,
  language: Language = "en",
): RenderInput {
  return sampleInput({
    components: COMPONENT_IDS,
    aspect,
    tokens,
    language,
    captionStyle: "word_by_word",
  });
}
