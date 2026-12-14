import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents:
      "export { normalizeKeyboardCode, sanitizePressTime, createKeyboard, createActionInput } from './input-primitives.ts'; export { assignKeyBindingWithSwap, DEFAULT_KEY_BINDINGS, formatKeyCodeLabel } from '../settings.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const {
  normalizeKeyboardCode,
  sanitizePressTime,
  createKeyboard,
  createActionInput,
  assignKeyBindingWithSwap,
  DEFAULT_KEY_BINDINGS,
  formatKeyCodeLabel,
} = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

class FakeTarget {
  constructor() {
    this.listeners = new Map();
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  dispatch(type, event) {
    for (const fn of this.listeners.get(type) ?? []) {
      fn(event);
    }
  }
}

function keyEvent(props = {}) {
  return {
    code: '',
    key: '',
    keyCode: 0,
    which: 0,
    repeat: false,
    timeStamp: 100,
    target: { tagName: 'CANVAS', isContentEditable: false },
    preventDefault() {
      this.defaultPrevented = true;
    },
    defaultPrevented: false,
    ...props,
  };
}

test('normalizeKeyboardCode 兼容标准方向键、小键盘方向键、缺失 code 与中文输入法', () => {
  assert.equal(normalizeKeyboardCode({ code: 'ArrowLeft', key: 'ArrowLeft', keyCode: 37, which: 37 }), 'ArrowLeft');
  assert.equal(normalizeKeyboardCode({ code: 'Numpad4', key: 'ArrowLeft', keyCode: 37, which: 37 }), 'ArrowLeft');
  assert.equal(normalizeKeyboardCode({ code: 'Numpad6', key: 'ArrowRight', keyCode: 39, which: 39 }), 'ArrowRight');
  assert.equal(normalizeKeyboardCode({ code: 'Numpad8', key: 'ArrowUp', keyCode: 38, which: 38 }), 'ArrowUp');
  assert.equal(normalizeKeyboardCode({ code: 'Numpad2', key: 'ArrowDown', keyCode: 40, which: 40 }), 'ArrowDown');

  assert.equal(normalizeKeyboardCode({ code: '', key: 'Left', keyCode: 37, which: 37 }), 'ArrowLeft');
  assert.equal(normalizeKeyboardCode({ code: 'Unidentified', key: 'Right', keyCode: 39, which: 39 }), 'ArrowRight');
  assert.equal(normalizeKeyboardCode({ code: '', key: '', keyCode: 38, which: 38 }), 'ArrowUp');
  assert.equal(normalizeKeyboardCode({ code: '', key: '', keyCode: 0, which: 40 }), 'ArrowDown');

  assert.equal(normalizeKeyboardCode({ code: 'KeyA', key: 'Process', keyCode: 229, which: 229 }), 'KeyA');
  assert.equal(normalizeKeyboardCode({ code: '', key: 'd', keyCode: 68, which: 68 }), 'KeyD');
  assert.equal(normalizeKeyboardCode({ code: '', key: 'Spacebar', keyCode: 32, which: 32 }), 'Space');
});

test('createKeyboard 与 ActionInput 对 WASD 和方向键表现一致且不被按钮焦点吞掉', () => {
  const target = new FakeTarget();
  const presses = [];
  const keyboard = createKeyboard(target, {
    preventDefault: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'],
    onPress: (code) => presses.push(code),
  });
  const actions = createActionInput({
    keyboard,
    actions: {
      jumpWall: ['Space', 'KeyW', 'ArrowUp'],
      wallLeft: ['KeyA', 'ArrowLeft'],
      wallRight: ['KeyD', 'ArrowRight'],
      dropWall: ['KeyS', 'ArrowDown'],
    },
    axes: {
      'move.h': {
        negative: ['KeyA', 'ArrowLeft'],
        positive: ['KeyD', 'ArrowRight'],
      },
    },
  });

  // 即使焦点停留在 BUTTON 上，方向键依然生效并阻止默认滚动；Space 不触发游戏动作以免重复激活按钮
  const btnTarget = { tagName: 'BUTTON', isContentEditable: false };
  const arrowLeftEvt = keyEvent({ code: '', key: 'ArrowLeft', keyCode: 37, target: btnTarget });
  target.dispatch('keydown', arrowLeftEvt);
  actions.sample();
  assert.equal(arrowLeftEvt.defaultPrevented, true);
  assert.equal(actions.axis('move.h'), -1);
  assert.equal(actions.wasPressed('wallLeft'), true);

  target.dispatch('keyup', keyEvent({ code: 'Numpad4', key: '4', keyCode: 37, target: btnTarget }));
  // 松开带原始 Numpad4 但切回 NumLock 的事件也不卡键（如果按下时是 Numpad4）
  target.dispatch('keyup', keyEvent({ code: '', key: 'ArrowLeft', keyCode: 37, target: btnTarget }));
  actions.sample();
  assert.equal(actions.axis('move.h'), 0);

  target.dispatch('keydown', keyEvent({ code: 'Space', key: ' ', keyCode: 32, target: btnTarget }));
  actions.sample();
  assert.equal(actions.wasPressed('jumpWall'), false);

  // 普通画布聚焦时 ArrowUp 与 KeyW 等效
  target.dispatch('keydown', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', keyCode: 38 }));
  actions.sample();
  assert.equal(actions.wasPressed('jumpWall'), true);
  target.dispatch('keyup', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', keyCode: 38 }));
  keyboard.endFrame();

  // INPUT 聚焦时拦截所有游戏按键
  const inputTarget = { tagName: 'INPUT', isContentEditable: false };
  target.dispatch('keydown', keyEvent({ code: 'ArrowRight', key: 'ArrowRight', keyCode: 39, target: inputTarget }));
  actions.sample();
  assert.equal(actions.axis('move.h'), 0);
  assert.deepEqual(presses, ['ArrowLeft', 'ArrowUp']);

  keyboard.dispose();
});

test('sanitizePressTime 屏蔽跨时钟域偏差与未来时间戳，仅采信合理 60ms 窗口内的事件时间', () => {
  const now = 5000;
  const origin = 1_700_000_000_000;
  // 正常同帧稍早事件（-12ms）保留原始精度
  assert.equal(sanitizePressTime(4988, now, origin), 4988);
  // Epoch 毫秒也能准确换算到 performance.now()
  assert.equal(sanitizePressTime(origin + 4990, now, origin), 4990);
  // 模拟父 iframe 早启动 300 秒导致 event.timeStamp 偏大（在未来）
  assert.equal(sanitizePressTime(now + 300_000, now, origin), now);
  // 模拟系统时钟错乱导致时间戳落后数分钟或为负数/NaN
  assert.equal(sanitizePressTime(now - 120_000, now, origin), now);
  assert.equal(sanitizePressTime(-50, now, origin), now);
  assert.equal(sanitizePressTime(Number.NaN, now, origin), now);
});

test('assignKeyBindingWithSwap 支持键位冲突自动互换 (Swap) 并拒收系统保留键', () => {
  const base = { ...DEFAULT_KEY_BINDINGS };
  assert.equal(base.moveLeft, 'KeyA');
  assert.equal(base.moveRight, 'KeyD');
  assert.equal(base.hopTable, 'Space');
  assert.equal(base.jumpWall, 'KeyW');
  assert.equal(base.dropWall, 'KeyS');

  // 将左移重映射为已被右移占用的 KeyD：自动互换为 moveLeft=KeyD, moveRight=KeyA
  const swapped = assignKeyBindingWithSwap(base, 'moveLeft', 'KeyD');
  assert.ok(swapped);
  assert.equal(swapped.moveLeft, 'KeyD');
  assert.equal(swapped.moveRight, 'KeyA');
  assert.equal(swapped.hopTable, 'Space');
  assert.equal(swapped.jumpWall, 'KeyW');
  assert.equal(swapped.dropWall, 'KeyS');

  // 将跳上墙重映射为已被上桌占用的 Space：两者安全互换
  const swapHopAndWall = assignKeyBindingWithSwap(swapped, 'jumpWall', 'Space');
  assert.ok(swapHopAndWall);
  assert.equal(swapHopAndWall.jumpWall, 'Space');
  assert.equal(swapHopAndWall.hopTable, 'KeyW');

  // 支持修饰键/数字键等合法键位
  const shifted = assignKeyBindingWithSwap(swapHopAndWall, 'jumpWall', 'ShiftLeft');
  assert.ok(shifted);
  assert.equal(shifted.jumpWall, 'ShiftLeft');
  assert.equal(formatKeyCodeLabel(shifted.jumpWall), 'Shift');

  // 禁止绑定系统功能或全局快捷保留键
  for (const forbidden of ['Escape', 'Tab', 'Enter', 'KeyP', 'KeyM', 'KeyH', 'F5']) {
    assert.equal(assignKeyBindingWithSwap(shifted, 'dropWall', forbidden), null);
  }
});

test('连续快按与高帧波动下脉冲边沿锁存零丢键回归测试', () => {
  const target = new FakeTarget();
  const capturedPresses = [];
  const keyboard = createKeyboard(target, {
    preventDefault: ['Space', 'ArrowUp'],
    onPress: (code, time) => capturedPresses.push({ code, time }),
  });
  const actions = createActionInput({
    keyboard,
    actions: {
      jumpWall: ['Space', 'KeyW', 'ArrowUp'],
    },
    axes: {},
  });

  // 场景 A：单帧掉帧前极短 12ms 内按完松开（Down+Up 均落在下一次 sample() 前），脉冲不能丢失
  target.dispatch('keydown', keyEvent({ code: 'KeyW', key: 'w', timeStamp: 100 }));
  target.dispatch('keyup', keyEvent({ code: 'KeyW', key: 'w', timeStamp: 112 }));
  actions.sample();
  assert.equal(actions.wasPressed('jumpWall'), true, '超短脉冲边沿在掉帧延迟采样时必须保留');
  assert.equal(actions.isDown('jumpWall'), false);
  keyboard.endFrame();

  // 场景 B：同一逻辑帧内快速连续 2 次按键，pulse 与 onPress 回调均不丢帧
  target.dispatch('keydown', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', timeStamp: 200 }));
  target.dispatch('keyup', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', timeStamp: 215 }));
  target.dispatch('keydown', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', timeStamp: 230 }));
  target.dispatch('keyup', keyEvent({ code: 'ArrowUp', key: 'ArrowUp', timeStamp: 245 }));
  actions.sample();
  assert.equal(actions.wasPressed('jumpWall'), true);
  assert.equal(capturedPresses.length, 3, '连续极短点按应完整捕捉全部 3 次边沿');
  keyboard.endFrame();
  keyboard.dispose();
});
