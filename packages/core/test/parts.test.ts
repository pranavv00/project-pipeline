import { describe, expect, it } from "vitest";
import {
  COMPONENT_PROPS,
  creditsFrom,
  flashTimes,
  gearTurns,
  neuronResults,
  PARTS,
  perceptronRun,
  ranksIn,
  RenderInput,
  tapeRun,
  validateScenePlan,
  type ComponentId,
  type ComponentInput,
  type ComponentProps,
  type PartManifest,
  type Script,
  type ScenePlan,
  type TimedAction,
} from "../src";

const parse = <K extends ComponentId>(id: K, props: ComponentInput[K]) =>
  COMPONENT_PROPS[id].parse(props) as ComponentProps[K];
const problems = (id: ComponentId, props: unknown) =>
  COMPONENT_PROPS[id].safeParse(props).error?.issues.map((i) => i.message) ?? [];
function cues<K extends ComponentId>(id: K, props: ComponentInput[K], actions: TimedAction[] = []) {
  return (PARTS[id] as PartManifest<K>).cues(parse(id, props), actions);
}
const named = (list: { name: string }[], name: string) => list.filter((c) => c.name === name);

const BEAVER = {
  tape: "0",
  start: "A",
  rules: [
    { state: "A", read: "0", write: "1", move: "R" as const, next: "B" },
    { state: "A", read: "1", write: "1", move: "L" as const, next: "B" },
    { state: "B", read: "0", write: "1", move: "L" as const, next: "A" },
    { state: "B", read: "1", write: "1", move: "R" as const, next: "HALT" },
  ],
};
const XOR = {
  classes: ["same", "different"] as [string, string],
  points: [
    { x: -0.6, y: -0.6, label: 0 as const },
    { x: 0.6, y: 0.6, label: 0 as const },
    { x: -0.6, y: 0.6, label: 1 as const },
    { x: 0.6, y: -0.6, label: 1 as const },
  ],
};

describe("parts that compute", () => {
  it("clicks the tape once a step and rings when the machine halts", () => {
    const steps = tapeRun(parse("tape_machine", BEAVER)).length - 1;
    const list = cues("tape_machine", BEAVER);
    expect(named(list, "tape_step")).toHaveLength(steps);
    expect(steps).toBe(6);
    expect(list.at(-1)!.name).toBe("bell");
  });
  it("lets the voice place the first steps and carries on at an even rate", () => {
    const said = [
      { action: "step", atMs: 1000 },
      { action: "step", atMs: 2500 },
    ];
    const times = named(cues("tape_machine", { ...BEAVER, msPerStep: 500 }, said), "tape_step");
    expect(times.map((c) => (c as { atMs?: number }).atMs)).toEqual([
      1000, 2500, 3000, 3500, 4000, 4500,
    ]);
  });
  it("refuses a machine that cannot be shown", () => {
    const forever = { state: "A", read: "0", write: "0", move: "R", next: "A" };
    expect(problems("tape_machine", { ...BEAVER, rules: [forever] })[0]).toMatch(/must halt/);
    expect(problems("tape_machine", { ...BEAVER, rules: BEAVER.rules.slice(0, 1) })[0]).toMatch(
      /No rule for state B reading 0/,
    );
    expect(
      problems("tape_machine", { ...BEAVER, rules: [...BEAVER.rules, BEAVER.rules[0]] })[0],
    ).toMatch(/two rules/);
  });
  it("ends XOR with points still wrong, and a stamp rather than a ping", () => {
    expect(perceptronRun(parse("perceptron", XOR)).states.at(-1)!.wrong.length).toBeGreaterThan(0);
    expect(cues("perceptron", XOR).at(-1)!.name).toBe("stamp");
    const and = {
      ...XOR,
      points: XOR.points.map((p, i) => ({ ...p, label: i === 1 ? (1 as const) : (0 as const) })),
    };
    expect(cues("perceptron", and).at(-1)!.name).toBe("ping");
  });
  it("turns meshed gears by the same number of teeth in opposite directions", () => {
    const p = parse("gear_train", {
      gears: [
        { teeth: 12, label: "a" },
        { teeth: 36, label: "b" },
        { teeth: 24, label: "c" },
      ],
    });
    expect(gearTurns(p, 36)).toEqual([3, -1, 1.5]);
  });
  it("fires a neuron only at its threshold", () => {
    const and = {
      inputs: [{ label: "a" }, { label: "b" }],
      threshold: 2,
      output: "and",
      cases: [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1],
      ] as (0 | 1)[][],
    };
    expect(neuronResults(parse("neuron", and)).map((r) => r.fires)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(named(cues("neuron", and), "ping")).toHaveLength(1);
    expect(problems("neuron", { ...and, cases: [[1]] })[0]).toMatch(/one value for each input/);
  });
  it("refuses a map with no way through, and too many layers", () => {
    expect(problems("graph_search", { map: ["S#..", "##..", "....", "...G"] })[0]).toMatch(
      /No way leads/,
    );
    expect(problems("layered_net", { layers: [1, 1, 1, 1, 1, 1], inputs: [1] })).not.toEqual([]);
    expect(problems("relay_bank", { relays: 3, steps: 8 })[0]).toMatch(/more relays/);
    expect(
      problems("state_machine", {
        states: ["a", "b"],
        transitions: [{ from: "a", on: "x", to: "b" }],
        start: "a",
        inputs: ["x", "x"],
      })[0],
    ).toMatch(/b has no arrow for x/);
  });
});

describe("games and language", () => {
  it("refuses an illegal move by name, and sounds one cue a move", () => {
    expect(problems("board", { game: "go", moves: ["Q16", "Q16"] })[0]).toMatch(
      /Move 2, Q16, is illegal/,
    );
    const go = cues("board", { game: "go", moves: ["Q16", "pass", "D4"] });
    expect(go.map((c) => c.name)).toEqual(["stone_place", "stone_place"]);
    expect(cues("board", { game: "chess", moves: ["e2e4"] })[0]!.name).toBe("chess_move");
    expect(cues("board", { game: "checkers", moves: ["11-15"] })[0]!.name).toBe("checker_move");
  });
  it("refuses attention that does not sum to 1, naming the word", () => {
    const words = ["the", "cat", "sat"];
    expect(
      problems("attention_arcs", { words, queries: [{ word: 1, weights: [0.5, 0.2, 0.2] }] })[0],
    ).toBe("The weights of cat must sum to 1");
    expect(
      problems("attention_arcs", { words, queries: [{ word: 1, weights: [0.5, 0.3, 0.2] }] }),
    ).toEqual([]);
  });
  it("refuses probabilities over 1 and a word nobody offered", () => {
    const candidates = [
      { word: "mat", p: 0.7 },
      { word: "sofa", p: 0.2 },
    ];
    const step = (chosen: string, extra = 0) => ({
      prompt: "The cat sat on the",
      steps: [{ chosen, candidates: [...candidates, { word: "moon", p: 0.05 + extra }] }],
    });
    expect(problems("token_stream", step("mat"))).toEqual([]);
    expect(problems("token_stream", step("mat", 0.2))[0]).toMatch(/more than 1/);
    expect(problems("token_stream", step("hat"))[0]).toMatch(/not one of the candidates/);
  });
  it("strikes one key for each letter of a chat", () => {
    const chat = {
      title: "Terminal",
      people: { person: "You", machine: "Machine" },
      messages: [
        { from: "person" as const, text: "Hello" },
        { from: "machine" as const, text: "क्या?" },
      ],
    };
    // क्या is one written letter.
    expect(cues("chat_window", chat)).toHaveLength(5 + 2);
  });
  it("ranks a bar race by value", () => {
    const race = parse("bar_race", {
      title: "Race",
      years: [2000, 2001],
      series: [
        { name: "a", values: [1, 9] },
        { name: "b", values: [5, 5] },
      ],
    });
    expect([ranksIn(race, 0), ranksIn(race, 1)]).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });
});

describe("parts filled by code", () => {
  it("marks them so a planner is never offered them", () => {
    const filled = Object.values(PARTS).flatMap((p) => (p.filledByCode ? [p.id] : []));
    expect(filled.sort()).toEqual([
      "code_scroll",
      "credits_roll",
      "flash_montage",
      "script_scroll",
      "waveform_reveal",
    ]);
  });
  it("lists every source once in the credits", () => {
    const source = (n: number) => ({
      url: `https://example.com/${n}`,
      title: `Paper ${n} ${"long ".repeat(40)}`,
      publisher: "Press",
    });
    const credits = creditsFrom([source(1), source(2), source(1), source(3)], {
      title: "Film",
      sources: "Sources",
      closing: "Drawn in code",
    });
    const names = credits.sections.flatMap((s) => s.rows.map((r) => r.name.slice(0, 7)));
    expect(names).toEqual(["Paper 1", "Paper 2", "Paper 3"]);
  });
  it("cuts pictures faster and faster, never above three a second, then booms", () => {
    const props = {
      flashes: Array.from({ length: 11 }, (_, i) => ({ sceneId: "S1", frame: i, year: "1950" })),
    };
    const { at, boomMs } = flashTimes(parse("flash_montage", props), []);
    const gaps = [...at, boomMs].slice(1).map((t, i) => t - at[i]!);
    gaps.slice(1).forEach((g, i) => expect(g).toBeLessThan(gaps[i]!));
    expect(Math.min(...gaps)).toBeGreaterThan(1000 / 3);
    const list = cues("flash_montage", props);
    expect(named(list, "heartbeat")).toHaveLength(11);
    expect(list.at(-1)).toEqual({ name: "boom", atMs: boomMs });
  });
  it("carries quoted scenes in the render input", () => {
    expect(RenderInput.shape.quoted.safeParse(undefined).success).toBe(true);
  });
});

it("tells the planner when a scene is too short for the machine to finish", () => {
  const line = (id: string) => ({
    id,
    chapterId: "C1",
    beat: "body",
    text: "A machine",
    claims: [],
  });
  const script = {
    styleSlug: "s",
    chapters: [{ id: "C1", kind: "epilogue", title: "End", look: "engraving", mood: "neutral" }],
    lines: [line("L1"), line("L2")],
  } as unknown as Script;
  const plan = {
    styleSlug: "s",
    scenes: [
      { id: "S1", component: "tape_machine", props: BEAVER, lineIds: ["L1"], transition: "cut" },
      { id: "S2", component: "tape_machine", props: BEAVER, lineIds: ["L2"], transition: "cut" },
    ],
  } as ScenePlan;
  const timed = [
    { ...plan.scenes[0]!, startMs: 0, endMs: 3200 },
    { ...plan.scenes[1]!, startMs: 3200, endMs: 11_200 },
  ];
  const found = validateScenePlan(plan, script, { components: ["tape_machine"] }, timed);
  expect(found.map((f) => f.sceneId)).toEqual(["S1"]);
  expect(found[0]!.problem).toMatch(/needs \d+ ms to finish/);
});
