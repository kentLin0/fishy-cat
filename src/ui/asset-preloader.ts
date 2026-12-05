import { ALL_UI_IMAGE_URLS } from './home-art';
import { HUD_PRELOAD_URLS } from './hud-art';

const PRELOAD_IMAGE_URLS: readonly string[] = [...ALL_UI_IMAGE_URLS, ...HUD_PRELOAD_URLS];

export interface AssetPreloadOptions {
  /** 常驻保活容器宿主（保持微小透明引用，避免浏览器在首页隐藏/切换时回收已解码卡片贴图） */
  warmerHost?: HTMLElement;
  /** 已挂载的 UI 根节点，额外确认页面上真实渲染的所有 <img> 也已 decode 完成 */
  uiRoot?: HTMLElement | null;
  /** 附加异步预加载任务（如 3D 主角猫 GLB），统一纳入外层 Loading 进度与门控 */
  extraTasks?: ReadonlyArray<Promise<unknown>>;
  /** 最大兜底等待时间（ms），防止极端断网场景无限卡死在 Loading 屏 */
  timeoutMs?: number;
  /** 单项完成回调 */
  onProgress?: (loaded: number, total: number) => void;
}

export interface AssetPreloadHandle {
  ready: Promise<void>;
  dispose(): void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function waitNextFrames(count = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = Math.max(1, count);
    const step = (): void => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

async function waitImageLoadedAndDecoded(img: HTMLImageElement): Promise<void> {
  if (!img.complete) {
    await new Promise<void>((resolve) => {
      const done = (): void => {
        img.removeEventListener('load', done);
        img.removeEventListener('error', done);
        resolve();
      };
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  }
  if (img.naturalWidth > 0 && typeof img.decode === 'function') {
    try {
      await img.decode();
    } catch {
      // 某些环境对已解码或中断图像抛错，忽略以免阻断进入游戏
    }
  }
}

async function preloadUiFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.allSettled([
      document.fonts.load("700 28px 'Fredoka'"),
      document.fonts.load("600 24px 'Fredoka'"),
      document.fonts.load("400 28px 'ZCOOL KuaiLe'"),
      document.fonts.ready,
    ]);
  } catch {
    // 忽略受限环境的字体 API 异常
  }
}

/**
 * 全量 UI、10 张裸眼 3D 关卡卡片、离线 Q 版字体与 3D 关键资产预加载解码门控：
 * - 在外层 `#app-loading` 退场前把全部图片下载并 decode 到内存；
 * - 通过 1×1 透明常驻保活层锁定解码缓存，根治外网首进丢卡片、切关或返首页重新解码闪白问题。
 */
export function preloadGameVisualAssets(options: AssetPreloadOptions = {}): AssetPreloadHandle {
  const { warmerHost, uiRoot, extraTasks = [], timeoutMs = 15000, onProgress } = options;

  const warmerEl = document.createElement('div');
  warmerEl.id = 'ui-asset-warmer';
  warmerEl.setAttribute('aria-hidden', 'true');
  warmerEl.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1;';
  (warmerHost ?? document.body).append(warmerEl);

  const pinnedImages: HTMLImageElement[] = [];
  const total = PRELOAD_IMAGE_URLS.length + 1 + extraTasks.length;
  let loaded = 0;

  const markOneDone = (): void => {
    loaded = Math.min(total, loaded + 1);
    onProgress?.(loaded, total);
  };

  onProgress?.(0, total);

  // 1. 预加载并解码全部 UI、HUD 切图与关卡卡片贴图，同时挂在保活层防回收
  const imagePromises = PRELOAD_IMAGE_URLS.map((url) => {
    const img = document.createElement('img');
    img.alt = '';
    img.width = 1;
    img.height = 1;
    img.loading = 'eager';
    img.decoding = 'async';
    img.setAttribute('fetchpriority', 'high');
    img.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;';
    img.src = url;
    warmerEl.append(img);
    pinnedImages.push(img);
    return waitImageLoadedAndDecoded(img).finally(markOneDone);
  });

  // 2. 预加载中英两套离线 Q 版艺术字体
  const fontsPromise = preloadUiFonts().finally(markOneDone);

  // 3. 附加任务（例如 3D 橘猫 GLB）
  const extraPromises = extraTasks.map((task) => task.catch(() => {}).finally(markOneDone));

  // 4. 确认已经挂进 #ui-root 的真实卡片与按钮 <img> 也全部 decode 完成
  const domImgs = uiRoot
    ? Array.from(uiRoot.querySelectorAll<HTMLImageElement>('img')).filter((img) =>
        Boolean(img.getAttribute('src')),
      )
    : [];
  const domImgPromises = domImgs.map((img) => waitImageLoadedAndDecoded(img));

  const allReady = Promise.all([
    ...imagePromises,
    fontsPromise,
    ...extraPromises,
    ...domImgPromises,
  ]).then(async () => {
    // 留出 2 帧合成缓冲（后台标签页下用 120ms 兜底防 rAF 暂停卡住）
    await Promise.race([waitNextFrames(2), delay(120)]);
  });

  const ready = Promise.race([allReady, delay(timeoutMs)]).then(() => undefined);

  return {
    ready,
    dispose(): void {
      pinnedImages.length = 0;
      warmerEl.remove();
    },
  };
}
