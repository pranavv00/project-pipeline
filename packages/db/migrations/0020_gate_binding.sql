-- Older reviews have no proof of a live run. Leave video state and history intact.
ALTER TABLE reviews
  ADD COLUMN mode text NOT NULL DEFAULT 'dry_run' CHECK (mode IN ('dry_run','live')),
  ADD COLUMN reviewer_kind text NOT NULL DEFAULT 'unknown'
    CHECK (reviewer_kind IN ('unknown','fixture','live','operator')),
  ADD CONSTRAINT live_reviewer_identity CHECK (
    reviewer_kind <> 'live' OR reviewer NOT IN ('operator','fixture'));

-- https://www.postgresql.org/docs/current/sql-createtrigger.html
CREATE FUNCTION protect_reviews() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'reviews is append-only';
END $$;
CREATE TRIGGER reviews_append_only BEFORE UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION protect_reviews();

-- A sign-off can acknowledge the independent verdict but cannot replace it.
CREATE FUNCTION check_publication_binding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cleared uuid;
  latest reviews%ROWTYPE;
  evidence reviews%ROWTYPE;
BEGIN
  IF NEW.media_digest IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM media_owners m JOIN videos v ON v.brand_id=m.brand_id
    WHERE m.digest=NEW.media_digest AND v.id=NEW.video_id
  ) THEN
    RAISE EXCEPTION 'publication media owner must match video brand';
  END IF;

  SELECT cleared_package_id INTO cleared FROM videos WHERE id=NEW.video_id;
  IF NEW.mode='live' AND NEW.package_id IS NULL THEN NEW.package_id := cleared; END IF;
  IF NEW.package_id IS NOT NULL AND NEW.package_id IS DISTINCT FROM cleared THEN
    RAISE EXCEPTION 'publication must use the cleared package';
  END IF;
  SELECT * INTO latest FROM reviews WHERE video_id=NEW.video_id ORDER BY attempt DESC LIMIT 1;
  SELECT * INTO evidence FROM reviews WHERE video_id=NEW.video_id AND reviewer_kind <> 'operator'
    ORDER BY attempt DESC LIMIT 1;
  IF cleared IS NULL OR latest.package_artifact_id IS DISTINCT FROM cleared
     OR evidence.package_artifact_id IS DISTINCT FROM cleared
     OR latest.verdict <> 'pass' OR latest.min_score < 4
     OR evidence.verdict <> 'pass' OR evidence.min_score < 4 THEN
    RAISE EXCEPTION 'publication requires a passing review of the cleared package';
  END IF;
  IF NEW.mode='live' AND (latest.mode <> 'live'
     OR evidence.mode <> 'live' OR evidence.reviewer_kind <> 'live') THEN
    RAISE EXCEPTION 'live publication requires an independent live review of its package';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publications_review_binding BEFORE INSERT OR UPDATE OF video_id, mode, package_id, media_digest
  ON publications FOR EACH ROW EXECUTE FUNCTION check_publication_binding();
