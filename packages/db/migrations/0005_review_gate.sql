-- Closes the gaps an independent verification pass found in 0001.

-- ---------------------------------------------------------------- review on file

-- True when a completed review is stored for the package the video has now.
-- It is the only thing that opens the review gate, and like the state it is
-- written only by the state writer.
ALTER TABLE videos ADD COLUMN review_on_file boolean NOT NULL DEFAULT false;

-- A review is of one package. A new package is a new artifact row, so a
-- review of the old one no longer matches.
ALTER TABLE reviews
  ADD COLUMN package_artifact_id uuid NOT NULL REFERENCES artifacts (id);
CREATE INDEX reviews_package ON reviews (video_id, package_artifact_id);

-- ---------------------------------------------------------------- state columns

ALTER TABLE videos
  ADD CONSTRAINT videos_rework_count_not_negative CHECK (rework_count >= 0),
  ADD CONSTRAINT videos_held_from_known CHECK (
    held_from IS NULL OR held_from IN ('candidate', 'approved', 'scripted', 'planned',
                                       'rendered', 'packaged', 'reviewed', 'scheduled')),
  ADD CONSTRAINT videos_hold_reason_known CHECK (
    hold_reason IS NULL OR hold_reason IN ('awaiting_approval', 'review_exhausted',
                                           'reviewer_unavailable', 'reviewer_unsure',
                                           'sensitive_topic', 'budget_exceeded', 'stale_topic',
                                           'publish_unconfirmed', 'stage_failed')),
  -- A review can only be on file once the video has a package.
  ADD CONSTRAINT videos_review_needs_package CHECK (
    NOT review_on_file OR state NOT IN ('candidate', 'approved', 'scripted', 'planned', 'rendered'));

CREATE OR REPLACE FUNCTION videos_state_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF coalesce(current_setting('studio.state_writer', true), '') = 'state-machine' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'candidate' OR NEW.rework_count <> 0 OR NEW.review_on_file THEN
      RAISE EXCEPTION 'a video must be created in state candidate';
    END IF;
  ELSIF NEW.state IS DISTINCT FROM OLD.state
     OR NEW.held_from IS DISTINCT FROM OLD.held_from
     OR NEW.hold_reason IS DISTINCT FROM OLD.hold_reason
     OR NEW.rework_count IS DISTINCT FROM OLD.rework_count
     OR NEW.review_on_file IS DISTINCT FROM OLD.review_on_file THEN
    RAISE EXCEPTION 'videos.state may only be changed through applyVideoEvent';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------- audit trail

-- video_events is the record of what happened. Rows are added, never changed.
CREATE FUNCTION video_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'video_events is append-only';
END $$;

CREATE TRIGGER video_events_append_only
  BEFORE UPDATE OR DELETE ON video_events
  FOR EACH ROW EXECUTE FUNCTION video_events_append_only();

-- ---------------------------------------------------------------- publications

-- A publication is a promise to post. It can only be made for a video that
-- has passed review.
CREATE FUNCTION publications_need_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  video_state text;
BEGIN
  SELECT state INTO video_state FROM videos WHERE id = NEW.video_id;
  IF video_state IS NULL OR video_state NOT IN ('reviewed', 'scheduled') THEN
    RAISE EXCEPTION 'a publication needs a video that has passed review, and this one is %',
      coalesce(video_state, 'missing');
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER publications_need_review
  BEFORE INSERT ON publications
  FOR EACH ROW EXECUTE FUNCTION publications_need_review();
