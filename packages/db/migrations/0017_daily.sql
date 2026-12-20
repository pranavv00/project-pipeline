-- A held idea consumes a place only after approval. Keep the original day's
-- limit even when the operator changes the profile before releasing it.
CREATE TABLE daily_videos (
  video_id uuid PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  brand_id uuid NOT NULL,
  day text NOT NULL,
  capacity integer NOT NULL CHECK (capacity > 0),
  claimed boolean NOT NULL,
  FOREIGN KEY (brand_id, day) REFERENCES research_runs(brand_id, day) ON DELETE CASCADE
);
CREATE INDEX daily_claims ON daily_videos(brand_id, day) WHERE claimed;
