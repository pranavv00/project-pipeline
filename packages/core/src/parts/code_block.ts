import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z
  .strictObject({
    language: text(16),
    code: z
      .string()
      .min(1)
      .max(400)
      .refine((code) => code.trim() !== "", "code cannot be blank")
      .refine((code) => code.split("\n").length <= 12, "at most 12 lines"),
    caption: text(60).optional(),
    highlightLines: z.array(z.int().min(1).max(12)).max(4).default([]),
    /** Lines shown as added or removed, for a diff. */
    added: z.array(z.int().min(1).max(12)).max(6).default([]),
    removed: z.array(z.int().min(1).max(12)).max(6).default([]),
    /** An editor window, or a terminal with a prompt and its output. */
    variant: z.enum(["editor", "terminal"]).default("editor"),
  })
  .refine(
    (block) =>
      [...block.highlightLines, ...block.added, ...block.removed].every(
        (n) => n <= block.code.split("\n").length,
      ),
    {
      message: "highlightLines, added and removed must point at lines the code has",
      path: ["highlightLines"],
    },
  )
  .refine((block) => !block.added.some((n) => block.removed.includes(n)), {
    message: "a line cannot be both added and removed",
    path: ["added"],
  });
export const manifest: Manifest<"code_block", z.infer<typeof schema>> = {
  id: "code_block",
  kind: "code",
  note: "A short code or config snippet.",
  actions: [],
  cues: () => [{ name: "type_key", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 800,
  maxPerChapter: 4,
};
