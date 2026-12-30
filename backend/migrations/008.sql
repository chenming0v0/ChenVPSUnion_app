ALTER TABLE users ADD COLUMN two_factor_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN two_factor_since TEXT NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN skip_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN email_2fa_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN prompt_2fa_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN offline_seed_enc BLOB;
ALTER TABLE users ADD COLUMN offline_seed_updated_at TEXT NOT NULL DEFAULT '';
UPDATE users SET two_factor_enabled = 1 WHERE totp IS NOT NULL;

ALTER TABLE sessions ADD COLUMN remember INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('webauthn','android_biometric')),
  credential_id TEXT NOT NULL UNIQUE,
  public_key BLOB NOT NULL,
  alg INTEGER NOT NULL DEFAULT -7,
  sign_count INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE login_challenges (
  id TEXT PRIMARY KEY,
  token_digest TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected','consumed')),
  prompt_number INTEGER NOT NULL,
  prompt_choices TEXT NOT NULL,
  risk_score INTEGER NOT NULL DEFAULT 0,
  risk_reasons TEXT NOT NULL DEFAULT '[]',
  remember INTEGER NOT NULL DEFAULT 1,
  trust_device INTEGER NOT NULL DEFAULT 1,
  client TEXT NOT NULL DEFAULT 'web',
  device TEXT NOT NULL,
  ip TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  email_code_hash TEXT NOT NULL DEFAULT '',
  email_code_expires INTEGER NOT NULL DEFAULT 0,
  email_sent_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX login_challenges_user ON login_challenges(user_id, state, expires_at);

CREATE TABLE trusted_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_digest TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL,
  ip TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX trusted_devices_user ON trusted_devices(user_id, expires_at);

CREATE TABLE offline_code_uses (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  window INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  used_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, window, slot)
);

CREATE TABLE system_secrets (
  key TEXT PRIMARY KEY,
  value_enc BLOB NOT NULL,
  updated_at TEXT NOT NULL
);
