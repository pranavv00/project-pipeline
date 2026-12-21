import { brandResults, type Brand, type Db } from "@studio/db";

/** Read one brand in one mode, including the reviewed cover or its active test variant. */
export async function readResults(db: Db, brand: Brand, mode: "dry_run" | "live", now: Date) {
  const results = await brandResults(db, { brandId: brand.id, mode }, now);
  // Neither the slot preference nor the selected thumbnail ID is in brandResults.
  const { rows } = await db.query<{ enabled: boolean; post: string | null; cover: string | null }>(
    `
    SELECT b.use_result_slots AS enabled, p.id AS post,
      (SELECT a.id FROM artifacts a
       WHERE a.video_id=p.video_id AND a.kind='thumbnail'
         AND a.storage_key=coalesce((
           SELECT t.variants->>(CASE WHEN t.second_start <= $3 THEN 1 ELSE 0 END)
           FROM variant_tests t WHERE t.publication_id=p.id AND t.mode=p.mode
             AND t.kind='cover' AND t.first_start <= $3
           ORDER BY t.created_at DESC LIMIT 1
         ),pkg.content->>'thumbnailKey')
       ORDER BY a.created_at DESC LIMIT 1) AS cover
    FROM brands b
    LEFT JOIN videos v ON v.brand_id=b.id
    LEFT JOIN publications p ON p.video_id=v.id AND p.status='confirmed'
      AND p.mode=$2 AND p.published_at <= $3
    LEFT JOIN artifacts pkg ON pkg.id=p.package_id AND pkg.video_id=v.id
    WHERE b.id=$1`,
    [brand.id, mode, now],
  );
  if (!rows[0]) throw new Error("Brand unavailable");
  const covers = new Map(rows.map((r) => [r.post, r.cover]));
  return { ...results, brand, enabled: rows[0].enabled, covers };
}
export type Results = Awaited<ReturnType<typeof readResults>>;
