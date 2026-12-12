import type { CatId } from './cats';
import { STAGE_TIME_LIMIT_SEC } from './levels';
import type { StallKind } from './types';

export type Locale = 'zh' | 'en';

export const LANG_STORAGE_KEY = 'fishy_hajimi_lang_v1';

type LocaleListener = (locale: Locale) => void;

let currentLocale: Locale = 'zh';
let initialized = false;
const listeners = new Set<LocaleListener>();

export function parseLocaleTag(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === 'zh' || normalized.startsWith('zh-') || normalized.startsWith('zh_')) {
    return 'zh';
  }
  if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
    return 'en';
  }
  return null;
}

export interface DetectLocaleOptions {
  /** 为 true 时在无 URL/本地偏好覆盖下直接使用 fallbackLocale（用于 OpenGame 国际站默认英文） */
  preferFallback?: boolean;
}

/** 判断当前是否运行在 OpenGame 线上托管环境（*.opengame.gg 或 opengame.io 嵌入页） */
export function isOpenGameHosted(): boolean {
  try {
    const host = (window.location.hostname || '').toLowerCase();
    const ref = (document.referrer || '').toLowerCase();
    return (
      /(^|\.)opengame\.(gg|io)$/i.test(host) ||
      /\/\/([^/]*\.)?opengame\.(gg|io)(\/|$)/i.test(ref)
    );
  } catch {
    return false;
  }
}

/**
 * 四级自动语言识别：
 * 1. URL 参数 `?lang=en|zh`（便于分享双语链接与自动化验收）
 * 2. 玩家手动切换并保存在 localStorage 的偏好
 * 3. 若处于 OpenGame 托管环境且无显式偏好，直接默认英文（仍可点击右上角地球按钮切换中文）
 * 4. 其余环境按浏览器/系统语言 `navigator.languages` / `navigator.language` 判定，最后回落 fallbackLocale
 */
export function detectLocale(
  fallbackLocale: Locale = 'en',
  options?: DetectLocaleOptions,
): Locale {
  try {
    const urlLang = parseLocaleTag(new URLSearchParams(window.location.search).get('lang'));
    if (urlLang) return urlLang;
  } catch {
    // 忽略非标准 URL 环境
  }

  try {
    const saved = parseLocaleTag(window.localStorage.getItem(LANG_STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // 忽略无痕/受限存储环境
  }

  if (options?.preferFallback || isOpenGameHosted()) {
    return fallbackLocale;
  }

  try {
    const nav = window.navigator;
    const candidates: string[] = [];
    if (Array.isArray(nav?.languages) && nav.languages.length > 0) {
      candidates.push(...nav.languages);
    }
    if (typeof nav?.language === 'string' && nav.language) {
      candidates.push(nav.language);
    }
    for (const tag of candidates) {
      const cleaned = tag.trim().toLowerCase();
      if (!cleaned) continue;
      if (cleaned === 'zh' || cleaned.startsWith('zh-') || cleaned.startsWith('zh_')) {
        return 'zh';
      }
      return 'en';
    }
  } catch {
    // 忽略受限宿主环境
  }

  return fallbackLocale;
}

function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN';
  document.documentElement.dataset.lang = locale;
  document.title =
    locale === 'en' ? 'Fishy Cat — 3D Alley Fish Heist' : '哈基米偷鱼吃 - Fishy Cat';
}

export function initI18n(fallbackLocale: Locale = 'en', options?: DetectLocaleOptions): Locale {
  currentLocale = detectLocale(fallbackLocale, options);
  initialized = true;
  applyDocumentLocale(currentLocale);
  return currentLocale;
}

export function getLocale(): Locale {
  if (!initialized) {
    currentLocale = detectLocale('en');
    initialized = true;
    applyDocumentLocale(currentLocale);
  }
  return currentLocale;
}

export function isEn(): boolean {
  return getLocale() === 'en';
}

export function setLocale(next: Locale, persist = true): Locale {
  const changed = next !== currentLocale || !initialized;
  currentLocale = next;
  initialized = true;
  if (persist) {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // 忽略受限存储
    }
  }
  applyDocumentLocale(next);
  if (changed) {
    for (const fn of listeners) {
      try {
        fn(next);
      } catch {
        // 隔离单个监听器异常
      }
    }
  }
  return next;
}

export function toggleLocale(): Locale {
  return setLocale(getLocale() === 'en' ? 'zh' : 'en', true);
}

export function subscribeLocale(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 轻量中英双语文本选择助手 */
export function L(zh: string, en: string): string {
  return getLocale() === 'en' ? en : zh;
}

/** 将通关毫秒数格式化为双语竞速时间（zh: 14.28秒 / 02:35.12；en: 14.28s / 02:35.12） */
export function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  const totalSeconds = ms / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(2)}${isEn() ? 's' : '秒'}`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds - mins * 60;
  const minText = String(mins).padStart(2, '0');
  const secText = secs < 10 ? `0${secs.toFixed(2)}` : secs.toFixed(2);
  return `${minText}:${secText}`;
}

export function getStallLabel(kind: StallKind): string {
  switch (kind) {
    case 'fish':
      return L('鱼摊', 'Fish Stall');
    case 'fruit':
      return L('水果摊', 'Fruit Stall');
    case 'veggie':
      return L('蔬菜摊', 'Veggie Stall');
    case 'bakery':
      return L('面包摊', 'Bakery Stall');
  }
}

export interface LocalizedLevelCopy {
  name: string;
  subtitle: string;
  featureTag: string;
}

const LEVEL_EN_COPY: Record<number, LocalizedLevelCopy> = {
  1: {
    name: 'First Heist',
    subtitle: 'Snatch another fish or take the wall. Hit the final ↓ to send your catch home.',
    featureTag: `Chain Heist · ${STAGE_TIME_LIMIT_SEC} seconds`,
  },
  2: {
    name: 'Alley Warmup',
    subtitle: 'Chain the diamond-marked stalls. Use a rolling orange to buy time for a wall run.',
    featureTag: 'Rolling Oranges · Bread Shields',
  },
  3: {
    name: 'Morning Rush',
    subtitle: 'Grab glowing catnip pots for 4s frenzy—bash vendors and snatch fish straight off the stall!',
    featureTag: 'Catnip Frenzy · 4 Stalls',
  },
  4: {
    name: 'Vendor Fury',
    subtitle: 'Catnip pots spawn ahead of paired patrols to smash through bottlenecks, or climb the wall.',
    featureTag: 'Twin Crowds · Catnip Key',
  },
  5: {
    name: 'Wall Hazards',
    subtitle: 'Hop barriers with ↑ and bank on ↓. Use catnip pots before double patrols—golden fish count double!',
    featureTag: 'Wall Blocks · 2x Golden Fish',
  },
  6: {
    name: 'Tight Alley',
    subtitle: 'Clotheslines now span the street! Hit the cross beat to zip across walls and discharge electricity.',
    featureTag: 'Cross-Street Clothesline',
  },
  7: {
    name: 'Market Dash',
    subtitle: 'Vendors now arc red-ring fishnets overhead! Dodge the throw trajectory or counter with fruit & veggie stalls.',
    featureTag: 'Net Throws · Clothesline Escape',
  },
  8: {
    name: 'Bolt Weave',
    subtitle: 'Hanging sheets block the clothesline midpoint—hit gold ↑ to hop mid-cross before banking!',
    featureTag: 'Mid-Rope Sheet · Fast Wall',
  },
  9: {
    name: 'Full Pursuit',
    subtitle: 'High-pressure net volleys and dense patrols! Smash produce stalls while vendors wind up for +1 fish.',
    featureTag: 'Relentless Nets · Produce Counter',
  },
  10: {
    name: 'Boss Showdown',
    subtitle: 'Boss opens with an earth-shaking stomp! Steal fish & dash on the wall to chip all 10 HP—produce only pushes him back!',
    featureTag: 'Final Boss · 10 HP Fish Heist',
  },
};

export function getLocalizedLevelCopy(
  level: number,
  zhFallback: LocalizedLevelCopy,
): LocalizedLevelCopy {
  if (!isEn()) return zhFallback;
  return LEVEL_EN_COPY[level] ?? zhFallback;
}

export interface LocalizedCatCopy {
  name: string;
  breedLabel: string;
  tagline: string;
}

const CAT_EN_COPY: Record<CatId, LocalizedCatCopy> = {
  yuzi: {
    name: 'Yuzu',
    breedLabel: 'Orange Tabby',
    tagline: 'Chubby, short-legged orange tabby grinning wide—the born fish bandit!',
  },
  lizi: {
    name: 'Chestnut',
    breedLabel: 'Siamese',
    tagline: 'Big ears, sapphire eyes, sleek caramel legs—a clever little noble.',
  },
  fantuan: {
    name: 'Onigiri',
    breedLabel: 'Tuxedo Cat',
    tagline: 'Side-swept bangs, emerald eyes, and a dark lightning streak across the lane!',
  },
  yuyuan: {
    name: 'Taro',
    breedLabel: 'British Shorthair',
    tagline: 'Round blue-gray puffball with calm amber eyes ruling the whole lane.',
  },
  yunduo: {
    name: 'Cloud',
    breedLabel: 'Snowy Longhair',
    tagline: 'Fluffy snowy longhair legend unlocked by collecting all 9 achievement coins!',
  },
};

export function getLocalizedCatCopy(
  catId: CatId,
  zhFallback: LocalizedCatCopy,
): LocalizedCatCopy {
  if (!isEn()) return zhFallback;
  return CAT_EN_COPY[catId] ?? zhFallback;
}
