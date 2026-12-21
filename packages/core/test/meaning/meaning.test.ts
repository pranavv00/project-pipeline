import { expect, it } from "vitest";
import { CutList, Transcript, EditPlan, type EditPlanInput, type LookId } from "../../src/footage";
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
  const { cut, transcript, analysis } = chooseWindow(input.cut, input.transcript, 60000);
  expect(CutList.parse(cut).cutDurationMs).toBeLessThanOrEqual(60000);
  expect(cut.cutDurationMs).toBeGreaterThan(59000);
  expect(cut.removed.map((r) => r.why)).toEqual(["outside_window", "silence", "outside_window"]);
  expect(Transcript.parse(transcript).words[0]!.sourceStartMs).toBe(36000);
  expect(transcript.words.at(-1)!.roman).toBe("gayi.");
  expect(analyseSpeech(transcript).beats).toEqual(analysis.beats);
  expect(analysis.hookCandidates).toEqual(input.analysis.hookCandidates);
  expect(chooseWindow(cut, transcript, 60000).cut).toEqual(cut);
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
  expect(() => chooseLook(mixed, "data", all)).toThrow();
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
  expect(selected.transcript.words.at(-1)!.roman).toBe("hua.");
  expect(() => chooseWindow(input.cut, input.transcript, 100)).toThrow(/resolved/);
});

it("reproduces the printed plan including every decision", async () => {
  const { default: example } = await import("./example.json");
  expect(plan(fixture(demo, "minimal", 500))).toEqual(EditPlan.parse(example));
});
