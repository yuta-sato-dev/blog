import { type Context, Hono } from 'hono'
import { cacheAtEdge, LIST_TAG, postTag, topicTag } from './cache'
import { feedXml, sitemapXml } from './feeds'
import { excerpt, firstParagraph, renderMarkdown } from './markdown'
import {
  getOlder,
  getPost,
  listFeed,
  listPublished,
  listSitemap,
  listTags,
  lookupSlug,
} from './posts'
import { postPath, SITE, tagPath } from './site'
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
  // 最新の記事だけは書き出しも見せる
  const latest =
    page === 1 && posts[0] && (await getPost(c.env.DB, posts[0].id))
  cacheAtEdge(c, [LIST_TAG])
  return c.html(
    <PostList
      posts={posts}
      page={page}
      hasNext={hasNext}
      path="/"
      lead={latest ? firstParagraph(latest.body) : undefined}
    />,
  )
})

app.get('/posts/:slug', async (c) => {
  const found = await lookupSlug(c.env.DB, c.req.param('slug'))
  if (found.type === 'missing') return c.notFound()
  if (found.type === 'moved') {
    // 行き先がまた変わることもあるので、転送はブラウザに覚えさせない
    c.header('Cache-Control', 'no-store')
    return c.redirect(postPath(found.slug), 301)
  }
  if (found.type === 'gone') {
    c.header('Cache-Control', 'no-store')
    return c.html(
      <MessagePage title="削除した記事です" text="この記事は削除しました。" />,
      410,
    )
  }
  const { post } = found
  const { ogpHash } = await import('./ogp')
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
      html={renderMarkdown(post.body)}
      description={excerpt(post.body)}
      image={`/ogp/${post.id}/${await ogpHash(post.title)}.png`}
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

// R2 にはバックアップ（下書きを含む）もあるので、images/ の決まった名前だけを読む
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

app.get('/ogp/:id{\\d+}/:file{[0-9a-f]{16}\\.png}', async (c) => {
  const { id, file } = c.req.param()
  const key = `ogp/${id}/${file}`
  const headers = { 'Content-Type': 'image/png', 'Cache-Control': IMMUTABLE }
  const saved = await c.env.BUCKET.get(key)
  if (saved) return c.body(saved.body, 200, headers)

  // 今のタイトルと合う URL のときだけ生成する
  const post = await getPost(c.env.DB, Number(id))
  if (post?.status !== 'published') return c.notFound()
  const { ogpHash, renderOgp } = await import('./ogp')
  if (file !== `${await ogpHash(post.title)}.png`) return c.notFound()
  const png = new Uint8Array(await renderOgp(post.title))
  await c.env.BUCKET.put(key, png, {
    httpMetadata: { contentType: 'image/png' },
  })
  return c.body(png, 200, headers)
})

export default app
