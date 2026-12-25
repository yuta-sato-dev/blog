import { addCopyButtons } from './copy'
import { shrink } from './image'
import { imageWidth } from './image-width'
import { localKey } from './local'
import { removePost, STALE } from './remove'
import { loadMarkdown, refreshStale, render } from './render'
import { tagInput } from './tags'
import { composed, continueLists, replace } from './typing'

const $ = <T extends HTMLElement>(selector: string) => {
  const element = document.querySelector<T>(selector)
  if (!element) throw new Error(`${selector} がありません`)
  return element
}

const form = $<HTMLFormElement>('#editor')
const field = (name: string) =>
  $<HTMLInputElement | HTMLTextAreaElement>(`#editor [name="${name}"]`)
const title = field('title')
const tags = tagInput($('#tags'), $('#tags input'))
tags.set(JSON.parse(form.dataset.tags ?? '[]'))
const body = field('body') as HTMLTextAreaElement
const message = $<HTMLOutputElement>('#message')
const saveDraft = $<HTMLButtonElement>('#save-draft')
const publish = $<HTMLButtonElement>('#publish')
const unpublish = $<HTMLButtonElement>('#unpublish')
const remove = $<HTMLButtonElement>('#delete')
const view = $<HTMLAnchorElement>('#view')
const pickImage = $<HTMLButtonElement>('#pick-image')
const fileInput = $<HTMLInputElement>('#image')

type Status = 'draft' | 'published'
type Content = { title: string; tags: string[]; body: string }

let id = form.dataset.id
let status = form.dataset.status as Status
let updatedAt = form.dataset.updatedAt
// URL は最初に公開したときにサーバーが決め、その後は変わらない
let slug: string | null = form.dataset.slug ?? null

// ---- 画面の状態 ----

function refresh() {
  const live = status === 'published'
  const label = $('#status')
  label.textContent = id ? (live ? '公開中' : '下書き') : '新しい記事'
  label.classList.toggle('draft', !live)
  saveDraft.hidden = live
  publish.textContent = live ? '更新' : '公開'
  unpublish.hidden = !live
  remove.hidden = !id
  showUnsaved()
  view.hidden = !id
  view.textContent = live ? '公開ページを見る' : '仕上がりを見る'
  view.href = live ? `/posts/${slug}` : `/admin/preview/${id}`
}

const buttons = [saveDraft, publish, unpublish, remove]
async function busy(text: string, work: () => Promise<void>) {
  for (const b of buttons) b.disabled = true
  message.value = text
  try {
    await work()
  } catch (e) {
    console.error(e)
    message.value =
      '通信できませんでした。電波とログインの状態を確認してください。書いた内容はこの端末に残っています。'
  } finally {
    for (const b of buttons) b.disabled = false
  }
}

/** 画面の上に、選ぶまで残る確認を出す。内容が消える方（discard）は控えめに見せる */
function ask(
  text: string,
  {
    keep,
    discard,
    compare,
  }: { keep: string; discard: string; compare: boolean },
) {
  const notice = $('#notice')
  $('#notice p').textContent = text
  const keepButton = $<HTMLButtonElement>('#notice [data-choice="keep"]')
  const discardButton = $<HTMLButtonElement>('#notice [data-choice="discard"]')
  const link = $<HTMLAnchorElement>('#notice a')
  keepButton.textContent = keep
  discardButton.textContent = discard
  // 保存済みの内容が、別の端末で書いた内容にあたる
  link.href = `/admin/preview/${id}`
  link.hidden = !compare
  keepButton.classList.toggle('strong', !compare)
  notice.hidden = false
  notice.scrollIntoView({ block: 'center' })
  return new Promise<'keep' | 'discard'>((resolve) => {
    const choose = (answer: 'keep' | 'discard') => () => {
      notice.hidden = true
      resolve(answer)
    }
    keepButton.onclick = choose('keep')
    discardButton.onclick = choose('discard')
  })
}

// ---- 書きかけの自動保存（この端末のブラウザ内） ----

type Local = Content & { base: string | undefined }
const content = (): Content => ({
  title: title.value,
  tags: tags.get(),
  body: body.value,
})
const same = (a: Content, b: Content) =>
  a.title === b.title &&
  a.tags.join('\n') === b.tags.join('\n') &&
  a.body === b.body

let saved = content()
let timer: ReturnType<typeof setTimeout> | undefined
// 前回の書きかけをどうするか選ぶまでは、上書きしない
let paused = false

function storeLocal() {
  clearTimeout(timer)
  timer = undefined
  if (paused) return
  try {
    if (same(content(), saved)) localStorage.removeItem(localKey(id))
    else {
      const local: Local = { ...content(), base: updatedAt }
      localStorage.setItem(localKey(id), JSON.stringify(local))
    }
  } catch {
    message.value =
      'この端末に自動保存できません。こまめに下書きを保存してください。'
  }
}

/** 保存していない変更があるかを、いつも見えるところに出す */
function showUnsaved() {
  $('#unsaved').hidden = same(content(), saved)
}

form.addEventListener('input', () => {
  showUnsaved()
  timer ??= setTimeout(storeLocal, 3000)
})
// スマホではタブがいきなり閉じられるので、隠れた時点で保存する
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') storeLocal()
})
addEventListener('pagehide', storeLocal)

function readLocal(): Local | null {
  try {
    const local = JSON.parse(localStorage.getItem(localKey(id)) ?? 'null')
    // 以前はカンマ区切りの文字で保存していた
    if (typeof local?.tags === 'string')
      local.tags = local.tags
        .split(/[,、，]/)
        .flatMap((t: string) => t.trim() || [])
    return local
  } catch {
    return null
  }
}

async function offerRestore() {
  const local = readLocal()
  if (!local || same(local, saved)) return
  paused = true
  const updatedElsewhere = local.base !== updatedAt
  const answer = await ask(
    !updatedElsewhere
      ? '保存していない書きかけがこの端末にあります。'
      : '保存していない書きかけがこの端末にありますが、その後に別の端末で記事が更新されています。',
    {
      keep: '書きかけを開く',
      discard: '書きかけを捨てる',
      compare: updatedElsewhere,
    },
  )
  paused = false
  if (answer === 'keep') {
    title.value = local.title
    tags.set(local.tags)
    body.value = local.body
    // 元にした版を引き継ぐ。別の端末で更新されていれば、保存するときに警告が出る。
    updatedAt = local.base
    preview()
  }
  showUnsaved()
  storeLocal()
}

// ---- サーバーへの保存 ----

const send = (url: string, method: string, data?: unknown) =>
  fetch(url, {
    method,
    // ログインが切れると Access のログイン画面へ転送されるので、追わずに失敗にする
    redirect: 'error',
    headers: data === undefined ? {} : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  })

const doneText = (before: Status, after: Status) =>
  after === 'published'
    ? before === 'published'
      ? '更新しました'
      : '公開しました'
    : before === 'published'
      ? '下書きに戻しました'
      : '下書きを保存しました'

async function save(next: Status, force?: string): Promise<void> {
  if (!title.value.trim()) {
    message.value = 'タイトルを入力してください'
    title.focus()
    return
  }
  tags.commit()
  const sent = content()
  const isNew = !id
  const res = await send(
    isNew ? '/admin/api/posts' : `/admin/api/posts/${id}`,
    isNew ? 'POST' : 'PUT',
    {
      ...sent,
      ...(await render(sent, next)),
      status: next,
      expectedUpdatedAt: force ?? updatedAt,
    },
  )
  const result = await res.json().catch(() => ({}))

  if (res.ok) {
    const oldKey = localKey(id)
    const before = status
    id = String(result.id)
    status = result.status
    updatedAt = result.updatedAt
    slug = result.slug
    // 送信中に書き足した分は未保存として残す
    saved = sent
    localStorage.removeItem(oldKey)
    storeLocal()
    if (isNew) history.replaceState(null, '', `/admin/posts/${id}`)
    refresh()
    message.value = doneText(before, status) + (result.purged ? '' : STALE)
    refreshStale()
    return
  }
  if (result.error === 'conflict') {
    storeLocal()
    message.value = '保存していません'
    const answer = await ask(
      '別の端末で、この記事が更新されています。ここで書いた内容は、この端末に残っています。上書きすると、別の端末で書いた内容は消えます。',
      { keep: 'まだ保存しない', discard: '上書きして保存', compare: true },
    )
    if (answer === 'discard') return save(next, result.updatedAt)
    return
  }
  message.value =
    result.error === 'not_found'
      ? 'この記事は削除されています。内容をコピーして新しい記事に貼り付けてください。'
      : (result.message ??
        `保存できませんでした（${res.status}）。書いた内容はこの端末に残っています。`)
}

saveDraft.onclick = () => busy('保存しています…', () => save('draft'))
publish.onclick = () =>
  busy(status === 'published' ? '更新しています…' : '公開しています…', () =>
    save('published'),
  )
unpublish.onclick = () => busy('下書きに戻しています…', () => save('draft'))
remove.onclick = async () => {
  if (!id) return
  for (const b of buttons) b.disabled = true
  const done = await removePost(
    { id, title: title.value, live: status === 'published' },
    (text) => {
      message.value = text
    },
  )
  for (const b of buttons) b.disabled = false
  if (!done) return
  // 消した記事の書きかけを、画面を離れるときに残し直さない
  paused = true
  location.href = '/admin'
}
form.addEventListener('submit', (e) => e.preventDefault())
addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault()
    if (!publish.disabled)
      (status === 'published' ? publish : saveDraft).click()
  }
})

// ---- 書く / プレビュー ----

const tabs = [$<HTMLButtonElement>('#tab-write'), $('#tab-preview')]
const panels = [$('#panel-write'), $('#panel-preview')]

// 広い画面では、書く欄と仕上がりを横に並べる
const wide = matchMedia('(min-width: 64rem)')
let selected = 0
let shown: string | undefined
let previewTimer: ReturnType<typeof setTimeout> | undefined

function layout() {
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === selected))
    tab.tabIndex = i === selected ? 0 : -1
    panels[i].hidden = !wide.matches && i !== selected
  })
  preview()
}

function select(index: number) {
  selected = index
  layout()
}

async function preview() {
  const panel = panels[1]
  if (panel.hidden || shown === body.value) return
  if (shown === undefined) panel.textContent = '変換しています…'
  try {
    const { renderMarkdown } = await loadMarkdown()
    const source = body.value
    // Markdown の中の HTML はエスケープされる
    panel.innerHTML =
      renderMarkdown(source) || '<p class="empty">本文はまだありません。</p>'
    addCopyButtons(panel)
    shown = source
  } catch {
    shown = undefined
    panel.textContent =
      'プレビューを表示できませんでした。電波の状態を確認してから、もう一度開いてください。'
  }
}

body.addEventListener('input', () => {
  clearTimeout(previewTimer)
  previewTimer = setTimeout(preview, 250)
})
// 横に並べたときは、書いているあたりの仕上がりが見えるように合わせて動かす
body.addEventListener('scroll', () => {
  if (!wide.matches) return
  const room = body.scrollHeight - body.clientHeight
  const panel = panels[1]
  if (room > 0)
    panel.scrollTop =
      (body.scrollTop / room) * (panel.scrollHeight - panel.clientHeight)
})
wide.addEventListener('change', layout)
tabs.forEach((tab, i) => {
  tab.onclick = () => select(i)
  tab.onkeydown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    tabs[1 - i].focus()
    select(1 - i)
  }
})

// ---- 画像 ----

// 送信を待つ間も書き続けられるように、画像を入れる場所を覚えておく
const spots = new Set<{ at: number }>()
let before = body.value
body.addEventListener('input', () => {
  const now = body.value
  if (spots.size > 0) {
    let same = 0
    while (same < before.length && before[same] === now[same]) same++
    for (const spot of spots)
      if (same < spot.at)
        spot.at = Math.max(same, spot.at + now.length - before.length)
  }
  before = now
})

// まだ本文に触れていなければ、画像は終わりに足す
let touched = false
body.addEventListener('focus', () => {
  touched = true
})

async function addImages(files: Iterable<File>) {
  const images = [...files].filter((file) => file.type.startsWith('image/'))
  if (images.length === 0) return
  before = body.value
  const spot = { at: touched ? body.selectionEnd : before.length }
  spots.add(spot)
  message.value = '画像を送信しています…'
  const failed: string[] = []
  for (const file of images) {
    try {
      const { blob, width, height } = await shrink(file)
      const res = await fetch(`/admin/api/images?w=${width}&h=${height}`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': blob.type },
        body: blob,
      })
      if (!res.ok) throw new Error(String(res.status))
      const { url } = await res.json()
      await composed()
      const { at } = spot
      const text = `![](${url})\n`
      replace(body, at, at, text)
      // 同じ場所で待っている画像は、この画像の後ろに入れる
      for (const s of spots) if (s.at === at) s.at += text.length
    } catch (e) {
      console.error(e)
      failed.push(`「${file.name}」`)
    }
  }
  spots.delete(spot)
  message.value = failed.length
    ? `画像${failed.join('')}を追加できませんでした`
    : '画像を追加しました'
}

continueLists(body)
imageWidth(body, $('#image-width'), $('#image-width input'))

// 本文からカーソルを外さない
pickImage.addEventListener('mousedown', (e) => e.preventDefault())
pickImage.onclick = () => fileInput.click()
fileInput.onchange = async () => {
  await addImages([...(fileInput.files ?? [])])
  fileInput.value = ''
}
body.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])]
  if (files.length === 0) return
  e.preventDefault()
  addImages(files)
})
body.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
})
body.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files ?? [])]
  if (files.length === 0) return
  e.preventDefault()
  addImages(files)
})

refresh()
layout()
offerRestore()
// 先に読み込んでおき、電波が切れてもプレビューを出せるようにする
loadMarkdown().catch(() => {})
refreshStale()
