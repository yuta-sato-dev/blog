const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
const NO_LINE_START =
  /^[、。，．・：；？！）」』】〉》〕］｝ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ,.:;?!)\]}%]/
const NO_LINE_END = /[（「『【〈《〔［｛([{]$/

/** 単語の途中と、行頭・行末に置けない文字の前後では折り返さない */
export function wrap(text: string, max: number, width: (s: string) => number) {
  const chunks: string[] = []
  for (const { segment } of segmenter.segment(text)) {
    const last = chunks.at(-1)
    if (
      last !== undefined &&
      (NO_LINE_START.test(segment) || NO_LINE_END.test(last))
    )
      chunks[chunks.length - 1] += segment
    else chunks.push(segment)
  }
  const lines: string[] = []
  let line = ''
  for (const chunk of chunks) {
    // 1 行に収まらない長い単語は文字で切る
    const parts = width(chunk) > max ? [...chunk] : [chunk]
    for (const part of parts) {
      if (line && width(line + part) > max) {
        lines.push(line.trim())
        line = part.trimStart()
      } else line += part
    }
  }
  if (line.trim()) lines.push(line.trim())
  return lines
}
