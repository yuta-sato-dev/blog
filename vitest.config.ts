import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      config: true,
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
          ACCESS_TEAM_DOMAIN: 'https://team.example.com',
          ACCESS_AUD: 'test-aud',
          BACKUP_REPO: 'owner/content',
          GITHUB_TOKEN: 'test-token',
        },
      },
    })),
  ],
  test: { setupFiles: ['./test/setup.ts'] },
})
