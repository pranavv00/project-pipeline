import type { Runtime } from "@studio/workflows";

/**
 * One `pnpm studio <name>` command. Each command lives in its own file under
 * `commands/` and is listed once in `commands/index.ts`.
 */
export interface Command {
  name: string;
  /** Shown in help, after `pnpm studio`. */
  usage: string;
  summary: string;
  /** Flags this command accepts, in the shape `node:util` parseArgs takes. */
  options?: Record<string, { type: "string" | "boolean"; short?: string }>;
  run(ctx: CommandContext): Promise<number>;
}

export interface CommandContext {
  values: Record<string, string | boolean | undefined>;
  /** Words after the command name. */
  args: string[];
  rt: Runtime;
  /** Writes a line to stdout. Command output owns stdout; logs go to stderr. */
  out: (text: string) => void;
  /** Writes a message to stderr and returns exit code 1. */
  fail: (message: string) => number;
}
