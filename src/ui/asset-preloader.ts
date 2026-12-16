import {
  CAT_FIGURE_ART,
  HOME_BOOT_IMAGES,
  HOME_UI_ART,
  LEVEL_CARD_ART,
  RANK_UI_ART,
  VIRAL_UI_ART,
  WANTED_ROOF_PAW_ART,
} from './home-art';
import { HUD_ICONS, HUD_PRELOAD_URLS } from './hud-art';
import { STALL_ART } from './stall-modal';
import shopBackgroundUrl from '../assets/ui/shop/shop-background.webp';

// 模式卡与首页核心素材在首屏加载；实战 HUD 贴图移入首屏揭幕后高优先级低并发队列，不抢占首屏通道。
const BOOT_IMAGES = [...HOME_BOOT_IMAGES];

// 首屏揭幕后高优先级预加载 HUD、结算框与猫舍背景，杜绝弹出瞬间短暂空白。
const SECONDARY_URGENT_IMAGES: readonly string[] = [
  shopBackgroundUrl,
  ...HUD_PRELOAD_URLS,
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
  ...Object.values(VIRAL_UI_ART),
  ...Object.values(CAT_FIGURE_ART),
  ...Object.values(WANTED_ROOF_PAW_ART),
];

// 常驻持有已解码图片实例，避免浏览器在未打开弹窗前把离屏解码缓存回收；HMR/卸载时统一释放。
const preloadedSecondaryImages: HTMLImageElement[] = [];
const warmedUrls = new Set<string>();
let secondaryPreloadPromise: Promise<void> | null = null;
let idleUiPreloadPromise: Promise<void> | null = null;
let backgroundPreloadPaused = false;
const backgroundPreloadWaiters: Array<() => void> = [];

/** 清理全局预加载图片强引用（供 HMR/销毁释放内存）。 */
export function disposePreloadedImages(): void {
  preloadedSecondaryImages.length = 0;
  warmedUrls.clear();
  secondaryPreloadPromise = null;
  idleUiPreloadPromise = null;
}

/** 暂停或恢复后台二级资源/模型预加载，在规则演示视频播放时让出 HTTP 连接槽位。 */
export function setBackgroundPreloadPaused(paused: boolean): void {
  backgroundPreloadPaused = paused;
  if (!paused && backgroundPreloadWaiters.length > 0) {
    const waiters = backgroundPreloadWaiters.splice(0, backgroundPreloadWaiters.length);
    for (const resolve of waiters) resolve();
  }
}

export function waitIfBackgroundPreloadPaused(): Promise<void> {
  if (!backgroundPreloadPaused) return Promise.resolve();
  return new Promise((resolve) => {
    backgroundPreloadWaiters.push(resolve);
  });
}

/** 按受控并发度顺序执行后台任务，每步开始前支持暂停让路。 */
export async function runPausedQueue<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));
  const runWorker = async (): Promise<void> => {
    while (nextIdx < items.length) {
      await waitIfBackgroundPreloadPaused();
      const idx = nextIdx++;
      if (idx >= items.length) return;
      try {
        await worker(items[idx]);
      } catch {
        /* 后台预加载单条失败不中断队列 */
      }
    }
  };
  await Promise.all(Array.from({ length: workerCount }, runWorker));
}

function appendRetryParam(url: string, attempt: number): string {
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) return url;
  const hashIdx = url.indexOf('#');
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : '';
  const raw = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const cleaned = raw
    .replace(/([?&])_iretry=\d+(&?)/, (_, prefix: string, trailing: string) =>
      trailing ? prefix : '',
    )
    .replace(/[?&]$/, '');
  const sep = cleaned.includes('?') ? '&' : '?';
  return `${cleaned}${sep}_iretry=${attempt}${hash}`;
}

/**
 * 激活容器内延迟加载的结算图片，并在检测到偶发弱网失败（naturalWidth === 0）时自动加参数重试。
 */
export function retryBrokenImages(root: ParentNode, maxRetries = 2): void {
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
    const deferred = img.dataset.src;
    if (deferred) {
      img.dataset.retrySrc = deferred;
      img.removeAttribute('loading');
      img.decoding = 'async';
      img.src = deferred;
      delete img.dataset.src;
      continue;
    }
    if (!img.complete) continue;
    if (img.naturalWidth > 0) {
      delete img.dataset.retryCount;
      continue;
    }
    const baseSrc = img.dataset.retrySrc || img.getAttribute('src') || '';
    if (!baseSrc) continue;
    const count = Number(img.dataset.retryCount || '0');
    if (count >= maxRetries) continue;
    const next = count + 1;
    img.dataset.retryCount = String(next);
    img.src = appendRetryParam(baseSrc, next);
  }
}

function attachDomImageSelfHeal(img: HTMLImageElement): void {
  if (img.dataset.selfHealBound === '1') return;
  img.dataset.selfHealBound = '1';
  img.addEventListener('load', () => {
    delete img.dataset.retryCount;
  });
  img.addEventListener('error', () => {
    const count = Number(img.dataset.retryCount || '0');
    if (count >= 1) return;
    const baseSrc = img.dataset.retrySrc || img.getAttribute('src') || '';
    if (!baseSrc) return;
    const next = count + 1;
    img.dataset.retryCount = String(next);
    window.setTimeout(() => {
      if (!img.isConnected) return;
      if (img.complete && img.naturalWidth === 0) {
        img.src = appendRetryParam(baseSrc, next);
      }
    }, 1200);
  });
}

function warmUrlList(urls: readonly string[], concurrency = 2): Promise<void> {
  const targets = urls.filter((url) => Boolean(url) && !url.startsWith('data:') && !warmedUrls.has(url));
  return runPausedQueue(targets, concurrency, async (url) => {
    if (warmedUrls.has(url)) return;
    warmedUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    preloadedSecondaryImages.push(img);
    await waitImageDecoded(img);
  });
}

/**
 * 在首屏渲染就绪后按低并发队列激活结算弹窗的 data-src 并预解码二级界面资源，
 * 支持在播放规则演示视频时暂停让路，并在偶发弱网失败时自愈重试。
 */
export function preloadSecondaryUiAssets(uiRoot: HTMLElement): Promise<void> {
  if (secondaryPreloadPromise) return secondaryPreloadPromise;

  const deferredImgs = Array.from(uiRoot.querySelectorAll<HTMLImageElement>('img[data-src]')).filter(
    (img) => !img.closest('.shop-stage'),
  );
  secondaryPreloadPromise = runPausedQueue(deferredImgs, 2, async (img) => {
    const src = img.dataset.src;
    if (!src) return;
    img.dataset.retrySrc = src;
    attachDomImageSelfHeal(img);
    img.removeAttribute('loading');
    img.decoding = 'async';
    img.src = src;
    delete img.dataset.src;
    warmedUrls.add(src);
    preloadedSecondaryImages.push(img);
    await waitImageDecoded(img);
  })
    .then(() => warmUrlList(SECONDARY_URGENT_IMAGES, 2))
    .then(() => undefined);

  return secondaryPreloadPromise;
}

/** 揭幕稳定数秒后按低并发错峰静默预热选关与排行榜次级贴图。 */
export function preloadIdleUiAssets(): Promise<void> {
  if (idleUiPreloadPromise) return idleUiPreloadPromise;
  idleUiPreloadPromise = warmUrlList(SECONDARY_IDLE_IMAGES, 1);
  return idleUiPreloadPromise;
}

export interface WeightedPreloadTask {
  promise: Promise<unknown>;
  weightBytes: number;
}

export interface AssetPreloadOptions {
  uiRoot: HTMLElement;
  extraTasks?: ReadonlyArray<Promise<unknown>>;
  weightedTasks?: ReadonlyArray<WeightedPreloadTask>;
  timeoutMs?: number;
  onProgress?: (loaded: number, total: number) => void;
  onByteProgress?: (
    loadedBytes: number,
    totalBytes: number,
    loadedCount: number,
    totalCount: number,
  ) => void;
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

export function preloadGameVisualAssets({
  uiRoot,
  extraTasks = [],
  weightedTasks = [],
  timeoutMs = 15000,
  onProgress,
  onByteProgress,
}: AssetPreloadOptions): AssetPreloadHandle {
  // 复用页面上的实际图片；不再给几十张隐藏图片制造另一套常驻、高优先级 DOM。
  const nodes = new Map(Array.from(uiRoot.querySelectorAll<HTMLImageElement>('img[src]'), img => [img.src, img]));
  const items: WeightedPreloadTask[] = BOOT_IMAGES.map(url => {
    warmedUrls.add(url);
    if (url.startsWith('data:')) {
      const existingDataNode = nodes.get(url);
      return {
        promise: existingDataNode
          ? (preloadedSecondaryImages.push(existingDataNode), waitImageDecoded(existingDataNode))
          : Promise.resolve(),
        weightBytes: 1_000,
      };
    }
    const existing = nodes.get(new URL(url, document.baseURI).href);
    const promise = existing
      ? (preloadedSecondaryImages.push(existing), waitImageDecoded(existing))
      : (() => {
          const img = new Image();
          img.decoding = 'async';
          img.src = url;
          preloadedSecondaryImages.push(img);
          return waitImageDecoded(img);
        })();
    return { promise, weightBytes: 85_000 };
  });
  if (document.fonts) {
    // 若中文/大型字体仍在下载，给 600ms 宽限窗口后即允许揭幕并由 CSS font-display: swap 异步替换，避免 709KB woff2 拖慢英文/冷启首屏
    items.push({
      promise: Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 600);
        }),
      ]),
      weightBytes: 60_000,
    });
  }
  for (const extra of extraTasks) {
    items.push({ promise: extra, weightBytes: 250_000 });
  }
  for (const wt of weightedTasks) {
    items.push(wt);
  }

  let loaded = 0;
  let loadedBytes = 0;
  let totalBytes = 0;
  for (const it of items) totalBytes += Math.max(1, it.weightBytes);
  let settled = false;
  onProgress?.(0, items.length);
  onByteProgress?.(0, Math.max(1, totalBytes), 0, items.length);
  let finish!: () => void;
  const ready = new Promise<void>(resolve => { finish = resolve; });
  let stallTimer = 0;
  const hardTimeoutMs = Math.max(timeoutMs * 2, 24000);
  const stallTimeoutMs = Math.min(timeoutMs, 10000);
  const done = (): void => {
    if (settled) return;
    settled = true;
    clearTimeout(hardTimeout);
    if (stallTimer) clearTimeout(stallTimer);
    finish();
  };
  const armStallWatchdog = (): void => {
    if (stallTimer) clearTimeout(stallTimer);
    if (settled) return;
    stallTimer = window.setTimeout(done, stallTimeoutMs);
  };
  const hardTimeout = window.setTimeout(done, hardTimeoutMs);
  armStallWatchdog();
  void Promise.allSettled(
    items.map(async (item) => {
      try {
        await item.promise;
      } finally {
        if (!settled) {
          loaded += 1;
          loadedBytes += Math.max(1, item.weightBytes);
          onProgress?.(loaded, items.length);
          onByteProgress?.(loadedBytes, Math.max(1, totalBytes), loaded, items.length);
          armStallWatchdog();
        }
      }
    }),
  ).then(done);
  return { ready, dispose: done };
}
