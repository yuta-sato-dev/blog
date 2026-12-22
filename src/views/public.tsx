import { raw } from 'hono/html'
import type { Post, PublishedPost, PublishedSummary } from '../posts'
import { jstDate, jstLabel, postPath, SITE, tagPath } from '../site'
import { Desk, Layout } from './layout'

const Tags = ({ tags }: { tags: string[] }) =>
  tags.length > 0 ? (
    <ul class="tags">
      {tags.map((tag) => (
        <li>
          <a href={tagPath(tag)}>{tag}</a>
        </li>
      ))}
    </ul>
  ) : null

const PostDate = ({ iso }: { iso: string }) => (
  <time datetime={jstDate(iso)}>{jstLabel(iso)}</time>
)

const TitleLink = ({ post }: { post: PublishedSummary }) => (
  <a class="title-link" href={postPath(post.slug)}>
    {post.title}
  </a>
)

export const PostList = ({
  posts,
  page,
  hasNext,
  path,
  tag,
  lead,
}: {
  posts: PublishedSummary[]
  page: number
  hasNext: boolean
  path: string
  tag?: string
  /** 最新の記事の書き出し。渡すと、先頭の記事を大きく見せる */
  lead?: string
}) => {
  const href = (n: number) => (n === 1 ? path : `${path}?page=${n}`)
  const latest = lead === undefined ? undefined : posts[0]
  const first = latest ? 1 : 0
  return (
    <Layout
      title={
        [tag && `「${tag}」の記事`, page > 1 && `${page} ページ目`]
          .filter(Boolean)
          .join(' ') || undefined
      }
      description={
        tag ? `「${tag}」のタグが付いた記事の一覧` : SITE.description
      }
      path={href(page)}
      desk={!tag}
      heading={
        tag ? (
          <h1>「{tag}」の記事</h1>
        ) : (
          <>
            <h1>{SITE.description}</h1>
            {SITE.intro && <p>{SITE.intro}</p>}
          </>
        )
      }
    >
      {posts.length === 0 && (
        <p>
          最初の記事を準備しています。公開したら <a href="/feed.xml">RSS</a>{' '}
          で届きます。
        </p>
      )}
      {latest && (
        <article class="latest">
          <p class="label">
            <span class="badge">最新の記事</span>
            <PostDate iso={latest.published_at} />
          </p>
          <h2>
            <TitleLink post={latest} />
          </h2>
          {lead && <p>{lead}</p>}
          <Tags tags={latest.tags} />
        </article>
      )}
      {posts.length > first && (
        <ol class="posts">
          {posts.slice(first).map((post) => (
            <li>
              <PostDate iso={post.published_at} />
              <h2>
                <TitleLink post={post} />
              </h2>
              <Tags tags={post.tags} />
            </li>
          ))}
        </ol>
      )}
      {(page > 1 || hasNext) && (
        <nav class="pager" aria-label="ページ送り">
          {page > 1 ? <a href={href(page - 1)}>新しい記事</a> : <span />}
          {hasNext && <a href={href(page + 1)}>古い記事</a>}
        </nav>
      )}
    </Layout>
  )
}

export const ArticleHeading = ({ post }: { post: Post }) => (
  <div class="measure">
    <h1>{post.title}</h1>
    <div class="post-meta">
      {post.published_at ? <PostDate iso={post.published_at} /> : '下書き'}
      {post.published_at &&
        jstDate(post.published_at) !== jstDate(post.updated_at) && (
          <span>
            <PostDate iso={post.updated_at} /> 更新
          </span>
        )}
      <Tags tags={post.tags} />
    </div>
  </div>
)

export const PostPage = ({
  post,
  older,
  html,
  description,
  image,
}: {
  post: PublishedPost
  older: PublishedSummary | null
  html: string
  description: string
  image: string
}) => (
  <Layout
    title={post.title}
    description={description}
    path={postPath(post.slug)}
    image={image}
    article={{ publishedAt: post.published_at, updatedAt: post.updated_at }}
    heading={<ArticleHeading post={post} />}
    end={
      <Desk end>
        <p>書いた人</p>
        <b>Yuta Sato</b>
        <a href="/">記事の一覧を見る</a>
      </Desk>
    }
    after={
      older && (
        <nav class="next-post" aria-label="ひとつ前の記事">
          <div class="wrap">
            <div class="measure">
              <p>
                ひとつ前の記事（
                <PostDate iso={older.published_at} />）
              </p>
              <h2>
                <TitleLink post={older} />
              </h2>
            </div>
          </div>
        </nav>
      )
    }
  >
    <article class="measure prose">{raw(html)}</article>
  </Layout>
)

export const TagsPage = ({
  tags,
}: {
  tags: { tag: string; count: number }[]
}) => (
  <Layout
    title="タグ"
    description="記事のタグの一覧"
    path="/tags"
    heading={<h1>タグ</h1>}
  >
    {tags.length === 0 ? (
      <p>タグの付いた記事はまだありません。</p>
    ) : (
      <ul class="tags tag-list">
        {tags.map(({ tag, count }) => (
          <li>
            <a href={tagPath(tag)}>{tag}</a>
            <span>{count} 件</span>
          </li>
        ))}
      </ul>
    )}
  </Layout>
)

export const MessagePage = ({
  title,
  text,
}: {
  title: string
  text: string
}) => (
  <Layout title={title} heading={<h1>{title}</h1>}>
    <p>
      {text}
      <a href="/">記事の一覧を見る</a>
    </p>
  </Layout>
)
