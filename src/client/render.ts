import { renderVersion } from 'virtual:render-version'
import type { Rendered, Status } from '../rendered'
import { ensureOgp } from './ogp'

let markdown: Promise<typeof import('./markdown')> | undefined

/** 色分けの部品が大きいので、画面を出したあとに読み込む */
export function loadMarkdown() {
  markdown ??= import('./markdown').catch((e) => {
    // 電波が切れていただけなら、次は読み込めるようにする
    markdown = undefined
    throw e
  })
  return markdown
}

/** 記事を、表示用の HTML や OGP 画像に変換する */
export async function render(
  { title, body }: { title: string; body: string },
  status: Status,
): Promise<Rendered> {
  const { renderMarkdown, excerpt, firstParagraph } = await loadMarkdown()
  return {
    html: renderMarkdown(body),
    summary: excerpt(body, 300),
    lead: firstParagraph(body),
    ogp: status === 'published' ? await ensureOgp(title) : null,
    version: renderVersion,
  }
}

type Stale = {
  id: number
  title: string
  body: string
  status: Status
  updatedAt: string
}

let running = false

/**
 * 前の版で変換した記事を、裏で 1 件ずつ変換し直す。
 * 途中で画面を閉じても、次に管理画面を開いたときに続きから進む。
 */
export async function refreshStale() {
  if (running) return
  running = true
  try {
    let after = 0
    for (;;) {
      const res = await fetch(
        `/admin/api/stale?version=${renderVersion}&after=${after}`,
        { redirect: 'error' },
      )
      if (!res.ok) throw new Error(String(res.status))
      const { post } = (await res.json()) as { post: Stale | null }
      if (!post) return
      after = post.id
      const rendered = await render(post, post.status)
      const saved = await fetch(`/admin/api/posts/${post.id}/rendered`, {
        method: 'PUT',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...rendered,
          expectedUpdatedAt: post.updatedAt,
        }),
      })
      // 409 は、その間に別の端末で保存されたとき。新しい内容を残す
      if (!saved.ok && saved.status !== 409)
        console.error(`記事 ${post.id} を変換し直せません（${saved.status}）`)
    }
  } catch (e) {
    console.error('記事を変換し直せませんでした', e)
  } finally {
    running = false
  }
}
