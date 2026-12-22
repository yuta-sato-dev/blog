import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import * as z from 'zod'
import { requireAccess, requireSameOrigin } from './auth'
import { postTag, purge, staleTags } from './cache'
import { renderMarkdown } from './markdown'
import {
  createPost,
  deletePost,
  getNewerId,
  getPost,
  listAll,
  postInput,
  type SaveResult,
  updatePost,
} from './posts'
import { AdminList, Editor, PreviewPage } from './views/admin'

const app = new Hono<{ Bindings: Env }>()

app.use(requireAccess, requireSameOrigin, async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
})

app.get('/', async (c) => c.html(<AdminList posts={await listAll(c.env.DB)} />))

app.get('/new', (c) => c.html(<Editor post={null} />))

app.get('/posts/:id{\\d+}', async (c) => {
  const post = await getPost(c.env.DB, Number(c.req.param('id')))
  return post ? c.html(<Editor post={post} />) : c.notFound()
})

app.get('/preview/:id{\\d+}', async (c) => {
  const post = await getPost(c.env.DB, Number(c.req.param('id')))
  return post
    ? c.html(<PreviewPage post={post} html={renderMarkdown(post.body)} />)
    : c.notFound()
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
    .extend({ expectedUpdatedAt: z.string() })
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

app.post('/api/preview', async (c) =>
  c.html(renderMarkdown(await c.req.text())),
)

const imageType = (b: Uint8Array) => {
  const ascii = (from: number, to: number) =>
    String.fromCharCode(...b.subarray(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP')
    return { type: 'image/webp', ext: 'webp' }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
    return { type: 'image/jpeg', ext: 'jpg' }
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
  if (!size.success || !image) return c.json({ error: 'invalid' }, 400)
  const name = `${crypto.randomUUID()}-${size.data.w}x${size.data.h}.${image.ext}`
  await c.env.BUCKET.put(`images/${name}`, bytes, {
    httpMetadata: { contentType: image.type },
  })
  return c.json({ url: `/images/${name}` }, 201)
})

const message = (error: z.ZodError) =>
  error.issues[0]?.message ?? '入力内容を確認してください'

export default app
