ALTER TABLE brands ADD COLUMN use_result_slots boolean NOT NULL DEFAULT true;
-- Keep move causes (especially quota deferral) independent of the selection rule.
ALTER TABLE publications ADD COLUMN slot_rule text NOT NULL DEFAULT 'configured'
  CHECK (slot_rule IN ('configured','results','operator')),
  ADD COLUMN slot_sample integer,
  ADD CONSTRAINT slot_evidence CHECK (
    CASE WHEN slot_rule='results' THEN slot_sample IS NOT NULL AND slot_sample >= 10
         ELSE slot_sample IS NULL END);

CREATE TABLE variant_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id uuid NOT NULL REFERENCES brands(id),
  mode text NOT NULL CHECK (mode IN ('dry_run','live')),
  publication_id uuid NOT NULL REFERENCES publications(id),
  series text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('title','cover')),
  variants jsonb NOT NULL CHECK (jsonb_array_length(variants)=2),
  minutes integer NOT NULL CHECK (minutes > 0),
  phase integer NOT NULL DEFAULT 0 CHECK (phase BETWEEN 0 AND 2),
  claimed_at timestamptz,
  attempted_phase integer NOT NULL DEFAULT -1,
  first_start timestamptz,
  second_start timestamptz,
  due_at timestamptz,
  readings jsonb NOT NULL DEFAULT '[]',
  created_at timestamptz NOT NULL,
  finished_at timestamptz,
  failure text,
  result jsonb,
  UNIQUE (publication_id, kind, series),
  CHECK (result->>'winner' IS NULL OR (result->>'n')::int >= 10)
);
CREATE UNIQUE INDEX one_variant_test_per_brand ON variant_tests(brand_id) WHERE finished_at IS NULL;
