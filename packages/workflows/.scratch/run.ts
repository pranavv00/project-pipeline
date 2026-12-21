import { longestSharedRun, words } from "@studio/core";
import { DEMO_PAGES } from "../src/review/checks";
import { content } from "./content";
const s = content["Testing Hindi support in open speech models"]!.script as { lines: { text: string }[] };
const page = DEMO_PAGES["https://lab.techin24.example/tests/hindi-pin-codes"]!;
const all = s.lines.map((l) => l.text).join(" ");
const x = words(all), y = words(page);
for (let i = 0; i < x.length; i++) for (let n = 8; i + n <= x.length; n++) { const run = x.slice(i, i + n).join(" "); if (y.join(" ").includes(run)) console.log(run); }
