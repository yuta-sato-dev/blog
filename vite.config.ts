import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [cloudflare()],
  build: {
    minify: true,
    // CSP で data: のフォントを許していないので、CSS に埋め込ませない
    assetsInlineLimit: 0,
  },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          input: {
            editor: 'src/client/editor.ts',
            post: 'src/client/post.ts',
            fonts: 'src/client/fonts.css',
          },
          // HTML から決まった名前で読み込む。フォントは変わらないので長くキャッシュする（public/_headers）
          output: {
            entryFileNames: 'assets/[name].js',
            assetFileNames: ({ names }) =>
              names.some((name) => name.endsWith('.css'))
                ? 'assets/[name][extname]'
                : 'assets/fonts/[name]-[hash][extname]',
          },
        },
      },
    },
  },
})
