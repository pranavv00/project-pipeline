const A = "https://notices.example/india/app-store-listing-rules";
const B = "https://akashnet.example/india/availability";
const C = "https://lab.techin24.example/tests/hindi-pin-codes";
const D = "https://lab.techin24.example/tests/content-mapper";

const SRC = {
  [A]: { url: A, title: "Notice on app store listings", publisher: "Digital Markets Office" },
  [B]: { url: B, title: "Availability checker result log", publisher: "Akashnet" },
  [C]: { url: C, title: "Test log: Hindi and mixed-language addresses", publisher: "Tech in 24 Lab" },
  [D]: { url: D, title: "Test log: Content Mapper and a template typo", publisher: "Tech in 24 Lab" },
};

type Claim = { text: string; sourceUrl: string; figure?: { label: string; value: number; unit?: string } };
type Line = [beat: string, text: string, claims?: Claim[]];
const lines = (ls: Line[]) =>
  ls.map(([beat, text, claims], i) => ({ id: `L${i + 1}`, beat, text, claims: claims ?? [] }));
const c = (sourceUrl: string, text: string, figure?: Claim["figure"]): Claim =>
  figure ? { text, sourceUrl, figure } : { text, sourceUrl };

type Sc = [component: string, lineIds: number[], props: Record<string, unknown>, transition?: string];
const scenes = (ss: Sc[]) =>
  ss.map(([component, ids, props, transition], i) => ({
    id: `S${i + 1}`,
    component,
    props,
    lineIds: ids.map((n) => `L${n}`),
    transition: transition ?? (component === "end_card" ? "fade" : "cut"),
  }));

export const content: Record<string, { script: unknown; plan: unknown }> = {
  "India’s rules for app stores explained": {
    script: {
      language: "en",
      styleSlug: "news-in-24-hours",
      workingTitle: "India's new app store rule and your Friday build",
      sources: [SRC[A], SRC[B], SRC[C]],
      lines: lines([
        ["hook", "Your update goes in for review on Friday, 1 January. Does India's new app store rule catch it?", [c(A, "The rule starts on Friday 1 January 2027.")]],
        ["rundown", "Lead story: a listing rule for every app store in India with over 50 lakh monthly users.", [c(A, "The notice covers app stores with more than 50 lakh monthly users in India.", { label: "Monthly users that bring a store in scope", value: 50, unit: "lakh" })]],
        ["rundown", "From 1 January, each update sent for review needs a data-sharing declaration.", [c(A, "Updates submitted for review from 1 January 2027 need a declaration of the data they share.")]],
        ["rundown", "The submission date decides. Send it on 31 December and the old form still applies.", [c(A, "An update submitted on 31 December 2026 is reviewed under the old form.")]],
        ["rundown", "Story two. Satellite internet at PIN 341001 got us a waitlist, not an installation date.", [c(B, "Akashnet's checker put PIN code 341001 on a waitlist, with no installation appointment.")]],
        ["rundown", "The kit costs ₹33,000, paid once.", [c(B, "Akashnet lists the kit at ₹33,000 as a one-time payment.", { label: "Satellite kit, paid once", value: 33000, unit: "₹" })]],
        ["rundown", "A place in the queue takes a ₹1,000 deposit, and you get it back.", [c(B, "The waitlist deposit is ₹1,000 and refundable.", { label: "Refundable waitlist deposit", value: 1000, unit: "₹" })]],
        ["rundown", "Story three. In our Hindi address test, Mynah Speech 1.2 got the PIN exactly right 90% of the time.", [c(C, "Mynah Speech 1.2 transcribed the PIN exactly in 90% of Hindi clips.", { label: "Hindi clips with the PIN exact", value: 90, unit: "%" })]],
        ["rundown", "When speakers switched to English for the street, that fell to 70%.", [c(C, "In mixed Hindi and English clips the PIN was exact in 70%.", { label: "Mixed clips with the PIN exact", value: 70, unit: "%" })]],
        ["why it matters", "Back to the store rule. It adds one field to your release checklist, owned by whoever submits.", [c(A, "The declaration is a form field naming each third party that receives user data.")]],
        ["why it matters", "Leave it blank and the update comes back to you. It is not rejected outright.", [c(A, "A blank declaration means the store returns the update; it is not rejected.")]],
        ["why it matters", "Closed test tracks are exempt. The sideloading draft is only open for comment, until 15 February.", [c(A, "Closed testing tracks are exempt, and the sideloading draft takes public comments until 15 February 2027.")]],
        ["sign-off", "So if your team submits on or after 1 January, fill in the field before Friday.", [c(A, "The rule applies to updates submitted from 1 January 2027.")]],
        ["sign-off", "Tomorrow we check how the stores roll it out. Follow us for that."],
      ]),
    },
    plan: {
      styleSlug: "news-in-24-hours",
      scenes: scenes([
        ["headline_card", [1], { kicker: "Tech in 24", headline: "Your Friday build and India's new store rule", subhead: "Submitted on 1 January. Does the rule apply?" }],
        ["source_card", [2], { publisher: "Digital Markets Office", headline: "A listing rule for app stores with over 50 lakh monthly users in India", date: "18 Dec 2026" }],
        ["device_mockup", [3], { device: "browser", title: "Submit update for review", lines: ["Release notes", "Screenshots", "Data-sharing declaration", "Who receives user data, and why"], badge: "New field" }],
        ["timeline", [4], { title: "The submission date decides", events: [{ when: "31 Dec", what: "Submitted: reviewed on the old form" }, { when: "1 Jan", what: "Submitted: declaration required" }] }],
        ["source_card", [5], { publisher: "Akashnet", headline: "PIN 341001: waitlist, no installation date yet", date: "20 Dec 2026" }, "slide"],
        ["stat_callout", [6], { value: "₹33,000", label: "Satellite kit, paid once" }],
        ["stat_callout", [7], { value: "₹1,000", label: "Refundable waitlist deposit" }],
        ["source_card", [8], { publisher: "Tech in 24 Lab", headline: "Mynah Speech 1.2 got the PIN exactly right in 90% of Hindi clips" }, "slide"],
        ["stat_callout", [9], { value: "70%", label: "PIN exact when speakers mixed in English" }],
        ["bullet_list", [10], { title: "Your release checklist", items: ["Version and release notes", "Store screenshots", "Data-sharing declaration"] }, "wipe"],
        ["kinetic_captions", [11], { highlight: ["blank", "rejected"] }],
        ["bullet_list", [12], { title: "Not covered", items: ["Closed test tracks", "Sideloading: a draft, open for comment"] }],
        ["headline_card", [13], { kicker: "Before Friday", headline: "Submitting on 1 January? Fill in the field" }],
        ["end_card", [14], { cta: "Follow Tech in 24", handle: "@techin24", nextTease: "Tomorrow: how the stores roll it out" }],
      ]),
    },
  },

  "India’s satellite internet launch and network coverage": {
    script: {
      language: "en",
      styleSlug: "news-in-24-hours",
      workingTitle: "Can you book satellite internet at PIN 341001 yet?",
      sources: [SRC[B], SRC[A], SRC[D]],
      lines: lines([
        ["hook", "PIN 341001, rural Rajasthan, no fibre listed. Can this home book satellite internet today?", [c(B, "Akashnet's checker lists no fibre service for PIN code 341001 in Nagaur district, Rajasthan.")]],
        ["rundown", "We ran Akashnet's checker on 20 December. The answer: a waitlist, not an appointment.", [c(B, "The checker returned a waitlist for PIN code 341001 on 20 December 2026.")]],
        ["rundown", "The first installation slots there are planned for March 2027.", [c(B, "First installation slots in the area are planned for March 2027.")]],
        ["rundown", "The kit costs ₹33,000 up front. That buys the dish, the router and the mount.", [c(B, "The kit is a one-time ₹33,000 payment covering the dish, router and mounting hardware.", { label: "Kit: dish, router and mount", value: 33000, unit: "₹" })]],
        ["rundown", "Also today: large app stores in India want a data-sharing declaration from 1 January.", [c(A, "From 1 January 2027, updates submitted to app stores in scope need a data-sharing declaration.")]],
        ["rundown", "And TypeScript 6.1's nightly build can point an error back to the template you wrote.", [c(D, "In the TypeScript 6.1 nightly, the Content Mapper reported a template error at its template line.")]],
        ["why it matters", "Say you work remotely from that PIN code. Two charges sit on the order screen."],
        ["why it matters", "First, ₹1,000 holds your place. It is refundable and comes off the kit price later.", [c(B, "The waitlist deposit is ₹1,000, refundable and adjusted against the kit price.", { label: "Refundable waitlist deposit", value: 1000, unit: "₹" })]],
        ["why it matters", "Then the plan: ₹3,000 a month with no data cap, once the dish is installed.", [c(B, "The residential plan is ₹3,000 per month with no data cap.", { label: "Plan per month, no data cap", value: 3000, unit: "₹" })]],
        ["why it matters", "So budget the ₹33,000 kit separately from the monthly bill.", [c(B, "The kit price is ₹33,000, paid once.")]],
        ["sign-off", "Today's status for 341001: waitlist. Coverage results update weekly, so we check again tomorrow.", [c(B, "Coverage results for PIN code 341001 show a waitlist and are updated weekly.")]],
        ["sign-off", "Follow us for the next coverage update."],
      ]),
    },
    plan: {
      styleSlug: "news-in-24-hours",
      scenes: scenes([
        ["device_mockup", [1], { device: "phone", title: "Check availability", lines: ["PIN code: 341001", "Rural Rajasthan", "Fibre: none listed"], badge: "Can I book?" }],
        ["source_card", [2], { publisher: "Akashnet", headline: "PIN 341001: a waitlist, not an appointment", date: "20 Dec 2026" }],
        ["timeline", [3], { title: "PIN 341001", events: [{ when: "20 Dec 2026", what: "Waitlist only" }, { when: "Mar 2027", what: "First installation slots planned" }] }],
        ["stat_callout", [4], { value: "₹33,000", label: "Kit: dish, router and mount" }],
        ["source_card", [5], { publisher: "Digital Markets Office", headline: "App store updates need a data-sharing declaration from 1 January" }, "slide"],
        ["source_card", [6], { publisher: "Tech in 24 Lab", headline: "TypeScript 6.1 nightly points an error back to its template" }, "slide"],
        ["headline_card", [7], { kicker: "Why it matters", headline: "Two charges on one order screen" }, "wipe"],
        ["stat_callout", [8], { value: "₹1,000", label: "Refundable waitlist deposit" }],
        ["stat_callout", [9], { value: "₹3,000", label: "Plan per month, no data cap" }],
        ["bullet_list", [10], { title: "Budget them apart", items: ["Kit: ₹33,000, paid once", "Plan: ₹3,000 a month", "Deposit: comes off the kit"] }],
        ["headline_card", [11], { kicker: "Status today", headline: "PIN 341001: still a waitlist" }],
        ["end_card", [12], { cta: "Follow Tech in 24", handle: "@techin24", nextTease: "Tomorrow: PIN 341001 again" }],
      ]),
    },
  },

  "TypeScript’s Content Mapper and the misplaced error underline": {
    script: {
      language: "en",
      styleSlug: "news-in-24-hours",
      workingTitle: "TypeScript's Content Mapper sends the underline home",
      sources: [SRC[D], SRC[A], SRC[B]],
      lines: lines([
        ["hook", "A typo on line 3 of your template. So why is the underline on line 41?", [c(D, "Without a content mapper, the line 3 typo was reported at line 41 of the generated file.")]],
        ["rundown", "We tried TypeScript 6.1's nightly build with its experimental Content Mapper API.", [c(D, "The test used the TypeScript 6.1 nightly with the experimental Content Mapper API enabled.")]],
        ["rundown", "Add the tmpl-ts plugin, version 0.4, and the error lands on line 3, column 15.", [c(D, "With the tmpl-ts plugin 0.4, the error was reported at line 3, column 15 of the template.", { label: "Template line with the error", value: 3, unit: "line" })]],
        ["rundown", "That is right under the misspelled property, user.nmae, in the file you actually wrote.", [c(D, "The error was reported under the misspelled property user.nmae in card.tmpl.")]],
        ["rundown", "Also today: large app stores in India want a data-sharing declaration from 1 January.", [c(A, "From 1 January 2027, updates submitted to app stores in scope need a data-sharing declaration.")]],
        ["rundown", "And satellite internet at PIN 341001 is a waitlist for now, with a ₹33,000 kit.", [c(B, "Akashnet's checker shows a waitlist for PIN code 341001 and a kit price of ₹33,000.", { label: "Satellite kit at PIN 341001", value: 33000, unit: "₹" })]],
        ["why it matters", "The generated file runs to 64 lines you never edit. The template behind it has 9.", [c(D, "The generated file had 64 lines and the template 9 lines.")]],
        ["why it matters", "The API alone changes nothing you can see. You need a plugin that supplies the mapping.", [c(D, "The API alone changes nothing visible; a plugin has to supply the mapping.")]],
        ["why it matters", "And it is experimental, so the flag may change before a stable release.", [c(D, "The API is experimental and its flag may change before a stable release.")]],
        ["sign-off", "The fix is user.name, on line 3. Tomorrow we try the same test in another editor.", [c(D, "The typo was on line 3, where user.nmae stood in place of user.name.")]],
        ["sign-off", "Follow us to catch that one, and check your own templates today."],
      ]),
    },
    plan: {
      styleSlug: "news-in-24-hours",
      scenes: scenes([
        ["device_mockup", [1], { device: "browser", title: "card.tmpl", lines: ["<div class=\"card\">", "  <h2>Profile</h2>", "  {{ user.nmae }}"], badge: "Typo here" }],
        ["source_card", [2], { publisher: "Tech in 24 Lab", headline: "TypeScript 6.1 nightly with the experimental Content Mapper API" }],
        ["stat_callout", [3], { value: "Line 3", label: "Where the error lands with tmpl-ts 0.4" }],
        ["device_mockup", [4], { device: "browser", title: "card.tmpl", lines: ["{{ user.nmae }}", "Underlined: nmae", "The file you edit"], badge: "Mapped" }],
        ["source_card", [5], { publisher: "Digital Markets Office", headline: "App store updates need a data-sharing declaration from 1 January" }, "slide"],
        ["stat_callout", [6], { value: "₹33,000", label: "Satellite kit at PIN 341001, waitlist only" }],
        ["bullet_list", [7], { title: "Where the error was reported", items: ["Without the mapper: generated file", "With the mapper: your template"] }, "wipe"],
        ["headline_card", [8], { headline: "No plugin, no mapping" }],
        ["lower_third", [9], { name: "Content Mapper API", role: "Experimental: the flag may change" }],
        ["headline_card", [10], { kicker: "The fix", headline: "user.name, on line 3" }],
        ["end_card", [11], { cta: "Follow Tech in 24", handle: "@techin24", nextTease: "Tomorrow: the same test in another editor" }],
      ]),
    },
  },

  "Testing Hindi support in open speech models": {
    script: {
      language: "en",
      styleSlug: "explainer-with-charts",
      workingTitle: "Hindi voice notes and the PIN code that lost a digit",
      sources: [SRC[C]],
      lines: lines([
        ["hook", "Six digits at the end of an address. Say the address in Hindi with an English street name.", []],
        ["hook", "How many of those digits survive transcription? We tested one open speech model to find out.", []],
        ["context", "The model is Mynah Speech 1.2. Its weights are open, and its model card lists Hindi as supported.", [c(C, "Mynah Speech 1.2 has open weights and its model card lists Hindi as supported.")]],
        ["context", "12 speakers each read 10 made-up delivery addresses, twice.", [c(C, "12 speakers each recorded 10 fictional delivery addresses two times.")]],
        ["context", "One take all in Hindi. The other with the street name said in English.", []],
        ["context", "Across all the voices, that is 120 clips in Hindi and another 120 mixed.", [c(C, "The test produced 120 Hindi clips and 120 mixed clips from the same speakers.", { label: "Clips per condition", value: 120 })]],
        ["context", "Everyone agreed to be recorded, and no real address was used.", [c(C, "All speakers gave consent and no real addresses were used.")]],
        ["the numbers", "First, the word error rate: the share of words the model got wrong.", []],
        ["the numbers", "On Hindi clips it was 8%. On mixed clips it was 15%, close to double.", [c(C, "Word error rate was 8% on Hindi clips.", { label: "Hindi", value: 8, unit: "%" }), c(C, "Word error rate was 15% on mixed clips.", { label: "Mixed", value: 15, unit: "%" })]],
        ["the numbers", "But a delivery app cares about one thing more than the sentence: the PIN code.", []],
        ["the numbers", "Hindi clips got the PIN exactly right in 108 of 120 tries. That is 90%.", [c(C, "The PIN was transcribed exactly in 108 of 120 Hindi clips, 90%.", { label: "Hindi", value: 90, unit: "%" })]],
        ["the numbers", "Mixed clips managed 84 of 120, which is 70%.", [c(C, "The PIN was transcribed exactly in 84 of 120 mixed clips, 70%.", { label: "Mixed", value: 70, unit: "%" })]],
        ["the numbers", "Put plainly, one Hindi PIN in ten came out wrong. For mixed speech it was three in ten.", []],
        ["the numbers", "The most common slip was a repeated digit merged into one. A spoken double zero became a single zero.", [c(C, "The most frequent PIN error was a repeated digit collapsed into one, such as a double zero written as a single zero.")]],
        ["what it means", "Take one clip from the log. The reference was PIN 560034. The transcript said 56034.", [c(C, "In sample clip 47 the reference PIN was 560034 and the transcript was 56034.")]],
        ["what it means", "That is five digits. No delivery app should accept it as a PIN code.", []],
        ["what it means", "Compare two ways to handle it: trust the transcript, or read the PIN back and wait for a tap.", []],
        ["what it means", "In this test, reading it back would have caught every single PIN error before dispatch.", [c(C, "A read-back with a confirmation tap before dispatch would have caught every PIN error in the test set.")]],
        ["sign-off", "So score the PIN on its own. An average error rate can hide the one digit that matters.", []],
        ["sign-off", "Next we test another language pair. Follow us to see it.", []],
      ]),
    },
    plan: {
      styleSlug: "explainer-with-charts",
      scenes: scenes([
        ["kinetic_captions", [1], { highlight: ["Six", "digits"] }],
        ["headline_card", [2], { kicker: "Tech in 24 Lab", headline: "Do all six digits make it?" }],
        ["source_card", [3], { publisher: "Tech in 24 Lab", headline: "Test log: Hindi and mixed-language addresses in Mynah Speech 1.2" }],
        ["comparison", [4, 5], { title: "Same speaker, same address", left: { heading: "Hindi", points: ["The whole address in Hindi"] }, right: { heading: "Mixed", points: ["Street name in English"] } }],
        ["stat_callout", [6, 7], { value: "120", label: "Clips in each condition, from 12 speakers" }],
        ["headline_card", [8], { kicker: "Chart one", headline: "Word error rate" }, "wipe"],
        ["bar_chart", [9], { title: "Word error rate by clip type", unit: "%", bars: [{ label: "Hindi", value: 8 }, { label: "Mixed", value: 15, highlight: true }], source: "Tech in 24 Lab" }],
        ["kinetic_captions", [10], { highlight: ["code"] }],
        ["bar_chart", [11, 12], { title: "PIN codes transcribed exactly", unit: "%", bars: [{ label: "Hindi", value: 90 }, { label: "Mixed", value: 70, highlight: true }], source: "Tech in 24 Lab" }],
        ["bullet_list", [13], { title: "PIN codes that needed fixing", items: ["Hindi: one in ten", "Mixed: three in ten"] }],
        ["comparison", [14], { title: "The most common slip", left: { heading: "Said", points: ["double zero"] }, right: { heading: "Written", points: ["a single zero"] } }],
        ["code_block", [15], { language: "text", code: "reference   PIN 560034\ntranscript  PIN 56034", caption: "One clip from the test log", highlightLines: [2] }],
        ["headline_card", [16], { headline: "Five digits is not a PIN code" }],
        ["comparison", [17], { title: "Two ways to handle it", left: { heading: "Trust it", points: ["Dispatch as transcribed"] }, right: { heading: "Read it back", points: ["Wait for a confirmation tap"] } }],
        ["kinetic_captions", [18], { highlight: ["every"] }],
        ["headline_card", [19], { headline: "Score the PIN on its own" }],
        ["end_card", [20], { cta: "Follow Tech in 24", handle: "@techin24", nextTease: "Next: another language pair" }],
      ]),
    },
  },
};

export const packages: Record<string, unknown> = {
  "India's new app store rule and your Friday build": {
    titles: [
      { title: "India's app store rule: does your Friday build count?", score: 88 },
      { title: "Submitting on 1 January? India's new app store field", score: 84 },
      { title: "The data-sharing field India's app stores now want", score: 80 },
      { title: "India's app store rule: the submission date decides", score: 78 },
      { title: "One new checkbox for app updates in India", score: 74 },
      { title: "App stores in India add a data-sharing declaration", score: 72 },
      { title: "Your release checklist gets one field from 1 January", score: 70 },
      { title: "India app store rule, satellite waitlist, Hindi PINs", score: 66 },
      { title: "What India's store rule means for Friday's release", score: 64 },
      { title: "Before you ship: India's new app store declaration", score: 60 },
    ],
    summary:
      "India's Digital Markets Office has a new rule for app stores with over 50 lakh monthly users: from 1 January, every update sent for review needs a data-sharing declaration, and the submission date decides which form applies. Also today: a satellite internet waitlist at PIN 341001 with a ₹33,000 kit, and our Hindi address test of Mynah Speech 1.2.",
    tags: ["india app store rules", "data sharing declaration", "app release checklist", "satellite internet india", "hindi speech recognition", "tech news india"],
    hashtags: ["#AppStore", "#IndiaTech", "#AppDevelopers", "#TechNews"],
    thumbnails: ["Friday's build counts?", "New field, 1 January", "Submission date decides"],
  },
  "Can you book satellite internet at PIN 341001 yet?": {
    titles: [
      { title: "Satellite internet at PIN 341001: book it or wait?", score: 87 },
      { title: "We checked one rural PIN code for satellite internet", score: 84 },
      { title: "A waitlist, not an appointment: satellite internet today", score: 80 },
      { title: "₹33,000 kit, ₹3,000 a month: satellite internet costs", score: 78 },
      { title: "Can a rural home in Rajasthan get satellite internet?", score: 76 },
      { title: "Satellite broadband: what the order screen really says", score: 72 },
      { title: "The two charges behind satellite internet in India", score: 70 },
      { title: "Satellite internet, an app store rule and TypeScript 6.1", score: 66 },
      { title: "Satellite internet in India: first slots in March 2027", score: 64 },
      { title: "No fibre listed: what satellite internet offers today", score: 60 },
    ],
    summary:
      "We ran Akashnet's availability checker for PIN 341001 in rural Rajasthan: a waitlist, not an installation date, with the first slots planned for March 2027. The kit is ₹33,000 up front, the plan ₹3,000 a month, and a ₹1,000 refundable deposit holds your place. Also today: India's new app store declaration and TypeScript 6.1's Content Mapper.",
    tags: ["satellite internet india", "satellite broadband", "rural internet", "akashnet", "internet plans india", "tech news india"],
    hashtags: ["#SatelliteInternet", "#IndiaTech", "#Broadband", "#TechNews"],
    thumbnails: ["Can you book it?", "Waitlist, not appointment", "₹33,000 up front"],
  },
  "TypeScript's Content Mapper sends the underline home": {
    titles: [
      { title: "TypeScript's Content Mapper: the underline goes home", score: 88 },
      { title: "Typo on line 3, underline on line 41. Fixed?", score: 84 },
      { title: "We tested TypeScript 6.1's Content Mapper on a template", score: 80 },
      { title: "Template errors where you wrote them, in TypeScript 6.1", score: 78 },
      { title: "Content Mapper needs a plugin to do anything visible", score: 74 },
      { title: "Why your editor underlines generated code, and the fix", score: 72 },
      { title: "TypeScript's experimental Content Mapper, tested", score: 70 },
      { title: "From line 41 of generated code to line 3 of your template", score: 66 },
      { title: "Content Mapper, an India store rule, satellite costs", score: 62 },
      { title: "The TypeScript error that pointed at the wrong file", score: 60 },
    ],
    summary:
      "We put a typo on line 3 of a template. Without a content mapper the editor flagged line 41 of the generated file; with TypeScript 6.1's nightly Content Mapper and the tmpl-ts 0.4 plugin, the error landed on line 3, column 15 of the template. The API is experimental and needs a plugin. Also today: India's app store declaration and a satellite internet waitlist.",
    tags: ["typescript", "content mapper", "typescript 6.1", "template errors", "developer tools", "tech news"],
    hashtags: ["#TypeScript", "#WebDev", "#DevTools", "#TechNews"],
    thumbnails: ["Line 3, not 41", "Where's the underline?", "Mapper plus plugin"],
  },
  "Hindi voice notes and the PIN code that lost a digit": {
    titles: [
      { title: "Hindi dictation and the PIN code that lost a digit", score: 88 },
      { title: "We tested Hindi addresses on an open speech model", score: 84 },
      { title: "90% vs 70%: PIN codes in Hindi and mixed speech", score: 82 },
      { title: "Why a speech model's error rate hides the PIN code", score: 78 },
      { title: "Mynah Speech 1.2 on Hindi delivery addresses, tested", score: 76 },
      { title: "Switching to English mid-address costs PIN accuracy", score: 72 },
      { title: "Double zero, single zero: the PIN code slip", score: 70 },
      { title: "Read the PIN back: what our Hindi speech test found", score: 68 },
      { title: "Hindi speech recognition, in two charts", score: 62 },
      { title: "Does your PIN code survive Hindi dictation?", score: 60 },
    ],
    summary:
      "We tested Mynah Speech 1.2 on 120 Hindi and 120 mixed Hindi-English delivery addresses from 12 speakers. Word error rate was 8% and 15%, but the PIN code tells the real story: exact in 90% of Hindi clips and 70% of mixed ones, mostly from a double zero written as one. Reading the PIN back before dispatch would have caught every error.",
    tags: ["hindi speech recognition", "speech to text", "open speech models", "pin code", "hinglish", "ai testing"],
    hashtags: ["#HindiAI", "#SpeechToText", "#OpenSource", "#TechNews"],
    thumbnails: ["90% vs 70%", "The digit that vanished", "Read it back"],
  },
};
