# blog

[yuta-sato-dev.com](https://yuta-sato-dev.com) のソースコード。Hono を Cloudflare Workers で動かし、記事を D1、画像を R2 に置く。設計は [docs/architecture.md](docs/architecture.md) にある。

## 手元で動かす

```sh
npm install
cp .dev.vars.example .dev.vars
npm run migrate   # 手元の D1 にテーブルを作る
npm run dev
```

管理画面は `/admin`。手元の開発サーバーでだけ、ログインを省略する。

| コマンド                     | 内容                                 |
| ---------------------------- | ------------------------------------ |
| `npm run typecheck`          | `Env` の型を生成して型チェック       |
| `npm run check`              | Biome（直すときは `npm run format`） |
| `npm test`                   | Vitest                               |
| `npm run build`              | 本番用のビルド                       |
| `npm run migrate:production` | 本番の D1 にマイグレーションを適用   |

## 公開の準備（最初の 1 回）

`main` に push すると、チェックのあとデプロイまで進む。その前に次を済ませる。1 と 2 は料金がかかる。

1. Cloudflare Registrar で `yuta-sato-dev.com` を取得する。
2. Workers Paid（月 5 ドル）を契約し、R2 を有効にする。Free の CPU 上限（10ms）では、コードの色分けと OGP 画像の生成が動かない。
3. `npx cf d1 create --name blog` と `npx cf r2 buckets create --name blog` を実行する。
4. Cloudflare Access で、`yuta-sato-dev.com/admin` を守るアプリケーションを作り、自分のアカウントだけを許可する。パスは `/admin` と、その下のすべてを含める。
5. チームドメイン（`https://<チーム名>.cloudflareaccess.com`、末尾の `/` なし）と AUD を `cloudflare.config.ts` に書く。どちらも秘密ではない。空のままだと、本番の `/admin` は誰も開けない。
6. GitHub に非公開リポジトリ `blog-content` を、README 付き（空ではない `main` ブランチがある状態）で作る。そのリポジトリだけに Contents の読み書きを許可した fine-grained token を発行する。
7. このリポジトリの Secrets に次を登録する。
   - `CLOUDFLARE_API_TOKEN`（Workers・D1・R2 の編集と、ドメインの割り当てができるもの）
   - `CLOUDFLARE_ACCOUNT_ID`
   - `BACKUP_TOKEN`（6 のトークン）

公開したら、同じ記事を 2 回開いて `cf-cache-status` が `HIT` になること、記事を更新するとすぐ反映されることを確かめる。キャッシュは手元では動かないので、ここで初めて確認できる。
