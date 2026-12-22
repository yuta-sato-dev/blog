// 全記事と画像を Cloudflare から取り出して、フォルダに書き出す。
// 非公開リポジトリ blog-content の GitHub Actions から週 1 回動かす（backup/blog-content.yml）。
import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const NAME = 'blog'

type Row = {
  id: number
  slug: string | null
  title: string
  body: string
  tags: string
  status: string
  published_at: string | null
  created_at: string
  updated_at: string
}

// JSON の文字列は YAML としてもそのまま読める
export const toMarkdown = (row: Row) =>
  `---
id: ${row.id}
title: ${JSON.stringify(row.title)}
slug: ${JSON.stringify(row.slug)}
tags: ${row.tags}
status: ${row.status}
published_at: ${JSON.stringify(row.published_at)}
created_at: ${JSON.stringify(row.created_at)}
updated_at: ${JSON.stringify(row.updated_at)}
---

${row.body}
`

export async function backup(dir: string, account: string, token: string) {
  const request = async (path: string, body?: unknown) => {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}${path}`,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      },
    )
    if (!res.ok)
      throw new Error(
        `${path}: ${res.status} ${(await res.text()).slice(0, 500)}`,
      )
    return res
  }
  const api = async <T>(path: string, body?: unknown) =>
    (await request(path, body)).json() as Promise<{
      result: T
      result_info?: { cursor?: string }
    }>

  const databases = await api<{ uuid: string; name: string }[]>(
    `/d1/database?name=${NAME}`,
  )
  const db = databases.result.find(({ name }) => name === NAME)
  if (!db) throw new Error(`D1 に ${NAME} がありません`)

  const posts: Row[] = []
  for (;;) {
    const { result } = await api<{ results: Row[] }[]>(
      `/d1/database/${db.uuid}/query`,
      {
        sql: `SELECT id, slug, title, body, tags, status, published_at, created_at, updated_at
              FROM posts WHERE id > ? ORDER BY id LIMIT 20`,
        params: [String(posts.at(-1)?.id ?? 0)],
      },
    )
    const rows = result[0].results
    if (rows.length === 0) break
    posts.push(...rows)
  }
  // 取り出しに失敗したときに、前のバックアップを空で置き換えない
  if (posts.length === 0) throw new Error('記事が 1 件もありません')

  await rm(join(dir, 'posts'), { recursive: true, force: true })
  await mkdir(join(dir, 'posts'), { recursive: true })
  await mkdir(join(dir, 'images'), { recursive: true })
  for (const post of posts)
    await writeFile(
      join(dir, 'posts', `${post.slug ?? `draft-${post.id}`}.md`),
      toMarkdown(post),
    )

  // 画像の中身は変わらないので、まだないものだけを取り出す
  let images = 0
  let cursor: string | undefined
  do {
    const query = new URLSearchParams({ prefix: 'images/', per_page: '1000' })
    if (cursor) query.set('cursor', cursor)
    const page = await api<{ key: string }[]>(
      `/r2/buckets/${NAME}/objects?${query}`,
    )
    for (const { key } of page.result) {
      if (!/^images\/[\w-]+\.\w+$/.test(key) || existsSync(join(dir, key)))
        continue
      const res = await request(`/r2/buckets/${NAME}/objects/${key}`)
      await writeFile(join(dir, key), new Uint8Array(await res.arrayBuffer()))
      images++
    }
    cursor = page.result_info?.cursor || undefined
  } while (cursor)
  return { posts: posts.length, images }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN } = process.env
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN)
    throw new Error('CLOUDFLARE_ACCOUNT_ID と CLOUDFLARE_API_TOKEN が必要です')
  const done = await backup(
    process.argv[2] ?? '.',
    CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN,
  )
  console.log(
    `記事 ${done.posts} 件、新しい画像 ${done.images} 枚を書き出しました`,
  )
}
