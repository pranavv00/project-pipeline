-- Binds clearance to one package. A second verification pass found that a
-- video could be scheduled, and given a publication, after its package was
-- replaced: the review on file belonged to the old one.

-- The package that was cleared for publishing, by a reviewer's pass or the
-- operator's approval. Written only by the state writer. Scheduling and
-- publishing need it to be the video's newest package.
ALTER TABLE videos ADD COLUMN cleared_package_id uuid REFERENCES artifacts (id);

CREATE OR REPLACE FUNCTION videos_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('studio.state_writer', true), '') = 'state-machine' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'candidate' OR NEW.rework_count <> 0 OR NEW.review_on_file
       OR NEW.cleared_package_id IS NOT NULL THEN
      RAISE EXCEPTION 'a video must be created in state candidate';
    END IF;
  ELSIF NEW.state IS DISTINCT FROM OLD.state
     OR NEW.held_from IS DISTINCT FROM OLD.held_from
     OR NEW.hold_reason IS DISTINCT FROM OLD.hold_reason
     OR NEW.rework_count IS DISTINCT FROM OLD.rework_count
     OR NEW.review_on_file IS DISTINCT FROM OLD.review_on_file
     OR NEW.cleared_package_id IS DISTINCT FROM OLD.cleared_package_id THEN
    RAISE EXCEPTION 'videos.state may only be changed through applyVideoEvent';
  END IF;
  RETURN NEW;
END $$;

-- A review is of a package, and of a package of the same video.
CREATE FUNCTION reviews_are_of_own_package() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM artifacts a
     WHERE a.id = NEW.package_artifact_id
       AND a.video_id = NEW.video_id
       AND a.kind = 'package'
  ) THEN
    RAISE EXCEPTION 'a review must be of a package that belongs to the same video';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER reviews_are_of_own_package
  BEFORE INSERT OR UPDATE ON reviews
  FOR EACH ROW EXECUTE FUNCTION reviews_are_of_own_package();

-- A publication needs a video past the review gate whose cleared package is
-- still its newest one.
CREATE OR REPLACE FUNCTION publications_need_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  video_state text;
  cleared uuid;
  newest uuid;
BEGIN
  SELECT state, cleared_package_id INTO video_state, cleared FROM videos WHERE id = NEW.video_id;
  IF video_state IS NULL OR video_state NOT IN ('reviewed', 'scheduled') THEN
    RAISE EXCEPTION 'a publication needs a video that has passed review, and this one is %',
      coalesce(video_state, 'missing');
  END IF;
  SELECT a.id INTO newest
    FROM artifacts a
   WHERE a.video_id = NEW.video_id AND a.kind = 'package' AND a.variant = ''
   ORDER BY a.version DESC
   LIMIT 1;
  IF cleared IS NULL OR cleared IS DISTINCT FROM newest THEN
    RAISE EXCEPTION 'a publication needs the cleared package to be the newest one; it was replaced after review';
  END IF;
  RETURN NEW;
END $$;
