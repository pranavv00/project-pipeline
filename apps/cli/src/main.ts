import { parseArgs } from "node:util";
import { createLogger, type LogLevel } from "@studio/core";
import { createRuntime } from "@studio/workflows";
import { COMMANDS } from "./commands/index";

function usage(): string {
  const width = Math.max(...COMMANDS.map((c) => c.usage.length));
  return [
    "Studio",
    "",
    "Usage:",
    ...COMMANDS.map((c) => `  pnpm studio ${c.usage.padEnd(width)}  ${c.summary}`),
    "",
    "Options for every command:",
    "  --verbose   Show log lines (they go to stderr).",
    "",
    "With no .env the commands run fully offline: recorded sources, recorded agent",
    "answers and an embedded database under .studio/.",
  ].join("\n");
}

async function main(argv: string[]): Promise<number> {
  const name = argv[0];
  const command = COMMANDS.find((c) => c.name === name);
  if (!name || name === "help" || name === "--help" || name === "-h") {
    process.stdout.write(usage() + "\n");
    return name ? 0 : 1;
  }
  if (!command) {
    process.stderr.write(`Unknown command "${name}".\n\n${usage()}\n`);
    return 1;
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    allowPositionals: true,
    options: { ...command.options, verbose: { type: "boolean" } },
  });

  // Command output owns stdout. Logs go to stderr, and only warnings unless asked.
  const shown: LogLevel[] = values.verbose ? ["debug", "info", "warn", "error"] : ["warn", "error"];
  const log = createLogger((line, level) => {
    if (shown.includes(level)) process.stderr.write(line + "\n");
  });

  const rt = await createRuntime(process.env, { log });
  try {
    return await command.run({
      values,
      args: positionals,
      rt,
      out: (text) => void process.stdout.write(text + "\n"),
      fail: (message) => {
        process.stderr.write(message + "\n");
        return 1;
      },
    });
  } finally {
    await rt.close();
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
