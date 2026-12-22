import { createScheduledController } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../src/index'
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
    const res = await admin('')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex')
  })
})

describe('保存と公開', () => {
  it('公開した記事を表示する', async () => {
    await create()
    const res = await request('/posts/first')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('<h2 id="見出し">見出し</h2>')
    expect(html).toContain('og:image')
    expect(html).not.toContain('noindex')
    expect(res.headers.get('Cache-Tag')).toMatch(/^post-\d+$/)
  })

  it('下書きは管理画面のプレビューでだけ見える', async () => {
    const { id } = await create({ status: 'draft' })
    expect((await request('/posts/first')).status).toBe(404)
    for (const path of ['/', '/feed.xml', '/sitemap.xml', '/tags'])
      expect(await (await request(path)).text()).not.toMatch(
        /posts\/first|Hono/,
      )
    expect((await request('/tags/Hono')).status).toBe(404)
    const preview = await admin(`/preview/${id}`)
    expect(await preview.text()).toContain('最初の記事')
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
  })

  it('スラッグが空なら日付にし、重なれば番号を付ける', async () => {
    vi.setSystemTime(new Date('2026-12-15T16:00:00Z')) // 日本では 16 日
    try {
      expect((await create({ slug: '' })).slug).toBe('2026-12-16')
      expect((await create({ slug: '' })).slug).toBe('2026-12-16-2')
    } finally {
      vi.useRealTimers()
    }
  })

  it('スラッグを空のまま更新しても、URL は変わらない', async () => {
    const post = await create({ slug: '' })
    const res = await admin(`/api/posts/${post.id}`, 'PUT', {
      ...input({ slug: '', title: '直した題' }),
      expectedUpdatedAt: post.updatedAt,
    })
    expect(await res.json()).toMatchObject({ slug: post.slug })
  })

  it('使えない入力と重なるスラッグを断る', async () => {
    const post = (over: object) =>
      admin('/api/posts', 'POST', input(over as never))
    expect((await post({ slug: 'Bad Slug' })).status).toBe(400)
    expect((await post({ title: ' ' })).status).toBe(400)
    expect((await post({ tags: ['a/b'] })).status).toBe(400)
    await create()
    const res = await post({})
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ error: 'slug_taken' })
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
    const stale = await put({ title: '古い', slug: 'stale' }, first.updatedAt)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toMatchObject({
      error: 'conflict',
      updatedAt: second.updatedAt,
    })
    expect(await (await request('/posts/first')).text()).toContain('二度目')
    // 上書きを選んだとき
    expect((await put({ title: '上書き' }, second.updatedAt)).status).toBe(200)
  })
})

describe('URL', () => {
  const move = async (post: Saved, slug: string, over = {}) =>
    (
      await admin(`/api/posts/${post.id}`, 'PUT', {
        ...input({ slug, ...over }),
        expectedUpdatedAt: post.updatedAt,
      })
    ).json<Saved>()

  it('スラッグを変えたら、古い URL すべてから今の URL へ転送する', async () => {
    const moved = await move(await move(await create(), 'second'), 'third')
    for (const old of ['first', 'second']) {
      const res = await request(`/posts/${old}`)
      expect(res.status).toBe(301)
      expect(res.headers.get('Location')).toBe('/posts/third')
    }
    // 元に戻しても転送がループしない
    await move(moved, 'first')
    expect((await request('/posts/first')).status).toBe(200)
    expect((await request('/posts/third')).status).toBe(301)
  })

  it('削除した記事は古い URL も含めて 410', async () => {
    const post = await move(await create(), 'second')
    expect((await admin(`/api/posts/${post.id}`, 'DELETE')).status).toBe(200)
    expect((await request('/posts/first')).status).toBe(410)
    expect((await request('/posts/second')).status).toBe(410)
    // 同じ URL で書き直せる
    await create({ slug: 'second' })
    expect((await request('/posts/second')).status).toBe(200)
  })

  it('公開したことのない下書きは、消しても変えても 404', async () => {
    const post = await create({ status: 'draft' })
    const moved = await move(post, 'second', { status: 'draft' })
    expect((await request('/posts/first')).status).toBe(404)
    await admin(`/api/posts/${moved.id}`, 'DELETE')
    expect((await request('/posts/second')).status).toBe(404)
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
    const b = await create({ slug: 'b' })
    purge.mockClear()
    await admin(`/api/posts/${b.id}`, 'DELETE')
    expect(tags()).toContain(`post-${b.id}`)
  })

  it('消すのに失敗したら、保存はしたうえで知らせる', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    purge.mockRejectedValue(new Error('down'))
    expect(await create()).toMatchObject({ slug: 'first', purged: false })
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
      slug: 'second',
      title: '新しい記事',
      body: '# 見出し\n\n- 箇条書き\n\n本文です。\n\n続き',
    })
    const home = await (await request('/')).text()
    expect(home).toContain('本文です。')
    expect(home).not.toMatch(/古い本文|箇条書き|続き/)
    expect(home.match(/href="\/posts\/second"/g)).toHaveLength(1)

    const page = await request('/posts/second')
    expect(await page.text()).toContain('href="/posts/first"')
    expect(page.headers.get('Cache-Tag')).toBe(
      `post-${latest.id},post-${old.id}`,
    )
    expect(await (await request('/posts/first')).text()).not.toContain(
      'ひとつ前の記事',
    )
  })

  it('下書きから出し直したら、ひとつ後の記事のページも消す', async () => {
    const old = await create()
    const latest = await create({ slug: 'second' })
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
    const html = await (await request('/posts/first')).text()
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
    const html = await (await request('/posts/first')).text()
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
    const html = await (await request('/posts/first')).text()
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

  it('バックアップは公開しない', async () => {
    await env.BUCKET.put('backup/2026-12-15/secret.md', '下書き')
    for (const path of [
      '/images/../backup/2026-12-15/secret.md',
      '/images/..%2Fbackup%2F2026-12-15%2Fsecret.md',
      '/backup/2026-12-15/secret.md',
    ])
      expect((await request(path)).status).toBe(404)
  })

  it('OGP 画像を作って R2 に残す', async () => {
    await create()
    const html = await (await request('/posts/first')).text()
    const path = /og:image" content="https:\/\/[^/]+([^"]+)"/.exec(html)?.[1]
    const res = await request(path ?? '')
    expect(res.headers.get('Content-Type')).toBe('image/png')
    const bytes = new Uint8Array(await res.arrayBuffer())
    expect([...bytes.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47])
    expect(await env.BUCKET.head(path?.slice(1) ?? '')).not.toBeNull()
    expect((await request('/ogp/1/0000000000000000.png')).status).toBe(404)
  })
})

describe('バックアップ', () => {
  const run = () =>
    worker.scheduled(
      createScheduledController({
        scheduledTime: new Date('2026-12-20T18:00:00Z'),
      }),
      env,
    )

  it('下書きも含めて R2 と GitHub に書き出す', async () => {
    await create()
    await create({ slug: 'draft', status: 'draft' })
    const calls: { method: string; path: string; body: unknown }[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = String(url).split('/owner/content')[1]
      const method = init?.method ?? 'GET'
      calls.push({
        method,
        path,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      })
      if (path === '/git/ref/heads/main')
        return Response.json({ object: { sha: 'parent' } })
      if (path === '/git/commits/parent')
        return Response.json({ tree: { sha: 'base' } })
      return Response.json({ sha: `sha${calls.length}` })
    })
    await run()

    const { objects } = await env.BUCKET.list({ prefix: 'backup/2026-12-21/' })
    expect(objects.map((o) => o.key.split('/')[2]).sort()).toEqual([
      'draft.md',
      'first.md',
    ])
    const text = await (
      await env.BUCKET.get('backup/2026-12-21/first.md')
    )?.text()
    expect(text).toContain('title: "最初の記事"')
    expect(text).toContain('本文です。')
    expect(calls.at(-1)).toMatchObject({
      method: 'PATCH',
      path: '/git/refs/heads/main',
    })
  })

  it('GitHub が失敗しても R2 には残し、失敗として終わる', async () => {
    await create()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () => new Response('no', { status: 401 }),
    )
    await expect(run()).rejects.toThrow('バックアップに失敗')
    const { objects } = await env.BUCKET.list({ prefix: 'backup/' })
    expect(objects).toHaveLength(1)
  })
})
