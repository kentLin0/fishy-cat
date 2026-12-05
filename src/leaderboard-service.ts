import { formatDurationMs, L } from './i18n';
import { TOTAL_LEVELS } from './levels';
import type {
  LeaderboardAdapter,
  LeaderboardEntry,
  PlatformBridge,
} from './platform-bridge/contracts';

/**
 * 全局云端排行榜 boardKey 常量：
 * - fastest_all_clear：全 10 关总速通榜（asc 升序：总耗时越短越靠前，毫秒）
 * - fastest_level_1..fastest_level_10：各单关最快通关榜（asc 升序，毫秒）
 * - endless_most_fish：无限模式单局偷鱼数榜（desc 降序：偷鱼越多越靠前，条数）
 */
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

/** 将通关毫秒数格式化为清晰易读的竞速时间（如 14.28秒 / 14.28s / 02:35.12） */
export function formatClearTimeMs(ms: number): string {
  return formatDurationMs(ms);
}

/** 将无限模式偷鱼条数格式化为双语榜单分值 */
export function formatEndlessFishScore(fish: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(fish) ? fish : 0));
  return L(`🐟 ${safe} 条`, `🐟 ${safe}`);
}

export function boardKeyForQuery(tab: LeaderboardTab, level: number): string {
  if (tab === 'all') return BOARD_KEY_FASTEST_ALL;
  if (tab === 'endless') return BOARD_KEY_ENDLESS_FISH;
  return boardKeyForLevel(level);
}

/**
 * 平台无关的排行榜客户端（涵盖闯关速通升序榜 + 无限模式偷鱼降序榜）：
 * - 不等待 whenReady 才触发游戏首帧 ready；
 * - Craft / OpenGame 环境下桥接对应全服云端榜；独立离线打开时自动回退为本机纪录模式；
 * - 区分平台身份未就绪与已就绪查榜失败，面板打开期间订阅迟到 active 自动重查；绝不造假榜。
 */
export class GameLeaderboardService {
  private readonly bridge: PlatformBridge;
  private readonly board: LeaderboardAdapter;
  private lastReportedAllMs = 0;
  private lastReportedEndlessFish = 0;
  private readonly lastReportedLevelMs = new Map<number, number>();

  constructor(bridge: PlatformBridge) {
    this.bridge = bridge;
    this.board = bridge.createLeaderboard();
    // 全 10 关总速通榜（升序，最快在前，范围 1 秒 ~ 60 分钟）
    this.board.configure({
      boardKey: BOARD_KEY_FASTEST_ALL,
      sortOrder: 'asc',
      updatePolicy: 'BEST',
      scoreRange: [1000, 3600000],
    });
    // 第 1~10 关各单关速通榜（升序，最快在前，范围 0.5 秒 ~ 10 分钟）
    for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
      this.board.configure({
        boardKey: boardKeyForLevel(lv),
        sortOrder: 'asc',
        updatePolicy: 'BEST',
        scoreRange: [500, 600000],
      });
    }
    // 无限模式偷鱼数榜（降序，偷鱼越多越靠前，范围 1 ~ 99999 条）
    this.board.configure({
      boardKey: BOARD_KEY_ENDLESS_FISH,
      sortOrder: 'desc',
      updatePolicy: 'BEST',
      scoreRange: [1, 99999],
    });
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

  /**
   * 过关或身份就绪时上报最快通关耗时（升序：仅当刷新更快纪录时上报）。
   */
  async reportBestTimes(
    levelBestTimesMs: Record<number, number>,
    bestTotalClearMs: number,
  ): Promise<void> {
    if (!this.board.supported) return;
    await this.bridge.whenReady();
    if (!this.bridge.isReady()) return;

    const playerName = this.bridge.getPlayerName() || undefined;
    const tasks: Promise<unknown>[] = [];

    const safeAll = Math.floor(bestTotalClearMs);
    if (safeAll >= 1000 && (this.lastReportedAllMs === 0 || safeAll < this.lastReportedAllMs)) {
      tasks.push(
        this.board
          .report(BOARD_KEY_FASTEST_ALL, safeAll, playerName)
          .then((res) => {
            if (res.result === 'OK') this.lastReportedAllMs = safeAll;
          })
          .catch(() => {}),
      );
    }

    for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
      const ms = Math.floor(levelBestTimesMs[lv] ?? 0);
      if (ms < 500) continue;
      const prev = this.lastReportedLevelMs.get(lv) ?? 0;
      if (prev > 0 && ms >= prev) continue;
      const boardKey = boardKeyForLevel(lv);
      tasks.push(
        this.board
          .report(boardKey, ms, playerName)
          .then((res) => {
            if (res.result === 'OK') this.lastReportedLevelMs.set(lv, ms);
          })
          .catch(() => {}),
      );
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  /**
   * 无限模式偷鱼入账、翻车结算或身份就绪时上报无限模式最高鱼数（降序：仅当刷新更高条数时上报）。
   */
  async reportEndlessBestFish(bestFish: number): Promise<void> {
    if (!this.board.supported) return;
    const safeFish = Math.floor(bestFish);
    if (!(safeFish >= 1) || safeFish <= this.lastReportedEndlessFish) return;
    await this.bridge.whenReady();
    if (!this.bridge.isReady()) return;
    if (safeFish <= this.lastReportedEndlessFish) return;

    const playerName = this.bridge.getPlayerName() || undefined;
    try {
      const res = await this.board.report(BOARD_KEY_ENDLESS_FISH, safeFish, playerName);
      if (res.result === 'OK') {
        this.lastReportedEndlessFish = safeFish;
      }
    } catch {
      // 上报失败不阻断游玩
    }
  }

  /**
   * 按规范拉取指定榜单（loading → whenReady → isReady → query），
   * 精确区分每一种结果码，不将所有错误混为「暂不可用」。
   */
  async fetchBoard(tab: LeaderboardTab, level = 1): Promise<LeaderboardViewData> {
    const safeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);
    const localOnlyMsg =
      tab === 'endless'
        ? L(
            '当前为独立网页版，下方已保存你的无限模式最高偷鱼纪录',
            'Standalone web build — your personal Endless Mode fish record is saved below.',
          )
        : L(
            '当前为独立网页版，下方已保存你的本机最快通关纪录',
            'Standalone web build — your personal best clear times are saved below.',
          );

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

    const ranking = await this.board.query(boardKey, 50);
    const selfPlayerId = this.bridge.getPlayerId();

    if (
      ranking.result === 'OK' ||
      ranking.result === 'BOARD_NOT_FOUND' ||
      ranking.result === 'ARCHIVED'
    ) {
      const items = Array.isArray(ranking.items) ? ranking.items : [];
      const emptyTip =
        tab === 'endless'
          ? L(
              '暂无无限模式偷鱼纪录，快来开启无限狂飙抢下第一名！',
              'No Endless Mode records yet — start an endless rush and claim #1!',
            )
          : tab === 'all'
            ? L(
                '暂无玩家全通 10 关，快来抢占首个全通速通榜首！',
                'No full-run clears yet — claim the #1 10-stage speedrun spot!',
              )
            : L(
                `第 ${safeLevel} 关暂无速通纪录，快来抢下最快通关！`,
                `No Stage ${safeLevel} records yet — set the fastest clear time!`,
              );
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

    if (ranking.result === 'PLATFORM_UNAVAILABLE') {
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
