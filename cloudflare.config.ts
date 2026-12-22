import { bindings, defineConfig } from 'cf/config'
import { LOCAL_DB_ID } from './scripts/local-db.ts'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig(({ mode }) => ({
  worker: {
    name: 'blog',
    compatibilityDate: '2026-12-08',
    workersDev: false,
    previewUrls: false,
    domains: ['yuta-sato-dev.com'],
    cache: { enabled: true },
    entrypoint,
    env: {
      // 本番の ID は書かず、デプロイ時に名前から探す
      DB: bindings.d1({
        name: 'blog',
        id: mode === 'production' ? undefined : LOCAL_DB_ID,
      }),
      BUCKET: bindings.r2({ name: 'blog' }),
      // Cloudflare Access のチームドメイン（例: https://example.cloudflareaccess.com）と AUD。
      // 空のままだと本番の /admin は誰も開けない。
      ACCESS_TEAM_DOMAIN: bindings.text<string>(''),
      ACCESS_AUD: bindings.text<string>(''),
    },
  },
}))
