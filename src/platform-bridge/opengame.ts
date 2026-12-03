import type {
  CloudLoadResult,
  CloudSaveAdapter,
  CloudWriteResult,
  LeaderboardAdapter,
  LeaderboardBoardSpec,
  LeaderboardQueryResult,
  LeaderboardReportResult,
  PlatformBridge,
  PlatformState,
  PreviewBridge,
  PreviewConnectOptions,
} from './contracts';

declare global {
  interface Window {
    __OPENGAME_READY__?: boolean;
  }
}

/**
 * OpenGame / 独立 Web 平台适配器：
 * - 零第三方私有 SDK、零外部域名请求，完全满足 OpenGame 静态包安全校验；
 * - 首帧提交时派发 `og:ready` 信号（兼容 OpenGame 自动检测首帧可玩耗时）；
 * - 存档走本机 localStorage（由 PlayerProgression 负责），排行榜当前返回本地模式，
 *   后续接入 OpenGame 官方 SDK / api.opengame.gg 时仅需完善本文件即可，游戏核心零改动。
 */
export function createOpenGamePlatformBridge(): PlatformBridge {
  let disposed = false;
  let readyEmitted = false;

  const noopCloudSave = (): CloudSaveAdapter => {
    let saveDisposed = false;
    return {
      get disposed() {
        return saveDisposed;
      },
      setDebounceMs() {
        // 独立 Web 模式仅写本地缓存，无需远端防抖
      },
      async loadCloud(): Promise<CloudLoadResult> {
        return { result: 'LOCAL_ONLY', source: 'local' };
      },
      async setFields(): Promise<CloudWriteResult> {
        return { result: 'OK', source: 'local' };
      },
      async flush(): Promise<CloudWriteResult> {
        return { result: 'OK', source: 'local' };
      },
      dispose() {
        saveDisposed = true;
      },
    };
  };

  const localOnlyLeaderboard = (): LeaderboardAdapter => ({
    supported: false,
    configure(_spec: LeaderboardBoardSpec) {
      // TODO: 接入 OpenGame 官方排行榜 API 时在此注册榜配置
    },
    async report(): Promise<LeaderboardReportResult> {
      return { result: 'LOCAL_ONLY' };
    },
    async query(): Promise<LeaderboardQueryResult> {
      return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
    },
  });

  const emitOpenGameReady = (): void => {
    if (readyEmitted) return;
    readyEmitted = true;
    try {
      window.__OPENGAME_READY__ = true;
      window.dispatchEvent(new CustomEvent('og:ready'));
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'og:ready' }, '*');
      }
    } catch {
      // 忽略受限宿主环境下的跨域通知异常
    }
  };

  return {
    target: 'opengame',
    async init() {
      // 纯静态 Web / OpenGame 无需登录或初始化外部会话
    },
    async whenReady() {
      // 立即返回，永不阻塞首帧
    },
    isReady() {
      return false;
    },
    getPlayerId() {
      return '';
    },
    getPlayerName() {
      return '';
    },
    onStateChange(_listener: (state: PlatformState) => void) {
      return () => {};
    },
    connectPreview(_canvas: HTMLCanvasElement, _options: PreviewConnectOptions): PreviewBridge {
      return {
        afterRender() {
          // 独立 Web 无需逐帧合成截屏回调
        },
        markReady() {
          emitOpenGameReady();
        },
        dispose() {
          // 无额外监听器需要释放
        },
      };
    },
    createCloudSave: noopCloudSave,
    createLeaderboard: localOnlyLeaderboard,
    dispose() {
      if (disposed) return;
      disposed = true;
    },
  };
}
