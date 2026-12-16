import type { StallKind } from './types';
import type { UiGlyphKind } from './ui/hud-art';

export const TOTAL_LEVELS = 10;
export const STAGE_TIME_LIMIT_SEC = 60;

export interface LevelStarRules {
  /** 是否教学关通关直接满 3★（仅第 1 关） */
  tutorialAutoThreeStars?: boolean;
  /** ★2 允许丢鱼上限（面包挡刀与单纯被晕不计；掉鱼/金鱼每次计 1） */
  maxFishLost: number;
  /** ★3 限时关剩余时间下限（秒）；不限时/Boss 关为 0 */
  minRemainingSec: number;
  /** ★3 不限时/Boss 关用时上限（秒）；限时关为 0 */
  maxClearTimeSec: number;
}

export interface LevelStarEvalResult {
  stars: 1 | 2 | 3;
  criteria: [boolean, boolean, boolean]; // [★1通关, ★2丢鱼达标, ★3时间达标]
  allThree: boolean;
  fishLostCount: number;
  maxFishLost: number;
  timeRemainingSec: number;
  minRemainingSec: number;
  clearTimeMs: number;
  maxClearTimeSec: number;
  tutorialAutoThreeStars: boolean;
}

export interface LevelConfig {
  /** 关卡编号（1..10） */
  level: number;
  /** 关卡名称 */
  name: string;
  /** 卡片一句话简介 */
  subtitle: string;
  /** 关卡卡片特色标签 */
  featureTag: string;
  /** 卡片主题图标 */
  icon: UiGlyphKind;
  /** 本关需从墙头送回的鱼数 */
  targetFish: number;
  /** 本关限时（秒）；0 表示无限模式 */
  timeLimitSec: number;
  /** 开局前是否播放 3-2-1 倒计时 */
  hasStartCountdown: boolean;
  /** 是否启用第一关手把手交互式实操引导 */
  isTutorial: boolean;
  /** 地面巡航速度（m/s） */
  baseSpeed: number;
  /** 商贩基础追击速度（m/s） */
  vendorBaseSpeed: number;
  /** 摊位间距（m） */
  stallSpacing: number;
  /** 路中巡逻行人数量（0 表示无路人干扰） */
  patrolCount: number;
  /** 路人横向移动倍率（高关卡路人更活跃） */
  patrolSpeedScale: number;
  /** 是否启用双人错位窄道巡逻 */
  doublePatrolLane: boolean;
  /** 鱼摊提示缩放（保留关卡节奏配置字段） */
  baitRingScale: number;
  /** 是否每隔数个鱼摊刷出「双倍大金鱼」（送回时计 2 条鱼） */
  hasGoldenFish: boolean;
  /** 通关后是否触发终章结局动画视频（仅第 10 关） */
  hasEndingVideo: boolean;
  /** 是否为第 10 关终极 Boss 决战（不限时、偷鱼送回扣总管 10 血条过关，果蔬仅击退硬直） */
  isBossLevel?: boolean;
  /** 终极 Boss 血条上限 */
  bossMaxHp?: number;
  /** 14 个循环摊位的品类编排（索引 0 固定在左侧最近位置） */
  stallPattern: readonly StallKind[];
  /** 三星评定阈值配置 */
  starRules: LevelStarRules;
}

/** 第 1 关：连续两摊在左右两侧，随后引入面包与干扰摊 */
const TUTORIAL_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fish', 'bakery', 'fruit', 'fish', 'veggie', 'fish',
  'bakery', 'fish', 'fruit', 'fish', 'veggie', 'fish', 'fish',
];

/** 第 2 关：以鱼摊为主，穿插少量水果错摊 */
const EASY_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'fish', 'fruit', 'fish', 'veggie',
  'fish', 'fish', 'fruit', 'fish', 'bakery', 'fish', 'fish',
];

/** 第 3～4 关：八鱼六杂过渡混排，四类摊位齐全同时避免前中期长段断鱼卡手 */
const EARLY_MID_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'veggie', 'fish', 'bakery', 'fish',
  'fish', 'fruit', 'fish', 'veggie', 'fish', 'bakery', 'fish',
];

/** 第 5～7 关：半数鱼摊穿插多品干扰，兼顾辨摊与连偷手感 */
const CHALLENGING_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'veggie', 'fish', 'bakery', 'fish', 'fish',
  'fruit', 'veggie', 'fish', 'bakery', 'fish', 'fruit', 'fish',
];

/** 第 8～9 关：闹市高密混排（7/14 鱼摊），配合双倍大金鱼冲刺 */
const MASTER_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'veggie', 'bakery', 'fish', 'fish', 'fruit',
  'fish', 'veggie', 'bakery', 'fish', 'fruit', 'fish', 'fish',
];

/** 第 10 关终极 Boss 战：偷鱼送回扣血为主，配合水果蔬菜击退总管与面包护身 */
const BOSS_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'veggie', 'bakery', 'fish', 'fruit',
  'fish', 'veggie', 'fish', 'bakery', 'fruit', 'fish', 'veggie',
];

export const ALL_LEVELS: readonly LevelConfig[] = [
  {
    level: 1,
    name: '新手偷鱼课',
    subtitle: '偷到鱼可以上墙，也可以再偷一摊。踩中末拍 ↓，把嘴里的鱼送回家。',
    featureTag: `连偷教学 · ${STAGE_TIME_LIMIT_SEC} 秒`,
    icon: 'paw',
    targetFish: 1,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: false,
    isTutorial: true,
    baseSpeed: 10.6,
    vendorBaseSpeed: 13.2,
    stallSpacing: 16.5,
    patrolCount: 0,
    patrolSpeedScale: 1,
    doublePatrolLane: false,
    baitRingScale: 1.08,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: TUTORIAL_STALL_PATTERN,
    starRules: { tutorialAutoThreeStars: true, maxFishLost: 0, minRemainingSec: 0, maxClearTimeSec: 0 },
  },
  {
    level: 2,
    name: '街巷初探',
    subtitle: '认准菱形鱼牌连偷，追兵太近时用滚橙拉开距离再上墙。',
    featureTag: '滚橙脱身 · 面包护身',
    icon: 'orange',
    targetFish: 4,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 11.8,
    vendorBaseSpeed: 13.9,
    stallSpacing: 16.0,
    patrolCount: 2,
    patrolSpeedScale: 0.9,
    doublePatrolLane: false,
    baitRingScale: 1.0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: EASY_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 40, maxClearTimeSec: 0 },
  },
  {
    level: 3,
    name: '早市抢鱼',
    subtitle: '拾取街头发光猫薄荷可 4 秒狂奔撞飞追兵，掠过鱼摊直接顺走鲜鱼！',
    featureTag: '猫薄荷狂奔 · 四摊混排',
    icon: 'fish',
    targetFish: 5,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 12.4,
    vendorBaseSpeed: 14.5,
    stallSpacing: 15.5,
    patrolCount: 3,
    patrolSpeedScale: 1.0,
    doublePatrolLane: false,
    baitRingScale: 1.0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: EARLY_MID_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 34, maxClearTimeSec: 0 },
  },
  {
    level: 4,
    name: '商贩暴走',
    subtitle: '双人窄道前会刷出猫薄荷花盆助你破局撞飞阿姨，也能趁隙上墙送鱼。',
    featureTag: '暴走追兵 · 薄荷破窄道',
    icon: 'bolt',
    targetFish: 6,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 12.9,
    vendorBaseSpeed: 15.1,
    stallSpacing: 15.2,
    patrolCount: 3,
    patrolSpeedScale: 1.18,
    doublePatrolLane: true,
    baitRingScale: 0.96,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: EARLY_MID_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 33, maxClearTimeSec: 0 },
  },
  {
    level: 5,
    name: '墙头惊魂',
    subtitle: '踩准 ↑ 越过横栏，末拍 ↓ 送鱼；窄道前善用猫薄荷无伤冲刺，金鱼算两条。',
    featureTag: '白墙障碍 · 双倍大金鱼',
    icon: 'barrier',
    targetFish: 7,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.2,
    vendorBaseSpeed: 15.4,
    stallSpacing: 15.0,
    patrolCount: 3,
    patrolSpeedScale: 1.2,
    doublePatrolLane: true,
    baitRingScale: 0.95,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 31, maxClearTimeSec: 0 },
  },
  {
    level: 6,
    name: '窄巷突围',
    subtitle: '墙头新开跨街晾衣绳！踩准跨绳音符飞渡对侧围墙，清除电弧并抖落小鱼干。',
    featureTag: '跨街晾衣绳 · 紧凑摊位',
    icon: 'houses',
    targetFish: 8,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.4,
    vendorBaseSpeed: 15.6,
    stallSpacing: 14.8,
    patrolCount: 3,
    patrolSpeedScale: 1.26,
    doublePatrolLane: true,
    baitRingScale: 0.9,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 30, maxClearTimeSec: 0 },
  },
  {
    level: 7,
    name: '集市急行',
    subtitle: '第 7 关起鱼贩会高抛撒红圈大网！看清空中抛网弧线并绕开，或踩果蔬反制打断！',
    featureTag: '鱼贩高抛撒网 · 晾衣绳跨街',
    icon: 'eyes',
    targetFish: 9,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.7,
    vendorBaseSpeed: 15.9,
    stallSpacing: 14.5,
    patrolCount: 3,
    patrolSpeedScale: 1.32,
    doublePatrolLane: true,
    baitRingScale: 0.82,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 28, maxClearTimeSec: 0 },
  },
  {
    level: 8,
    name: '电光穿梭',
    subtitle: '高空晾衣绳中段垂下醒目大床单，踏绳跨街时记得踩准金色 ↑ 凌空翻越！',
    featureTag: '绳上跃床单 · 高频墙障',
    icon: 'storm',
    targetFish: 10,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 14.0,
    vendorBaseSpeed: 16.2,
    stallSpacing: 14.2,
    patrolCount: 3,
    patrolSpeedScale: 1.36,
    doublePatrolLane: true,
    baitRingScale: 0.8,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: MASTER_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 26, maxClearTimeSec: 0 },
  },
  {
    level: 9,
    name: '满街追兵',
    subtitle: '高密高压连环抛网围堵！趁鱼贩蓄力撒网时踩水果或蔬菜摊反制打断拿赏金！',
    featureTag: '高压连环抛网 · 果蔬反制',
    icon: 'fire',
    targetFish: 12,
    timeLimitSec: STAGE_TIME_LIMIT_SEC,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 14.6,
    vendorBaseSpeed: 16.8,
    stallSpacing: 14.0,
    patrolCount: 3,
    patrolSpeedScale: 1.4,
    doublePatrolLane: true,
    baitRingScale: 0.78,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: MASTER_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 25, maxClearTimeSec: 0 },
  },
  {
    level: 10,
    name: '终战鱼市总管',
    subtitle: '没有时间限制，但总管会越追越快！偷鱼上墙送回扣总管 10 格血，踩果蔬可砸退他，击倒后看结局彩蛋！',
    featureTag: '终章决战 · 偷鱼扣10血',
    icon: 'video',
    targetFish: 0,
    timeLimitSec: 0,
    hasStartCountdown: true,
    isTutorial: false,
    isBossLevel: true,
    bossMaxHp: 10,
    baseSpeed: 14.5,
    vendorBaseSpeed: 16.7,
    stallSpacing: 13.8,
    patrolCount: 0,
    patrolSpeedScale: 1.42,
    doublePatrolLane: false,
    baitRingScale: 0.8,
    hasGoldenFish: true,
    hasEndingVideo: true,
    stallPattern: BOSS_STALL_PATTERN,
    starRules: { maxFishLost: 0, minRemainingSec: 0, maxClearTimeSec: 35 },
  },
];

export function getLevelConfig(rawLevel: number): LevelConfig {
  const level = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(Number.isFinite(rawLevel) ? rawLevel : 1)));
  return ALL_LEVELS[level - 1];
}

/** 无限模式摊位编排：保持充足鱼摊节奏（7/14 鱼摊），混排三类错摊维持高辨识度与爽感 */
const ENDLESS_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'veggie', 'fish', 'bakery', 'fish',
  'fruit', 'fish', 'veggie', 'fish', 'bakery', 'fish', 'fruit',
];

/**
 * 无限模式基础配置：
 * - targetFish=0、timeLimitSec=0（无目标上限、不限时，直到翻车或被挤出画面才结算）；
 * - 起步速度温和（11.8 m/s），随后随游玩时间持续提速，白墙警示障碍与双倍大金鱼全程启用。
 */
export const ENDLESS_LEVEL_CONFIG: LevelConfig = {
  level: 0,
  name: '无限模式',
  subtitle: '速度随时间攀升，30s/40s/60s/90s 依次解锁猫薄荷、总管追击、跨街晾衣绳与渔网反制！',
  featureTag: '事件轮换 · 越跑越快',
  icon: 'bolt',
  targetFish: 0,
  timeLimitSec: 0,
  hasStartCountdown: true,
  isTutorial: false,
  baseSpeed: 11.8,
  vendorBaseSpeed: 14.0,
  stallSpacing: 15.2,
  patrolCount: 3,
  patrolSpeedScale: 1.0,
  doublePatrolLane: true,
  baitRingScale: 0.96,
  hasGoldenFish: true,
  hasEndingVideo: false,
  stallPattern: ENDLESS_STALL_PATTERN,
  starRules: { maxFishLost: 0, minRemainingSec: 0, maxClearTimeSec: 0 },
};

/**
 * 思路 A 三星明细判定：
 * - 第 1 关教学关：过关直接 3★；
 * - 第 2~9 关：★1 通关、★2 本局丢鱼次数 ≤ maxFishLost、★3 剩余时间 ≥ minRemainingSec；
 * - 第 10 关 Boss：★1 击倒总管、★2 本局丢鱼次数 ≤ maxFishLost、★3 用时 < maxClearTimeSec。
 */
export function evaluateLevelClearStars(opts: {
  config: LevelConfig;
  fishLostCount: number;
  timeRemainingSec: number;
  clearTimeMs: number;
}): LevelStarEvalResult {
  const rules = opts.config.starRules;
  const fishLostCount = Math.max(0, Math.floor(Number.isFinite(opts.fishLostCount) ? opts.fishLostCount : 0));
  const timeRemainingSec = Math.max(0, Number.isFinite(opts.timeRemainingSec) ? opts.timeRemainingSec : 0);
  const clearTimeMs = Math.max(0, Number.isFinite(opts.clearTimeMs) ? opts.clearTimeMs : 0);

  if (rules.tutorialAutoThreeStars) {
    return {
      stars: 3,
      criteria: [true, true, true],
      allThree: true,
      fishLostCount,
      maxFishLost: rules.maxFishLost,
      timeRemainingSec,
      minRemainingSec: rules.minRemainingSec,
      clearTimeMs,
      maxClearTimeSec: rules.maxClearTimeSec,
      tutorialAutoThreeStars: true,
    };
  }

  const star1 = true;
  const star2 = fishLostCount <= rules.maxFishLost;
  const star3 =
    opts.config.isBossLevel || opts.config.timeLimitSec <= 0
      ? clearTimeMs < rules.maxClearTimeSec * 1000
      : timeRemainingSec >= rules.minRemainingSec;
  const stars = (1 + (star2 ? 1 : 0) + (star3 ? 1 : 0)) as 1 | 2 | 3;

  return {
    stars,
    criteria: [star1, star2, star3],
    allThree: star1 && star2 && star3,
    fishLostCount,
    maxFishLost: rules.maxFishLost,
    timeRemainingSec,
    minRemainingSec: rules.minRemainingSec,
    clearTimeMs,
    maxClearTimeSec: rules.maxClearTimeSec,
    tutorialAutoThreeStars: false,
  };
}

/**
 * 计算过关星级（1~3 星），复用 evaluateLevelClearStars。
 */
export function computeLevelClearStars(opts: {
  level?: number;
  config?: LevelConfig;
  isBossLevel?: boolean;
  timeLimitSec?: number;
  timeRemainingSec: number;
  clearTimeMs: number;
  fishLostCount?: number;
}): 1 | 2 | 3 {
  const cfg: LevelConfig =
    opts.config ??
    (opts.level !== undefined
      ? getLevelConfig(opts.level)
      : {
          ...getLevelConfig(opts.isBossLevel ? 10 : 2),
          isBossLevel: Boolean(opts.isBossLevel),
          timeLimitSec: opts.timeLimitSec ?? (opts.isBossLevel ? 0 : STAGE_TIME_LIMIT_SEC),
          starRules: {
            maxFishLost: 0,
            minRemainingSec: opts.isBossLevel ? 0 : 44,
            maxClearTimeSec: opts.isBossLevel ? 35 : 0,
          },
        });
  return evaluateLevelClearStars({
    config: cfg,
    fishLostCount: opts.fishLostCount ?? 0,
    timeRemainingSec: opts.timeRemainingSec,
    clearTimeMs: opts.clearTimeMs,
  }).stars;
}
