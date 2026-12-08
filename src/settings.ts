/**
 * 玩家无障碍与音画偏好设置（持久化至 localStorage）。
 */

export interface AccessibilityAndAudioSettings {
  /** 背景音乐相对音量 0..1 */
  bgmVolume: number;
  /** 音效相对音量 0..1 */
  sfxVolume: number;
  /** 减少高频闪烁与剧烈光照跳变 */
  reduceFlashing: boolean;
  /** 允许镜头震动与冲刺视场微动 */
  cameraShake: boolean;
}

const SETTINGS_STORAGE_KEY = 'fishy_hajimi_settings_v1';

function detectSystemReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

export function getDefaultSettings(): AccessibilityAndAudioSettings {
  const sysReduced = detectSystemReducedMotion();
  return {
    bgmVolume: 1,
    sfxVolume: 1,
    reduceFlashing: sysReduced,
    cameraShake: !sysReduced,
  };
}

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
}

export function loadGameSettings(): AccessibilityAndAudioSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AccessibilityAndAudioSettings>;
    return {
      bgmVolume: clamp01(parsed.bgmVolume, defaults.bgmVolume),
      sfxVolume: clamp01(parsed.sfxVolume, defaults.sfxVolume),
      reduceFlashing: typeof parsed.reduceFlashing === 'boolean' ? parsed.reduceFlashing : defaults.reduceFlashing,
      cameraShake: typeof parsed.cameraShake === 'boolean' ? parsed.cameraShake : defaults.cameraShake,
    };
  } catch {
    return defaults;
  }
}

export function saveGameSettings(settings: AccessibilityAndAudioSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* 无痕或受限容器忽略存储写入错误 */
  }
}
