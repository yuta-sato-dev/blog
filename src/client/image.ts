const MAX_WIDTH = 1600

const toBlob = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, type === 'image/webp' ? 0.82 : 0.85),
  )

/**
 * 横幅 1600px 以下に縮めて描き直す。描き直すので位置情報などのメタデータは残らない。
 * WebP を書き出せないブラウザ（Safari）では JPEG にする。
 */
export async function shrink(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_WIDTH / bitmap.width)
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas を使えません')
  context.drawImage(bitmap, 0, 0, width, height)

  let blob = await toBlob(canvas, 'image/webp')
  if (blob?.type !== 'image/webp') {
    // JPEG は透明を扱えないので、背景を白で埋める
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    blob = await toBlob(canvas, 'image/jpeg')
  }
  bitmap.close()
  if (!blob) throw new Error('画像を変換できません')
  return { blob, width, height }
}
