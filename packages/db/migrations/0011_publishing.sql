-- Durable subscription for an open workflow waiting on an operator or a displaced slot.
-- The workflow clears its own subscription after receiving the wake-up signal.
CREATE TABLE publishing_waits (
  video_id uuid PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('dry_run','live')),
  waiting_for text NOT NULL CHECK (waiting_for IN ('operator','dispatch'))
);
