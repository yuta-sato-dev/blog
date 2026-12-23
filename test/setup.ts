import { applyD1Migrations, reset } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, vi } from 'vitest'

// 手元の実行環境には cache.purge がないので、テスト用に置く
vi.mock('cloudflare:workers', async (original) => ({
  ...(await original<typeof import('cloudflare:workers')>()),
  cache: { purge: vi.fn() },
}))

beforeEach(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await reset()
})
