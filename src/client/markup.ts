/** 本文の from から to までを text に置き換え、select の範囲を選ぶ */
export type Edit = {
  from: number
  to: number
  text: string
  select: [number, number]
}

const lineStart = (text: string, at: number) =>
  text.lastIndexOf('\n', at - 1) + 1
const lineEnd = (text: string, at: number) => {
  const end = text.indexOf('\n', at)
  return end < 0 ? text.length : end
}

/** at より前で始まったコードの枠が、まだ閉じていないか */
const inCode = (text: string, at: number) =>
  (text.slice(0, at).match(/^\s*```/gm)?.length ?? 0) % 2 === 1

const ITEM = /^(\s*)(?:([-*+])|(\d+)([.)]))( +)(\[[ xX]\] +)?/
const QUOTE = /^(\s*)> ?/

/** 箇条書きや引用の途中で改行したときに、次の行の記号を足す。空の項目なら記号を消して終わる */
export function newLine(text: string, at: number): Edit | null {
  const start = lineStart(text, at)
  const line = text.slice(start, at)
  const item = ITEM.exec(line)
  const mark = item ?? QUOTE.exec(line)
  if (!mark || inCode(text, start)) return null
  if (line === mark[0]) {
    if (lineEnd(text, at) !== at) return null
    // 空行を挟まないと、続く文章が前の項目に含まれてしまう
    return { from: start, to: at, text: '\n', select: [start + 1, start + 1] }
  }
  let next = mark[0]
  if (item) {
    const [, indent, bullet, number, dot, space, check] = item
    next = `${indent}${bullet ?? `${Number(number) + 1}${dot}`}${space}${check ? '[ ] ' : ''}`
  }
  const end = at + 1 + next.length
  return { from: at, to: at, text: `\n${next}`, select: [end, end] }
}
