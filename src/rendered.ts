// サーバーと管理画面の両方で使う型
export type Status = 'draft' | 'published'

/** 管理画面が title と body から作る、表示用の内容 */
export type Rendered = {
  html: string
  summary: string
  lead: string
  ogp: string | null
  version: string
}
