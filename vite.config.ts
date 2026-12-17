import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type PluginOption } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

type PlatformTarget = 'opengame' | '233' | 'taptap';

const PLATFORM_MAP: Record<PlatformTarget, { adapter: string; outDir: string }> = {
  opengame: {
    adapter: 'src/platform-bridge/adapters/opengame.ts',
    outDir: 'dist',
  },
  '233': {
    adapter: 'src/platform-bridge/adapters/leyuan233.ts',
    outDir: 'dist-233',
  },
  taptap: {
    adapter: 'src/platform-bridge/adapters/taptap.ts',
    outDir: 'dist-taptap',
  },
};

function resolvePlatformTarget(): PlatformTarget {
  const raw = (process.env.VITE_PLATFORM || 'opengame').trim().toLowerCase();
  if (raw === 'opengame' || raw === '233' || raw === 'taptap') {
    return raw;
  }
  throw new Error(`[vite.config] 不支持的 VITE_PLATFORM="${raw}"，可选值为 opengame / 233 / taptap`);
}

function create233SdkHtmlPlugin(target: PlatformTarget): PluginOption {
  if (target !== '233') return null;
  const sdkTags = [
    '  <script src="https://wstatic-01-ali.233leyuan.com/common/skills/233-ds/sdk.js"></script>',
    '  <script src="https://cdn.233xyx.com/h5ad/metah5ad_v1.min.js"></script>',
  ].join('\n');

  return {
    name: 'inject-233-sdk-scripts',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const moduleScriptPattern = /<script\s[^>]*type=["']module["'][^>]*>/i;
        if (moduleScriptPattern.test(html)) {
          return html.replace(moduleScriptPattern, (match) => `${sdkTags}\n  ${match}`);
        }
        return html.replace('</body>', `${sdkTags}\n</body>`);
      },
    },
  };
}

const target = resolvePlatformTarget();
const profile = PLATFORM_MAP[target];

// 多渠道静态 Web 构建配置：按 VITE_PLATFORM 编译期切换平台适配器与 HTML SDK 注入，零跨端代码污染
export default defineConfig({
  base: './',
  plugins: [create233SdkHtmlPlugin(target)],
  resolve: {
    alias: {
      '@platform-adapter': path.resolve(__dirname, profile.adapter),
    },
  },
  server: {
    headers: {
      'Cache-Control': 'no-store',
    },
    watch: {
      ignored: ['**/dist/**', '**/dist-*/**', '**/.qa-*/**', '**/.cache/**', '**/promo/**'],
    },
  },
  build: {
    outDir: profile.outDir,
    emptyOutDir: true,
    target: ['chrome80', 'safari15'],
    assetsInlineLimit(filePath, content) {
      // 仅将 <= 4 KiB 的极小图标/矢量图内联进 JS，避免非首屏弹窗切图膨胀首屏主包体积；音视频与 GLB 维持独立分片按需加载
      if (/\.(?:webp|png|svg)$/i.test(filePath) && content.byteLength <= 4096) {
        return true;
      }
      return false;
    },
    rollupOptions: {
      output: {
        assetFileNames(assetInfo) {
          const sourceName =
            assetInfo.names?.[0] ?? assetInfo.originalFileNames?.[0] ?? assetInfo.name ?? '';
          if (target === '233' && /\.glb$/i.test(sourceName)) {
            return 'assets/[name]-[hash].glb.bin';
          }
          return 'assets/[name]-[hash][extname]';
        },
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/node_modules/three/')) return 'three';
          if (
            /\/src\/(?:geometry|textures|cat-models|cat-textures|vendor-glb|yuzi-glb|auto-rig|env-lighting|stage-mechanics-visuals|fx|market-props|chaser-visuals|glb-loader-retry)\.ts$/.test(
              norm,
            )
          ) {
            return 'world-3d';
          }
          if (
            /\/src\/ui\.ts$/.test(norm) ||
            /\/src\/ui\/(?:family-nest-widget|guide-overlay|level-select|mode-select|wall-rhythm)\.ts$/.test(
              norm,
            )
          ) {
            return 'ui-shell';
          }
          if (
            /\/src\/ui\/(?:wanted-poster|cat-shop|leaderboard-panel|achievements-panel|daily-special-modal|pregame-blindbox|roguelike-draft-modal)\.ts$/.test(
              norm,
            )
          ) {
            return 'ui-modals';
          }
          if (
            norm.includes('/node_modules/@opengamehq/') ||
            norm.includes('/src/platform-bridge/') ||
            norm.includes('/src/display/') ||
            norm.includes('/src/input/') ||
            /\/src\/ui\/(?:home-art|hud-art|stall-modal|asset-preloader)\.ts$/.test(norm) ||
            /\/src\/(?:i18n|cats|cat-gait|cat-skeleton|levels|daily-special|roguelike-cards|shop-talents|achievements|settings|stage-mechanics|progression|leaderboard-service|ad-rewards|run-loot|run-rules|chalk-murals|vendor-barks|audio|sfx|loading|types)\.ts$/.test(
              norm,
            )
          ) {
            return 'shared-core';
          }
          return undefined;
        },
      },
    },
  },
});
