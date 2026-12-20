-- One research run per brand per day. The row is how a second trigger on the
-- same day finds out the work is already done, and what the dashboard reads
-- to show the day's outcome.
CREATE TABLE research_runs (
  brand_id    uuid NOT NULL REFERENCES brands (id),
  -- The calendar day in the brand's timezone, YYYY-MM-DD.
  day         text NOT NULL,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done')),
  result      jsonb,
  started_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  PRIMARY KEY (brand_id, day),
  CHECK ((status = 'done') = (result IS NOT NULL))
);
