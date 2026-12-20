/**
 * Finds SQL that would change a video's state. Used by the source scan in
 * `state-writer-only.test.ts`, which fails if any file but the state writer
 * contains such a statement.
 */

const STATE_COLUMNS =
  "(?:state|held_from|hold_reason|rework_count|review_on_file|cleared_package_id)";

/**
 * Postgres accepts many spellings of the same statement. Reduce them to one
 * before matching: drop identifier quotes, the schema prefix and ONLY, and
 * collapse whitespace.
 */
export function normaliseSql(text: string): string {
  return text
    .replace(/"/g, "")
    .replace(/\bpublic\s*\.\s*videos\b/gi, "videos")
    .replace(/\b(update|from|into)\s+only\s+/gi, "$1 ")
    .replace(/\s+/g, " ");
}

export const FORBIDDEN: { name: string; pattern: RegExp }[] = [
  {
    // Covers both `SET state = ...` and `SET (state, updated_at) = (...)`.
    name: "UPDATE of a video state column",
    pattern: new RegExp(
      `update videos\\b[^;]*?\\bset\\b[^;]*?(?:\\b${STATE_COLUMNS}\\s*=|\\([^)]*\\b${STATE_COLUMNS}\\b[^)]*\\)\\s*=)`,
      "i",
    ),
  },
  {
    name: "INSERT into videos that names a state column",
    pattern: new RegExp(`insert into videos\\s*\\([^)]*\\b${STATE_COLUMNS}\\b[^)]*\\)`, "i"),
  },
  // MERGE can update or insert, so no file but the state writer may MERGE into videos at all.
  { name: "MERGE into videos", pattern: /merge into videos\b/i },
  { name: "posing as the state writer", pattern: /studio\.state_writer/ },
];

export const offends = (text: string) => {
  const sql = normaliseSql(text);
  return FORBIDDEN.filter(({ pattern }) => pattern.test(sql)).map(({ name }) => name);
};
