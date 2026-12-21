DROP INDEX one_learning_experiment;
CREATE UNIQUE INDEX one_learning_experiment ON learning_experiments(brand_id,mode)
  WHERE finished_at IS NULL;

-- https://www.postgresql.org/docs/current/sql-createtrigger.html
CREATE FUNCTION validate_lesson_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actual integer;
BEGIN
  IF jsonb_typeof(NEW.evidence->'videoIds') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'lesson evidence check requires videoIds';
  END IF;
  SELECT count(DISTINCT v.id) INTO actual
    FROM jsonb_array_elements_text(NEW.evidence->'videoIds') e
    JOIN videos v ON v.id::text=e.value
    JOIN publications p ON p.video_id=v.id
    JOIN metrics m ON m.publication_id=p.id AND m.checkpoint='7d'
   WHERE v.brand_id=NEW.brand_id AND v.state='measured'
     AND p.mode=NEW.mode AND p.status='confirmed' AND p.platform=NEW.evidence->>'platform'
     AND m.captured_at >= p.published_at + interval '168 hours'
     AND m.captured_at < p.published_at + interval '169 hours';
  IF actual < 10 OR actual <> NEW.evidence_count OR actual <> jsonb_array_length(NEW.evidence->'videoIds') THEN
    RAISE EXCEPTION 'lesson evidence check requires ten distinct measured videos and an accurate count';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lesson_evidence BEFORE INSERT OR UPDATE ON lessons
  FOR EACH ROW EXECUTE FUNCTION validate_lesson_evidence();

-- Preserve the reviewed bytes and force an explicit new version on attempted edits.
ALTER TABLE artifacts ADD COLUMN invalidated boolean NOT NULL DEFAULT false;
CREATE FUNCTION protect_delivery_artifact() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.kind IN ('package','render') AND NEW IS DISTINCT FROM OLD THEN
    NEW := OLD;
    NEW.invalidated := true;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_delivery_artifact BEFORE UPDATE ON artifacts
  FOR EACH ROW EXECUTE FUNCTION protect_delivery_artifact();

CREATE TABLE media_owners (
  digest text PRIMARY KEY,
  brand_id uuid NOT NULL REFERENCES brands(id)
);
ALTER TABLE publications ADD COLUMN media_digest text REFERENCES media_owners(digest),
  ADD COLUMN preparing boolean NOT NULL DEFAULT false;

-- Expose outstanding work even after the successful peer reaches measurement.
CREATE VIEW delivery_holds AS
 SELECT video_id, string_agg(platform || ' held (' || coalesce(status_reason,'unknown') || ')', ', ' ORDER BY platform) AS detail
 FROM publications WHERE status='held' GROUP BY video_id;
