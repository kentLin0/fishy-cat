import './skin.css';
import { createOpenGamePlatformBridge } from './opengame';
import type { PlatformBridge } from './contracts';

export * from './contracts';

/**
 * 当前主仓默认平台入口（OpenGame / 独立 Web）：
 * 执行 `npm run sync:craft` 同步到 Craft 轻游壳时，该文件会被自动切换为 Craft 平台适配入口。
 */
export function createPlatformBridge(): PlatformBridge {
  return createOpenGamePlatformBridge();
}
