CREATE TABLE system_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO system_meta VALUES ('initialized','0'),('site_title','辰林统一服务器管理'),('cursor','0');
CREATE TABLE workgroups (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE users (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE,
 password TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('Owner','Admin','Member','Viewer')),
 group_id TEXT NOT NULL REFERENCES workgroups, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
 future INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{"defaultServerId":"","autoOpen":false,"fontSize":14}',
 totp BLOB, pending_totp BLOB, pending_until INTEGER, last_step INTEGER NOT NULL DEFAULT -1
);
CREATE UNIQUE INDEX one_owner ON users(role) WHERE role='Owner';
CREATE TABLE recovery_codes (user_id TEXT REFERENCES users ON DELETE CASCADE, hash TEXT, PRIMARY KEY(user_id,hash));
CREATE TABLE user_permissions (user_id TEXT REFERENCES users ON DELETE CASCADE, permission TEXT, PRIMARY KEY(user_id,permission));
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users ON DELETE CASCADE, digest TEXT NOT NULL UNIQUE,
 refresh_digest TEXT UNIQUE, expires INTEGER NOT NULL, refresh_expires INTEGER, device TEXT NOT NULL, ip TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX sessions_owner ON sessions(user_id);
CREATE TABLE servers (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, ip TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('agent','ssh')),
 port INTEGER NOT NULL, username TEXT NOT NULL, fingerprint TEXT NOT NULL, credentials BLOB,
 region TEXT NOT NULL, provider TEXT NOT NULL, expire_date TEXT NOT NULL, lat REAL, lng REAL,
 agent_digest TEXT UNIQUE, enrolled INTEGER NOT NULL DEFAULT 0, sampled_at TEXT, metrics TEXT
);
CREATE TABLE user_server_scopes (user_id TEXT REFERENCES users ON DELETE CASCADE, server_id TEXT REFERENCES servers ON DELETE CASCADE, PRIMARY KEY(user_id,server_id));
CREATE TABLE notes (
 id TEXT PRIMARY KEY, server_id TEXT NOT NULL, title TEXT NOT NULL, content_enc BLOB NOT NULL,
 category TEXT NOT NULL, pinned INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL, deleted_at TEXT, cursor INTEGER NOT NULL UNIQUE
);
CREATE INDEX notes_host ON notes(server_id,deleted_at);
CREATE TABLE api_tokens (
 id TEXT PRIMARY KEY, issuer TEXT NOT NULL REFERENCES users ON DELETE CASCADE, digest TEXT NOT NULL UNIQUE,
 name TEXT NOT NULL, owner TEXT NOT NULL, purpose TEXT NOT NULL, task TEXT NOT NULL,
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','revoked'))
);
CREATE TABLE token_servers (token_id TEXT REFERENCES api_tokens ON DELETE CASCADE, server_id TEXT REFERENCES servers ON DELETE CASCADE, PRIMARY KEY(token_id,server_id));
CREATE TABLE token_permissions (token_id TEXT REFERENCES api_tokens ON DELETE CASCADE, permission TEXT, PRIMARY KEY(token_id,permission));
CREATE TABLE docker_registries (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, user TEXT NOT NULL, password_enc BLOB, remark TEXT NOT NULL);
CREATE TABLE docker_host_settings (server_id TEXT PRIMARY KEY REFERENCES servers ON DELETE CASCADE, draft TEXT NOT NULL);
CREATE TABLE audit_logs (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
 server_id TEXT NOT NULL, ip TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX audit_server ON audit_logs(server_id,id);
