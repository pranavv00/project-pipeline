import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { listBrands } from "@studio/db";
import {
  cleanPath,
  root,
  installed,
  versions,
  failureMessage,
  watchVideo,
  type Kind,
} from "@studio/workflows";
import type { Command } from "../command";

export const collectorsCommand: Command = {
  name: "collectors",
  usage: "collectors status|install|test [--brand demo] [--url URL]",
  summary: "Inspect, install or smoke-test isolated research collectors.",
  options: { brand: { type: "string" }, url: { type: "string" } },
  async run({ rt, args, values, out, fail }) {
    const [action] = args;
    if (args.length !== 1 || !action || !["status", "test", "install"].includes(action))
      return fail("Expected status, install or test");
    if (action === "install") {
      const { stdout } = await promisify(execFile)(
        "/bin/bash",
        [join(root, "scripts/collectors-install.sh")],
        { cwd: root, env: { PATH: cleanPath }, timeout: 1200000 },
      );
      out(stdout.trim());
      return 0;
    }
    const service = rt.collectors;
    if (!service) return fail("Collector service unavailable");
    const brands = await listBrands(rt.db);
    const brand = brands.find((b) => b.slug === (values.brand ?? "demo"));
    const kinds = Object.keys(versions) as Kind[];
    if (action === "status") {
      out(
        "Global switch " +
          (service.enabled ? "on" : "off") +
          " | research " +
          rt.config.sourcesMode,
      );
      for (const kind of kinds) {
        out(
          kind + " | " + versions[kind] + " | " + (installed(kind) ? "installed" : "not installed"),
        );
        for (const b of brands) {
          const last = await service.status(kind, b);
          const until = await service.cooldown(kind, b);
          out(
            "  " +
              b.slug +
              " | " +
              (kind !== "instagram" && b.profile.collectors?.[kind] ? "opted in" : "off") +
              " | " +
              (service.reason(kind, b) ??
                (until ? "back off until " + until.toISOString() : "ready")) +
              " | " +
              (last ? last.at + " " + last.result : "never run"),
          );
        }
      }
      return 0;
    }
    if (!brand) return fail("Unknown brand");
    for (const kind of kinds) {
      if (values.url && kind !== "video") continue;
      const why = service.reason(kind, brand);
      if (why) {
        out(kind + " | " + why);
        continue;
      }
      try {
        if (kind === "video") {
          const url =
            typeof values.url === "string"
              ? values.url
              : "https://www.youtube.com/watch?v=jNQXAC9IVRw";
          const card = await watchVideo(rt.agents, brand.id, url, {
            publicClip: true,
            model: rt.whisperModel,
            download: async (input, path) => {
              await service.run("video", brand, input, path);
            },
          });
          await service.record(kind, brand, "1 watched");
          out("video | 1 watched | " + JSON.stringify(card));
        } else {
          const target = { instagram: "nasa", x: "space", linkedin: "microsoft" }[kind];
          const items = await service.run(kind, brand, target);
          if (Array.isArray(items))
            out(
              kind +
                " | " +
                items.length +
                " items | " +
                JSON.stringify(items.map((item) => item.stats)),
            );
        }
      } catch (e) {
        out(kind + " | " + (await failureMessage(service, kind, brand, e)));
      }
    }
    return 0;
  },
};
