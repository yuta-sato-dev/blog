# ブログのアーキテクチャ

`yuta-sato-dev.com` で公開する個人ブログの設計。2026-12-16 に確定し、同日、CLI を `cf` に、デプロイを GitHub Actions に変更した。

## 方針

- Cloudflare だけで完結させる。
- 記事はブラウザの管理画面（`/admin`）から書く。スマホからも書けるようにする。
- 記事は Markdown のまま保存し、表示するときに HTML に変換する。速さはキャッシュで確保する。

## 全体構成

```mermaid
flowchart TB
    writer["著者<br/>スマホ / PC のブラウザ"]
    reader["読者<br/>Speculation Rules で先読み"]

    subgraph cf["Cloudflare（yuta-sato-dev.com）"]
        access["Cloudflare Access<br/>自分の Google アカウントだけ許可"]
        cache["Workers Cache<br/>Cache-Tag ごとに削除<br/>デプロイごとに新しいキャッシュ"]

        subgraph worker["Worker：Hono + JSX（Workers Paid）"]
            admin["管理画面 /admin<br/>Access の JWT を検証"]
            public["公開ページ<br/>記事・一覧・タグ・RSS・sitemap"]
            render["Markdown → HTML<br/>Shiki でコードを色分け"]
            ogp["OGP 画像の生成"]
            cron["Cron（週 1 回）<br/>全記事を書き出す"]
        end

        d1[("D1<br/>記事（Markdown）")]
        r2[("R2<br/>画像・OGP・バックアップ")]
    end

    gh[("GitHub 非公開リポジトリ<br/>blog-content")]

    writer -- "/admin" --> access --> admin
    admin -- "記事を保存" --> d1
    admin -- "WebP に縮めた画像" --> r2
    admin -. "公開・更新・削除で<br/>関係するキャッシュを削除" .-> cache

    reader --> cache
    cache -- "キャッシュが空のとき" --> public
    public --> render
    render --> d1
    public -- "/images/..." --> r2
    public --> ogp
    ogp -- "生成した画像を保存" --> r2

    cron --> d1
    cron -- "Markdown" --> r2
    cron -- "Markdown" --> gh
```

- 管理画面では、書いている内容をブラウザ内に自動保存し、別の端末で更新されていたら保存時に警告する。
- 画像はブラウザで横幅 1600px の WebP に縮め、位置情報を消してから R2 に保存する。

## 決定事項

### 基盤

| 項目 | 決定 |
|---|---|
| 実行環境 | Cloudflare Workers（Paid、月 5 ドル）。Free は 1 リクエストあたり CPU 10ms までで、Shiki や OGP 生成に足りないため |
| 言語・フレームワーク | TypeScript、Hono、JSX（サーバー側でレンダリング） |
| CLI・設定 | Cloudflare の `cf` CLI（ベータ）。設定は `cloudflare.config.ts` に書き、wrangler の設定ファイルは置かない。ビルドは Vite（`@cloudflare/vite-plugin`） |
| Node の版 | `mise.toml` で指定する。CI でも `jdx/mise-action` で同じ版を使う |
| 記事データ | D1。本文（Markdown）、タイトル、スラッグ、タグ、状態、日時を保存 |
| 画像 | R2。Worker 経由で `/images/...` から配信 |
| ドメイン | `yuta-sato-dev.com`。Cloudflare Registrar で取得 |
| リポジトリ | `github.com/yuta-sato-dev/blog`（公開）。記事本文はリポジトリに入れない |

### 執筆と管理画面

| 項目 | 決定 |
|---|---|
| 書く場所 | `/admin` の管理画面だけ。手元の Markdown をコマンドで送る機能は後回し |
| エディタ | Markdown の入力とプレビューをタブで切り替える（スマホ向け） |
| 記事の状態 | 下書き / 公開の 2 つ。予約投稿は後回し |
| 書きかけの保護 | 数秒ごとにブラウザ内（localStorage）へ自動保存する。保存時は `updated_at` を比べ、別端末で更新されていたら警告する |
| 画像アップロード | ブラウザで横幅 1600px の WebP に変換してから R2 へ送る。変換時に位置情報などのメタデータも消える |

### 認証とセキュリティ

| 項目 | 決定 |
|---|---|
| ログイン | Cloudflare Access で `/admin` と管理用 API を保護する。許可するのは自分のアカウントだけ |
| 多重防御 | Worker 自身も `Cf-Access-Jwt-Assertion` を検証する（iss、aud、exp、nbf。鍵は certs エンドポイントから取得） |
| 余計な入口 | `cloudflare.config.ts` の `worker` で `workersDev: false`、`previewUrls: false` にする |
| 手元の開発 | ローカルではログインを省略できる。本番では省略できない作りにする |
| Basic 認証 | 使わない |

### URL と配信

| 項目 | 決定 |
|---|---|
| 記事の URL | `/posts/<英語のスラッグ>`。未入力のときは日付（例：`2026-12-15`） |
| スラッグの変更 | 古い URL から新しい URL へ 301 で転送する（転送表を持つ） |
| 削除した記事 | 410 を返す |
| 最初に作る機能 | 記事一覧、記事ページ、タグ、RSS、OGP 画像、`sitemap.xml`、`robots.txt` |
| 検索エンジン | 管理画面と下書きのプレビューは `noindex` にする |

### 速さ

| 項目 | 決定 |
|---|---|
| Markdown の変換 | 表示するとき（キャッシュが空のとき）に毎回変換する。Shiki は対応言語を絞り、JavaScript 版のエンジンを使う。作った後に測り、遅ければ保存時に変換する方式に切り替える |
| キャッシュ | Workers Cache を使い、`Cache-Tag` を付けておいて公開・更新・削除のときにタグ単位で消す。消す対象は、その記事・トップ・関係するタグのページ・RSS・サイトマップ |
| キャッシュしないもの | 管理画面と下書きのプレビュー（`no-store`） |
| 先読み | Speculation Rules でリンク先を先読みする |
| JavaScript | 公開ページでは最小限にする |

### デザイン

frontend-design スキルで自分用に作る。日本語フォントの方針はデザインと一緒に決める。出来によっては Claude Design に移す。

### 開発・運用

| 項目 | 決定 |
|---|---|
| CI とデプロイ | GitHub Actions の 1 つのワークフローにまとめる。Workers Builds は使わない（`cf` のプロジェクトに対応しているか公式ドキュメントに記載がないため） |
| プルリクエスト | 型チェック、Biome、Vitest、`npx cf build`、`npx cf deploy --prebuilt --dry-run`（公開せずに確認だけ） |
| `main` への push | 上と同じチェックの後、D1 のマイグレーション、`npx cf deploy --prebuilt` の順に実行する。どれかが失敗したら公開しない |
| マイグレーション | デプロイの前に `cf d1 migrations apply` で適用する。適用前に D1 Time Travel の復元地点を控えておく。マイグレーションファイルを作る方法は、ステップ 3 で確認する |
| 秘密情報 | Cloudflare の API トークンとアカウント ID を GitHub の Secrets に登録する |
| ブランチ保護 | 付けない |
| テスト | Vitest と `@cloudflare/vitest-pool-workers`。記事の保存・公開、キャッシュの削除、管理画面の保護などの主要な動きを確かめる |
| 依存関係の更新 | Dependabot が月 1 回まとめてプルリクエストを出す |
| バックアップ | 週 1 回、全記事の Markdown を R2 と GitHub の非公開リポジトリ（`blog-content`）に書き出す。画像は R2 のみ |

## 後回しにしたもの

- サイト内検索
- コメント
- アクセス解析
- 予約投稿
- 手元の Markdown をコマンドで送る機能
- 画像をサイズ別に変換して配信する機能
