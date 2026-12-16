/**
 * 「每日菜市场特供（Daily Seed）」：
 * - 用 YYYY-MM-DD 生成确定性种子与 PRNG，保证同一天所有玩家面对同一份摊位顺序；
 * - 按星期一到星期日轮换 7 套主题特供词条，直接复用现有 stage-mechanics 机制开关。
 */

export interface DailySpecialTheme {
  readonly id: string;
  readonly weekday: number; // 0=周日 .. 6=周六
  readonly badge: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly subtitleZh: string;
  readonly subtitleEn: string;
  readonly goldenFishBonusChance: number;
  readonly twinPatrolAlways: boolean;
  readonly catnipSpacingMul: number;
  readonly catnipStartBonusSec: number;
  readonly immediateBoss: boolean;
  readonly baseSpeedMul: number;
  readonly highFreqClothesline: boolean;
  readonly extraProduceStalls: boolean;
  readonly startingBonusFishSlots: number;
}

export interface DailySpecialConfig {
  readonly dateKey: string;
  readonly seed: number;
  readonly theme: DailySpecialTheme;
}

const DAILY_THEMES: readonly DailySpecialTheme[] = [
  {
    weekday: 0, // 周日
    id: 'electric_alley',
    badge: 'bolt',
    nameZh: '极速电光巷',
    nameEn: 'Turbo Electric Alley',
    subtitleZh: '全员基础极速 ×1.32 + 高频跨街晾衣绳，体验极限甩尾逃生！',
    subtitleEn: '1.32x ground speed + high-frequency cross-street clotheslines!',
    goldenFishBonusChance: 0.08,
    twinPatrolAlways: false,
    catnipSpacingMul: 0.85,
    catnipStartBonusSec: 0,
    immediateBoss: false,
    baseSpeedMul: 1.32,
    highFreqClothesline: true,
    extraProduceStalls: false,
    startingBonusFishSlots: 0,
  },
  {
    weekday: 1, // 周一
    id: 'golden_promo',
    badge: 'goldfish',
    nameZh: '金鱼大促销',
    nameEn: 'Golden Fish Sale',
    subtitleZh: '全街双倍大金鱼概率暴涨（+35%），但双人窄道巡逻全程开启！',
    subtitleEn: '+35% Double-Golden Fish stalls, with twin patrols active from start!',
    goldenFishBonusChance: 0.35,
    twinPatrolAlways: true,
    catnipSpacingMul: 1.0,
    catnipStartBonusSec: 0,
    immediateBoss: false,
    baseSpeedMul: 1.05,
    highFreqClothesline: false,
    extraProduceStalls: false,
    startingBonusFishSlots: 0,
  },
  {
    weekday: 2, // 周二
    id: 'big_belly_market',
    badge: 'bowl',
    nameZh: '大胃王早市',
    nameEn: 'Bottomless Market',
    subtitleZh: '开局临时嘴容量 +1 且每趟连送必爆厚赏金，勇者贪满一口上墙！',
    subtitleEn: '+1 mouth capacity from start—go for huge multi-fish hauls!',
    goldenFishBonusChance: 0.12,
    twinPatrolAlways: false,
    catnipSpacingMul: 1.0,
    catnipStartBonusSec: 0,
    immediateBoss: false,
    baseSpeedMul: 1.08,
    highFreqClothesline: false,
    extraProduceStalls: false,
    startingBonusFishSlots: 1,
  },
  {
    weekday: 3, // 周三
    id: 'catnip_carnival',
    badge: 'leaf',
    nameZh: '薄荷狂欢日',
    nameEn: 'Catnip Carnival',
    subtitleZh: '高密度刷新猫薄荷（2.2 倍频），撞飞摊贩疯狂叠分爆鱼！',
    subtitleEn: '2.2x Catnip spawn frenzy—bash stalls all down the street!',
    goldenFishBonusChance: 0.05,
    twinPatrolAlways: false,
    catnipSpacingMul: 0.45,
    catnipStartBonusSec: 3.5,
    immediateBoss: false,
    baseSpeedMul: 1.04,
    highFreqClothesline: false,
    extraProduceStalls: false,
    startingBonusFishSlots: 0,
  },
  {
    weekday: 4, // 周四
    id: 'citrus_dojo',
    badge: 'orange',
    nameZh: '果蔬暗器街',
    nameEn: 'Produce Barrage',
    subtitleZh: '果蔬反制弹道威力强化、鱼贩更早抛网，上演滚橙互轰大战！',
    subtitleEn: 'Boosted citrus counters against early net-casting fishmongers!',
    goldenFishBonusChance: 0.1,
    twinPatrolAlways: false,
    catnipSpacingMul: 0.9,
    catnipStartBonusSec: 0,
    immediateBoss: false,
    baseSpeedMul: 1.1,
    highFreqClothesline: false,
    extraProduceStalls: true,
    startingBonusFishSlots: 0,
  },
  {
    weekday: 5, // 周五
    id: 'boss_sweep',
    badge: 'anger',
    nameZh: '总管大扫荡',
    nameEn: 'Boss Full Sweep',
    subtitleZh: '开局第 1 秒鱼市总管直接入场贴脸追击，硬核玩家的荣耀试炼！',
    subtitleEn: 'The Market Boss enters from second 1! Pure high-stakes chase.',
    goldenFishBonusChance: 0.2,
    twinPatrolAlways: false,
    catnipSpacingMul: 0.8,
    catnipStartBonusSec: 0,
    immediateBoss: true,
    baseSpeedMul: 1.12,
    highFreqClothesline: true,
    extraProduceStalls: false,
    startingBonusFishSlots: 0,
  },
  {
    weekday: 6, // 周六
    id: 'weekend_fever',
    badge: 'lantern',
    nameZh: '周末夜市狂潮',
    nameEn: 'Night Market Madness',
    subtitleZh: '全要素早解锁 + 双倍金鱼与双倍猫薄荷同开，爽度拉满的周末盛宴！',
    subtitleEn: 'All mechanics unlocked early with extra golden fish & catnip!',
    goldenFishBonusChance: 0.22,
    twinPatrolAlways: true,
    catnipSpacingMul: 0.65,
    catnipStartBonusSec: 2.0,
    immediateBoss: false,
    baseSpeedMul: 1.16,
    highFreqClothesline: true,
    extraProduceStalls: false,
    startingBonusFishSlots: 0,
  },
] as const;

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function hashDateKeyToSeed(dateKey: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h || 0x9e3779b9) >>> 0;
}

export function createSeededRng(seed: number): () => number {
  let state = (seed >>> 0) || 0x12345678;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseWeekdayFromKey(dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return new Date().getDay();
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(dt.getTime()) ? new Date().getDay() : dt.getDay();
}

export function resolveDailySpecialConfig(dateInput?: Date | string): DailySpecialConfig {
  const dateKey =
    typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())
      ? dateInput.trim()
      : getLocalDateKey(dateInput instanceof Date ? dateInput : new Date());
  const weekday = parseWeekdayFromKey(dateKey);
  const theme = DAILY_THEMES.find((t) => t.weekday === weekday) ?? DAILY_THEMES[0];
  return {
    dateKey,
    seed: hashDateKeyToSeed(`daily_${dateKey}`),
    theme,
  };
}

export function getAllDailyThemes(): readonly DailySpecialTheme[] {
  return DAILY_THEMES;
}
