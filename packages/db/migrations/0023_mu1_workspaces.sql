-- Multi-user tenancy (mu1): workspaces, memberships, service_flags, per-workspace
-- unique keys, composite tenant foreign keys, row-level security, and studio_app.
--
-- PostgreSQL docs checked before writing this migration:
-- - Row security, FORCE ROW LEVEL SECURITY, BYPASSRLS, and RI bypass:
--   https://www.postgresql.org/docs/current/ddl-rowsecurity.html
-- - CREATE POLICY FOR ALL, USING, and WITH CHECK semantics:
--   https://www.postgresql.org/docs/current/sql-createpolicy.html
-- - SET LOCAL, SET ROLE, and transaction-local set_config(..., true):
--   https://www.postgresql.org/docs/current/sql-set.html
-- - CREATE VIEW WITH (security_invoker = true):
--   https://www.postgresql.org/docs/current/sql-createview.html

-- ---------------------------------------------------------------- roots & service tables

CREATE TABLE workspaces (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

-- user_id is an opaque text id from the identity layer (no auth FK until mu3).
CREATE TABLE memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  user_id      text NOT NULL,
  role         text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  PRIMARY KEY (workspace_id, user_id)
);

-- Global flags owned by the service itself (kill switch and worker heartbeats).
CREATE TABLE service_flags (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Seed the first workspace for existing single-operator data and desktop installs.
INSERT INTO workspaces (id, name)
VALUES ('00000000-0000-4000-8000-000000000001', 'Local Studio')
ON CONFLICT (id) DO NOTHING;

INSERT INTO memberships (workspace_id, user_id, role)
VALUES ('00000000-0000-4000-8000-000000000001', 'local-owner', 'owner')
ON CONFLICT (workspace_id, user_id) DO NOTHING;

-- Move worker heartbeats from per-workspace system_flags into global service_flags.
INSERT INTO service_flags (key, value, updated_at)
SELECT key, value, updated_at
  FROM system_flags
 WHERE key LIKE 'publisher_heartbeat:%'
ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      updated_at = EXCLUDED.updated_at;

DELETE FROM system_flags WHERE key LIKE 'publisher_heartbeat:%';

-- ---------------------------------------------------------------- workspace_id on tenant tables

-- Every existing row lands in the first workspace during ADD COLUMN; the default
-- then switches to the transaction-local setting so unbound inserts fail closed.
-- nullif guards against '' returned by current_setting(..., true) after a local
-- setting ends, which would otherwise fail ::uuid casts.
-- https://www.postgresql.org/docs/current/sql-set.html
DO $$
DECLARE
  tenant_tables text[] := ARRAY[
    'brands',
    'accounts',
    'brand_styles',
    'candidates',
    'videos',
    'video_events',
    'topic_locks',
    'artifacts',
    'reviews',
    'publications',
    'metrics',
    'lessons',
    'agent_runs',
    'alerts',
    'system_flags',
    'scout_reads',
    'scout_breakers',
    'view_history',
    'video_progress',
    'scout_polls',
    'research_runs',
    'review_assessments',
    'publishing_waits',
    'learning_experiments',
    'performance_runs',
    'media_owners',
    'daily_videos',
    'variant_tests'
  ];
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = tbl AND column_name = 'workspace_id'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD COLUMN workspace_id uuid NOT NULL DEFAULT %L REFERENCES workspaces (id)',
        tbl,
        '00000000-0000-4000-8000-000000000001'
      );
    END IF;
    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN workspace_id SET DEFAULT nullif(current_setting(''app.workspace_id'', true), '''')::uuid',
      tbl
    );
  END LOOP;
END $$;

-- styles is hybrid: NULL workspace_id marks built-in styles readable by all and
-- writable by none, so existing library styles remain NULL.
ALTER TABLE styles
  ADD COLUMN IF NOT EXISTS workspace_id uuid REFERENCES workspaces (id);
ALTER TABLE styles
  ALTER COLUMN workspace_id SET DEFAULT nullif(current_setting('app.workspace_id', true), '')::uuid;

ALTER TABLE styles DROP CONSTRAINT IF EXISTS styles_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS styles_builtin_slug
  ON styles (slug)
  WHERE workspace_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS styles_workspace_slug
  ON styles (workspace_id, slug)
  WHERE workspace_id IS NOT NULL;

-- quota_ledger records the spending workspace while keeping youtube_project
-- rows visible service-wide (decision 6).
ALTER TABLE quota_ledger
  ADD COLUMN IF NOT EXISTS workspace_id uuid NOT NULL
  DEFAULT '00000000-0000-4000-8000-000000000001'
  REFERENCES workspaces (id);
ALTER TABLE quota_ledger
  ALTER COLUMN workspace_id SET DEFAULT nullif(current_setting('app.workspace_id', true), '')::uuid;

-- ---------------------------------------------------------------- per-workspace unique keys

-- brands.slug
ALTER TABLE brands DROP CONSTRAINT IF EXISTS brands_slug_key;
ALTER TABLE brands ADD CONSTRAINT brands_workspace_slug UNIQUE (workspace_id, slug);

-- alerts open dedupe_key
DROP INDEX IF EXISTS alerts_open_dedupe;
CREATE UNIQUE INDEX alerts_open_dedupe
  ON alerts (workspace_id, dedupe_key)
  WHERE acknowledged_at IS NULL;

-- topic_locks.topic_key
ALTER TABLE topic_locks DROP CONSTRAINT IF EXISTS topic_locks_pkey;
ALTER TABLE topic_locks ADD CONSTRAINT topic_locks_pkey PRIMARY KEY (workspace_id, topic_key);

-- media_owners.digest (drop the referencing FK first so the PK can become composite)
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT c.conname
      FROM pg_constraint c
     WHERE c.contype = 'f'
       AND c.conrelid = 'public.publications'::regclass
       AND c.confrelid = 'public.media_owners'::regclass
  LOOP
    EXECUTE format('ALTER TABLE public.publications DROP CONSTRAINT %I', fk.conname);
  END LOOP;
END $$;

ALTER TABLE media_owners DROP CONSTRAINT IF EXISTS media_owners_pkey;
ALTER TABLE media_owners ADD CONSTRAINT media_owners_pkey PRIMARY KEY (workspace_id, digest);
ALTER TABLE publications
  ADD CONSTRAINT publications_media_digest_fkey
  FOREIGN KEY (workspace_id, media_digest)
  REFERENCES media_owners (workspace_id, digest);

-- publications.idempotency_key
ALTER TABLE publications DROP CONSTRAINT IF EXISTS publications_idempotency_key_key;
ALTER TABLE publications
  ADD CONSTRAINT publications_workspace_idempotency_key UNIQUE (workspace_id, idempotency_key);

-- system_flags.key
ALTER TABLE system_flags DROP CONSTRAINT IF EXISTS system_flags_pkey;
ALTER TABLE system_flags ADD CONSTRAINT system_flags_pkey PRIMARY KEY (workspace_id, key);

-- accounts (platform, external_id) stays intentionally global so one real
-- channel cannot be connected to two Studio workspaces.

-- ---------------------------------------------------------------- composite foreign keys

-- Referential-integrity checks bypass row security, so every foreign key between
-- tenant tables must include workspace_id to block cross-workspace references.
-- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
-- Rerunnable: skips constraints whose columns already include workspace_id and
-- creates UNIQUE (workspace_id, <ref_cols>) on parents only when missing.
DO $$
DECLARE
  service_tables text[] := ARRAY[
    'schema_migrations',
    'workspaces',
    'memberships',
    'service_flags',
    'research_windows',
    'styles',
    'quota_ledger'
  ];
  fk record;
  src_ws_attnum smallint;
  ref_ws_attnum smallint;
  src_cols text;
  ref_cols text;
  src_col_list text[];
  ref_col_list text[];
  uniq_name text;
  fk_sql text;
BEGIN
  FOR fk IN
    SELECT c.oid,
           c.conname,
           c.conrelid,
           c.confrelid,
           src_rel.relname AS src_table,
           ref_rel.relname AS ref_table,
           c.conkey,
           c.confkey,
           c.confupdtype,
           c.confdeltype,
           c.confmatchtype,
           c.condeferrable,
           c.condeferred
      FROM pg_constraint c
      JOIN pg_class src_rel ON src_rel.oid = c.conrelid
      JOIN pg_namespace src_ns ON src_ns.oid = src_rel.relnamespace
      JOIN pg_class ref_rel ON ref_rel.oid = c.confrelid
      JOIN pg_namespace ref_ns ON ref_ns.oid = ref_rel.relnamespace
     WHERE c.contype = 'f'
       AND src_ns.nspname = 'public'
       AND ref_ns.nspname = 'public'
       AND NOT (src_rel.relname = ANY(service_tables))
       AND NOT (ref_rel.relname = ANY(service_tables))
     ORDER BY src_rel.relname, c.conname
  LOOP
    SELECT attnum INTO src_ws_attnum
      FROM pg_attribute
     WHERE attrelid = fk.conrelid AND attname = 'workspace_id' AND NOT attisdropped;
    SELECT attnum INTO ref_ws_attnum
      FROM pg_attribute
     WHERE attrelid = fk.confrelid AND attname = 'workspace_id' AND NOT attisdropped;

    -- Already composite on workspace_id.
    CONTINUE WHEN src_ws_attnum = ANY(fk.conkey) AND ref_ws_attnum = ANY(fk.confkey);

    SELECT array_agg(a.attname::text ORDER BY k.ord),
           string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
      INTO src_col_list, src_cols
      FROM unnest(fk.conkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = fk.conrelid AND a.attnum = k.attnum;

    SELECT array_agg(a.attname::text ORDER BY k.ord),
           string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
      INTO ref_col_list, ref_cols
      FROM unnest(fk.confkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a ON a.attrelid = fk.confrelid AND a.attnum = k.attnum;

    -- Ensure the parent has a matching UNIQUE or PRIMARY KEY on (workspace_id, <ref_cols>).
    IF NOT EXISTS (
      SELECT 1
        FROM pg_constraint u
       WHERE u.contype IN ('p', 'u')
         AND u.conrelid = fk.confrelid
         AND u.conkey = (ARRAY[ref_ws_attnum] || fk.confkey)
    ) THEN
      uniq_name := fk.ref_table || '_workspace_' || array_to_string(ref_col_list, '_') || '_key';
      IF length(uniq_name) > 63 THEN
        uniq_name := left(uniq_name, 54) || '_' || substr(md5(uniq_name), 1, 8);
      END IF;
      EXECUTE format(
        'ALTER TABLE public.%I ADD CONSTRAINT %I UNIQUE (workspace_id, %s)',
        fk.ref_table,
        uniq_name,
        ref_cols
      );
    END IF;

    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', fk.src_table, fk.conname);

    fk_sql := format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (workspace_id, %s) REFERENCES public.%I (workspace_id, %s)',
      fk.src_table,
      fk.conname,
      src_cols,
      fk.ref_table,
      ref_cols
    );

    fk_sql := fk_sql || CASE fk.confmatchtype
      WHEN 'f' THEN ' MATCH FULL'
      WHEN 'p' THEN ' MATCH PARTIAL'
      ELSE ''
    END;
    fk_sql := fk_sql || CASE fk.confupdtype
      WHEN 'r' THEN ' ON UPDATE RESTRICT'
      WHEN 'c' THEN ' ON UPDATE CASCADE'
      WHEN 'n' THEN ' ON UPDATE SET NULL'
      WHEN 'd' THEN ' ON UPDATE SET DEFAULT'
      ELSE ''
    END;
    fk_sql := fk_sql || CASE fk.confdeltype
      WHEN 'r' THEN ' ON DELETE RESTRICT'
      WHEN 'c' THEN ' ON DELETE CASCADE'
      WHEN 'n' THEN ' ON DELETE SET NULL'
      WHEN 'd' THEN ' ON DELETE SET DEFAULT'
      ELSE ''
    END;
    IF fk.condeferrable THEN
      fk_sql := fk_sql || ' DEFERRABLE' || CASE WHEN fk.condeferred THEN ' INITIALLY DEFERRED' ELSE ' INITIALLY IMMEDIATE' END;
    END IF;

    EXECUTE fk_sql;
  END LOOP;
END $$;

-- styles.workspace_id is nullable for built-in styles, so brand_styles.style_id
-- and videos.style_id cannot use a composite FK. Enforce visibility as invoker.
-- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
CREATE OR REPLACE FUNCTION check_style_visible() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.style_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM styles s
     WHERE s.id = NEW.style_id
       AND (s.workspace_id IS NULL OR s.workspace_id = NEW.workspace_id)
  ) THEN
    RAISE EXCEPTION 'style does not belong to this workspace';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS brand_styles_style_visible ON brand_styles;
CREATE TRIGGER brand_styles_style_visible
  BEFORE INSERT OR UPDATE OF workspace_id, style_id ON brand_styles
  FOR EACH ROW EXECUTE FUNCTION check_style_visible();

DROP TRIGGER IF EXISTS videos_style_visible ON videos;
CREATE TRIGGER videos_style_visible
  BEFORE INSERT OR UPDATE OF workspace_id, style_id ON videos
  FOR EACH ROW EXECUTE FUNCTION check_style_visible();

-- ---------------------------------------------------------------- security_invoker views

-- Views check base-table RLS using their owner unless security_invoker = true.
-- https://www.postgresql.org/docs/current/sql-createview.html
CREATE OR REPLACE VIEW delivery_holds WITH (security_invoker = true) AS
  SELECT video_id,
         string_agg(platform || ' held (' || coalesce(status_reason, 'unknown') || ')', ', ' ORDER BY platform) AS detail
    FROM publications
   WHERE status = 'held'
   GROUP BY video_id;

CREATE OR REPLACE VIEW research_daily WITH (security_invoker = true) AS
  SELECT brand_id,
         day,
         source,
         tier,
         sum(fetched) AS items_read,
         sum(new_items) AS new_items,
         sum(refreshed_items) AS refreshed_items,
         sum(duplicate_items) AS duplicate_items,
         sum(watched) AS watched,
         max(finished_at) FILTER (WHERE status = 'ok') AS last_success_at,
         (array_agg(CASE WHEN status = 'ok' THEN origin
                         WHEN status = 'not_configured' THEN status
                         ELSE 'failing' END
                    ORDER BY started_at DESC, id DESC))[1] AS state
    FROM scout_polls
   GROUP BY brand_id, day, source, tier;

-- ---------------------------------------------------------------- row-level security

-- ENABLE + FORCE subjects table owners to RLS too; superusers and BYPASSRLS
-- roles always bypass it, so app connections run as studio_app below.
-- https://www.postgresql.org/docs/current/ddl-rowsecurity.html
-- https://www.postgresql.org/docs/current/sql-createpolicy.html
DO $$
DECLARE
  tenant_tables text[] := ARRAY[
    'brands',
    'accounts',
    'brand_styles',
    'candidates',
    'videos',
    'video_events',
    'topic_locks',
    'artifacts',
    'reviews',
    'publications',
    'metrics',
    'lessons',
    'agent_runs',
    'alerts',
    'system_flags',
    'scout_reads',
    'scout_breakers',
    'view_history',
    'video_progress',
    'scout_polls',
    'research_runs',
    'review_assessments',
    'publishing_waits',
    'learning_experiments',
    'performance_runs',
    'media_owners',
    'daily_videos',
    'variant_tests'
  ];
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON public.%I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON public.%I FOR ALL
         USING (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)
         WITH CHECK (workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;

-- memberships: readable where user_id matches app.user_id or workspace is bound.
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS memberships_read ON memberships;
CREATE POLICY memberships_read ON memberships
  FOR SELECT
  USING (
    user_id = nullif(current_setting('app.user_id', true), '')
    OR workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
  );

-- workspaces: readable only to users with a membership row for that workspace.
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS workspaces_read ON workspaces;
CREATE POLICY workspaces_read ON workspaces
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
        FROM memberships m
       WHERE m.workspace_id = workspaces.id
         AND m.user_id = nullif(current_setting('app.user_id', true), '')
    )
  );

-- styles: built-in rows (workspace_id IS NULL) are readable by all, writable by none.
ALTER TABLE styles ENABLE ROW LEVEL SECURITY;
ALTER TABLE styles FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS styles_select ON styles;
CREATE POLICY styles_select ON styles
  FOR SELECT
  USING (
    workspace_id IS NULL
    OR workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
  );
DROP POLICY IF EXISTS styles_insert ON styles;
CREATE POLICY styles_insert ON styles
  FOR INSERT
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
DROP POLICY IF EXISTS styles_update ON styles;
CREATE POLICY styles_update ON styles
  FOR UPDATE
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);
DROP POLICY IF EXISTS styles_delete ON styles;
CREATE POLICY styles_delete ON styles
  FOR DELETE
  USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- quota_ledger: youtube_project stays readable service-wide; writes must name the
-- bound workspace. Updates and deletes are denied by both policy and trigger.
ALTER TABLE quota_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE quota_ledger FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS quota_ledger_select ON quota_ledger;
CREATE POLICY quota_ledger_select ON quota_ledger
  FOR SELECT
  USING (
    workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid
    OR scope = 'youtube_project'
  );
DROP POLICY IF EXISTS quota_ledger_insert ON quota_ledger;
CREATE POLICY quota_ledger_insert ON quota_ledger
  FOR INSERT
  WITH CHECK (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);

-- ---------------------------------------------------------------- app role & grants

-- studio_app owns nothing, cannot log in directly here, and has no BYPASSRLS.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'studio_app') THEN
    CREATE ROLE studio_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO studio_app;

-- Tenant tables: full DML (RLS scopes rows; append-only triggers still guard history).
GRANT SELECT, INSERT, UPDATE, DELETE ON
  brands,
  accounts,
  brand_styles,
  candidates,
  videos,
  video_events,
  topic_locks,
  artifacts,
  reviews,
  publications,
  metrics,
  lessons,
  agent_runs,
  alerts,
  system_flags,
  scout_reads,
  scout_breakers,
  view_history,
  video_progress,
  scout_polls,
  research_runs,
  review_assessments,
  publishing_waits,
  learning_experiments,
  performance_runs,
  media_owners,
  daily_videos,
  variant_tests
TO studio_app;

-- Service & hybrid tables (schema_migrations stays owner-only).
GRANT SELECT ON workspaces, memberships TO studio_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON service_flags, research_windows, styles TO studio_app;
GRANT SELECT, INSERT ON quota_ledger TO studio_app;

-- security_invoker views.
GRANT SELECT ON delivery_holds, research_daily TO studio_app;

-- Sequences backing bigserial and IDENTITY columns.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO studio_app;
