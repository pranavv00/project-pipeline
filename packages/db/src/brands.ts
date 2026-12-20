import { AutonomyMode, BrandId, BrandProfile, Language, StyleId, StyleSpec } from "@studio/core";
import type { Queryable } from "./client";

export interface Brand {
  id: BrandId;
  slug: string;
  name: string;
  language: Language;
  autonomyMode: AutonomyMode;
  profile: BrandProfile;
  paused: boolean;
}

export interface Style {
  id: StyleId;
  slug: string;
  name: string;
  description: string;
  spec: StyleSpec;
}

interface BrandRow {
  id: string;
  slug: string;
  name: string;
  language: string;
  autonomy_mode: string;
  profile: unknown;
  paused: boolean;
}

interface StyleRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  spec: unknown;
}

const BRAND_COLUMNS = "id, slug, name, language, autonomy_mode, profile, paused";
const STYLE_COLUMNS = "s.id, s.slug, s.name, s.description, s.spec";

// The profile and spec columns are edited by hand and by the dashboard, so
// they are parsed on the way out, not trusted.
function toBrand(row: BrandRow): Brand {
  return {
    id: BrandId.parse(row.id),
    slug: row.slug,
    name: row.name,
    language: Language.parse(row.language),
    autonomyMode: AutonomyMode.parse(row.autonomy_mode),
    profile: BrandProfile.parse(row.profile),
    paused: row.paused,
  };
}

function toStyle(row: StyleRow): Style {
  return {
    id: StyleId.parse(row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    spec: StyleSpec.parse(row.spec),
  };
}

export async function listBrands(db: Queryable): Promise<Brand[]> {
  const { rows } = await db.query<BrandRow>(`SELECT ${BRAND_COLUMNS} FROM brands ORDER BY slug`);
  return rows.map(toBrand);
}

export async function getBrandBySlug(db: Queryable, slug: string): Promise<Brand | undefined> {
  const { rows } = await db.query<BrandRow>(`SELECT ${BRAND_COLUMNS} FROM brands WHERE slug = $1`, [
    slug,
  ]);
  return rows[0] ? toBrand(rows[0]) : undefined;
}

export async function getBrand(db: Queryable, id: BrandId): Promise<Brand | undefined> {
  const { rows } = await db.query<BrandRow>(`SELECT ${BRAND_COLUMNS} FROM brands WHERE id = $1`, [
    id,
  ]);
  return rows[0] ? toBrand(rows[0]) : undefined;
}

/** The styles a brand has adopted. */
export async function listBrandStyles(db: Queryable, brandId: BrandId): Promise<Style[]> {
  const { rows } = await db.query<StyleRow>(
    `SELECT ${STYLE_COLUMNS}
       FROM styles s JOIN brand_styles bs ON bs.style_id = s.id
      WHERE bs.brand_id = $1
      ORDER BY s.slug`,
    [brandId],
  );
  return rows.map(toStyle);
}

export async function listStyles(db: Queryable): Promise<Style[]> {
  const { rows } = await db.query<StyleRow>(
    `SELECT ${STYLE_COLUMNS} FROM styles s ORDER BY s.slug`,
  );
  return rows.map(toStyle);
}
