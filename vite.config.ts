import { defineConfig } from 'vite';

// 纯净静态 Web / OpenGame 打包配置：相对路径导出、零平台私有插件依赖，独立拆出 Three.js 引擎块
export default defineConfig({
  base: './',
  build: {
    assetsInlineLimit(filePath, content) {
      // 仅将 <= 22 KiB 的 UI 小图与矢量图标内联进构建产物以显著压低冷启 HTTP 请求数；音视频与 GLB 模型维持独立分片加载
      if (/\.(?:webp|png|svg)$/i.test(filePath) && content.byteLength <= 22528) {
        return true;
      }
      return false;
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          return undefined;
        },
      },
    },
  },
});
