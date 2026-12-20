ALTER TABLE accounts
  ADD COLUMN mode text NOT NULL DEFAULT 'dry_run' CHECK (mode IN ('dry_run','live'));

ALTER TABLE publications
  ADD COLUMN mode text NOT NULL DEFAULT 'dry_run' CHECK (mode IN ('dry_run','live')),
  ADD COLUMN slot_reason text NOT NULL DEFAULT 'legacy',
  ADD COLUMN weekday smallint CHECK (weekday BETWEEN 0 AND 6),
  ADD COLUMN style_version text,
  ADD COLUMN package_id uuid REFERENCES artifacts(id),
  ADD COLUMN render_id uuid REFERENCES artifacts(id),
  ADD COLUMN container_id text,
  ADD COLUMN check_at timestamptz,
  ADD COLUMN project text;

-- A publication cannot change destinations, even after cancellation.
CREATE FUNCTION publication_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
     (OLD.video_id, OLD.account_id, OLD.platform, OLD.mode, OLD.idempotency_key)
     IS DISTINCT FROM
     (NEW.video_id, NEW.account_id, NEW.platform, NEW.mode, NEW.idempotency_key) THEN
    RAISE EXCEPTION 'publication identity is immutable';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM accounts a
      JOIN videos v ON v.brand_id = a.brand_id
     WHERE v.id = NEW.video_id AND a.id = NEW.account_id AND a.platform = NEW.platform
  ) THEN
    RAISE EXCEPTION 'publication account does not own video';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publication_owner
  AFTER INSERT OR UPDATE ON publications
  FOR EACH ROW EXECUTE FUNCTION publication_owner();

CREATE FUNCTION protect_quota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'quota ledger is append-only';
END $$;
CREATE TRIGGER protect_quota
  BEFORE UPDATE OR DELETE ON quota_ledger
  FOR EACH ROW EXECUTE FUNCTION protect_quota();

INSERT INTO system_flags (key, value)
VALUES ('publishing_paused', 'false')
ON CONFLICT DO NOTHING;
