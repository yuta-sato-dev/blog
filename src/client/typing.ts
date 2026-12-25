import { type Edit, newLine } from './markup'

/** 取り消し（⌘Z / Ctrl+Z）で戻せるように、キーで打ったのと同じ形で書き換える */
function apply(body: HTMLTextAreaElement, { from, to, text, select }: Edit) {
  body.focus({ preventScroll: true })
  body.setSelectionRange(from, to)
  // 本文が隠れているとカーソルを移せない。そのまま打つと別の欄に入ってしまう
  const typed =
    document.activeElement === body &&
    (text
      ? document.execCommand('insertText', false, text)
      : from === to || document.execCommand('delete'))
  if (!typed) {
    body.setRangeText(text, from, to, 'end')
    body.dispatchEvent(new Event('input', { bubbles: true }))
  }
  body.setSelectionRange(...select)
}

/** 書いている場所とスクロールを動かさずに、本文の一部を書き換える */
export function replace(
  body: HTMLTextAreaElement,
  from: number,
  to: number,
  text: string,
) {
  const active = document.activeElement
  const { scrollTop } = body
  const { scrollX, scrollY } = window
  const move = (at: number) =>
    at >= to ? at + text.length - (to - from) : Math.min(at, from + text.length)
  apply(body, {
    from,
    to,
    text,
    select: [move(body.selectionStart), move(body.selectionEnd)],
  })
  if (active instanceof HTMLElement && active !== body) {
    if (active === document.body) body.blur()
    else active.focus({ preventScroll: true })
  }
  body.scrollTop = scrollTop
  scrollTo(scrollX, scrollY)
}

let composing = false
document.addEventListener('compositionstart', () => {
  composing = true
})
document.addEventListener('compositionend', () => {
  composing = false
})

/** 日本語の変換中に本文を書き換えると変換が壊れるので、確定するまで待つ */
export async function composed() {
  while (composing) await new Promise((resolve) => setTimeout(resolve, 100))
}

/** 箇条書きや引用の途中で改行したら、次の行にも記号を付ける */
export function continueLists(body: HTMLTextAreaElement) {
  body.addEventListener('keydown', (e) => {
    // 変換を確定する Enter では何もしない（Safari は keyCode 229 で見分ける）
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
    if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    if (body.selectionStart !== body.selectionEnd) return
    const edit = newLine(body.value, body.selectionStart)
    if (!edit) return
    e.preventDefault()
    apply(body, edit)
  })
}
