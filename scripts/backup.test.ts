import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { backup } from './backup.ts'

const row = (id: number, slug: string | null) => ({
  id,
  slug,
  title: `題名 "${id}"`,
  body: '本文です。',
  tags: '["Hono"]',
  status: slug ? 'published' : 'draft',
  published_at: slug,
  created_at: '',
  updated_at: '',
})

let dir: string
let rows: ReturnType<typeof row>[]
let calls: string[]
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'backup-'))
  rows = [row(1, '2026-12-16'), row(2, null)]
  calls = []
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = url.split('/accounts/acc')[1]
    calls.push(path)
    if (path.startsWith('/d1/database?'))
      return Response.json({
        result: [
          { name: 'blog-old', uuid: 'x' },
          { name: 'blog', uuid: 'db' },
        ],
      })
    if (path === '/d1/database/db/query') {
      const [after] = JSON.parse(String(init.body)).params
      return Response.json({
        result: [{ results: rows.filter(({ id }) => id > Number(after)) }],
      })
    }
    if (path.includes('cursor=next'))
      return Response.json({ result: [{ key: 'images/b.jpg' }] })
    if (path.includes('/objects?'))
      return Response.json({
        result: [{ key: 'images/a.webp' }, { key: 'images/../../evil' }],
        result_info: { cursor: 'next' },
      })
    return new Response(path.split('/').at(-1))
  })
})
afterEach(async () => {
  mock.restoreAll()
  await rm(dir, { recursive: true })
})

test('下書きを含む記事と、まだない画像を書き出す', async () => {
  assert.deepEqual(await backup(dir, 'acc', 't'), { posts: 2, images: 2 })
  assert.deepEqual((await readdir(join(dir, 'posts'))).sort(), [
    '2026-12-16.md',
    'draft-2.md',
  ])
  const text = await readFile(join(dir, 'posts/2026-12-16.md'), 'utf8')
  assert.match(text, /title: "題名 \\"1\\""/)
  assert.match(text, /本文です。/)
  assert.deepEqual((await readdir(join(dir, 'images'))).sort(), [
    'a.webp',
    'b.jpg',
  ])

  // 2 回目は、消えた記事を除き、画像は取り直さない
  rows = [row(1, '2026-12-16')]
  calls = []
  assert.deepEqual(await backup(dir, 'acc', 't'), { posts: 1, images: 0 })
  assert.deepEqual(await readdir(join(dir, 'posts')), ['2026-12-16.md'])
  assert.ok(!calls.some((path) => path.includes('/objects/')))
})

test('失敗したら、前のバックアップを残す', async () => {
  await backup(dir, 'acc', 't')
  await writeFile(join(dir, 'posts/keep.md'), '')
  rows = []
  await assert.rejects(backup(dir, 'acc', 't'), /1 件もありません/)
  assert.equal((await readdir(join(dir, 'posts'))).length, 3)
})
