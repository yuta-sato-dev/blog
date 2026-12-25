import { localKey } from './local'

export const STALE =
  '。ただし公開ページの切り替えに失敗し、反映に 1 日ほどかかります'

/** 確かめてから記事を削除する。やめたときと失敗したときは false を返す */
export async function removePost(
  { id, title, live }: { id: string; title: string; live: boolean },
  say: (text: string) => void,
) {
  const name = title.trim() || 'タイトルのない記事'
  const note = live ? '公開中のページも見られなくなります。' : ''
  if (!confirm(`「${name}」を削除しますか？\n${note}元には戻せません。`))
    return false
  say('削除しています…')
  // ログインが切れると Access のログイン画面へ転送されるので、追わずに失敗にする
  const res = await fetch(`/admin/api/posts/${id}`, {
    method: 'DELETE',
    redirect: 'error',
  }).catch(() => null)
  if (!res || (!res.ok && res.status !== 404)) {
    say(
      res
        ? `削除できませんでした（${res.status}）`
        : '削除できませんでした。電波とログインの状態を確認してください。',
    )
    return false
  }
  try {
    localStorage.removeItem(localKey(id))
  } catch {}
  const result = await res.json().catch(() => ({}))
  if (result.purged === false) alert(`削除しました${STALE}`)
  say(`「${name}」を削除しました`)
  return true
}
