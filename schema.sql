CREATE TABLE IF NOT EXISTS metrics (
  key TEXT PRIMARY KEY, label TEXT, unit TEXT, value REAL, public INTEGER DEFAULT 1, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS points (key TEXT, ts INTEGER, value REAL);
CREATE INDEX IF NOT EXISTS points_key_ts ON points(key, ts);
CREATE TABLE IF NOT EXISTS scores (id INTEGER PRIMARY KEY, name TEXT, score INTEGER, ts INTEGER, build TEXT);
CREATE INDEX IF NOT EXISTS scores_top ON scores(score DESC);
CREATE TABLE IF NOT EXISTS hits (ip TEXT PRIMARY KEY, ts INTEGER);
CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, batch TEXT, worker TEXT, model TEXT, label TEXT, place TEXT,
  state TEXT, started INTEGER, ended INTEGER);
CREATE INDEX IF NOT EXISTS jobs_started ON jobs(started);
