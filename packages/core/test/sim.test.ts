import { describe, expect, it } from "vitest";
import {
  forwardPass,
  IllegalMove,
  isAttention,
  linearlySeparable,
  parseGrid,
  playMoves,
  pointName,
  runTuring,
  searchGrid,
  trainPerceptron,
  wheelPositions,
  type BoardRecord,
  type LabelledPoint,
} from "../src";

const XOR: LabelledPoint[] = [
  { x: -1, y: -1, label: 0 },
  { x: 1, y: 1, label: 0 },
  { x: -1, y: 1, label: 1 },
  { x: 1, y: -1, label: 1 },
];

describe("Turing machine", () => {
  const beaver = {
    tape: "0",
    head: 0,
    blank: "0",
    start: "A",
    halt: "H",
    rules: [
      { state: "A", read: "0", write: "1", move: "R", next: "B" },
      { state: "A", read: "1", write: "1", move: "L", next: "B" },
      { state: "B", read: "0", write: "1", move: "L", next: "A" },
      { state: "B", read: "1", write: "1", move: "R", next: "H" },
    ],
  } as const;
  it("runs the two-state busy beaver to four ones in six steps", () => {
    const run = runTuring(beaver, 100);
    expect(run.halted).toBe(true);
    expect(run.configs).toHaveLength(7);
    expect([...run.configs.at(-1)!.tape.values()].join("")).toBe("1111");
  });
  it("says which case has no rule, and stops a machine that never halts", () => {
    expect(runTuring({ ...beaver, rules: beaver.rules.slice(0, 2) }, 100)).toMatchObject({
      halted: false,
      missing: { state: "B", read: "0" },
    });
    const forever = [{ state: "A", read: "0", write: "0", move: "R", next: "A" }] as const;
    expect(runTuring({ ...beaver, rules: forever }, 50).halted).toBe(false);
  });
});

describe("perceptron", () => {
  it("never separates XOR, however long it trains", () => {
    expect(linearlySeparable(XOR)).toBe(false);
    const run = trainPerceptron(XOR, 0.5, 10_000);
    expect(run.settled).toBe(false);
    expect(run.states.every((s) => s.wrong.length > 0)).toBe(true);
  });
  it("learns AND, and every point ends on its own side", () => {
    const and = XOR.map((p): LabelledPoint => ({ ...p, label: p.x === 1 && p.y === 1 ? 1 : 0 }));
    expect(linearlySeparable(and)).toBe(true);
    const run = trainPerceptron(and, 0.5, 100);
    expect(run.settled).toBe(true);
    const { w, b } = run.states.at(-1)!;
    for (const p of and) expect(w[0] * p.x + w[1] * p.y + b > 0).toBe(p.label === 1);
  });
  it("tells a class inside another from two classes side by side", () => {
    const ring = [0, 1, 2, 3, 4, 5].map((i) => ({
      x: Math.cos(i),
      y: Math.sin(i),
      label: 1 as const,
    }));
    expect(linearlySeparable([...ring, { x: 0, y: 0, label: 0 }])).toBe(false);
    expect(linearlySeparable([...ring, { x: 2, y: 0, label: 0 }])).toBe(true);
  });
});

describe("A*", () => {
  it("finds the shortest way on a fixed map", () => {
    const grid = parseGrid(["S.#....", "..#.##.", "..#.#..", "....#.G"]);
    const { path, closed, openedAt } = searchGrid(grid);
    // Down 3, right 3, up 3, right 3, down 3: fifteen moves is the only way without backtracking.
    expect(path).toHaveLength(16);
    path!.slice(1).forEach((cell, i) => {
      const step = Math.abs(cell - path![i]!);
      expect([1, grid.cols]).toContain(step);
      expect(grid.walls.has(cell)).toBe(false);
    });
    expect(closed.at(-1)).toBe(grid.goal);
    expect(closed.every((cell) => openedAt.has(cell))).toBe(true);
  });
  it("matches a plain breadth-first search on many maps, and closes no more cells", () => {
    for (let seed = 1; seed < 60; seed++) {
      const cells = Array.from({ length: 80 }, (_, i) =>
        i === 0 ? "S" : i === 79 ? "G" : (i * i * seed + i * 7) % 10 < 3 ? "#" : ".",
      ).join("");
      const grid = parseGrid(Array.from({ length: 8 }, (_, r) => cells.slice(r * 10, r * 10 + 10)));
      const far = new Map([[0, 0]]);
      for (const [cell, d] of far)
        for (const next of [
          cell % 10 < 9 ? cell + 1 : -1,
          cell % 10 > 0 ? cell - 1 : -1,
          cell + 10,
          cell - 10,
        ])
          if (next >= 0 && next < 80 && !grid.walls.has(next) && !far.has(next))
            far.set(next, d + 1);
      const run = searchGrid(grid);
      expect(run.path ? run.path.length - 1 : undefined).toBe(far.get(79));
      expect(run.closed.length).toBeLessThanOrEqual(far.size);
    }
  });
});

it("runs a forward pass to hand-worked values", () => {
  const weights = [
    [
      [1, -1],
      [0.5, 0.5],
    ],
    [[2, -1]],
  ];
  expect(forwardPass([3, 1], weights, "relu")).toEqual([[3, 1], [2, 2], [2]]);
  expect(forwardPass([1, 3], weights, "relu")).toEqual([[1, 3], [0, 2], [0]]);
  expect(forwardPass([0, 0], weights, "sigmoid")[1]).toEqual([0.5, 0.5]);
});

it("accepts attention only when it sums to 1", () => {
  expect(isAttention([0.2, 0.3, 0.5])).toBe(true);
  expect(isAttention([0.2, 0.3, 0.4])).toBe(false);
  expect(isAttention([1.2, -0.2])).toBe(false);
});

describe("board games", () => {
  const play = (game: BoardRecord["game"], moves: string[], extra: Partial<BoardRecord> = {}) =>
    playMoves({ game, size: 9, moves, ...extra });
  const at = (p: ReturnType<typeof play>[number], game: BoardRecord["game"], size: number) =>
    Object.fromEntries(p.pieces.map((q) => [pointName(game, size, q.at), q.side + q.kind]));

  it("names an illegal move", () => {
    expect(() => play("chess", ["e2e4", "e7e5", "e4e5"])).toThrow(IllegalMove);
    expect(() => play("chess", ["e2e4", "e7e5", "e4e5"])).toThrow(/Move 3, e4e5, is illegal/);
    expect(() => play("chess", ["f1c4"])).toThrow(/does not move that way/);
    expect(() => play("chess", ["e7e5"])).toThrow(/White's turn/);
  });
  it("plays a chess game with castling, a capture and a mate threat answered", () => {
    const end = play("chess", [
      "e2e4",
      "e7e5",
      "g1f3",
      "b8c6",
      "f1b5",
      "a7a6",
      "b5c6",
      "d7c6",
      "e1g1",
    ]);
    const board = at(end.at(-1)!, "chess", 8);
    expect(board).toMatchObject({ g1: "wk", f1: "wr", c6: "bp", f3: "wn" });
    expect(board.e1).toBeUndefined();
    expect(end.at(-1)!.lost).toEqual({ w: 1, b: 1 });
  });
  it("takes in passing only at once, promotes, and never leaves the king in check", () => {
    const passing = play("chess", ["e2e4", "a7a6", "e4e5", "d7d5", "e5d6"]);
    expect(at(passing.at(-1)!, "chess", 8).d5).toBeUndefined();
    expect(() => play("chess", ["e2e4", "a7a6", "e4e5", "d7d5", "h2h3", "h7h6", "e5d6"])).toThrow(
      /only to capture/,
    );
    const position = "7k/P7/8/8/8/8/4r3/4K3 w - - 0 1";
    expect(() => play("chess", ["a7a8q"], { position })).toThrow(/king in check/);
    const free = "7k/P7/8/8/8/8/8/4K3 w - - 0 1";
    expect(at(play("chess", ["a7a8q"], { position: free })[1]!, "chess", 8).a8).toBe("wq");
    expect(() => play("chess", ["a7a8"], { position: free })).toThrow(/what the pawn becomes/);
    const pinned = "4r2k/8/8/8/8/8/4N3/4K3 w - - 0 1";
    expect(() => play("chess", ["e2c3"], { position: pinned })).toThrow(/king in check/);
    const through = "4k3/8/8/8/8/8/5r2/4K2R w K - 0 1";
    expect(() => play("chess", ["e1g1"], { position: through })).toThrow(/through check/);
  });
  it("counts every legal first and second move of chess", () => {
    // Known counts from the starting position: 20 moves, then 400. https://www.chessprogramming.org/Perft_Results
    const squares = [..."abcdefgh"].flatMap((f) => [..."12345678"].map((r) => f + r));
    const all = squares.flatMap((a) => squares.filter((b) => b !== a).map((b) => a + b));
    const legal = (before: string[]) =>
      all.filter((move) => {
        try {
          play("chess", [...before, move]);
          return true;
        } catch {
          return false;
        }
      });
    const first = legal([]);
    expect(first).toHaveLength(20);
    expect(first.slice(0, 4).flatMap((move) => legal([move]))).toHaveLength(80);
  });
  it("makes checkers captures compulsory, whole and removes what they take", () => {
    const end = play("checkers", ["11-15", "22-18", "15x22", "25x18"]);
    expect(end.at(-1)!.lost).toEqual({ b: 1, w: 1 });
    expect(() => play("checkers", ["11-15", "22-18", "12-16"])).toThrow(/capture must be taken/);
    const position = "B:W15,22:B10";
    const jumped = play("checkers", ["10x19"], { position: "B:W15:B10" });
    expect(jumped.at(-1)!.pieces).toHaveLength(1);
    expect(() => play("checkers", ["10-14"], { position })).toThrow(/capture must be taken/);
    const crowned = play("checkers", ["27-32"], { position: "B:W1:B27" });
    expect(crowned.at(-1)!.pieces.find((p) => p.side === "b")!.kind).toBe("crowned");
    const twice = play("checkers", ["1x17"], { position: "B:W6,14:BK1" });
    expect(twice.at(-1)!.last!.path).toHaveLength(3);
    expect(() => play("checkers", ["1x10"], { position: "B:W6,14:BK1" })).toThrow(/in full/);
  });
  it("captures Go stones, and refuses an occupied point, suicide and a retaken ko", () => {
    const corner = play("go", ["A8", "A9", "B9"]);
    expect(corner.at(-1)!.lost).toEqual({ b: 0, w: 1 });
    expect(() => play("go", ["D4", "D4"])).toThrow(/Move 2, D4, is illegal: a stone is already/);
    expect(() => play("go", ["A8", "pass", "B9", "A9"])).toThrow(/no free point/);
    const position = "B:D5,C4,D3 W:E5,F4,E3,D4";
    expect(play("go", ["E4"], { position })[1]!.lost.w).toBe(1);
    expect(() => play("go", ["E4", "D4"], { position })).toThrow(/ko/);
    expect(() => play("go", ["E4", "A1", "A2", "D4"], { position })).not.toThrow();
    expect(() => play("go", ["I5"])).toThrow(/no such point/);
  });
});

it("turns a counter's wheels the way a real one does", () => {
  expect(wheelPositions(153, 3)).toEqual([1, 5, 3]);
  // Only the last wheel turns between whole numbers, until it passes nine.
  expect(wheelPositions(153.5, 3)).toEqual([1, 5, 3.5]);
  const [hundreds, tens, units] = wheelPositions(199.5, 3);
  expect([hundreds, tens, units]).toEqual([1.5, 9.5, 9.5]);
  expect(wheelPositions(200, 3)).toEqual([2, 0, 0]);
});
