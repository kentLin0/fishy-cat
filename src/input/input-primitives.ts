/**
 * 输入采集原语：键盘状态、虚拟摇杆、语义动作合成。
 */

export interface Keyboard {
  isDown(code: string): boolean;
  wasPressed(code: string): boolean;
  wasReleased(code: string): boolean;
  axis(negative: readonly string[], positive: readonly string[]): number;
  setPreventDefault?(codes: readonly string[]): void;
  endFrame(): void;
  clear(): void;
  dispose(): void;
}

const KEY_TO_CODE: Record<string, string> = {
  ArrowLeft: 'ArrowLeft',
  Left: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Right: 'ArrowRight',
  ArrowUp: 'ArrowUp',
  Up: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  Down: 'ArrowDown',
  ' ': 'Space',
  Spacebar: 'Space',
};

const KEYCODE_TO_CODE: Record<number, string> = {
  13: 'Enter',
  27: 'Escape',
  32: 'Space',
  37: 'ArrowLeft',
  38: 'ArrowUp',
  39: 'ArrowRight',
  40: 'ArrowDown',
  65: 'KeyA',
  68: 'KeyD',
  77: 'KeyM',
  80: 'KeyP',
  82: 'KeyR',
  83: 'KeyS',
  87: 'KeyW',
};

/**
 * 将 DOM 事件 `event.timeStamp`（或 Unix Epoch 毫秒）安全归一到当前页面的 `performance.now()` 坐标轴：
 * 若跨 iframe / 宿主转发导致时间戳偏离当前回调超过 60ms 或落在未来，直接回退到 `now`，防止污染节奏判定。
 */
export function sanitizePressTime(
  stamp: number,
  now = performance.now(),
  timeOrigin = typeof performance !== 'undefined' ? performance.timeOrigin : 0,
): number {
  const raw = stamp > 1e12 ? stamp - timeOrigin : stamp;
  return Number.isFinite(raw) && raw >= now - 60 && raw <= now ? raw : now;
}

/**
 * 将浏览器/WebView 派发的 KeyboardEvent 归一化为标准 `KeyboardEvent.code`：
 * - 优先把方向键及关闭 NumLock 后的小键盘方向键统一归并到 Arrow* / Space；
 * - 兼容中文输入法下保有 `event.code` 或部分宿主只传 `event.key` / `keyCode` 的场景。
 */
export function normalizeKeyboardCode(
  event: Pick<KeyboardEvent, 'code' | 'key' | 'keyCode' | 'which'>,
): string {
  const mappedKey = KEY_TO_CODE[event.key];
  if (mappedKey) return mappedKey;

  if (event.code && event.code !== 'Unidentified') {
    return event.code;
  }

  if (/^[a-zA-Z]$/.test(event.key)) {
    return `Key${event.key.toUpperCase()}`;
  }
  if (event.key === 'Escape' || event.key === 'Esc') return 'Escape';
  if (event.key === 'Enter') return 'Enter';

  const legacyCode = event.keyCode || event.which || 0;
  return KEYCODE_TO_CODE[legacyCode] ?? '';
}

export interface KeyboardOptions {
  /** 失焦时清空按键，默认与 target 相同 */
  blurTarget?: EventTarget;
  /** 页面隐藏时清空按键 */
  visibilityTarget?: Document;
  /** 需要阻止浏览器默认行为的 `event.code`（如方向键滚动、空格翻页） */
  preventDefault?: readonly string[];
  /** 焦点在输入框上时忽略按键，默认 true；聚焦在按钮上仅拦截 Space/Enter，放行方向键与 WASD */
  ignoreEditable?: boolean;
  onPress?: (code: string, timeStamp: number) => void;
  onClear?: () => void;
}

const TEXT_INPUT_TAG = /^(INPUT|TEXTAREA|SELECT)$/;

export function createKeyboard(target: EventTarget, options: KeyboardOptions = {}): Keyboard {
  const { blurTarget = target, visibilityTarget, preventDefault = [], ignoreEditable = true } = options;
  const held = new Set<string>();
  const pressed = new Set<string>();
  const released = new Set<string>();
  const blocked = new Set(preventDefault);
  const clear = (): void => {
    for (const code of held) released.add(code);
    held.clear();
    pressed.clear();
    options.onClear?.();
  };
  const onDown = (event: Event): void => {
    const ke = event as KeyboardEvent;
    const code = normalizeKeyboardCode(ke);
    if (!code) return;
    const node = event.target as HTMLElement | null;
    if (ignoreEditable) {
      if (node?.isContentEditable || TEXT_INPUT_TAG.test(node?.tagName ?? '')) return;
      if (node?.tagName === 'BUTTON' && (code === 'Space' || code === 'Enter')) return;
    }
    if (blocked.has(code)) event.preventDefault();
    if (!held.has(code) && !ke.repeat) {
      pressed.add(code);
      options.onPress?.(code, event.timeStamp);
    }
    held.add(code);
  };
  const onUp = (event: Event): void => {
    const ke = event as KeyboardEvent;
    const code = normalizeKeyboardCode(ke);
    if (code && held.delete(code)) released.add(code);
    if (ke.code && ke.code !== code && held.delete(ke.code)) released.add(ke.code);
  };
  const onVisibility = (): void => {
    if (visibilityTarget?.hidden) clear();
  };
  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  blurTarget.addEventListener('blur', clear);
  visibilityTarget?.addEventListener('visibilitychange', onVisibility);
  let disposed = false;
  return {
    isDown: code => held.has(code),
    wasPressed: code => pressed.has(code),
    wasReleased: code => released.has(code),
    axis: (negative, positive) =>
      Number(positive.some(code => held.has(code))) - Number(negative.some(code => held.has(code))),
    setPreventDefault(codes) {
      blocked.clear();
      for (const code of codes) blocked.add(code);
    },
    endFrame() {
      pressed.clear();
      released.clear();
    },
    clear,
    dispose() {
      if (disposed) return;
      disposed = true;
      clear();
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      blurTarget.removeEventListener('blur', clear);
      visibilityTarget?.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

export interface JoystickValue {
  x: number;
  y: number;
  active: boolean;
}

export interface JoystickOptions {
  /** 满偏半径（设计像素），默认 60 */
  radius?: number;
  /** 死区比例 [0, 1)，死区内位移输出 0，默认 0.12 */
  deadZone?: number;
  /** true：按下点为原点；false：元素中心为原点。默认 true */
  floating?: boolean;
  /** 设计像素 → CSS 像素的缩放系数，每次 move 时读取 */
  scale?: () => number;
  /** 认领触点前检查起点是否被宿主或设备遮挡排除 */
  canStart?: (origin: { x: number; y: number }) => boolean;
  /** 仅接受新触点后调用；坐标为 CSS client 像素，与输入原点一致 */
  onStart?: (origin: { x: number; y: number }) => void;
  onChange?: (value: JoystickValue) => void;
  /** 失焦时复位 */
  blurTarget?: EventTarget;
}

export interface Joystick {
  value(): JoystickValue;
  reset(): void;
  dispose(): void;
}

const POINTER_END_EVENTS = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;

export function createJoystick(element: HTMLElement, options: JoystickOptions = {}): Joystick {
  const {
    radius = 60,
    deadZone = 0.12,
    floating = true,
    scale = () => 1,
    canStart,
    onStart,
    onChange,
    blurTarget,
  } = options;
  if (!(radius > 0) || !Number.isFinite(radius) || deadZone < 0 || deadZone >= 1) {
    throw new RangeError('Joystick requires radius > 0 and deadZone in [0, 1)');
  }
  let pointerId: number | null = null;
  let originX = 0;
  let originY = 0;
  let x = 0;
  let y = 0;
  let disposed = false;
  const oldTouchAction = element.style.touchAction;
  element.style.touchAction = 'none';
  const emit = (): void => onChange?.({ x, y, active: pointerId !== null });
  const move = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return;
    const scaledRadius = radius * scale();
    if (!(scaledRadius > 0) || !Number.isFinite(scaledRadius)) {
      throw new RangeError('Joystick scale must be finite and positive');
    }
    const dx = (event.clientX - originX) / scaledRadius;
    const dy = (event.clientY - originY) / scaledRadius;
    const length = Math.hypot(dx, dy);
    const magnitude = Math.min(1, Math.max(0, (length - deadZone) / (1 - deadZone)));
    x = length ? (dx / length) * magnitude : 0;
    y = length ? (dy / length) * magnitude : 0;
    emit();
  };
  const down = (event: PointerEvent): void => {
    if (pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    if (canStart && !canStart({ x: event.clientX, y: event.clientY })) return;
    const rect = element.getBoundingClientRect();
    originX = floating ? event.clientX : rect.left + rect.width / 2;
    originY = floating ? event.clientY : rect.top + rect.height / 2;
    pointerId = event.pointerId;
    try {
      element.setPointerCapture(pointerId);
    } catch {
      // 合成事件或指针已释放时捕获会失败，不影响后续 move。
    }
    onStart?.({ x: originX, y: originY });
    move(event);
  };
  const reset = (): void => {
    const id = pointerId;
    pointerId = null;
    x = 0;
    y = 0;
    if (id !== null) {
      try {
        element.releasePointerCapture(id);
      } catch {
        // 指针可能已被浏览器释放。
      }
    }
    emit();
  };
  const end = (event: PointerEvent): void => {
    if (event.pointerId === pointerId) reset();
  };
  element.addEventListener('pointerdown', down);
  element.addEventListener('pointermove', move);
  for (const name of POINTER_END_EVENTS) element.addEventListener(name, end);
  blurTarget?.addEventListener('blur', reset);
  return {
    value: () => ({ x, y, active: pointerId !== null }),
    reset,
    dispose() {
      if (disposed) return;
      disposed = true;
      try {
        reset();
      } finally {
        element.style.touchAction = oldTouchAction;
        element.removeEventListener('pointerdown', down);
        element.removeEventListener('pointermove', move);
        for (const name of POINTER_END_EVENTS) element.removeEventListener(name, end);
        blurTarget?.removeEventListener('blur', reset);
      }
    },
  };
}

export interface ActionInputOptions {
  keyboard?: Pick<Keyboard, 'isDown'> & Partial<Pick<Keyboard, 'wasPressed'>>;
  actions?: Record<string, readonly string[]>;
  axes?: Record<string, { negative?: readonly string[]; positive?: readonly string[] }>;
  buttons?: Record<string, () => boolean>;
  buttonPulses?: Record<string, () => boolean>;
  analog?: Record<string, () => number>;
}

export interface ActionInput {
  sample(): void;
  isDown(name: string): boolean;
  wasPressed(name: string): boolean;
  wasReleased(name: string): boolean;
  axis(name: string): number;
  reset(): void;
}

export function createActionInput(options: ActionInputOptions = {}): ActionInput {
  const { keyboard, actions = {}, axes = {}, buttons = {}, buttonPulses = {}, analog = {} } = options;
  let previous: Record<string, boolean> = {};
  let current: Record<string, boolean> = {};
  let pressed: Record<string, boolean> = {};
  let released: Record<string, boolean> = {};
  const anyKey = (keys?: readonly string[]): boolean =>
    (keys ?? []).some(code => keyboard?.isDown(code) ?? false);
  const anyKeyPressed = (keys?: readonly string[]): boolean =>
    (keys ?? []).some(code => keyboard?.wasPressed?.(code) ?? false);
  return {
    sample() {
      previous = current;
      current = {};
      pressed = {};
      released = {};
      for (const name of new Set([
        ...Object.keys(actions),
        ...Object.keys(buttons),
        ...Object.keys(buttonPulses),
      ])) {
        const downNow = anyKey(actions[name]) || Boolean(buttons[name]?.());
        const pulsedNow = anyKeyPressed(actions[name]) || Boolean(buttonPulses[name]?.());
        current[name] = downNow;
        pressed[name] = (downNow && !previous[name]) || pulsedNow;
        released[name] = !downNow && Boolean(previous[name]);
      }
    },
    isDown: name => Boolean(current[name]),
    wasPressed: name => Boolean(pressed[name]),
    wasReleased: name => Boolean(released[name]),
    axis(name) {
      const keys = axes[name] ?? {};
      const digital = Number(anyKey(keys.positive)) - Number(anyKey(keys.negative));
      const value = Number(analog[name]?.() ?? 0);
      return Math.max(-1, Math.min(1, digital + (Number.isFinite(value) ? value : 0)));
    },
    reset() {
      previous = {};
      current = {};
      pressed = {};
      released = {};
    },
  };
}
