import { cache } from 'cloudflare:workers'
import type { Context } from 'hono'
import type { Post } from './posts'

// Cache-Tag には ASCII しか使えないので、タグ名はエンコードする
export const postTag = (id: number) => `post-${id}`
export const topicTag = (tag: string) => `tag-${encodeURIComponent(tag)}`
/** トップ・タグ一覧・RSS・サイトマップ */
export const LIST_TAG = 'list'

/**
 * Cloudflare 側だけで保存する。ブラウザには残さないので、削除すればすぐ新しい内容になる。
 * 1 日たったら、古い版を返しながら裏で作り直す（最初の変換は CPU を 0.4 秒ほど使うため）。
 * キャッシュの削除に失敗しても、これで入れ替わる。
 */
export function cacheAtEdge(c: Context, tags: string[]) {
  c.header('Cache-Control', 'public, max-age=0, must-revalidate')
  c.header(
    'Cloudflare-CDN-Cache-Control',
    'public, max-age=86400, stale-while-revalidate=2592000',
  )
  c.header('Cache-Tag', tags.join(','))
}

/** 変更の前後どちらかで公開されていたときに、消すべきキャッシュのタグを返す */
export function staleTags(before: Post | null, after: Post | null) {
  const visible = [before, after].filter((p) => p?.status === 'published')
  if (visible.length === 0) return []
  return [
    ...new Set([
      LIST_TAG,
      ...visible.flatMap((p) =>
        p ? [postTag(p.id), ...p.tags.map(topicTag)] : [],
      ),
    ]),
  ]
}

/** 消せたかどうかを返す。記事は保存済みなので、失敗しても例外にはしない。 */
export async function purge(tags: string[]) {
  if (tags.length === 0) return true
  // 手元の開発ではキャッシュ自体が動いていない
  if (import.meta.env.DEV && !cache.purge) return true
  try {
    const result = await cache.purge({ tags })
    if (!result.success) console.error('cache purge failed', result.errors)
    return result.success
  } catch (e) {
    console.error('cache purge failed', e)
    return false
  }
}
