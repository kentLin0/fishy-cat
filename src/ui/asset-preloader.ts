import { HOME_BOOT_IMAGES } from './home-art';
import { HUD_ICONS } from './hud-art';

// 模式卡上的小图标也属于首屏；结算、排行榜、实战 HUD 不应抢这批资源的带宽或解码时间。
const BOOT_IMAGES = [...HOME_BOOT_IMAGES, HUD_ICONS.paw, HUD_ICONS.clock, HUD_ICONS.bolt, HUD_ICONS.trophy];

export interface AssetPreloadOptions {
  uiRoot: HTMLElement;
  extraTasks?: ReadonlyArray<Promise<unknown>>;
  timeoutMs?: number;
  onProgress?: (loaded: number, total: number) => void;
}

export interface AssetPreloadHandle {
  ready: Promise<void>;
  dispose(): void;
}

/** Safari 等环境可能不支持 decode；等 load/error 也能避免切换到尚未加载的图片。 */
export async function waitImageDecoded(img: HTMLImageElement): Promise<void> {
  if (typeof img.decode === 'function') {
    try { await img.decode(); return; } catch { /* 解码接口被拒绝时退回 load/error */ }
  }
  if (!img.complete) await new Promise<void>((resolve) => {
    const done = (): void => {
      img.removeEventListener('load', done);
      img.removeEventListener('error', done);
      resolve();
    };
    img.addEventListener('load', done);
    img.addEventListener('error', done);
  });
}

export function preloadGameVisualAssets({ uiRoot, extraTasks = [], timeoutMs = 15000, onProgress }: AssetPreloadOptions): AssetPreloadHandle {
  // 复用页面上的实际图片；不再给几十张隐藏图片制造另一套常驻、高优先级 DOM。
  const nodes = new Map(Array.from(uiRoot.querySelectorAll<HTMLImageElement>('img[src]'), img => [img.src, img]));
  const tasks: Promise<unknown>[] = BOOT_IMAGES.map(url => {
    const existing = nodes.get(new URL(url, document.baseURI).href);
    if (existing) return waitImageDecoded(existing);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    return waitImageDecoded(img);
  });
  if (document.fonts) tasks.push(document.fonts.ready);
  tasks.push(...extraTasks);

  let loaded = 0;
  let settled = false;
  onProgress?.(0, tasks.length);
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  const done = (): void => {
    settled = true;
    clearTimeout(timeout);
    finish();
  };
  const timeout = window.setTimeout(done, timeoutMs);
  void Promise.allSettled(tasks.map(async task => {
    try { await task; } finally { if (!settled) onProgress?.(++loaded, tasks.length); }
  })).then(done);
  return { ready, dispose: done };
}
