CREATE TABLE bug_cases (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_number INTEGER NOT NULL CHECK (case_number BETWEEN 4 AND 20),
  group_key TEXT NOT NULL,
  assigned_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, case_number),
  UNIQUE (group_key, case_number)
);
CREATE TABLE bug_reports (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_number INTEGER NOT NULL CHECK (case_number BETWEEN 1 AND 20),
  report_json TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  verdict TEXT CHECK (verdict IN ('repeated', 'failed')),
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, case_number)
);
CREATE TABLE bug_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_number INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
  mime TEXT NOT NULL,
  name TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX bug_files_owner ON bug_files(user_id, case_number);
