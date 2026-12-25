/** 書きかけをこの端末に残すときの名前。一覧と編集画面で同じものを使う */
export const localKey = (id: string | undefined) => `blog:editor:${id ?? 'new'}`

export const hasLocal = (id: string | undefined) => {
  try {
    return localStorage.getItem(localKey(id)) !== null
  } catch {
    return false
  }
}
