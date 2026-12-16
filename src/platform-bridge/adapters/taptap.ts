import { resolveTapTapAdUnitId, TAPTAP_CONFIG } from '../config/taptap.config';
import type {
  AuthState,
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
  RewardedAdAdapter,
  RewardedAdSceneId,
  RewardedAdShowResult,
} from '../contracts';

interface TapTapRewardedVideoAd {
  onLoad?(cb: () => void): void;
  offLoad?(cb: () => void): void;
  onError?(cb: (err: unknown) => void): void;
  offError?(cb: (err: unknown) => void): void;
  onClose?(cb: (res?: { isEnded?: boolean }) => void): void;
  offClose?(cb: (res?: { isEnded?: boolean }) => void): void;
  load(): Promise<void>;
  show(): Promise<void>;
  destroy?(): void;
}

interface TapTapLeaderboardCallback {
  onSuccess?: (res: unknown) => void;
  onFailure?: (codeOrErr: unknown, msg?: string) => void;
}

interface TapTapLeaderboardManager {
  openLeaderboard?(options: { leaderboardId: string }): void;
  submitScores?(options: {
    scores: Array<{ leaderboardId: string; score: number }>;
    callback?: TapTapLeaderboardCallback;
  }): void;
  loadLeaderboardScores?(options: {
    leaderboardId: string;
    collection?: 'public' | 'friends';
    nextPageToken?: string;
    periodToken?: string;
    callback?: TapTapLeaderboardCallback;
  }): void;
  loadCurrentPlayerLeaderboardScore?(options: {
    leaderboardId: string;
    collection?: 'public' | 'friends';
    periodToken?: string;
    callback?: TapTapLeaderboardCallback;
  }): void;
}

interface TapTapGlobalApi {
  createRewardedVideoAd?(options: { adUnitId: string }): TapTapRewardedVideoAd;
  LeaderboardManager?: TapTapLeaderboardManager;
  getLeaderboardManager?(): TapTapLeaderboardManager;
}

declare global {
  interface Window {
    __TAPTAP_READY__?: boolean;
    tap?: TapTapGlobalApi;
    tapLeaderboard?: TapTapLeaderboardManager;
    LeaderboardManager?: TapTapLeaderboardManager;
  }
}

/**
 * TapTap 独立发布平台适配器（单仓收拢版）：
 * - 监听页面前后台切换（visibilitychange / pagehide / pageshow），在切出 TapTap WebView 或浏览器后台时自动通知暂停与静音；
 * - 接入 TapTap 排行榜服务（配置 leaderboardIds 且宿主提供 LeaderboardManager 时，支持原生榜单打开与成绩上报）；
 * - 接入 TapTap Dirichlet 激励视频广告（配置 adUnitId 且宿主提供 `tap.createRewardedVideoAd` 时，严格以 `onClose(res.isEnded === true)` 作为发奖依据）；
 * - 在普通浏览器或尚未填入 TapTap 广告位/榜单配置时，优雅回退至本机存档与本机排行榜模式，激励广告自动隐藏。
 */
export function createTapTapPlatformBridge(): PlatformBridge {
  let disposed = false;
  let readyEmitted = false;
  let state: PlatformState = 'pending';
  let lifecyclePaused = false;
  let adPaused = false;
  let lifecycleMuted = false;
  let adMuted = false;
  let lastNotifiedPaused = false;
  let lastNotifiedMuted = false;

  const stateListeners = new Set<(next: PlatformState) => void>();
  const authListeners = new Set<(next: AuthState) => void>();
  const pauseListeners = new Set<(paused: boolean) => void>();
  const muteListeners = new Set<(muted: boolean) => void>();

  let initPromise: Promise<void> | null = null;
  let lifecycleBound = false;

  const getLeaderboardMgr = (): TapTapLeaderboardManager | undefined =>
    typeof window !== 'undefined'
      ? (window.tap?.getLeaderboardManager?.() ??
          window.tap?.LeaderboardManager ??
          window.tapLeaderboard ??
          window.LeaderboardManager)
      : undefined;

  const syncEffectivePauseMute = (): void => {
    const nextPaused = lifecyclePaused || adPaused;
    if (nextPaused !== lastNotifiedPaused) {
      lastNotifiedPaused = nextPaused;
      for (const fn of pauseListeners) {
        try {
          fn(nextPaused);
        } catch {
          // 忽略单个监听器异常
        }
      }
    }
    const nextMuted = lifecycleMuted || adMuted;
    if (nextMuted !== lastNotifiedMuted) {
      lastNotifiedMuted = nextMuted;
      for (const fn of muteListeners) {
        try {
          fn(nextMuted);
        } catch {
          // 忽略单个监听器异常
        }
      }
    }
  };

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

  const syncVisibilityState = (hidden: boolean): void => {
    if (disposed) return;
    lifecyclePaused = hidden;
    lifecycleMuted = hidden;
    syncEffectivePauseMute();
  };

  const onVisibilityChange = (): void => {
    syncVisibilityState(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  };

  const onPageHide = (): void => {
    syncVisibilityState(true);
  };

  const onPageShow = (): void => {
    syncVisibilityState(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  };

  const bindLifecycleListeners = (): void => {
    if (lifecycleBound || disposed) return;
    lifecycleBound = true;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);
    }
  };

  const unbindLifecycleListeners = (): void => {
    if (!lifecycleBound) return;
    lifecycleBound = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
    }
  };

  const hasTapTapLeaderboard = (): boolean =>
    Boolean(getLeaderboardMgr() && Object.keys(TAPTAP_CONFIG.leaderboardIds).length > 0);

  const startInit = (): Promise<void> => {
    if (initPromise) return initPromise;
    bindLifecycleListeners();
    initPromise = Promise.resolve().then(() => {
      if (disposed) return;
      notifyState(hasTapTapLeaderboard() ? 'active' : 'noop');
    });
    return initPromise;
  };

  const localCloudSave = (): CloudSaveAdapter => {
    let saveDisposed = false;
    return {
      get disposed() {
        return saveDisposed;
      },
      setDebounceMs() {
        // 本机存储模式无需节流合批远端请求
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

  const createTapTapLeaderboard = (): LeaderboardAdapter => ({
    get supported(): boolean {
      return hasTapTapLeaderboard();
    },
    preferNativeOverlay: false,
    configure(_spec: LeaderboardBoardSpec) {
      // 榜单在 TapTap 开发者中心配置
    },
    async openNativeLeaderboard(boardKey?: string): Promise<boolean> {
      await startInit();
      const mgr = getLeaderboardMgr();
      if (!mgr?.openLeaderboard) return false;
      const fallbackId = Object.values(TAPTAP_CONFIG.leaderboardIds).find(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      );
      const leaderboardId =
        (boardKey ? TAPTAP_CONFIG.leaderboardIds[boardKey] : undefined) || fallbackId;
      if (!leaderboardId) return false;
      try {
        mgr.openLeaderboard({ leaderboardId });
        return true;
      } catch {
        return false;
      }
    },
    async report(boardKey: string, score: number): Promise<LeaderboardReportResult> {
      await startInit();
      const mgr = getLeaderboardMgr();
      const leaderboardId = TAPTAP_CONFIG.leaderboardIds[boardKey];
      if (!mgr?.submitScores || !leaderboardId) {
        return { result: 'LOCAL_ONLY' };
      }
      const safeScore = Math.round(score);
      if (!Number.isSafeInteger(safeScore) || safeScore <= 0) {
        return { result: 'INVALID_SCORE' };
      }
      return new Promise<LeaderboardReportResult>((resolve) => {
        try {
          mgr.submitScores?.({
            scores: [{ leaderboardId, score: safeScore }],
            callback: {
              onSuccess: () => resolve({ result: 'OK' }),
              onFailure: (err) =>
                resolve({
                  result: 'PLATFORM_UNAVAILABLE',
                  message: err instanceof Error ? err.message : String(err ?? 'SUBMIT_FAILED'),
                }),
            },
          });
        } catch (err) {
          resolve({
            result: 'PLATFORM_UNAVAILABLE',
            message: err instanceof Error ? err.message : 'SUBMIT_EXCEPTION',
          });
        }
      });
    },
    async query(boardKey: string, limit: number): Promise<LeaderboardQueryResult> {
      await startInit();
      const mgr = getLeaderboardMgr();
      const leaderboardId = TAPTAP_CONFIG.leaderboardIds[boardKey];
      if (!mgr?.loadLeaderboardScores || !leaderboardId) {
        return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
      }

      const maxItems = Math.max(1, Math.min(50, Math.floor(limit || 50)));
      const loadList = (): Promise<unknown> =>
        new Promise((resolve, reject) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            reject(new Error('TIMEOUT'));
          }, 4000);
          try {
            mgr.loadLeaderboardScores?.({
              leaderboardId,
              collection: 'public',
              callback: {
                onSuccess: (res) => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(timer);
                  resolve(res);
                },
                onFailure: (codeOrErr) => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(timer);
                  reject(codeOrErr instanceof Error ? codeOrErr : new Error(String(codeOrErr ?? 'FAIL')));
                },
              },
            });
          } catch (err) {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            reject(err);
          }
        });

      const loadSelf = (): Promise<unknown | null> => {
        if (typeof mgr.loadCurrentPlayerLeaderboardScore !== 'function') {
          return Promise.resolve(null);
        }
        return new Promise((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            resolve(null);
          }, 2500);
          try {
            mgr.loadCurrentPlayerLeaderboardScore?.({
              leaderboardId,
              collection: 'public',
              callback: {
                onSuccess: (res) => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(timer);
                  resolve(res);
                },
                onFailure: () => {
                  if (settled) return;
                  settled = true;
                  window.clearTimeout(timer);
                  resolve(null);
                },
              },
            });
          } catch {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(null);
          }
        });
      };

      try {
        const [rawRes, rawSelfRes] = await Promise.all([loadList(), loadSelf()]);
        const resObj = (rawRes && typeof rawRes === 'object' ? rawRes : {}) as Record<string, unknown>;
        const rawList = (
          Array.isArray(resObj.scores)
            ? resObj.scores
            : Array.isArray(resObj.items)
              ? resObj.items
              : Array.isArray(resObj.results)
                ? resObj.results
                : Array.isArray(rawRes)
                  ? rawRes
                  : []
        ) as Array<Record<string, unknown>>;

        const mapEntry = (
          row: Record<string, unknown>,
          fallbackRank: number,
        ): NonNullable<LeaderboardQueryResult['items']>[number] | null => {
          const scoreResult = (row.scoreResult && typeof row.scoreResult === 'object'
            ? row.scoreResult
            : null) as Record<string, unknown> | null;
          const score = Math.round(Number(row.rawScore ?? row.score ?? scoreResult?.rawScore ?? 0));
          if (!Number.isFinite(score) || score <= 0) return null;
          const rank = Math.max(1, Math.floor(Number(row.rank) || fallbackRank));
          const userObj = (
            row.user && typeof row.user === 'object'
              ? row.user
              : row.player && typeof row.player === 'object'
                ? row.player
                : row
          ) as Record<string, unknown>;
          const playerId = String(
            userObj.openid ?? userObj.openId ?? userObj.accountId ?? userObj.id ?? `p_${rank}`,
          );
          const playerName = String(userObj.name ?? userObj.nickname ?? '');
          return {
            rank,
            player_id: playerId,
            player_name: playerName,
            score,
          };
        };

        const items: NonNullable<LeaderboardQueryResult['items']> = [];
        for (let i = 0; i < rawList.length && items.length < maxItems; i++) {
          const row = rawList[i];
          if (!row || typeof row !== 'object') continue;
          const entry = mapEntry(row, i + 1);
          if (entry) items.push(entry);
        }

        let self: LeaderboardQueryResult['self'] = null;
        if (rawSelfRes && typeof rawSelfRes === 'object') {
          const sObj = rawSelfRes as Record<string, unknown>;
          const curScoreRow = (
            sObj.currentPlayerLeaderboardScore && typeof sObj.currentPlayerLeaderboardScore === 'object'
              ? sObj.currentPlayerLeaderboardScore
              : sObj.score && typeof sObj.score === 'object'
                ? sObj.score
                : sObj
          ) as Record<string, unknown>;
          self = mapEntry(curScoreRow, 0);
          if (self && (!Number.isFinite(self.rank) || self.rank <= 0)) {
            self = null;
          }
        }

        return {
          result: 'OK',
          items,
          self,
          total: Math.max(items.length, self?.rank ?? 0),
        };
      } catch {
        return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
      }
    },
  });

  const createTapTapRewardedAd = (): RewardedAdAdapter => {
    let adDisposed = false;
    let busy = false;
    const adCache = new Map<string, TapTapRewardedVideoAd>();
    const supportListeners = new Set<(val: boolean) => void>();

    const checkCurrentSupport = (): boolean => {
      if (adDisposed || typeof window === 'undefined') return false;
      if (!window.tap?.createRewardedVideoAd) return false;
      return Boolean(resolveTapTapAdUnitId('settlement_double_fish'));
    };

    const getOrCreateAd = (adUnitId: string): TapTapRewardedVideoAd | null => {
      const existing = adCache.get(adUnitId);
      if (existing) return existing;
      const factory = window.tap?.createRewardedVideoAd;
      if (!factory) return null;
      const ad = factory({ adUnitId });
      adCache.set(adUnitId, ad);
      return ad;
    };

    return {
      async checkSupported(): Promise<boolean> {
        const ok = checkCurrentSupport();
        for (const fn of supportListeners) {
          try {
            fn(ok);
          } catch {
            // 忽略监听异常
          }
        }
        return ok;
      },
      isSupported(): boolean {
        return checkCurrentSupport();
      },
      onSupportChange(listener: (val: boolean) => void): () => void {
        supportListeners.add(listener);
        listener(checkCurrentSupport());
        return () => {
          supportListeners.delete(listener);
        };
      },
      async showRewardedVideo(sceneId: RewardedAdSceneId): Promise<RewardedAdShowResult> {
        if (adDisposed) return { rewarded: false, status: 'unsupported' };
        if (busy) return { rewarded: false, status: 'busy' };
        const adUnitId = resolveTapTapAdUnitId(sceneId);
        const ad = adUnitId ? getOrCreateAd(adUnitId) : null;
        if (!ad) return { rewarded: false, status: 'unsupported' };

        busy = true;
        adPaused = true;
        adMuted = true;
        syncEffectivePauseMute();

        try {
          return await new Promise<RewardedAdShowResult>((resolve) => {
            let done = false;
            const cleanup = (): void => {
              ad.offClose?.(onClose);
              ad.offError?.(onError);
            };
            const finish = (res: RewardedAdShowResult): void => {
              if (done) return;
              done = true;
              cleanup();
              resolve(res);
            };
            const onClose = (res?: { isEnded?: boolean }): void => {
              if (res?.isEnded) {
                finish({ rewarded: true, status: 'rewarded' });
              } else {
                finish({ rewarded: false, status: 'closed' });
              }
            };
            const onError = (err: unknown): void => {
              finish({
                rewarded: false,
                status: 'failed',
                message: err instanceof Error ? err.message : String(err ?? 'AD_ERROR'),
              });
            };
            ad.onClose?.(onClose);
            ad.onError?.(onError);

            ad.show().catch(() => {
              ad.load()
                .then(() => ad.show())
                .catch((err: unknown) => {
                  finish({
                    rewarded: false,
                    status: 'failed',
                    message: err instanceof Error ? err.message : 'AD_LOAD_FAILED',
                  });
                });
            });
          });
        } finally {
          busy = false;
          adPaused = false;
          adMuted = false;
          syncEffectivePauseMute();
        }
      },
      dispose(): void {
        adDisposed = true;
        for (const ad of adCache.values()) {
          try {
            ad.destroy?.();
          } catch {
            // 忽略销毁异常
          }
        }
        adCache.clear();
        supportListeners.clear();
      },
    };
  };

  const emitTapTapReady = (): void => {
    if (readyEmitted) return;
    readyEmitted = true;
    try {
      window.__TAPTAP_READY__ = true;
      window.dispatchEvent(new CustomEvent('taptap:ready'));
    } catch {
      // 忽略受限宿主环境异常
    }
  };

  const getAuthState = (): AuthState => ({
    status: state === 'active' ? 'ready' : 'anonymous',
    platformMode: 'standalone',
    playable: true,
    playerId: '',
    playerName: '',
  });

  return {
    target: 'taptap',
    defaultLocale: 'zh',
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
      return '';
    },
    getPlayerName() {
      return '';
    },
    getAuthState,
    onAuthStateChange(listener: (next: AuthState) => void) {
      authListeners.add(listener);
      listener(getAuthState());
      return () => {
        authListeners.delete(listener);
      };
    },
    onStateChange(listener: (next: PlatformState) => void) {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },
    onHostPause(listener: (paused: boolean) => void) {
      pauseListeners.add(listener);
      listener(lastNotifiedPaused);
      return () => {
        pauseListeners.delete(listener);
      };
    },
    onHostMute(listener: (muted: boolean) => void) {
      muteListeners.add(listener);
      listener(lastNotifiedMuted);
      return () => {
        muteListeners.delete(listener);
      };
    },
    trackEvent(_name: string, _props?: Record<string, string | number>) {
      // 预留：后续可对接 TapDB / TapTap 埋点统计
    },
    unlockAchievement(_id: string) {
      // 本机成就已在 progression.ts 中持久化保存
    },
    async listAchievements(): Promise<string[]> {
      return [];
    },
    connectPreview(_canvas: HTMLCanvasElement, _options: PreviewConnectOptions): PreviewBridge {
      return {
        afterRender() {
          // 无需逐帧编码截图流
        },
        markReady() {
          emitTapTapReady();
        },
        dispose() {
          // 无需额外释放
        },
      };
    },
    createCloudSave() {
      return localCloudSave();
    },
    createLeaderboard() {
      return createTapTapLeaderboard();
    },
    createRewardedAd() {
      return createTapTapRewardedAd();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unbindLifecycleListeners();
      stateListeners.clear();
      authListeners.clear();
      pauseListeners.clear();
      muteListeners.clear();
    },
  };
}

export const createAdapterPlatformBridge = createTapTapPlatformBridge;
