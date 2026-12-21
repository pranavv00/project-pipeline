-- Footage mode: where a video's picture and words come from.
ALTER TABLE videos ADD COLUMN origin text NOT NULL DEFAULT 'generated'
  CONSTRAINT videos_origin_known CHECK (origin IN ('generated', 'footage'));

-- A filmed video held until the operator corrects its words or brings another clip.
ALTER TABLE videos DROP CONSTRAINT videos_hold_reason_known;
ALTER TABLE videos ADD CONSTRAINT videos_hold_reason_known CHECK (
  hold_reason IS NULL OR hold_reason IN ('awaiting_approval', 'review_exhausted',
                                         'reviewer_unavailable', 'reviewer_unsure',
                                         'sensitive_topic', 'budget_exceeded', 'stale_topic',
                                         'publish_unconfirmed', 'stage_failed',
                                         'operator_correction'));
