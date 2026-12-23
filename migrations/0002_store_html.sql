-- 表示用の HTML を保存し、URL は最初に公開したときに決める。

-- 削除した記事の URL。410 を返し、新しい記事には使わない。
CREATE TABLE gone_slugs (slug TEXT PRIMARY KEY);
INSERT INTO gone_slugs SELECT slug FROM old_slugs;
DROP TABLE old_slugs;

CREATE TABLE new_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- 最初に公開した日の日付。公開するまでは NULL
  slug TEXT UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tags)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  -- ここから version までは、管理画面が title と body から作る
  html TEXT NOT NULL DEFAULT '',
  -- RSS と検索結果に出す説明
  summary TEXT NOT NULL DEFAULT '',
  -- トップページに出す書き出し
  lead TEXT NOT NULL DEFAULT '',
  -- OGP 画像のファイル名
  ogp TEXT,
  -- 変換に使ったコードの版。今の版と違えば、管理画面が裏で変換し直す
  version TEXT NOT NULL DEFAULT '',
  -- 最初に公開した日時。下書きに戻しても残す。
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (status = 'draft' OR (published_at IS NOT NULL AND slug IS NOT NULL))
);

INSERT INTO new_posts (id, slug, title, body, tags, status, published_at, created_at, updated_at)
SELECT id, CASE WHEN published_at IS NOT NULL THEN slug END, title, body, tags, status, published_at, created_at, updated_at
FROM posts;

DROP TABLE posts;
ALTER TABLE new_posts RENAME TO posts;
CREATE INDEX posts_published ON posts (published_at DESC) WHERE status = 'published';
