import { readFile } from "node:fs/promises";
import { addBrand, getBrandBySlug, listBrands, listBrandStyles, setBrand } from "@studio/db";
import type { Command } from "../command";

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, "utf8")) as unknown;
}

/** Expose brand management with an isolated notes directory for tests. */
export function makeBrandCommand(root?: string): Command {
  const usage =
    "brand list | show <slug> | add <file> | set <slug> [--pause|--resume] [--profile <file>]";
  return {
    name: "brand",
    usage,
    summary:
      "Add JSON with slug, name, language, styles (slugs) and profile. --profile replaces the profile only.",
    options: {
      pause: { type: "boolean" },
      resume: { type: "boolean" },
      profile: { type: "string" },
    },
    async run({ args, values, rt, out, fail }) {
      const [action, target] = args;
      const { pause, resume, profile } = values;
      if (args.length > 2 || (action !== "set" && (pause || resume || profile !== undefined)))
        return fail(usage);
      try {
        if (action === "list" && !target) {
          for (const brand of await listBrands(rt.db))
            out(
              [
                brand.slug,
                brand.name,
                brand.language,
                brand.autonomyMode,
                brand.paused ? "paused" : "active",
              ].join("  "),
            );
        } else if (action === "show" && target) {
          const brand = await getBrandBySlug(rt.db, target);
          if (!brand) return fail("Unknown brand: " + target);
          const styles = (await listBrandStyles(rt.db, brand.id)).map((s) => s.slug);
          out(JSON.stringify({ ...brand, styles }, null, 2));
        } else if (action === "add" && target) {
          const slug = await addBrand(rt.db, await readJson(target), root);
          out(slug + " added on approve_all");
        } else if (action === "set" && target) {
          if ((pause && resume) || (!pause && !resume && !profile)) return fail(usage);
          await setBrand(
            rt.db,
            target,
            {
              paused: pause ? true : resume ? false : undefined,
              profile: typeof profile === "string" ? await readJson(profile) : undefined,
            },
            rt.clock.now(),
          );
          out(target + (pause ? " paused" : resume ? " resumed" : " updated"));
        } else return fail(usage);
        return 0;
      } catch (error) {
        return fail(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

export const brandCommand = makeBrandCommand();
