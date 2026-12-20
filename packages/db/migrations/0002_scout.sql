ALTER TABLE candidates
  ADD COLUMN author_id text,
  ADD COLUMN duration_sec double precision,
  ADD COLUMN outlier_method text CHECK (outlier_method IN ('history', 'growth_curve'));

CREATE INDEX candidates_author ON candidates (brand_id, source, author_id);

-- A retry on the same local day counts the item once.
CREATE TABLE scout_reads (
  brand_id uuid NOT NULL REFERENCES brands(id),
  day date NOT NULL,
  source text NOT NULL,
  source_item_id text NOT NULL,
  PRIMARY KEY (brand_id, day, source, source_item_id)
);

CREATE TABLE scout_breakers (
  brand_id uuid NOT NULL REFERENCES brands(id),
  source text NOT NULL,
  failures integer NOT NULL DEFAULT 0,
  retry_at timestamptz,
  PRIMARY KEY (brand_id, source)
);

CREATE TABLE view_history (
  candidate_id uuid NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  polled_at timestamptz NOT NULL,
  views bigint NOT NULL CHECK (views >= 0),
  PRIMARY KEY (candidate_id, polled_at)
);
