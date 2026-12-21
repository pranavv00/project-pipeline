import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { redact, Slug, type PublishMode } from "@studio/core";
import { dataBlock } from "@studio/agents";
import { learnedLessons, confirmedPosts, type Brand, type Db } from "@studio/db";
import { brandDay } from "../research/activities";

/** The live prompts load top-level notes only. Keep simulated feedback out of those files. */
export function noteFolder(root: string, slug: string, mode: PublishMode) {
  if (mode === "live") return join(root, Slug.parse(slug));
  // Custom scratch roots (pipeline simulations) must stay self-contained.
  const workspace = basename(root) === "brain" ? dirname(root) : root;
  return join(workspace, ".studio", "brain", Slug.parse(slug), "dry_run");
}

// https://nodejs.org/api/fs.html#fspromisesrenameoldpath-newpath
/** Replace a note atomically so readers never see a partial report or a truncated lesson. */
export async function writeNote(path: string, body: string) {
  const temp = path + "." + randomUUID() + ".tmp";
  const safe = String(redact(body));
  await writeFile(temp, safe);
  await rename(temp, path);
  return safe;
}

async function appendMissing(
  folder: string,
  name: string,
  title: string,
  lines: Map<string, string>,
) {
  if (!lines.size) return;
  const path = join(folder, name + ".md");
  const body = await readFile(path, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e;
    return "# " + title + "\n";
  });
  const missing = [...lines].filter(([id]) => !body.includes(id)).map(([, line]) => line);
  if (missing.length) await writeNote(path, body.trimEnd() + "\n\n" + missing.join("\n") + "\n");
}

const clean = (s: string) => s.replace(/[<>[\]\r\n]/g, " ").trim();

/** Reconcile from durable rows on every retry, including a crash between writing the two notes. */
export async function syncLearningNotes(
  db: Db,
  brand: Brand,
  mode: PublishMode,
  root: string,
  at: Date,
) {
  const folder = noteFolder(root, brand.slug, mode);
  const scope = { brandId: brand.id, mode };
  return db.transaction(async (tx) => {
    // Serialize read-modify-write across workers. https://www.postgresql.org/docs/current/explicit-locking.html
    await tx.query("SELECT id FROM brands WHERE id=$1 FOR UPDATE", [brand.id]);
    const topics = new Map<string, string>();
    for (const row of await confirmedPosts(tx, scope, at)) {
      if (topics.has(row.videoId)) continue;
      topics.set(
        row.videoId,
        dataBlock(
          "covered topic",
          `- ${brandDay(row.published, brand)} · ${clean(row.topic)} · ${clean(row.style ?? "unknown style")} · ${row.videoId}`,
        ),
      );
    }
    const lessons = new Map<string, string>();
    for (const row of await learnedLessons(tx, scope)) {
      lessons.set(
        row.id,
        `- ${brandDay(row.created, brand)} · ${row.statement} Evidence — ${row.evidence.videoIds.join(", ")} <!-- ${row.id} -->`,
      );
    }
    if (topics.size || lessons.size) await mkdir(folder, { recursive: true });
    await appendMissing(folder, "topics-covered", "Topics covered", topics);
    await appendMissing(folder, "lessons", "Lessons", lessons);
    return topics.size;
  });
}
