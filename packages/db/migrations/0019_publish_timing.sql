-- A private upload is reusable across holds, but is never a public receipt.
ALTER TABLE publications
  ADD COLUMN cover_digest text,
  ADD COLUMN private_id text,
  ADD COLUMN cover_set boolean NOT NULL DEFAULT false,
  ADD COLUMN lookup_required boolean NOT NULL DEFAULT false;

-- Old attempts have no reliable record of which side of the send they reached.
UPDATE publications SET lookup_required = true
WHERE attempts > 0 AND platform_post_id IS NULL;
