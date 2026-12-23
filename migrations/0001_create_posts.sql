-- Migration number: 0001 	 2026-12-16T13:50:35.113Z

-- 日時はすべて UTC の ISO 8601（new Date().toISOString()）で保存する。
CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- 最初に公開した日時。下書きに戻しても残す。
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (status = 'draft' OR published_at IS NOT NULL)
);

CREATE INDEX posts_published ON posts (published_at DESC) WHERE status = 'published';

-- 一度公開した記事の、使わなくなったスラッグ。
-- post_id があれば今の URL へ 301、NULL なら記事は削除済みで 410。
CREATE TABLE old_slugs (
  slug TEXT PRIMARY KEY,
  post_id INTEGER REFERENCES posts (id) ON DELETE SET NULL
);

CREATE INDEX old_slugs_post_id ON old_slugs (post_id);
