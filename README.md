# blog

[yuta-sato-dev.com](https://yuta-sato-dev.com) のソースコード。Hono を Cloudflare Workers で動かし、記事を D1、画像を R2 に置く。設計は [docs/architecture.md](docs/architecture.md) にある。

## 手元で動かす

```sh
npm install
npm run migrate   # 手元の D1 にテーブルを作る
npm run dev
```

管理画面は `/admin`。手元の開発サーバーでだけ、ログインを省略する。

| コマンド                     | 内容                                 |
| ---------------------------- | ------------------------------------ |
| `npm run typecheck`          | `Env` の型を生成して型チェック       |
| `npm run check`              | Biome（直すときは `npm run format`） |
| `npm test`                   | Vitest と、バックアップのテスト      |
| `npm run build`              | 本番用のビルド                       |
| `npm run migrate:production` | 本番の D1 にマイグレーションを適用   |

## 公開の準備（最初の 1 回）

`main` に push すると、チェックのあとデプロイまで進む。その前に次を済ませる。料金がかかるのは 1 のドメイン代だけで、Workers・D1・R2 は無料枠から始める。

1. Cloudflare Registrar で `yuta-sato-dev.com` を取得する。
2. R2 を有効にする。無料枠があるが、支払い方法の登録を求められることがあり、枠を超えた分は請求される。
3. `npx cf d1 create --name blog` と `npx cf r2 buckets create --name blog` を実行する。
4. Cloudflare Access で、`yuta-sato-dev.com/admin` を守るアプリケーションを作り、自分のアカウントだけを許可する。パスは `/admin` と、その下のすべてを含める。
5. チームドメイン（`https://<チーム名>.cloudflareaccess.com`、末尾の `/` なし）と AUD を `cloudflare.config.ts` に書く。どちらも秘密ではない。空のままだと、本番の `/admin` は誰も開けない。
6. このリポジトリの Secrets に次を登録する。
   - `CLOUDFLARE_API_TOKEN`（Workers・D1・R2 の編集と、ドメインの割り当てができるもの）
   - `CLOUDFLARE_ACCOUNT_ID`

公開したら、同じ記事を 2 回開いて `cf-cache-status` が `HIT` になること、記事を更新するとすぐ反映されることを確かめる。キャッシュは手元では動かないので、ここで初めて確認できる。

あわせて、Cloudflare の画面で Worker の CPU 時間を見る。無料プランの上限は 1 回 10ms で、超えると記事が開けなくなる。よく超えるようなら Workers Paid（月 5 ドル）に切り替える。コードを変える必要はない。

## バックアップ

非公開リポジトリ `blog-content` の GitHub Actions が、週 1 回、全記事（下書きを含む）と画像を取りに来る。失敗すると GitHub からメールが届く。準備は最初の 1 回だけ。

1. 非公開リポジトリ `blog-content` を README 付きで作る。
2. [backup/blog-content.yml](backup/blog-content.yml) を、`blog-content` の `.github/workflows/backup.yml` に置く。
3. 読み取りだけの API トークン（`D1 Read` と `Workers R2 Storage Read`）を作り、`blog-content` の Secrets に `CLOUDFLARE_API_TOKEN` として登録する。`CLOUDFLARE_ACCOUNT_ID` も登録する。デプロイ用のトークンは使い回さない。
4. 記事を 1 つ保存してから、Actions の画面で `Backup` を手動で動かし、`posts/` と `images/` ができることを確かめる。記事が 1 件もないと、わざと失敗する。
