-- WPFY website schema (Cloudflare D1 / SQLite)
-- Safe to re-run: every statement is idempotent.

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  legacy_id INTEGER UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  date TEXT NOT NULL,
  modified TEXT NOT NULL,
  author_name TEXT NOT NULL DEFAULT 'WPFY',
  author_id INTEGER,
  author_slug TEXT,
  categories_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  featured_image_json TEXT,
  seo_json TEXT NOT NULL DEFAULT '{}',
  source_url TEXT,
  original_permalink TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_status_date ON posts (status, date DESC);
CREATE INDEX IF NOT EXISTS idx_posts_legacy_id ON posts (legacy_id);

-- Uploaded media lives in D1 as base64 (raw upload limit 1 MiB => ~1.4 MiB text).
-- Migrated media is copied to public/media and only its metadata is recorded here
-- (data_base64 IS NULL, storage = 'static'); bytes are served from the ASSETS binding.
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL UNIQUE,
  original_name TEXT,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data_base64 TEXT,
  alt_text TEXT NOT NULL DEFAULT '',
  storage TEXT NOT NULL DEFAULT 'upload' CHECK (storage IN ('upload', 'static')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_media_created ON media (created_at DESC);

CREATE TABLE IF NOT EXISTS redirects (
  path TEXT PRIMARY KEY,
  target TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 301 CHECK (status IN (301, 302, 307, 308, 410)),
  note TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
