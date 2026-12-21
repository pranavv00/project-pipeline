import { LookPackId } from "@studio/core";
import type { Command } from "../command";

export const lookSheetsCommand: Command = {
  name: "look-sheets",
  usage: "look-sheets [--look <id>]",
  summary: "Draw every motion part in each film look, one contact sheet per shape.",
  options: { look: { type: "string" } },
  async run({ values, out, fail }) {
    const look = LookPackId.optional().safeParse(values.look);
    if (!look.success) return fail("Unknown look. Known: " + LookPackId.options.join(", "));
    const { renderLookSheets } = await import("@studio/render/look-sheets");
    await renderLookSheets(
      look.data ? [look.data] : LookPackId.options,
      "packages/render/docs/looks",
      { log: out },
    );
    return 0;
  },
};
