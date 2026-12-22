import { type Context, Hono } from 'hono'
import { cacheAtEdge, LIST_TAG, postTag, topicTag } from './cache'
import { feedXml, sitemapXml } from './feeds'
import {
  getOlder,
  listFeed,
  listPublished,
  listSitemap,
  listTags,
  lookupSlug,
} from './posts'
import { SITE, shorten, tagPath } from './site'
import { MessagePage, PostList, PostPage, TagsPage } from './views/public'

const app = new Hono<{ Bindings: Env }>()

const IMMUTABLE = 'public, max-age=31536000, immutable'

const pageNumber = (c: Context) => {
  const page = c.req.query('page')
  if (page === undefined) return 1
  return /^[1-9]\d{0,4}$/.test(page) ? Number(page) : null
}

app.get('/', async (c) => {
  const page = pageNumber(c)
  if (!page) return c.notFound()
  const { posts, hasNext } = await listPublished(c.env.DB, { page })
  if (posts.length === 0 && page > 1) return c.notFound()
  cacheAtEdge(c, [LIST_TAG])
  return c.html(
    <PostList
      posts={posts}
      page={page}
      hasNext={hasNext}
      path="/"
      // 最新の記事だけは書き出しも見せる
      lead={page === 1 ? posts[0]?.lead : undefined}
    />,
  )
})

app.get('/posts/:slug', async (c) => {
  const found = await lookupSlug(c.env.DB, c.req.param('slug'))
  if (found.type === 'missing') return c.notFound()
  if (found.type === 'gone') {
    c.header('Cache-Control', 'no-store')
    return c.html(
      <MessagePage title="削除した記事です" text="この記事は削除しました。" />,
      410,
    )
  }
  const { post } = found
  const older = await getOlder(c.env.DB, post)
  // ひとつ前の記事の題名や URL が変わったら、このページも作り直す
  cacheAtEdge(
    c,
    [post, older].flatMap((p) => (p ? [postTag(p.id)] : [])),
  )
  return c.html(
    <PostPage
      post={post}
      older={older}
      description={shorten(post.summary, 120)}
    />,
  )
})

app.get('/tags', async (c) => {
  cacheAtEdge(c, [LIST_TAG])
  return c.html(<TagsPage tags={await listTags(c.env.DB)} />)
})

app.get('/tags/:tag', async (c) => {
  const tag = c.req.param('tag')
  const page = pageNumber(c)
  if (!page) return c.notFound()
  const { posts, hasNext } = await listPublished(c.env.DB, { page, tag })
  if (posts.length === 0) return c.notFound()
  cacheAtEdge(c, [topicTag(tag)])
  return c.html(
    <PostList
      posts={posts}
      page={page}
      hasNext={hasNext}
      path={tagPath(tag)}
      tag={tag}
    />,
  )
})

app.get('/feed.xml', async (c) => {
  cacheAtEdge(c, [LIST_TAG])
  return c.body(feedXml(await listFeed(c.env.DB)), 200, {
    'Content-Type': 'application/rss+xml; charset=utf-8',
  })
})

app.get('/sitemap.xml', async (c) => {
  cacheAtEdge(c, [LIST_TAG])
  return c.body(sitemapXml(await listSitemap(c.env.DB)), 200, {
    'Content-Type': 'application/xml; charset=utf-8',
  })
})

app.get('/robots.txt', (c) => {
  cacheAtEdge(c, ['static'])
  return c.text(
    `User-agent: *\nDisallow: /admin\n\nSitemap: ${SITE.url}/sitemap.xml\n`,
  )
})

app.get('/favicon.svg', (c) =>
  c.body(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#a9c4de"/><path d="M8 7h16M8 12h16M8 25h16" stroke="#2e2d2c" stroke-width="3"/></svg>',
    200,
    {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    },
  ),
)

// R2 にはほかの種類のファイルも置くので、images/ の決まった名前だけを読む
app.get('/images/:name{[0-9a-f-]+-\\d+x\\d+\\.(?:webp|jpg)}', async (c) => {
  const object = await c.env.BUCKET.get(`images/${c.req.param('name')}`)
  if (!object) return c.notFound()
  return c.body(object.body, 200, {
    'Content-Type':
      object.httpMetadata?.contentType ?? 'application/octet-stream',
    'Cache-Control': IMMUTABLE,
    ETag: object.httpEtag,
  })
})

// 管理画面が公開するときに作って置いた画像
app.get('/ogp/:name{[0-9a-f]{16}\\.png}', async (c) => {
  const object = await c.env.BUCKET.get(`ogp/${c.req.param('name')}`)
  if (!object) return c.notFound()
  return c.body(object.body, 200, {
    'Content-Type': 'image/png',
    'Cache-Control': IMMUTABLE,
    ETag: object.httpEtag,
  })
})

export default app
