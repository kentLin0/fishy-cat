import { formatDurationMs, L } from './i18n';
import type { PlayerProgressState } from './progression';
import { TOTAL_LEVELS } from './levels';
import type {
  LeaderboardAdapter,
  LeaderboardBoardSpec,
  LeaderboardEntry,
  LeaderboardQueryResult,
  PlatformBridge,
} from './platform-bridge/contracts';

// 复用原速通榜与无限榜的标识，时间与鱼数始终分开。
export const BOARD_KEY_FASTEST_ALL = 'fastest_all_clear';
export const BOARD_KEY_ENDLESS_FISH = 'endless_most_fish';

export function boardKeyForLevel(level: number): string {
  const lv = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
  return `fastest_level_${lv}`;
}

export type LeaderboardTab = 'all' | 'level' | 'endless';

export type LeaderboardFetchStatus =
  | 'ok'
  | 'empty'
  | 'local_only'
  | 'not_ready'
  | 'unavailable_ready'
  | 'error';

export interface LeaderboardViewData {
  tab: LeaderboardTab;
  level: number;
  boardKey: string;
  status: LeaderboardFetchStatus;
  items: LeaderboardEntry[];
  self: LeaderboardEntry | null;
  selfPlayerId: string;
  total: number;
  message: string;
}

export function formatBoardScore(tab: LeaderboardTab, score: number): string {
  return tab === 'endless' ? L(`${score} 条`, `${score} fish`) : formatDurationMs(score);
}

export function boardKeyForQuery(tab: LeaderboardTab, level: number): string {
  if (tab === 'all') return BOARD_KEY_FASTEST_ALL;
  if (tab === 'endless') return BOARD_KEY_ENDLESS_FISH;
  return boardKeyForLevel(level);
}

function boardSpec(boardKey: string): LeaderboardBoardSpec {
  if (boardKey === BOARD_KEY_ENDLESS_FISH) {
    return { boardKey, sortOrder: 'desc', updatePolicy: 'BEST', scoreRange: [1, 99999] };
  }
  const scoreRange: [number, number] = boardKey === BOARD_KEY_FASTEST_ALL ? [1000, 3600000] : [500, 600000];
  return { boardKey, sortOrder: 'asc', updatePolicy: 'BEST', scoreRange };
}

/**
 * 平台无关的排行榜客户端（单关及十关速通按用时升序，无限模式按鱼数降序）：
 * - 不等待 whenReady 才触发游戏首帧 ready；
 * - Craft / OpenGame 环境下桥接对应全服云端榜；独立离线打开时自动回退为本机纪录模式；
 * - 区分平台身份未就绪与已就绪查榜失败，面板打开期间订阅迟到 active 自动重查；绝不造假榜。
 */
export class GameLeaderboardService {
  private readonly bridge: PlatformBridge;
  private readonly board: LeaderboardAdapter;
  private readonly reported = new Map<string, number>();
  private readonly pending = new Map<string, { score: number; request: Promise<void> }>();

  constructor(bridge: PlatformBridge) {
    this.bridge = bridge;
    this.board = bridge.createLeaderboard();
    this.board.configure(boardSpec(BOARD_KEY_FASTEST_ALL));
    this.board.configure(boardSpec(BOARD_KEY_ENDLESS_FISH));
    for (let level = 1; level <= TOTAL_LEVELS; level++) {
      this.board.configure(boardSpec(boardKeyForLevel(level)));
    }
  }

  getSelfPlayerId(): string {
    return this.bridge.getPlayerId();
  }

  isPlatformReady(): boolean {
    return this.bridge.isReady();
  }

  onPlatformStateChange(listener: (state: string) => void): () => void {
    return this.bridge.onStateChange(listener);
  }

  /** 上报绝对纪录，平台重连和读回云存档时重放不会累加。 */
  async reportRecords(
    progress: Pick<PlayerProgressState, 'levelBestTimesMs' | 'endlessBestFish' | 'bestTotalClearMs'> &
      Partial<Pick<PlayerProgressState, 'selectedCat'>>,
  ): Promise<void> {
    if (!this.board.supported || !this.bridge.isReady()) return;
    const meta = progress.selectedCat ? { character: progress.selectedCat } : undefined;
    const tasks = [
      this.reportBest(BOARD_KEY_FASTEST_ALL, progress.bestTotalClearMs, meta),
      this.reportBest(BOARD_KEY_ENDLESS_FISH, progress.endlessBestFish, meta),
    ];
    for (const [level, ms] of Object.entries(progress.levelBestTimesMs)) {
      tasks.push(this.reportBest(boardKeyForLevel(Number(level)), ms, meta));
    }
    await Promise.all(tasks);
  }

  private async reportBest(
    boardKey: string,
    score: number,
    metadata?: Record<string, string>,
  ): Promise<void> {
    const key = `${this.bridge.getPlayerId()}/${boardKey}`;
    const { sortOrder, scoreRange: [minimum, maximum] } = boardSpec(boardKey);
    if (!Number.isSafeInteger(score) || score < minimum || score > maximum) return;
    const bestOf = sortOrder === 'asc' ? Math.min : Math.max;
    const confirmed = this.reported.get(key);
    if (confirmed !== undefined && bestOf(score, confirmed) === confirmed) return;
    const current = this.pending.get(key);
    if (current && bestOf(current.score, score) === current.score) return current.request;
    const request = this.board.report(boardKey, score, this.bridge.getPlayerName() || undefined, metadata)
      .then(result => {
        if (result.result === 'OK') this.reported.set(key, bestOf(this.reported.get(key) ?? score, score));
      }).catch(() => { /* 本机保留纪录，后续结算或重连会重试。 */ });
    this.pending.set(key, { score, request });
    await request;
    if (this.pending.get(key)?.request === request) this.pending.delete(key);
  }

  /**
   * 按规范拉取指定榜单（loading → whenReady → isReady → query），
   * 精确区分每一种结果码，不将所有错误混为「暂不可用」。
   */
  async fetchBoard(tab: LeaderboardTab, level = 1): Promise<LeaderboardViewData> {
    const safeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);
    const localOnlyMsg = L('独立网页版仅显示本机保存的纪录。', 'Standalone play shows records saved on this device.');

    if (!this.board.supported) {
      return {
        tab,
        level: safeLevel,
        boardKey,
        status: 'local_only',
        items: [],
        self: null,
        selfPlayerId: '',
        total: 0,
        message: localOnlyMsg,
      };
    }

    await this.bridge.whenReady();

    if (!this.board.supported) {
      return {
        tab,
        level: safeLevel,
        boardKey,
        status: 'local_only',
        items: [],
        self: null,
        selfPlayerId: '',
        total: 0,
        message: localOnlyMsg,
      };
    }

    if (!this.bridge.isReady()) {
      return {
        tab,
        level: safeLevel,
        boardKey,
        status: 'not_ready',
        items: [],
        self: null,
        selfPlayerId: '',
        total: 0,
        message: L(
          '平台连接失败，当前处于离线或尚未取得平台身份',
          'Platform connection failed. Offline or missing session identity.',
        ),
      };
    }

    const selfPlayerId = this.bridge.getPlayerId();
    await this.pending.get(`${selfPlayerId}/${boardKey}`)?.request;
    const ranking: LeaderboardQueryResult = await this.board.query(boardKey, 50).catch(() => ({ result: 'PLATFORM_UNAVAILABLE' }));

    if (ranking.result === 'OK') {
      const items = Array.isArray(ranking.items) ? ranking.items : [];
      const emptyTip = L('这个榜单还没有成绩。', 'No scores on this board yet.');
      return {
        tab,
        level: safeLevel,
        boardKey,
        status: items.length > 0 ? 'ok' : 'empty',
        items,
        self: ranking.self ?? null,
        selfPlayerId,
        total: ranking.total ?? items.length,
        message: items.length > 0 ? '' : emptyTip,
      };
    }

    if (['PLATFORM_UNAVAILABLE', 'BOARD_NOT_FOUND', 'ARCHIVED'].includes(ranking.result)) {
      if (this.bridge.isReady()) {
        return {
          tab,
          level: safeLevel,
          boardKey,
          status: 'unavailable_ready',
          items: [],
          self: null,
          selfPlayerId,
          total: 0,
          message:
            ranking.message ||
            L('排行榜服务暂不可用，请稍后重试', 'Leaderboard temporarily unavailable. Please retry.'),
        };
      }
      return {
        tab,
        level: safeLevel,
        boardKey,
        status: 'not_ready',
        items: [],
        self: null,
        selfPlayerId: '',
        total: 0,
        message: L(
          '平台连接已断开，请重新加载游戏以恢复排行',
          'Platform disconnected. Reload the game to restore rankings.',
        ),
      };
    }

    return {
      tab,
      level: safeLevel,
      boardKey,
      status: 'error',
      items: [],
      self: null,
      selfPlayerId,
      total: 0,
      message:
        ranking.message ||
        L(
          `加载失败（${ranking.result || 'UNKNOWN'}）`,
          `Failed to load (${ranking.result || 'UNKNOWN'})`,
        ),
    };
  }
}
