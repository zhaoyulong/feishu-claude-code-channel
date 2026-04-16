CREATE TABLE IF NOT EXISTS users (
  open_id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_open_id TEXT NOT NULL,
  cc_session_id TEXT,
  cc_cwd TEXT,
  thread_id TEXT,
  chat_id TEXT,
  chat_type TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (user_open_id) REFERENCES users(open_id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_open_id);
CREATE INDEX IF NOT EXISTS idx_sessions_thread ON sessions(thread_id);
CREATE INDEX IF NOT EXISTS idx_sessions_cc ON sessions(cc_session_id);

CREATE TABLE IF NOT EXISTS pending_pairings (
  code TEXT PRIMARY KEY,
  cc_session_id TEXT,
  cc_cwd TEXT,
  expires_at INTEGER NOT NULL,
  attempts INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  feishu_msg_id TEXT,
  direction TEXT NOT NULL,
  content TEXT NOT NULL,
  sender_name TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
