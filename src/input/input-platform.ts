/**
 * 输入平台的唯一事实源。
 *
 * 判定优先级：
 *   1. 显式注入（`overrideInputPlatform`：验收脚本、测试、宿主）
 *   2. `globalThis.wx` 存在（微信小游戏）→ `'mobile'`
 *   3. `?launchPlatform=pc|mobile` → 参数值（移动端验收门禁走这条）
 *   4. 有触摸能力 且 `(pointer: coarse)` → `'mobile'`，否则 `'pc'`
 */
export type InputPlatform = 'pc' | 'mobile';

let resolved: InputPlatform | null = null;

export function getInputPlatform(): InputPlatform {
  if (resolved === null) resolved = detect();
  return resolved;
}

export function overrideInputPlatform(forced: InputPlatform): void {
  resolved = forced;
}

export function resetInputPlatform(): void {
  resolved = null;
}

export function applyPlatformAttr(container: HTMLElement): InputPlatform {
  const platform = getInputPlatform();
  container.dataset.platform = platform;
  return platform;
}

function detect(): InputPlatform {
  const scope = globalThis as unknown as {
    wx?: unknown;
    location?: { search?: string };
    navigator?: { maxTouchPoints?: number };
    matchMedia?: (query: string) => { matches: boolean };
  };

  if (scope.wx) return 'mobile';

  try {
    const launch = new URLSearchParams(scope.location?.search ?? '')
      .get('launchPlatform')
      ?.toLowerCase();
    if (launch === 'pc' || launch === 'mobile') return launch;
  } catch {
    /* 无 location 的宿主忽略本级 */
  }

  const touchPoints = scope.navigator?.maxTouchPoints ?? 0;
  const hasTouch = 'ontouchstart' in globalThis || touchPoints > 0;
  if (!hasTouch) return 'pc';

  const coarse =
    typeof scope.matchMedia === 'function'
      ? scope.matchMedia('(pointer: coarse)').matches
      : true;
  return coarse ? 'mobile' : 'pc';
}
