import type { ComponentId, ComponentInput, Language, SceneTransition } from "@studio/core";

/**
 * A scripted preview per style look: a short video in the style's beat order,
 * written for this project. Every figure, name and document is invented for
 * the demo; nothing quotes a real publisher. The Styles screen and the proof
 * stills play these.
 */

export interface PreviewScene<K extends ComponentId = ComponentId> {
  component: K;
  props: ComponentInput[K];
  narration: string;
  transition: SceneTransition;
}

type Script = { [L in "en" | "hi"]: PreviewScene[] } & {
  /** The cover headline, 3 to 6 words, echoing the first frame. */
  cover: { [L in "en" | "hi"]: { headline: string; emphasis?: string } };
  /** The style's name as the series kicker on the cover. */
  series: { [L in "en" | "hi"]: string };
};

const scene = <K extends ComponentId>(
  component: K,
  transition: SceneTransition,
  narration: string,
  props: ComponentInput[K],
): PreviewScene => ({ component, props, narration, transition });

const ONE_CHART_PROOF: Script = {
  cover: {
    en: { headline: "Half of UPI is under ₹100", emphasis: "Half" },
    hi: { headline: "आधे UPI पेमेंट ₹100 से कम", emphasis: "आधे" },
  },
  series: { en: "One chart", hi: "एक चार्ट" },
  en: [
    scene("headline_card", "cut", "Half of all UPI payments are now under ₹100.", {
      kicker: "One chart",
      headline: "Half of all UPI payments are now under ₹100",
      emphasis: "Half",
    }),
    scene(
      "bar_chart",
      "fade",
      "Payments under ₹100 are 50 percent of the total. Bigger payments trail far behind.",
      {
        title: "Share of UPI payments, by size",
        unit: "%",
        bars: [
          { label: "Under ₹100", value: 50, highlight: true },
          { label: "₹100 to 500", value: 28 },
          { label: "₹500 to 2,000", value: 15 },
          { label: "Over ₹2,000", value: 7 },
        ],
        note: "Tea, metro and auto fares",
        source: "Studio demo data, 2025",
      },
    ),
    scene("line_chart", "fade", "That share climbed from 33 to 50 percent in four years.", {
      title: "Payments under ₹100, share by year",
      unit: "%",
      xLabels: ["2021", "2022", "2023", "2024", "2025"],
      series: [
        { name: "Under ₹100", values: [33, 38, 43, 47, 50] },
        { name: "Over ₹2,000", values: [14, 12, 10, 8, 7] },
      ],
      annotation: { at: 2, text: "QR codes at every stall" },
      source: "Studio demo data",
    }),
    scene("stat_callout", "cut", "The typical payment is now just ₹62, down ₹18.", {
      value: "₹62",
      label: "The typical UPI payment today",
      delta: "−₹18 since 2021",
      direction: "down",
    }),
    scene("end_card", "fade", "Save this chart for your next deck.", {
      cta: "Save this chart for your next deck",
      nextTease: "Next: who pays for free UPI",
    }),
  ],
  hi: [
    scene("headline_card", "cut", "अब आधे UPI पेमेंट ₹100 से कम के हैं।", {
      kicker: "एक चार्ट",
      headline: "अब आधे UPI पेमेंट ₹100 से कम के",
      emphasis: "आधे",
    }),
    scene("bar_chart", "fade", "₹100 से कम के पेमेंट कुल का 50 प्रतिशत हैं। बड़े पेमेंट बहुत पीछे हैं।", {
      title: "UPI पेमेंट, रकम के हिसाब से",
      unit: "%",
      bars: [
        { label: "₹100 से कम", value: 50, highlight: true },
        { label: "₹100 से 500", value: 28 },
        { label: "₹500 से 2,000", value: 15 },
        { label: "₹2,000 से ज़्यादा", value: 7 },
      ],
      note: "चाय, मेट्रो और ऑटो का किराया",
      source: "स्टूडियो डेमो डेटा, 2025",
    }),
    scene("line_chart", "fade", "चार साल में यह हिस्सा 33 से 50 प्रतिशत हो गया।", {
      title: "₹100 से कम के पेमेंट, हर साल",
      unit: "%",
      xLabels: ["2021", "2022", "2023", "2024", "2025"],
      series: [{ name: "₹100 से कम", values: [33, 38, 43, 47, 50] }],
      annotation: { at: 2, text: "हर ठेले पर QR कोड" },
      source: "स्टूडियो डेमो डेटा",
    }),
    scene("stat_callout", "cut", "आम पेमेंट अब सिर्फ़ ₹62 का है।", {
      value: "₹62",
      label: "आज एक आम UPI पेमेंट",
      delta: "2021 से −₹18",
      direction: "down",
    }),
    scene("end_card", "fade", "यह चार्ट सेव कर लीजिए।", {
      cta: "यह चार्ट अपनी अगली प्रेज़ेंटेशन के लिए सेव करें",
      nextTease: "अगली बार: मुफ़्त UPI का ख़र्च कौन उठाता है",
    }),
  ],
};

const POLICY_TO_WALLET: Script = {
  cover: {
    en: { headline: "Your next phone, ₹1,525 cheaper" },
    hi: { headline: "अगला फ़ोन ₹1,525 सस्ता" },
  },
  series: { en: "Policy to wallet", hi: "नीति से जेब तक" },
  en: [
    scene("stat_callout", "cut", "A ₹30,000 phone could get ₹1,525 cheaper.", {
      value: "−₹1,525",
      label: "Off a ₹30,000 phone under the proposed GST rate",
      delta: "18% → 12% GST",
      direction: "down",
    }),
    scene(
      "source_card",
      "fade",
      "A demo council proposal moves phones from the 18 percent slab to 12.",
      {
        publisher: "Studio Demo Gazette",
        headline: "Council proposes a lower GST slab for mobile phones",
        date: "From 1 April 2027",
      },
    ),
    scene(
      "flow_chain",
      "slide",
      "The slab is cut, brands reprice, shops drop the tag, and you pay less.",
      {
        title: "How it reaches your bill",
        steps: [
          { label: "GST cut", detail: "18% to 12%", icon: "policy" },
          { label: "Brands reprice", detail: "Less tax on each sale", icon: "factory" },
          { label: "Tag price drops", detail: "If shops pass it on", icon: "store" },
          { label: "You pay less", detail: "About 5% off", icon: "wallet" },
        ],
      },
    ),
    scene("worked_math", "slide", "Base price ₹25,424, plus 12 percent GST, comes to ₹28,475.", {
      title: "A ₹30,000 phone",
      rows: [
        { label: "Price before GST", value: "₹25,424" },
        { label: "GST at 12%", value: "₹3,051", op: "+" },
      ],
      result: { label: "New price", value: "₹28,475" },
      note: "Was ₹30,000 at 18%, if the cut is passed on",
    }),
    scene("comparison", "fade", "New buyers gain. Phones already bought do not.", {
      title: "Who is affected",
      left: {
        heading: "Affected",
        points: ["Anyone buying a new phone", "Phone brands and shops"],
      },
      right: { heading: "Not affected", points: ["Phones already bought", "Chargers and cases"] },
      verdict: "Effective from 1 April 2027",
    }),
    scene("end_card", "fade", "Follow to see what every rule costs you.", {
      cta: "Follow to see what every rule costs you",
      nextTease: "Next: what a repo rate cut does to your EMI",
    }),
  ],
  hi: [
    scene("stat_callout", "cut", "₹30,000 का फ़ोन ₹1,525 सस्ता हो सकता है।", {
      value: "−₹1,525",
      label: "प्रस्तावित GST दर पर ₹30,000 के फ़ोन पर बचत",
      delta: "GST 18% → 12%",
      direction: "down",
    }),
    scene("source_card", "fade", "डेमो काउंसिल के प्रस्ताव में फ़ोन 18 से 12 प्रतिशत स्लैब में आएँगे।", {
      publisher: "स्टूडियो डेमो गज़ट",
      headline: "मोबाइल फ़ोन के लिए कम GST स्लैब का प्रस्ताव",
      date: "1 अप्रैल 2027 से",
    }),
    scene("flow_chain", "slide", "स्लैब घटा, कंपनियों ने दाम बदले, दुकान ने टैग घटाया, आपने कम चुकाया।", {
      title: "आपके बिल तक कैसे पहुँचेगा",
      steps: [
        { label: "GST घटा", detail: "18% से 12%", icon: "policy" },
        { label: "नए दाम", detail: "हर बिक्री पर कम टैक्स", icon: "factory" },
        { label: "टैग सस्ता", detail: "अगर दुकान फ़ायदा दे", icon: "store" },
        { label: "आपकी बचत", detail: "लगभग 5% कम", icon: "wallet" },
      ],
    }),
    scene("worked_math", "slide", "बेस क़ीमत ₹25,424, उस पर 12 प्रतिशत GST, कुल ₹28,475।", {
      title: "₹30,000 का फ़ोन",
      rows: [
        { label: "GST से पहले क़ीमत", value: "₹25,424" },
        { label: "12% GST", value: "₹3,051", op: "+" },
      ],
      result: { label: "नई क़ीमत", value: "₹28,475" },
      note: "18% पर ₹30,000 था, अगर पूरा फ़ायदा मिले",
    }),
    scene("comparison", "fade", "नए ख़रीदारों को फ़ायदा, पहले से ख़रीदे फ़ोन पर नहीं।", {
      title: "किस पर असर",
      left: { heading: "असर", points: ["नया फ़ोन ख़रीदने वाले", "फ़ोन कंपनियाँ और दुकानें"] },
      right: { heading: "असर नहीं", points: ["पहले से ख़रीदे फ़ोन", "चार्जर और कवर"] },
      verdict: "1 अप्रैल 2027 से लागू",
    }),
    scene("end_card", "fade", "हर नियम का आपकी जेब पर असर जानने के लिए फ़ॉलो करें।", {
      cta: "हर नियम का आपकी जेब पर असर, फ़ॉलो करें",
      nextTease: "अगली बार: रेपो रेट घटने से आपकी EMI पर असर",
    }),
  ],
};

const MYTH_VS_LEDGER: Script = {
  cover: {
    en: { headline: "₹2 on every UPI payment?", emphasis: "₹2" },
    hi: { headline: "हर UPI पेमेंट पर ₹2?", emphasis: "₹2" },
  },
  series: { en: "Myth vs ledger", hi: "अफ़वाह बनाम हिसाब" },
  en: [
    scene("verdict_stamp", "cut", "Forwarded everywhere: UPI will charge ₹2 per payment. False.", {
      claim: "UPI will charge you ₹2 on every payment from next month",
      verdict: "false",
      basis: "Only some wallet payments carry a fee, and the merchant pays it",
    }),
    scene("headline_card", "wipe", "There is a real fee. It just is not charged to you.", {
      kicker: "Why it spread",
      headline: "A real fee exists, but not for you",
      emphasis: "not for you",
    }),
    scene(
      "comparison",
      "cut",
      "The rule covers some wallet payments above ₹2,000, and merchants pay it.",
      {
        title: "The forward vs the rule",
        left: { heading: "The forward", points: ["₹2 on every payment", "Paid by you"] },
        right: {
          heading: "The rule",
          points: ["Some wallet payments over ₹2,000", "Paid by the merchant"],
        },
        verdict: "Bank to bank UPI stays free",
      },
    ),
    scene("stat_callout", "cut", "On a normal bank to bank payment, you pay ₹0.", {
      value: "₹0",
      label: "What you pay on a normal bank-to-bank UPI payment",
      direction: "flat",
    }),
    scene("source_card", "cut", "The payments body said so in its own circular.", {
      publisher: "Studio Demo Wire",
      headline: "Payments body: no charge to customers for bank account UPI payments",
      date: "21 Dec 2026",
    }),
    scene("end_card", "wipe", "Send this to the group that forwarded it.", {
      cta: "Send this to the group that forwarded it",
      nextTease: "Next: is your phone really listening?",
    }),
  ],
  hi: [
    scene("verdict_stamp", "cut", "हर जगह फ़ॉरवर्ड: UPI हर पेमेंट पर ₹2 लेगा। ग़लत।", {
      claim: "अगले महीने से UPI हर पेमेंट पर आपसे ₹2 लेगा",
      verdict: "false",
      basis: "फ़ीस सिर्फ़ कुछ वॉलेट पेमेंट पर है, और वह दुकानदार देता है",
    }),
    scene("headline_card", "wipe", "फ़ीस असली है, बस आपसे नहीं ली जाती।", {
      kicker: "क्यों फैली",
      headline: "फ़ीस असली है, पर आपके लिए नहीं",
      emphasis: "आपके लिए नहीं",
    }),
    scene("comparison", "cut", "नियम ₹2,000 से ऊपर के कुछ वॉलेट पेमेंट पर है, और दुकानदार चुकाता है।", {
      title: "फ़ॉरवर्ड बनाम नियम",
      left: { heading: "फ़ॉरवर्ड", points: ["हर पेमेंट पर ₹2", "आप चुकाएँगे"] },
      right: { heading: "नियम", points: ["₹2,000 से ऊपर कुछ वॉलेट पेमेंट", "दुकानदार चुकाता है"] },
      verdict: "बैंक से बैंक UPI मुफ़्त रहेगा",
    }),
    scene("stat_callout", "cut", "बैंक से बैंक पेमेंट पर आप ₹0 देते हैं।", {
      value: "₹0",
      label: "बैंक से बैंक UPI पेमेंट पर आपका ख़र्च",
      direction: "flat",
    }),
    scene("source_card", "cut", "पेमेंट संस्था ने अपने सर्कुलर में यही कहा है।", {
      publisher: "स्टूडियो डेमो वायर",
      headline: "पेमेंट संस्था: बैंक खाते से UPI पेमेंट पर ग्राहक से कोई शुल्क नहीं",
      date: "21 दिसंबर 2026",
    }),
    scene("end_card", "wipe", "यह उस ग्रुप में भेजिए जहाँ से फ़ॉरवर्ड आया था।", {
      cta: "यह उस ग्रुप में भेजें जहाँ से फ़ॉरवर्ड आया",
      nextTease: "अगली बार: क्या आपका फ़ोन सच में सुनता है?",
    }),
  ],
};

const MINUTE_IN_CODE: Script = {
  cover: {
    en: { headline: "Stop writing retry loops", emphasis: "retry loops" },
    hi: { headline: "रीट्राई लूप लिखना बंद", emphasis: "रीट्राई लूप" },
  },
  series: { en: "Minute in code", hi: "एक मिनट कोड" },
  en: [
    scene(
      "code_block",
      "cut",
      "Version 3 of the payments SDK now retries failed payments for you.",
      {
        language: "typescript",
        code: "await pay(order);\nawait pay(order, {\n  retry: 3,\n  key: order.id,\n});",
        removed: [1],
        added: [2, 3, 4, 5],
        caption: "Payments SDK v3 retries for you",
      },
    ),
    scene(
      "headline_card",
      "cut",
      "Until now every app wrote its own retry loop, and some charged twice.",
      {
        kicker: "The old way",
        headline: "Every app wrote its own retry loop",
        emphasis: "own retry loop",
      },
    ),
    scene("code_block", "cut", "Upgrading is one command, and our 42 tests passed.", {
      language: "shell",
      variant: "terminal",
      code: "$ pnpm add @demo/pay@3\n+ @demo/pay 3.0.0\n$ pnpm test\nPASS 42 tests in 1.8s",
      highlightLines: [4],
      caption: "Upgrade in one command",
    }),
    scene("stat_callout", "cut", "Double charges fell 73 percent across 1,200 demo orders.", {
      value: "−73%",
      label: "Double charges in our demo checkout",
      delta: "1,200 orders",
      direction: "down",
    }),
    scene("bullet_list", "cut", "The catch: you need Node 20, unique keys, and new webhooks.", {
      title: "The catch",
      items: ["Needs Node 20 or newer", "Keys must be unique per order", "Webhooks change shape"],
    }),
    scene("end_card", "cut", "Ship it, after you test your webhooks.", {
      cta: "Ship it, after you test your webhooks",
      nextTease: "Next: a three line fix for slow builds",
    }),
  ],
  hi: [
    scene("code_block", "cut", "पेमेंट SDK का वर्ज़न 3 अब फ़ेल पेमेंट ख़ुद दोबारा करता है।", {
      language: "typescript",
      code: "await pay(order);\nawait pay(order, {\n  retry: 3,\n  key: order.id,\n});",
      removed: [1],
      added: [2, 3, 4, 5],
      caption: "SDK v3 ख़ुद दोबारा कोशिश करता है",
    }),
    scene(
      "headline_card",
      "cut",
      "अब तक हर ऐप अपना रीट्राई लूप लिखता था, और कुछ दो बार पैसे काट लेते थे।",
      {
        kicker: "पुराना तरीका",
        headline: "हर ऐप अपना रीट्राई लूप ख़ुद लिखता था",
        emphasis: "रीट्राई लूप",
      },
    ),
    scene("code_block", "cut", "अपग्रेड एक कमांड का है, और हमारे 42 टेस्ट पास हुए।", {
      language: "shell",
      variant: "terminal",
      code: "$ pnpm add @demo/pay@3\n+ @demo/pay 3.0.0\n$ pnpm test\nPASS 42 tests in 1.8s",
      highlightLines: [4],
      caption: "एक कमांड में अपग्रेड",
    }),
    scene("stat_callout", "cut", "1,200 डेमो ऑर्डर में डबल चार्ज 73 प्रतिशत घटे।", {
      value: "−73%",
      label: "हमारे डेमो चेकआउट में डबल चार्ज",
      delta: "1,200 ऑर्डर",
      direction: "down",
    }),
    scene("bullet_list", "cut", "शर्तें: Node 20, हर ऑर्डर की अलग की, और नए वेबहुक।", {
      title: "शर्तें",
      items: ["Node 20 या नया चाहिए", "हर ऑर्डर की की अलग हो", "वेबहुक का ढाँचा बदला"],
    }),
    scene("end_card", "cut", "वेबहुक टेस्ट करके ही शिप करें।", {
      cta: "वेबहुक टेस्ट करें, फिर शिप करें",
      nextTease: "अगली बार: धीमे बिल्ड का तीन लाइन का इलाज",
    }),
  ],
};

const PAPER_TRAIL: Script = {
  cover: {
    en: { headline: "Page 14 shares your spends", emphasis: "Page 14" },
    hi: { headline: "पेज 14 पर आपका ख़र्च", emphasis: "पेज 14" },
  },
  series: { en: "Paper trail", hi: "काग़ज़ी सबूत" },
  en: [
    scene(
      "document_highlight",
      "cut",
      "Page 14 of the new terms says your offers can be shown to you and to our partners.",
      {
        document: "Demo Pay Terms of Service",
        section: "§ 7.2 · p. 14",
        excerpt:
          "We may use transaction data, including merchant names and amounts, to personalise offers shown to you and to our partners.",
        highlight: "shown to you and to our partners",
        plain: "What you buy can shape the ads partners show",
      },
    ),
    scene("source_card", "fade", "The update was published today and takes effect in February.", {
      publisher: "Demo Pay",
      headline: "Updated Terms of Service, effective 1 February 2027",
      date: "21 Dec 2026",
    }),
    scene("quote_card", "fade", "And partners, by their own definition, includes advertisers.", {
      quote: "Partners means any company we work with to deliver offers, including advertisers.",
      attribution: "Demo Pay Terms, § 1.4 Definitions",
    }),
    scene(
      "bullet_list",
      "fade",
      "Merchant names can be shared, the opt-out moves, and old data is not covered.",
      {
        title: "What actually changes",
        items: [
          "Merchant names can be shared",
          "The opt-out moves to Settings",
          "Data from before February is not covered",
        ],
      },
    ),
    scene("end_card", "fade", "Read the full terms, linked below.", {
      cta: "Read the full terms, linked below",
      nextTease: "Next: what your credit report really shows",
    }),
  ],
  hi: [
    scene(
      "document_highlight",
      "cut",
      "नई शर्तों के पेज 14 पर लिखा है कि ऑफ़र आपको और हमारे साझेदारों को दिखाए जा सकते हैं।",
      {
        document: "डेमो पे की सेवा शर्तें",
        section: "§ 7.2 · पेज 14",
        excerpt:
          "हम लेन-देन की जानकारी, जिसमें दुकानों के नाम और रकम शामिल हैं, आपको और हमारे साझेदारों को दिखाए जाने वाले ऑफ़र के लिए इस्तेमाल कर सकते हैं।",
        highlight: "आपको और हमारे साझेदारों को दिखाए जाने वाले ऑफ़र",
        plain: "आपकी ख़रीदारी से साझेदारों के विज्ञापन तय हो सकते हैं",
      },
    ),
    scene("source_card", "fade", "यह बदलाव आज छपा है और फ़रवरी से लागू होगा।", {
      publisher: "डेमो पे",
      headline: "नई सेवा शर्तें, 1 फ़रवरी 2027 से लागू",
      date: "21 दिसंबर 2026",
    }),
    scene("quote_card", "fade", "और उनकी अपनी परिभाषा में साझेदारों में विज्ञापनदाता भी शामिल हैं।", {
      quote: "साझेदार का मतलब है कोई भी कंपनी जिसके साथ हम ऑफ़र देने के लिए काम करते हैं, विज्ञापनदाताओं समेत।",
      attribution: "डेमो पे शर्तें, § 1.4 परिभाषाएँ",
    }),
    scene(
      "bullet_list",
      "fade",
      "दुकानों के नाम साझा हो सकते हैं, ऑप्ट-आउट की जगह बदली, और पुराना डेटा शामिल नहीं।",
      {
        title: "असल में क्या बदला",
        items: ["दुकानों के नाम साझा हो सकते हैं", "ऑप्ट-आउट अब सेटिंग्स में", "फ़रवरी से पहले का डेटा शामिल नहीं"],
      },
    ),
    scene("end_card", "fade", "पूरी शर्तें नीचे दिए लिंक पर पढ़ें।", {
      cta: "पूरी शर्तें नीचे दिए लिंक पर पढ़ें",
      nextTease: "अगली बार: आपकी क्रेडिट रिपोर्ट में असल में क्या दिखता है",
    }),
  ],
};

export const STYLE_PREVIEWS: Record<string, Script> = {
  "one-chart-proof": ONE_CHART_PROOF,
  "policy-to-wallet": POLICY_TO_WALLET,
  "myth-vs-ledger": MYTH_VS_LEDGER,
  "minute-in-code": MINUTE_IN_CODE,
  "paper-trail": PAPER_TRAIL,
};

/** The cover for a look's preview: headline, emphasis and series kicker. */
export function previewCover(look: string, language: Language) {
  const script = STYLE_PREVIEWS[look];
  if (!script) return undefined;
  const lang = language === "hi" ? "hi" : "en";
  return { ...script.cover[lang], series: script.series[lang] };
}

/** The scripted preview for a look, in Hindi for Hindi, otherwise in English. */
export function previewScript(look: string, language: Language): PreviewScene[] | undefined {
  const script = STYLE_PREVIEWS[look];
  if (!script) return undefined;
  return language === "hi" ? script.hi : script.en;
}
