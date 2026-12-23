/** スペースを打つたびに、書いた文字がラベルに変わるタグの入力欄 */
export function tagInput(box: HTMLElement, input: HTMLInputElement) {
  let labels: string[] = []
  const list = document.createElement('ul')
  list.className = 'tag-labels'
  box.prepend(list)

  // \s は全角スペースも含む
  const words = (text: string) => text.split(/\s+/).filter(Boolean)
  const changed = () =>
    input.dispatchEvent(new Event('input', { bubbles: true }))

  function render() {
    list.replaceChildren(
      ...labels.map((label) => {
        const item = document.createElement('li')
        item.className = 'badge'
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.textContent = '×'
        remove.setAttribute('aria-label', `タグ「${label}」を外す`)
        remove.onclick = () => {
          labels = labels.filter((l) => l !== label)
          render()
          input.focus()
          changed()
        }
        item.append(label, remove)
        return item
      }),
    )
  }

  function add(added: string[]) {
    labels = [...new Set([...labels, ...added])]
    render()
  }

  /** 最後のスペースより前をラベルにする。後ろはまだ書いている途中 */
  function split() {
    if (!/\s/.test(input.value)) return
    const at = input.value.search(/\S*$/)
    const done = words(input.value.slice(0, at))
    input.value = input.value.slice(at)
    if (done.length > 0) add(done)
  }

  /** 書きかけの文字もラベルにする */
  function commit() {
    const rest = words(input.value)
    input.value = ''
    if (rest.length > 0) add(rest)
  }

  // かな漢字変換のスペースでは区切らない
  input.addEventListener('input', (e) => {
    if (!(e as InputEvent).isComposing) split()
  })
  input.addEventListener('compositionend', split)
  input.addEventListener('blur', commit)
  input.addEventListener('keydown', (e) => {
    // Safari は変換を確定する Enter で isComposing が false になる
    if (e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    } else if (e.key === 'Backspace' && input.value === '' && labels.length) {
      // 直前のラベルを文字に戻して、書き直せるようにする
      e.preventDefault()
      input.value = labels[labels.length - 1]
      labels = labels.slice(0, -1)
      render()
      changed()
    }
  })
  box.addEventListener('click', (e) => {
    if (e.target === box || e.target === list) input.focus()
  })

  return {
    get: () => [...new Set([...labels, ...words(input.value)])],
    set(next: string[]) {
      labels = next
      input.value = ''
      render()
    },
    commit,
  }
}
