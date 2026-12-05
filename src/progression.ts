import {
  DEFAULT_CAT_ID,
  getCatDefinition,
  isCatId,
  isShopCatId,
  type CatId,
} from './cats';
import { TOTAL_LEVELS } from './levels';
import type {
  CloudSaveAdapter,
  PlatformBridge,
  SaveFieldsMap,
  SaveSource,
} from './platform-bridge/contracts';

export interface PlayerProgressState {
  /** 当前可用鲜鱼余额（兑换新猫时扣减） */
  fishBalance: number;
  /** 历史累计偷到的鲜鱼总数（只增不减） */
  totalFishEarned: number;
  /** 累计已花费兑换的鲜鱼数（用于跨设备合并冲突时精确计算余额） */
  fishSpent: number;
  /** 历史单关最多偷鱼条数 */
  bestFish: number;
  /** 历史最高已通关关数（0..10，必须上一关通关才能解锁下一关） */
  highestLevelCleared: number;
  /** 当前待挑战的关卡编号（始终在 1 .. min(10, highestLevelCleared + 1) 之间） */
  currentLevel: number;
  /** 每一关历史最快通关耗时（毫秒，key 为 1..10） */
  levelBestTimesMs: Record<number, number>;
  /** 1～10 关全通关最快总耗时（毫秒，仅当全部 10 关都有纪录时 > 0） */
  bestTotalClearMs: number;
  /** 无限模式单局历史最多偷鱼条数（用于无限偷鱼榜降序排名） */
  endlessBestFish: number;
  /** 无限模式单局历史最长坚持时间（毫秒） */
  endlessBestTimeMs: number;
  /** 已解锁角色集合（始终包含主角 yuzi） */
  unlockedCats: CatId[];
  /** 当前出战角色 */
  selectedCat: CatId;
  /** 最近一次存档写入/读取来源（仅 'cloud' 才算云同步成功） */
  lastSyncSource: SaveSource | 'none';
}

export interface LevelClearRecord {
  isNewRecord: boolean;
  prevBestMs: number;
  bestMs: number;
  totalClearMs: number;
}

export interface EndlessRunRecord {
  isNewFishRecord: boolean;
  prevBestFish: number;
  bestFish: number;
  bestTimeMs: number;
}

export interface RedeemResult {
  ok: boolean;
  reason?: 'already_unlocked' | 'not_for_sale' | 'insufficient_fish';
  needed?: number;
  catId: CatId;
}

const LEGACY_LOCAL_CACHE_KEY = 'craft_cat_going_out_progress_v1';
const LOCAL_CACHE_KEY = 'craft_cat_going_out_progress_v2';
const SAVE_SLOT_KEY = 'player_progress_v1';
const SAVE_SLOT_LABEL = '哈基米偷鱼吃进度';

function safeInt(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function normalizeUnlocked(raw: unknown): CatId[] {
  const set = new Set<CatId>([DEFAULT_CAT_ID]);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isCatId(item)) set.add(item);
    }
  } else if (typeof raw === 'string' && raw.trim()) {
    for (const token of raw.split(',')) {
      const id = token.trim();
      if (isCatId(id)) set.add(id);
    }
  }
  return Array.from(set);
}

function parseLevelBestTimes(raw: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (typeof raw === 'string' && raw.trim()) {
    for (const part of raw.split(',')) {
      const [lvStr, msStr] = part.split(':');
      const lv = safeInt(lvStr, 0);
      const ms = safeInt(msStr, 0);
      if (lv >= 1 && lv <= TOTAL_LEVELS && ms >= 500) {
        out[lv] = out[lv] ? Math.min(out[lv], ms) : ms;
      }
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const lv = safeInt(k, 0);
      const ms = safeInt(v, 0);
      if (lv >= 1 && lv <= TOTAL_LEVELS && ms >= 500) {
        out[lv] = ms;
      }
    }
  }
  return out;
}

function serializeLevelBestTimes(map: Record<number, number>): string {
  const entries: string[] = [];
  for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
    const ms = map[lv];
    if (typeof ms === 'number' && ms >= 500) {
      entries.push(`${lv}:${Math.floor(ms)}`);
    }
  }
  return entries.join(',');
}

function mergeLevelBestTimes(
  a: Record<number, number>,
  b: Record<number, number>,
): Record<number, number> {
  const merged: Record<number, number> = {};
  for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
    const va = a[lv] ?? 0;
    const vb = b[lv] ?? 0;
    if (va >= 500 && vb >= 500) merged[lv] = Math.min(va, vb);
    else if (va >= 500) merged[lv] = va;
    else if (vb >= 500) merged[lv] = vb;
  }
  return merged;
}

function computeTotalClearMs(times: Record<number, number>, highestCleared: number): number {
  if (highestCleared < TOTAL_LEVELS) return 0;
  let sum = 0;
  for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
    const ms = times[lv];
    if (!(ms >= 500)) return 0;
    sum += ms;
  }
  return sum;
}

/** 根据已解锁猫咪推算合理的最低鲜鱼花费，兼容旧缓存或手工恢复 */
function minimumSpentFor(unlocked: readonly CatId[]): number {
  let sum = 0;
  for (const id of unlocked) {
    const def = getCatDefinition(id);
    if (!def.defaultUnlocked && def.listedInShop) sum += def.price;
  }
  return sum;
}

function clampLevelSelection(level: number, highestCleared: number): number {
  const maxUnlocked = Math.min(TOTAL_LEVELS, Math.max(1, highestCleared + 1));
  return Math.max(1, Math.min(maxUnlocked, Math.floor(level || 1)));
}

function buildDefaultState(): PlayerProgressState {
  return {
    fishBalance: 0,
    totalFishEarned: 0,
    fishSpent: 0,
    bestFish: 0,
    highestLevelCleared: 0,
    currentLevel: 1,
    levelBestTimesMs: {},
    bestTotalClearMs: 0,
    endlessBestFish: 0,
    endlessBestTimeMs: 0,
    unlockedCats: [DEFAULT_CAT_ID],
    selectedCat: DEFAULT_CAT_ID,
    lastSyncSource: 'none',
  };
}

/**
 * 玩家鲜鱼钱包、10 关解锁进度、各关最快通关耗时与跨设备云存档管理器：
 * - 首帧立即从本机缓存还原（绝不阻塞首帧与 preview.markReady）；
 * - 平台身份就绪后异步拉取云端存档并安全合并（鲜鱼取大、每关最快耗时取小、已解锁猫咪取并集）；
 * - 处理并发冲突 CONFLICT 时先合并服务端 fields 再回写，绝不盲目覆盖另一台设备。
 */
export class PlayerProgression {
  private readonly bridge: PlatformBridge;
  private readonly saveAdapter: CloudSaveAdapter;
  private readonly listeners = new Set<(state: PlayerProgressState) => void>();
  private unsubState: (() => void) | null = null;
  private state: PlayerProgressState;
  private cloudSyncedOnce = false;
  private disposed = false;

  constructor(bridge: PlatformBridge) {
    this.bridge = bridge;
    this.saveAdapter = bridge.createCloudSave();
    this.saveAdapter.setDebounceMs(200);
    this.state = this.loadLocalCache();
    this.startCloudBootstrap();
  }

  getState(): PlayerProgressState {
    return {
      ...this.state,
      levelBestTimesMs: { ...this.state.levelBestTimesMs },
      unlockedCats: [...this.state.unlockedCats],
    };
  }

  subscribe(listener: (state: PlayerProgressState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // 忽略单个监听异常，避免影响持久化
      }
    }
  }

  isUnlocked(catId: CatId): boolean {
    return this.state.unlockedCats.includes(catId);
  }

  isLevelUnlocked(level: number): boolean {
    const lv = Math.floor(level);
    return lv >= 1 && lv <= Math.min(TOTAL_LEVELS, this.state.highestLevelCleared + 1);
  }

  /** 是否存在尚未解锁且当前鲜鱼余额够兑换的新猫（用于界面小红点提示） */
  hasAffordableLockedCat(shopList: readonly { id: CatId; price: number }[]): boolean {
    for (const cat of shopList) {
      if (!this.isUnlocked(cat.id) && cat.price > 0 && this.state.fishBalance >= cat.price) {
        return true;
      }
    }
    return false;
  }

  /**
   * 实时入账偷鱼吃掉的鲜鱼数（用于猫舍兑换新猫）。
   */
  recordFishEarned(delta: number, currentRunFish: number): void {
    const add = Math.max(0, Math.floor(delta));
    let changed = false;
    if (add > 0) {
      this.state.fishBalance += add;
      this.state.totalFishEarned += add;
      changed = true;
    }
    const runFish = Math.max(0, Math.floor(currentRunFish));
    if (runFish > this.state.bestFish) {
      this.state.bestFish = runFish;
      changed = true;
    }
    if (!changed) return;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(false);
  }

  /** 通关结算：推进最高已通关关数、更新本关最快耗时，立即刷盘并同步云端 */
  recordLevelCleared(level: number, currentRunFish: number, clearTimeMs: number): LevelClearRecord {
    const cleared = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level)));
    const safeMs = Math.max(500, Math.round(clearTimeMs));
    const prevBestMs = this.state.levelBestTimesMs[cleared] ?? 0;
    const isNewRecord = prevBestMs === 0 || safeMs < prevBestMs;
    const bestMs = isNewRecord ? safeMs : prevBestMs;

    this.state.levelBestTimesMs = {
      ...this.state.levelBestTimesMs,
      [cleared]: bestMs,
    };
    if (cleared > this.state.highestLevelCleared) {
      this.state.highestLevelCleared = cleared;
    }
    this.state.currentLevel = clampLevelSelection(
      cleared < TOTAL_LEVELS ? cleared + 1 : TOTAL_LEVELS,
      this.state.highestLevelCleared,
    );
    const runFish = Math.max(0, Math.floor(currentRunFish));
    if (runFish > this.state.bestFish) {
      this.state.bestFish = runFish;
    }
    this.state.bestTotalClearMs = computeTotalClearMs(
      this.state.levelBestTimesMs,
      this.state.highestLevelCleared,
    );

    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return {
      isNewRecord,
      prevBestMs,
      bestMs,
      totalClearMs: this.state.bestTotalClearMs,
    };
  }

  /** 在已解锁范围内切换准备挑战的关卡（1 .. min(10, highestLevelCleared + 1)） */
  selectLevel(level: number): number {
    const clamped = clampLevelSelection(level, this.state.highestLevelCleared);
    if (clamped !== this.state.currentLevel) {
      this.state.currentLevel = clamped;
      this.persistLocalCache();
      this.emit();
      void this.persistToSaveManager(false);
    }
    return clamped;
  }

  /** 单局翻车结算检查点：立即把本关已吃鱼数刷盘并同步云端 */
  flushRunCheckpoint(currentRunFish: number): void {
    const runFish = Math.max(0, Math.floor(currentRunFish));
    if (runFish > this.state.bestFish) {
      this.state.bestFish = runFish;
    }
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
  }

  /** 无限模式局内实时刷新最高偷鱼条数（不等待翻车，确保强退也不丢纪录） */
  recordEndlessFishProgress(currentRunFish: number): boolean {
    const runFish = Math.max(0, Math.floor(currentRunFish));
    if (runFish <= this.state.endlessBestFish) return false;
    this.state.endlessBestFish = runFish;
    if (runFish > this.state.bestFish) {
      this.state.bestFish = runFish;
    }
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(false);
    return true;
  }

  /** 无限模式结算：记录本局偷鱼条数与坚持时长，立刻刷盘并同步云端 */
  recordEndlessRunFinished(fishEaten: number, elapsedMs: number): EndlessRunRecord {
    const safeFish = Math.max(0, Math.floor(fishEaten));
    const safeMs = Math.max(0, Math.round(elapsedMs));
    const prevBestFish = this.state.endlessBestFish;
    const isNewFishRecord = safeFish > prevBestFish && safeFish > 0;
    if (safeFish > this.state.endlessBestFish) {
      this.state.endlessBestFish = safeFish;
    }
    if (safeMs > this.state.endlessBestTimeMs) {
      this.state.endlessBestTimeMs = safeMs;
    }
    if (safeFish > this.state.bestFish) {
      this.state.bestFish = safeFish;
    }
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return {
      isNewFishRecord,
      prevBestFish,
      bestFish: this.state.endlessBestFish,
      bestTimeMs: this.state.endlessBestTimeMs,
    };
  }

  /** 用当前可用鲜鱼余额兑换商店猫咪，成功后立即设为出战猫并刷盘 */
  redeemCat(catId: CatId): RedeemResult {
    if (!isShopCatId(catId)) {
      return { ok: false, reason: 'not_for_sale', catId };
    }
    if (this.isUnlocked(catId)) {
      this.selectCat(catId);
      return { ok: false, reason: 'already_unlocked', catId };
    }
    const def = getCatDefinition(catId);
    if (this.state.fishBalance < def.price) {
      return {
        ok: false,
        reason: 'insufficient_fish',
        needed: def.price - this.state.fishBalance,
        catId,
      };
    }

    this.state.fishBalance -= def.price;
    this.state.fishSpent += def.price;
    this.state.unlockedCats = Array.from(new Set([...this.state.unlockedCats, catId]));
    this.state.selectedCat = catId;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return { ok: true, catId };
  }

  /** 切换当前已解锁的出战猫咪 */
  selectCat(catId: CatId): boolean {
    if (!this.isUnlocked(catId)) return false;
    if (this.state.selectedCat === catId) return true;
    this.state.selectedCat = catId;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return true;
  }

  /** 启动后异步拉取云端存档；迟到 active 时再补拉一次并重建状态 */
  private startCloudBootstrap(): void {
    const pullCloud = async (): Promise<void> => {
      if (this.disposed || this.cloudSyncedOnce || !this.bridge.isReady()) return;
      const res = await this.saveAdapter.loadCloud(SAVE_SLOT_KEY);
      if (this.disposed) return;
      if (res.result === 'OK' && res.source === 'cloud' && res.fields) {
        this.cloudSyncedOnce = true;
        const remote = this.parseFields(res.fields);
        const merged = this.mergeStates(this.state, remote);
        const needPushBack =
          merged.totalFishEarned > remote.totalFishEarned ||
          merged.bestFish > remote.bestFish ||
          merged.endlessBestFish > remote.endlessBestFish ||
          merged.endlessBestTimeMs > remote.endlessBestTimeMs ||
          merged.highestLevelCleared > remote.highestLevelCleared ||
          merged.unlockedCats.length > remote.unlockedCats.length ||
          merged.fishSpent > remote.fishSpent ||
          serializeLevelBestTimes(merged.levelBestTimesMs) !== serializeLevelBestTimes(remote.levelBestTimesMs);
        this.state = { ...merged, lastSyncSource: 'cloud' };
        this.persistLocalCache();
        this.emit();
        if (needPushBack) {
          void this.persistToSaveManager(true, res.updatedAt);
        }
      } else if (res.result === 'SLOT_NOT_FOUND' || res.result === 'NOT_FOUND') {
        this.cloudSyncedOnce = true;
        if (
          this.state.totalFishEarned > 0 ||
          this.state.endlessBestFish > 0 ||
          this.state.highestLevelCleared > 0 ||
          this.state.unlockedCats.length > 1
        ) {
          void this.persistToSaveManager(true);
        }
      }
    };

    void this.bridge.whenReady().then(() => {
      if (this.bridge.isReady()) {
        void pullCloud();
      }
    });

    this.unsubState = this.bridge.onStateChange((next) => {
      if (next === 'active') {
        void pullCloud();
      }
    });
  }

  private toFields(state: PlayerProgressState): SaveFieldsMap {
    return {
      fish_balance: state.fishBalance,
      total_fish: state.totalFishEarned,
      fish_spent: state.fishSpent,
      best_fish: state.bestFish,
      endless_best_fish: state.endlessBestFish,
      endless_best_time_ms: state.endlessBestTimeMs,
      highest_level: state.highestLevelCleared,
      current_level: state.currentLevel,
      level_best_ms: serializeLevelBestTimes(state.levelBestTimesMs),
      unlocked_cats: state.unlockedCats.join(','),
      selected_cat: state.selectedCat,
    };
  }

  private parseFields(fields: SaveFieldsMap): PlayerProgressState {
    const unlocked = normalizeUnlocked(fields.unlocked_cats);
    const minSpent = minimumSpentFor(unlocked);
    const hasNewFishFields = fields.total_fish !== undefined || fields.fish_balance !== undefined;
    const fishSpent = hasNewFishFields
      ? Math.max(minSpent, safeInt(fields.fish_spent, minSpent))
      : Math.max(minSpent, Math.floor(safeInt(fields.points_spent, 0) / 10));
    const rawBalance = hasNewFishFields
      ? safeInt(fields.fish_balance, 0)
      : Math.floor(safeInt(fields.points_balance, 0) / 10);
    const rawTotal = hasNewFishFields
      ? safeInt(fields.total_fish, 0)
      : Math.floor(safeInt(fields.total_points, 0) / 10);
    const totalFishEarned = Math.max(rawTotal, rawBalance + fishSpent);
    const fishBalance = Math.max(0, totalFishEarned - fishSpent);
    const bestFish = hasNewFishFields
      ? safeInt(fields.best_fish, 0)
      : Math.floor(safeInt(fields.best_score, 0) / 10);
    const endlessBestFish = safeInt(fields.endless_best_fish, 0);
    const endlessBestTimeMs = safeInt(fields.endless_best_time_ms, 0);
    const highestLevelCleared = Math.min(TOTAL_LEVELS, safeInt(fields.highest_level, 0));
    const currentLevel = clampLevelSelection(
      safeInt(fields.current_level, highestLevelCleared + 1),
      highestLevelCleared,
    );
    const levelBestTimesMs = parseLevelBestTimes(fields.level_best_ms);
    const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs, highestLevelCleared);
    const rawSelected = typeof fields.selected_cat === 'string' ? fields.selected_cat : DEFAULT_CAT_ID;
    const selectedCat: CatId =
      isCatId(rawSelected) && unlocked.includes(rawSelected) ? rawSelected : DEFAULT_CAT_ID;
    return {
      fishBalance,
      totalFishEarned,
      fishSpent,
      bestFish,
      highestLevelCleared,
      currentLevel,
      levelBestTimesMs,
      bestTotalClearMs,
      endlessBestFish,
      endlessBestTimeMs,
      unlockedCats: unlocked,
      selectedCat,
      lastSyncSource: 'cloud',
    };
  }

  /** 安全合并本地与云端两份进度，保证不丢鲜鱼、不丢通关进度与最快纪录、不丢无限模式最高纪录与已解锁猫咪 */
  private mergeStates(local: PlayerProgressState, remote: PlayerProgressState): PlayerProgressState {
    const unlocked = Array.from(new Set<CatId>([DEFAULT_CAT_ID, ...local.unlockedCats, ...remote.unlockedCats]));
    const totalFishEarned = Math.max(local.totalFishEarned, remote.totalFishEarned);
    const fishSpent = Math.max(minimumSpentFor(unlocked), local.fishSpent, remote.fishSpent);
    const fishBalance = Math.max(0, totalFishEarned - fishSpent);
    const bestFish = Math.max(local.bestFish, remote.bestFish);
    const endlessBestFish = Math.max(local.endlessBestFish, remote.endlessBestFish);
    const endlessBestTimeMs = Math.max(local.endlessBestTimeMs, remote.endlessBestTimeMs);
    const highestLevelCleared = Math.min(
      TOTAL_LEVELS,
      Math.max(local.highestLevelCleared, remote.highestLevelCleared),
    );
    const currentLevel = clampLevelSelection(
      Math.max(local.currentLevel, remote.currentLevel),
      highestLevelCleared,
    );
    const levelBestTimesMs = mergeLevelBestTimes(local.levelBestTimesMs, remote.levelBestTimesMs);
    const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs, highestLevelCleared);
    const preferRemoteCat =
      remote.selectedCat !== DEFAULT_CAT_ID &&
      local.selectedCat === DEFAULT_CAT_ID &&
      local.totalFishEarned <= remote.totalFishEarned &&
      unlocked.includes(remote.selectedCat);
    const selectedCat = preferRemoteCat
      ? remote.selectedCat
      : unlocked.includes(local.selectedCat)
        ? local.selectedCat
        : unlocked.includes(remote.selectedCat)
          ? remote.selectedCat
          : DEFAULT_CAT_ID;
    return {
      fishBalance,
      totalFishEarned,
      fishSpent,
      bestFish,
      highestLevelCleared,
      currentLevel,
      levelBestTimesMs,
      bestTotalClearMs,
      endlessBestFish,
      endlessBestTimeMs,
      unlockedCats: unlocked,
      selectedCat,
      lastSyncSource: remote.lastSyncSource,
    };
  }

  private async persistToSaveManager(flushNow: boolean, ifMatchTimestamp?: number): Promise<void> {
    if (this.disposed || this.saveAdapter.disposed) return;
    try {
      const fields = this.toFields(this.state);
      const writeRes = await this.saveAdapter.setFields(fields, {
        slotKey: SAVE_SLOT_KEY,
        label: SAVE_SLOT_LABEL,
        ifMatchTimestamp,
      });
      if (this.disposed) return;

      if (writeRes.result === 'CONFLICT' && writeRes.fields) {
        const serverState = this.parseFields(writeRes.fields);
        this.state = { ...this.mergeStates(this.state, serverState), lastSyncSource: 'cloud' };
        this.persistLocalCache();
        this.emit();
        const retryRes = await this.saveAdapter.setFields(this.toFields(this.state), {
          slotKey: SAVE_SLOT_KEY,
          label: SAVE_SLOT_LABEL,
          ifMatchTimestamp: writeRes.updatedAt,
        });
        if (retryRes.result === 'OK' && retryRes.source) {
          this.state.lastSyncSource = retryRes.source;
        }
        return;
      }

      if (writeRes.result === 'OK' && writeRes.source) {
        this.state.lastSyncSource = writeRes.source;
      }
      if (flushNow) {
        const flushRes = await this.saveAdapter.flush(SAVE_SLOT_KEY);
        if (flushRes.result === 'OK' && flushRes.source) {
          this.state.lastSyncSource = flushRes.source;
        }
      }
    } catch {
      // 持久化错误不阻断游玩，本地镜像仍已保底写入
    }
  }

  private loadLocalCache(): PlayerProgressState {
    const fallback = buildDefaultState();
    try {
      const raw = window.localStorage.getItem(LOCAL_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const unlocked = normalizeUnlocked(parsed.unlockedCats);
        const minSpent = minimumSpentFor(unlocked);
        const fishSpent = Math.max(minSpent, safeInt(parsed.fishSpent, minSpent));
        const rawBalance = safeInt(parsed.fishBalance, 0);
        const totalFishEarned = Math.max(safeInt(parsed.totalFishEarned, 0), rawBalance + fishSpent);
        const fishBalance = Math.max(0, totalFishEarned - fishSpent);
        const bestFish = safeInt(parsed.bestFish, 0);
        const endlessBestFish = safeInt(parsed.endlessBestFish, 0);
        const endlessBestTimeMs = safeInt(parsed.endlessBestTimeMs, 0);
        const highestLevelCleared = Math.min(TOTAL_LEVELS, safeInt(parsed.highestLevelCleared, 0));
        const currentLevel = clampLevelSelection(
          safeInt(parsed.currentLevel, highestLevelCleared + 1),
          highestLevelCleared,
        );
        const levelBestTimesMs = parseLevelBestTimes(parsed.levelBestTimesMs);
        const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs, highestLevelCleared);
        const selectedCat: CatId =
          isCatId(parsed.selectedCat) && unlocked.includes(parsed.selectedCat)
            ? parsed.selectedCat
            : DEFAULT_CAT_ID;
        return {
          fishBalance,
          totalFishEarned,
          fishSpent,
          bestFish,
          highestLevelCleared,
          currentLevel,
          levelBestTimesMs,
          bestTotalClearMs,
          endlessBestFish,
          endlessBestTimeMs,
          unlockedCats: unlocked,
          selectedCat,
          lastSyncSource: 'local',
        };
      }

      // 兼容旧版积分缓存：按 10 分 = 1 条鱼平滑迁移，保留已解锁猫咪
      const legacyRaw = window.localStorage.getItem(LEGACY_LOCAL_CACHE_KEY);
      if (!legacyRaw) return fallback;
      const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
      const unlocked = normalizeUnlocked(legacy.unlockedCats);
      const minSpent = minimumSpentFor(unlocked);
      const fishSpent = Math.max(minSpent, Math.floor(safeInt(legacy.pointsSpent, 0) / 10));
      const rawBalance = Math.floor(safeInt(legacy.pointsBalance, 0) / 10);
      const totalFishEarned = Math.max(
        Math.floor(safeInt(legacy.totalPointsEarned, 0) / 10),
        rawBalance + fishSpent,
      );
      const fishBalance = Math.max(0, totalFishEarned - fishSpent);
      const bestFish = Math.floor(safeInt(legacy.bestScore, 0) / 10);
      const selectedCat: CatId =
        isCatId(legacy.selectedCat) && unlocked.includes(legacy.selectedCat)
          ? legacy.selectedCat
          : DEFAULT_CAT_ID;
      return {
        fishBalance,
        totalFishEarned,
        fishSpent,
        bestFish,
        highestLevelCleared: 0,
        currentLevel: 1,
        levelBestTimesMs: {},
        bestTotalClearMs: 0,
        endlessBestFish: 0,
        endlessBestTimeMs: 0,
        unlockedCats: unlocked,
        selectedCat,
        lastSyncSource: 'local',
      };
    } catch {
      return fallback;
    }
  }

  private persistLocalCache(): void {
    try {
      window.localStorage.setItem(
        LOCAL_CACHE_KEY,
        JSON.stringify({
          fishBalance: this.state.fishBalance,
          totalFishEarned: this.state.totalFishEarned,
          fishSpent: this.state.fishSpent,
          bestFish: this.state.bestFish,
          highestLevelCleared: this.state.highestLevelCleared,
          currentLevel: this.state.currentLevel,
          levelBestTimesMs: this.state.levelBestTimesMs,
          endlessBestFish: this.state.endlessBestFish,
          endlessBestTimeMs: this.state.endlessBestTimeMs,
          unlockedCats: this.state.unlockedCats,
          selectedCat: this.state.selectedCat,
        }),
      );
    } catch {
      // 忽略无痕/受限存储异常
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubState?.();
    this.unsubState = null;
    this.listeners.clear();
    if (!this.saveAdapter.disposed) {
      this.saveAdapter.dispose();
    }
  }
}
