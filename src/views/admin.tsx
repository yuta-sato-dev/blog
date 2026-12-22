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
        <a class="button primary" href="/admin/new">
          記事を書く
        </a>
      </div>
      {posts.length === 0 ? (
        <p>記事はまだありません。「記事を書く」から始めてください。</p>
      ) : (
        <ul class="rows">
          {posts.map((post) => (
            <li>
              <a href={`/admin/posts/${post.id}`}>
                <b>{post.title}</b>
                {post.status === 'draft' ? (
                  <span class="badge draft">下書き</span>
                ) : (
                  <span>{jstLabel(post.published_at ?? '')}</span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
    </main>
    <script type="module" src={script('list')} />
  </AdminLayout>
)

export const Editor = ({ post }: { post: Post | null }) => (
  <AdminLayout title={post ? '記事の編集' : '新しい記事'} styles={styles}>
    <header class="site-header admin-bar">
      <div class="wrap">
        <a href="/admin">記事の管理</a>
        <span id="status" />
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

      <label class="title">
        タイトル
        <input name="title" value={post?.title} maxlength={200} required />
      </label>
      <label for="tag-text">タグ（スペースで区切る）</label>
      <div class="tag-box" id="tags">
        <input
          id="tag-text"
          autocapitalize="none"
          spellcheck={false}
          enterkeyhint="done"
        />
      </div>

      <div class="tabs">
        <div role="tablist" aria-label="本文の表示" style="display:contents">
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
        <button type="button" class="image" id="pick-image">
          画像を追加
        </button>
        <input type="file" id="image" accept="image/*" multiple hidden />
      </div>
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
          {post?.status === 'published' ? '公開ページを見る' : '仕上がりを見る'}
        </a>
        <button type="button" id="unpublish" hidden>
          下書きに戻す
        </button>
        <button type="button" class="danger" id="delete" hidden>
          削除
        </button>
      </div>

      <div class="actions">
        <div>
          <output id="message" />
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
