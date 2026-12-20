-- Retry checkpoint for the independent assessment, including unavailable attempts.
-- Only completed scores go into reviews and can open the state machine gate.
CREATE TABLE review_assessments (
  event_id bigint PRIMARY KEY REFERENCES video_events(id),
  package_id uuid NOT NULL REFERENCES artifacts(id),
  assessment jsonb NOT NULL
);
