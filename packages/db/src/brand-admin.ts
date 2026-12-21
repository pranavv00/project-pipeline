import { BrandProfile, Language, Slug } from "@studio/core";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./client";

const brain = fileURLToPath(new URL("../../../brain", import.meta.url));

async function starterNotes(root: string, slug: string, name: string, profile: BrandProfile) {
  const folder = join(root, slug);
  const notes = {
    index: `# ${name}\n\n[[context]] · [[niche]] · [[competitors]] · [[how-we-make-videos]] · [[topics-covered]] · [[lessons]] · [[tasks]]`,
    context: "# Context\n\n" + profile.audience,
    niche: "# Niche\n\n" + profile.niche,
    "how-we-make-videos": "# How we make videos\n\n" + profile.tone,
    competitors: "# Competitors",
    "topics-covered": "# Topics covered",
    lessons: "# Lessons",
    tasks: "# Tasks",
  };
  await mkdir(folder, { recursive: true });
  for (const [key, body] of Object.entries(notes)) {
    // Preserve operator notes, including on retry after an interrupted setup.
    await writeFile(join(folder, key + ".md"), body + "\n", { flag: "wx" }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
  }
}

/** Validate the JSON envelope and create a brand with its selected style slugs. */
export async function addBrand(db: Db, input: unknown, root = brain) {
  if (!input || typeof input !== "object") throw new Error("Expected a brand JSON object");
  const fields = input as Record<string, unknown>;
  for (const key of Object.keys(fields)) {
    if (!["slug", "name", "language", "styles", "profile"].includes(key))
      throw new Error(`Unexpected field ${key}. New brands always start on approve_all.`);
  }
  const slug = Slug.parse(fields.slug);
  if (slug === "controller") throw new Error("controller is reserved for shared notes");
  const name = typeof fields.name === "string" && fields.name.trim();
  if (!name) throw new Error("Brand name is required");
  const language = Language.parse(fields.language);
  const profile = BrandProfile.strict().parse(fields.profile);
  if (!Array.isArray(fields.styles) || !fields.styles.length)
    throw new Error("Specify at least one style slug in styles");
  const styles = new Set(fields.styles.map((style: unknown) => Slug.parse(style)));
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO brands(slug,name,language,autonomy_mode,profile)
       VALUES ($1,$2,$3,'approve_all',$4::jsonb) ON CONFLICT (workspace_id, slug) DO NOTHING RETURNING id`,
      [slug, name, language, JSON.stringify(profile)],
    );
    if (!rows[0]) throw new Error("Brand already exists: " + slug);
    for (const style of styles) {
      const result = await tx.query(
        "INSERT INTO brand_styles(brand_id,style_id) SELECT $1,id FROM styles WHERE slug=$2",
        [rows[0].id, style],
      );
      if (!result.rowCount) throw new Error("Unknown style: " + style);
    }
    await starterNotes(root, slug, name, profile);
  });
  return slug;
}

/** Replace a validated profile or change pause state without writing autonomy. */
export async function setBrand(
  db: Db,
  slug: string,
  changes: { paused?: boolean; profile?: unknown },
  at: Date,
) {
  const profile =
    changes.profile === undefined
      ? null
      : JSON.stringify(BrandProfile.strict().parse(changes.profile));
  const result = await db.query(
    `UPDATE brands SET paused=coalesce($2,paused), profile=coalesce($3::jsonb,profile),
      updated_at=$4 WHERE slug=$1`,
    [slug, changes.paused ?? null, profile, at],
  );
  if (!result.rowCount) throw new Error("Unknown brand: " + slug);
}
