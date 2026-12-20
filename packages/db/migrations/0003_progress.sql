-- What a video in production is doing right now, in words the operator can
-- read on the Today board. One line per video, overwritten as work moves on.
-- This is separate from videos.state on purpose: the state says which stage
-- owns the video, the progress line says what that stage is doing.
CREATE TABLE video_progress (
  video_id   uuid PRIMARY KEY REFERENCES videos (id),
  stage      text NOT NULL,
  activity   text NOT NULL,
  detail     text,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
