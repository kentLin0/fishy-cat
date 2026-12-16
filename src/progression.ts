import {
  DEFAULT_CAT_ID,
  getCatDefinition,
  isShopCatId,
  normalizeCatId,
  type CatId,
} from './cats';
import { ACHIEVEMENTS } from './achievements';
import { TOTAL_LEVELS } from './levels';
import {
  ALL_SHOP_TALENT_IDS,
  createDefaultTalentLevels,
  getNextTalentCost,
  getTalentCumulativeSpent,
  MAX_SHOP_TALENT_LEVEL,
  mergeTalentLevels,
  normalizeTalentLevels,
  serializeTalentLevels,
  type ShopTalentId,
  type ShopTalentLevels,
} from './shop-talents';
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
  /** 各关结算时保住的最高鱼数，未通关的有效结算也可上榜 */
  levelBestFish: Record<number, number>;
  /** 每一关历史最快通关耗时（毫秒，key 为 1..10） */
  levelBestTimesMs: Record<number, number>;
  /** 每一关历史最高星级评价（1..3，key 为 1..10） */
  levelBestStars: Record<number, number>;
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
  /** 猫舍 4 项永久小天赋等级 (0..5) */
  talents: ShopTalentLevels;
  /** 「偷鱼养家」暖光猫窝温情回忆点亮格数 (0..10) */
  familyMemoriesCount: number;
  /** 每日菜市场特供历史最高净鱼数（key 为 YYYY-MM-DD，保留最近 14 天） */
  dailyBestFish: Record<string, number>;
  /** 最近一次存档写入/读取来源（仅 'cloud' 才算云同步成功） */
  lastSyncSource: SaveSource | 'none';
}

export interface UpgradeTalentResult {
  ok: boolean;
  reason?: 'max_level' | 'insufficient_fish';
  talentId: ShopTalentId;
  level: number;
  needed?: number;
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
const ACHIEVEMENTS_CACHE_KEY = 'fishy_hajimi_achievements_v1';
const AD_REWARD_LEDGER_KEY = 'fishy_cat_ad_reward_ledger_v1';
const MAX_AD_LEDGER_ENTRIES = 200;
const SAVE_SLOT_KEY = 'player_progress_v1';
const SAVE_SLOT_LABEL = '爱吃鱼的猫进度';

function safeInt(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

function normalizeUnlocked(raw: unknown): CatId[] {
  const set = new Set<CatId>([DEFAULT_CAT_ID]);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const id = normalizeCatId(item);
      if (id) set.add(id);
    }
  } else if (typeof raw === 'string' && raw.trim()) {
    for (const token of raw.split(',')) {
      const id = normalizeCatId(token.trim());
      if (id) set.add(id);
    }
  }
  return Array.from(set);
}

// 本机存档使用对象，云存档使用紧凑的「关号:分值」列表。未保存的关卡保持空缺。
function parseLevelRecords(raw: unknown, minimum: number, best: (a: number, b: number) => number): Record<number, number> {
  const out: Record<number, number> = {};
  const entries = typeof raw === 'string' ? raw.split(',').map(pair => pair.split(':'))
    : raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw) : [];
  for (const [key, value] of entries) {
    const level = Number(key);
    const score = safeInt(value);
    if (Number.isInteger(level) && level >= 1 && level <= TOTAL_LEVELS && score >= minimum) {
      out[level] = best(out[level] ?? score, score);
    }
  }
  return out;
}

function serializeLevelRecords(records: Record<number, number>): string {
  return Object.entries(records).map(([level, score]) => `${level}:${score}`).join(',');
}

function mergeLevelRecords(local: Record<number, number>, remote: Record<number, number>, best: (a: number, b: number) => number): Record<number, number> {
  const merged = { ...local };
  for (const [key, score] of Object.entries(remote)) {
    const level = Number(key);
    merged[level] = best(merged[level] ?? score, score);
  }
  return merged;
}

function computeTotalClearMs(times: Record<number, number>): number {
  let sum = 0;
  for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
    const ms = times[lv];
    if (!(ms >= 500)) return 0;
    sum += ms;
  }
  return sum;
}

/** 无花费记录时使用历史最低价格，不能随商店涨价追溯扣费。 */
function minimumSpentFor(unlocked: readonly CatId[], talents?: ShopTalentLevels): number {
  let sum = 0;
  for (const id of unlocked) {
    const def = getCatDefinition(id);
    if (!def.defaultUnlocked && def.listedInShop) sum += id === 'yuyuan' ? 50 : def.price;
  }
  if (talents) {
    sum += getTalentCumulativeSpent(talents);
  }
  return sum;
}

function parseDailyBestMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  const pairs: Array<[string, unknown]> =
    typeof raw === 'string'
      ? raw.split(',').map((chunk) => {
          const idx = chunk.indexOf(':');
          return idx >= 0 ? [chunk.slice(0, idx), chunk.slice(idx + 1)] : ['', ''];
        })
      : raw && typeof raw === 'object' && !Array.isArray(raw)
        ? Object.entries(raw)
        : [];
  for (const [k, v] of pairs) {
    const key = k.trim();
    const score = safeInt(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(key) && score > 0) {
      out[key] = Math.max(out[key] ?? 0, score);
    }
  }
  return trimDailyBestMap(out);
}

function trimDailyBestMap(map: Record<string, number>): Record<string, number> {
  const keys = Object.keys(map).sort();
  if (keys.length <= 14) return { ...map };
  const kept: Record<string, number> = {};
  for (const k of keys.slice(keys.length - 14)) {
    kept[k] = map[k];
  }
  return kept;
}

function serializeDailyBestMap(map: Record<string, number>): string {
  return Object.entries(trimDailyBestMap(map))
    .map(([k, v]) => `${k}:${v}`)
    .join(',');
}

function mergeDailyBestMaps(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const merged = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v > 0) {
      merged[k] = Math.max(merged[k] ?? 0, v);
    }
  }
  return trimDailyBestMap(merged);
}

function restoreSpent(
  rawSpent: unknown,
  unlocked: readonly CatId[],
  total: number,
  balance: number,
  divisor = 1,
  talents?: ShopTalentLevels,
): number {
  const recorded = safeInt(rawSpent, -1);
  if (recorded >= 0) return Math.floor(recorded / divisor);
  const inferred = total >= 0 && balance >= 0 ? total - balance : 0;
  return Math.max(minimumSpentFor(unlocked, talents), inferred);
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
    levelBestFish: {},
    levelBestTimesMs: {},
    levelBestStars: {},
    bestTotalClearMs: 0,
    endlessBestFish: 0,
    endlessBestTimeMs: 0,
    unlockedCats: [DEFAULT_CAT_ID],
    selectedCat: DEFAULT_CAT_ID,
    talents: createDefaultTalentLevels(),
    familyMemoriesCount: 0,
    dailyBestFish: {},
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
  private readonly unlockedAchievements = new Set<string>();
  private readonly adRewardLedger: string[] = [];
  private readonly adRewardSet = new Set<string>();
  private unsubState: (() => void) | null = null;
  private state: PlayerProgressState;
  private cloudSyncedOnce = false;
  private disposed = false;

  constructor(bridge: PlatformBridge) {
    this.bridge = bridge;
    this.saveAdapter = bridge.createCloudSave();
    this.saveAdapter.setDebounceMs(200);
    this.state = this.loadLocalCache();
    this.loadAchievementsCache();
    this.loadAdRewardLedger();
    this.syncAchievementRewardCats();
    this.startCloudBootstrap();
  }

  private loadAdRewardLedger(): void {
    try {
      const raw = window.localStorage.getItem(AD_REWARD_LEDGER_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item && !this.adRewardSet.has(item)) {
            this.adRewardSet.add(item);
            this.adRewardLedger.push(item);
          }
        }
      }
    } catch {
      /* 忽略本地存储读取异常 */
    }
  }

  private persistAdRewardLedger(): boolean {
    try {
      window.localStorage.setItem(AD_REWARD_LEDGER_KEY, JSON.stringify(this.adRewardLedger));
      return true;
    } catch {
      return false;
    }
  }

  hasGrantedAdReward(idempotencyKey: string): boolean {
    const key = idempotencyKey.trim();
    if (!key) return false;
    return this.adRewardSet.has(key);
  }

  /** 记录一次无数值入账的幂等奖励（如广告复活），先落盘账本防止重复回调重放。 */
  markAdRewardGranted(idempotencyKey: string): boolean {
    const key = idempotencyKey.trim();
    if (!key || this.adRewardSet.has(key)) return false;
    this.adRewardSet.add(key);
    this.adRewardLedger.push(key);
    let evicted: string | undefined;
    if (this.adRewardLedger.length > MAX_AD_LEDGER_ENTRIES) {
      evicted = this.adRewardLedger.shift();
      if (evicted) this.adRewardSet.delete(evicted);
    }
    if (!this.persistAdRewardLedger()) {
      this.adRewardLedger.pop();
      this.adRewardSet.delete(key);
      if (evicted) {
        this.adRewardLedger.unshift(evicted);
        this.adRewardSet.add(evicted);
      }
      return false;
    }
    return true;
  }

  /** 激励视频看完整后幂等发放鲜鱼：先持久化账本与进度，再触发 UI 更新与云端同步。 */
  grantAdRewardFish(idempotencyKey: string, amount: number): boolean {
    const safeAmount = safeInt(amount);
    if (safeAmount <= 0) return false;
    if (!this.markAdRewardGranted(idempotencyKey)) return false;

    const prevBalance = this.state.fishBalance;
    const prevTotal = this.state.totalFishEarned;
    this.state.fishBalance += safeAmount;
    this.state.totalFishEarned += safeAmount;
    try {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(this.buildLocalCachePayload()));
    } catch {
      this.state.fishBalance = prevBalance;
      this.state.totalFishEarned = prevTotal;
      return false;
    }
    this.emit();
    void this.persistToSaveManager(true);
    return true;
  }

  private loadAchievementsCache(): void {
    try {
      const raw = window.localStorage.getItem(ACHIEVEMENTS_CACHE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && item) this.unlockedAchievements.add(item);
        }
      }
    } catch {
      /* 忽略本地存储读取异常 */
    }
  }

  private persistAchievementsCache(): void {
    try {
      window.localStorage.setItem(ACHIEVEMENTS_CACHE_KEY, JSON.stringify([...this.unlockedAchievements]));
    } catch {
      /* 忽略本地存储写入异常 */
    }
  }

  private syncAchievementRewardCats(): boolean {
    const allUnlocked = ACHIEVEMENTS.every((item) => this.unlockedAchievements.has(item.id));
    if (!allUnlocked || this.state.unlockedCats.includes('yunduo')) return false;
    this.state.unlockedCats = Array.from(new Set([...this.state.unlockedCats, 'yunduo']));
    this.persistLocalCache();
    void this.persistToSaveManager(true);
    return true;
  }

  hasAchievement(id: string): boolean {
    return this.unlockedAchievements.has(id);
  }

  getUnlockedAchievements(): string[] {
    return [...this.unlockedAchievements];
  }

  mergeUnlockedAchievements(ids: readonly string[]): boolean {
    let changed = false;
    for (const id of ids) {
      if (id && !this.unlockedAchievements.has(id)) {
        this.unlockedAchievements.add(id);
        changed = true;
      }
    }
    const rewardAdded = this.syncAchievementRewardCats();
    if (!changed && !rewardAdded) return false;
    if (changed) this.persistAchievementsCache();
    this.emit();
    return true;
  }

  unlockAchievement(id: string): boolean {
    if (!id || this.unlockedAchievements.has(id)) return false;
    this.unlockedAchievements.add(id);
    this.persistAchievementsCache();
    this.syncAchievementRewardCats();
    this.emit();
    return true;
  }

  /** 一趟多鱼连送赏金：仅奖励猫舍钱包鲜鱼，不改动关卡最高分与排名公平性 */
  recordBonusWalletFish(bonus: number): void {
    const safeBonus = safeInt(bonus);
    if (safeBonus <= 0) return;
    this.state.fishBalance += safeBonus;
    this.state.totalFishEarned += safeBonus;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(false);
  }

  getState(): PlayerProgressState {
    return {
      ...this.state,
      levelBestFish: { ...this.state.levelBestFish },
      levelBestTimesMs: { ...this.state.levelBestTimesMs },
      levelBestStars: { ...this.state.levelBestStars },
      unlockedCats: [...this.state.unlockedCats],
      talents: { ...this.state.talents },
      dailyBestFish: { ...this.state.dailyBestFish },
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

  /** 钱包按本次入账增量累加，单局纪录按该局累计鱼数取高。 */
  recordSettledFish(delta: number, currentRunFish: number, stage: number | 'endless'): void {
    const earned = safeInt(delta);
    if (!earned) return;
    this.state.fishBalance += earned;
    this.state.totalFishEarned += earned;
    const fish = safeInt(currentRunFish);
    this.state.bestFish = Math.max(this.state.bestFish, fish);
    if (stage === 'endless') {
      this.state.endlessBestFish = Math.max(this.state.endlessBestFish, fish);
    } else {
      this.state.levelBestFish[stage] = Math.max(this.state.levelBestFish[stage] ?? 0, fish);
    }
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(false);
  }

  /** 通关结算：推进最高已通关关数、更新本关最快耗时与最高星级，立即刷盘并同步云端 */
  recordLevelCleared(
    level: number,
    currentRunFish: number,
    clearTimeMs: number,
    stars = 1,
  ): LevelClearRecord {
    const cleared = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level)));
    const safeMs = Math.max(500, Math.round(clearTimeMs));
    const prevBestMs = this.state.levelBestTimesMs[cleared] ?? 0;
    const isNewRecord = prevBestMs === 0 || safeMs < prevBestMs;
    const bestMs = isNewRecord ? safeMs : prevBestMs;

    this.state.levelBestTimesMs = {
      ...this.state.levelBestTimesMs,
      [cleared]: bestMs,
    };
    const clampedStars = Math.max(1, Math.min(3, Math.round(stars || 1)));
    const prevStars = this.state.levelBestStars[cleared] ?? 0;
    if (clampedStars > prevStars) {
      this.state.levelBestStars = {
        ...this.state.levelBestStars,
        [cleared]: clampedStars,
      };
    }
    // 只要通关（>= 1★）即推进解锁下一关，同时保留各关最高星级与老存档不倒退。
    if (cleared > this.state.highestLevelCleared) {
      this.state.highestLevelCleared = cleared;
    }
    if (cleared > this.state.familyMemoriesCount) {
      this.state.familyMemoriesCount = Math.min(TOTAL_LEVELS, cleared);
    }
    const nextTarget =
      cleared < TOTAL_LEVELS && this.state.highestLevelCleared >= cleared ? cleared + 1 : cleared;
    this.state.currentLevel = clampLevelSelection(
      nextTarget,
      this.state.highestLevelCleared,
    );
    const runFish = Math.max(0, Math.floor(currentRunFish));
    if (runFish > this.state.bestFish) {
      this.state.bestFish = runFish;
    }
    this.state.bestTotalClearMs = computeTotalClearMs(this.state.levelBestTimesMs);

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
    if (def.unlockByAllAchievements) {
      return { ok: false, reason: 'not_for_sale', catId };
    }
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

  /** 消耗鲜鱼升级猫舍 4 项永久小天赋 */
  upgradeTalent(talentId: ShopTalentId): UpgradeTalentResult {
    const current = this.state.talents[talentId] ?? 0;
    const cost = getNextTalentCost(current);
    if (cost === null || current >= MAX_SHOP_TALENT_LEVEL) {
      return { ok: false, reason: 'max_level', talentId, level: current };
    }
    if (this.state.fishBalance < cost) {
      return {
        ok: false,
        reason: 'insufficient_fish',
        talentId,
        level: current,
        needed: cost - this.state.fishBalance,
      };
    }
    const nextLevel = current + 1;
    this.state.fishBalance -= cost;
    this.state.fishSpent += cost;
    this.state.talents = {
      ...this.state.talents,
      [talentId]: nextLevel,
    };
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return { ok: true, talentId, level: nextLevel };
  }

  /** 原子扣减鲜鱼余额（如开局大吉盲盒花 5 条鱼抽 3 张临时能力卡） */
  spendFish(amount: number): boolean {
    const cost = safeInt(amount);
    if (cost <= 0) return false;
    if (this.state.fishBalance < cost) return false;
    this.state.fishBalance -= cost;
    this.state.fishSpent += cost;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(true);
    return true;
  }

  /** 解锁「偷鱼养家」暖光猫窝回忆（例如第 1 关首次存鱼立即解锁 1/10），仅首次推进返回 true */
  unlockFamilyMemory(step: number): boolean {
    const target = Math.max(0, Math.min(TOTAL_LEVELS, Math.floor(step)));
    if (target <= this.state.familyMemoriesCount) return false;
    this.state.familyMemoriesCount = target;
    this.persistLocalCache();
    this.emit();
    void this.persistToSaveManager(false);
    return true;
  }

  /** 记录每日菜市场特供单局成绩（按 YYYY-MM-DD 保存最高净鱼数） */
  recordDailySpecialRun(dateKey: string, runFish: number): { isNewRecord: boolean; bestFish: number } {
    const safeFish = Math.max(0, Math.floor(runFish));
    const prev = this.state.dailyBestFish[dateKey] ?? 0;
    const isNewRecord = safeFish > prev && safeFish > 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && safeFish > prev) {
      this.state.dailyBestFish = trimDailyBestMap({
        ...this.state.dailyBestFish,
        [dateKey]: safeFish,
      });
      this.persistLocalCache();
      this.emit();
      void this.persistToSaveManager(true);
    }
    return {
      isNewRecord,
      bestFish: this.state.dailyBestFish[dateKey] ?? Math.max(prev, safeFish),
    };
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
          merged.familyMemoriesCount > remote.familyMemoriesCount ||
          serializeTalentLevels(merged.talents) !== serializeTalentLevels(remote.talents) ||
          serializeDailyBestMap(merged.dailyBestFish) !== serializeDailyBestMap(remote.dailyBestFish) ||
          serializeLevelRecords(merged.levelBestFish) !== serializeLevelRecords(remote.levelBestFish) ||
          serializeLevelRecords(merged.levelBestTimesMs) !== serializeLevelRecords(remote.levelBestTimesMs) ||
          serializeLevelRecords(merged.levelBestStars) !== serializeLevelRecords(remote.levelBestStars);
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
          this.state.familyMemoriesCount > 0 ||
          this.state.unlockedCats.length > 1 ||
          ALL_SHOP_TALENT_IDS.some((id) => this.state.talents[id] > 0)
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
      level_best_fish: serializeLevelRecords(state.levelBestFish),
      level_best_ms: serializeLevelRecords(state.levelBestTimesMs),
      level_best_stars: serializeLevelRecords(state.levelBestStars),
      unlocked_cats: state.unlockedCats.join(','),
      selected_cat: state.selectedCat,
      talent_levels: serializeTalentLevels(state.talents),
      family_memories: state.familyMemoriesCount,
      daily_best_fish: serializeDailyBestMap(state.dailyBestFish),
    };
  }

  private parseFields(fields: SaveFieldsMap): PlayerProgressState {
    const unlocked = normalizeUnlocked(fields.unlocked_cats);
    const talents = normalizeTalentLevels(fields.talent_levels);
    const hasNewFishFields = fields.total_fish !== undefined || fields.fish_balance !== undefined;
    const rawBalance = hasNewFishFields
      ? safeInt(fields.fish_balance, 0)
      : Math.floor(safeInt(fields.points_balance, 0) / 10);
    const rawTotal = hasNewFishFields
      ? safeInt(fields.total_fish, 0)
      : Math.floor(safeInt(fields.total_points, 0) / 10);
    const fishSpent = hasNewFishFields
      ? restoreSpent(fields.fish_spent, unlocked, safeInt(fields.total_fish, -1), safeInt(fields.fish_balance, -1), 1, talents)
      : restoreSpent(fields.points_spent, unlocked,
        Math.floor(safeInt(fields.total_points, -10) / 10), Math.floor(safeInt(fields.points_balance, -10) / 10), 10, talents);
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
    const familyMemoriesCount = Math.min(
      TOTAL_LEVELS,
      Math.max(highestLevelCleared, safeInt(fields.family_memories, 0)),
    );
    const dailyBestFish = parseDailyBestMap(fields.daily_best_fish);
    const levelBestTimesMs = parseLevelRecords(fields.level_best_ms, 500, Math.min);
    const rawStars = parseLevelRecords(fields.level_best_stars, 1, Math.max);
    const levelBestStars: Record<number, number> = {};
    for (const [k, v] of Object.entries(rawStars)) {
      levelBestStars[Number(k)] = Math.max(1, Math.min(3, v));
    }
    const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs);
    const normalizedSelected = normalizeCatId(fields.selected_cat);
    const selectedCat: CatId =
      normalizedSelected && unlocked.includes(normalizedSelected) ? normalizedSelected : DEFAULT_CAT_ID;
    return {
      fishBalance,
      totalFishEarned,
      fishSpent,
      bestFish,
      highestLevelCleared,
      currentLevel,
      levelBestFish: parseLevelRecords(fields.level_best_fish, 1, Math.max),
      levelBestTimesMs,
      levelBestStars,
      bestTotalClearMs,
      endlessBestFish,
      endlessBestTimeMs,
      unlockedCats: unlocked,
      selectedCat,
      talents,
      familyMemoriesCount,
      dailyBestFish,
      lastSyncSource: 'cloud',
    };
  }

  /** 安全合并本地与云端两份进度，保证不丢鲜鱼、不丢通关进度与最快纪录、不丢无限模式最高纪录与已解锁猫咪 */
  private mergeStates(local: PlayerProgressState, remote: PlayerProgressState): PlayerProgressState {
    const unlocked = Array.from(new Set<CatId>([DEFAULT_CAT_ID, ...local.unlockedCats, ...remote.unlockedCats]));
    const talents = mergeTalentLevels(local.talents, remote.talents);
    const totalFishEarned = Math.max(local.totalFishEarned, remote.totalFishEarned);
    // 两端各自解锁不同的猫或升级不同天赋时，补足历史最低花费，但不超过两端记录的花费之和。
    const hasLocalOnly =
      local.unlockedCats.some(id => !remote.unlockedCats.includes(id)) ||
      ALL_SHOP_TALENT_IDS.some(id => local.talents[id] > remote.talents[id]);
    const hasRemoteOnly =
      remote.unlockedCats.some(id => !local.unlockedCats.includes(id)) ||
      ALL_SHOP_TALENT_IDS.some(id => remote.talents[id] > local.talents[id]);
    const unionMinimum = hasLocalOnly && hasRemoteOnly
      ? Math.min(minimumSpentFor(unlocked, talents), local.fishSpent + remote.fishSpent)
      : 0;
    const fishSpent = Math.max(unionMinimum, local.fishSpent, remote.fishSpent);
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
    const levelBestTimesMs = mergeLevelRecords(local.levelBestTimesMs, remote.levelBestTimesMs, Math.min);
    const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs);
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
      levelBestFish: mergeLevelRecords(local.levelBestFish, remote.levelBestFish, Math.max),
      levelBestTimesMs,
      levelBestStars: mergeLevelRecords(local.levelBestStars, remote.levelBestStars, Math.max),
      bestTotalClearMs,
      endlessBestFish,
      endlessBestTimeMs,
      unlockedCats: unlocked,
      selectedCat,
      talents,
      familyMemoriesCount: Math.min(
        TOTAL_LEVELS,
        Math.max(highestLevelCleared, local.familyMemoriesCount, remote.familyMemoriesCount),
      ),
      dailyBestFish: mergeDailyBestMaps(local.dailyBestFish, remote.dailyBestFish),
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
        const talents = normalizeTalentLevels(parsed.talents);
        const rawBalance = safeInt(parsed.fishBalance, 0);
        const rawTotal = safeInt(parsed.totalFishEarned, 0);
        const fishSpent = restoreSpent(parsed.fishSpent, unlocked,
          safeInt(parsed.totalFishEarned, -1), safeInt(parsed.fishBalance, -1), 1, talents);
        const totalFishEarned = Math.max(rawTotal, rawBalance + fishSpent);
        const fishBalance = Math.max(0, totalFishEarned - fishSpent);
        const bestFish = safeInt(parsed.bestFish, 0);
        const endlessBestFish = safeInt(parsed.endlessBestFish, 0);
        const endlessBestTimeMs = safeInt(parsed.endlessBestTimeMs, 0);
        const highestLevelCleared = Math.min(TOTAL_LEVELS, safeInt(parsed.highestLevelCleared, 0));
        const currentLevel = clampLevelSelection(
          safeInt(parsed.currentLevel, highestLevelCleared + 1),
          highestLevelCleared,
        );
        const levelBestTimesMs = parseLevelRecords(parsed.levelBestTimesMs, 500, Math.min);
        const rawStars = parseLevelRecords(parsed.levelBestStars, 1, Math.max);
        const levelBestStars: Record<number, number> = {};
        for (const [k, v] of Object.entries(rawStars)) {
          levelBestStars[Number(k)] = Math.max(1, Math.min(3, v));
        }
        const bestTotalClearMs = computeTotalClearMs(levelBestTimesMs);
        const normalizedSelected = normalizeCatId(parsed.selectedCat);
        const selectedCat: CatId =
          normalizedSelected && unlocked.includes(normalizedSelected)
            ? normalizedSelected
            : DEFAULT_CAT_ID;
        return {
          fishBalance,
          totalFishEarned,
          fishSpent,
          bestFish,
          highestLevelCleared,
          currentLevel,
          levelBestFish: parseLevelRecords(parsed.levelBestFish, 1, Math.max),
          levelBestTimesMs,
          levelBestStars,
          bestTotalClearMs,
          endlessBestFish,
          endlessBestTimeMs,
          unlockedCats: unlocked,
          selectedCat,
          talents,
          familyMemoriesCount: Math.min(
            TOTAL_LEVELS,
            Math.max(highestLevelCleared, safeInt(parsed.familyMemoriesCount, 0)),
          ),
          dailyBestFish: parseDailyBestMap(parsed.dailyBestFish),
          lastSyncSource: 'local',
        };
      }

      // 兼容旧版积分缓存：按 10 分 = 1 条鱼平滑迁移，保留已解锁猫咪
      const legacyRaw = window.localStorage.getItem(LEGACY_LOCAL_CACHE_KEY);
      if (!legacyRaw) return fallback;
      const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
      const unlocked = normalizeUnlocked(legacy.unlockedCats);
      const rawBalance = Math.floor(safeInt(legacy.pointsBalance, 0) / 10);
      const rawTotal = Math.floor(safeInt(legacy.totalPointsEarned, 0) / 10);
      const fishSpent = restoreSpent(legacy.pointsSpent, unlocked,
        Math.floor(safeInt(legacy.totalPointsEarned, -10) / 10),
        Math.floor(safeInt(legacy.pointsBalance, -10) / 10), 10);
      const totalFishEarned = Math.max(rawTotal, rawBalance + fishSpent);
      const fishBalance = Math.max(0, totalFishEarned - fishSpent);
      const bestFish = Math.floor(safeInt(legacy.bestScore, 0) / 10);
      const normalizedLegacySelected = normalizeCatId(legacy.selectedCat);
      const selectedCat: CatId =
        normalizedLegacySelected && unlocked.includes(normalizedLegacySelected)
          ? normalizedLegacySelected
          : DEFAULT_CAT_ID;
      return {
        fishBalance,
        totalFishEarned,
        fishSpent,
        bestFish,
        highestLevelCleared: 0,
        currentLevel: 1,
        levelBestFish: {},
        levelBestTimesMs: {},
        levelBestStars: {},
        bestTotalClearMs: 0,
        endlessBestFish: 0,
        endlessBestTimeMs: 0,
        unlockedCats: unlocked,
        selectedCat,
        talents: createDefaultTalentLevels(),
        familyMemoriesCount: 0,
        dailyBestFish: {},
        lastSyncSource: 'local',
      };
    } catch {
      return fallback;
    }
  }

  private buildLocalCachePayload(): Record<string, unknown> {
    return {
      fishBalance: this.state.fishBalance,
      totalFishEarned: this.state.totalFishEarned,
      fishSpent: this.state.fishSpent,
      bestFish: this.state.bestFish,
      highestLevelCleared: this.state.highestLevelCleared,
      currentLevel: this.state.currentLevel,
      levelBestFish: this.state.levelBestFish,
      levelBestTimesMs: this.state.levelBestTimesMs,
      levelBestStars: this.state.levelBestStars,
      endlessBestFish: this.state.endlessBestFish,
      endlessBestTimeMs: this.state.endlessBestTimeMs,
      unlockedCats: this.state.unlockedCats,
      selectedCat: this.state.selectedCat,
      talents: this.state.talents,
      familyMemoriesCount: this.state.familyMemoriesCount,
      dailyBestFish: this.state.dailyBestFish,
    };
  }

  private persistLocalCache(): void {
    try {
      window.localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(this.buildLocalCachePayload()));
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
