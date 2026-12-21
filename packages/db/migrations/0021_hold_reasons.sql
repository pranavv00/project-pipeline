-- Keep the inbox's display label while scheduling on a stable code. Old writers
-- (including dashboard fixtures) still supply the label on insert.
-- https://www.postgresql.org/docs/current/sql-createtrigger.html
ALTER TABLE publications ADD COLUMN slot_kind text;
CREATE FUNCTION normalize_publication_reasons() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.status_reason := CASE NEW.status_reason
    WHEN 'YouTube upload timed out; checking the channel before any retry' THEN 'unknown'
    WHEN 'Instagram token expired. Reconnect the account in Accounts.' THEN 'auth'
    WHEN 'quota or rate limit' THEN 'quota'
    ELSE NEW.status_reason END;

  -- An unexplained legacy hold must remain blocked. 'unknown' would initiate a lookup.
  IF NEW.status = 'held' AND NEW.status_reason IS NULL THEN
    NEW.status_reason := 'unexplained';
  END IF;

  IF NEW.slot_kind IS NULL OR (TG_OP = 'UPDATE' AND NEW.slot_reason IS DISTINCT FROM OLD.slot_reason
                              AND NEW.slot_kind IS NOT DISTINCT FROM OLD.slot_kind) THEN
    NEW.slot_kind := CASE NEW.slot_reason
      WHEN 'next free with quota' THEN 'slot'
      WHEN 'displaced by priority' THEN 'displaced'
      WHEN 'quota or rate limit' THEN 'quota'
      ELSE NEW.slot_reason END;
  END IF;
  NEW.slot_reason := CASE NEW.slot_kind
    WHEN 'slot' THEN 'next free with quota'
    WHEN 'displaced' THEN 'displaced by priority'
    WHEN 'quota' THEN 'quota or rate limit'
    ELSE NEW.slot_kind END;
  RETURN NEW;
END $$;
CREATE TRIGGER normalize_publication_reasons
  BEFORE INSERT OR UPDATE OF status, status_reason, slot_kind, slot_reason ON publications
  FOR EACH ROW EXECUTE FUNCTION normalize_publication_reasons();

UPDATE publications SET slot_kind = NULL;
ALTER TABLE publications
  ALTER COLUMN slot_kind SET NOT NULL,
  ADD CONSTRAINT publication_slot_kind CHECK (slot_kind IN
    ('legacy','slot','priority','displaced','operator','quota')),
  ADD CONSTRAINT held_requires_reason CHECK (status <> 'held' OR status_reason IS NOT NULL),
  ADD CONSTRAINT publication_hold_reason CHECK (status_reason IN
    ('auth','quota','unknown','refused','processing','paused','preflight','review','stale',
     'account','brand','state','unexplained','unconfirmed','lookup_failed','absent','unpublished'));
ALTER TABLE publications ALTER COLUMN project SET DEFAULT 'default';
