import { ogpVersion } from 'virtual:render-version'
import { SITE } from '../site'
import { hash } from './hash'
import { wrap } from './wrap'

const FONT = '"Zen Kaku Gothic New", sans-serif'
const WIDTH = 1040

function layout(context: CanvasRenderingContext2D, title: string) {
  const at = (size: number) => {
    context.font = `700 ${size}px ${FONT}`
    return wrap(title, WIDTH, (s) => context.measureText(s).width)
  }
  for (const size of [84, 72, 60, 50]) {
    const lines = at(size)
    if (lines.length * size * 1.35 <= 400) return { size, lines }
  }
  const lines = at(50).slice(0, 5)
  lines[4] = `${[...lines[4]].slice(0, -1).join('')}…`
  return { size: 50, lines }
}

async function draw(title: string) {
  // 見出しのフォントは文字の範囲ごとに分かれているので、使う分を先に読み込む
  await document.fonts.load(`700 84px ${FONT}`, title + SITE.name)
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas を使えません')
  context.fillStyle = '#b4cce3'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#2e2d2c'
  const { size, lines } = layout(context, title)
  lines.forEach((line, i) => {
    context.fillText(line, 80, 80 + size + i * size * 1.35)
  })
  context.font = `700 32px ${FONT}`
  context.fillText(SITE.name, 80, 560)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  )
  if (!blob) throw new Error('OGP 画像を作れません')
  return blob
}

/** タイトルに合う OGP 画像を、まだなければ作って置き、ファイル名を返す */
export async function ensureOgp(title: string) {
  // タイトルか絵柄が変わると名前も変わるので、画像はずっとキャッシュできる
  const name = `${hash(`${ogpVersion}\n${title}`)}.png`
  const found = await fetch(`/ogp/${name}`, { method: 'HEAD' })
  if (found.ok) return name
  const res = await fetch(`/admin/api/ogp/${name}`, {
    method: 'PUT',
    redirect: 'error',
    headers: { 'Content-Type': 'image/png' },
    body: await draw(title),
  })
  if (!res.ok) throw new Error(`OGP 画像を保存できません（${res.status}）`)
  return name
}
