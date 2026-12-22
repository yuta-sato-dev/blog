import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import * as z from 'zod'
import { requireAccess, requireSameOrigin } from './auth'
import { postTag, purge, staleTags } from './cache'
import {
  createPost,
  deletePost,
  getNewerId,
  getPost,
  getStale,
  listAll,
  OGP_NAME,
  postInput,
  renderedInput,
  type SaveResult,
  updatePost,
  updateRendered,
} from './posts'
import { AdminList, Editor, PreviewPage } from './views/admin'

const app = new Hono<{ Bindings: Env }>()

// ログインを断る応答もキャッシュさせないように、いちばん外側に置く
app.use(async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
})
app.use(requireAccess, requireSameOrigin)

app.get('/', async (c) => c.html(<AdminList posts={await listAll(c.env.DB)} />))

app.get('/new', (c) => c.html(<Editor post={null} />))

app.get('/posts/:id{\\d+}', async (c) => {
  const post = await getPost(c.env.DB, Number(c.req.param('id')))
  return post ? c.html(<Editor post={post} />) : c.notFound()
})

app.get('/preview/:id{\\d+}', async (c) => {
  const post = await getPost(c.env.DB, Number(c.req.param('id')))
  return post ? c.html(<PreviewPage post={post} />) : c.notFound()
})

/** 保存の結果を返す。公開ページに影響するときは、関係するキャッシュも消す。 */
const respond = async (db: D1Database, result: SaveResult) => {
  if (!result.ok) {
    const status = result.reason === 'not_found' ? 404 : 409
    return Response.json(
      {
        error: result.reason,
        updatedAt:
          result.reason === 'conflict' ? result.current.updated_at : undefined,
      },
      { status },
    )
  }
  const { id, slug, status, updated_at } = result.post
  const tags = staleTags(result.before, result.post)
  // 下書きに戻した記事を出し直すと、ひとつ後の記事からの案内先が変わる
  if (status === 'published' && result.before?.status !== 'published') {
    const newer = await getNewerId(db, result.post)
    if (newer) tags.push(postTag(newer))
  }
  return Response.json({
    id,
    slug,
    status,
    updatedAt: updated_at,
    purged: await purge(tags),
  })
}

app.post('/api/posts', async (c) => {
  const input = postInput.safeParse(await c.req.json().catch(() => null))
  if (!input.success)
    return c.json({ error: 'invalid', message: message(input.error) }, 400)
  return respond(c.env.DB, await createPost(c.env.DB, input.data))
})

app.put('/api/posts/:id{\\d+}', async (c) => {
  const input = postInput
    .safeExtend({ expectedUpdatedAt: z.string() })
    .safeParse(await c.req.json().catch(() => null))
  if (!input.success)
    return c.json({ error: 'invalid', message: message(input.error) }, 400)
  const { expectedUpdatedAt, ...post } = input.data
  return respond(
    c.env.DB,
    await updatePost(
      c.env.DB,
      Number(c.req.param('id')),
      post,
      expectedUpdatedAt,
    ),
  )
})

app.delete('/api/posts/:id{\\d+}', async (c) => {
  const post = await deletePost(c.env.DB, Number(c.req.param('id')))
  if (!post) return c.json({ error: 'not_found' }, 404)
  return c.json({ purged: await purge(staleTags(post, null)) })
})

/** 変換の仕方が変わったあと、管理画面が裏で古い記事を 1 件ずつ取りに来る */
app.get('/api/stale', async (c) => {
  const version = c.req.query('version')
  const after = Number(c.req.query('after') ?? 0)
  if (!version || !Number.isSafeInteger(after))
    return c.json({ error: 'invalid' }, 400)
  return c.json({ post: await getStale(c.env.DB, version, after) })
})

app.put('/api/posts/:id{\\d+}/rendered', async (c) => {
  const input = renderedInput.safeParse(await c.req.json().catch(() => null))
  if (!input.success)
    return c.json({ error: 'invalid', message: message(input.error) }, 400)
  const { expectedUpdatedAt, ...rendered } = input.data
  const post = await updateRendered(
    c.env.DB,
    Number(c.req.param('id')),
    rendered,
    expectedUpdatedAt,
  )
  if (!post) return c.json({ error: 'conflict' }, 409)
  return c.json({ purged: await purge(staleTags(post, post)) })
})

const imageType = (b: Uint8Array) => {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...b.subarray(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP')
    return { type: 'image/webp', ext: 'webp' }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return { type: 'image/jpeg', ext: 'jpg' }
  if (b[0] === 0x89 && ascii(1, 4) === 'PNG')
    return { type: 'image/png', ext: 'png' }
  return null
}

app.post('/api/images', bodyLimit({ maxSize: 10 * 1024 * 1024 }), async (c) => {
  const size = z
    .object({
      w: z.coerce.number().int().min(1).max(1600),
      h: z.coerce.number().int().min(1).max(20000),
    })
    .safeParse(c.req.query())
  const bytes = new Uint8Array(await c.req.arrayBuffer())
  const image = imageType(bytes)
  if (!size.success || !image || image.ext === 'png')
    return c.json({ error: 'invalid' }, 400)
  const name = `${crypto.randomUUID()}-${size.data.w}x${size.data.h}.${image.ext}`
  await c.env.BUCKET.put(`images/${name}`, bytes, {
    httpMetadata: { contentType: image.type },
  })
  return c.json({ url: `/images/${name}` }, 201)
})

app.put(
  '/api/ogp/:name',
  bodyLimit({ maxSize: 2 * 1024 * 1024 }),
  async (c) => {
    const name = c.req.param('name')
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (!OGP_NAME.test(name) || imageType(bytes)?.ext !== 'png')
      return c.json({ error: 'invalid' }, 400)
    await c.env.BUCKET.put(`ogp/${name}`, bytes, {
      httpMetadata: { contentType: 'image/png' },
    })
    return c.json({ ok: true }, 201)
  },
)

const message = (error: z.ZodError) =>
  error.issues[0]?.message ?? '入力内容を確認してください'

export default app
