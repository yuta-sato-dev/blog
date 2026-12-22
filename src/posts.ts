import * as z from 'zod'
import { jstDate } from './site'

export type Status = 'draft' | 'published'

export type Post = {
  id: number
  slug: string
  title: string
  body: string
  tags: string[]
  status: Status
  published_at: string | null
  created_at: string
  updated_at: string
}
export type PublishedPost = Post & { published_at: string }
export type PostSummary = Omit<Post, 'body'>
export type PublishedSummary = Omit<PublishedPost, 'body'>

export const postInput = z.object({
  title: z.string().trim().min(1, 'タイトルを入力してください').max(200),
  slug: z
    .string()
    .trim()
    .max(100)
    .regex(
      /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/,
      'スラッグは英小文字・数字・ハイフンで入力してください',
    ),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(50)
        // . と .. は URL のパスとして消えてしまう
        .regex(/^(?!\.{1,2}$)[^/\\,]+$/, 'タグに / \\ , は使えません'),
    )
    .max(10, 'タグは 10 個までです')
    .transform((tags) => [...new Set(tags)]),
  body: z.string().max(500_000),
  status: z.enum(['draft', 'published']),
})
export type PostInput = z.infer<typeof postInput>

const SUMMARY =
  'id, slug, title, tags, status, published_at, created_at, updated_at'

type Row<T> = Omit<T, 'tags'> & { tags: string }
const parse = <T extends { tags: string[] }>(row: Row<T>): T =>
  ({ ...row, tags: JSON.parse(row.tags) }) as unknown as T

export const PER_PAGE = 30

/** 公開中の記事を新しい順に返す。続きがあるかを知るため 1 件多く読む。 */
export async function listPublished(
  db: D1Database,
  { page = 1, tag }: { page?: number; tag?: string } = {},
) {
  const { results } = await db
    .prepare(
      `SELECT ${SUMMARY} FROM posts
       WHERE status = 'published'
         AND (?1 IS NULL OR EXISTS (SELECT 1 FROM json_each(posts.tags) WHERE value = ?1))
       ORDER BY published_at DESC, id DESC LIMIT ?2 OFFSET ?3`,
    )
    .bind(tag ?? null, PER_PAGE + 1, (page - 1) * PER_PAGE)
    .all<Row<PublishedSummary>>()
  return {
    posts: results.slice(0, PER_PAGE).map(parse<PublishedSummary>),
    hasNext: results.length > PER_PAGE,
  }
}

export async function listFeed(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT * FROM posts WHERE status = 'published'
       ORDER BY published_at DESC, id DESC LIMIT 20`,
    )
    .all<Row<PublishedPost>>()
  return results.map(parse<PublishedPost>)
}

export async function listSitemap(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT slug, updated_at FROM posts WHERE status = 'published'
       ORDER BY published_at DESC, id DESC`,
    )
    .all<{ slug: string; updated_at: string }>()
  return results
}

export async function listTags(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT value AS tag, COUNT(*) AS count FROM posts, json_each(posts.tags)
       WHERE status = 'published' GROUP BY value ORDER BY count DESC, value`,
    )
    .all<{ tag: string; count: number }>()
  return results
}

export async function listAll(db: D1Database) {
  const { results } = await db
    .prepare(`SELECT ${SUMMARY} FROM posts ORDER BY updated_at DESC`)
    .all<Row<PostSummary>>()
  return results.map(parse<PostSummary>)
}

export async function listForBackup(db: D1Database) {
  const { results } = await db
    .prepare('SELECT * FROM posts ORDER BY id')
    .all<Row<Post>>()
  return results.map(parse<Post>)
}

export async function getPost(db: D1Database, id: number) {
  const row = await db
    .prepare('SELECT * FROM posts WHERE id = ?')
    .bind(id)
    .first<Row<Post>>()
  return row && parse<Post>(row)
}

/** ひとつ前に公開した記事 */
export async function getOlder(db: D1Database, post: PublishedPost) {
  const row = await db
    .prepare(
      `SELECT ${SUMMARY} FROM posts
       WHERE status = 'published' AND (published_at, id) < (?, ?)
       ORDER BY published_at DESC, id DESC LIMIT 1`,
    )
    .bind(post.published_at, post.id)
    .first<Row<PublishedSummary>>()
  return row && parse<PublishedSummary>(row)
}

/** ひとつ後に公開した記事の ID。その記事のページは、この記事への案内を載せている */
export async function getNewerId(db: D1Database, post: Post) {
  if (!post.published_at) return null
  return db
    .prepare(
      `SELECT id FROM posts
       WHERE status = 'published' AND (published_at, id) > (?, ?)
       ORDER BY published_at, id LIMIT 1`,
    )
    .bind(post.published_at, post.id)
    .first<number>('id')
}

export type Lookup =
  | { type: 'found'; post: PublishedPost }
  | { type: 'moved'; slug: string }
  | { type: 'gone' }
  | { type: 'missing' }

export async function lookupSlug(
  db: D1Database,
  slug: string,
): Promise<Lookup> {
  const row = await db
    .prepare(`SELECT * FROM posts WHERE slug = ? AND status = 'published'`)
    .bind(slug)
    .first<Row<PublishedPost>>()
  if (row) return { type: 'found', post: parse<PublishedPost>(row) }

  const old = await db
    .prepare(
      `SELECT o.post_id, p.slug, p.status FROM old_slugs o
       LEFT JOIN posts p ON p.id = o.post_id WHERE o.slug = ?`,
    )
    .bind(slug)
    .first<{
      post_id: number | null
      slug: string | null
      status: Status | null
    }>()
  if (!old) return { type: 'missing' }
  if (old.post_id === null) return { type: 'gone' }
  return old.slug && old.status === 'published'
    ? { type: 'moved', slug: old.slug }
    : { type: 'missing' }
}

const isSlugTaken = (e: unknown) =>
  e instanceof Error && /UNIQUE constraint failed: posts\.slug/.test(e.message)

export type SaveResult =
  | { ok: true; post: Post; before: Post | null }
  | { ok: false; reason: 'slug_taken' | 'not_found' }
  | { ok: false; reason: 'conflict'; current: Post }

export async function createPost(
  db: D1Database,
  input: PostInput,
): Promise<SaveResult> {
  const now = new Date().toISOString()
  const base = input.slug || jstDate(now)
  // スラッグが未入力なら日付にし、同じ日の 2 本目からは -2, -3 … を付ける
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base}-${n}`
    try {
      const [inserted] = await db.batch<Row<Post>>([
        db
          .prepare(
            `INSERT INTO posts (slug, title, body, tags, status, published_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
          )
          .bind(
            slug,
            input.title,
            input.body,
            JSON.stringify(input.tags),
            input.status,
            input.status === 'published' ? now : null,
            now,
            now,
          ),
        db.prepare('DELETE FROM old_slugs WHERE slug = ?').bind(slug),
      ])
      return { ok: true, post: parse<Post>(inserted.results[0]), before: null }
    } catch (e) {
      if (!isSlugTaken(e)) throw e
      if (input.slug || n >= 50) return { ok: false, reason: 'slug_taken' }
    }
  }
}

/** expected（編集を始めたときの updated_at）が今と違えば、何も書き換えずに conflict を返す。 */
export async function updatePost(
  db: D1Database,
  id: number,
  input: PostInput,
  expected: string,
): Promise<SaveResult> {
  const before = await getPost(db, id)
  if (!before) return { ok: false, reason: 'not_found' }
  if (before.updated_at !== expected)
    return { ok: false, reason: 'conflict', current: before }

  // updated_at を版の代わりに使うので、必ず前より進める
  const now = new Date(
    Math.max(Date.now(), Date.parse(before.updated_at) + 1),
  ).toISOString()
  const slug = input.slug || before.slug
  const saved = 'EXISTS (SELECT 1 FROM posts WHERE id = ? AND updated_at = ?)'
  const statements = [
    db
      .prepare(
        `UPDATE posts SET slug = ?1, title = ?2, body = ?3, tags = ?4, status = ?5,
           published_at = CASE WHEN ?5 = 'published' THEN COALESCE(published_at, ?6) ELSE published_at END,
           updated_at = ?6
         WHERE id = ?7 AND updated_at = ?8 RETURNING *`,
      )
      .bind(
        slug,
        input.title,
        input.body,
        JSON.stringify(input.tags),
        input.status,
        now,
        id,
        expected,
      ),
    db
      .prepare(`DELETE FROM old_slugs WHERE slug = ? AND ${saved}`)
      .bind(slug, id, now),
  ]
  if (slug !== before.slug && before.published_at) {
    statements.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO old_slugs (slug, post_id) SELECT ?, ? WHERE ${saved}`,
        )
        .bind(before.slug, id, id, now),
    )
  }
  try {
    const [updated] = await db.batch<Row<Post>>(statements)
    const row = updated.results[0]
    if (row) return { ok: true, post: parse<Post>(row), before }
  } catch (e) {
    if (isSlugTaken(e)) return { ok: false, reason: 'slug_taken' }
    throw e
  }
  const current = await getPost(db, id)
  return current
    ? { ok: false, reason: 'conflict', current }
    : { ok: false, reason: 'not_found' }
}

/** 一度でも公開した記事の URL は 410 になる。以前のスラッグも外部キーの SET NULL で 410 になる。 */
export async function deletePost(db: D1Database, id: number) {
  const post = await getPost(db, id)
  if (!post) return null
  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO old_slugs (slug, post_id)
         SELECT slug, NULL FROM posts WHERE id = ? AND published_at IS NOT NULL`,
      )
      .bind(id),
    db.prepare('DELETE FROM posts WHERE id = ?').bind(id),
  ])
  return post
}
