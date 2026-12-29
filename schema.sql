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

-- One scored attempt per member, per level, per edition. Practice is not saved.
-- The server sets both times, so a player cannot change them.
CREATE TABLE IF NOT EXISTS attempts (
  edition_id INTEGER NOT NULL REFERENCES editions(id),
  user_id INTEGER NOT NULL,
  level TEXT NOT NULL,           -- 'Easy', 'Normal', 'Hard', or '' for a quiz without levels
  username TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '[]',  -- JSON list of [option number, milliseconds since the start]
  position INTEGER NOT NULL DEFAULT 0, -- how many questions are answered
  started_at INTEGER NOT NULL,   -- milliseconds, set by the server
  ms INTEGER,                    -- time from the start to the last answer; NULL while playing
  score INTEGER,
  PRIMARY KEY (edition_id, user_id, level)
);
CREATE INDEX IF NOT EXISTS ranking ON attempts (edition_id, level, score DESC, ms);

-- Badges sent to the forum. No awarded_at: it failed, and the server tries it again.
CREATE TABLE IF NOT EXISTS awards (
  edition_id INTEGER NOT NULL REFERENCES editions(id),
  user_id INTEGER NOT NULL,
  badge_id INTEGER NOT NULL,     -- the number of the badge in Discourse
  tries INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  awarded_at TEXT,
  PRIMARY KEY (edition_id, user_id, badge_id)
);
