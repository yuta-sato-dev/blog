export const SITE = {
  url: 'https://yuta-sato-dev.com',
  name: 'yuta-sato-dev',
  description: 'Yuta Sato の技術ブログ',
  /** トップページのブログ名の下に出す自己紹介。空なら出さない */
  intro: '',
}

const JST = 9 * 60 * 60 * 1000

/** 日本時間の日付（例: 2026-12-15） */
export const jstDate = (iso: string) =>
  new Date(Date.parse(iso) + JST).toISOString().slice(0, 10)

/** 日本時間の日付（例: 2026年12月15日） */
export const jstLabel = (iso: string) => {
  const [y, m, d] = jstDate(iso).split('-').map(Number)
  return `${y}年${m}月${d}日`
}

export const postPath = (slug: string) => `/posts/${slug}`
export const tagPath = (tag: string) => `/tags/${encodeURIComponent(tag)}`

/** 空白をまとめ、長ければ「…」で切る */
export const shorten = (text: string, max: number) => {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > max
    ? `${chars.slice(0, max - 1).join('')}…`
    : chars.join('')
}
