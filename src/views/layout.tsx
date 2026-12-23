import { raw } from 'hono/html'
import type { Child } from 'hono/jsx'
import { SITE } from '../site'
import styles from '../styles.css?inline'

// リンクに触れた・カーソルを合わせたときに、次のページを先に読み込む
const speculationRules = JSON.stringify({
  prefetch: [
    {
      where: {
        and: [
          { href_matches: '/*' },
          { not: { href_matches: '/admin*' } },
          { not: { href_matches: '/images/*' } },
          { not: { href_matches: '/*.xml' } },
        ],
      },
      eagerness: 'moderate',
    },
  ],
})

// 開発中は Vite が元のファイルを配信し、ビルド後は決まった名前のファイルになる
const fontStyles = import.meta.env.DEV
  ? '/src/client/fonts.css'
  : '/assets/fonts.css'

const postScript = import.meta.env.DEV
  ? '/src/client/post.ts'
  : '/assets/post.js'

/** 記事の本文。コードがあるときだけ、コピーのための JavaScript を読み込む */
export const Prose = ({ html }: { html: string }) => (
  <>
    <article class="measure prose">{raw(html)}</article>
    {html.includes('<div class="code"') && (
      <script type="module" src={postScript} />
    )}
  </>
)

/** 本文より後ろに置き、フォントを待たずに文字を表示する */
const Fonts = () => <link rel="stylesheet" href={fontStyles} />

/** アイコンの絵。机の線を左端まで伸ばし、その上に文字を載せる */
export const Desk = ({
  end = false,
  children,
}: {
  /** 記事の終わりに置く小さいもの */
  end?: boolean
  children?: Child
}) => (
  <div class={end ? 'desk end' : 'desk'}>
    <div class="desk-text">{children}</div>
    <picture>
      <source srcset="/desk-dark.webp" media="(prefers-color-scheme: dark)" />
      <img src="/desk.webp" alt="" width="460" height="340" />
    </picture>
  </div>
)

type Meta = {
  title?: string
  description?: string
  /** 正規の URL のパス。検索結果に出さないページでは省く */
  path?: string
  image?: string
  article?: { publishedAt: string; updatedAt: string }
}

const Head = ({ title, children }: { title?: string; children?: Child }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>{title ? `${title} | ${SITE.name}` : SITE.name}</title>
    <style>{raw(styles)}</style>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    {children}
  </head>
)

export const Heading = ({ children }: { children?: Child }) => (
  <div class="heading">
    <div class="wrap">{children}</div>
  </div>
)

export const Layout = ({
  title,
  description,
  path,
  image,
  article,
  heading,
  desk = false,
  end,
  after,
  children,
}: Meta & {
  /** 白い紙のいちばん上に載せるタイトル */
  heading: Child
  /** タイトルを机の絵の横に載せる */
  desk?: boolean
  /** 白い紙のいちばん下に、紙の幅いっぱいに置くもの */
  end?: Child
  /** 本文の下に、画面の幅いっぱいに置くもの */
  after?: Child
  children?: Child
}) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="ja">
      <Head title={title}>
        {description && <meta name="description" content={description} />}
        {path === undefined ? (
          <meta name="robots" content="noindex" />
        ) : (
          <>
            <link rel="canonical" href={SITE.url + path} />
            <meta property="og:url" content={SITE.url + path} />
          </>
        )}
        <meta property="og:site_name" content={SITE.name} />
        <meta property="og:title" content={title ?? SITE.name} />
        <meta property="og:type" content={article ? 'article' : 'website'} />
        {description && (
          <meta property="og:description" content={description} />
        )}
        {image && (
          <>
            <meta property="og:image" content={SITE.url + image} />
            <meta property="og:image:width" content="1200" />
            <meta property="og:image:height" content="630" />
            <meta name="twitter:card" content="summary_large_image" />
          </>
        )}
        {article && (
          <>
            <meta
              property="article:published_time"
              content={article.publishedAt}
            />
            <meta
              property="article:modified_time"
              content={article.updatedAt}
            />
          </>
        )}
        <link
          rel="alternate"
          type="application/rss+xml"
          title={SITE.name}
          href="/feed.xml"
        />
        <script type="speculationrules">{raw(speculationRules)}</script>
      </Head>
      <body>
        <header class="site-header">
          <div class="wrap">
            <a class="site-name" href="/">
              {SITE.name}
            </a>
            <nav aria-label="サイト">
              <a href="/tags">タグ</a>
              <a href="/feed.xml">RSS</a>
            </nav>
          </div>
        </header>
        <main class="paper">
          {desk ? <Desk>{heading}</Desk> : <Heading>{heading}</Heading>}
          <div class="wrap page">{children}</div>
          {end}
        </main>
        {after}
        <footer class="site-footer">
          <div class="wrap">© Yuta Sato</div>
        </footer>
        <Fonts />
      </body>
    </html>
  </>
)

export const AdminLayout = ({
  title,
  styles: extra,
  children,
}: {
  title: string
  styles?: string
  children?: Child
}) => (
  <>
    {raw('<!DOCTYPE html>')}
    <html lang="ja">
      <Head title={title}>
        <meta name="robots" content="noindex" />
        {extra && <style>{raw(extra)}</style>}
      </Head>
      <body>
        {children}
        <Fonts />
      </body>
    </html>
  </>
)
