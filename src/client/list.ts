import { hasLocal } from './local'
import { removePost } from './remove'
import { refreshStale } from './render'

const message = document.querySelector<HTMLOutputElement>('#message')
const say = (text: string) => {
  if (message) message.value = text
}

/** 編集画面を離れても、この端末に残っている書きかけを見つけられるようにする */
function showLocal() {
  for (const row of document.querySelectorAll<HTMLElement>('.rows > li')) {
    const mark = row.querySelector<HTMLElement>('.unsaved')
    if (mark) mark.hidden = !hasLocal(row.dataset.id)
  }
  const create = document.querySelector('#new-post')
  if (create)
    create.textContent = hasLocal(undefined) ? '書きかけの続き' : '記事を書く'
}

for (const button of document.querySelectorAll<HTMLButtonElement>(
  '.rows .danger',
)) {
  const row = button.closest('li')
  if (!row) continue
  button.onclick = async () => {
    button.disabled = true
    const done = await removePost(
      {
        id: row.dataset.id ?? '',
        title: row.dataset.title ?? '',
        live: row.dataset.status === 'published',
      },
      say,
    )
    button.disabled = false
    if (!done) return
    row.remove()
    document.querySelector<HTMLElement>('#new-post')?.focus()
    if (!document.querySelector('.rows > li')) location.reload()
  }
}

showLocal()
// ブラウザの「戻る」で開くと、前の画面がそのまま出ることがある
addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
refreshStale()
