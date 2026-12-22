/// <reference types="vite/client" />

declare module 'virtual:render-version' {
  /** Markdown の変換に関わるコードから決まる版 */
  export const renderVersion: string
  /** OGP 画像の絵柄に関わるコードから決まる版 */
  export const ogpVersion: string
}
