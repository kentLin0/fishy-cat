import { formatDurationMs, L } from './i18n';
import type { PlayerProgressState } from './progression';
import { getLevelConfig, TOTAL_LEVELS } from './levels';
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
const LOCAL_BOARDS_STORAGE_KEY = 'fishy_cat_local_boards_v1';

export function boardKeyForLevel(level: number): string {
  const lv = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
  return `fastest_level_${lv}`;
}

export type LeaderboardTab = 'all' | 'level' | 'endless';
export type LeaderboardDataSource = 'platform' | 'local';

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
  source: LeaderboardDataSource;
  status: LeaderboardFetchStatus;
  items: LeaderboardEntry[];
  self: LeaderboardEntry | null;
  selfPlayerId: string;
  total: number;
  message: string;
}

export interface RankBeatEvaluation {
  rank: number;
  total: number;
  beatPct: number;
}

export interface RunLeaderboardInput {
  mode: 'stage' | 'endless';
  level: number;
  cleared: boolean;
  elapsedMs: number;
  fishEaten: number;
}

export interface RunLeaderboardEvaluation {
  qualified: boolean;
  source: LeaderboardDataSource;
  tab: LeaderboardTab;
  level: number;
  rank: number;
  total: number;
  beatPct: number;
}

export function formatBoardScore(tab: LeaderboardTab, score: number): string {
  return tab === 'endless' ? L(`${score} 条`, `${score} fish`) : formatDurationMs(score);
}

export function boardKeyForQuery(tab: LeaderboardTab, level: number): string {
  if (tab === 'all') return BOARD_KEY_FASTEST_ALL;
  if (tab === 'endless') return BOARD_KEY_ENDLESS_FISH;
  return boardKeyForLevel(level);
}

export function boardSpec(boardKey: string): LeaderboardBoardSpec {
  if (boardKey === BOARD_KEY_ENDLESS_FISH) {
    return { boardKey, sortOrder: 'desc', updatePolicy: 'BEST', scoreRange: [1, 99999] };
  }
  const scoreRange: [number, number] = boardKey === BOARD_KEY_FASTEST_ALL ? [1000, 3600000] : [500, 600000];
  return { boardKey, sortOrder: 'asc', updatePolicy: 'BEST', scoreRange };
}

/**
 * 基于真实排行榜列表与规则，严格计算目标成绩的名次与超越百分比：
 * - total <= 1 时榜首超越 100%；
 * - total >= 2 时按真实领先对手占比 round((total - rank) / (total - 1) * 100) 计算，绝不硬编码底分。
 */
export function computeRankAndBeatPct(
  boardScores: readonly number[],
  targetScore: number,
  sortOrder: 'asc' | 'desc',
  knownTotal?: number,
  explicitRank?: number,
): RankBeatEvaluation {
  const valid = boardScores.filter((s) => Number.isFinite(s) && s > 0);
  let rank: number;
  let poolTotal: number;

  if (typeof explicitRank === 'number' && Number.isFinite(explicitRank) && explicitRank > 0) {
    rank = Math.floor(explicitRank);
    poolTotal = Math.max(valid.length, rank);
  } else {
    const betterCount =
      sortOrder === 'asc'
        ? valid.filter((s) => s < targetScore).length
        : valid.filter((s) => s > targetScore).length;
    rank = betterCount + 1;
    const hasExactMatch = valid.some((s) => s === targetScore);
    poolTotal = hasExactMatch ? valid.length : valid.length + 1;
  }

  const total = Math.max(rank, poolTotal, Math.floor(knownTotal ?? 0));
  const beatPct =
    total <= 1
      ? 100
      : Math.max(0, Math.min(100, Math.round((Math.max(0, total - rank) / (total - 1)) * 100)));

  return { rank, total, beatPct };
}

interface LocalBenchmarkCat {
  id: string;
  zh: string;
  en: string;
  factor: number;
  endlessFish: number;
}

const LOCAL_BENCHMARK_CATS: readonly LocalBenchmarkCat[] = [
  { id: 'local_bench_1', zh: '云朵 · 街巷王牌', en: 'Yunduo · Alley Ace', factor: 0.78, endlessFish: 42 },
  { id: 'local_bench_2', zh: '梨子 · 疾风标杆', en: 'Lizi · Swift', factor: 0.90, endlessFish: 32 },
  { id: 'local_bench_3', zh: '橘座 · 满星守榜', en: 'Marmalade · Star Ace', factor: 0.98, endlessFish: 25 },
  { id: 'local_bench_4', zh: '芝麻 · 飞檐快爪', en: 'Sesame · Wall Runner', factor: 1.12, endlessFish: 19 },
  { id: 'local_bench_5', zh: '团子 · 巡街熟手', en: 'Dango · Alley Regular', factor: 1.28, endlessFish: 14 },
  { id: 'local_bench_6', zh: '麻薯 · 顺鱼达猫', en: 'Mochi · Fish Snatcher', factor: 1.46, endlessFish: 10 },
  { id: 'local_bench_7', zh: '豆包 · 稳健过关', en: 'Doubao · Steady Paws', factor: 1.66, endlessFish: 6 },
  { id: 'local_bench_8', zh: '柚子 · 街口初探', en: 'Yuzi · Alley Rookie', factor: 1.88, endlessFish: 3 },
];

function levelBenchmarkScoreMs(level: number, factor: number): number {
  const cfg = getLevelConfig(level);
  const threeStarMs = cfg.isBossLevel
    ? Math.max(10000, cfg.starRules.maxClearTimeSec * 1000)
    : cfg.starRules.tutorialAutoThreeStars
      ? 14000
      : Math.max(8000, (cfg.timeLimitSec - cfg.starRules.minRemainingSec) * 1000);
  const limitMs = cfg.timeLimitSec > 0 ? cfg.timeLimitSec * 1000 : 60000;
  const minClamp = Math.round(threeStarMs * 0.72);
  const maxClamp = Math.round(limitMs * 0.94);
  return Math.max(minClamp, Math.min(maxClamp, Math.round(threeStarMs * factor)));
}

function buildBenchmarkEntries(boardKey: string): LeaderboardEntry[] {
  if (boardKey === BOARD_KEY_ENDLESS_FISH) {
    return LOCAL_BENCHMARK_CATS.map((cat, idx) => ({
      rank: idx + 1,
      player_id: cat.id,
      player_name: L(cat.zh, cat.en),
      score: cat.endlessFish,
    }));
  }

  if (boardKey === BOARD_KEY_FASTEST_ALL) {
    return LOCAL_BENCHMARK_CATS.map((cat, idx) => {
      let sumMs = 0;
      for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
        sumMs += levelBenchmarkScoreMs(lv, cat.factor);
      }
      return {
        rank: idx + 1,
        player_id: cat.id,
        player_name: L(cat.zh, cat.en),
        score: sumMs,
      };
    });
  }

  const levelMatch = /^fastest_level_(\d+)$/.exec(boardKey);
  const lv = levelMatch ? Math.max(1, Math.min(TOTAL_LEVELS, Number(levelMatch[1]) || 1)) : 1;
  return LOCAL_BENCHMARK_CATS.map((cat, idx) => ({
    rank: idx + 1,
    player_id: cat.id,
    player_name: L(cat.zh, cat.en),
    score: levelBenchmarkScoreMs(lv, cat.factor),
  }));
}

function loadStoredLocalBoards(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_BOARDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        out[k] = Math.round(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveStoredLocalBoards(scores: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BOARDS_STORAGE_KEY, JSON.stringify(scores));
  } catch {
    /* 无痕模式或受限存储静默跳过 */
  }
}

/**
 * 平台无关的排行榜客户端（单关及十关速通按用时升序，无限模式按鱼数降序）：
 * - 不等待 whenReady 才触发游戏首帧 ready；
 * - 优先获取当前运行平台（若已配置且在线）的真实榜单数据；
 * - 无平台榜单或离线时自动以本地排行榜做兜底，绝不硬算或出现空榜。
 */
export class GameLeaderboardService {
  private readonly bridge: PlatformBridge;
  private readonly board: LeaderboardAdapter;
  private readonly reported = new Map<string, number>();
  private readonly pending = new Map<string, { score: number; request: Promise<void> }>();
  private readonly localBestScores = new Map<string, number>();

  constructor(bridge: PlatformBridge) {
    this.bridge = bridge;
    this.board = bridge.createLeaderboard();
    this.board.configure(boardSpec(BOARD_KEY_FASTEST_ALL));
    this.board.configure(boardSpec(BOARD_KEY_ENDLESS_FISH));
    for (let level = 1; level <= TOTAL_LEVELS; level++) {
      this.board.configure(boardSpec(boardKeyForLevel(level)));
    }
    const stored = loadStoredLocalBoards();
    for (const [k, v] of Object.entries(stored)) {
      this.localBestScores.set(k, v);
    }
  }

  getSelfPlayerId(): string {
    return this.bridge.getPlayerId() || 'local_self';
  }

  isPlatformReady(): boolean {
    return this.bridge.isReady();
  }

  onPlatformStateChange(listener: (state: string) => void): () => void {
    return this.bridge.onStateChange(listener);
  }

  /** 将本地进度中的个人历史最佳成绩同步纳入本机兜底榜单（按 BEST 规则取优） */
  syncLocalProgress(
    progress: Pick<PlayerProgressState, 'levelBestTimesMs' | 'endlessBestFish' | 'bestTotalClearMs'>,
  ): void {
    let changed = false;
    if (progress.bestTotalClearMs > 0) {
      changed = this.recordLocalBoardScore(BOARD_KEY_FASTEST_ALL, progress.bestTotalClearMs, false) || changed;
    }
    if (progress.endlessBestFish > 0) {
      changed = this.recordLocalBoardScore(BOARD_KEY_ENDLESS_FISH, progress.endlessBestFish, false) || changed;
    }
    for (const [lvStr, ms] of Object.entries(progress.levelBestTimesMs)) {
      const lv = Number(lvStr);
      if (lv >= 1 && lv <= TOTAL_LEVELS && ms > 0) {
        changed = this.recordLocalBoardScore(boardKeyForLevel(lv), ms, false) || changed;
      }
    }
    if (changed) {
      this.persistLocalBoards();
    }
  }

  recordLocalBoardScore(boardKey: string, score: number, persist = true): boolean {
    const spec = boardSpec(boardKey);
    const safeScore = Math.round(score);
    if (
      !Number.isSafeInteger(safeScore) ||
      safeScore < spec.scoreRange[0] ||
      safeScore > spec.scoreRange[1]
    ) {
      return false;
    }
    const prev = this.localBestScores.get(boardKey);
    const next =
      prev === undefined
        ? safeScore
        : spec.sortOrder === 'asc'
          ? Math.min(prev, safeScore)
          : Math.max(prev, safeScore);
    if (prev !== undefined && next === prev) return false;
    this.localBestScores.set(boardKey, next);
    if (persist) this.persistLocalBoards();
    return true;
  }

  private persistLocalBoards(): void {
    const obj: Record<string, number> = {};
    for (const [k, v] of this.localBestScores.entries()) {
      obj[k] = v;
    }
    saveStoredLocalBoards(obj);
  }

  private buildLocalFallbackView(tab: LeaderboardTab, level: number): LeaderboardViewData {
    const safeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);
    const spec = boardSpec(boardKey);
    const selfPlayerId = this.getSelfPlayerId();
    const selfPlayerName = (this.bridge.getPlayerName() || '').trim() || L('我家小猫', 'My Cat');
    const benchmarks = buildBenchmarkEntries(boardKey);
    const myBest = this.localBestScores.get(boardKey);

    const combined: Array<{ item: LeaderboardEntry; isSelf: boolean }> = benchmarks.map((item) => ({
      item: { ...item },
      isSelf: false,
    }));
    if (myBest !== undefined && myBest > 0) {
      combined.push({
        item: {
          rank: 0,
          player_id: selfPlayerId,
          player_name: selfPlayerName,
          score: myBest,
        },
        isSelf: true,
      });
    }

    combined.sort((a, b) => {
      if (a.item.score !== b.item.score) {
        return spec.sortOrder === 'asc' ? a.item.score - b.item.score : b.item.score - a.item.score;
      }
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.item.player_id.localeCompare(b.item.player_id);
    });

    const items: LeaderboardEntry[] = combined.map((entry, idx) => ({
      ...entry.item,
      rank: idx + 1,
    }));
    const self = items.find((item) => item.player_id === selfPlayerId) ?? null;

    return {
      tab,
      level: safeLevel,
      boardKey,
      source: 'local',
      status: 'ok',
      items,
      self,
      selfPlayerId,
      total: items.length,
      message: L('当前展示本机排行榜（含街巷基准排名）。', 'Showing local leaderboard rankings.'),
    };
  }

  /** 同步基于本地兜底排行榜评估本局表现，供结算弹窗首帧零延迟渲染 */
  evaluateRunLocally(input: RunLeaderboardInput): RunLeaderboardEvaluation {
    const isEndless = input.mode === 'endless';
    const tab: LeaderboardTab = isEndless ? 'endless' : 'level';
    const safeLevel = isEndless
      ? 1
      : Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(input.level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);
    const spec = boardSpec(boardKey);

    if (!isEndless && !input.cleared) {
      return { qualified: false, source: 'local', tab, level: safeLevel, rank: 0, total: 0, beatPct: 0 };
    }
    const fishCount = Math.max(0, Math.floor(input.fishEaten || 0));
    if (isEndless && fishCount <= 0) {
      return { qualified: false, source: 'local', tab, level: safeLevel, rank: 0, total: 0, beatPct: 0 };
    }

    const runScore = isEndless ? fishCount : Math.max(500, Math.round(input.elapsedMs || 0));
    this.recordLocalBoardScore(boardKey, runScore);
    const view = this.buildLocalFallbackView(tab, safeLevel);
    const evalRes = computeRankAndBeatPct(
      view.items.map((i) => i.score),
      runScore,
      spec.sortOrder,
      view.total,
    );
    return {
      qualified: true,
      source: 'local',
      tab,
      level: safeLevel,
      rank: evalRes.rank,
      total: evalRes.total,
      beatPct: evalRes.beatPct,
    };
  }

  /**
   * 优先拉取平台排行榜（无数据或离线时自动以本地排行榜兜底），
   * 用榜单真实条目的成绩直接计算本局排名与超越百分比，绝不硬算。
   */
  async evaluateRunOnLeaderboard(input: RunLeaderboardInput): Promise<RunLeaderboardEvaluation> {
    const localFirst = this.evaluateRunLocally(input);
    if (!localFirst.qualified) {
      return localFirst;
    }

    const runScore =
      localFirst.tab === 'endless'
        ? Math.max(1, Math.floor(input.fishEaten || 0))
        : Math.max(500, Math.round(input.elapsedMs || 0));
    const boardKey = boardKeyForQuery(localFirst.tab, localFirst.level);
    const spec = boardSpec(boardKey);
    const boardView = await this.fetchBoard(localFirst.tab, localFirst.level);
    const scores = boardView.items.map((item) => item.score);
    const evalRes = computeRankAndBeatPct(scores, runScore, spec.sortOrder, boardView.total);

    return {
      qualified: true,
      source: boardView.source,
      tab: localFirst.tab,
      level: localFirst.level,
      rank: evalRes.rank,
      total: evalRes.total,
      beatPct: evalRes.beatPct,
    };
  }

  /** 若当前渠道优先采用平台原生榜单弹窗，尝试直接拉起；未配置时返回 false 回退游戏内自绘榜。 */
  async tryOpenNativeLeaderboard(tab: LeaderboardTab, level = 1): Promise<boolean> {
    if (!this.board.preferNativeOverlay || !this.board.openNativeLeaderboard) return false;
    await this.bridge.whenReady();
    const safeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);
    return this.board.openNativeLeaderboard(boardKey);
  }

  /** 上报绝对纪录，平台重连和读回云存档时重放不会累加。 */
  async reportRecords(
    progress: Pick<PlayerProgressState, 'levelBestTimesMs' | 'endlessBestFish' | 'bestTotalClearMs'> &
      Partial<Pick<PlayerProgressState, 'selectedCat'>>,
  ): Promise<void> {
    this.syncLocalProgress(progress);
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
   * 统一拉取排行榜数据：
   * - 优先请求平台榜单（若平台已配置且返回非空条目，则直接展示平台榜单）；
   * - 若未配置平台榜单、处于离线状态或平台返回空/不可用，则无缝兜底展示本地排行榜数据。
   */
  async fetchBoard(tab: LeaderboardTab, level = 1): Promise<LeaderboardViewData> {
    const safeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level || 1)));
    const boardKey = boardKeyForQuery(tab, safeLevel);

    if (!this.board.supported) {
      return this.buildLocalFallbackView(tab, safeLevel);
    }

    await this.bridge.whenReady();

    if (!this.board.supported || !this.bridge.isReady()) {
      return this.buildLocalFallbackView(tab, safeLevel);
    }

    const selfPlayerId = this.bridge.getPlayerId() || 'local_self';
    await this.pending.get(`${selfPlayerId}/${boardKey}`)?.request;
    const ranking: LeaderboardQueryResult = await this.board
      .query(boardKey, 50)
      .catch(() => ({ result: 'LOCAL_ONLY' }));

    if (ranking.result === 'OK') {
      const items = Array.isArray(ranking.items) ? ranking.items : [];
      if (items.length > 0) {
        return {
          tab,
          level: safeLevel,
          boardKey,
          source: 'platform',
          status: 'ok',
          items,
          self: ranking.self ?? null,
          selfPlayerId,
          total: ranking.total ?? items.length,
          message: '',
        };
      }
    }

    return this.buildLocalFallbackView(tab, safeLevel);
  }
}
