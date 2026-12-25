import styles from '../admin.css?inline'
import type { Post, PostSummary } from '../posts'
import { jstLabel, postPath, SITE } from '../site'
import { AdminLayout, Heading, Prose } from './layout'
import { ArticleHeading } from './public'

// 開発中は Vite が TypeScript のまま配信し、ビルド後は決まった名前のファイルになる
const script = (name: string) =>
  import.meta.env.DEV ? `/src/client/${name}.ts` : `/assets/${name}.js`

export const AdminList = ({ posts }: { posts: PostSummary[] }) => (
  <AdminLayout title="記事の管理" styles={styles}>
    <header class="site-header admin-bar">
      <div class="wrap">
        <span class="site-name">{SITE.name}</span>
        <a href="/">ブログを見る</a>
      </div>
    </header>
    <main class="wrap admin">
      <div class="admin-header">
        <h1>記事の管理</h1>
        <a class="button primary" id="new-post" href="/admin/new">
          記事を書く
        </a>
      </div>
      {posts.length === 0 ? (
        <p>記事はまだありません。「記事を書く」から始めてください。</p>
      ) : (
        <ul class="rows">
          {posts.map((post) => (
            <li
              data-id={post.id}
              data-title={post.title}
              data-status={post.status}
            >
              <a class="row-title" href={`/admin/posts/${post.id}`}>
                {post.title}
              </a>
              <div class="row-meta">
                {post.status === 'draft' ? (
                  <span class="badge draft">下書き</span>
                ) : (
                  <span>{jstLabel(post.published_at ?? '')}</span>
                )}
                <span class="unsaved" hidden>
                  書きかけあり
                </span>
              </div>
              <div class="row-actions">
                <a class="button" href={`/admin/posts/${post.id}`}>
                  編集<span class="sr-only">：{post.title}</span>
                </a>
                {post.status === 'published' && post.slug && (
                  <a class="button" href={postPath(post.slug)}>
                    見る<span class="sr-only">：{post.title}</span>
                  </a>
                )}
                <button type="button" class="danger">
                  削除<span class="sr-only">：{post.title}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <output id="message" />
    </main>
    <script type="module" src={script('list')} />
  </AdminLayout>
)

export const Editor = ({ post }: { post: Post | null }) => (
  <AdminLayout title={post ? '記事の編集' : '新しい記事'} styles={styles}>
    <header class="site-header admin-bar">
      <div class="wrap">
        <a class="button back" href="/admin">
          <span aria-hidden="true">←</span> 記事の一覧
        </a>
        <span class="badge" id="status" />
        <div class="sub-actions">
          <a
            class="button"
            id="view"
            href={
              post?.status === 'published' && post.slug
                ? postPath(post.slug)
                : `/admin/preview/${post?.id}`
            }
            target="_blank"
            rel="noopener"
            hidden={!post}
          >
            {post?.status === 'published'
              ? '公開ページを見る'
              : '仕上がりを見る'}
          </a>
          <button type="button" id="unpublish" hidden>
            下書きに戻す
          </button>
          <button type="button" class="danger" id="delete" hidden>
            削除
          </button>
        </div>
      </div>
    </header>
    <form
      class="wrap admin editor"
      id="editor"
      data-id={post?.id}
      data-status={post?.status ?? 'draft'}
      data-slug={post?.slug ?? undefined}
      data-tags={JSON.stringify(post?.tags ?? [])}
      data-updated-at={post?.updated_at}
      autocomplete="off"
    >
      <div class="notice" id="notice" role="alert" hidden>
        <p />
        <a class="button strong" href="/admin" target="_blank" rel="noopener">
          別の端末の内容を見る
        </a>
        <button type="button" data-choice="keep" />
        <button type="button" class="danger" data-choice="discard" />
      </div>

      <div class="fields">
        <label class="title">
          タイトル
          <input name="title" value={post?.title} maxlength={200} required />
        </label>
        <div>
          <label for="tag-text">タグ（スペースで区切る）</label>
          <div class="tag-box" id="tags">
            <input
              id="tag-text"
              autocapitalize="none"
              spellcheck={false}
              enterkeyhint="done"
            />
          </div>
        </div>
      </div>

      <div class="tabs">
        <div role="tablist" aria-label="本文の表示">
          <button
            type="button"
            role="tab"
            id="tab-write"
            aria-controls="panel-write"
            aria-selected="true"
          >
            書く
          </button>
          <button
            type="button"
            role="tab"
            id="tab-preview"
            aria-controls="panel-preview"
            aria-selected="false"
            tabindex={-1}
          >
            プレビュー
          </button>
        </div>
        <button
          type="button"
          class="attach"
          id="pick-image"
          aria-label="画像を添付"
          title="画像を添付"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.1a2 2 0 0 1-2.8-2.8l8.5-8.5" />
          </svg>
        </button>
        <label class="image-width" id="image-width" hidden>
          画像の幅
          <input
            type="number"
            inputmode="numeric"
            min={1}
            max={9999}
            step={1}
            placeholder="自動"
          />
          px
        </label>
        <input type="file" id="image" accept="image/*" multiple hidden />
      </div>
      <div class="panes">
        <div role="tabpanel" id="panel-write" aria-labelledby="tab-write">
          <textarea name="body" aria-label="本文（Markdown）">
            {post?.body}
          </textarea>
        </div>
        <div
          role="tabpanel"
          id="panel-preview"
          aria-labelledby="tab-preview"
          class="preview prose"
          tabindex={0}
          hidden
        />
      </div>

      <div class="actions">
        <div>
          <p>
            <span class="unsaved" id="unsaved" hidden>
              保存していない変更があります
            </span>
            <output id="message" />
          </p>
          <button type="button" id="save-draft" hidden>
            下書きを保存
          </button>
          <button type="button" class="primary" id="publish">
            公開
          </button>
        </div>
      </div>
    </form>
    <script type="module" src={script('editor')} />
  </AdminLayout>
)

export const PreviewPage = ({ post }: { post: Post }) => (
  <AdminLayout title={post.title}>
    <header class="site-header">
      <div class="wrap">
        <a href={`/admin/posts/${post.id}`}>編集に戻る</a>
      </div>
    </header>
    <main class="paper">
      <Heading>
        <ArticleHeading post={post} />
      </Heading>
      <div class="wrap page">
        <Prose html={post.html} />
      </div>
    </main>
  </AdminLayout>
)
