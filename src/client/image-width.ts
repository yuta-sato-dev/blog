import { replace } from './typing'

const IMAGE = /!\[([^\]\n]*)\]\([^)\n]+\)/g
const WIDTH = /\|\s*(\d*)\s*$/

/** 本文のカーソルがある画像の幅を、「![説明|300](URL)」の形で書き換える欄 */
export function imageWidth(
  body: HTMLTextAreaElement,
  box: HTMLElement,
  input: HTMLInputElement,
) {
  /** カーソルのある画像。空行にいるときは、すぐ上の行の最後の画像（追加した直後のため） */
  function current() {
    const text = body.value
    const at = body.selectionStart
    const images = [...text.matchAll(IMAGE)]
    const inside = images.find(
      (m) => m.index <= at && at <= m.index + m[0].length,
    )
    if (inside) return inside
    const onEmptyLine =
      (at === 0 || text[at - 1] === '\n') &&
      (at === text.length || text[at] === '\n')
    if (!onEmptyLine) return undefined
    return images.findLast((m) => m.index + m[0].length === at - 1)
  }

  function refresh() {
    const image = current()
    box.hidden = !image
    // 入力している途中の数字は書き換えない
    if (image && document.activeElement !== input)
      input.value = WIDTH.exec(image[1])?.[1] ?? ''
  }

  input.addEventListener('input', (e) => {
    // 取り消しは本文にも別に効くので、ここで書き戻すと取り消せなくなる
    if (e instanceof InputEvent && e.inputType.startsWith('history')) return
    const image = current()
    if (!image || !input.validity.valid) return
    const start = image.index + '!['.length
    const alt = image[1].replace(WIDTH, '')
    replace(
      body,
      start,
      start + image[1].length,
      input.value ? `${alt}|${Number(input.value)}` : alt,
    )
  })
  input.addEventListener('blur', refresh)
  body.addEventListener('input', refresh)
  document.addEventListener('selectionchange', refresh)
  // 古いブラウザは、入力欄の中のカーソル移動で selectionchange を出さない
  for (const type of ['keyup', 'click', 'focus'])
    body.addEventListener(type, refresh)
}
