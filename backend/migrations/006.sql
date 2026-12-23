CREATE TABLE qr_login_sessions (
  digest TEXT PRIMARY KEY,
  secret_digest TEXT NOT NULL,
  code TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('waiting','scanned','confirmed','rejected','consumed')),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  remember INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  device TEXT NOT NULL,
  scanner_device TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL
);
CREATE INDEX qr_login_expiry ON qr_login_sessions(expires_at);
