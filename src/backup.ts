import { listForBackup, type Post } from './posts'
import { jstDate } from './site'

// JSON の文字列は YAML としてもそのまま読める
export const toMarkdown = (post: Post) =>
  `---
title: ${JSON.stringify(post.title)}
slug: ${JSON.stringify(post.slug)}
tags: ${JSON.stringify(post.tags)}
status: ${post.status}
published_at: ${JSON.stringify(post.published_at)}
created_at: ${JSON.stringify(post.created_at)}
updated_at: ${JSON.stringify(post.updated_at)}
---

${post.body}
`

type File = { name: string; content: string }

async function toR2(bucket: R2Bucket, files: File[], date: string) {
  for (const { name, content } of files) {
    await bucket.put(`backup/${date}/${name}`, content, {
      httpMetadata: { contentType: 'text/markdown; charset=utf-8' },
    })
  }
}

/** posts/ を今の全記事で置き換える 1 コミットを作る。変化がなければ何もしない。 */
async function toGitHub(
  repo: string,
  token: string,
  files: File[],
  date: string,
) {
  const api = async <T>(path: string, method = 'GET', body?: unknown) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'blog-backup',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!res.ok)
      throw new Error(
        `GitHub ${method} ${path}: ${res.status} ${await res.text()}`,
      )
    return res.json<T>()
  }
  type Sha = { sha: string }

  const ref = await api<{ object: Sha }>('/git/ref/heads/main')
  const parent = ref.object.sha
  const base = await api<{ tree: Sha }>(`/git/commits/${parent}`)
  const posts = await api<Sha>('/git/trees', 'POST', {
    tree: files.map(({ name, content }) => ({
      path: name,
      mode: '100644',
      type: 'blob',
      content,
    })),
  })
  const root = await api<Sha>('/git/trees', 'POST', {
    base_tree: base.tree.sha,
    tree: [{ path: 'posts', mode: '040000', type: 'tree', sha: posts.sha }],
  })
  if (root.sha === base.tree.sha) return
  const commit = await api<Sha>('/git/commits', 'POST', {
    message: `backup: ${date}`,
    tree: root.sha,
    parents: [parent],
  })
  await api('/git/refs/heads/main', 'PATCH', { sha: commit.sha })
}

export async function backup(env: Env, now: Date) {
  const posts = await listForBackup(env.DB)
  if (posts.length === 0) return
  const date = jstDate(now.toISOString())
  const files = posts.map((p) => ({
    name: `${p.slug}.md`,
    content: toMarkdown(p),
  }))
  // 片方が失敗しても、もう片方は最後まで行う
  const results = await Promise.allSettled([
    toR2(env.BUCKET, files, date),
    env.GITHUB_TOKEN
      ? toGitHub(env.BACKUP_REPO, env.GITHUB_TOKEN, files, date)
      : Promise.reject(new Error('GITHUB_TOKEN が未設定です')),
  ])
  const errors = results.flatMap((r) =>
    r.status === 'rejected' ? [r.reason] : [],
  )
  if (errors.length)
    throw new AggregateError(
      errors,
      `バックアップに失敗: ${errors.join(' / ')}`,
    )
}
