import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import admin from './admin'
import publicPages from './public'
import { MessagePage } from './views/public'

const app = new Hono<{ Bindings: Env }>()

app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'", "'inline-speculation-rules'"],
      // Shiki が style 属性で色を付ける
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'https:', 'data:'],
      fontSrc: ["'self'"],
      connectSrc: ["'self'"],
      formAction: ["'self'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
    },
    referrerPolicy: 'strict-origin-when-cross-origin',
  }),
)

app.route('/admin', admin)
app.route('/', publicPages)

app.notFound((c) => {
  c.header('Cache-Control', 'no-store')
  return c.html(
    <MessagePage
      title="ページが見つかりません"
      text="URL が間違っているか、公開を終えたページです。"
    />,
    404,
  )
})

app.onError((e, c) => {
  console.error(e)
  c.header('Cache-Control', 'no-store')
  return c.html(
    <MessagePage
      title="表示できませんでした"
      text="サーバーで問題が起きました。少し待ってから開き直してください。"
    />,
    500,
  )
})

export default app
