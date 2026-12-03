/**
 * 视角通道（look）：把指针位移累积成「本帧位移」，消费型，读一次即清零。
 */
export interface LookPadOptions {
  sensitivity?: number;
  invertY?: boolean;
  deadZonePx?: number;
  pointerTypes?: readonly string[];
  requireButton?: number | null;
  canStart?: (origin: { x: number; y: number }) => boolean;
}

export interface LookPad {
  consumeDelta(): { x: number; y: number };
  feedDelta(dx: number, dy: number): void;
  isActive(): boolean;
  reset(): void;
  setEnabled(enabled: boolean): void;
  dispose(): void;
}

const DEFAULT_SENSITIVITY = 1;
const DEFAULT_DEAD_ZONE_PX = 2;
const BUTTON_TO_MASK: readonly number[] = [1, 4, 2, 8, 16];

export function createLookPad(element: HTMLElement, options: LookPadOptions = {}): LookPad {
  const sensitivity = options.sensitivity ?? DEFAULT_SENSITIVITY;
  const invertY = options.invertY ?? false;
  const deadZonePx = Math.max(0, options.deadZonePx ?? DEFAULT_DEAD_ZONE_PX);
  const pointerTypes = options.pointerTypes;
  const requireButton = options.requireButton ?? null;
  const canStart = options.canStart;

  const previousTouchAction = element.style.touchAction;
  element.style.touchAction = 'none';

  let enabled = true;
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastY = 0;
  let moved = false;
  let accumulatedX = 0;
  let accumulatedY = 0;
  let hoverX: number | null = null;
  let hoverY: number | null = null;

  const typeAllowed = (event: PointerEvent): boolean =>
    !pointerTypes || pointerTypes.includes(event.pointerType);

  const allowed = (event: PointerEvent): boolean => {
    if (!typeAllowed(event)) return false;
    if (requireButton !== null && event.pointerType === 'mouse' && event.button !== requireButton) {
      return false;
    }
    return true;
  };

  const buttonStillHeld = (event: PointerEvent): boolean => {
    if (requireButton === null || event.pointerType !== 'mouse') return true;
    const mask = BUTTON_TO_MASK[requireButton] ?? 0;
    return (event.buttons & mask) !== 0;
  };

  const isLocked = (): boolean => document.pointerLockElement === element;

  const push = (dx: number, dy: number): void => {
    accumulatedX += dx * sensitivity;
    accumulatedY += dy * sensitivity * (invertY ? -1 : 1);
  };

  const release = (): void => {
    pointerId = null;
    moved = false;
  };

  const onLeave = (): void => {
    hoverX = null;
    hoverY = null;
  };

  const onDown = (event: PointerEvent): void => {
    if (!enabled || pointerId !== null || !allowed(event)) return;
    if (canStart && !canStart({ x: event.clientX, y: event.clientY })) return;
    pointerId = event.pointerId;
    hoverX = null;
    hoverY = null;
    startX = event.clientX;
    startY = event.clientY;
    lastX = startX;
    lastY = startY;
    moved = false;
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    event.preventDefault();
  };

  const onMove = (event: PointerEvent): void => {
    if (!enabled) return;

    if (isLocked()) {
      if (!typeAllowed(event) || !buttonStillHeld(event)) return;
      hoverX = null;
      hoverY = null;
      push(event.movementX, event.movementY);
      return;
    }

    if (requireButton === null && pointerId === null && event.pointerType === 'mouse') {
      if (!typeAllowed(event)) return;
      if (hoverX !== null && hoverY !== null) {
        push(event.clientX - hoverX, event.clientY - hoverY);
      }
      hoverX = event.clientX;
      hoverY = event.clientY;
      return;
    }

    if (event.pointerId !== pointerId) return;
    event.preventDefault();

    if (!moved) {
      if (deadZonePx > 0) {
        if (Math.hypot(event.clientX - startX, event.clientY - startY) < deadZonePx) return;
        moved = true;
        lastX = event.clientX;
        lastY = event.clientY;
        return;
      }
      moved = true;
    }

    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    push(dx, dy);
  };

  const onUp = (event: PointerEvent): void => {
    if (event.pointerId === pointerId) release();
  };

  const reset = (): void => {
    release();
    onLeave();
    accumulatedX = 0;
    accumulatedY = 0;
  };

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onUp);
  element.addEventListener('lostpointercapture', onUp);
  element.addEventListener('pointerleave', onLeave);

  return {
    consumeDelta() {
      const delta = { x: accumulatedX, y: accumulatedY };
      accumulatedX = 0;
      accumulatedY = 0;
      return delta;
    },
    feedDelta(dx, dy) {
      if (enabled) push(dx, dy);
    },
    isActive() {
      return pointerId !== null;
    },
    reset,
    setEnabled(value: boolean) {
      enabled = value;
      if (!value) reset();
    },
    dispose() {
      reset();
      element.style.touchAction = previousTouchAction;
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerup', onUp);
      element.removeEventListener('pointercancel', onUp);
      element.removeEventListener('lostpointercapture', onUp);
      element.removeEventListener('pointerleave', onLeave);
    },
  };
}
