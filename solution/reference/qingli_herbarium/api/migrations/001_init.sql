-- 001: 初始著录台（用户、标本、审核事件）
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name VARCHAR(80) NOT NULL,
  role VARCHAR(20) NOT NULL,
  api_key VARCHAR(120) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS specimens (
  id INTEGER PRIMARY KEY,
  accession_no VARCHAR(40) NOT NULL UNIQUE,
  family VARCHAR(60) NOT NULL,
  genus VARCHAR(80) NOT NULL,
  species VARCHAR(120) NOT NULL,
  collector VARCHAR(80) NOT NULL,
  locality TEXT NOT NULL,
  collection_date VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  version INTEGER NOT NULL DEFAULT 1,
  updated_at VARCHAR(40) NOT NULL,
  updated_by VARCHAR(80) NOT NULL,
  approved_at VARCHAR(40),
  approved_by VARCHAR(80)
);

CREATE INDEX IF NOT EXISTS ix_specimens_status ON specimens(status);
CREATE INDEX IF NOT EXISTS ix_specimens_family ON specimens(family);
CREATE INDEX IF NOT EXISTS ix_specimens_collector ON specimens(collector);

CREATE TABLE IF NOT EXISTS review_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  specimen_id INTEGER NOT NULL REFERENCES specimens(id),
  action VARCHAR(30) NOT NULL,
  actor VARCHAR(80) NOT NULL,
  note TEXT,
  command_id VARCHAR(128),
  created_at VARCHAR(40) NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_events_specimen ON review_events(specimen_id);
