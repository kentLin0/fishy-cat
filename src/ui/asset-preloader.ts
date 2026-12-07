import { HOME_BOOT_IMAGES, HOME_UI_ART, LEVEL_CARD_ART, RANK_UI_ART } from './home-art';
import { HUD_ICONS, HUD_PRELOAD_URLS } from './hud-art';
import { STALL_ART } from './stall-modal';

// 模式卡与实战 HUD 卡片底框、图标、进度条在首屏加载期间即完成下载与同步解码，保证首次进关零透明延迟。
const BOOT_IMAGES = [...HOME_BOOT_IMAGES, ...HUD_PRELOAD_URLS];

// 首屏揭幕后高优先级预加载结算框、按钮资源，杜绝弹出瞬间短暂空白。
const SECONDARY_URGENT_IMAGES: readonly string[] = [
  ...Object.values(STALL_ART),
  HOME_UI_ART.btnOrangeWood,
  HOME_UI_ART.btnReplayWood,
  HOME_UI_ART.btnCloseWood,
  HOME_UI_ART.btnArrowLeft,
  HOME_UI_ART.badgeLock,
  HOME_UI_ART.badgeCleared,
];

const SECONDARY_IDLE_IMAGES: readonly string[] = [
  ...Object.values(RANK_UI_ART),
  ...Object.values(LEVEL_CARD_ART),
];

// 常驻持有已解码图片实例，避免浏览器在未打开弹窗前把离屏解码缓存回收。
const preloadedSecondaryImages: HTMLImageElement[] = [];
let secondaryPreloadPromise: Promise<void> | null = null;

function warmUrlList(urls: readonly string[]): Promise<void> {
  return Promise.allSettled(
    urls.map((url) => {
      const img = new Image();
      img.decoding = 'sync';
      img.src = url;
      preloadedSecondaryImages.push(img);
      return waitImageDecoded(img);
    }),
  ).then(() => undefined);
}

/**
 * 在首屏渲染就绪后立即激活结算弹窗的 data-src 并预解码二级界面资源，
 * 保证玩家在过关、翻车、打开选关或排行榜时零白屏、零闪烁。
 */
export function preloadSecondaryUiAssets(uiRoot: HTMLElement): Promise<void> {
  if (secondaryPreloadPromise) return secondaryPreloadPromise;

  const pendingDomTasks: Promise<unknown>[] = [];
  for (const img of uiRoot.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    const src = img.dataset.src;
    if (!src) continue;
    img.removeAttribute('loading');
    img.decoding = 'sync';
    img.src = src;
    delete img.dataset.src;
    preloadedSecondaryImages.push(img);
    pendingDomTasks.push(waitImageDecoded(img));
  }

  secondaryPreloadPromise = Promise.allSettled([
    ...pendingDomTasks,
    warmUrlList(SECONDARY_URGENT_IMAGES),
  ])
    .then(() => warmUrlList(SECONDARY_IDLE_IMAGES))
    .then(() => undefined);

  return secondaryPreloadPromise;
}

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
    if (existing) {
      preloadedSecondaryImages.push(existing);
      return waitImageDecoded(existing);
    }
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
    preloadedSecondaryImages.push(img);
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
