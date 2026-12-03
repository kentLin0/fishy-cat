import type { InputPlatform } from '../input/input-platform';
import type { LogicalSize } from './viewport';

export interface ExclusionRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface SafeAreaManager {
  update(viewportW: number, viewportH: number): void;
  getExclusions(): readonly ExclusionRect[];
  getDeviceInsets(): SafeAreaInsets;
  dispose(): void;
}

/** 矩形相交判断（均在同一坐标系下） */
export function rectsIntersect(a: ExclusionRect, b: ExclusionRect): boolean {
  return (
    a.width > 0 &&
    a.height > 0 &&
    b.width > 0 &&
    b.height > 0 &&
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * 触控起手判定：按容器本地 CSS 像素检查落点是否位于任意排除矩形内。
 * 同一套判定覆盖竖屏顶部避让带与横屏左上/右上宿主遮挡区。
 */
export function canStartGesture(
  point: { x: number; y: number },
  exclusions: readonly ExclusionRect[],
): boolean {
  return !exclusions.some(
    ({ x, y, width, height }) =>
      point.x >= x && point.x < x + width && point.y >= y && point.y < y + height,
  );
}

/** 容器本地 CSS 坐标矩形 → #ui-stage 逻辑坐标矩形 */
export function cssRectToLogical(rect: ExclusionRect, logical: LogicalSize): ExclusionRect {
  const s = Math.max(0.0001, logical.scale);
  return {
    x: (rect.x - logical.offsetX) / s,
    y: (rect.y - logical.offsetY) / s,
    width: rect.width / s,
    height: rect.height / s,
  };
}

/** #ui-stage 逻辑坐标矩形 → 容器本地 CSS 坐标矩形 */
export function logicalRectToCss(rect: ExclusionRect, logical: LogicalSize): ExclusionRect {
  const s = Math.max(0.0001, logical.scale);
  return {
    x: rect.x * s + logical.offsetX,
    y: rect.y * s + logical.offsetY,
    width: rect.width * s,
    height: rect.height * s,
  };
}

/** 把视口 clientX/clientY 映射到游戏容器本地 CSS 像素坐标（兼容平移与宿主等比缩放） */
export function clientPointToContainerCss(
  container: HTMLElement,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const rect = container.getBoundingClientRect();
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const scaleX = rect.width > 0 && cw > 0 ? rect.width / cw : 1;
  const scaleY = rect.height > 0 && ch > 0 ? rect.height / ch : 1;
  return {
    x: (clientX - rect.left) / scaleX,
    y: (clientY - rect.top) / scaleY,
  };
}

function clampRectToContainer(
  rect: ExclusionRect,
  viewportW: number,
  viewportH: number,
): ExclusionRect | null {
  const x1 = Math.max(0, Math.min(viewportW, rect.x));
  const y1 = Math.max(0, Math.min(viewportH, rect.y));
  const x2 = Math.max(0, Math.min(viewportW, rect.x + rect.width));
  const y2 = Math.max(0, Math.min(viewportH, rect.y + rect.height));
  const width = x2 - x1;
  const height = y2 - y1;
  if (width <= 0 || height <= 0) return null;
  return { x: x1, y: y1, width, height };
}

/**
 * 统一设备安全区与移动端宿主遮挡回退管理器。
 *
 * 依据 device-safe-area.md：
 * - 无可信宿主实时遮挡数据时，仅在移动端使用工程回退矩形（已包含缓冲，不再加 12 CSS px）：
 *   - 竖屏：从顶边起 120 CSS px，全宽；
 *   - 横屏：左上 96×96 CSS px，右上 240×96 CSS px，顶部中间保留可用。
 * - 设备 env(safe-area-inset-*) 独立加入排除矩形列表，重叠区域求交时只扣一次，不累加高度。
 * - PC 端不应用移动端宿主回退值，仅保留实际设备安全区。
 */
export interface SafeAreaOptions {
  /**
   * 是否在移动端启用小游戏/App 宿主顶部胶囊避让回退矩形（竖屏 120px / 横屏左右上角）。
   * - Craft / 手 Q / 微信小游戏壳：true；
   * - 独立手机浏览器 / OpenGame Web：false（仅遵循真实设备 env(safe-area-inset-*)）。
   */
  hostOverlayFallback?: boolean;
}

export function createSafeAreaManager(
  container: HTMLElement,
  platform: InputPlatform,
  options?: SafeAreaOptions,
): SafeAreaManager {
  const useHostOverlayFallback = options?.hostOverlayFallback ?? true;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, {
    position: 'fixed',
    inset: '0',
    paddingTop: 'env(safe-area-inset-top, 0px)',
    paddingRight: 'env(safe-area-inset-right, 0px)',
    paddingBottom: 'env(safe-area-inset-bottom, 0px)',
    paddingLeft: 'env(safe-area-inset-left, 0px)',
    visibility: 'hidden',
    pointerEvents: 'none',
    zIndex: '-1',
  });
  container.appendChild(probe);

  let insets: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  let exclusions: ExclusionRect[] = [];

  const readInsets = (): SafeAreaInsets => {
    const style = window.getComputedStyle(probe);
    const parse = (val: string): number => {
      const n = Number.parseFloat(val);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    return {
      top: parse(style.paddingTop),
      right: parse(style.paddingRight),
      bottom: parse(style.paddingBottom),
      left: parse(style.paddingLeft),
    };
  };

  return {
    update(viewportW: number, viewportH: number): void {
      if (!(viewportW > 0) || !(viewportH > 0)) return;
      insets = readInsets();

      const next: ExclusionRect[] = [];
      const push = (rect: ExclusionRect): void => {
        const clamped = clampRectToContainer(rect, viewportW, viewportH);
        if (clamped) next.push(clamped);
      };

      // 设备刘海 / 状态栏 / 底部手势条（按独立矩形记录）
      if (insets.top > 0) {
        push({ x: 0, y: 0, width: viewportW, height: insets.top });
      }
      if (insets.bottom > 0) {
        push({ x: 0, y: viewportH - insets.bottom, width: viewportW, height: insets.bottom });
      }
      if (insets.left > 0) {
        push({ x: 0, y: 0, width: insets.left, height: viewportH });
      }
      if (insets.right > 0) {
        push({ x: viewportW - insets.right, y: 0, width: insets.right, height: viewportH });
      }

      // 移动端宿主悬浮控件工程回退避让矩形（仅宿主壳模式启用；已含缓冲，不再追加 12 CSS px）
      if (platform === 'mobile' && useHostOverlayFallback) {
        const isPortrait = viewportW < viewportH;
        if (isPortrait) {
          push({ x: 0, y: 0, width: viewportW, height: 120 });
        } else {
          // 实测横屏左上角同时存在圆形返回键與全屏切换键（合计约 140×72 CSS px），预留 152×88 完整避让
          push({ x: 0, y: 0, width: 152, height: 88 });
          push({ x: viewportW - 240, y: 0, width: 240, height: 96 });
        }
      }

      exclusions = next;
    },
    getExclusions(): readonly ExclusionRect[] {
      return exclusions;
    },
    getDeviceInsets(): SafeAreaInsets {
      return { ...insets };
    },
    dispose(): void {
      probe.remove();
      exclusions = [];
    },
  };
}
