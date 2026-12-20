-- Studio schema, first cut. One migration file is one transaction.
-- Structured documents live in jsonb and are validated by zod schemas in @studio/core.
-- Embeddings are 1024 wide; every embedding provider must return that size.

CREATE EXTENSION IF NOT EXISTS vector;

-- ---------------------------------------------------------------- brands

CREATE TABLE brands (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  name          text NOT NULL,
  language      text NOT NULL CHECK (language IN ('en', 'hi', 'hinglish')),
  -- New brands start on approve_all. Loosening it is the operator's call.
  autonomy_mode text NOT NULL DEFAULT 'approve_all'
                CHECK (autonomy_mode IN ('approve_all', 'approve_flagged', 'automatic')),
  profile       jsonb NOT NULL,
  paused        boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- A brand is one YouTube channel paired with one Instagram account.
CREATE TABLE accounts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id             uuid NOT NULL REFERENCES brands (id),
  platform             text NOT NULL CHECK (platform IN ('youtube', 'instagram')),
  external_id          text,
  handle               text,
  status               text NOT NULL DEFAULT 'disconnected'
                       CHECK (status IN ('disconnected', 'active', 'paused', 'auth_error')),
  status_reason        text,
  -- Written and read only by the publisher's vault. Base64 of an AES-256-GCM envelope.
  token_ciphertext     text,
  token_key_id         text,
  token_obtained_at    timestamptz,
  token_expires_at     timestamptz,
  scopes               text[] NOT NULL DEFAULT '{}',
  last_health_check_at timestamptz,
  health               jsonb NOT NULL DEFAULT '{}',
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, platform),
  -- One real channel cannot be attached to two brands.
  UNIQUE (platform, external_id)
);

-- A style is a named format. A brand adopts two or three.
CREATE TABLE styles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  spec        jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE brand_styles (
  brand_id uuid NOT NULL REFERENCES brands (id),
  style_id uuid NOT NULL REFERENCES styles (id),
  PRIMARY KEY (brand_id, style_id)
);

-- ---------------------------------------------------------------- research

-- A trending item the scout found for one brand.
CREATE TABLE candidates (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id       uuid NOT NULL REFERENCES brands (id),
  source         text NOT NULL,
  source_item_id text NOT NULL,
  url            text NOT NULL,
  title          text NOT NULL,
  summary        text,
  author         text,
  published_at   timestamptz,
  -- The latest two polls, so velocity is views per hour between them.
  stats          jsonb NOT NULL DEFAULT '{}',
  polled_at      timestamptz,
  prev_stats     jsonb,
  prev_polled_at timestamptz,
  outlier_score  double precision,
  velocity       double precision,
  fit            double precision,
  novelty        double precision,
  score          double precision,
  embedding      vector(1024),
  verdict        text NOT NULL DEFAULT 'pending'
                 CHECK (verdict IN ('pending', 'shortlisted', 'approved', 'rejected')),
  verdict_reason text,
  verdict_by     text,
  verdict_at     timestamptz,
  first_seen_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, source, source_item_id)
);
CREATE INDEX candidates_brand_seen ON candidates (brand_id, first_seen_at DESC);

-- ---------------------------------------------------------------- videos

CREATE TABLE videos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id           uuid NOT NULL REFERENCES brands (id),
  -- One candidate becomes at most one video, so a retried approval cannot make two.
  candidate_id       uuid UNIQUE REFERENCES candidates (id),
  style_id           uuid REFERENCES styles (id),
  topic              text NOT NULL,
  angle              text,
  topic_embedding    vector(1024),
  state              text NOT NULL DEFAULT 'candidate'
                     CHECK (state IN ('candidate', 'approved', 'scripted', 'planned', 'rendered',
                                      'packaged', 'reviewed', 'scheduled', 'published', 'measured',
                                      'failed', 'needs_human')),
  held_from          text,
  hold_reason        text,
  rework_count       integer NOT NULL DEFAULT 0,
  -- Free text for the operator: why it is held, or why it ended.
  state_detail       text,
  -- True once any review attempt scored a check under 4.
  flagged            boolean NOT NULL DEFAULT false,
  sensitive          boolean NOT NULL DEFAULT false,
  priority           integer NOT NULL DEFAULT 0,
  freshness_deadline timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK ((state = 'needs_human') = (held_from IS NOT NULL)),
  CHECK ((state = 'needs_human') = (hold_reason IS NOT NULL))
);
CREATE INDEX videos_brand_state ON videos (brand_id, state);

-- Every state change, in order. Written only by the state writer.
CREATE TABLE video_events (
  id              bigserial PRIMARY KEY,
  video_id        uuid NOT NULL REFERENCES videos (id),
  event           jsonb NOT NULL,
  from_state      text,
  to_state        text NOT NULL,
  actor           text NOT NULL,
  detail          text,
  idempotency_key text,
  at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, idempotency_key)
);
CREATE INDEX video_events_video ON video_events (video_id, id);

-- Only the state writer may set the state columns. It marks its transaction
-- with a setting that this trigger checks, so a stray UPDATE from anywhere
-- else fails instead of silently skipping the state machine.
CREATE FUNCTION videos_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('studio.state_writer', true), '') = 'state-machine' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'candidate' OR NEW.rework_count <> 0 THEN
      RAISE EXCEPTION 'a video must be created in state candidate';
    END IF;
  ELSIF NEW.state IS DISTINCT FROM OLD.state
     OR NEW.held_from IS DISTINCT FROM OLD.held_from
     OR NEW.hold_reason IS DISTINCT FROM OLD.hold_reason
     OR NEW.rework_count IS DISTINCT FROM OLD.rework_count THEN
    RAISE EXCEPTION 'videos.state may only be changed through applyVideoEvent';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER videos_state_guard
  BEFORE INSERT OR UPDATE ON videos
  FOR EACH ROW EXECUTE FUNCTION videos_state_guard();

-- A topic belongs to one brand while it is locked, so two brands cannot take it.
CREATE TABLE topic_locks (
  topic_key  text PRIMARY KEY,
  brand_id   uuid NOT NULL REFERENCES brands (id),
  video_id   uuid REFERENCES videos (id),
  embedding  vector(1024),
  locked_at  timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

-- Brief, script, scene plan, audio, render, thumbnails. A rework adds a version.
CREATE TABLE artifacts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id        uuid NOT NULL REFERENCES videos (id),
  kind            text NOT NULL,
  -- Distinguishes siblings of one kind, such as the 9:16 and 16:9 renders.
  variant         text NOT NULL DEFAULT '',
  version         integer NOT NULL CHECK (version >= 1),
  content         jsonb,
  storage_key     text,
  meta            jsonb NOT NULL DEFAULT '{}',
  created_by      text NOT NULL,
  idempotency_key text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, kind, variant, version),
  UNIQUE (video_id, idempotency_key),
  CHECK (content IS NOT NULL OR storage_key IS NOT NULL)
);

CREATE TABLE reviews (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id     uuid NOT NULL REFERENCES videos (id),
  attempt      integer NOT NULL CHECK (attempt >= 1),
  -- { facts: { score, reason }, originality: ..., policy, brand_fit, quality, sameness }
  scores       jsonb NOT NULL,
  min_score    integer NOT NULL CHECK (min_score BETWEEN 1 AND 5),
  verdict      text NOT NULL CHECK (verdict IN ('pass', 'send_back', 'needs_human')),
  send_back_to text,
  summary      text NOT NULL DEFAULT '',
  reviewer     text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, attempt)
);

-- ---------------------------------------------------------------- publishing

-- One row per video per platform. The idempotency key is what makes a second
-- publish of the same video to the same platform impossible.
CREATE TABLE publications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id         uuid NOT NULL REFERENCES videos (id),
  account_id       uuid NOT NULL REFERENCES accounts (id),
  platform         text NOT NULL CHECK (platform IN ('youtube', 'instagram')),
  idempotency_key  text NOT NULL UNIQUE,
  slot_at          timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'scheduled'
                   CHECK (status IN ('scheduled', 'publishing', 'uploaded', 'published',
                                     'confirmed', 'held', 'failed', 'cancelled')),
  status_reason    text,
  platform_post_id text,
  platform_url     text,
  attempts         integer NOT NULL DEFAULT 0,
  last_error       jsonb,
  published_at     timestamptz,
  confirmed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (video_id, platform)
);
-- Two videos cannot hold the same slot on the same account.
CREATE UNIQUE INDEX publications_slot ON publications (account_id, slot_at)
  WHERE status NOT IN ('failed', 'cancelled');

CREATE TABLE metrics (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  publication_id uuid NOT NULL REFERENCES publications (id),
  checkpoint     text NOT NULL CHECK (checkpoint IN ('24h', '72h', '7d')),
  captured_at    timestamptz NOT NULL,
  stats          jsonb NOT NULL,
  UNIQUE (publication_id, checkpoint)
);

-- Append-only. Usage is the sum of units over a window: the Pacific day for a
-- YouTube project, a rolling 24 hours for an Instagram account.
CREATE TABLE quota_ledger (
  id       bigserial PRIMARY KEY,
  scope    text NOT NULL CHECK (scope IN ('youtube_project', 'instagram_account')),
  scope_id text NOT NULL,
  kind     text NOT NULL,
  units    integer NOT NULL CHECK (units >= 0),
  -- What the units were spent on. The same ref and kind is recorded once.
  ref      text NOT NULL,
  at       timestamptz NOT NULL,
  UNIQUE (scope, scope_id, kind, ref)
);
CREATE INDEX quota_ledger_window ON quota_ledger (scope, scope_id, at);

-- ---------------------------------------------------------------- learning

-- A lesson without at least 10 videos behind it cannot be stored.
CREATE TABLE lessons (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Null for a lesson that applies to every brand.
  brand_id       uuid REFERENCES brands (id),
  statement      text NOT NULL,
  evidence       jsonb NOT NULL,
  evidence_count integer NOT NULL CHECK (evidence_count >= 10),
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  note_path      text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- operations

CREATE TABLE agent_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role          text NOT NULL,
  brand_id      uuid REFERENCES brands (id),
  video_id      uuid REFERENCES videos (id),
  mode          text NOT NULL CHECK (mode IN ('live', 'fixture')),
  model         text,
  attempt       integer NOT NULL DEFAULT 1,
  status        text NOT NULL CHECK (status IN ('ok', 'schema_error', 'error', 'over_budget')),
  input         jsonb,
  output        jsonb,
  error         text,
  input_tokens  integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd      double precision NOT NULL DEFAULT 0,
  duration_ms   integer NOT NULL DEFAULT 0,
  started_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_runs_video ON agent_runs (video_id, started_at);

-- Things the operator should see: a paused account, a failed health check.
CREATE TABLE alerts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level           text NOT NULL CHECK (level IN ('info', 'warning', 'critical')),
  kind            text NOT NULL,
  message         text NOT NULL,
  brand_id        uuid REFERENCES brands (id),
  account_id      uuid REFERENCES accounts (id),
  video_id        uuid REFERENCES videos (id),
  payload         jsonb NOT NULL DEFAULT '{}',
  -- The same open alert is raised once, not once per retry.
  dedupe_key      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz
);
CREATE UNIQUE INDEX alerts_open_dedupe ON alerts (dedupe_key) WHERE acknowledged_at IS NULL;

-- Switches the operator can flip. The kill switch is the row 'publishing_paused'.
CREATE TABLE system_flags (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
