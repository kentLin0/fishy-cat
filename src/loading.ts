/**
 * 与 index.html 内联《小橘猫追鱼》Loading 幕布通信的类型安全桥接层。
 * 若运行环境未注入内联脚本，所有调用均优雅降级为空操作，绝不阻断游戏启动。
 */

export interface AppLoadingState {
  visible: boolean;
  progress: number;
  stage: string;
  failed: boolean;
}

interface AppLoadingBridge {
  set(progress: number, stage?: string, tip?: string): void;
  done(onInteractive?: () => void): void;
  fail(message: string): void;
  state(): AppLoadingState;
}

declare global {
  interface Window {
    __APP_LOADING__?: AppLoadingBridge;
  }
}

export function setLoadingStage(progress: number, stage: string, tip?: string): void {
  window.__APP_LOADING__?.set(progress, stage, tip);
}

export function finishLoadingScreen(onInteractive?: () => void): void {
  const bridge = window.__APP_LOADING__;
  if (bridge) {
    bridge.done(onInteractive);
  } else {
    onInteractive?.();
  }
}

export function failLoadingScreen(message: string): void {
  window.__APP_LOADING__?.fail(message);
}

export function getLoadingState(): AppLoadingState {
  return (
    window.__APP_LOADING__?.state() ?? {
      visible: false,
      progress: 100,
      stage: 'ready',
      failed: false,
    }
  );
}
