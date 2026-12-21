-- Indexes for the operator console's reads in packages/db/src/dashboard.ts.
-- It runs after 0016 to 0020 on a database that already has them: the runner tracks each file by name.

-- The live fingerprint (readLiveStamp) takes max() of these timestamps every four seconds for
-- each open console. With these, each max() is one index lookup instead of a table scan.
CREATE INDEX IF NOT EXISTS videos_updated ON videos (updated_at);
CREATE INDEX IF NOT EXISTS video_progress_updated ON video_progress (updated_at);
CREATE INDEX IF NOT EXISTS publications_mode_updated ON publications (mode, updated_at);
CREATE INDEX IF NOT EXISTS metrics_captured ON metrics (captured_at);
CREATE INDEX IF NOT EXISTS scout_polls_finished ON scout_polls (finished_at);

-- The board (readBoard) reads publications by mode and status in slot order, and the newest
-- metrics reading per publication.
CREATE INDEX IF NOT EXISTS publications_mode_status ON publications (mode, status, slot_at);
CREATE INDEX IF NOT EXISTS metrics_publication_captured ON metrics (publication_id, captured_at DESC);

-- The board's newest thumbnail and render per video, read once per card.
CREATE INDEX IF NOT EXISTS artifacts_video_kind_created ON artifacts (video_id, kind, created_at DESC);
