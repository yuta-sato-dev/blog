import { initWasm, Resvg } from '@resvg/resvg-wasm'
import wasm from '@resvg/resvg-wasm/index_bg.wasm'
import ja from './assets/ogp-ja.bin'
import latin from './assets/ogp-latin.bin'
import { SITE } from './site'

const FAMILY = 'Zen Kaku Gothic New'
const WIDTH = 1040

let ready: Promise<void> | undefined

// 半角はおよそ 0.6 文字ぶんとして数える
const measure = (text: string) =>
  [...text].reduce((w, ch) => w + (/[ -~｡-ﾟ]/.test(ch) ? 0.6 : 1), 0)

const segmenter = new Intl.Segmenter('ja', { granularity: 'word' })
const NO_LINE_START =
  /^[、。，．・：；？！）」』】〉》〕］｝ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ,.:;?!)\]}%]/
const NO_LINE_END = /[（「『【〈《〔［｛([{]$/

/** 単語の途中と、行頭・行末に置けない文字の前後では折り返さない */
export function wrap(text: string, max: number) {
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
    const parts = measure(chunk) > max ? [...chunk] : [chunk]
    for (const part of parts) {
      if (line && measure(line + part) > max) {
        lines.push(line.trim())
        line = part.trimStart()
      } else line += part
    }
  }
  if (line.trim()) lines.push(line.trim())
  return lines
}

function layout(title: string) {
  for (const size of [84, 72, 60, 50]) {
    const lines = wrap(title, WIDTH / size)
    if (lines.length * size * 1.35 <= 400) return { size, lines }
  }
  const lines = wrap(title, WIDTH / 50).slice(0, 5)
  lines[4] = `${[...lines[4]].slice(0, -1).join('')}…`
  return { size: 50, lines }
}

const escapeXml = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)

export async function renderOgp(title: string) {
  ready ??= initWasm(wasm)
  await ready
  const { size, lines } = layout(title)
  const text = lines
    .map(
      (line, i) =>
        `<text x="80" y="${80 + size + i * size * 1.35}" font-size="${size}">${escapeXml(line)}</text>`,
    )
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="${FAMILY}" font-weight="900" fill="#2e2d2c"><rect width="1200" height="630" fill="#b4cce3"/>${text}<text x="80" y="560" font-size="32">${SITE.name}</text></svg>`
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers: [new Uint8Array(ja), new Uint8Array(latin)],
      defaultFontFamily: FAMILY,
      loadSystemFonts: false,
    },
  })
  try {
    const image = resvg.render()
    const png = image.asPng()
    image.free()
    return png
  } finally {
    resvg.free()
  }
}

/** タイトルが変わると URL も変わるので、画像はずっとキャッシュできる。絵柄を変えたら版を上げる。 */
export async function ogpHash(title: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`v3\n${title}`),
  )
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
