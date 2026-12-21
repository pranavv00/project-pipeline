export type BoardGame = "chess" | "checkers" | "go";
export type Side = "b" | "w";
export type PieceKind = "stone" | "man" | "crowned" | "p" | "n" | "b" | "r" | "q" | "k";
export interface Piece {
  /** Stays with the piece as it moves, so a renderer can follow it. */
  id: number;
  side: Side;
  kind: PieceKind;
  /** Points are numbered row by row from the top left. */
  at: number;
}
export interface BoardPosition {
  pieces: readonly Piece[];
  turn: Side;
  /** Pieces each side has lost. */
  lost: Record<Side, number>;
  /** The move that led here: every point it touched, and what it took. */
  last?: { id: number | null; path: number[]; taken: readonly Piece[] };
}
export interface BoardRecord {
  game: BoardGame;
  /** Lines on a Go board. Chess and checkers are always 8. */
  size: number;
  /** Where play starts: FEN for chess, "B:W21,22,K23:B1,2" for checkers, "B:D4,Q16 W:D16" for Go. */
  position?: string;
  moves: readonly string[];
}

/** A move the rules do not allow, named so whoever wrote it can fix it. */
export class IllegalMove extends Error {
  constructor(
    readonly index: number,
    readonly move: string,
    reason: string,
  ) {
    super(`Move ${index + 1}, ${move}, is illegal: ${reason}`);
  }
}

const other = (s: Side): Side => (s === "b" ? "w" : "b");
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const START_DRAUGHTS = `B:W${range(21, 32)}:B${range(1, 12)}`;
function range(from: number, to: number) {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i).join(",");
}

/** Every position of a game, the start included. Throws IllegalMove at the first move the rules refuse. */
export function playMoves(record: BoardRecord): BoardPosition[] {
  const rules =
    record.game === "chess"
      ? chess(record.position ?? START_FEN)
      : record.game === "checkers"
        ? checkers(record.position ?? START_DRAUGHTS)
        : go(record.size, record.position ?? "");
  const positions = [rules.start];
  record.moves.forEach((move, i) => {
    const next = rules.play(positions.at(-1)!, move);
    if (typeof next === "string") throw new IllegalMove(i, move, next);
    positions.push(next);
  });
  return positions;
}

interface Rules {
  start: BoardPosition;
  /** The next position, or why the move is refused. Called once per move, in order. */
  play(from: BoardPosition, move: string): BoardPosition | string;
}
type Board = (Piece | undefined)[];
const boardOf = (pieces: readonly Piece[], points: number): Board => {
  const board: Board = Array.from({ length: points });
  for (const p of pieces) board[p.at] = p;
  return board;
};

// Chess. Moves are written from-to, with the new piece after a promotion: e2e4, e7e8q.

const squareName = (i: number) => "abcdefgh"[i % 8]! + String(8 - Math.floor(i / 8));
const squareAt = (name: string) => "abcdefgh".indexOf(name[0]!) + 8 * (8 - Number(name[1]));

function clear(board: Board, from: number, to: number): boolean {
  const dr = Math.sign(Math.floor(to / 8) - Math.floor(from / 8));
  const dc = Math.sign((to % 8) - (from % 8));
  for (let i = from + dr * 8 + dc; i !== to; i += dr * 8 + dc) if (board[i]) return false;
  return true;
}
/** Whether a piece strikes a square, whoever stands there. */
function strikes(board: Board, p: Piece, to: number): boolean {
  const dr = Math.floor(to / 8) - Math.floor(p.at / 8);
  const dc = (to % 8) - (p.at % 8);
  const [r, c] = [Math.abs(dr), Math.abs(dc)];
  const straight = (r === 0) !== (c === 0);
  const slant = r === c && r > 0;
  switch (p.kind) {
    case "n":
      return r * c === 2;
    case "k":
      return Math.max(r, c) === 1;
    case "r":
      return straight && clear(board, p.at, to);
    case "b":
      return slant && clear(board, p.at, to);
    case "q":
      return (straight || slant) && clear(board, p.at, to);
    default:
      return c === 1 && dr === (p.side === "w" ? -1 : 1);
  }
}
const attacked = (board: Board, square: number, by: Side) =>
  board.some((p) => p?.side === by && strikes(board, p, square));
const inCheck = (board: Board, side: Side) =>
  board.some((p) => p?.side === side && p.kind === "k" && attacked(board, p.at, other(side)));

function chess(fen: string): Rules {
  const [rows = "", turn = "w", castling = "-", passing = "-"] = fen.trim().split(/\s+/);
  const cells = [...rows.replace(/\//g, "")].flatMap((c) =>
    /\d/.test(c) ? Array.from({ length: Number(c) }, () => "") : [c],
  );
  if (cells.length !== 64 || cells.some((c) => c && !/[pnbrqk]/i.test(c)) || !/^[bw]$/.test(turn))
    throw new Error("Write the chess position as FEN");
  const pieces = cells.flatMap((c, at): Piece[] =>
    c
      ? [
          {
            id: at,
            at,
            side: c === c.toLowerCase() ? "b" : "w",
            kind: c.toLowerCase() as PieceKind,
          },
        ]
      : [],
  );
  for (const side of ["b", "w"] as const)
    if (pieces.filter((p) => p.side === side && p.kind === "k").length !== 1)
      throw new Error("Give each side one king");
  // What a FEN keeps beside the board: who may still castle, and the pawn that just ran two squares.
  let rights = castling;
  let skipped = passing === "-" ? -1 : squareAt(passing);
  return {
    start: { pieces, turn: turn as Side, lost: { b: 0, w: 0 } },
    play(position, move) {
      const parsed = /^([a-h][1-8])([a-h][1-8])([nbrq])?$/.exec(move);
      if (!parsed) return "write it as from-square to-square, such as e2e4";
      const [from, to] = [squareAt(parsed[1]!), squareAt(parsed[2]!)];
      const promote = parsed[3] as PieceKind | undefined;
      const side = position.turn;
      const board = boardOf(position.pieces, 64);
      const piece = board[from];
      if (!piece) return `${parsed[1]} is empty`;
      if (piece.side !== side) return `it is ${side === "w" ? "White" : "Black"}'s turn`;
      if (board[to]?.side === side) return `${parsed[2]} holds a piece of the same side`;
      const [row, toRow] = [Math.floor(from / 8), Math.floor(to / 8)];
      const forward = side === "w" ? -8 : 8;
      const home = side === "w" ? 60 : 4;
      let victim = board[to];
      let rook: { piece: Piece; to: number } | undefined;
      if (piece.kind === "p") {
        const run =
          from % 8 === to % 8 &&
          !victim &&
          (to - from === forward ||
            (to - from === 2 * forward &&
              row === (side === "w" ? 6 : 1) &&
              !board[from + forward]));
        if (!run) {
          if (!strikes(board, piece, to)) return "a pawn does not move that way";
          if (!victim && to === skipped) victim = board[to - forward];
          if (!victim) return "a pawn moves diagonally only to capture";
        }
        const lastRow = toRow === (side === "w" ? 0 : 7);
        if (lastRow !== Boolean(promote))
          return lastRow
            ? "say what the pawn becomes, such as e7e8q"
            : "only a pawn on the last row is promoted";
      } else {
        if (promote) return "only a pawn is promoted";
        const castles = piece.kind === "k" && from === home && Math.abs(to - from) === 2;
        if (castles) {
          const short = to > from;
          const corner = short ? home + 3 : home - 4;
          const right = short ? "k" : "q";
          const mover = board[corner];
          if (
            !rights.includes(side === "w" ? right.toUpperCase() : right) ||
            mover?.kind !== "r" ||
            mover.side !== side
          )
            return "castling is no longer allowed";
          if (!clear(board, from, corner)) return "a piece stands between king and rook";
          const middle = (from + to) / 2;
          if ([from, middle, to].some((s) => attacked(board, s, other(side))))
            return "the king may not castle out of or through check";
          rook = { piece: mover, to: middle };
        } else if (!strikes(board, piece, to)) return "that piece does not move that way";
      }
      const next = position.pieces
        .filter((p) => p !== victim)
        .map((p) =>
          p === piece
            ? { ...p, at: to, kind: promote ?? p.kind }
            : p === rook?.piece
              ? { ...p, at: rook.to }
              : p,
        );
      if (inCheck(boardOf(next, 64), side)) return "it leaves the king in check";
      const spent: Record<number, string> = { 60: "KQ", 63: "K", 56: "Q", 4: "kq", 7: "k", 0: "q" };
      for (const square of [from, to])
        rights = [...rights].filter((r) => !(spent[square] ?? "").includes(r)).join("");
      skipped = piece.kind === "p" && Math.abs(to - from) === 16 ? from + forward : -1;
      return {
        pieces: next,
        turn: other(side),
        lost: victim
          ? { ...position.lost, [victim.side]: position.lost[victim.side] + 1 }
          : position.lost,
        last: { id: piece.id, path: [from, to], taken: victim ? [victim] : [] },
      };
    },
  };
}

// Checkers, by the English rules. Dark squares are numbered 1 to 32 from Black's side: 11-15, 22x15x8.

const darkSquare = (n: number) => {
  const row = Math.floor((n - 1) / 4);
  return row * 8 + 2 * ((n - 1) % 4) + (row % 2 === 0 ? 1 : 0);
};
const darkNumber = (at: number) => Math.floor(at / 8) * 4 + Math.floor((at % 8) / 2) + 1;

function checkers(notation: string): Rules {
  const parts = /^([BW]):([BW])([K\d,]*):([BW])([K\d,]*)$/.exec(notation.replace(/\s|\.$/g, ""));
  if (!parts || parts[2] === parts[4])
    throw new Error("Write the checkers position as B:W21,22,K23:B1,2");
  const read = (side: string, list: string): Piece[] =>
    list
      .split(",")
      .filter(Boolean)
      .map((item) => {
        const n = Number(item.replace("K", ""));
        if (!Number.isInteger(n) || n < 1 || n > 32) throw new Error(`${item} is not a square`);
        return {
          id: n,
          side: side.toLowerCase() as Side,
          kind: item.startsWith("K") ? "crowned" : "man",
          at: darkSquare(n),
        };
      });
  const pieces = [...read(parts[2]!, parts[3]!), ...read(parts[4]!, parts[5]!)];
  if (new Set(pieces.map((p) => p.at)).size !== pieces.length)
    throw new Error("Put one piece on each square");

  const neighbours = (p: Piece, at: number, by: 1 | 2) => {
    const rows = p.kind === "crowned" ? [-1, 1] : [p.side === "b" ? 1 : -1];
    return rows.flatMap((r) =>
      [-1, 1].flatMap((c) => {
        const [row, col] = [Math.floor(at / 8) + r * by, (at % 8) + c * by];
        return row >= 0 && row < 8 && col >= 0 && col < 8
          ? [{ to: row * 8 + col, over: (Math.floor(at / 8) + r) * 8 + (at % 8) + c }]
          : [];
      }),
    );
  };
  /** Every complete chain of jumps: a jump that can go on must go on. */
  const jumps = (board: Board, p: Piece, path: number[], taken: Piece[]) => {
    const found: { path: number[]; taken: Piece[] }[] = [];
    for (const { to, over } of neighbours(p, path.at(-1)!, 2)) {
      const enemy = board[over];
      const free = !board[to] || to === p.at;
      if (!enemy || enemy.side === p.side || taken.includes(enemy) || !free) continue;
      const chain = { path: [...path, to], taken: [...taken, enemy] };
      const crowned = p.kind === "man" && [0, 7].includes(Math.floor(to / 8));
      const longer = crowned ? [] : jumps(board, p, chain.path, chain.taken);
      found.push(...(longer.length ? longer : [chain]));
    }
    return found;
  };
  return {
    start: { pieces, turn: parts[1]!.toLowerCase() as Side, lost: { b: 0, w: 0 } },
    play(position, move) {
      if (!/^\d{1,2}([-x]\d{1,2})+$/.test(move)) return "write it as 11-15 or 22x15";
      const wanted = move.split(/[-x]/).map(Number);
      const board = boardOf(position.pieces, 64);
      const side = position.turn;
      const piece = wanted[0]! >= 1 && wanted[0]! <= 32 ? board[darkSquare(wanted[0]!)] : undefined;
      if (!piece) return `square ${wanted[0]} is empty`;
      if (piece.side !== side) return `it is ${side === "w" ? "White" : "Black"}'s turn`;
      const own = position.pieces.filter((p) => p.side === side);
      const captures = own.flatMap((p) => jumps(board, p, [p.at], []).map((c) => ({ p, ...c })));
      const steps = neighbours(piece, piece.at, 1)
        .filter(({ to }) => !board[to])
        .map(({ to }) => ({ p: piece, path: [piece.at, to], taken: [] as Piece[] }));
      const legal = captures.length ? captures.filter((c) => c.p === piece) : steps;
      // A chain may be written in full, or by its first and last squares when that is clear enough.
      const numbers = (path: number[]) => path.map(darkNumber);
      const matches = legal.filter(({ path }) => {
        const n = numbers(path);
        return (
          n.join() === wanted.join() ||
          (wanted.length === 2 && n[0] === wanted[0] && n.at(-1) === wanted[1])
        );
      });
      if (matches.length > 1) return "two captures fit, so write every square it lands on";
      const chosen = matches[0];
      if (!chosen)
        return captures.length
          ? "a capture must be taken, and in full"
          : "that piece cannot go there";
      const to = chosen.path.at(-1)!;
      const crowned = [0, 7].includes(Math.floor(to / 8)) ? "crowned" : piece.kind;
      return {
        pieces: position.pieces
          .filter((p) => !chosen.taken.includes(p))
          .map((p) => (p === piece ? { ...p, at: to, kind: crowned } : p)),
        turn: other(side),
        lost: {
          ...position.lost,
          [other(side)]: position.lost[other(side)] + chosen.taken.length,
        },
        last: { id: piece.id, path: chosen.path, taken: chosen.taken },
      };
    },
  };
}

// Go. Points are a letter, skipping I, and a row counted from the bottom: D4, Q16, or pass.

export const GO_LETTERS = "ABCDEFGHJKLMNOPQRST";

function go(size: number, setup: string): Rules {
  const pointAt = (name: string) => {
    const m = /^([A-HJ-T])(\d{1,2})$/.exec(name.toUpperCase());
    const col = m ? GO_LETTERS.indexOf(m[1]!) : -1;
    const row = m ? size - Number(m[2]) : -1;
    return col >= 0 && col < size && row >= 0 && row < size ? row * size + col : -1;
  };
  const around = (at: number) => [
    ...(at % size > 0 ? [at - 1] : []),
    ...(at % size < size - 1 ? [at + 1] : []),
    ...(at >= size ? [at - size] : []),
    ...(at < size * (size - 1) ? [at + size] : []),
  ];
  /** The stones joined to one, or nothing if the group still has a free point beside it. */
  const captured = (board: Board, at: number): Piece[] => {
    const side = board[at]?.side;
    const group = new Set([at]);
    for (const point of group)
      for (const next of around(point)) {
        if (!board[next]) return [];
        if (board[next].side === side) group.add(next);
      }
    return [...group].map((p) => board[p]!);
  };
  const pieces: Piece[] = [];
  for (const group of setup.trim().split(/\s+/).filter(Boolean)) {
    const m = /^([BW]):(.+)$/i.exec(group);
    if (!m) throw new Error("Write the Go position as B:D4,Q16 W:D16");
    for (const name of m[2]!.split(",")) {
      const at = pointAt(name);
      if (at < 0 || pieces.some((p) => p.at === at)) throw new Error(`${name} is not a free point`);
      pieces.push({ id: pieces.length, side: m[1]!.toLowerCase() as Side, kind: "stone", at });
    }
  }
  const setupBoard = boardOf(pieces, size * size);
  if (pieces.some((p) => captured(setupBoard, p.at).length))
    throw new Error("Give every stone in the Go position a free point");
  let id = pieces.length;
  let forbidden = "";
  const picture = (ps: readonly Piece[]) =>
    ps
      .map((p) => p.side + p.at)
      .sort()
      .join();
  return {
    start: { pieces, turn: "b", lost: { b: 0, w: 0 } },
    play(position, move) {
      const side = position.turn;
      if (move.toLowerCase() === "pass") {
        forbidden = "";
        return { ...position, turn: other(side), last: { id: null, path: [], taken: [] } };
      }
      const at = pointAt(move);
      if (at < 0) return `there is no such point on a ${size} by ${size} board`;
      const board = boardOf(position.pieces, size * size);
      if (board[at]) return "a stone is already there";
      const stone: Piece = { id: id++, side, kind: "stone", at };
      board[at] = stone;
      const taken = new Set(
        around(at).flatMap((n) => (board[n]?.side === other(side) ? captured(board, n) : [])),
      );
      if (!taken.size && captured(board, at).length) return "the stone would have no free point";
      const next = [...position.pieces.filter((p) => !taken.has(p)), stone];
      if (picture(next) === forbidden) return "it takes back a ko at once";
      forbidden = picture(position.pieces);
      return {
        pieces: next,
        turn: other(side),
        lost: { ...position.lost, [other(side)]: position.lost[other(side)] + taken.size },
        last: { id: stone.id, path: [at], taken: [...taken] },
      };
    },
  };
}

/** A square or point as players write it. */
export function pointName(game: BoardGame, size: number, at: number): string {
  if (game === "chess") return squareName(at);
  if (game === "checkers") return String(darkNumber(at));
  return GO_LETTERS[at % size]! + String(size - Math.floor(at / size));
}
