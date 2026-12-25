import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const demo = loadEnv(mode, process.cwd()).VITE_DEMO === 'true'
  return {
    // 部署到子路径（GitHub Pages 项目页是 /仓库名/）时由 BASE_PATH 指定；本地开发是根路径
    base: process.env.BASE_PATH || '/',
    plugins: [
      react(),
      // 双产物：现代浏览器走 modern 包（nomodule 跳过 legacy），旧浏览器
      // （如文石 BOOX 自带 Neo浏览器）才加载降级包，避免白屏；手机体验不变
      legacy({
        targets: ['chrome >= 64', 'android >= 5', 'safari >= 12'],
        modernPolyfills: true,
      }),
      VitePWA({
        // 有新版本时提示，由用户决定何时刷新，避免读到一半页面被重载
        registerType: 'prompt',
        // 图标已在 globPatterns 里，不再重复加入预缓存
        includeManifestIcons: false,
        manifest: {
          name: 'doomread',
          short_name: 'doomread',
          description: '把书排成信息流来读',
          lang: 'zh-CN',
          start_url: '.',
          scope: '.',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: '#101010',
          icons: [
            { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // 新版 SW 激活时清掉旧版预缓存，避免旧 bundle 残留被命中
          cleanupOutdatedCaches: true,
          // 带 ?v= 的 cache-bust 导航不走 SW 预缓存，强制从网络拿最新 index，
          // 否则刷新键/白屏自愈的重载会被旧 SW 截回旧版
          navigateFallbackDenylist: [/[?&]v=/],
          // 展示版预缓存示例书，离线打开也能直接读；个人版按需缓存
          globPatterns: ['**/*.{js,css,html,svg,png,webp}', ...(demo ? ['samples/*'] : [])],
          // 生词核心块（存词/加密）两边都预缓存，离线也能存词；Gitee 同步传输
          // 与设置 UI 不预缓存，用到时加载并运行时缓存，之后离线可用
          globIgnores: ['**/vocabGitee-*.js', '**/VocabSync*.js'],
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: /\/(vocabGitee|VocabSync\w*)-[^/]*\.js$/,
              handler: 'CacheFirst',
              options: { cacheName: 'vocab-sync-code' },
            },
            ...(demo ? [] : [{ urlPattern: /\/samples\//, handler: 'CacheFirst' as const, options: { cacheName: 'samples' } }]),
          ],
        },
      }),
    ],
    resolve: {
      alias: [
        {
          // 浏览器版靠 document 解码 HTML 实体，Web Worker 里没有 document，固定用纯 JS 版
          find: /^decode-named-character-reference$/,
          replacement: fileURLToPath(new URL('./node_modules/decode-named-character-reference/index.js', import.meta.url)),
        },
      ],
    },
    worker: {
      // classic worker，旧浏览器不支持 module worker
      format: 'iife',
    },
  }
})
