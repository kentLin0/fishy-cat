import { createAdapterPlatformBridge } from '@platform-adapter';
import type { PlatformBridge } from './contracts';

export * from './contracts';

/**
 * 统一跨平台适配入口：
 * - 编译期与类型检查期通过别名 `@platform-adapter` 静态绑定当前目标渠道适配器
 *   （opengame / 233 / taptap）。
 */
export function createPlatformBridge(): PlatformBridge {
  return createAdapterPlatformBridge();
}
