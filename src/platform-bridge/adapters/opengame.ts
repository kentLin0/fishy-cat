import { og, type ScoreEntry } from '@opengamehq/sdk';
import opengameManifest from '../../../opengame.json';
import { isOpenGameHosted } from '../../i18n';
import { createNoopRewardedAdAdapter } from '../noop-ad';
import type {
  AuthState,
  CloudLoadResult,
  CloudSaveAdapter,
  CloudWriteResult,
  LeaderboardAdapter,
  LeaderboardBoardSpec,
  LeaderboardEntry,
  LeaderboardQueryResult,
  LeaderboardReportResult,
  PlatformBridge,
  PlatformState,
  PreviewBridge,
  PreviewConnectOptions,
} from '../contracts';

declare global {
  interface Window {
    __OPENGAME_READY__?: boolean;
  }
}

/**
 * OpenGame / 独立 Web 平台适配器（基于官方 `@opengamehq/sdk`）：
 * - 在 OpenGame 线上环境与 `opengame dev` 本地沙盒中自动完成握手、首帧 `og.ready()`、
 *   宿主海报暂停/静音控制（`og.onPause` / `og.audio.onHostMute`）、全服速通与无限鱼数排行榜、成就与事件上报；
 * - 在普通独立浏览器打开时，`og.init()` 立即以离线模式返回，自动平滑回退为本机纪录模式，零报错畅玩；
 * - OpenGame 渠道严格保持零广告、零外链，激励视频适配器固定返回不支持。
 */
export function createOpenGamePlatformBridge(): PlatformBridge {
  let disposed = false;
  let readyEmitted = false;
  let state: PlatformState = 'pending';
  let hasLeaderboards = false;
  let playerId = '';
  let playerName = '';

  const isEmbedded = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  // 仅当真正嵌入 OpenGame 线上宿主或 opengame dev 沙盒（4590/4591）时才预设海报静音；
  // 普通浏览器或 IDE 侧边栏预览打开独立 localhost 时不预设静音，避免 4 秒握手期间吞掉首次点击的音频解锁手势。
  const isLikelyOpenGameEmbed = (() => {
    if (!isEmbedded) return false;
    if (isOpenGameHosted()) return true;
    try {
      const parentUrl = document.referrer || window.location.ancestorOrigins?.[0] || '';
      if (parentUrl) {
        const u = new URL(parentUrl);
        return (
          u.hostname === 'opengame.io' ||
          u.hostname.endsWith('.opengame.io') ||
          u.hostname.endsWith('.opengame.gg') ||
          ((u.hostname === 'localhost' || u.hostname === '127.0.0.1') &&
            (u.port === '4590' || u.port === '4591'))
        );
      }
      const selfHost = window.location.hostname;
      if (selfHost === 'localhost' || selfHost === '127.0.0.1') {
        return false;
      }
    } catch {
      // 忽略 URL 解析异常
    }
    return true;
  })();

  let hostPaused = false;
  let hostMuted = isLikelyOpenGameEmbed;

  const stateListeners = new Set<(next: PlatformState) => void>();
  const playerListeners = new Set<(player: { id: string; name: string }) => void>();
  const pauseListeners = new Set<(paused: boolean) => void>();
  const muteListeners = new Set<(muted: boolean) => void>();
  const sdkUnsubs: Array<() => void> = [];
  const unlockedThisSession = new Set<string>();

  let initPromise: Promise<void> | null = null;

  const notifyState = (next: PlatformState): void => {
    if (state === next) return;
    state = next;
    for (const fn of stateListeners) {
      try {
        fn(state);
      } catch {
        // 忽略单个监听器异常
      }
    }
  };

  const notifyPause = (paused: boolean): void => {
    hostPaused = paused;
    for (const fn of pauseListeners) {
      try {
        fn(hostPaused);
      } catch {
        // 忽略单个监听器异常
      }
    }
  };

  const notifyMute = (muted: boolean): void => {
    hostMuted = muted;
    for (const fn of muteListeners) {
      try {
        fn(hostMuted);
      } catch {
        // 忽略单个监听器异常
      }
    }
  };

  const startInit = (): Promise<void> => {
    if (initPromise) return initPromise;

    sdkUnsubs.push(
      og.player.onChange((player) => {
        const nextId = typeof player.id === 'string' ? player.id : '';
        const nextName = typeof player.handle === 'string' ? player.handle : '';
        const changed = nextId !== playerId || nextName !== playerName;
        playerId = nextId;
        playerName = nextName;
        if (!disposed && changed) {
          for (const fn of playerListeners) {
            try {
              fn({ id: playerId, name: playerName });
            } catch {
              // 忽略单个监听器异常
            }
          }
        }
      }),
    );

    initPromise = og
      .init({ manifest: opengameManifest })
      .then((env) => {
        if (disposed) return;
        hasLeaderboards = env.capabilities.includes('leaderboards');
        if (env.connected) {
          sdkUnsubs.push(
            og.onPause((paused) => {
              if (!disposed) notifyPause(paused);
            }),
          );
          sdkUnsubs.push(
            og.audio.onHostMute((muted) => {
              if (!disposed) notifyMute(muted);
            }),
          );
          notifyState('active');
        } else {
          notifyPause(false);
          notifyMute(false);
          notifyState('noop');
        }
      })
      .catch(() => {
        if (disposed) return;
        hasLeaderboards = false;
        notifyPause(false);
        notifyMute(false);
        notifyState('noop');
      });

    return initPromise;
  };

  const noopCloudSave = (): CloudSaveAdapter => {
    let saveDisposed = false;
    return {
      get disposed() {
        return saveDisposed;
      },
      setDebounceMs() {
        // OpenGame / 独立 Web 模式进度写本机 localStorage，排行成绩走 og.leaderboard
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

  const createOgLeaderboard = (): LeaderboardAdapter => ({
    get supported(): boolean {
      // 初始化未完成前保持 true，使排行榜服务等待 whenReady() 后再精确判定
      return state === 'pending' ? true : hasLeaderboards;
    },
    configure(_spec: LeaderboardBoardSpec) {
      // 榜单结构已在 opengame.json 静态声明并随 og.init({ manifest }) 注入
    },
    async report(
      boardKey: string,
      score: number,
      _playerName?: string,
      metadata?: Record<string, string>,
    ): Promise<LeaderboardReportResult> {
      await startInit();
      if (!hasLeaderboards) return { result: 'LOCAL_ONLY' };
      const safeScore = Math.floor(score);
      if (!Number.isFinite(safeScore) || safeScore <= 0) {
        return { result: 'INVALID_SCORE' };
      }
      const hasMeta = metadata && Object.keys(metadata).length > 0;
      const res = hasMeta
        ? await og.leaderboard(boardKey).submit(safeScore, metadata)
        : await og.leaderboard(boardKey).submit(safeScore);
      if (res.ok) {
        return { result: 'OK' };
      }
      if (res.error === 'board_unavailable' || res.error === 'invalid_board') {
        return { result: 'BOARD_NOT_FOUND', message: res.reason ?? res.error };
      }
      return { result: 'PLATFORM_UNAVAILABLE', message: res.reason ?? res.error };
    },
    async query(boardKey: string, limit: number): Promise<LeaderboardQueryResult> {
      await startInit();
      if (!hasLeaderboards) {
        return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
      }
      const safeLimit = Math.max(1, Math.min(100, Math.floor(limit || 50)));
      const board = og.leaderboard(boardKey);
      const [topRes, meRes] = await Promise.all([board.top({ limit: safeLimit }), board.me()]);

      if (!topRes.ok) {
        if (topRes.error === 'board_unavailable' || topRes.error === 'invalid_board') {
          return { result: 'BOARD_NOT_FOUND', items: [], self: null, total: 0 };
        }
        return {
          result: 'PLATFORM_UNAVAILABLE',
          message: topRes.reason ?? topRes.error,
          items: [],
          self: null,
          total: 0,
        };
      }

      const selfMarker = playerId || '__og_self__';
      const mapRow = (entry: ScoreEntry, index: number): LeaderboardEntry => ({
        rank: entry.rank > 0 ? entry.rank : index + 1,
        player_id: entry.isMe ? selfMarker : `og_${entry.rank || index + 1}_${entry.name ?? 'guest'}`,
        player_name: entry.name || 'Guest',
        score: entry.score,
      });

      const items = topRes.value.entries.map(mapRow);
      const selfFromTop = items.find((item) => item.player_id === selfMarker) ?? null;
      const selfFromMe =
        !selfFromTop && meRes.ok && meRes.value ? mapRow(meRes.value, Math.max(0, meRes.value.rank - 1)) : null;

      return {
        result: 'OK',
        items,
        self: selfFromTop ?? selfFromMe,
        total: topRes.value.total ?? items.length,
      };
    },
  });

  const emitOpenGameReady = (): void => {
    if (readyEmitted) return;
    readyEmitted = true;
    try {
      og.ready();
      window.__OPENGAME_READY__ = true;
      window.dispatchEvent(new CustomEvent('og:ready'));
    } catch {
      // 忽略受限宿主环境异常
    }
  };

  return {
    target: 'opengame',
    defaultLocale: 'en',
    preferHostedEnglishFallback: isOpenGameHosted(),
    init() {
      return startInit();
    },
    whenReady() {
      return startInit();
    },
    isReady() {
      return !disposed && state === 'active';
    },
    getPlayerId() {
      return playerId || (state === 'active' ? '__og_self__' : '');
    },
    getPlayerName() {
      return playerName;
    },
    getAuthState(): AuthState {
      return {
        status: state === 'active' ? 'ready' : 'anonymous',
        platformMode: 'standalone',
        playable: true,
        playerId: playerId || (state === 'active' ? '__og_self__' : ''),
        playerName,
      };
    },
    onStateChange(listener: (next: PlatformState) => void) {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },
    onPlayerChange(listener: (player: { id: string; name: string }) => void) {
      playerListeners.add(listener);
      if (playerId || playerName) {
        listener({ id: playerId, name: playerName });
      }
      return () => {
        playerListeners.delete(listener);
      };
    },
    onHostPause(listener: (paused: boolean) => void) {
      pauseListeners.add(listener);
      listener(hostPaused);
      return () => {
        pauseListeners.delete(listener);
      };
    },
    onHostMute(listener: (muted: boolean) => void) {
      muteListeners.add(listener);
      listener(hostMuted);
      return () => {
        muteListeners.delete(listener);
      };
    },
    trackEvent(name: string, props?: Record<string, string | number>) {
      if (disposed) return;
      try {
        og.track(name, props);
      } catch {
        // 事件统计绝不影响主流程
      }
    },
    unlockAchievement(id: string) {
      if (disposed || unlockedThisSession.has(id)) return;
      unlockedThisSession.add(id);
      void og.achievements.unlock(id).catch(() => {});
    },
    async listAchievements(): Promise<string[]> {
      if (disposed) return [];
      await startInit();
      if (disposed || state !== 'active') return [];
      try {
        const res = await og.achievements.list();
        if (!res.ok || !Array.isArray(res.value)) return [];
        const ids: string[] = [];
        for (const item of res.value) {
          if (item && item.unlocked) {
            const id = item.achievementId;
            if (typeof id === 'string' && id) ids.push(id);
          }
        }
        return ids;
      } catch {
        return [];
      }
    },
    connectPreview(_canvas: HTMLCanvasElement, _options: PreviewConnectOptions): PreviewBridge {
      return {
        afterRender() {
          // 独立 Web / OpenGame 无需逐帧编码截图流
        },
        markReady() {
          emitOpenGameReady();
        },
        dispose() {
          // 无需额外释放
        },
      };
    },
    createCloudSave() {
      return noopCloudSave();
    },
    createLeaderboard() {
      return createOgLeaderboard();
    },
    createRewardedAd() {
      return createNoopRewardedAdAdapter();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const unsub of sdkUnsubs.splice(0)) {
        try {
          unsub();
        } catch {
          // 忽略解绑异常
        }
      }
      stateListeners.clear();
      playerListeners.clear();
      pauseListeners.clear();
      muteListeners.clear();
      og.dispose();
    },
  };
}

export const createAdapterPlatformBridge = createOpenGamePlatformBridge;
