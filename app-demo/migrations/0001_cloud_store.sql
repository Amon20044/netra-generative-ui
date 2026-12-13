-- Server-side persistence. Chats live in D1 (one row per chat, its messages in a few page rows); canvases (3D scenes and generative UI
-- pages) live in R2, content-addressed by the SHA-256 of their exact bytes, and D1 holds the pointers. Owners are hashed device ids.
-- Keep in sync with SCHEMA in app/lib/cloud-store.ts (the Worker also applies it, idempotently, on first use).
CREATE TABLE IF NOT EXISTS chats (id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, message_count INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, pages INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS chats_owner_updated ON chats (owner, updated_at DESC);
CREATE TABLE IF NOT EXISTS chat_pages (chat_id TEXT NOT NULL, page INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (chat_id, page));
CREATE TABLE IF NOT EXISTS canvases (chat_id TEXT NOT NULL, id TEXT NOT NULL, owner TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL, PRIMARY KEY (chat_id, id));
CREATE INDEX IF NOT EXISTS canvases_owner_sha ON canvases (owner, sha256);
CREATE INDEX IF NOT EXISTS canvases_sha ON canvases (sha256);
CREATE TABLE IF NOT EXISTS canvas_versions (chat_id TEXT NOT NULL, id TEXT NOT NULL, version INTEGER NOT NULL, sha256 TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (chat_id, id, version));
CREATE INDEX IF NOT EXISTS canvas_versions_sha ON canvas_versions (sha256);
