-- createVideo records creation inside its transaction and accepts no event key.
-- Supply the operator's key before the event enters the append-only history.
-- https://www.postgresql.org/docs/current/sql-createtrigger.html
CREATE FUNCTION key_operator_creation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.idempotency_key := 'operator:create';
  RETURN NEW;
END;
$$;

CREATE TRIGGER key_operator_creation
  BEFORE INSERT ON video_events
  FOR EACH ROW
  WHEN (NEW.actor = 'operator' AND NEW.event->>'type' = 'created' AND NEW.idempotency_key IS NULL)
  EXECUTE FUNCTION key_operator_creation();
