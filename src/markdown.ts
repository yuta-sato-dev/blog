import MarkdownIt from 'markdown-it'
import { createHighlighterCoreSync } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import css from 'shiki/langs/css.mjs'
import diff from 'shiki/langs/diff.mjs'
import docker from 'shiki/langs/docker.mjs'
import go from 'shiki/langs/go.mjs'
import html from 'shiki/langs/html.mjs'
import json from 'shiki/langs/json.mjs'
import markdown from 'shiki/langs/markdown.mjs'
import python from 'shiki/langs/python.mjs'
import rust from 'shiki/langs/rust.mjs'
import shell from 'shiki/langs/shellscript.mjs'
import sql from 'shiki/langs/sql.mjs'
import toml from 'shiki/langs/toml.mjs'
import tsx from 'shiki/langs/tsx.mjs'
import typescript from 'shiki/langs/typescript.mjs'
import yaml from 'shiki/langs/yaml.mjs'
import theme from 'shiki/themes/github-dark-default.mjs'

let highlighter: ReturnType<typeof createHighlighterCoreSync> | undefined

const getHighlighter = () => {
  highlighter ??= createHighlighterCoreSync({
    engine: createJavaScriptRegexEngine({ forgiving: true }),
    themes: [theme],
    langs: [
      typescript,
      tsx,
      html, // JavaScript を含む
      css,
      json,
      shell,
      python,
      sql,
      yaml,
      toml,
      markdown,
      diff,
      go,
      rust,
      docker,
    ],
    langAlias: { jsx: 'tsx', jsonc: 'json' },
  })
  return highlighter
}

const highlight = (code: string, lang: string) => {
  const shiki = getHighlighter()
  const known =
    ['jsx', 'jsonc'].includes(lang) || shiki.getLoadedLanguages().includes(lang)
  return shiki.codeToHtml(code.replace(/\n$/, ''), {
    lang: known ? lang : 'text',
    themes: { code: 'github-dark-default' },
    defaultColor: false,
  })
}

// HTML の直書きは許さない（html: false）
const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  highlight: (code, lang) => highlight(code, lang.toLowerCase()),
})
// 「example.com」のような文字だけではリンクにしない
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false })

type Token = ReturnType<typeof md.parse>[number]

const plain = (token: Token) =>
  (token.children ?? [])
    .map((t) =>
      t.type === 'softbreak' || t.type === 'hardbreak'
        ? ' '
        : t.type === 'image'
          ? ''
          : t.content,
    )
    .join('')

// 記事タイトルが h1 なので本文の # は h2 にし、見出しに id を付ける
md.core.ruler.push('headings', (state) => {
  const used = new Map<string, number>()
  state.tokens.forEach((token, i) => {
    if (token.type !== 'heading_open' && token.type !== 'heading_close') return
    if (token.tag === 'h1') token.tag = 'h2'
    if (token.type === 'heading_close') return
    const base =
      plain(state.tokens[i + 1])
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '-') || 'section'
    const n = (used.get(base) ?? 0) + 1
    used.set(base, n)
    token.attrSet('id', n === 1 ? base : `${base}-${n}`)
  })
})

md.renderer.rules.table_open = () =>
  '<div class="table" tabindex="0" role="region" aria-label="表"><table>'
md.renderer.rules.table_close = () => '</table></div>'

/** コピーのボタンを置けるように、コードを枠で包む */
const codeBox = (html: string, lang = '') =>
  `<div class="code"${lang && ` data-lang="${md.utils.escapeHtml(lang)}"`}>${html}</div>`

const { fence, code_block } = md.renderer.rules
md.renderer.rules.fence = (tokens, i, ...rest) =>
  codeBox(
    fence?.(tokens, i, ...rest) ?? '',
    tokens[i].info.trim().split(/\s+/)[0],
  )
md.renderer.rules.code_block = (...args) => codeBox(code_block?.(...args) ?? '')

/** 「![説明|300](URL)」の 300（px）を読み取り、説明からは取り除く */
const imageWidth = (token: Token) => {
  const last = token.children?.at(-1)
  const match = last && /\|\s*([1-9]\d{0,3})\s*$/.exec(last.content)
  if (!match) return null
  last.content = last.content.slice(0, match.index)
  return Number(match[1])
}

const image = md.renderer.rules.image
md.renderer.rules.image = (tokens, i, options, env, self) => {
  const token = tokens[i]
  token.attrSet('loading', 'lazy')
  token.attrSet('decoding', 'async')
  // 管理画面から上げた画像は名前に大きさが入っている（…-1600x900.webp）
  const size = /-(\d+)x(\d+)\.\w+$/.exec(String(token.attrGet('src')))
  const width = imageWidth(token)
  if (width) {
    token.attrSet('width', String(width))
    if (size)
      token.attrSet(
        'height',
        String(Math.max(1, Math.round((width * +size[2]) / +size[1]))),
      )
  } else if (size) {
    token.attrSet('width', size[1])
    token.attrSet('height', size[2])
  }
  return image
    ? image(tokens, i, options, env, self)
    : self.renderToken(tokens, i, options)
}

export const renderMarkdown = (source: string) => md.render(source)

/** 最初の段落。見出し・箇条書き・表から始まる本文では、その後の段落を使う */
export function firstParagraph(source: string) {
  const tokens = md.parse(source, {})
  const at = tokens.findIndex((t) => t.type === 'paragraph_open' && !t.level)
  return at < 0 ? '' : shorten(plain(tokens[at + 1]), 120)
}

const shorten = (text: string, max: number) => {
  const chars = [...text.replace(/\s+/g, ' ').trim()]
  return chars.length > max
    ? `${chars.slice(0, max - 1).join('')}…`
    : chars.join('')
}

/** 本文の書き出しを、一覧や検索結果向けの短い文にする */
export function excerpt(source: string, max = 120) {
  const tokens = md.parse(source, {})
  const text = tokens
    .filter(
      (t, i) => t.type === 'inline' && tokens[i - 1]?.type !== 'heading_open',
    )
    .map(plain)
    .join(' ')
  return shorten(text, max)
}
