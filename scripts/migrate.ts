// D1 のマイグレーションを適用する。--local を付けると手元の DB、付けなければ本番。
import { execFileSync } from 'node:child_process'
import { LOCAL_DB_ID } from './local-db.ts'

const NAME = 'blog'
const local = process.argv.includes('--local')

const read = (...args: string[]) =>
  execFileSync('npx', ['cf', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

function productionId() {
  const databases: { uuid: string; name: string }[] = JSON.parse(
    read('d1', 'list', '--name', NAME),
  )
  // --name は部分一致なので、名前が同じものだけを選ぶ
  const found = databases.find((db) => db.name === NAME)
  if (!found)
    throw new Error(
      `D1 に ${NAME} がありません。README の「公開の準備」を先に行ってください。`,
    )
  return found.uuid
}

const id = local ? LOCAL_DB_ID : productionId()
if (!local) {
  console.log('適用前の復元地点（D1 Time Travel）:')
  console.log(read('d1', 'time-travel', 'get-bookmark', id))
}
execFileSync(
  'npx',
  ['cf', 'd1', 'migrations', 'apply', id, ...(local ? ['--local'] : [])],
  { stdio: 'inherit' },
)
