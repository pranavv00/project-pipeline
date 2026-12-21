import { checkStorage, failure, demoWorld } from "@studio/workflows";
import type { Command } from "../command";
export const demoWorldCommand: Command = {
  name: "demo-world",
  usage: "demo-world [--days 14] [--render | --no-render] [--reset]",
  summary: "Build a simulated studio, or remove only its dry-run data.",
  options: {
    days: { type: "string" },
    reset: { type: "boolean" },
    render: { type: "boolean" },
    "no-render": { type: "boolean" },
  },
  async run({ rt, values, out, fail }) {
    if (values.render && values["no-render"]) return fail("Choose either --render or --no-render");
    try {
      await checkStorage(rt);
    } catch (error) {
      return fail(failure(error).detail);
    }
    const start = rt.clock.now();
    const lines = await demoWorld(rt, {
      days: Number(values.days ?? 14),
      render: !values["no-render"],
      reset: values.reset === true,
      progress: (line) => rt.log.info(line),
    });
    lines.forEach(out);
    out("Elapsed " + ((+rt.clock.now() - +start) / 1000).toFixed(1) + "s");
    return 0;
  },
};
