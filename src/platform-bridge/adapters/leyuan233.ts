import { hasValid233InitConfig, LEYUAN_233_CONFIG } from '../config/leyuan233.config';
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

interface Leyuan233UserInfo {
  uid: string;
  sid?: string | null;
  userName?: string | null;
  userIcon?: string | null;
  isRealName?: boolean | null;
  ageGroup?: number;
  permissionKeyList?: string[];
}

interface Leyuan233LoginResult {
  status: 'success' | 'cancel' | 'failure';
  code?: string;
  message?: string;
  userInfo?: Leyuan233UserInfo;
}

interface Leyuan233PlayStatus {
  allowed: boolean;
  reason?: string;
  surplusGameTime?: number;
  type?: string;
}

interface Leyuan233SubmitScoreResult {
  status: 0 | 1 | 2;
  rejectCode?: string;
}

interface Leyuan233LeaderboardItem {
  uid?: string;
  rank?: number;
  score?: number;
  displayScore?: string;
  nickname?: string;
  avatar?: string;
  selfFlag?: boolean;
  inDisplayRange?: boolean;
}

interface Leyuan233LeaderboardSelf {
  uid?: string;
  rank?: number;
  score?: number;
  nickname?: string;
  eligible?: boolean;
  rankPending?: boolean;
}

interface Leyuan233LeaderboardDataResult {
  items?: Leyuan233LeaderboardItem[];
  currentUser?: Leyuan233LeaderboardSelf | null;
  nextCursor?: string;
  config?: { displayLimit?: number };
}

interface Leyuan233Sdk {
  init(options: {
    gameId: number;
    appKey: string;
    cpId: string;
    gamePackageName?: string;
  }): Promise<{ platform: 'inside' | 'outside' }>;
  getPlatform?(): 'inside' | 'outside';
  login(): Promise<Leyuan233LoginResult>;
  fetchUserInfo(permissions?: string | string[]): Promise<Leyuan233LoginResult>;
  getPlayStatus(): Leyuan233PlayStatus;
  onPlayStatusChange(listener: (status: Leyuan233PlayStatus) => void): () => void;
  openLeaderboard(leaderboardId?: string): Promise<void>;
  listLeaderboards?(): Promise<
    Array<{
      groupId?: string;
      groupName?: string;
      boards?: Array<{ leaderboardId: string; name?: string }>;
    }>
  >;
  getLeaderboardData?(options: {
    leaderboardId: string;
    scope?: 1 | 2;
    period?: 1 | 2 | 3;
    pageSize?: number;
    cursor?: string;
    includeSelf?: boolean;
  }): Promise<Leyuan233LeaderboardDataResult>;
  getMyScore?(options: {
    leaderboardId: string;
    scope?: 1 | 2;
    period?: 1 | 2 | 3;
  }): Promise<Leyuan233LeaderboardSelf | null>;
  submitScore(options: { leaderboardId: string; score: number }): Promise<Leyuan233SubmitScoreResult>;
  destroy?(): void;
}

interface MetaH5AdResult {
  adType?: number;
  code?: number;
  message?: string;
  data?: number | { type?: number; status?: number };
}

interface MetaH5AdApi {
  isAdSupport(adType: number, callback: (res: MetaH5AdResult) => void): void;
  showAd(adType: number, callback: (res: MetaH5AdResult) => void): void;
}

declare global {
  interface Window {
    __233_READY__?: boolean;
    '233DS'?: Leyuan233Sdk;
    MetaH5Ad?: MetaH5AdApi;
  }
}

const REWARD_VIDEO_AD_TYPE = 1;
const AD_SDK_WAIT_MS = 2500;
const AD_SHOW_SAFETY_TIMEOUT_MS = 120000;
const AD_REWARD_SETTLE_GRACE_MS = 1500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function waitForGlobal<T>(getter: () => T | undefined, maxWaitMs: number): Promise<T | undefined> {
  const immediate = getter();
  if (immediate) return immediate;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await sleep(100);
    const val = getter();
    if (val) return val;
  }
  return getter();
}

/**
 * 233 乐园 H5 平台适配器：
 * - 必接 233DS 登录、端内/端外分流及 `onPlayStatusChange` 防沉迷可玩门禁；
 * - 对接 233DS 原生排行榜浮窗（`openLeaderboard()`）与成绩上报（`submitScore`）；
 * - 对接 233 IAA 激励视频广告（`window.MetaH5Ad`），严禁以默认值伪装支持，仅在 `code === 0 && data.status === 4` 时认定为可发奖；
 * - 在尚未完成首次创建取得 `gameId / appKey / cpId` 或本地普通浏览器预览时，自动退回到可执行的首版/匿名游玩状态，不阻塞入口与预览。
 */
export function create233PlatformBridge(): PlatformBridge {
  let disposed = false;
  let readyEmitted = false;
  let sdkInitialized = false;
  let state: PlatformState = 'pending';
  let lifecyclePaused = false;
  let playBlockedPaused = false;
  let adPaused = false;
  let lifecycleMuted = false;
  let adMuted = false;
  let lastNotifiedPaused = false;
  let lastNotifiedMuted = false;

  let authState: AuthState = {
    status: 'anonymous',
    platformMode: 'standalone',
    playable: true,
    playerId: '',
    playerName: '',
    playerAvatar: '',
  };

  const stateListeners = new Set<(next: PlatformState) => void>();
  const authListeners = new Set<(next: AuthState) => void>();
  const playerListeners = new Set<(player: { id: string; name: string }) => void>();
  const pauseListeners = new Set<(paused: boolean) => void>();
  const muteListeners = new Set<(muted: boolean) => void>();

  let initPromise: Promise<void> | null = null;
  let loginInFlight: Promise<AuthState> | null = null;
  let unsubPlayStatus: (() => void) | null = null;
  let lifecycleBound = false;

  const syncEffectivePauseMute = (): void => {
    const nextPaused = lifecyclePaused || playBlockedPaused || adPaused;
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
    const nextMuted = lifecycleMuted || playBlockedPaused || adMuted;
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

  const notifyAuth = (next: AuthState): void => {
    const prevId = authState.playerId;
    const prevName = authState.playerName;
    authState = next;
    for (const fn of authListeners) {
      try {
        fn({ ...authState });
      } catch {
        // 忽略单个监听器异常
      }
    }
    if (next.playerId !== prevId || next.playerName !== prevName) {
      for (const fn of playerListeners) {
        try {
          fn({ id: next.playerId, name: next.playerName });
        } catch {
          // 忽略单个监听器异常
        }
      }
    }
  };

  const applyAuthenticatedUser = (
    sdk: Leyuan233Sdk,
    userInfo: Leyuan233UserInfo,
    platformMode: 'inside' | 'outside',
  ): AuthState => {
    const ps = sdk.getPlayStatus();
    const allowed = Boolean(ps?.allowed);
    playBlockedPaused = !allowed;
    syncEffectivePauseMute();

    const nextAuth: AuthState = {
      status: allowed ? 'ready' : 'blocked',
      platformMode,
      playable: allowed,
      playerId: userInfo.uid || '',
      playerName: typeof userInfo.userName === 'string' ? userInfo.userName.trim() : '',
      playerAvatar: typeof userInfo.userIcon === 'string' ? userInfo.userIcon.trim() : '',
      reason: allowed ? undefined : ps?.reason,
    };
    notifyAuth(nextAuth);
    notifyState(allowed ? 'active' : 'noop');
    return nextAuth;
  };

  const performSdkLogin = async (
    sdk: Leyuan233Sdk,
    platformMode: 'inside' | 'outside',
  ): Promise<AuthState> => {
    if (loginInFlight) return loginInFlight;
    loginInFlight = (async () => {
      try {
        const res = await sdk.login();
        if (disposed) return authState;
        if (res.status === 'success' && res.userInfo) {
          return applyAuthenticatedUser(sdk, res.userInfo, platformMode);
        }
        if (res.status === 'cancel') {
          const nextAuth: AuthState = {
            ...authState,
            status: platformMode === 'outside' ? 'login_required' : 'blocked',
            platformMode,
            playable: false,
            reason: 'CANCELLED',
          };
          notifyAuth(nextAuth);
          return nextAuth;
        }
        const blocked =
          res.code === 'REAL_NAME_REQUIRED' ||
          res.code === 'PLAY_TIME_LIMIT' ||
          res.code === 'GAME_EXITED';
        if (blocked) {
          playBlockedPaused = true;
          syncEffectivePauseMute();
        }
        const failAuth: AuthState = {
          ...authState,
          status: blocked ? 'blocked' : platformMode === 'outside' ? 'login_required' : 'blocked',
          platformMode,
          playable: false,
          reason: res.code || res.message || 'LOGIN_FAILED',
        };
        notifyAuth(failAuth);
        notifyState('noop');
        return failAuth;
      } catch (err) {
        const failAuth: AuthState = {
          ...authState,
          status: platformMode === 'outside' ? 'login_required' : 'blocked',
          platformMode,
          playable: false,
          reason: err instanceof Error ? err.message : 'LOGIN_ERROR',
        };
        notifyAuth(failAuth);
        notifyState('noop');
        return failAuth;
      } finally {
        loginInFlight = null;
      }
    })();
    return loginInFlight;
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

  const startInit = (): Promise<void> => {
    if (initPromise) return initPromise;
    bindLifecycleListeners();

    initPromise = (async () => {
      if (!hasValid233InitConfig(LEYUAN_233_CONFIG)) {
        // 尚未在 233 平台创建游戏并填入 appKey/cpId 时：允许首版可运行与预览检查
        notifyAuth({
          status: 'anonymous',
          platformMode: 'standalone',
          playable: true,
          playerId: '',
          playerName: '',
          playerAvatar: '',
          reason: 'CONFIG_PENDING',
        });
        notifyState('noop');
        return;
      }

      const sdk = await waitForGlobal(() => window['233DS'], AD_SDK_WAIT_MS);
      if (disposed) return;
      if (!sdk) {
        notifyAuth({
          status: 'anonymous',
          platformMode: 'standalone',
          playable: true,
          playerId: '',
          playerName: '',
          playerAvatar: '',
          reason: 'SDK_UNAVAILABLE',
        });
        notifyState('noop');
        return;
      }

      try {
        const initOpts: {
          gameId: number;
          appKey: string;
          cpId: string;
          gamePackageName?: string;
        } = {
          gameId: LEYUAN_233_CONFIG.gameId!,
          appKey: LEYUAN_233_CONFIG.appKey,
          cpId: LEYUAN_233_CONFIG.cpId,
        };
        if (LEYUAN_233_CONFIG.gamePackageName) {
          initOpts.gamePackageName = LEYUAN_233_CONFIG.gamePackageName;
        }

        const { platform } = await sdk.init(initOpts);
        if (disposed) return;
        sdkInitialized = true;

        unsubPlayStatus?.();
        unsubPlayStatus = sdk.onPlayStatusChange((ps) => {
          if (disposed) return;
          const allowed = Boolean(ps?.allowed);
          playBlockedPaused = !allowed;
          syncEffectivePauseMute();
          if (!allowed) {
            notifyAuth({
              ...authState,
              status: 'blocked',
              playable: false,
              reason: ps?.reason || 'PLAY_TIME_LIMIT',
            });
            notifyState('noop');
          } else if (authState.playerId) {
            notifyAuth({
              ...authState,
              status: 'ready',
              playable: true,
              reason: undefined,
            });
            notifyState('active');
          }
        });

        if (platform === 'inside') {
          await performSdkLogin(sdk, 'inside');
          return;
        }

        // 端外先静默读取已授权 user_info，有会话直接进入；无会话时显示登录按钮，用户点击再调 login()
        const fetched = await sdk.fetchUserInfo('user_info');
        if (disposed) return;
        if (fetched.status === 'success' && fetched.userInfo) {
          applyAuthenticatedUser(sdk, fetched.userInfo, 'outside');
        } else if (fetched.code === 'NO_SESSION' || fetched.code === 'SESSION_EXPIRED') {
          notifyAuth({
            status: 'login_required',
            platformMode: 'outside',
            playable: false,
            playerId: '',
            playerName: '',
            playerAvatar: '',
            reason: fetched.code,
          });
          notifyState('noop');
        } else {
          const blocked =
            fetched.code === 'REAL_NAME_REQUIRED' ||
            fetched.code === 'PLAY_TIME_LIMIT' ||
            fetched.code === 'GAME_EXITED';
          if (blocked) {
            playBlockedPaused = true;
            syncEffectivePauseMute();
          }
          notifyAuth({
            status: blocked ? 'blocked' : 'login_required',
            platformMode: 'outside',
            playable: false,
            playerId: '',
            playerName: '',
            playerAvatar: '',
            reason: fetched.code || fetched.message,
          });
          notifyState('noop');
        }
      } catch (err) {
        if (disposed) return;
        notifyAuth({
          status: 'anonymous',
          platformMode: 'standalone',
          playable: true,
          playerId: '',
          playerName: '',
          playerAvatar: '',
          reason: err instanceof Error ? err.message : 'INIT_ERROR',
        });
        notifyState('noop');
      }
    })();

    return initPromise;
  };

  const localCloudSave = (): CloudSaveAdapter => {
    let saveDisposed = false;
    return {
      get disposed() {
        return saveDisposed;
      },
      setDebounceMs() {
        // 233DS 云存档暂不支持（CLOUD_SAVE_UNSUPPORTED），使用本机 localStorage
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

  const requestLogin = async (): Promise<AuthState> => {
    await startInit();
    const sdk = window['233DS'];
    if (!sdk || !sdkInitialized) return authState;
    const mode = sdk.getPlatform?.() ?? (authState.platformMode === 'inside' ? 'inside' : 'outside');
    return performSdkLogin(sdk, mode);
  };

  const create233Leaderboard = (): LeaderboardAdapter => ({
    get supported(): boolean {
      if (!hasValid233InitConfig(LEYUAN_233_CONFIG)) return false;
      return state === 'pending' ? true : Boolean(sdkInitialized && window['233DS']);
    },
    preferNativeOverlay: false,
    configure(_spec: LeaderboardBoardSpec) {
      // 榜单在 233 创作者平台配置
    },
    async openNativeLeaderboard(boardKey?: string): Promise<boolean> {
      await startInit();
      const sdk = window['233DS'];
      if (!sdk || !sdkInitialized) return false;
      if (authState.status === 'login_required') {
        await requestLogin();
      }
      if (!authState.playable || authState.status !== 'ready') return false;
      if (!sdk.getPlayStatus().allowed) return false;
      try {
        const mappedId = boardKey ? LEYUAN_233_CONFIG.leaderboardIds[boardKey] : undefined;
        if (mappedId) {
          await sdk.openLeaderboard(mappedId);
        } else {
          await sdk.openLeaderboard();
        }
        return true;
      } catch {
        return false;
      }
    },
    async report(boardKey: string, score: number): Promise<LeaderboardReportResult> {
      await startInit();
      const sdk = window['233DS'];
      if (!sdk || !sdkInitialized || authState.status !== 'ready' || !authState.playable) {
        return { result: 'LOCAL_ONLY' };
      }
      if (!sdk.getPlayStatus().allowed) {
        return { result: 'PLATFORM_UNAVAILABLE', message: 'PLAY_NOT_ALLOWED' };
      }
      const leaderboardId = LEYUAN_233_CONFIG.leaderboardIds[boardKey];
      if (!leaderboardId) {
        return { result: 'BOARD_NOT_FOUND' };
      }
      const safeScore = Math.round(score);
      if (!Number.isSafeInteger(safeScore) || safeScore <= 0) {
        return { result: 'INVALID_SCORE' };
      }
      try {
        const res = await sdk.submitScore({ leaderboardId, score: safeScore });
        if (res.status === 0 || res.status === 1) {
          return { result: 'OK' };
        }
        return { result: 'REJECTED', message: res.rejectCode };
      } catch (err) {
        return {
          result: 'PLATFORM_UNAVAILABLE',
          message: err instanceof Error ? err.message : 'SUBMIT_ERROR',
        };
      }
    },
    async query(boardKey: string, limit: number): Promise<LeaderboardQueryResult> {
      await startInit();
      const sdk = window['233DS'];
      if (
        !sdk ||
        !sdkInitialized ||
        authState.status !== 'ready' ||
        !authState.playable ||
        !sdk.getPlayStatus().allowed ||
        typeof sdk.getLeaderboardData !== 'function'
      ) {
        return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
      }
      const leaderboardId = LEYUAN_233_CONFIG.leaderboardIds[boardKey];
      if (!leaderboardId) {
        return { result: 'LOCAL_ONLY', items: [], self: null, total: 0 };
      }
      try {
        const pageSize = Math.max(1, Math.min(50, Math.floor(limit || 50)));
        const res = await sdk.getLeaderboardData({
          leaderboardId,
          scope: 1,
          period: 1,
          pageSize,
          includeSelf: true,
        });
        const rawItems = Array.isArray(res?.items) ? res.items : [];
        const items: LeaderboardQueryResult['items'] = [];
        for (let idx = 0; idx < rawItems.length; idx++) {
          const it = rawItems[idx];
          const score = Math.round(Number(it?.score) || 0);
          if (!Number.isFinite(score) || score <= 0) continue;
          const rank = Math.max(1, Math.floor(Number(it?.rank) || idx + 1));
          items.push({
            rank,
            player_id: String(it?.uid || `u_${idx + 1}`),
            player_name: String(it?.nickname || ''),
            score,
            extra: it?.avatar ? { avatar: it.avatar } : undefined,
          });
        }
        let self: LeaderboardQueryResult['self'] = null;
        const cur = res?.currentUser;
        if (
          cur &&
          cur.eligible !== false &&
          Number(cur.score) > 0 &&
          Number(cur.rank) > 0
        ) {
          self = {
            rank: Math.floor(Number(cur.rank)),
            player_id: String(cur.uid || authState.playerId || 'self'),
            player_name: String(cur.nickname || authState.playerName || ''),
            score: Math.round(Number(cur.score)),
          };
        }
        if (!self) {
          const idxSelf = rawItems.findIndex(
            (it) => Boolean(it?.selfFlag) || (Boolean(authState.playerId) && it?.uid === authState.playerId),
          );
          if (idxSelf >= 0) {
            const it = rawItems[idxSelf];
            const score = Math.round(Number(it?.score) || 0);
            if (score > 0) {
              self = {
                rank: Math.max(1, Math.floor(Number(it?.rank) || idxSelf + 1)),
                player_id: String(it?.uid || authState.playerId || 'self'),
                player_name: String(it?.nickname || authState.playerName || ''),
                score,
              };
            }
          }
        }
        if (!self && typeof sdk.getMyScore === 'function') {
          const mine = await sdk
            .getMyScore({ leaderboardId, scope: 1, period: 1 })
            .catch(() => null);
          if (
            mine &&
            mine.eligible !== false &&
            Number(mine.score) > 0 &&
            Number(mine.rank) > 0
          ) {
            self = {
              rank: Math.floor(Number(mine.rank)),
              player_id: String(mine.uid || authState.playerId || 'self'),
              player_name: String(mine.nickname || authState.playerName || ''),
              score: Math.round(Number(mine.score)),
            };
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

  const create233RewardedAd = (): RewardedAdAdapter => {
    let adDisposed = false;
    let supported = false;
    let busy = false;
    let checkInFlight: Promise<boolean> | null = null;
    const supportListeners = new Set<(val: boolean) => void>();

    const setSupported = (next: boolean): void => {
      if (supported === next) return;
      supported = next;
      for (const fn of supportListeners) {
        try {
          fn(supported);
        } catch {
          // 忽略单个监听器异常
        }
      }
    };

    const checkSupported = async (): Promise<boolean> => {
      if (adDisposed) return false;
      if (checkInFlight) return checkInFlight;
      checkInFlight = (async () => {
        const adSdk = await waitForGlobal(() => window.MetaH5Ad, AD_SDK_WAIT_MS);
        if (adDisposed || !adSdk) {
          setSupported(false);
          return false;
        }
        return new Promise<boolean>((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            setSupported(false);
            resolve(false);
          }, 3000);
          try {
            adSdk.isAdSupport(REWARD_VIDEO_AD_TYPE, (res) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              const ok = res?.code === 0 && res?.data === 1;
              setSupported(ok);
              resolve(ok);
            });
          } catch {
            if (!settled) {
              settled = true;
              window.clearTimeout(timer);
              setSupported(false);
              resolve(false);
            }
          }
        });
      })().finally(() => {
        checkInFlight = null;
      });
      return checkInFlight;
    };

    // 异步探测广告支持性，绝不用默认值假装支持
    void checkSupported();

    return {
      checkSupported,
      isSupported(): boolean {
        return !adDisposed && supported;
      },
      onSupportChange(listener: (val: boolean) => void): () => void {
        supportListeners.add(listener);
        listener(!adDisposed && supported);
        return () => {
          supportListeners.delete(listener);
        };
      },
      async showRewardedVideo(_sceneId: RewardedAdSceneId): Promise<RewardedAdShowResult> {
        if (adDisposed) return { rewarded: false, status: 'unsupported' };
        if (busy) return { rewarded: false, status: 'busy' };
        const adSdk = window.MetaH5Ad;
        if (!adSdk || !supported) {
          return { rewarded: false, status: 'unsupported' };
        }

        busy = true;
        adPaused = true;
        adMuted = true;
        syncEffectivePauseMute();

        try {
          return await new Promise<RewardedAdShowResult>((resolve) => {
            let done = false;
            let rewardEarned = false;
            let settleGraceTimer: number | null = null;

            const finish = (res: RewardedAdShowResult): void => {
              if (done) return;
              done = true;
              window.clearTimeout(safetyTimer);
              if (settleGraceTimer !== null) {
                window.clearTimeout(settleGraceTimer);
                settleGraceTimer = null;
              }
              resolve(res);
            };

            const safetyTimer = window.setTimeout(() => {
              finish(
                rewardEarned
                  ? { rewarded: true, status: 'rewarded' }
                  : { rewarded: false, status: 'failed', message: 'AD_TIMEOUT' },
              );
            }, AD_SHOW_SAFETY_TIMEOUT_MS);

            try {
              adSdk.showAd(REWARD_VIDEO_AD_TYPE, (result) => {
                if (done) return;
                if (result?.code !== 0 || result?.adType !== REWARD_VIDEO_AD_TYPE) {
                  finish({
                    rewarded: false,
                    status: 'failed',
                    message: result?.message || 'AD_ERROR',
                  });
                  return;
                }
                const payload =
                  result.data && typeof result.data === 'object' ? result.data : undefined;
                const statusCode = payload?.status;

                if (statusCode === 0 || statusCode === 3) {
                  // 播放成功 / 用户点击：等待后续发奖或关闭回调
                  return;
                }
                if (statusCode === 4) {
                  rewardEarned = true;
                  if (settleGraceTimer === null) {
                    settleGraceTimer = window.setTimeout(() => {
                      finish({ rewarded: true, status: 'rewarded' });
                    }, AD_REWARD_SETTLE_GRACE_MS);
                  }
                  return;
                }
                if (statusCode === 1) {
                  finish(
                    rewardEarned
                      ? { rewarded: true, status: 'rewarded' }
                      : { rewarded: false, status: 'closed' },
                  );
                  return;
                }
                if (statusCode === 2) {
                  finish(
                    rewardEarned
                      ? { rewarded: true, status: 'rewarded' }
                      : { rewarded: false, status: 'skipped' },
                  );
                  return;
                }
                if (statusCode === -1) {
                  finish({
                    rewarded: false,
                    status: 'failed',
                    message: result?.message || 'AD_PLAY_FAILED',
                  });
                }
              });
            } catch (err) {
              finish({
                rewarded: false,
                status: 'failed',
                message: err instanceof Error ? err.message : 'AD_EXCEPTION',
              });
            }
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
        supportListeners.clear();
      },
    };
  };

  const emit233Ready = (): void => {
    if (readyEmitted) return;
    readyEmitted = true;
    try {
      window.__233_READY__ = true;
      window.dispatchEvent(new CustomEvent('233:ready'));
    } catch {
      // 忽略受限宿主环境异常
    }
  };

  return {
    target: '233',
    defaultLocale: 'zh',
    loginCopy: {
      buttonZh: '登录 233 账号',
      buttonEn: 'Sign in with 233',
      requiredZh: '请先登录 233 账号后再开始游戏',
      requiredEn: 'Please log in with your 233 account first',
    },
    init() {
      return startInit();
    },
    whenReady() {
      return startInit();
    },
    isReady() {
      return !disposed && state === 'active' && authState.playable;
    },
    getPlayerId() {
      return authState.playerId;
    },
    getPlayerName() {
      return authState.playerName;
    },
    getPlayerAvatar() {
      return authState.playerAvatar || '';
    },
    getAuthState(): AuthState {
      return { ...authState };
    },
    onAuthStateChange(listener: (next: AuthState) => void) {
      authListeners.add(listener);
      listener({ ...authState });
      return () => {
        authListeners.delete(listener);
      };
    },
    requestLogin,
    onStateChange(listener: (next: PlatformState) => void) {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },
    onPlayerChange(listener: (player: { id: string; name: string }) => void) {
      playerListeners.add(listener);
      if (authState.playerId || authState.playerName) {
        listener({ id: authState.playerId, name: authState.playerName });
      }
      return () => {
        playerListeners.delete(listener);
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
      // 预留统计入口
    },
    unlockAchievement(_id: string) {
      // 本机成就已在 progression.ts 持久化保存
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
          emit233Ready();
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
      return create233Leaderboard();
    },
    createRewardedAd() {
      return create233RewardedAd();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unbindLifecycleListeners();
      unsubPlayStatus?.();
      unsubPlayStatus = null;
      try {
        window['233DS']?.destroy?.();
      } catch {
        // 忽略销毁异常
      }
      stateListeners.clear();
      authListeners.clear();
      playerListeners.clear();
      pauseListeners.clear();
      muteListeners.clear();
    },
  };
}

export const createAdapterPlatformBridge = create233PlatformBridge;
