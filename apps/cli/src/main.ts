import { parseArgs } from "node:util";
import { createLogger, type LogLevel } from "@studio/core";
import { createRuntime } from "@studio/workflows";
import { formatResearch, research } from "./research";

const USAGE = `Studio

Usage:
  pnpm studio research --brand <slug> [--day YYYY-MM-DD] [--json]
      Scout, brief and rule on today's topics for one brand.

Options:
  --verbose   Show log lines (they go to stderr).

With no .env the command runs fully offline: recorded sources, recorded agent
answers and an embedded database under .studio/.`;

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      brand: { type: "string" },
      day: { type: "string" },
      json: { type: "boolean", default: false },
      verbose: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const command = positionals[0];
  if (values.help || !command || command === "help") {
    process.stdout.write(USAGE + "\n");
    return command || values.help ? 0 : 1;
  }

  // Command output owns stdout. Logs go to stderr, and only warnings unless asked.
  const shown: LogLevel[] = values.verbose ? ["debug", "info", "warn", "error"] : ["warn", "error"];
  const log = createLogger((line, level) => {
    if (shown.includes(level)) process.stderr.write(line + "\n");
  });

  switch (command) {
    case "research": {
      if (!values.brand) {
        process.stderr.write("research needs --brand <slug>, for example --brand demo\n");
        return 1;
      }
      if (values.day && !/^\d{4}-\d{2}-\d{2}$/.test(values.day)) {
        process.stderr.write("--day must look like 2026-12-21\n");
        return 1;
      }
      const rt = await createRuntime(process.env, { log });
      try {
        const report = await research(rt, { brandSlug: values.brand, day: values.day });
        process.stdout.write(
          (values.json ? JSON.stringify(report, null, 2) : formatResearch(report)) + "\n",
        );
        return 0;
      } finally {
        await rt.close();
      }
    }
    default:
      process.stderr.write(`Unknown command "${command}".\n\n${USAGE}\n`);
      return 1;
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
  process.exitCode = 1;
}
