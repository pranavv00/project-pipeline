import { z } from "zod";
import { lateFrame, refuse, stepTimes, text, type Manifest } from "./shared";
import { IllegalMove, playMoves } from "../sim/board";
import type { TimedAction } from "../cues";

export const schema = z
  .strictObject({
    title: text(50).optional(),
    game: z.enum(["chess", "checkers", "go"]),
    /** Lines on a Go board. */
    size: z.union([z.literal(9), z.literal(13), z.literal(19)]).default(19),
    position: z
      .string()
      .max(900)
      .optional()
      .describe("Where play starts: FEN, B:W21,22,K23:B1,2 or B:D4,Q16 W:D16"),
    moves: z
      .array(z.string().min(2).max(24))
      .min(1)
      .max(60)
      .describe("Chess e2e4, checkers 11-15 or 22x15, Go Q16 or pass"),
    /** Black and White, as shown beside the board. */
    players: z.strictObject({ black: text(20), white: text(20) }).optional(),
    mark: z
      .strictObject({ move: z.int().min(1).max(60), label: text(24) })
      .optional()
      .describe("One move to ring, counted from the first in the list"),
    msPerMove: z.int().min(250).max(3000).default(650),
  })
  .superRefine((p, ctx) => {
    try {
      const last = playMoves(p);
      if (p.mark && !last[p.mark.move]?.last?.path.length)
        refuse(ctx, "Mark a move from the list that puts a piece on the board", ["mark", "move"]);
    } catch (error) {
      refuse(
        ctx,
        (error as Error).message,
        error instanceof IllegalMove ? ["moves", error.index] : ["position"],
      );
    }
  });
type Props = z.infer<typeof schema>;
export const boardTimes = (p: Props, actions: readonly TimedAction[]) =>
  stepTimes(p.moves.length, p.msPerMove, actions, "move", 700);
const CUES = { chess: "chess_move", checkers: "checker_move", go: "stone_place" } as const;
export const manifest: Manifest<"board", Props> = {
  id: "board",
  kind: "game",
  note: "Chess, checkers or Go played move by move. Illegal moves are refused.",
  actions: ["move"],
  cues: (p, a) =>
    boardTimes(p, a).flatMap((atMs, i) =>
      p.moves[i]!.toLowerCase() === "pass" ? [] : [{ name: CUES[p.game], atMs }],
    ),
  busiestAt: (p, durationMs, a) => lateFrame(durationMs, boardTimes(p, a).at(-1)! + 200),
  needsMs: (p, a) => boardTimes(p, a).at(-1)! + 1100,
  minMs: 2600,
  maxPerChapter: 3,
};
