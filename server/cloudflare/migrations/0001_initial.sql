
CREATE TABLE IF NOT EXISTS users (
id TEXT PRIMARY KEY,
email TEXT NOT NULL UNIQUE,
password_salt BLOB NOT NULL,
password_hash BLOB NOT NULL,
created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
token_hash TEXT PRIMARY KEY,
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
expires_at INTEGER NOT NULL,
created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS user_backups (
user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
chunk_count INTEGER NOT NULL,
iv BLOB NOT NULL,
auth_tag BLOB NOT NULL,
revision INTEGER NOT NULL,
updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_operations (
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
operation_id TEXT NOT NULL,
request_hash TEXT NOT NULL,
commit_token TEXT NOT NULL,
revision INTEGER NOT NULL,
created_at TEXT NOT NULL,
PRIMARY KEY (user_id, operation_id)
);
CREATE TABLE IF NOT EXISTS change_log (
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
revision INTEGER NOT NULL,
operation_id TEXT NOT NULL,
created_at TEXT NOT NULL,
record_count INTEGER NOT NULL,
request_hash TEXT NOT NULL,
change_summary TEXT NOT NULL DEFAULT '[]',
PRIMARY KEY (user_id, revision),
UNIQUE (user_id, operation_id)
);
CREATE INDEX IF NOT EXISTS change_log_user_revision_idx ON change_log(user_id, revision);


CREATE TABLE IF NOT EXISTS mcp_clients (
id TEXT PRIMARY KEY, name TEXT NOT NULL, redirects TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_codes (
hash TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES mcp_clients(id),
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
redirect TEXT NOT NULL, challenge TEXT NOT NULL, scope TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_grants (
id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES mcp_clients(id),
user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
scope TEXT NOT NULL, access_hash TEXT UNIQUE NOT NULL, refresh_hash TEXT UNIQUE NOT NULL,
access_expires INTEGER NOT NULL, refresh_expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mcp_grants_user_idx ON mcp_grants(user_id);
CREATE TABLE IF NOT EXISTS mcp_consent (
hash TEXT PRIMARY KEY, expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_chunks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (user_id, chunk_index)
);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry ON rate_limits(expires);

