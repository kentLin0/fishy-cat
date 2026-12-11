import { defineConfig } from 'vite';

// 纯净静态 Web / OpenGame 打包配置：相对路径导出、零平台私有插件依赖，独立拆出 Three.js 引擎块
export default defineConfig({
  base: './',
  build: {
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
