-- 002: 版本化工作流（幂等审批回执、跨设备上下文）
CREATE TABLE IF NOT EXISTS approve_commands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  specimen_id INTEGER NOT NULL REFERENCES specimens(id),
  command_id VARCHAR(128) NOT NULL,
  note TEXT,
  receipt_json TEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  CONSTRAINT uq_approve_command UNIQUE (specimen_id, command_id)
);

CREATE TABLE IF NOT EXISTS user_contexts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  last_specimen_id INTEGER,
  status_filter VARCHAR(20),
  family_filter VARCHAR(60),
  collector_filter VARCHAR(80),
  updated_at VARCHAR(40)
);
