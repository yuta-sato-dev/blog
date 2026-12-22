import { excerpt } from './markdown'
import type { PublishedPost } from './posts'
import { postPath, SITE } from './site'

// XML 1.0 で使えない制御文字を除いてからエスケープする
const xml = (s: string) =>
  s
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 制御文字を消すため
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

export const feedXml = (posts: PublishedPost[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${xml(SITE.name)}</title>
<link>${SITE.url}/</link>
<description>${xml(SITE.description)}</description>
<language>ja</language>
<atom:link href="${SITE.url}/feed.xml" rel="self" type="application/rss+xml"/>
${posts
  .map(
    (p) => `<item>
<title>${xml(p.title)}</title>
<link>${SITE.url}${postPath(p.slug)}</link>
<guid isPermaLink="false">${SITE.url}/#post-${p.id}</guid>
<pubDate>${new Date(p.published_at).toUTCString()}</pubDate>
${p.tags.map((t) => `<category>${xml(t)}</category>`).join('')}
<description>${xml(excerpt(p.body, 300))}</description>
</item>`,
  )
  .join('\n')}
</channel>
</rss>
`

export const sitemapXml = (posts: { slug: string; updated_at: string }[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
<url><loc>${SITE.url}/</loc></url>
${posts
  .map(
    (p) =>
      `<url><loc>${SITE.url}${postPath(p.slug)}</loc><lastmod>${p.updated_at}</lastmod></url>`,
  )
  .join('\n')}
</urlset>
`
