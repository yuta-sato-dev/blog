import * as z from 'zod'
import type { Rendered, Status } from './rendered'
import { jstDate } from './site'

export type Post = Rendered & {
  id: number
  /** 最初に公開するまでは決まらない */
  slug: string | null
  title: string
  body: string
  tags: string[]
  status: Status
  published_at: string | null
  created_at: string
  updated_at: string
}
type Published = { slug: string; published_at: string }
export type PublishedPost = Post & Published
export type PostSummary = Omit<
  Post,
  'body' | 'html' | 'summary' | 'ogp' | 'version'
>
export type PublishedSummary = PostSummary & Published

export const OGP_NAME = /^[0-9a-f]{16}\.png$/

const rendered = z.object({
  html: z.string(),
  summary: z.string().max(400),
  lead: z.string().max(200),
  ogp: z.string().regex(OGP_NAME).nullable(),
  version: z.string().min(1).max(64),
})

const bytes = (text: string) => new TextEncoder().encode(text).length
// D1 の 1 行は 2MB まで
const fits = ({ body = '', html }: { body?: string; html: string }) =>
  bytes(body) + bytes(html) < 1_900_000
const TOO_LONG = '記事が長すぎます。2 つに分けてください'

export const postInput = rendered
  .extend({
    title: z.string().trim().min(1, 'タイトルを入力してください').max(200),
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
    body: z.string(),
    status: z.enum(['draft', 'published']),
  })
  .refine(fits, TOO_LONG)
export type PostInput = z.infer<typeof postInput>

export const renderedInput = rendered
  .extend({ expectedUpdatedAt: z.string() })
  .refine(fits, TOO_LONG)

const SUMMARY =
  'id, slug, title, tags, status, lead, published_at, created_at, updated_at'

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

export type FeedItem = PublishedSummary & { summary: string }

export async function listFeed(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT ${SUMMARY}, summary FROM posts WHERE status = 'published'
       ORDER BY published_at DESC, id DESC LIMIT 20`,
    )
    .all<Row<FeedItem>>()
  return results.map(parse<FeedItem>)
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

/** 変換の版が古い記事を、ID の順に 1 件ずつ返す */
export async function getStale(db: D1Database, version: string, after: number) {
  return db
    .prepare(
      `SELECT id, title, body, status, updated_at AS updatedAt FROM posts
       WHERE version <> ? AND id > ? ORDER BY id LIMIT 1`,
    )
    .bind(version, after)
    .first<{
      id: number
      title: string
      body: string
      status: Status
      updatedAt: string
    }>()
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
  const gone = await db
    .prepare('SELECT 1 FROM gone_slugs WHERE slug = ?')
    .bind(slug)
    .first()
  return { type: gone ? 'gone' : 'missing' }
}

/** 公開した日の日付。同じ日の 2 本目からは -2, -3 … を付け、削除した記事の番号も飛ばす */
async function nextSlug(db: D1Database, now: string) {
  const date = jstDate(now)
  const { results } = await db
    .prepare(
      `SELECT slug FROM posts WHERE slug = ?1 OR slug GLOB ?1 || '-*'
       UNION ALL
       SELECT slug FROM gone_slugs WHERE slug = ?1 OR slug GLOB ?1 || '-*'`,
    )
    .bind(date)
    .all<{ slug: string }>()
  if (results.length === 0) return date
  const used = results.map(({ slug }) => Number(slug.slice(11)) || 1)
  return `${date}-${Math.max(...used) + 1}`
}

/** 同時に公開して URL が重なったら、番号を取り直す */
async function retryOnSameSlug<T>(work: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await work()
    } catch (e) {
      const taken =
        e instanceof Error &&
        /UNIQUE constraint failed: posts\.slug/.test(e.message)
      if (!taken || n >= 5) throw e
    }
  }
}

export type SaveResult =
  | { ok: true; post: Post; before: Post | null }
  | { ok: false; reason: 'not_found' }
  | { ok: false; reason: 'conflict'; current: Post }

const values = (input: PostInput) => [
  input.title,
  input.body,
  JSON.stringify(input.tags),
  input.status,
  input.html,
  input.summary,
  input.lead,
  input.ogp,
  input.version,
]

export async function createPost(
  db: D1Database,
  input: PostInput,
): Promise<SaveResult> {
  const now = new Date().toISOString()
  const published = input.status === 'published'
  const row = await retryOnSameSlug(async () =>
    db
      .prepare(
        `INSERT INTO posts (title, body, tags, status, html, summary, lead, ogp, version,
           slug, published_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .bind(
        ...values(input),
        published ? await nextSlug(db, now) : null,
        published ? now : null,
        now,
        now,
      )
      .first<Row<Post>>(),
  )
  if (!row) throw new Error('記事を保存できませんでした')
  return { ok: true, post: parse<Post>(row), before: null }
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
  const published = input.status === 'published'
  const row = await retryOnSameSlug(async () =>
    db
      .prepare(
        `UPDATE posts SET title = ?, body = ?, tags = ?, status = ?, html = ?, summary = ?,
           lead = ?, ogp = ?, version = ?, slug = ?, published_at = ?, updated_at = ?
         WHERE id = ? AND updated_at = ? RETURNING *`,
      )
      .bind(
        ...values(input),
        // 一度決めた URL と公開日は変えない
        before.slug ?? (published ? await nextSlug(db, now) : null),
        before.published_at ?? (published ? now : null),
        now,
        id,
        expected,
      )
      .first<Row<Post>>(),
  )
  if (row) return { ok: true, post: parse<Post>(row), before }
  const current = await getPost(db, id)
  return current
    ? { ok: false, reason: 'conflict', current }
    : { ok: false, reason: 'not_found' }
}

/** 変換し直した内容だけを差し替える。更新日時は変えない。その間に保存されていたら何もしない */
export async function updateRendered(
  db: D1Database,
  id: number,
  { html, summary, lead, ogp, version }: Rendered,
  expected: string,
) {
  const row = await db
    .prepare(
      `UPDATE posts SET html = ?, summary = ?, lead = ?, ogp = ?, version = ?
       WHERE id = ? AND updated_at = ? RETURNING *`,
    )
    .bind(html, summary, lead, ogp, version, id, expected)
    .first<Row<Post>>()
  return row && parse<Post>(row)
}

/** 一度でも公開した記事の URL は 410 になる */
export async function deletePost(db: D1Database, id: number) {
  const post = await getPost(db, id)
  if (!post) return null
  await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO gone_slugs (slug)
         SELECT slug FROM posts WHERE id = ? AND slug IS NOT NULL`,
      )
      .bind(id),
    db.prepare('DELETE FROM posts WHERE id = ?').bind(id),
  ])
  return post
}
