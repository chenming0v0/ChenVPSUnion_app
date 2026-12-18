ALTER TABLE api_tokens ADD COLUMN last_used_at TEXT;
ALTER TABLE api_tokens ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE api_tokens ADD COLUMN owner_id TEXT REFERENCES users(id) ON DELETE SET NULL;
UPDATE api_tokens SET owner_id=(SELECT id FROM users WHERE users.email=api_tokens.owner);
CREATE INDEX tokens_owner ON api_tokens(owner_id);
CREATE INDEX tokens_issuer ON api_tokens(issuer);
