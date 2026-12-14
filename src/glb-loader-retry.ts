import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** 加载 GLB 资源并在偶发弱网抖动时自动按指数退避重试（350ms / 900ms） */
export async function loadGltfWithRetry(
  loader: GLTFLoader,
  url: string,
  retries = 2,
): Promise<GLTF> {
  const delays = [350, 900];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await loader.loadAsync(url);
    } catch (err) {
      lastErr = err;
      if (attempt >= retries) break;
      const waitMs = delays[attempt] ?? 900;
      await new Promise<void>((resolve) => setTimeout(resolve, waitMs));
    }
  }
  throw lastErr;
}
