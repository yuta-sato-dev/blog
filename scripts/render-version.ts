import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'

const ID = 'virtual:render-version'
const OGP = ['src/client/ogp.ts', 'src/client/wrap.ts', 'src/site.ts']
const RENDER = ['src/client/markdown.ts', 'src/client/render.ts', ...OGP]
const PACKAGES = ['markdown-it', 'shiki']

const require = createRequire(import.meta.url)
const installed = (name: string) => {
  const root = require.resolve
    .paths(name)
    ?.map((dir) => join(dir, name, 'package.json'))
    .find((path) => {
      try {
        return readFileSync(path)
      } catch {
        return false
      }
    })
  if (!root) throw new Error(`${name} が見つかりません`)
  return JSON.parse(readFileSync(root, 'utf8')).version as string
}

const digest = (parts: string[]) =>
  createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 16)

/**
 * 変換に関わるコードとライブラリの版から、変換の版を自動で決める。
 * 変わると、管理画面が保存済みの記事を裏で変換し直す。
 */
export function renderVersion(): Plugin {
  const read = (files: string[]) =>
    files.map((file) => readFileSync(resolve(file), 'utf8'))
  return {
    name: 'render-version',
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load(id) {
      if (id !== `\0${ID}`) return
      for (const file of RENDER) this.addWatchFile(resolve(file))
      const render = digest([...read(RENDER), ...PACKAGES.map(installed)])
      return `export const renderVersion = '${render}'
export const ogpVersion = '${digest(read(OGP))}'`
    },
  }
}
