/**
 * 跨平台解耦契约层：
 * - 游戏核心业务代码（main / progression / leaderboard-service / ad-rewards / ui）仅依赖本文件的纯接口；
 * - OpenGame / 独立 Web 使用 ./adapters/opengame.ts 实现（零外链、零激励广告、零第三方私有 SDK）；
 * - 233 乐园 H5 使用 ./adapters/leyuan233.ts 实现（233DS 登录/可玩状态门禁/原生榜单 + MetaH5Ad 激励视频）；
 * - TapTap H5 使用 ./adapters/taptap.ts 实现（TapTap 登录/原生榜单/Dirichlet 激励视频）。
 */

export type PlatformTarget = 'opengame' | 'taptap' | '233';

export type PlatformState = 'pending' | 'active' | 'noop';

export type AuthStatus = 'anonymous' | 'ready' | 'login_required' | 'blocked';

export interface AuthState {
  status: AuthStatus;
  platformMode?: 'inside' | 'outside' | 'standalone';
  playable: boolean;
  playerId: string;
  playerName: string;
  playerAvatar?: string;
  reason?: string;
}

export type RewardedAdSceneId =
  | 'settlement_double_fish'
  | 'gameover_revive'
  | 'shop_fish_pack'
  | 'pregame_blindbox';

export type RewardedAdOutcomeStatus =
  | 'rewarded'
  | 'closed'
  | 'skipped'
  | 'failed'
  | 'unsupported'
  | 'busy';

export interface RewardedAdShowResult {
  rewarded: boolean;
  status: RewardedAdOutcomeStatus;
  message?: string;
}

export interface RewardedAdAdapter {
  checkSupported(): Promise<boolean>;
  isSupported(): boolean;
  onSupportChange(listener: (supported: boolean) => void): () => void;
  showRewardedVideo(sceneId: RewardedAdSceneId): Promise<RewardedAdShowResult>;
  dispose(): void;
}

export interface PreviewConnectOptions {
  uiRoot: string;
  renderForCapture: () => void;
}

export interface PreviewBridge {
  afterRender(): void;
  markReady(): void;
  dispose(): void;
}

export type SaveFieldValue = number | string;
export type SaveFieldsMap = Record<string, SaveFieldValue>;
export type SaveSource = 'cloud' | 'local';

export interface CloudLoadResult {
  result: string;
  source?: SaveSource;
  fields?: SaveFieldsMap;
  updatedAt?: number;
}

export interface CloudWriteResult {
  result: string;
  source?: SaveSource;
  fields?: SaveFieldsMap;
  updatedAt?: number;
}

export interface CloudSaveWriteOptions {
  slotKey: string;
  label: string;
  ifMatchTimestamp?: number;
}

export interface CloudSaveAdapter {
  readonly disposed: boolean;
  setDebounceMs(ms: number): void;
  loadCloud(slotKey: string): Promise<CloudLoadResult>;
  setFields(fields: SaveFieldsMap, options: CloudSaveWriteOptions): Promise<CloudWriteResult>;
  flush(slotKey: string): Promise<CloudWriteResult>;
  dispose(): void;
}

export type LeaderboardSortOrder = 'asc' | 'desc';
export type LeaderboardUpdatePolicy = 'BEST' | 'OVERWRITE' | 'ACCUMULATE';

export interface LeaderboardBoardSpec {
  boardKey: string;
  sortOrder: LeaderboardSortOrder;
  updatePolicy: LeaderboardUpdatePolicy;
  scoreRange: [number, number];
}

export interface LeaderboardEntry {
  rank: number;
  player_id: string;
  player_name: string;
  score: number;
  extra?: unknown;
}

export interface LeaderboardReportResult {
  result: string;
  message?: string;
}

export interface LeaderboardQueryResult {
  result: string;
  message?: string;
  items?: LeaderboardEntry[];
  self?: LeaderboardEntry | null;
  total?: number;
}

export interface LeaderboardAdapter {
  /** 是否支持远程全服榜单（独立 Web / 尚未接入远端榜时为 false） */
  readonly supported: boolean;
  /** 若为 true，点击排行榜优先调用 openNativeLeaderboard 打开平台原生榜单浮窗 */
  readonly preferNativeOverlay?: boolean;
  configure(spec: LeaderboardBoardSpec): void;
  openNativeLeaderboard?(boardKey?: string): Promise<boolean>;
  report(
    boardKey: string,
    score: number,
    playerName?: string,
    metadata?: Record<string, string>,
  ): Promise<LeaderboardReportResult>;
  query(boardKey: string, limit: number): Promise<LeaderboardQueryResult>;
}

export interface PlatformLoginCopy {
  readonly buttonZh: string;
  readonly buttonEn: string;
  readonly requiredZh: string;
  readonly requiredEn: string;
}

export interface PlatformBridge {
  readonly target: PlatformTarget;
  readonly defaultLocale?: 'zh' | 'en';
  readonly preferHostedEnglishFallback?: boolean;
  readonly loginCopy?: PlatformLoginCopy;
  init(): Promise<void>;
  whenReady(): Promise<void>;
  isReady(): boolean;
  getPlayerId(): string;
  getPlayerName(): string;
  getPlayerAvatar?(): string;
  getAuthState?(): AuthState;
  onAuthStateChange?(listener: (state: AuthState) => void): () => void;
  requestLogin?(): Promise<AuthState>;
  onStateChange(listener: (state: PlatformState) => void): () => void;
  onPlayerChange?(listener: (player: { id: string; name: string }) => void): () => void;
  onHostPause?(listener: (paused: boolean) => void): () => void;
  onHostMute?(listener: (muted: boolean) => void): () => void;
  trackEvent?(name: string, props?: Record<string, string | number>): void;
  unlockAchievement?(id: string): void;
  listAchievements?(): Promise<string[]>;
  connectPreview(canvas: HTMLCanvasElement, options: PreviewConnectOptions): PreviewBridge;
  createCloudSave(): CloudSaveAdapter;
  createLeaderboard(): LeaderboardAdapter;
  createRewardedAd?(): RewardedAdAdapter;
  dispose(): void;
}
