import { groupCaptions } from "../../src/captions";
import { checkPlan } from "../../src/craft";
import { LOOKS } from "../../src/footage";
import { expect, it } from "vitest";
import {
  CutList,
  FramingTrack,
  Transcript,
  EditPlan,
  type EditPlanInput,
  type LookId,
} from "../../src/footage";
import {
  analyseSpeech,
  chooseWindow,
  chooseLook,
  reviseLook,
  buildEditPlan,
} from "../../src/meaning";
import { scheduleSounds } from "../../src/meaning/sound";
import { fixture } from "./fixture";
const read = (s: string) => fixture(s).analysis;
function plan(input: EditPlanInput) {
  const result = buildEditPlan(input);
  if (!result.ok) throw new Error(result.reason);
  return EditPlan.parse(result.plan);
}

it("covers every word, keeps direction and does not affirm a negated verdict", () => {
  const {
    analysis: { beats },
    transcript,
  } = fixture(
    "Kya aap taiyaar hain? Salary 40 lakh hai. Pehla chai, doosra coffee, teesra paani. Android vs iPhone. Bilkul nahi chahiye. Kya 30 percent sahi hai? Pehle kholo phir save karo.",
  );
  expect(beats.map((b) => b.kinds)).toEqual([
    ["question"],
    ["number"],
    ["list"],
    ["compare"],
    ["verdict_no"],
    ["question", "number", "verdict_yes"],
    ["process"],
  ]);
  expect(beats[1]!.numbers).toEqual([
    { words: { first: 5, last: 6 }, value: 4000000, unit: "lakh", display: "40 lakh" },
  ]);
  expect(beats[2]!.items.map((x) => x.label)).toEqual(["chai", "coffee", "paani"]);
  expect(beats[3]!.comparison).toMatchObject({
    left: { label: "Android" },
    right: { label: "iPhone" },
  });
  expect(beats[6]!.items.map((x) => x.label)).toEqual(["kholo", "save karo"]);
  expect(beats.flatMap((b) => transcript.words.slice(b.words.first, b.words.last + 1))).toEqual(
    transcript.words,
  );
  expect(read("A se sasta B hai.").beats[0]!.comparison).toMatchObject({
    left: { label: "B" },
    right: { label: "A" },
  });
  expect(read("Pehle 20 ab 10.").beats[0]!.comparison).toMatchObject({
    left: { label: "20" },
    right: { label: "10" },
  });
});
it("reads Hindi, English and attached units", () => {
  const { transcript } = fixture(
    "chaalis lakh rupaye. two crore twenty five lakh. 12.5%. ₹4,00,000. teen saal. five point two million. Do you know?",
  );
  transcript.words[0]!.heard = "चालीस";
  transcript.words[1]!.heard = "लाख";
  transcript.words[2]!.heard = "रुपये।";
  const beats = analyseSpeech(transcript).beats;
  expect(beats.flatMap((b) => b.numbers.map((n) => [n.value, n.unit]))).toEqual([
    [4000000, "rupees"],
    [22500000, "lakh"],
    [12.5, "%"],
    [400000, "rupees"],
    [3, "years"],
    [5200000, "million"],
  ]);
  expect(beats[0]!.concepts[0]?.name).toBe("money");
});
it("prefers a question over continuations, retakes and unfinished lists", () => {
  const scores = read(
    "Aur ye hai. Kya tum jaante ho? Haan sahi hai. Um um what? First item.",
  ).hookCandidates.map((c) => c.total);
  expect(scores[1]).toBe(Math.max(...scores));
  expect(scores[1]).toBeGreaterThan(0.8);
  expect(read("Main main ruk gaya.").hookCandidates[0]!.scores.standalone).toBeLessThan(0.2);
});
it("narrows three minutes across a silence, keeps clip times and reanalyses consistently", () => {
  const input = fixture(
    Array.from({ length: 60 }, (_, i) =>
      i === 12 ? "Kya tum samay bacha sakte ho?" : "Aur ab baat poori ho gayi.",
    ).join(" "),
    "minimal",
    500,
    60000,
  );
  const result = chooseWindow(input.cut, input.transcript, 60000);
  if (!result.ok) throw new Error(result.reason);
  const { cut, transcript, analysis } = result;
  expect(CutList.parse(cut).cutDurationMs).toBeLessThanOrEqual(60000);
  expect(cut.cutDurationMs).toBeGreaterThan(59000);
  expect(cut.removed.map((r) => r.why)).toEqual(["outside_window", "silence", "outside_window"]);
  expect(Transcript.parse(transcript).words[0]!.sourceStartMs).toBe(36000);
  expect(transcript.words.at(-1)!.roman).toBe("gayi.");
  expect(analyseSpeech(transcript).beats).toEqual(analysis.beats);
  // Only openings still in the window are offered, with the scores they had in the whole clip.
  const kept = new Set(transcript.words.map((w) => w.sourceStartMs));
  expect(analysis.hookCandidates.length).toBeGreaterThan(0);
  expect(analysis.hookCandidates).toEqual(
    input.analysis.hookCandidates.filter((c) => kept.has(c.sourceStartMs)),
  );
  const again = chooseWindow(cut, transcript, 60000);
  expect(again.ok && again.cut).toEqual(cut);
});
it("records the ordered rules, respects availability and operator requirements", () => {
  const all: LookId[] = ["data", "explainer", "minimal", "editorial"];
  expect(chooseLook(read("10 days. 20 days. Why? What?"), null, all).id).toBe("data");
  expect(chooseLook(read("Seekho ab."), null, all).id).toBe("explainer");
  expect(chooseLook(read("A, B, C. D, E, F."), null, all).id).toBe("explainer");
  const mixed = read("Money. Phone. Sahi. Galat. Bahut. Why? What?");
  const auto = chooseLook(mixed, null, all);
  expect(auto.id).toBe("editorial");
  for (const name of ["wine", "marquee", "retro", "cinematic"])
    expect(auto.reason).toMatch(new RegExp(name + " .*?matched but unavailable"));
  expect(chooseLook(mixed, "minimal", all).how).toBe("operator");
  expect(chooseLook(mixed, null, ["minimal"]).id).toBe("minimal");
  const forced = chooseLook(mixed, "data", all);
  expect(forced).toMatchObject({ id: "data", how: "operator", rule: "operator" });
  expect(forced.reason).toMatch(/needs a number beat/);
  expect(() => chooseLook(mixed, "explainer", ["minimal", "editorial"])).toThrow(/cannot be drawn/);
  expect(() => chooseLook(mixed, null, [])).toThrow();
  expect(reviseLook(mixed, auto, ["editorial", "minimal"], 1, "different look").id).toBe("minimal");
  expect(reviseLook(mixed, chooseLook(mixed, "minimal", all), all, 1, "change look").id).toBe(
    "minimal",
  );
});
const demo = "Kya aap jaante hain kitna paisa bacha hai? 40 lakh rupaye.";
it("builds deterministic plans and changes only the requested variant", () => {
  for (const input of [
    fixture(demo),
    fixture("Kya hua? Kaise hua?", "editorial"),
    fixture("Pehle app kholo phir save karo. Chai, coffee aur paani."),
  ]) {
    const p = plan(input);
    expect(plan(input)).toEqual(p);
    expect(p.hook.chosen).toBe(0);
    if (input.look.id === "editorial") expect([p.camera, p.cutaways]).toEqual([[], []]);
  }
  const input = fixture(demo, "minimal", 500);
  const p = plan(input);
  expect(p.cutaways[0]?.graphic).toBe("stat");
  const revised = plan({ ...input, revision: 1, feedback: "different variant" });
  expect(revised.cutaways[0]!.variant).not.toBe(p.cutaways[0]!.variant);
  expect({ ...revised, decisions: p.decisions, cutaways: p.cutaways }).toEqual(p);
  expect(plan({ ...input, revision: 1, feedback: "fewer cards" }).cutaways).toEqual([]);
  expect(buildEditPlan({ ...fixture("No figures."), look: { ...input.look, id: "data" } }).ok).toBe(
    false,
  );
  expect(buildEditPlan({ ...input, captions: { mode: "typography", groups: [] } }).ok).toBe(false);
});
it("spaces loud hits and suppresses a third repeat without inventing a cause", () => {
  const input = fixture("A B C D E F G H I J K L M N O P.", "minimal", 200);
  input.sounds = { camera_punch: { effect: "pop", gainDb: -5 } };
  const p = plan(input);
  const moves = [0, 1, 4, 7].map((i, k) => ({
    id: "M" + String(k + 1),
    kind: "crop_cut" as const,
    atMs: input.transcript.words[i]!.cutStartMs,
    scale: 1.14,
    durationMs: 100,
  }));
  const sounds = scheduleSounds(input, { ...p.hook, firstCutMs: null }, [], moves, []);
  expect(sounds.map((s) => s.hitMs)).toEqual([33, 833]);
  expect(sounds.every((s) => moves.some((m) => m.id === s.cause.ref))).toBe(true);
});

it("holds the face, records budget refusals and respects card spacing", () => {
  const input = fixture(
    "40 lakh bache. Aur kuch baat bhi hai. 20 din lage. 10 din lage. Aur ab sab kaam poora ho gaya. 30 din lage. Sab theek hai.",
    "minimal",
    500,
  );
  const result = plan(input);
  expect(result.cutaways.length).toBe(2);
  expect(result.cutaways[0]!.startMs).toBeGreaterThanOrEqual(3000);
  expect(result.cutaways[1]!.startMs - result.cutaways[0]!.endMs).toBeGreaterThanOrEqual(2200);
  expect(result.decisions.some((d) => d.reason === "Minimum card gap")).toBe(true);
  const small = plan(
    fixture("Kya aap jaante hain kitna paisa bacha hai? Poore 40 lakh rupaye.", "minimal", 500),
  );
  expect(small.decisions.some((d) => d.reason === "Card share exhausted")).toBe(true);
  const revised = plan({ ...input, revision: 1, feedback: "new variant for C2" });
  expect(revised.cutaways[0]).toEqual(result.cutaways[0]);
  expect(revised.cutaways[1]!.variant).not.toBe(result.cutaways[1]!.variant);
});

it("passes a revised look with matching supplied typography through to the renderer", () => {
  const input = fixture(demo);
  const available: LookId[] = ["minimal", "editorial"];
  const previous = chooseLook(input.analysis, null, available);
  const feedback = "try another look";
  const look = reviseLook(input.analysis, previous, available, 1, feedback);
  const result = plan({
    ...input,
    look,
    captions: { mode: "typography", groups: [] },
    revision: 1,
    feedback,
  });
  expect(result.look.id).toBe("editorial");
  expect(result.decisions.some((d) => d.reason.includes("Revision 1 replaced minimal"))).toBe(true);
});

it("retains a resolved close before an unanswered question and refuses an impossible window", () => {
  const input = fixture("Kya hua? Kaam poora hua. Ab kya? Aur phir kya hua?", "minimal", 500);
  const selected = chooseWindow(input.cut, input.transcript, 3500);
  if (!selected.ok) throw new Error(selected.reason);
  expect(selected.transcript.words.at(-1)!.roman).toBe("hua.");
  const refusedWindow = chooseWindow(input.cut, input.transcript, 100);
  expect(refusedWindow.ok).toBe(false);
  if (!refusedWindow.ok) expect(refusedWindow.reason).toMatch(/resolved/);
});

it("reproduces the printed plan including every decision", async () => {
  const { default: example } = await import("./example.json");
  expect(plan(fixture(demo, "minimal", 500))).toEqual(EditPlan.parse(example));
});

it("splits forty unpunctuated words into beats of at most 18 words that cover every word", () => {
  const {
    analysis: { beats, hookCandidates },
  } = fixture(Array.from({ length: 40 }, (_, i) => "shabd" + String(i)).join(" "));
  expect(beats.every((b) => b.words.last - b.words.first + 1 <= 18)).toBe(true);
  expect(beats[0]!.words.first).toBe(0);
  for (let i = 1; i < beats.length; i++)
    expect(beats[i]!.words.first).toBe(beats[i - 1]!.words.last + 1);
  expect(beats.at(-1)!.words.last).toBe(39);
  expect(hookCandidates.length).toBe(beats.length);
});

it("gives each beat one hook candidate timed on the clip, with totals between 0 and 1", () => {
  const {
    transcript,
    analysis: { beats, hookCandidates },
  } = fixture("Kya aap taiyaar hain? Salary 40 lakh hai. Aur phir kya hua.", "minimal", 400, 2000);
  expect(hookCandidates.length).toBe(beats.length);
  for (let i = 0; i < beats.length; i++) {
    const candidate = hookCandidates[i]!;
    const beat = beats[i]!;
    expect(candidate.sourceStartMs).toBe(transcript.words[beat.words.first]!.sourceStartMs);
    expect(candidate.sourceEndMs).toBe(transcript.words[beat.words.last]!.sourceEndMs);
    expect(candidate.total).toBeGreaterThanOrEqual(0);
    expect(candidate.total).toBeLessThanOrEqual(1);
    expect(candidate.reasons.length).toBeGreaterThanOrEqual(1);
  }
  const opening = hookCandidates.find((c) => c.firstWords.startsWith("Kya aap"))!;
  const trailing = hookCandidates.find((c) => c.firstWords.startsWith("Aur phir"))!;
  expect(trailing.total).toBeLessThan(opening.total);
});

it("narrows a three-minute transcript to 60 s that opens on the question and ends on a full sentence", () => {
  const input = fixture(
    Array.from({ length: 60 }, (_, i) =>
      i === 20 ? "Kya tum samay bacha sakte ho?" : "Aur ab baat poori ho gayi.",
    ).join(" "),
    "minimal",
    500,
  );
  const result = chooseWindow(input.cut, input.transcript, 60000);
  if (!result.ok) throw new Error(result.reason);
  expect(input.cut.cutDurationMs).toBe(180000);
  expect(result.cut.cutDurationMs).toBeLessThanOrEqual(60000);
  expect(result.transcript.words[0]!.sourceStartMs).toBe(
    input.transcript.words[120]!.sourceStartMs,
  );
  expect(result.transcript.words.at(-1)!.roman).toBe("gayi.");
  expect(() => Transcript.parse(result.transcript)).not.toThrow();
  expect(result.cut.removed.every((r) => r.why === "outside_window")).toBe(true);
  expect(analyseSpeech(result.transcript).beats).toEqual(result.analysis.beats);
});

it("refuses a plan for an operator look whose needs the speech does not meet", () => {
  const input = fixture("Kya hua? Kaise hua?", "editorial");
  const look = chooseLook(input.analysis, "data", ["data", "editorial"]);
  expect(buildEditPlan({ ...input, look })).toEqual({
    ok: false,
    reason: "The data look needs a number in what you say, and there is none. Choose another look.",
  });
});

it("keeps only the aspects the look draws and refuses when none is left", () => {
  const wide = FramingTrack.parse({
    schemaVersion: 1,
    aspect: "16:9",
    detector: "centre",
    confidence: 1,
    sourceWidth: 1080,
    sourceHeight: 1920,
    keys: [{ sourceMs: 0, crop: { left: 0, top: 0.25, right: 1, bottom: 0.56640625 }, face: null }],
  });
  const input = fixture(demo);
  const kept = plan({ ...input, framing: [...input.framing, wide] });
  expect(kept.aspects).toEqual(["9:16"]);
  expect(kept.framing.length).toBe(2);
  expect(kept.decisions.filter((d) => d.subject === "aspects")).toEqual([
    expect.objectContaining({ subject: "aspects", rejected: ["16:9"] }),
  ]);
  const refused = buildEditPlan({ ...input, framing: [wide] });
  expect(refused.ok).toBe(false);
  if (!refused.ok) expect(refused.reason).toMatch(/no layout for the framed aspects: 16:9/);
});

it("puts the first cut on a spoken word between 1.5 and 3.6 s, or holds", () => {
  const inputA = fixture(demo, "minimal", 500);
  const planA = plan(inputA);
  expect(planA.hook.firstCutMs).toBeGreaterThanOrEqual(1500);
  expect(planA.hook.firstCutMs).toBeLessThanOrEqual(3600);
  expect(inputA.transcript.words.some((w) => w.cutStartMs === planA.hook.firstCutMs)).toBe(true);

  const inputB = fixture("Kya hua yaar?", "minimal", 4000);
  Object.assign(inputB.transcript.words[0]!, { cutEndMs: 900, sourceEndMs: 900 });
  const planB = plan(inputB);
  expect(planB.hook.firstCutMs).toBeNull();

  for (const p of [planA, planB]) {
    const title = p.hook.title;
    if (title !== null) {
      expect(title.last - title.first + 1).toBeGreaterThanOrEqual(3);
      expect(title.last - title.first + 1).toBeLessThanOrEqual(6);
      expect(title.first).toBeGreaterThanOrEqual(p.beats[0]!.words.first);
      expect(title.last).toBeLessThanOrEqual(p.beats[0]!.words.last);
    }
  }
});

it("plays nothing for a picture change the table leaves out", () => {
  const input = fixture(demo, "minimal", 500);
  input.sounds = { cutaway_in: { effect: "click", gainDb: -8 } };
  const p = plan(input);
  expect(p.sounds.every((s) => s.cause.change === "cutaway_in")).toBe(true);
  expect(p.decisions.some((d) => d.stage === "sound" && d.reason === "No table entry")).toBe(true);
});

it("lands every cue 33 ms after its picture change, on something on screen", () => {
  const p = plan(fixture(demo, "minimal", 500));
  for (const s of p.sounds) {
    if (s.cause.change === "cutaway_in") {
      const card = p.cutaways.find((c) => c.id === s.cause.ref);
      expect(card?.startMs).toBe(s.hitMs - 33);
    }
    if (s.cause.change === "hook_cut") {
      expect(p.hook.firstCutMs).not.toBeNull();
      expect(p.hook.firstCutMs! + 33).toBe(s.hitMs);
    }
    expect(s.hitMs).toBeLessThan(p.cut.cutDurationMs);
  }
  expect(() => EditPlan.parse(p)).not.toThrow();
});

it("the same input gives the same plan, and revision 1 changes only the card the feedback names", () => {
  const inputs = [
    fixture(demo, "minimal", 500),
    fixture("Kya hua? Kaise hua?", "editorial"),
    fixture("Pehle app kholo phir save karo. Chai, coffee aur paani.", "minimal", 500),
  ];
  for (const input of inputs) {
    expect(JSON.stringify(plan(input))).toBe(JSON.stringify(plan(input)));
  }
  const first = inputs[0]!;
  const p0 = plan(first);
  const p1 = plan({ ...first, revision: 1, feedback: "new variant for C1" });
  expect(p1.cutaways[0]!.variant).not.toBe(p0.cutaways[0]!.variant);
  expect(p1.cutaways.map((c) => ({ ...c, variant: 0 }))).toEqual(
    p0.cutaways.map((c) => ({ ...c, variant: 0 })),
  );
  expect(p1.beats).toEqual(p0.beats);
  expect(p1.hook).toEqual(p0.hook);
  expect(p1.look).toEqual(p0.look);
  expect(p1.captions).toEqual(p0.captions);
  expect(p1.camera).toEqual(p0.camera);
});

it("passes minimal craft checks on supplied and automatically grouped demo speech", () => {
  for (const text of [
    demo,
    demo + " Yahi sach hai, aur yahi sabse bada sawaal hai.",
    "Pehle app kholo phir save karo. Chai, coffee aur paani.",
    "40 lakh bache. Aur kuch baat bhi hai. 20 din lage. 10 din lage. Aur ab sab kaam poora ho gaya. 30 din lage. Sab theek hai.",
  ]) {
    for (const step of [320, 400, 500]) {
      const input = fixture(text, "minimal", step);
      const grouped = groupCaptions(input.transcript, LOOKS.minimal.captions);
      for (const captions of [input.captions, grouped]) {
        const result = plan({ ...input, captions });
        expect(checkPlan(result).findings, text + " " + step).toEqual([]);
        expect(result.camera[0]?.atMs).toBe(result.hook.firstCutMs);
        expect(
          result.captions.groups.flatMap((g) =>
            Array.from({ length: g.words.last - g.words.first + 1 }, (_, i) => i + g.words.first),
          ),
        ).toEqual(input.transcript.words.map((_, i) => i));
      }
    }
  }
});

it("places the first minimal cut inside a sustained word when no onset fits", () => {
  const result = plan(fixture("Haan phir kaam poora hua.", "minimal", 2100));
  expect(result.hook.firstCutMs).toBe(1500);
  expect(result.camera[0]?.atMs).toBe(result.hook.firstCutMs);
  expect(checkPlan(result).findings).toEqual([]);
});

it("repairs neighbouring phrases while preserving an overlong word intact", () => {
  const longWord = "antidisestablishmentarianism";
  const result = plan(fixture(`I said it is ${longWord} and the rest is clear.`, "minimal", 300));
  expect(checkPlan(result).findings.map((finding) => finding.rule)).toEqual([
    "caption_group_chars",
    "caption_read_time",
  ]);
  expect(result.captions.groups.find((group) => group.words.first === 4)?.words.last).toBe(4);
});

it("schedules simultaneous cutaway and number sounds by the craft definition of loud", () => {
  for (const gainDb of [-19, -18, -17, -13, -12, -6]) {
    for (const effect of ["click_soft", "tick", "pop"] as const) {
      const input = fixture(demo, "minimal", 500);
      input.sounds = {
        cutaway_in: { effect: "click", gainDb: -16 },
        number_tick: { effect, gainDb },
      };
      const p = plan(input);
      expect(p.sounds).toHaveLength(effect === "pop" && gainDb > -18 ? 1 : 2);
      expect(checkPlan(p).findings.filter((f) => f.rule === "sound_loud_spacing")).toEqual([]);
    }
  }
});

it("treats a counting word in passing as a word, never as a statistic", () => {
  for (const line of [
    "One thing changed everything.",
    "Two people came to my shop.",
    "Do log mere paas aaye.",
    "Ek simple system banaya.",
    "It all started in 2019.",
  ])
    expect(
      read(line).beats.flatMap((b) => b.numbers.map((n) => n.display)),
      line,
    ).toEqual([]);
  for (const line of [
    "40 people came to my shop.",
    "Only 2 percent finish it.",
    "It took 3 months to build.",
    "Ab 80 percent kaam automatic hai.",
  ])
    expect(
      read(line).beats.flatMap((b) => b.numbers),
      line,
    ).toHaveLength(1);
});

it("draws no figure card for one or two people in any look with cards", () => {
  const line =
    "Most of my friends never start anything. Two people came to my shop today. One of them stayed and we talked for a long while about life. That is how it began for me.";
  for (const look of ["minimal", "yellow", "collage", "tape", "chat", "marker"] as const) {
    const result = plan(fixture(line, look, 360));
    expect(result.cutaways.map((c) => c.graphic)).not.toContain("stat");
  }
});

it("reads a lone pehle inside a sentence as earlier, not as a step", () => {
  expect(read("Main pehle bilkul yahi karta tha.").beats[0]!.items).toEqual([]);
  expect(read("Pehle phone kholo phir message karo.").beats[0]!.kinds).toContain("process");
});

it("chooses a Studio look by what the speech does", () => {
  const drawable = ["minimal", "editorial", "kinetic", "tape", "chat", "marker"] as const;
  const pick = (s: string) => chooseLook(read(s), null, drawable);
  expect(pick("Pehle phone kholo phir message karo. Bas ho gaya.").id).toBe("marker");
  expect(pick("Kya log aapki madad karte hain? Sochna zaroor.").id).toBe("chat");
  expect(pick("Aaj mausam accha hai.").id).toBe("minimal");
});
