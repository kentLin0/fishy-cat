import './skin.css';
import { createCraftPlatformBridge } from './craft';
import type { PlatformBridge } from './contracts';

export * from './contracts';

/** Craft 壳工程平台入口（由主仓 `npm run sync:craft` 自动写入） */
export function createPlatformBridge(): PlatformBridge {
  return createCraftPlatformBridge();
}
