const LABEL = 'コピー'

/** コードの枠に「コピー」ボタンを付ける。JavaScript が動かないときは何も出ない */
export function addCopyButtons(root: ParentNode) {
  for (const box of root.querySelectorAll('.code')) {
    const code = box.querySelector('code')
    if (!code || box.querySelector('.copy')) continue
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'copy'
    button.textContent = LABEL
    // 押した結果を読み上げにも伝える
    button.ariaLive = 'polite'
    let timer: ReturnType<typeof setTimeout> | undefined
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(code.textContent ?? '')
        button.textContent = 'コピーしました'
      } catch {
        // 許可されていないときは、自分でコピーできるように選んでおく
        getSelection()?.selectAllChildren(code)
        button.textContent = '選択しました'
      }
      clearTimeout(timer)
      timer = setTimeout(() => {
        button.textContent = LABEL
      }, 2000)
    })
    box.append(button)
  }
}
