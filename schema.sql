-- Big Fat Quiz of Eurth: database (Cloudflare D1)
CREATE TABLE IF NOT EXISTS editions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL CHECK (status IN ('draft','live','past')),
  title TEXT NOT NULL,
  source TEXT NOT NULL,          -- the text a staff member typed
  quiz TEXT NOT NULL,            -- the same quiz as JSON, correct answers included
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  published_at TEXT
);
-- One live quiz and one draft at a time.
CREATE UNIQUE INDEX IF NOT EXISTS one_live ON editions (status) WHERE status = 'live';
CREATE UNIQUE INDEX IF NOT EXISTS one_draft ON editions (status) WHERE status = 'draft';

-- The first attempt of each member per edition. Replays are practice and are not saved.
CREATE TABLE IF NOT EXISTS scores (
  edition_id INTEGER NOT NULL REFERENCES editions(id),
  user_id INTEGER NOT NULL,
  username TEXT NOT NULL,
  answers TEXT NOT NULL,         -- JSON list of option numbers
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  finished_at TEXT NOT NULL,
  PRIMARY KEY (edition_id, user_id)
);
CREATE INDEX IF NOT EXISTS board ON scores (edition_id, score DESC, finished_at);
