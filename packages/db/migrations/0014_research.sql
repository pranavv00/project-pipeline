ALTER TABLE scout_polls
  ADD COLUMN origin text CHECK (origin IN ('live','recorded')),
  ADD COLUMN watched integer NOT NULL DEFAULT 0 CHECK (watched BETWEEN 0 AND fetched),
  ADD COLUMN format_cards jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN duplicate_items integer GENERATED ALWAYS AS (fetched-new_items-refreshed_items) STORED;

ALTER TABLE quota_ledger DROP CONSTRAINT quota_ledger_scope_check;
ALTER TABLE quota_ledger ADD CHECK (scope IN ('youtube_project','instagram_account','research'));
CREATE TABLE research_windows (
  bucket text PRIMARY KEY,
  retry_at timestamptz
);
ALTER TABLE scout_polls
  ADD COLUMN tier text NOT NULL DEFAULT 'official' CHECK (tier IN ('official','licensed','collector')),
  ADD COLUMN watch_attempts text[] NOT NULL DEFAULT '{}';

CREATE VIEW research_daily AS
SELECT brand_id,day,source,tier,sum(fetched) AS items_read,sum(new_items) AS new_items,
       sum(refreshed_items) AS refreshed_items,sum(duplicate_items) AS duplicate_items,
       sum(watched) AS watched,
       max(finished_at) FILTER (WHERE status='ok') AS last_success_at,
       (array_agg(CASE WHEN status='ok' THEN origin WHEN status='not_configured' THEN status
                      ELSE 'failing' END ORDER BY started_at DESC,id DESC))[1] AS state
FROM scout_polls GROUP BY brand_id,day,source,tier;
