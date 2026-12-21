import { z } from "zod";
import { text, type Manifest } from "./shared";

export const schema = z
  .strictObject({
    document: text(50),
    section: text(20).optional(),
    excerpt: text(260),
    /** Words copied exactly from the excerpt. */
    highlight: text(120),
    plain: text(90).optional(),
  })
  .refine((doc) => doc.excerpt.includes(doc.highlight), {
    message: "highlight must be copied exactly from the excerpt",
    path: ["highlight"],
  });
export const manifest: Manifest<"document_highlight", z.infer<typeof schema>> = {
  id: "document_highlight",
  kind: "document",
  note: "A passage from a primary document with the key words marked.",
  actions: [],
  cues: () => [{ name: "page_turn", atMs: 0 }],
  busiestAt: (_, durationMs) => durationMs * 0.84,
  minMs: 1800,
  maxPerChapter: 4,
};
