/**
 * 统一输入层：把 PC 键鼠与移动端虚拟控件收敛到同一套语义接口。
 */
import {
  createActionInput,
  createJoystick,
  createKeyboard,
  sanitizePressTime,
  type Keyboard,
} from './input-primitives';
import { applyPlatformAttr } from './input-platform';
import type { InputPlatform } from './input-platform';
import { createLookPad } from './look-pad';
import type { LookPad } from './look-pad';
import type { UiStageHandle } from '../display/ui-stage';
import {
  canStartGesture,
  clientPointToContainerCss,
  logicalRectToCss,
  rectsIntersect,
  type ExclusionRect,
  type SafeAreaInsets,
} from '../display/safe-area';
import inputConfig from './input-config.json';
import {
  DEFAULT_KEY_BINDINGS,
  formatKeyCodeLabel,
  type KeyBindingMap,
  type TouchControlsMode,
} from '../settings';

export type ActiveInputDevice = 'touch' | 'keyboard' | 'xbox' | 'playstation';

export interface InputAxisConfig {
  pc: {
    horizontal: { negative: readonly string[]; positive: readonly string[] };
    vertical: { negative: readonly string[]; positive: readonly string[] };
  };
  mobile:
    | {
        type: 'joystick';
        radius: number;
        deadZone?: number;
        deadZoneRing?: boolean;
        directionHint?: 'quarter' | 'eighth';
      }
    | {
        type: 'lr_buttons';
        width: number;
        height: number;
        gap?: number;
      };
}

export interface InputActionConfig {
  pc: readonly string[];
  mode?: 'hold' | 'toggle';
  mobile: {
    type: 'button';
    label: string;
    x: number;
    y: number;
    radius: number;
    hidden?: boolean;
    drag?: {
      look?: string;
      sensitivity?: number;
      deadZonePx?: number;
    };
  };
}

export interface InputLookConfig {
  pc: { requireButton?: number | null; sensitivity?: number; invertY?: boolean };
  mobile: { sensitivity?: number; invertY?: boolean; deadZonePx?: number };
}

export interface InputConfigFile {
  axes: Record<string, InputAxisConfig>;
  actions: Record<string, InputActionConfig>;
  looks?: Record<string, InputLookConfig>;
}

export interface ControlLogicalRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type GuideBadgeAction =
  | 'moveLeft'
  | 'moveRight'
  | 'hopTable'
  | 'jumpWall'
  | 'wallLeft'
  | 'wallRight'
  | 'wallUp'
  | 'dropWall';

export interface GameInput {
  readonly platform: InputPlatform;
  sample(): void;
  endFrame(): void;
  isDown(action: string): boolean;
  wasPressed(action: string): boolean;
  /** 保留同一帧内的先后顺序、重复敲击，以及原始输入时间，不以帧末时间判拍。 */
  presses(): readonly { action: string; time: number }[];
  queuePress(action: string, eventTime: number): void;
  wasReleased(action: string): boolean;
  setToggle(action: string, on: boolean): void;
  horizontal(axis?: string): number;
  vertical(axis?: string): number;
  lookDelta(look?: string): { x: number; y: number };
  isLookActive(look?: string): boolean;
  feedLookDelta(dx: number, dy: number, look?: string): void;
  setActionButtonVisible(action: string, visible: boolean): void;
  setActionLabel(action: string, label: string): void;
  setActionBadge(action: string, iconHtml: string | null): void;
  setActionHighlighted(action: string, highlighted: boolean): void;
  setActionGuideHighlight(action: string, highlighted: boolean): void;
  setActionGuideDimmed(action: string, dimmed: boolean): void;
  setAxisControlVisible(axis: string, visible: boolean): void;
  setAxisGuideHighlight(axis: string, dir: 'left' | 'right' | null): void;
  getControlLogicalRect(
    target:
      | 'move'
      | 'moveLeft'
      | 'moveRight'
      | 'hopTable'
      | 'jumpWall'
      | 'wallLeft'
      | 'wallUp'
      | 'wallRight'
      | 'dropWall',
  ): ControlLogicalRect | null;
  setControlsVisible(visible: boolean): void;
  isTouchUiVisible?(): boolean;
  setTouchControlsMode?(mode: TouchControlsMode): void;
  /** 轻松跑酷模式下开启墙上全屏四向滑动手势（与虚拟十字键完美兼容） */
  setWallSwipeEnabled(enabled: boolean): void;
  setKeyBindings(bindings: KeyBindingMap): void;
  setGamepadDeadzone(deadzone: number): void;
  getActiveDevice(): ActiveInputDevice;
  onActiveDeviceChange(listener: (device: ActiveInputDevice) => void): () => void;
  getWallDropPromptKey(): string;
  getGuideActionBadge(action: GuideBadgeAction): string;
  resetInputs(): void;
  updateLayout(): void;
  dispose(): void;
}

export interface InputLayerOptions {
  container: HTMLElement;
  ui: UiStageHandle;
  canvas: HTMLCanvasElement;
  config?: InputConfigFile;
  getExclusions?: () => readonly ExclusionRect[];
  getDeviceInsets?: () => SafeAreaInsets;
}

const DEFAULT_AXIS = 'move';
const DEFAULT_LOOK = 'look';

interface MobileButtonHandle {
  element: HTMLButtonElement;
  mobile: InputActionConfig['mobile'];
  setVisible(visible: boolean): void;
  setLabel(label: string): void;
  setBadge(iconHtml: string | null): void;
  setHighlighted(highlighted: boolean): void;
  setGuideHighlighted(highlighted: boolean): void;
  setGuideDimmed(dimmed: boolean): void;
  getLogicalRect(): ControlLogicalRect | null;
  clearPointers(): void;
}

interface MobileAxisHandle {
  setVisible(visible: boolean): void;
  setGuideHighlight(dir: 'left' | 'right' | null): void;
  getLogicalRect(sub?: 'left' | 'right'): ControlLogicalRect | null;
  updateLayout(): void;
  reset(): void;
  dispose(): void;
}

export function createInputLayer(options: InputLayerOptions): GameInput {
  const { container, ui, canvas, getExclusions, getDeviceInsets } = options;
  const config = options.config ?? (inputConfig as unknown as InputConfigFile);
  const platform = applyPlatformAttr(container);

  const pcActions: Record<string, readonly string[]> = {};
  const pcAxes: Record<string, { negative?: readonly string[]; positive?: readonly string[] }> = {};
  const analog: Record<string, () => number> = {};
  const buttons: Record<string, () => boolean> = {};
  const buttonPulses: Record<string, () => boolean> = {};
  const pendingButtonPulses = new Set<string>();
  const presses: Array<{ action: string; time: number }> = [];
  const recordPress = (action: string, stamp: number): void => {
    presses.push({ action, time: sanitizePressTime(stamp) });
  };
  const heldPointers = new Map<string, Set<number>>();
  const pcMouse = new Map<string, number[]>();
  const latched = new Map<string, boolean>();
  const latchEdge = new Map<string, boolean>();
  const latchVisuals = new Map<string, (on: boolean) => void>();
  const dragResets: Array<() => void> = [];
  const mobileButtons = new Map<string, MobileButtonHandle>();
  const mobileAxes = new Map<string, MobileAxisHandle>();
  const warnedUnknownActions = new Set<string>();

  const isUnknownAction = (api: string, action: string): boolean => {
    if (config.actions?.[action]) return false;
    if (!warnedUnknownActions.has(action)) {
      warnedUnknownActions.add(action);
      console.warn(`[input] ${api}("${action}")：该动作不在 input-config.json 的 actions 里`);
    }
    return true;
  };

  for (const [name, action] of Object.entries(config.actions ?? {})) {
    const split = splitPcBinding(action.pc);
    pcActions[name] = split.codes;
    if (split.mouseButtons.length > 0) pcMouse.set(name, split.mouseButtons);
    if (action.mode === 'toggle') latched.set(name, false);
  }

  for (const [name, axis] of Object.entries(config.axes ?? {})) {
    pcAxes[`${name}.h`] = axis.pc.horizontal;
    pcAxes[`${name}.v`] = axis.pc.vertical;
  }

  warnSuspectKeyNames(config);

  let activeBindings: KeyBindingMap = { ...DEFAULT_KEY_BINDINGS };
  let gamepadDeadzone = 0.2;
  let activeDevice: ActiveInputDevice = platform === 'mobile' ? 'touch' : 'keyboard';
  const deviceListeners = new Set<(device: ActiveInputDevice) => void>();
  const setDevice = (next: ActiveInputDevice): void => {
    if (activeDevice === next) return;
    activeDevice = next;
    for (const fn of deviceListeners) {
      try {
        fn(activeDevice);
      } catch {
        /* 忽略监听器异常 */
      }
    }
  };
  let keyboard: Keyboard | undefined;
  const collectEffectivePreventDefault = (bindings: KeyBindingMap): string[] => {
    const codes = new Set<string>(collectPreventDefault(config));
    codes.add(bindings.moveLeft);
    codes.add(bindings.moveRight);
    codes.add(bindings.dropWall);
    codes.add(bindings.hopTable);
    codes.add(bindings.jumpWall);
    return [...codes];
  };
  const applyKeyBindingsToMaps = (bindings: KeyBindingMap): void => {
    activeBindings = { ...bindings };
    const uniq = (arr: string[]) => Array.from(new Set(arr));
    const used = new Set([bindings.moveLeft, bindings.moveRight, bindings.dropWall, bindings.hopTable]);
    const auxUp = ['KeyW', 'ArrowUp'].filter((c) => !used.has(c));
    pcAxes['move.h'] = {
      negative: uniq([bindings.moveLeft, 'ArrowLeft']),
      positive: uniq([bindings.moveRight, 'ArrowRight']),
    };
    pcActions.wallLeft = uniq([bindings.moveLeft, 'ArrowLeft']);
    pcActions.wallRight = uniq([bindings.moveRight, 'ArrowRight']);
    pcActions.dropWall = uniq([bindings.dropWall, 'ArrowDown']);
    pcActions.hopTable = uniq([bindings.hopTable]);
    pcActions.jumpWall = uniq([bindings.jumpWall, ...auxUp]);
    pcActions.wallUp = uniq([bindings.jumpWall, ...auxUp]);
    keyboard?.setPreventDefault?.(collectEffectivePreventDefault(bindings));
  };

  keyboard = createKeyboard(window, {
    blurTarget: window,
    visibilityTarget: document,
    preventDefault: collectEffectivePreventDefault(activeBindings),
    onPress: (code, time) => {
      setDevice('keyboard');
      for (const [action, codes] of Object.entries(pcActions)) {
        if (codes.includes(code)) recordPress(action, time);
      }
    },
    onClear: () => { presses.length = 0; },
  });
  const onAnyPointerToKb = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') {
      if (!touchUiActive) setDevice('keyboard');
    } else if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      setDevice('touch');
    }
  };
  window.addEventListener('pointerdown', onAnyPointerToKb, { passive: true });

  const needsRightButton =
    [...pcMouse.values()].some((list) => list.includes(2)) ||
    Object.values(config.looks ?? {}).some((look) => pcLookRequireButton(look) === 2);
  const mouse =
    platform === 'pc' && (pcMouse.size > 0 || needsRightButton)
      ? createMouseButtons(canvas, { suppressContextMenu: needsRightButton })
      : null;
  if (mouse) {
    for (const [action, list] of pcMouse) {
      buttons[action] = () => list.some((button) => mouse.isDown(button));
    }
  }

  const canStartAtClientPoint = (origin: { x: number; y: number }): boolean => {
    const exclusions = getExclusions?.() ?? [];
    if (exclusions.length === 0) return true;
    const localPoint = clientPointToContainerCss(container, origin.x, origin.y);
    return canStartGesture(localPoint, exclusions);
  };

  const lookPads = new Map<string, LookPad>();
  if (platform === 'pc') {
    for (const [name, look] of Object.entries(config.looks ?? {})) {
      lookPads.set(
        name,
        createLookPad(canvas, {
          pointerTypes: ['mouse'],
          requireButton: pcLookRequireButton(look),
          sensitivity: look.pc?.sensitivity,
          invertY: look.pc?.invertY,
        }),
      );
    }
  }

  let controls: HTMLElement | null = null;
  let touchMode: TouchControlsMode = 'auto';
  let touchUiActive = false;
  let touchControlsBuilt = false;
  let touchListenersBound = false;
  let controlsVisibleFlag = true;
  let wallSwipeDesired = false;
  let wallSwipeEnabled = false;
  let wallSwipeZone: HTMLDivElement | null = null;
  let swipePointerId: number | null = null;
  let swipeStartX = 0;
  let swipeStartY = 0;
  let swipeTriggered = false;
  let swipeHeldAction: string | null = null;

  const desiredActionLabels = new Map<string, string>();
  const desiredActionBadges = new Map<string, string | null>();
  const desiredActionVisible = new Map<string, boolean>();
  const desiredAxisVisible = new Map<string, boolean>();

  const computeTouchUiShouldActivate = (): boolean => {
    if (touchMode === 'on') return true;
    if (touchMode === 'off') return false;
    if (platform === 'mobile') return true;
    if (typeof window !== 'undefined') {
      const vw = container.clientWidth || window.innerWidth;
      const vh = container.clientHeight || window.innerHeight;
      if (vw > 0 && vw <= 600 && vh > vw) return true;
    }
    return false;
  };

  const clearSwipeGesture = (): void => {
    swipePointerId = null;
    swipeTriggered = false;
    swipeHeldAction = null;
  };

  const clearMobileTouchStates = (): void => {
    clearSwipeGesture();
    presses.length = 0;
    pendingButtonPulses.clear();
    for (const pad of lookPads.values()) pad.reset();
    for (const reset of dragResets) reset();
    for (const axis of mobileAxes.values()) axis.reset();
    for (const handle of mobileButtons.values()) handle.clearPointers();
  };

  const onWindowBlur = (): void => {
    clearMobileTouchStates();
  };
  const onVisibilityChange = (): void => {
    if (document.hidden) {
      clearMobileTouchStates();
    }
  };

  let lastButtonLayoutStamp = '';
  let lastContainerW = 0;
  let lastContainerH = 0;
  const currentLayoutStamp = (): string => {
    const l = ui.logical;
    return `${l.logicW}x${l.logicH}:${l.orientation}:${Math.round(Math.max(0.05, l.scale) * 1000)}`;
  };

  const updateMobileButtonLayout = (): void => {
    if (!touchUiActive) return;
    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw > 0 && ch > 0) {
      const actualOrient = cw >= ch ? 'landscape' : 'portrait';
      if (cw !== lastContainerW || ch !== lastContainerH || actualOrient !== ui.logical.orientation) {
        lastContainerW = cw;
        lastContainerH = ch;
        ui.applyFromContainer();
      }
    }
    for (const axis of mobileAxes.values()) axis.updateLayout();
    lastButtonLayoutStamp = currentLayoutStamp();
    if (mobileButtons.size === 0) return;
    const logical = ui.logical;
    const isPortrait = logical.orientation === 'portrait';
    const scale = Math.max(0.05, logical.scale);
    const insets = getDeviceInsets?.() ?? { top: 0, right: 0, bottom: 0, left: 0 };
    const exclusions = getExclusions?.() ?? [];

    if (!isPortrait) {
      ui.stage.style.removeProperty('--portrait-wall-rhythm-bottom');
    }

    // 缩放后保证所有交互圆形按钮直径不低于 44 CSS px（大于 40 CSS px 规范下限）
    const minDesignRadius = Math.max(40, Math.ceil(22 / scale));
    const safeBottomLogic = Math.ceil(insets.bottom / scale);
    const safeLeftLogic = Math.ceil(insets.left / scale);
    const safeRightLogic = Math.ceil(insets.right / scale);

    for (const handle of mobileButtons.values()) {
      const mobile = handle.mobile;
      let radius = Math.max(mobile.radius, minDesignRadius);
      let size = radius * 2;
      const el = handle.element;

      // 计算基础中心位置（设计像素）
      let centerX =
        mobile.x < 0
          ? logical.logicW + mobile.x - safeRightLogic
          : mobile.x + safeLeftLogic;
      let centerY =
        mobile.y < 0
          ? logical.logicH + mobile.y - safeBottomLogic
          : mobile.y;

      const slot = el.dataset.action;
      if (isPortrait && (slot === 'hopTable' || slot === 'jumpWall')) {
        // 移动端竖屏左右键与 hopTable 底边严格齐平，适度下沉以释放更多街道观测视野
        const actionClusterCenterY =
          Math.round(logical.logicH * 0.855) - Math.round(safeBottomLogic * 0.45);
        const lrBottomEdge = actionClusterCenterY + 97;
        centerY = slot === 'hopTable' ? lrBottomEdge - radius : actionClusterCenterY - 156;
      }

      // 墙头四向节奏键（↑ / ← → / ↓）采用半透明圆形十字布局，拉大键间距防误触并远离左侧屏幕边缘。
      const isWallArrow =
        slot === 'wallLeft' || slot === 'wallRight' || slot === 'wallUp' || slot === 'dropWall';
      if (isWallArrow) {
        let dpadCenterX: number;
        let dpadCenterY: number;
        let arm: number;

        if (isPortrait) {
          const btnRadius = Math.max(mobile.radius, minDesignRadius);
          radius = btnRadius;
          size = btnRadius * 2;
          const maxPadSpan = logical.logicW - safeLeftLogic - safeRightLogic - 80;
          const desiredArm = Math.max(
            btnRadius * 2 + 12,
            Math.round(btnRadius * 2.08 + Math.ceil(4 / scale)),
          );
          arm = Math.max(
            Math.round(btnRadius * 1.72),
            Math.min(desiredArm, Math.floor(maxPadSpan / 2) - btnRadius),
          );
          const bottomPad = 60;
          const maxCenterY = logical.logicH - safeBottomLogic - bottomPad - btnRadius - arm;
          const minCenterY = Math.round(logical.logicH * 0.56);
          const targetCenterY =
            Math.round(logical.logicH * 0.80) - Math.round(safeBottomLogic * 0.5);
          dpadCenterX = logical.logicW / 2;
          dpadCenterY = Math.max(minCenterY, Math.min(maxCenterY, targetCenterY));
          const dpadTopEdge = dpadCenterY - arm - btnRadius;
          const rhythmBottom = Math.max(624, Math.round(logical.logicH - dpadTopEdge + 36));
          ui.stage.style.setProperty('--portrait-wall-rhythm-bottom', `${rhythmBottom}px`);
        } else {
          const rhythmW = Math.min(700, logical.logicW * 0.5);
          const availRight = Math.floor((logical.logicW - rhythmW) / 2) - 24;
          const desiredLeftPad = Math.max(124, Math.min(240, Math.round(logical.logicW * 0.095)));
          const minLeftPad = Math.max(48, Math.min(96, Math.round(logical.logicW * 0.05)));
          const maxPadSpan = Math.max(260, availRight - safeLeftLogic - minLeftPad);
          const fitRadius = Math.floor(maxPadSpan / 6.2);
          const btnRadius = Math.max(minDesignRadius, Math.min(78, fitRadius));
          radius = btnRadius;
          size = btnRadius * 2;
          const desiredArm = Math.max(
            btnRadius * 2 + 10,
            Math.round(btnRadius * 2.06 + Math.ceil(3 / scale)),
          );
          arm = Math.max(
            Math.round(btnRadius * 1.68),
            Math.min(desiredArm, Math.floor(maxPadSpan / 2) - btnRadius),
          );
          const totalSpan = (arm + btnRadius) * 2;
          const leftPad = Math.min(
            safeLeftLogic + desiredLeftPad,
            Math.max(safeLeftLogic + minLeftPad, availRight - totalSpan),
          );
          const bottomPad = 52;
          dpadCenterX = leftPad + btnRadius + arm;
          dpadCenterY = logical.logicH - safeBottomLogic - bottomPad - btnRadius - arm;
        }

        if (slot === 'wallUp') {
          centerX = dpadCenterX;
          centerY = dpadCenterY - arm;
        } else if (slot === 'wallLeft') {
          centerX = dpadCenterX - arm;
          centerY = dpadCenterY;
        } else if (slot === 'wallRight') {
          centerX = dpadCenterX + arm;
          centerY = dpadCenterY;
        } else {
          centerX = dpadCenterX;
          centerY = dpadCenterY + arm;
        }
      }

      // 钳制到当前逻辑画布内（至少留 24 设计像素边距）
      const edgePad = 24;
      centerX = Math.max(radius + edgePad + safeLeftLogic, Math.min(logical.logicW - radius - edgePad - safeRightLogic, centerX));
      centerY = Math.max(radius + edgePad, Math.min(logical.logicH - radius - edgePad - safeBottomLogic, centerY));

      // 按容器本地 CSS 坐标检查完整热区是否与宿主/设备排除矩形相交；相交则局部下移避让
      const btnCssRect = logicalRectToCss(
        { x: centerX - radius, y: centerY - radius, width: size, height: size },
        logical,
      );
      let pushDownCss = 0;
      for (const ex of exclusions) {
        if (ex.y <= 4 && rectsIntersect(btnCssRect, ex)) {
          const needed = ex.y + ex.height + 8 - btnCssRect.y;
          if (needed > pushDownCss) pushDownCss = needed;
        }
      }
      if (pushDownCss > 0) {
        centerY = Math.min(
          logical.logicH - radius - edgePad - safeBottomLogic,
          centerY + pushDownCss / scale,
        );
      }

      el.style.position = 'absolute';
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.left = `${centerX - radius}px`;
      el.style.top = `${centerY - radius}px`;
      el.style.right = '';
      el.style.bottom = '';
      el.style.fontSize = `${Math.max(28, Math.round(radius * (isWallArrow ? 0.84 : 0.42)))}px`;
    }
  };

  const ensureTouchControlsBuilt = (): void => {
    if (touchControlsBuilt) return;
    touchControlsBuilt = true;
    const root = document.createElement('div');
    root.id = 'touch-controls';

    // 0. 轻松跑酷模式下的墙头全屏滑动热区（放在最底层，优先保证按钮命中；空白处滑动 >= 22px 触发四向动作并保持按压支持晾衣绳长按）
    const swipeZone = document.createElement('div');
    swipeZone.className = 'touch-wall-swipe-zone is-hidden';
    swipeZone.dataset.qa = 'touch-wall-swipe-zone';
    swipeZone.style.cssText = 'position:absolute;inset:0;pointer-events:none;touch-action:none;z-index:0;';
    swipeZone.addEventListener('pointerdown', (ev) => {
      if (!wallSwipeEnabled) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      if (!canStartAtClientPoint({ x: ev.clientX, y: ev.clientY })) return;
      if (swipePointerId !== null) return;
      swipePointerId = ev.pointerId;
      swipeStartX = ev.clientX;
      swipeStartY = ev.clientY;
      swipeTriggered = false;
      swipeHeldAction = null;
      try {
        swipeZone.setPointerCapture(ev.pointerId);
      } catch {
        /* ignore */
      }
      ev.preventDefault();
    });
    swipeZone.addEventListener('pointermove', (ev) => {
      if (!wallSwipeEnabled || ev.pointerId !== swipePointerId || swipeTriggered) return;
      const dx = ev.clientX - swipeStartX;
      const dy = ev.clientY - swipeStartY;
      if (Math.hypot(dx, dy) < 22) return;
      const action =
        Math.abs(dx) >= Math.abs(dy)
          ? dx < 0
            ? 'wallLeft'
            : 'wallRight'
          : dy < 0
            ? 'wallUp'
            : 'dropWall';
      swipeTriggered = true;
      swipeHeldAction = action;
      pendingButtonPulses.add(action);
      recordPress(action, ev.timeStamp);
      ev.preventDefault();
    });
    const endSwipe = (ev: PointerEvent): void => {
      if (ev.pointerId !== swipePointerId) return;
      clearSwipeGesture();
    };
    swipeZone.addEventListener('pointerup', endSwipe);
    swipeZone.addEventListener('pointercancel', endSwipe);
    swipeZone.addEventListener('lostpointercapture', endSwipe);
    root.appendChild(swipeZone);
    wallSwipeZone = swipeZone;

    // 1. 视角滑动区（如配置中声明）
    for (const [name, look] of Object.entries(config.looks ?? {})) {
      const zone = document.createElement('div');
      zone.className = 'touch-look-zone';
      zone.dataset.look = name;
      root.appendChild(zone);
      lookPads.set(
        name,
        createLookPad(zone, {
          pointerTypes: ['touch', 'pen', 'mouse'],
          requireButton: 0,
          sensitivity: look.mobile?.sensitivity,
          invertY: look.mobile?.invertY,
          deadZonePx: look.mobile?.deadZonePx,
          canStart: canStartAtClientPoint,
        }),
      );
    }

    // 2. 移动端水平移动操控（优先支持独立左右三角形箭头按钮；保留摇杆配置兼容）
    for (const [name, axis] of Object.entries(config.axes ?? {})) {
      if (axis.mobile?.type === 'lr_buttons') {
        const btnW = Math.max(124, axis.mobile.width);
        const btnH = Math.max(124, axis.mobile.height);
        const gap = Math.max(12, axis.mobile.gap ?? 24);
        const totalW = btnW * 2 + gap;

        const pad = document.createElement('div');
        pad.className = 'touch-lr-pad';
        pad.dataset.axis = name;
        pad.dataset.qa = `touch-lr-${name}`;

        const createTriButton = (dir: 'left' | 'right'): HTMLButtonElement => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.tabIndex = -1;
          btn.className = `touch-lr-btn is-${dir}`;
          btn.dataset.dir = dir;
          btn.dataset.qa = dir === 'left' ? 'touch-move-left' : 'touch-move-right';
          btn.setAttribute('aria-label', dir === 'left' ? '向左移动' : '向右移动');
          const pathD =
            dir === 'left'
              ? 'M 22 46 Q 14 50 22 54 L 68 78 Q 75 82 75 74 L 75 26 Q 75 18 68 22 Z'
              : 'M 78 46 Q 86 50 78 54 L 32 78 Q 25 82 25 74 L 25 26 Q 25 18 32 22 Z';
          btn.innerHTML = `<svg class="touch-lr-tri-svg" viewBox="0 0 100 100" aria-hidden="true"><path d="${pathD}" fill="#6b3e18" stroke="#6b3e18" stroke-width="5" stroke-linejoin="round"/></svg>`;
          return btn;
        };

        const leftBtn = createTriButton('left');
        const rightBtn = createTriButton('right');
        leftBtn.style.width = `${btnW}px`;
        leftBtn.style.height = `${btnH}px`;
        rightBtn.style.width = `${btnW}px`;
        rightBtn.style.height = `${btnH}px`;
        pad.style.width = `${totalW}px`;
        pad.style.height = `${btnH}px`;
        pad.style.gap = `${gap}px`;
        pad.append(leftBtn, rightBtn);
        root.appendChild(pad);

        let padLeft = 40;
        let padTop = 1000;
        const computePadLayout = (): void => {
          const logical = ui.logical;
          const isPortrait = logical.orientation === 'portrait';
          const scale = Math.max(0.05, logical.scale);
          const insets = getDeviceInsets?.() ?? { top: 0, right: 0, bottom: 0, left: 0 };
          const safeBottomLogic = Math.ceil(insets.bottom / scale);
          const safeLeftLogic = Math.ceil(insets.left / scale);
          const edgePad = 32;

          padLeft = isPortrait
            ? Math.max(28 + safeLeftLogic, Math.min(Math.round(logical.logicW * 0.52) - totalW, 36 + safeLeftLogic))
            : 44 + safeLeftLogic;
          const centerY = isPortrait
            ? Math.max(
                btnH * 0.5 + edgePad,
                Math.min(
                  logical.logicH - btnH * 0.5 - edgePad - safeBottomLogic,
                  Math.round(logical.logicH * 0.855) - Math.round(safeBottomLogic * 0.45),
                ),
              )
            : Math.min(
                logical.logicH - btnH * 0.5 - edgePad - safeBottomLogic,
                logical.logicH - 185 - safeBottomLogic,
              );
          padTop = Math.round(centerY - btnH * 0.5);
          pad.style.left = `${padLeft}px`;
          pad.style.top = `${padTop}px`;
        };
        computePadLayout();

        const activePointers = new Map<number, 'left' | 'right'>();
        const pointerOrder: number[] = [];
        let currentDir: 'left' | 'right' | null = null;
        let axisX = 0;

        const syncPadState = (): void => {
          let nextDir: 'left' | 'right' | null = null;
          for (let i = pointerOrder.length - 1; i >= 0; i--) {
            const d = activePointers.get(pointerOrder[i]);
            if (d) {
              nextDir = d;
              break;
            }
          }
          currentDir = nextDir;
          axisX = currentDir === 'left' ? -1 : currentDir === 'right' ? 1 : 0;
          leftBtn.classList.toggle('is-pressed', currentDir === 'left');
          rightBtn.classList.toggle('is-pressed', currentDir === 'right');
        };

        const resolveDirFromEvent = (
          ev: PointerEvent,
          prevDir?: 'left' | 'right',
        ): 'left' | 'right' => {
          const rect = pad.getBoundingClientRect();
          const midX = rect.left + rect.width * 0.5;
          const hysteresis = prevDir ? 6 : 0;
          if (ev.clientX < midX - hysteresis) return 'left';
          if (ev.clientX > midX + hysteresis) return 'right';
          return prevDir ?? (ev.clientX < midX ? 'left' : 'right');
        };

        const resetPointers = (): void => {
          activePointers.clear();
          pointerOrder.length = 0;
          syncPadState();
        };

        const onPointerDown = (ev: PointerEvent): void => {
          if (ev.pointerType === 'mouse' && ev.button !== 0) return;
          if (!canStartAtClientPoint({ x: ev.clientX, y: ev.clientY })) return;
          setDevice('touch');
          const dir = resolveDirFromEvent(ev);
          try {
            pad.setPointerCapture(ev.pointerId);
          } catch {
            /* ignore */
          }
          activePointers.set(ev.pointerId, dir);
          const idx = pointerOrder.indexOf(ev.pointerId);
          if (idx >= 0) pointerOrder.splice(idx, 1);
          pointerOrder.push(ev.pointerId);
          syncPadState();
          ev.preventDefault();
        };

        const onPointerMove = (ev: PointerEvent): void => {
          const prevDir = activePointers.get(ev.pointerId);
          if (!prevDir) return;
          const nextDir = resolveDirFromEvent(ev, prevDir);
          if (nextDir !== prevDir) {
            activePointers.set(ev.pointerId, nextDir);
            syncPadState();
          }
        };

        const onPointerRelease = (ev: PointerEvent): void => {
          if (!activePointers.delete(ev.pointerId)) return;
          const idx = pointerOrder.indexOf(ev.pointerId);
          if (idx >= 0) pointerOrder.splice(idx, 1);
          syncPadState();
        };

        pad.addEventListener('pointerdown', onPointerDown);
        pad.addEventListener('pointermove', onPointerMove);
        pad.addEventListener('pointerup', onPointerRelease);
        pad.addEventListener('pointercancel', onPointerRelease);
        pad.addEventListener('lostpointercapture', onPointerRelease);

        mobileAxes.set(name, {
          setVisible(visible: boolean) {
            const nowHidden = pad.classList.toggle('is-hidden', !visible);
            if (nowHidden) {
              resetPointers();
            } else {
              computePadLayout();
            }
          },
          setGuideHighlight(dir: 'left' | 'right' | null) {
            leftBtn.classList.toggle('is-guide-highlight', dir === 'left');
            leftBtn.classList.toggle('is-guide-dim', dir === 'right');
            rightBtn.classList.toggle('is-guide-highlight', dir === 'right');
            rightBtn.classList.toggle('is-guide-dim', dir === 'left');
          },
          getLogicalRect(sub?: 'left' | 'right'): ControlLogicalRect | null {
            if (pad.classList.contains('is-hidden')) return null;
            if (sub === 'left') {
              return { x: padLeft, y: padTop, width: btnW, height: btnH };
            }
            if (sub === 'right') {
              return { x: padLeft + btnW + gap, y: padTop, width: btnW, height: btnH };
            }
            return { x: padLeft, y: padTop, width: totalW, height: btnH };
          },
          updateLayout: computePadLayout,
          reset: resetPointers,
          dispose() {
            resetPointers();
            pad.removeEventListener('pointerdown', onPointerDown);
            pad.removeEventListener('pointermove', onPointerMove);
            pad.removeEventListener('pointerup', onPointerRelease);
            pad.removeEventListener('pointercancel', onPointerRelease);
            pad.removeEventListener('lostpointercapture', onPointerRelease);
          },
        });

        analog[`${name}.h`] = () => axisX;
        analog[`${name}.v`] = () => 0;
        continue;
      }

      if (axis.mobile?.type !== 'joystick') {
        console.warn(`[input] 轴 ${name} 的 mobile.type 未受支持，已跳过`);
        continue;
      }
      const zone = document.createElement('div');
      zone.className = 'touch-stick-zone';
      zone.dataset.axis = name;
      const base = document.createElement('div');
      base.className = 'touch-stick__base';
      base.dataset.qa = `touch-stick-${name}`;
      const thumb = document.createElement('div');
      thumb.className = 'touch-stick__thumb';

      const leftHint = document.createElement('span');
      leftHint.className = 'touch-stick__hint touch-stick__hint--left';
      leftHint.setAttribute('aria-hidden', 'true');
      leftHint.textContent = '◀';
      const rightHint = document.createElement('span');
      rightHint.className = 'touch-stick__hint touch-stick__hint--right';
      rightHint.setAttribute('aria-hidden', 'true');
      rightHint.textContent = '▶';
      base.append(leftHint, rightHint);

      const radius = axis.mobile.radius;
      const deadZone = axis.mobile.deadZone ?? 0.12;
      const directionHint = axis.mobile.directionHint;
      const dirSector = directionHint ? document.createElement('div') : null;
      if (dirSector) {
        dirSector.className = `touch-stick__dir is-${directionHint}`;
        const size = radius * 2 * (359 / 311);
        dirSector.style.width = `${size}px`;
        dirSector.style.height = `${size}px`;
        base.appendChild(dirSector);
      }

      const deadZoneRing = axis.mobile.deadZoneRing ? document.createElement('div') : null;
      if (deadZoneRing) {
        deadZoneRing.className = 'touch-stick__deadzone';
        const size = radius * 2 * deadZone;
        deadZoneRing.style.width = `${size}px`;
        deadZoneRing.style.height = `${size}px`;
        base.appendChild(deadZoneRing);
      }

      base.appendChild(thumb);
      zone.appendChild(base);
      root.appendChild(zone);

      base.style.width = `${radius * 2}px`;
      base.style.height = `${radius * 2}px`;
      const thumbSize = radius * 2 * (110 / 303);
      thumb.style.width = `${thumbSize}px`;
      thumb.style.height = `${thumbSize}px`;
      const sectorStep = directionHint === 'eighth' ? 45 : 90;

      // 默认停靠点（设计像素，相对 zone 左上角）：与右侧主操作钮对齐，开局即在左下角常显
      let restLeft = radius + 72;
      let restTop = radius + 72;
      const applyRestPosition = (): void => {
        base.style.left = `${restLeft}px`;
        base.style.top = `${restTop}px`;
      };
      const computeRestPosition = (): void => {
        const logical = ui.logical;
        const isPortrait = logical.orientation === 'portrait';
        const scale = Math.max(0.05, logical.scale);
        const insets = getDeviceInsets?.() ?? { top: 0, right: 0, bottom: 0, left: 0 };
        const safeBottomLogic = Math.ceil(insets.bottom / scale);
        const safeLeftLogic = Math.ceil(insets.left / scale);
        const edgePad = 32;
        const zoneTopLogic = logical.logicH * 0.35;
        const zoneWLogic = logical.logicW * 0.5;
        const zoneHLogic = logical.logicH * 0.65;

        const centerX = Math.max(
          radius + edgePad + safeLeftLogic,
          Math.min(zoneWLogic - radius - 16, 210 + safeLeftLogic),
        );
        const centerY = isPortrait
          ? Math.max(
              zoneTopLogic + radius + 16,
              Math.min(
                logical.logicH - radius - edgePad - safeBottomLogic,
                Math.round(logical.logicH * 0.75) - Math.round(safeBottomLogic * 0.35),
              ),
            )
          : Math.min(
              logical.logicH - radius - edgePad - safeBottomLogic,
              logical.logicH - 205 - safeBottomLogic,
            );
        restLeft = centerX;
        restTop = Math.max(radius + 16, Math.min(zoneHLogic - radius - edgePad, centerY - zoneTopLogic));
        if (!base.classList.contains('is-active')) {
          applyRestPosition();
        }
      };

      const joystick = createJoystick(zone, {
        radius,
        deadZone,
        floating: true,
        canStart: canStartAtClientPoint,
        onStart: (origin) => {
          const rect = zone.getBoundingClientRect();
          const scale = Math.max(0.05, ui.scale);
          const localX = (origin.x - rect.left) / scale;
          const localY = (origin.y - rect.top) / scale;
          const zoneWLogic = rect.width / scale;
          const zoneHLogic = rect.height / scale;
          const clampedX = Math.max(radius * 0.65, Math.min(zoneWLogic - radius * 0.45, localX));
          const clampedY = Math.max(radius * 0.65, Math.min(zoneHLogic - radius * 0.65, localY));
          base.classList.add('is-active');
          base.style.left = `${clampedX}px`;
          base.style.top = `${clampedY}px`;
        },
        scale: () => ui.scale,
        blurTarget: window,
        onChange: (value) => {
          thumb.style.transform = `translate(calc(-50% + ${value.x * radius * 0.71}px), calc(-50% + ${value.y * radius * 0.71}px))`;
          base.classList.toggle('is-active', value.active);
          if (!value.active) {
            applyRestPosition();
          }

          const engaged = value.x !== 0 || value.y !== 0;
          deadZoneRing?.classList.toggle('is-visible', engaged);
          if (dirSector) {
            dirSector.classList.toggle('is-active', engaged);
            if (engaged) {
              const deg =
                Math.round((Math.atan2(value.y, value.x) * 180) / Math.PI / sectorStep) * sectorStep;
              dirSector.style.transform = `translate(-50%, -50%) rotate(${deg}deg)`;
            }
          }
        },
      });

      computeRestPosition();

      mobileAxes.set(name, {
        setVisible(visible: boolean) {
          const nowHidden = zone.classList.toggle('is-hidden', !visible);
          if (nowHidden) {
            joystick.reset();
          } else {
            computeRestPosition();
          }
        },
        setGuideHighlight(dir: 'left' | 'right' | null) {
          base.classList.toggle('is-guide-highlight', dir !== null);
          leftHint.classList.toggle('is-guide-dir', dir === 'left');
          rightHint.classList.toggle('is-guide-dir', dir === 'right');
        },
        getLogicalRect(): ControlLogicalRect | null {
          if (zone.classList.contains('is-hidden')) return null;
          const logical = ui.logical;
          const zoneTopLogic = logical.logicH * 0.35;
          const curLeft = parseFloat(base.style.left) || restLeft;
          const curTop = parseFloat(base.style.top) || restTop;
          const size = radius * 2;
          return {
            x: curLeft - radius,
            y: zoneTopLogic + curTop - radius,
            width: size,
            height: size,
          };
        },
        updateLayout: computeRestPosition,
        reset: () => {
          joystick.reset();
          applyRestPosition();
        },
        dispose: () => joystick.dispose(),
      });

      analog[`${name}.h`] = () => joystick.value().x;
      analog[`${name}.v`] = () => joystick.value().y;
    }

    // 3. 动作按钮最后插入（button > joystick > look）
    for (const [action, definition] of Object.entries(config.actions ?? {})) {
      const mobile = definition.mobile;
      if (mobile?.type !== 'button') {
        console.warn(`[input] 动作 ${action} 的 mobile.type 不是 'button'，已跳过`);
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.tabIndex = -1;
      button.className = 'touch-btn';
      button.dataset.action = action;
      button.dataset.qa = `touch-${action}`;
      const iconSpan = document.createElement('span');
      iconSpan.className = 'touch-btn-ico hidden';
      iconSpan.setAttribute('aria-hidden', 'true');
      const labelSpan = document.createElement('span');
      labelSpan.className = 'touch-btn-lbl';
      labelSpan.textContent = mobile.label;
      button.append(iconSpan, labelSpan);
      applyEdgeAnchors(button, mobile);
      root.appendChild(button);

      const pointers = new Set<number>();
      heldPointers.set(action, pointers);
      const sync = (): void => {
        button.classList.toggle('is-pressed', pointers.size > 0);
      };

      if (latched.has(action)) {
        button.classList.add('is-toggle');
        latchVisuals.set(action, (on) => button.classList.toggle('is-latched', on));
      }

      const drag = mobile.drag
        ? createButtonDrag(button, action, mobile.drag, () =>
            lookPads.get(mobile.drag?.look ?? DEFAULT_LOOK),
          )
        : null;
      if (drag) dragResets.push(drag.reset);

      button.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        setDevice('touch');
        try {
          button.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        pointers.add(event.pointerId);
        pendingButtonPulses.add(action);
        recordPress(action, event.timeStamp);
        drag?.begin(event);
        sync();
        event.preventDefault();
      });
      const release = (event: PointerEvent): void => {
        drag?.end(event);
        if (!pointers.delete(event.pointerId)) return;
        sync();
      };
      button.addEventListener('pointerup', release);
      button.addEventListener('pointercancel', release);
      button.addEventListener('lostpointercapture', release);

      buttons[action] = () => pointers.size > 0;
      buttonPulses[action] = () => pendingButtonPulses.has(action);

      if (mobile.hidden) button.classList.add('is-hidden');
      const clearPointers = (): void => {
        pendingButtonPulses.delete(action);
        pointers.clear();
        sync();
        drag?.reset();
      };

      mobileButtons.set(action, {
        element: button,
        mobile,
        setVisible(visible) {
          const nowHidden = button.classList.toggle('is-hidden', !visible);
          if (nowHidden) {
            clearPointers();
            return;
          }
          if (!button.style.top || lastButtonLayoutStamp !== currentLayoutStamp()) {
            updateMobileButtonLayout();
          }
        },
        setLabel(label) {
          labelSpan.textContent = label;
        },
        setBadge(iconHtml) {
          if (iconHtml) {
            if (iconSpan.innerHTML !== iconHtml) iconSpan.innerHTML = iconHtml;
            iconSpan.classList.remove('hidden');
            button.classList.add('has-badge');
          } else {
            iconSpan.innerHTML = '';
            iconSpan.classList.add('hidden');
            button.classList.remove('has-badge');
          }
        },
        setHighlighted(highlighted) {
          button.classList.toggle('is-highlighted', highlighted);
        },
        setGuideHighlighted(highlighted) {
          button.classList.toggle('is-guide-highlight', highlighted);
        },
        setGuideDimmed(dimmed) {
          button.classList.toggle('is-guide-dim', dimmed);
        },
        getLogicalRect(): ControlLogicalRect | null {
          if (button.classList.contains('is-hidden')) return null;
          const left = parseFloat(button.style.left);
          const top = parseFloat(button.style.top);
          const width = parseFloat(button.style.width);
          const height = parseFloat(button.style.height);
          if (!Number.isFinite(left) || !Number.isFinite(top) || !(width > 0) || !(height > 0)) {
            return null;
          }
          return { x: left, y: top, width, height };
        },
        clearPointers,
      });
    }

    ui.layer('hud').appendChild(root);
    controls = root;
    if (!touchListenersBound) {
      touchListenersBound = true;
      window.addEventListener('blur', onWindowBlur);
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    for (const [a, v] of desiredActionVisible) mobileButtons.get(a)?.setVisible(v);
    for (const [a, l] of desiredActionLabels) mobileButtons.get(a)?.setLabel(l);
    for (const [a, b] of desiredActionBadges) mobileButtons.get(a)?.setBadge(b);
    for (const [ax, v] of desiredAxisVisible) mobileAxes.get(ax)?.setVisible(v);
    updateMobileButtonLayout();
  };

  const syncTouchUiVisibility = (): void => {
    touchUiActive = computeTouchUiShouldActivate();
    container.dataset.touchUi = touchUiActive ? '1' : '0';
    if (touchUiActive) {
      ensureTouchControlsBuilt();
    }
    if (controls) {
      const showNow = touchUiActive && controlsVisibleFlag;
      controls.style.display = showNow ? '' : 'none';
      if (!showNow) {
        clearMobileTouchStates();
      }
    }
    wallSwipeEnabled = Boolean(wallSwipeDesired) && touchUiActive;
    if (wallSwipeZone) {
      wallSwipeZone.classList.toggle('is-hidden', !wallSwipeEnabled);
      wallSwipeZone.style.pointerEvents = wallSwipeEnabled ? 'auto' : 'none';
    }
    if (!wallSwipeEnabled) {
      clearSwipeGesture();
    }
    if (touchUiActive) {
      updateMobileButtonLayout();
    }
  };
  syncTouchUiVisibility();

  const actionInput = createActionInput({
    keyboard: keyboard ?? undefined,
    actions: pcActions,
    axes: pcAxes,
    buttons,
    buttonPulses,
    analog,
  });

  // 标准 Gamepad 手柄轮询：左摇杆/D-Pad 移动、A 跳墙/下墙、D-Pad 或 X/Y/B/A 墙头四向节拍、Start 暂停，及全菜单导航/断连监听
  let gamepadHorizontal = 0;
  const gamepadDown = new Set<string>();
  const gamepadPressed = new Set<string>();
  let prevPadMask = 0;
  let prevNavDirMask = 0;
  let nextNavRepeatAt = 0;
  let lastNavDirMask = 0;

  const onGamepadDisconnected = (event: GamepadEvent): void => {
    void event;
    prevPadMask = 0;
    prevNavDirMask = 0;
    gamepadHorizontal = 0;
    gamepadDown.clear();
    gamepadPressed.clear();
    window.dispatchEvent(new CustomEvent('fishycat-gamepad-disconnect'));
  };
  window.addEventListener('gamepaddisconnected', onGamepadDisconnected);

  const emitGamepadNav = (action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): void => {
    window.dispatchEvent(new CustomEvent('fishycat-gamepad-nav', { detail: { action } }));
  };

  const sampleGamepads = (): void => {
    gamepadHorizontal = 0;
    gamepadDown.clear();
    gamepadPressed.clear();
    let pads: (Gamepad | null)[] | ArrayLike<Gamepad | null> = [];
    try {
      pads = navigator.getGamepads?.() ?? [];
    } catch {
      return;
    }
    let activePad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) {
        activePad = p;
        break;
      }
    }
    if (!activePad) {
      prevPadMask = 0;
      prevNavDirMask = 0;
      lastNavDirMask = 0;
      return;
    }

    const rawX = activePad.axes[0] ?? 0;
    const rawY = activePad.axes[1] ?? 0;
    const dead = Math.max(0.1, Math.min(0.35, gamepadDeadzone));
    let axisX = Math.abs(rawX) > dead ? (rawX - Math.sign(rawX) * dead) / (1 - dead) : 0;
    const btn = (idx: number): boolean => Boolean(activePad!.buttons[idx]?.pressed);
    if (btn(14)) axisX -= 1;
    if (btn(15)) axisX += 1;
    gamepadHorizontal = Math.max(-1, Math.min(1, axisX));

    const padUsed =
      Math.abs(rawX) > dead + 0.05 ||
      Math.abs(rawY) > dead + 0.05 ||
      activePad.buttons.some((b) => Boolean(b?.pressed));
    if (padUsed) {
      const id = (activePad.id || '').toLowerCase();
      const isXbox = /xbox|xinput|045e/.test(id);
      const isPs = !isXbox && /054c|dualsense|dualshock|playstation|ps[345]|wireless controller/.test(id);
      setDevice(isPs ? 'playstation' : 'xbox');
    }

    const now = performance.now();
    const bindPadBtn = (bit: number, isPressed: boolean, actions: readonly string[]): boolean => {
      const mask = 1 << bit;
      const wasDown = (prevPadMask & mask) !== 0;
      if (isPressed) {
        prevPadMask |= mask;
        for (const a of actions) gamepadDown.add(a);
        if (!wasDown) {
          for (const a of actions) {
            gamepadPressed.add(a);
            if (a !== 'jumpWall') recordPress(a, now);
          }
          return true;
        }
      } else {
        prevPadMask &= ~mask;
      }
      return false;
    };

    const navConfirmEdge = bindPadBtn(0, btn(0), ['jumpWall', 'dropWall']);
    const navBackEdge = bindPadBtn(1, btn(1), ['wallRight']);
    bindPadBtn(2, btn(2), ['hopTable', 'wallLeft']);
    bindPadBtn(3, btn(3), ['wallUp']);
    bindPadBtn(12, btn(12), ['wallUp']);
    bindPadBtn(13, btn(13), ['dropWall']);
    bindPadBtn(14, btn(14), ['wallLeft']);
    bindPadBtn(15, btn(15), ['wallRight']);

    const navLeft = btn(14) || rawX < -0.55;
    const navRight = btn(15) || rawX > 0.55;
    const navUp = btn(12) || rawY < -0.55;
    const navDown = btn(13) || rawY > 0.55;
    const navDirMask = (navLeft ? 1 : 0) | (navRight ? 2 : 0) | (navUp ? 4 : 0) | (navDown ? 8 : 0);
    if (navDirMask !== 0) {
      const newEdges = navDirMask & ~prevNavDirMask;
      const fireMask = newEdges !== 0 ? newEdges : now >= nextNavRepeatAt && navDirMask === lastNavDirMask ? navDirMask : 0;
      if (fireMask !== 0) {
        if (fireMask & 1) emitGamepadNav('left');
        else if (fireMask & 2) emitGamepadNav('right');
        else if (fireMask & 4) emitGamepadNav('up');
        else if (fireMask & 8) emitGamepadNav('down');
        nextNavRepeatAt = now + (newEdges !== 0 ? 340 : 220);
        lastNavDirMask = navDirMask;
      }
    } else {
      lastNavDirMask = 0;
    }
    prevNavDirMask = navDirMask;
    if (navConfirmEdge) emitGamepadNav('confirm');
    if (navBackEdge) emitGamepadNav('back');

    const startDown = btn(9);
    const startBit = 1 << 9;
    const startWas = (prevPadMask & startBit) !== 0;
    if (startDown) {
      prevPadMask |= startBit;
      if (!startWas) {
        window.dispatchEvent(new CustomEvent('fishycat-gamepad-pause'));
      }
    } else {
      prevPadMask &= ~startBit;
    }
  };

  return {
    platform,
    sample() {
      actionInput.sample();
      sampleGamepads();
      latchEdge.clear();
      for (const [action, on] of latched) {
        if (!actionInput.wasPressed(action) && !gamepadPressed.has(action)) continue;
        const next = !on;
        latched.set(action, next);
        latchEdge.set(action, next);
        latchVisuals.get(action)?.(next);
      }
    },
    queuePress: recordPress,
    presses: () => presses,
    endFrame() {
      presses.length = 0;
      pendingButtonPulses.clear();
      gamepadPressed.clear();
      keyboard?.endFrame();
    },
    isDown: (action) =>
      latched.get(action) ?? (actionInput.isDown(action) || gamepadDown.has(action) || swipeHeldAction === action),
    wasPressed: (action) =>
      latched.has(action)
        ? latchEdge.get(action) === true
        : actionInput.wasPressed(action) || gamepadPressed.has(action),
    wasReleased: (action) =>
      latched.has(action) ? latchEdge.get(action) === false : actionInput.wasReleased(action),
    setToggle(action, on) {
      if (!latched.has(action)) {
        console.warn(`[input] 动作 ${action} 不是 mode: 'toggle'，setToggle 无效`);
        return;
      }
      if (latched.get(action) === on) return;
      latched.set(action, on);
      latchEdge.set(action, on);
      latchVisuals.get(action)?.(on);
    },
    horizontal: (axis = DEFAULT_AXIS) => {
      const base = actionInput.axis(`${axis}.h`);
      if (axis === DEFAULT_AXIS && gamepadHorizontal !== 0) {
        return Math.max(-1, Math.min(1, base + gamepadHorizontal));
      }
      return base;
    },
    vertical: (axis = DEFAULT_AXIS) => actionInput.axis(`${axis}.v`),
    lookDelta: (look = DEFAULT_LOOK) => lookPads.get(look)?.consumeDelta() ?? { x: 0, y: 0 },
    isLookActive: (look = DEFAULT_LOOK) => lookPads.get(look)?.isActive() ?? false,
    feedLookDelta: (dx, dy, look = DEFAULT_LOOK) => lookPads.get(look)?.feedDelta(dx, dy),
    setActionButtonVisible(action, visible) {
      if (isUnknownAction('setActionButtonVisible', action)) return;
      desiredActionVisible.set(action, visible);
      mobileButtons.get(action)?.setVisible(visible);
    },
    setActionLabel(action, label) {
      if (isUnknownAction('setActionLabel', action)) return;
      desiredActionLabels.set(action, label);
      mobileButtons.get(action)?.setLabel(label);
    },
    setActionBadge(action, iconHtml) {
      if (isUnknownAction('setActionBadge', action)) return;
      desiredActionBadges.set(action, iconHtml);
      mobileButtons.get(action)?.setBadge(iconHtml);
    },
    setActionHighlighted(action, highlighted) {
      if (isUnknownAction('setActionHighlighted', action)) return;
      mobileButtons.get(action)?.setHighlighted(highlighted);
    },
    setActionGuideHighlight(action, highlighted) {
      if (isUnknownAction('setActionGuideHighlight', action)) return;
      mobileButtons.get(action)?.setGuideHighlighted(highlighted);
    },
    setActionGuideDimmed(action, dimmed) {
      if (isUnknownAction('setActionGuideDimmed', action)) return;
      mobileButtons.get(action)?.setGuideDimmed(dimmed);
    },
    setAxisControlVisible(axis, visible) {
      desiredAxisVisible.set(axis, visible);
      mobileAxes.get(axis)?.setVisible(visible);
    },
    setAxisGuideHighlight(axis, dir) {
      mobileAxes.get(axis)?.setGuideHighlight(dir);
    },
    getControlLogicalRect(target) {
      if (!touchUiActive || !controls || controls.style.display === 'none') return null;
      if (target === 'move' || target === 'moveLeft' || target === 'moveRight') {
        const sub = target === 'moveLeft' ? 'left' : target === 'moveRight' ? 'right' : undefined;
        return mobileAxes.get('move')?.getLogicalRect(sub) ?? null;
      }
      return mobileButtons.get(target)?.getLogicalRect() ?? null;
    },
    setControlsVisible(visible) {
      controlsVisibleFlag = Boolean(visible);
      if (controls) {
        const showNow = touchUiActive && controlsVisibleFlag;
        controls.style.display = showNow ? '' : 'none';
        if (showNow) {
          updateMobileButtonLayout();
        } else {
          clearMobileTouchStates();
        }
      }
      if (!visible) {
        keyboard?.clear();
        mouse?.clear();
        actionInput.reset();
      }
    },
    isTouchUiVisible() {
      return touchUiActive;
    },
    setTouchControlsMode(mode) {
      touchMode = mode === 'on' || mode === 'off' ? mode : 'auto';
      syncTouchUiVisibility();
    },
    setWallSwipeEnabled(enabled) {
      wallSwipeDesired = Boolean(enabled);
      wallSwipeEnabled = wallSwipeDesired && touchUiActive;
      if (wallSwipeZone) {
        wallSwipeZone.classList.toggle('is-hidden', !wallSwipeEnabled);
        wallSwipeZone.style.pointerEvents = wallSwipeEnabled ? 'auto' : 'none';
      }
      if (!wallSwipeEnabled) {
        clearSwipeGesture();
      }
    },
    resetInputs() {
      clearMobileTouchStates();
      keyboard?.clear();
      mouse?.clear();
      actionInput.reset();
    },
    setKeyBindings(bindings) {
      applyKeyBindingsToMaps(bindings);
    },
    setGamepadDeadzone(deadzone) {
      gamepadDeadzone = Math.max(0.1, Math.min(0.35, Number.isFinite(deadzone) ? deadzone : 0.2));
    },
    getActiveDevice() {
      return activeDevice;
    },
    onActiveDeviceChange(listener) {
      deviceListeners.add(listener);
      listener(activeDevice);
      return () => {
        deviceListeners.delete(listener);
      };
    },
    getWallDropPromptKey() {
      if (activeDevice === 'playstation') return '↓ / ✕';
      if (activeDevice === 'xbox') return '↓ / A';
      return `↓ / ${formatKeyCodeLabel(activeBindings.dropWall)}`;
    },
    getGuideActionBadge(action) {
      if (activeDevice === 'xbox') {
        switch (action) {
          case 'moveLeft': return 'L-Stick ◀';
          case 'moveRight': return 'L-Stick ▶';
          case 'hopTable': return 'X';
          case 'jumpWall': return 'A / Y';
          case 'wallLeft': return '◀ / X';
          case 'wallRight': return '▶ / B';
          case 'wallUp': return '▲ / Y';
          case 'dropWall': return '▼ / A';
        }
      }
      if (activeDevice === 'playstation') {
        switch (action) {
          case 'moveLeft': return 'L-Stick ◀';
          case 'moveRight': return 'L-Stick ▶';
          case 'hopTable': return '□';
          case 'jumpWall': return '✕ / △';
          case 'wallLeft': return '◀ / □';
          case 'wallRight': return '▶ / ○';
          case 'wallUp': return '▲ / △';
          case 'dropWall': return '▼ / ✕';
        }
      }
      const joinPrimaryAndAlt = (primaryCode: string, altGlyph: string): string => {
        const label = formatKeyCodeLabel(primaryCode);
        return label === altGlyph ? label : `${label} / ${altGlyph}`;
      };
      switch (action) {
        case 'moveLeft': return joinPrimaryAndAlt(activeBindings.moveLeft, '←');
        case 'moveRight': return joinPrimaryAndAlt(activeBindings.moveRight, '→');
        case 'hopTable': return formatKeyCodeLabel(activeBindings.hopTable);
        case 'jumpWall': return joinPrimaryAndAlt(activeBindings.jumpWall, '↑');
        case 'wallLeft': return `← / ${formatKeyCodeLabel(activeBindings.moveLeft)}`;
        case 'wallRight': return `→ / ${formatKeyCodeLabel(activeBindings.moveRight)}`;
        case 'wallUp': return `↑ / ${formatKeyCodeLabel(activeBindings.jumpWall)}`;
        case 'dropWall': return `↓ / ${formatKeyCodeLabel(activeBindings.dropWall)}`;
      }
    },
    updateLayout() {
      syncTouchUiVisibility();
    },
    dispose() {
      window.removeEventListener('pointerdown', onAnyPointerToKb);
      deviceListeners.clear();
      window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
      if (touchListenersBound) {
        touchListenersBound = false;
        window.removeEventListener('blur', onWindowBlur);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      for (const reset of dragResets) reset();
      dragResets.length = 0;
      for (const axis of mobileAxes.values()) axis.dispose();
      mobileAxes.clear();
      latched.clear();
      latchEdge.clear();
      latchVisuals.clear();
      mobileButtons.clear();
      warnedUnknownActions.clear();
      for (const pad of lookPads.values()) pad.dispose();
      lookPads.clear();
      keyboard?.dispose();
      mouse?.dispose();
      actionInput.reset();
      gamepadDown.clear();
      gamepadPressed.clear();
      gamepadHorizontal = 0;
      prevPadMask = 0;
      controls?.remove();
      controls = null;
    },
  };
}

function pcLookRequireButton(look: InputLookConfig): number | null {
  const required = look.pc?.requireButton;
  return required === undefined ? 2 : required;
}

const MOUSE_TOKEN = /^Mouse([0-4])$/;

function splitPcBinding(names: readonly string[]): { codes: string[]; mouseButtons: number[] } {
  const codes: string[] = [];
  const mouseButtons: number[] = [];
  for (const name of names) {
    const matched = MOUSE_TOKEN.exec(name);
    if (matched) mouseButtons.push(Number(matched[1]));
    else codes.push(name);
  }
  return { codes, mouseButtons };
}

interface MouseButtons {
  isDown(button: number): boolean;
  clear(): void;
  dispose(): void;
}

function createMouseButtons(
  canvas: HTMLElement,
  options: { suppressContextMenu: boolean },
): MouseButtons {
  const held = new Set<number>();
  const onDown = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    held.add(event.button);
  };
  const onUp = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse') return;
    held.delete(event.button);
  };
  const clear = (): void => held.clear();
  const onContextMenu = (event: MouseEvent): void => event.preventDefault();

  canvas.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', clear);
  if (options.suppressContextMenu) canvas.addEventListener('contextmenu', onContextMenu);

  return {
    isDown: (button) => held.has(button),
    clear,
    dispose() {
      clear();
      canvas.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', clear);
      document.removeEventListener('visibilitychange', clear);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}

const KEY_NAME_HINTS: Record<string, string> = {
  UP: 'ArrowUp',
  DOWN: 'ArrowDown',
  LEFT: 'ArrowLeft',
  RIGHT: 'ArrowRight',
  SPACE: 'Space',
  ENTER: 'Enter',
  SHIFT: 'ShiftLeft',
  CTRL: 'ControlLeft',
  ALT: 'AltLeft',
  TAB: 'Tab',
  ESC: 'Escape',
  MOUSE_LEFT: 'Mouse0',
  MOUSE_MIDDLE: 'Mouse1',
  MOUSE_RIGHT: 'Mouse2',
};

function keyNameHint(name: string): string | null {
  if (MOUSE_TOKEN.test(name)) return null;
  if (KEY_NAME_HINTS[name]) return KEY_NAME_HINTS[name];
  if (/^[A-Za-z]$/.test(name)) return `Key${name.toUpperCase()}`;
  if (/^[0-9]$/.test(name)) return `Digit${name}`;
  if (name !== name.trim()) return `"${name.trim()}"（去掉首尾空格）`;
  if (/^[a-z]/.test(name)) return name.charAt(0).toUpperCase() + name.slice(1);
  return null;
}

function warnSuspectKeyNames(config: InputConfigFile): void {
  const names = new Set<string>();
  for (const axis of Object.values(config.axes ?? {})) {
    for (const group of [axis.pc.horizontal, axis.pc.vertical]) {
      group.negative.forEach((name) => names.add(name));
      group.positive.forEach((name) => names.add(name));
    }
  }
  for (const action of Object.values(config.actions ?? {})) {
    action.pc.forEach((name) => names.add(name));
  }
  for (const name of names) {
    const hint = keyNameHint(name);
    if (hint) {
      console.warn(
        `[input] 键名 "${name}" 不是 KeyboardEvent.code，永远不会触发；应写成 ${hint}`,
      );
    }
  }
}

function collectPreventDefault(config: InputConfigFile): string[] {
  const codes = new Set<string>();
  const add = (name: string): void => {
    if (!MOUSE_TOKEN.test(name)) codes.add(name);
  };
  for (const axis of Object.values(config.axes ?? {})) {
    axis.pc.horizontal.negative.forEach(add);
    axis.pc.horizontal.positive.forEach(add);
    axis.pc.vertical.negative.forEach(add);
    axis.pc.vertical.positive.forEach(add);
  }
  for (const action of Object.values(config.actions ?? {})) action.pc.forEach(add);
  for (const code of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']) codes.add(code);
  return [...codes];
}

interface ButtonDrag {
  begin(event: PointerEvent): void;
  end(event: PointerEvent): void;
  reset(): void;
}

function createButtonDrag(
  button: HTMLElement,
  action: string,
  config: NonNullable<InputActionConfig['mobile']['drag']>,
  getPad: () => LookPad | undefined,
): ButtonDrag {
  const factor = config.sensitivity ?? 1;
  const deadZonePx = Math.max(0, config.deadZonePx ?? 0);
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let crossed = false;
  let warnedMissingLook = false;

  const onMove = (event: PointerEvent): void => {
    if (event.pointerId !== pointerId) return;
    event.preventDefault();

    if (!crossed) {
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < deadZonePx) return;
      crossed = true;
      lastX = event.clientX;
      lastY = event.clientY;
      return;
    }

    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;

    const pad = getPad();
    if (!pad) {
      if (!warnedMissingLook) {
        warnedMissingLook = true;
        console.warn(
          `[input] 动作 ${action} 配了 mobile.drag 但 look 通道 "${config.look ?? 'look'}" 不存在，拖拽已忽略`,
        );
      }
      return;
    }
    if (pad.isActive()) return;
    pad.feedDelta(dx * factor, dy * factor);
  };

  button.addEventListener('pointermove', onMove);

  return {
    begin(event) {
      if (pointerId !== null) return;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      lastX = startX;
      lastY = startY;
      crossed = deadZonePx === 0;
    },
    end(event) {
      if (event.pointerId === pointerId) pointerId = null;
    },
    reset() {
      pointerId = null;
      crossed = deadZonePx === 0;
    },
  };
}

function applyEdgeAnchors(
  element: HTMLElement,
  mobile: { x: number; y: number; radius: number },
): void {
  const size = mobile.radius * 2;
  element.style.position = 'absolute';
  element.style.width = `${size}px`;
  element.style.height = `${size}px`;
  if (mobile.x < 0) element.style.right = `${-mobile.x - mobile.radius}px`;
  else element.style.left = `${mobile.x - mobile.radius}px`;
  if (mobile.y < 0) element.style.bottom = `${-mobile.y - mobile.radius}px`;
  else element.style.top = `${mobile.y - mobile.radius}px`;
}
