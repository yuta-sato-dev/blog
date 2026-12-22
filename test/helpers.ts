import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test'
import { cache, env } from 'cloudflare:workers'
import { sign } from 'hono/jwt'
import { vi } from 'vitest'
import { excerpt, firstParagraph, renderMarkdown } from '../src/client/markdown'
import worker from '../src/index'

const ORIGIN = 'https://yuta-sato-dev.com'

const keys = (await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
)) as CryptoKeyPair
const jwk = async (key: CryptoKey) => ({
  ...((await crypto.subtle.exportKey('jwk', key)) as JsonWebKey),
  kid: 'k1',
  alg: 'RS256',
})
const privateKey = await jwk(keys.privateKey)
const publicKey = await jwk(keys.publicKey)

export const token = (claims: Record<string, unknown> = {}) => {
  const now = Math.floor(Date.now() / 1000)
  return sign(
    {
      iss: 'https://team.example.com',
      aud: ['test-aud'],
      iat: now,
      nbf: now,
      exp: now + 60,
      ...claims,
    },
    privateKey as never,
    'RS256',
  )
}

export const mockCerts = () =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input)
    if (url === 'https://team.example.com/cdn-cgi/access/certs')
      return Response.json({ keys: [publicKey] })
    throw new Error(`unexpected fetch: ${url}`)
  })

export const mockPurge = () =>
  vi
    .mocked(cache.purge)
    .mockReset()
    .mockResolvedValue({ success: true, errors: [] } as never)

export async function request(path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext()
  const res = await worker.fetch(
    new Request(ORIGIN + path, { redirect: 'manual', ...init }) as never,
    env,
    ctx,
  )
  await waitOnExecutionContext(ctx)
  return res
}

export async function admin(
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return request(`/admin${path}`, {
    method,
    headers: {
      'Cf-Access-Jwt-Assertion': await token(),
      Origin: ORIGIN,
      ...headers,
    },
    body:
      body === undefined || body instanceof Uint8Array
        ? (body as BodyInit | undefined)
        : JSON.stringify(body),
  })
}

/** 管理画面と同じように、本文から表示用の内容を作って送る */
export const input = (over: Record<string, unknown> = {}) => {
  const body = String(over.body ?? '# 見出し\n\n本文です。')
  return {
    title: '最初の記事',
    tags: ['Hono', '日本語'],
    body,
    status: 'published',
    html: renderMarkdown(body),
    summary: excerpt(body, 300),
    lead: firstParagraph(body),
    ogp: '0123456789abcdef.png',
    version: 'v1',
    ...over,
  }
}

export type Saved = {
  id: number
  slug: string | null
  status: string
  updatedAt: string
  purged: boolean
}
export const create = async (over: Record<string, unknown> = {}) =>
  (await admin('/api/posts', 'POST', input(over))).json<Saved>()
