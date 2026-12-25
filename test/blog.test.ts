import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newLine } from '../src/client/markup'
import { wrap } from '../src/client/wrap'
import {
  admin,
  create,
  input,
  mockCerts,
  mockPurge,
  request,
  type Saved,
  token,
} from './helpers'

let purge: ReturnType<typeof mockPurge>
beforeEach(() => {
  mockCerts()
  purge = mockPurge()
})

// 記事の URL は公開した日で決まるので、日付を固定する
const TODAY = '2026-12-16'
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T16:00:00Z')) // 日本では 16 日
})
afterEach(() => {
  vi.useRealTimers()
})

const update = (post: Saved, over: Record<string, unknown> = {}) =>
  admin(`/api/posts/${post.id}`, 'PUT', {
    ...input(over),
    expectedUpdatedAt: post.updatedAt,
  })

describe('管理画面の保護', () => {
  const status = async (jwt?: string) =>
    (
      await request('/admin', {
        headers: jwt ? { 'Cf-Access-Jwt-Assertion': jwt } : {},
      })
    ).status

  it('正しい JWT だけを通す', async () => {
    const past = Math.floor(Date.now() / 1000) - 60
    expect(await status(await token())).toBe(200)
    expect(await status()).toBe(403)
    expect(await status('a.b.c')).toBe(403)
    expect(await status(await token({ aud: ['other'] }))).toBe(403)
    expect(await status(await token({ iss: 'https://evil.example' }))).toBe(403)
    expect(await status(await token({ exp: past }))).toBe(403)
    expect(await status(await token({ exp: undefined }))).toBe(403)
    expect(await status(await token({ nbf: undefined }))).toBe(403)
    expect(await status(await token({ nbf: past + 600 }))).toBe(403)
  })

  it('署名を書き換えた JWT を断る', async () => {
    const [head, , signature] = (await token()).split('.')
    const [, payload] = (await token({ email: 'x' })).split('.')
    expect(await status(`${head}.${payload}.${signature}`)).toBe(403)
  })

  it('API も JWT なしでは使えない', async () => {
    const res = await request('/admin/api/posts', {
      method: 'POST',
      headers: { Origin: 'https://yuta-sato-dev.com' },
      body: JSON.stringify(input()),
    })
    expect(res.status).toBe(403)
  })

  it('別のサイトからの書き込みを断る', async () => {
    const res = await admin('/api/posts', 'POST', input(), {
      Origin: 'https://evil.example',
    })
    expect(res.status).toBe(403)
  })

  it('キャッシュさせず、検索結果にも出さない', async () => {
    for (const res of [await admin(''), await request('/admin')]) {
      expect(res.headers.get('Cache-Control')).toBe('no-store')
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex')
    }
  })
})

describe('保存と公開', () => {
  it('公開した記事を表示する', async () => {
    await create()
    const res = await request(`/posts/${TODAY}`)
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<h2 id="見出し">見出し</h2>')
    expect(html).toContain('og:image')
    expect(html).not.toContain('noindex')
    expect(res.headers.get('Cache-Tag')).toMatch(/^post-\d+$/)
  })

  it('下書きは管理画面のプレビューでだけ見える', async () => {
    const { id, slug } = await create({ status: 'draft' })
    expect(slug).toBeNull()
    for (const path of ['/', '/feed.xml', '/sitemap.xml', '/tags'])
      expect(await (await request(path)).text()).not.toMatch(
        /<h[12][^>]*>(<a[^>]*>)?最初の記事|posts\/|>Hono/,
      )
    expect((await request('/tags/Hono')).status).toBe(404)
    const preview = await admin(`/preview/${id}`)
    expect(await preview.text()).toContain('最初の記事')
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
  })

  it('使えない入力を断る', async () => {
    const status = async (over: object) =>
      (await admin('/api/posts', 'POST', input(over as never))).status
    expect(await status({ title: ' ' })).toBe(400)
    expect(await status({ tags: ['a/b'] })).toBe(400)
    expect(await status({ ogp: '../x.png' })).toBe(400)
    expect(await status({ version: '' })).toBe(400)
    // D1 の 1 行に入らない長さ
    expect(await status({ html: 'あ'.repeat(700_000) })).toBe(400)
  })

  it('別の端末で更新されていたら何も書き換えない', async () => {
    const first = await create()
    const put = (over: object, expectedUpdatedAt: string) =>
      admin(`/api/posts/${first.id}`, 'PUT', {
        ...input(over as never),
        expectedUpdatedAt,
      })
    const second = await (
      await put({ title: '二度目' }, first.updatedAt)
    ).json<Saved>()
    const stale = await put({ title: '古い' }, first.updatedAt)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({
      error: 'conflict',
      updatedAt: second.updatedAt,
    })
    expect(await (await request(`/posts/${TODAY}`)).text()).toContain('二度目')
    // 上書きを選んだとき
    expect((await put({ title: '上書き' }, second.updatedAt)).status).toBe(200)
  })
})

describe('URL', () => {
  it('下書きを書いた日ではなく、最初に公開した日で決め、その後は変えない', async () => {
    const draft = await create({ status: 'draft' })
    vi.setSystemTime(new Date('2026-12-30T03:00:00Z'))
    const live = await (await update(draft)).json<Saved>()
    expect(live.slug).toBe('2026-12-30')

    vi.setSystemTime(new Date('2027-01-05T03:00:00Z'))
    const back = await (await update(live, { status: 'draft' })).json<Saved>()
    expect((await request('/posts/2026-12-30')).status).toBe(404)
    const again = await (
      await update(back, { title: '直した題' })
    ).json<Saved>()
    expect(again.slug).toBe('2026-12-30')
    expect(await (await request('/posts/2026-12-30')).text()).toContain(
      'datetime="2026-12-30"',
    )
  })

  it('同じ日の 2 本目からは番号を付け、削除した番号は使い回さない', async () => {
    const slugs = []
    for (let i = 0; i < 11; i++) slugs.push((await create()).slug)
    expect(slugs.slice(0, 3)).toEqual([TODAY, `${TODAY}-2`, `${TODAY}-3`])
    expect(slugs[10]).toBe(`${TODAY}-11`)

    const last = await create()
    await admin(`/api/posts/${last.id}`, 'DELETE')
    expect((await create()).slug).toBe(`${TODAY}-13`)
    expect((await request(`/posts/${TODAY}-12`)).status).toBe(410)
  })

  it('1 本目を消しても、その URL を別の記事に使わない', async () => {
    const post = await create()
    expect((await admin(`/api/posts/${post.id}`, 'DELETE')).status).toBe(200)
    expect((await create()).slug).toBe(`${TODAY}-2`)
    expect((await request(`/posts/${TODAY}`)).status).toBe(410)
  })

  it('同時に公開しても、別々の URL になる', async () => {
    const posts = await Promise.all([create(), create(), create()])
    expect(new Set(posts.map(({ slug }) => slug)).size).toBe(3)
  })
})

describe('変換し直し', () => {
  const stale = async (version: string, after = 0) =>
    (
      await (
        await admin(`/api/stale?version=${version}&after=${after}`)
      ).json<{ post: { id: number; updatedAt: string } | null }>()
    ).post
  const put = (id: number, expectedUpdatedAt: string) =>
    admin(`/api/posts/${id}/rendered`, 'PUT', {
      html: '<p>新しい変換</p>',
      summary: '',
      lead: '',
      ogp: null,
      version: 'v2',
      expectedUpdatedAt,
    })

  it('版が古い記事だけを順に返し、更新日時を変えずに差し替える', async () => {
    const a = await create()
    const b = await create({ status: 'draft' })
    expect(await stale('v1')).toBeNull()
    expect((await stale('v2'))?.id).toBe(a.id)
    expect((await stale('v2', a.id))?.id).toBe(b.id)

    purge.mockClear()
    expect((await put(a.id, a.updatedAt)).status).toBe(200)
    expect(purge.mock.calls[0][0].tags).toContain(`post-${a.id}`)
    expect(await (await request(`/posts/${TODAY}`)).text()).toContain(
      '新しい変換',
    )
    expect((await stale('v2'))?.id).toBe(b.id)
    // 編集中の画面から、そのまま保存できる
    expect((await update(a)).status).toBe(200)
  })

  it('その間に保存された記事は上書きしない', async () => {
    const post = await create()
    vi.setSystemTime(new Date('2026-12-16T01:00:00Z'))
    await update(post, { body: '直した本文' })
    expect((await put(post.id, post.updatedAt)).status).toBe(409)
    expect(await (await request(`/posts/${TODAY}`)).text()).toContain(
      '直した本文',
    )
  })
})

describe('キャッシュの削除', () => {
  const tags = () => purge.mock.calls.flatMap(([o]) => o.tags ?? []).sort()

  it('下書きだけの変更では消さない', async () => {
    await create({ status: 'draft' })
    expect(purge).not.toHaveBeenCalled()
  })

  it('更新では、外したタグのページも消す', async () => {
    const post = await create()
    purge.mockClear()
    await admin(`/api/posts/${post.id}`, 'PUT', {
      ...input({ tags: ['D1'] }),
      expectedUpdatedAt: post.updatedAt,
    })
    expect(tags()).toEqual(
      [
        'list',
        `post-${post.id}`,
        'tag-D1',
        'tag-Hono',
        `tag-${encodeURIComponent('日本語')}`,
      ].sort(),
    )
  })

  it('下書きに戻したときと削除したときも消す', async () => {
    const a = await create()
    purge.mockClear()
    await admin(`/api/posts/${a.id}`, 'PUT', {
      ...input({ status: 'draft' }),
      expectedUpdatedAt: a.updatedAt,
    })
    expect(tags()).toContain(`post-${a.id}`)
    const b = await create()
    purge.mockClear()
    await admin(`/api/posts/${b.id}`, 'DELETE')
    expect(tags()).toContain(`post-${b.id}`)
  })

  it('消すのに失敗したら、保存はしたうえで知らせる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    purge.mockRejectedValue(new Error('down'))
    expect(await create()).toMatchObject({ slug: TODAY, purged: false })
  })

  it('一覧ページに、消すときと同じタグを付ける', async () => {
    await create()
    const tag = async (path: string) =>
      (await request(path)).headers.get('Cache-Tag')
    for (const path of ['/', '/tags', '/feed.xml', '/sitemap.xml'])
      expect(await tag(path)).toBe('list')
    const name = encodeURIComponent('日本語')
    expect(await tag(`/tags/${name}`)).toBe(`tag-${name}`)
  })
})

describe('記事の案内', () => {
  it('最新の記事だけ書き出しを見せ、記事にはひとつ前の記事を載せる', async () => {
    const old = await create({ title: '古い記事', body: '古い本文' })
    const latest = await create({
      title: '新しい記事',
      body: '# 見出し\n\n- 箇条書き\n\n本文です。\n\n続き',
    })
    const home = await (await request('/')).text()
    expect(home).toContain('本文です。')
    expect(home).not.toMatch(/古い本文|箇条書き|続き/)
    expect(home.match(/href="\/posts\/2026-12-16-2"/g)).toHaveLength(1)

    const page = await request(`/posts/${TODAY}-2`)
    expect(await page.text()).toContain(`href="/posts/${TODAY}"`)
    expect(page.headers.get('Cache-Tag')).toBe(
      `post-${latest.id},post-${old.id}`,
    )
    expect(await (await request(`/posts/${TODAY}`)).text()).not.toContain(
      'ひとつ前の記事',
    )
  })

  it('下書きから出し直したら、ひとつ後の記事のページも消す', async () => {
    const old = await create()
    const latest = await create()
    const put = async (status: string, expectedUpdatedAt: string) =>
      (
        await admin(`/api/posts/${old.id}`, 'PUT', {
          ...input({ status }),
          expectedUpdatedAt,
        })
      ).json<Saved>()
    const draft = await put('draft', old.updatedAt)
    purge.mockClear()
    await put('published', draft.updatedAt)
    expect(purge.mock.calls[0][0].tags).toContain(`post-${latest.id}`)
  })
})

describe('Markdown', () => {
  it('HTML を無害にし、コードに色を付け、画像に大きさを付ける', async () => {
    await create({
      body: '<script>alert(1)</script>\n\n[x](javascript:alert(1))\n\n```ts\nconst a = 1\n```\n\n```unknown\n<b>\n```\n\n![図](/images/abc-1600x900.webp)',
    })
    const html = await (await request(`/posts/${TODAY}`)).text()
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('href="javascript:')
    expect(html).toContain('--shiki-code')
    expect(html).toMatch(/&(lt|#x3C);b/)
    expect(html).toContain('width="1600" height="900"')
  })

  it('コードがある記事だけ、コピーのための JavaScript を読み込む', async () => {
    await create({
      body: '```ts\nconst a = 1\n```\n\n```"><b>\nx\n```\n\n    字下げ',
    })
    const html = await (await request(`/posts/${TODAY}`)).text()
    expect(html.match(/<div class="code"/g)).toHaveLength(3)
    expect(html).toContain('<div class="code" data-lang="ts"><pre')
    expect(html).toContain('data-lang="&quot;&gt;&lt;b&gt;"')
    expect(html).toMatch(/<script type="module" src="[^"]*post\./)
    expect(await (await request('/')).text()).not.toContain('type="module"')
  })
})

describe('画像の幅', () => {
  it('「|数字」を幅にし、縦横比を保って、説明からは除く', async () => {
    await create({
      body: '![図|400](/images/abc-1600x900.webp)\n\n![|300](https://example.com/a.png)\n\n![a|b](/images/abc-10x20.webp)\n\n![c|0](/images/abc-30x40.webp)',
    })
    const html = await (await request(`/posts/${TODAY}`)).text()
    const [article] = html.match(/<article[\s\S]*<\/article>/) ?? ['']
    const images = article.match(/<img [^>]*>/g) ?? []
    expect(images).toHaveLength(4)
    expect(images[0]).toMatch(/alt="図".*width="400" height="225"/)
    expect(images[1]).toMatch(/alt="".*width="300"/)
    expect(images[1]).not.toContain('height=')
    expect(images[2]).toMatch(/alt="a\|b".*width="10" height="20"/)
    expect(images[3]).toMatch(/alt="c\|0".*width="30" height="40"/)
  })
})

describe('フィード', () => {
  it('特殊文字をエスケープする', async () => {
    await create({ title: 'A & <B>\u0008' })
    const xml = await (await request('/feed.xml')).text()
    expect(xml).toContain('<title>A &#38; &#60;B&#62;</title>')
  })
})

describe('画像', () => {
  const webp = new Uint8Array([
    ...new TextEncoder().encode('RIFF'),
    0,
    0,
    0,
    0,
    ...new TextEncoder().encode('WEBP'),
  ])

  it('上げた画像を配信する', async () => {
    const res = await admin('/api/images?w=10&h=20', 'POST', webp)
    expect(res.status).toBe(201)
    const { url } = await res.json<{ url: string }>()
    expect(url).toMatch(/-10x20\.webp$/)
    const image = await request(url)
    expect(image.headers.get('Content-Type')).toBe('image/webp')
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(webp)
  })

  it('画像でないものを断る', async () => {
    const svg = new TextEncoder().encode('<svg onload="alert(1)"/>')
    const res = await admin('/api/images?w=1&h=1', 'POST', svg)
    expect(res.status).toBe(400)
  })

  it('決まった名前の画像だけを公開する', async () => {
    await env.BUCKET.put('backup/2026-12-15/secret.md', '下書き')
    for (const path of [
      '/images/../backup/2026-12-15/secret.md',
      '/images/..%2Fbackup%2F2026-12-15%2Fsecret.md',
      '/backup/2026-12-15/secret.md',
    ])
      expect((await request(path)).status).toBe(404)
  })

  it('管理画面が作った OGP 画像を置き、記事から参照する', async () => {
    const name = '0123456789abcdef.png'
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])
    expect((await request(`/ogp/${name}`)).status).toBe(404)
    expect((await admin(`/api/ogp/${name}`, 'PUT', webp)).status).toBe(400)
    expect((await admin('/api/ogp/x.png', 'PUT', png)).status).toBe(400)
    expect((await admin(`/api/ogp/${name}`, 'PUT', png)).status).toBe(201)

    await create()
    expect(await (await request(`/posts/${TODAY}`)).text()).toContain(
      `og:image" content="https://yuta-sato-dev.com/ogp/${name}"`,
    )
    const res = await request(`/ogp/${name}`)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png)
  })

  it('OGP のタイトルを、単語の途中や行頭の記号で折り返さない', () => {
    const lines = wrap('記事を書いた。とても長い題名です', 6, (s) => s.length)
    expect(lines.join('')).toBe('記事を書いた。とても長い題名です')
    for (const line of lines) expect(line).not.toMatch(/^[、。]/)
  })
})

describe('本文の入力の補助', () => {
  // | がカーソル
  const enter = (marked: string) => {
    const at = marked.indexOf('|')
    const text = marked.replace('|', '')
    const edit = newLine(text, at)
    if (!edit) return null
    const next = text.slice(0, edit.from) + edit.text + text.slice(edit.to)
    return `${next.slice(0, edit.select[0])}|${next.slice(edit.select[0])}`
  }

  it('箇条書きの続きを書き、空の項目では終わる', () => {
    expect(enter('- あ|')).toBe('- あ\n- |')
    expect(enter('- あ|い')).toBe('- あ\n- |い')
    expect(enter('  9. あ|')).toBe('  9. あ\n  10. |')
    expect(enter('- [x] あ|')).toBe('- [x] あ\n- [ ] |')
    expect(enter('> あ|')).toBe('> あ\n> |')
    expect(enter('- あ\n- |')).toBe('- あ\n\n|')
    expect(enter('- |あ')).toBeNull()
    expect(enter('ふつうの行|')).toBeNull()
    expect(enter('```\n- あ|\n```')).toBeNull()
  })
})
