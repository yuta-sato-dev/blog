import { createMiddleware } from 'hono/factory'
import { verifyWithJwks } from 'hono/jwt'

/**
 * Cloudflare Access が付ける JWT を Worker でも検証する。
 *
 * ログインを省略できるのは手元の開発（vite dev）だけ。import.meta.env.DEV は
 * ビルド時に false に置き換わり、省略する分岐ごと本番のコードから消える。
 */
export const requireAccess = createMiddleware<{ Bindings: Env }>(
  async (c, next) => {
    if (import.meta.env.DEV && import.meta.env.MODE !== 'test') return next()

    const { ACCESS_TEAM_DOMAIN: issuer, ACCESS_AUD: aud } = c.env
    const token = c.req.header('Cf-Access-Jwt-Assertion')
    if (!issuer || !aud) {
      console.error('ACCESS_TEAM_DOMAIN と ACCESS_AUD が未設定です')
      return c.text('Forbidden', 403)
    }
    if (!token) return c.text('Forbidden', 403)
    try {
      const payload = await verifyWithJwks(token, {
        jwks_uri: `${issuer}/cdn-cgi/access/certs`,
        allowedAlgorithms: ['RS256'],
        verification: { iss: issuer, aud },
      })
      // ライブラリは exp と nbf があるときだけ調べるので、無いものは断る
      if (typeof payload.exp !== 'number' || typeof payload.nbf !== 'number')
        throw new Error('exp または nbf がありません')
    } catch (e) {
      console.warn('Access の JWT を検証できません', e)
      return c.text('Forbidden', 403)
    }
    return next()
  },
)

/** 別のサイトから管理用 API を呼ばせない */
export const requireSameOrigin = createMiddleware(async (c, next) => {
  if (
    !['GET', 'HEAD'].includes(c.req.method) &&
    c.req.header('Origin') !== new URL(c.req.url).origin
  )
    return c.text('Forbidden', 403)
  return next()
})
