/**
 * 玩家无障碍、键位自定义与音画偏好设置（持久化至 localStorage）。
 */

export type RemappableAction = 'moveLeft' | 'moveRight' | 'hopTable' | 'jumpWall' | 'dropWall';
export type TouchControlsMode = 'auto' | 'on' | 'off';

export interface KeyBindingMap {
  moveLeft: string;
  moveRight: string;
  hopTable: string;
  jumpWall: string;
  dropWall: string;
}

export const DEFAULT_KEY_BINDINGS: Readonly<KeyBindingMap> = {
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  hopTable: 'Space',
  jumpWall: 'KeyW',
  dropWall: 'KeyS',
};

const FORBIDDEN_REMAP_CODES = new Set([
  'Escape',
  'Tab',
  'Enter',
  'NumpadEnter',
  'KeyP',
  'KeyM',
  'KeyH',
  'MetaLeft',
  'MetaRight',
  'ContextMenu',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

export function isValidCustomKeyCode(code: string): boolean {
  if (!code || FORBIDDEN_REMAP_CODES.has(code)) return false;
  if (/^F([1-9]|1[0-2])$/.test(code)) return false;
  return (
    /^Key[A-Z]$/.test(code) ||
    /^Digit[0-9]$/.test(code) ||
    code === 'Space' ||
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'ControlLeft' ||
    code === 'ControlRight' ||
    code === 'AltLeft' ||
    code === 'AltRight' ||
    /^Numpad[0-9]$/.test(code) ||
    /^(Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight)$/.test(code)
  );
}

/**
 * 为指定动作重设按键，若新键正被另一动作占用则自动与原动作互换（Swap），
 * 确保 4 项核心操作永远两两互不冲突且不留空。返回 null 表示系统保留键不可绑定。
 */
export function assignKeyBindingWithSwap(
  current: KeyBindingMap,
  action: RemappableAction,
  rawCode: string,
): KeyBindingMap | null {
  if (!isValidCustomKeyCode(rawCode)) return null;
  const next: KeyBindingMap = { ...current };
  const prevCode = current[action];
  if (prevCode === rawCode) return next;
  const actions: RemappableAction[] = ['moveLeft', 'moveRight', 'hopTable', 'jumpWall', 'dropWall'];
  for (const other of actions) {
    if (other !== action && next[other] === rawCode) {
      next[other] = prevCode;
      break;
    }
  }
  next[action] = rawCode;
  return next;
}

export function formatKeyCodeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'Ctrl';
  if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
  if (code === 'Space') return 'Space';
  return code;
}

export interface AccessibilityAndAudioSettings {
  /** 背景音乐相对音量 0..1 */
  bgmVolume: number;
  /** 音效相对音量 0..1 */
  sfxVolume: number;
  /** 减少高频闪烁与剧烈光照跳变 */
  reduceFlashing: boolean;
  /** 允许镜头震动与冲刺视场微动 */
  cameraShake: boolean;
  /** 墙头节拍音频延迟校准 (-150..+150 ms) */
  audioOffsetMs: number;
  /** 宽松墙头节拍判定窗口（适度放宽上墙按拍容错） */
  relaxedWallBeat: boolean;
  /** 纯净无 HUD 视野模式 */
  zeroHud: boolean;
  /** 手柄左摇杆死区 (0.10..0.35) */
  gamepadDeadzone: number;
  /** 轻松跑酷模式：贴近鱼摊自动顺鱼 + 移动端墙头滑动手势（移动端默认开启，PC 默认关闭） */
  easyParkourMode: boolean;
  /** 记录用户是否主动改过轻松跑酷开关，未手动修改前随平台自动取默认值 */
  easyParkourUserSet: boolean;
  /** 屏幕虚拟触控按钮模式：auto（真触屏或<=600px窄竖屏开启）/ on / off */
  touchControlsMode: TouchControlsMode;
  /** 自定义 PC 主按键映射（方向键作为辅助保底始终可用） */
  keyBindings: KeyBindingMap;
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
    audioOffsetMs: 0,
    relaxedWallBeat: false,
    zeroHud: false,
    gamepadDeadzone: 0.2,
    easyParkourMode: false,
    easyParkourUserSet: false,
    touchControlsMode: 'auto',
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

/** 根据运行平台解析当前是否启用轻松跑酷模式：用户未手动切换过时移动端默认开启、PC 默认关闭 */
export function resolveEasyParkourMode(
  settings: AccessibilityAndAudioSettings,
  platform: 'pc' | 'mobile',
): boolean {
  if (settings.easyParkourUserSet) return Boolean(settings.easyParkourMode);
  return platform === 'mobile';
}

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
}

function clampAudioOffsetMs(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v / 10) * 10 : fallback;
  return Math.max(-150, Math.min(150, n));
}

function clampDeadzone(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 20) / 20 : fallback;
  return Math.max(0.1, Math.min(0.35, n));
}

function sanitizeKeyBindings(raw: unknown): KeyBindingMap {
  let result: KeyBindingMap = { ...DEFAULT_KEY_BINDINGS };
  if (!raw || typeof raw !== 'object') return result;
  const obj = raw as Partial<Record<RemappableAction, unknown>>;
  // 旧版默认 jumpWall 为 Space；升级到「Space 上桌 + W/↑ 上墙」时自动迁移老存档避免锁死
  const isLegacyDefault = obj.hopTable === undefined && obj.jumpWall === 'Space';
  for (const action of ['moveLeft', 'moveRight', 'hopTable', 'jumpWall', 'dropWall'] as const) {
    if (isLegacyDefault && action === 'jumpWall') continue;
    const val = obj[action];
    if (typeof val === 'string') {
      const updated = assignKeyBindingWithSwap(result, action, val);
      if (updated) result = updated;
    }
  }
  return result;
}

function sanitizeTouchControlsMode(v: unknown, fallback: TouchControlsMode): TouchControlsMode {
  return v === 'auto' || v === 'on' || v === 'off' ? v : fallback;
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
      audioOffsetMs: clampAudioOffsetMs(parsed.audioOffsetMs, defaults.audioOffsetMs),
      relaxedWallBeat: typeof parsed.relaxedWallBeat === 'boolean' ? parsed.relaxedWallBeat : defaults.relaxedWallBeat,
      zeroHud: typeof parsed.zeroHud === 'boolean' ? parsed.zeroHud : defaults.zeroHud,
      gamepadDeadzone: clampDeadzone(parsed.gamepadDeadzone, defaults.gamepadDeadzone),
      easyParkourMode: typeof parsed.easyParkourMode === 'boolean' ? parsed.easyParkourMode : defaults.easyParkourMode,
      easyParkourUserSet: typeof parsed.easyParkourUserSet === 'boolean' ? parsed.easyParkourUserSet : false,
      touchControlsMode: sanitizeTouchControlsMode(parsed.touchControlsMode, defaults.touchControlsMode),
      keyBindings: sanitizeKeyBindings(parsed.keyBindings),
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
