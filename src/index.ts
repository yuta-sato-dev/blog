import app from './app'
import { backup } from './backup'

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await backup(env, new Date(controller.scheduledTime))
  },
} satisfies ExportedHandler<Env>
