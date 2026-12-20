CREATE TABLE scout_polls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brand_id uuid NOT NULL REFERENCES brands (id),
  source text NOT NULL,
  day date NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'failed', 'skipped_breaker_open', 'not_configured')),
  fetched integer NOT NULL CHECK (fetched >= 0),
  new_items integer NOT NULL CHECK (new_items >= 0),
  refreshed_items integer NOT NULL CHECK (refreshed_items >= 0),
  error_category text CHECK (error_category IN (
    'timeout', 'http_client_error', 'http_server_error', 'rate_limited',
    'invalid_response', 'not_authorised', 'other'
  )),
  CHECK ((status = 'failed') = (error_category IS NOT NULL)),
  CHECK (new_items + refreshed_items <= fetched)
);

CREATE INDEX scout_polls_day ON scout_polls (brand_id, day, source, started_at);
