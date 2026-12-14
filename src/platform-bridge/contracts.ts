/**
 * 跨平台解耦契约层：
 * - 游戏核心业务代码（main / progression / leaderboard-service / ui）仅依赖本文件的纯接口；
 * - OpenGame / 独立 Web 使用 ./opengame.ts 实现（零外链、零第三方私有 SDK）；
 * - Craft 轻游壳在同步时将 ./index.ts 替换为 targets/craft 适配层，桥接轻游运行时与手 Q 平台服务；
 * - TapTap 独立发布目录（fishy-cat-taptap）同步主仓共享代码，并保留自身专属的 TapTap 适配层。
 */

export type PlatformTarget = 'opengame' | 'craft' | 'taptap';

export type PlatformState = 'pending' | 'active' | 'noop';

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
  configure(spec: LeaderboardBoardSpec): void;
  report(
    boardKey: string,
    score: number,
    playerName?: string,
    metadata?: Record<string, string>,
  ): Promise<LeaderboardReportResult>;
  query(boardKey: string, limit: number): Promise<LeaderboardQueryResult>;
}

export interface PlatformBridge {
  readonly target: PlatformTarget;
  init(): Promise<void>;
  whenReady(): Promise<void>;
  isReady(): boolean;
  getPlayerId(): string;
  getPlayerName(): string;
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
  dispose(): void;
}
