import { manageProviders } from "@studio/workflows";
import type { Command } from "../command";

export const providersCommand: Command = {
  name: "providers",
  usage: "providers <list|add|remove|test|route|doctor>",
  summary: "Manage agent instances. Only test spends quota.",
  options: {
    kind: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    "key-env": { type: "string" },
    "base-url": { type: "string" },
    images: { type: "boolean" },
  },
  async run({ rt, args, values, out, fail }) {
    try {
      await manageProviders(rt.config.providersFile, rt.db, args, values, out);
      return 0;
    } catch (error) {
      return fail(error instanceof Error ? error.message : "Provider command failed.");
    }
  },
};
