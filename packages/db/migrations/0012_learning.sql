-- Existing active lessons are read directly by the editor. Never expose simulations there.
ALTER TABLE lessons
  ADD COLUMN mode text CHECK (mode IN ('live','dry_run')),
  ADD COLUMN evidence_key text,
  ADD CONSTRAINT simulated_lessons_private CHECK (mode <> 'dry_run' OR status = 'retired'),
  ADD UNIQUE (brand_id, mode, evidence_key);

CREATE TABLE learning_experiments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id uuid NOT NULL REFERENCES brands(id),
  mode text NOT NULL CHECK (mode IN ('live','dry_run')),
  platform text NOT NULL CHECK (platform IN ('youtube','instagram')),
  variable text NOT NULL CHECK (variable IN ('hook_style','length','thumbnail_style','posting_hour')),
  metric text NOT NULL CHECK (metric IN ('views','likes','comments')),
  arms jsonb NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  result jsonb,
  CHECK ((finished_at IS NULL AND result IS NULL) OR
         (finished_at IS NOT NULL AND result IS NOT NULL AND jsonb_array_length(result->'videos') >= 10))
);
CREATE UNIQUE INDEX one_learning_experiment ON learning_experiments(brand_id)
  WHERE finished_at IS NULL;

-- Cache successful or terminal analyst decisions even when no lesson was proposed.
CREATE TABLE performance_runs (
  brand_id uuid NOT NULL REFERENCES brands(id),
  mode text NOT NULL CHECK (mode IN ('live','dry_run')),
  batch text NOT NULL,
  outcome jsonb NOT NULL,
  PRIMARY KEY (brand_id, mode, batch)
);
