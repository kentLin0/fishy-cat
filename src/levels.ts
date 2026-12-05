import type { StallKind } from './types';

export const TOTAL_LEVELS = 10;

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
  icon: string;
  /** 本关需要吃掉的目标鲜鱼数 */
  targetFish: number;
  /** 本关限时（秒）；0 表示不限时（仅第 1 关实操教学） */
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
  /** 鱼摊地面金圈提示缩放（高关卡略缩小，更考验眼力） */
  baitRingScale: number;
  /** 白墙防盗网上是否刷出红黄警示障碍段（需提前下墙避让） */
  hasWallObstacles: boolean;
  /** 墙障间距（m，仅 hasWallObstacles 为 true 时生效） */
  wallObstacleSpacing: number;
  /** 是否每隔数个鱼摊刷出「双倍大金鱼」（吃掉 +2 条鱼） */
  hasGoldenFish: boolean;
  /** 通关后是否触发终章结局动画视频（仅第 10 关） */
  hasEndingVideo: boolean;
  /** 14 个循环摊位的品类编排（索引 0 固定在左侧最近位置） */
  stallPattern: readonly StallKind[];
}

/** 第 1 关：全部金圈鱼摊，专注新手实操引导 */
const TUTORIAL_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fish', 'fish', 'fish', 'fish', 'fish', 'fish',
  'fish', 'fish', 'fish', 'fish', 'fish', 'fish', 'fish',
];

/** 第 2 关：以鱼摊为主，穿插少量水果错摊 */
const EASY_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'fish', 'fruit', 'fish', 'veggie',
  'fish', 'fish', 'fruit', 'fish', 'bakery', 'fish', 'fish',
];

/** 第 3～4 关：四类摊位均衡混排 */
const STANDARD_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'fish', 'veggie', 'bakery', 'fish', 'fruit',
  'fish', 'veggie', 'fish', 'bakery', 'fruit', 'fish', 'veggie',
];

/** 第 5～7 关：错摊比例略升，更考验辨摊与抢鱼节奏 */
const CHALLENGING_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'veggie', 'fish', 'bakery', 'fish', 'fruit',
  'veggie', 'fish', 'bakery', 'fish', 'fruit', 'fish', 'veggie',
];

/** 第 8～10 关：闹市密集错摊，配合双倍大金鱼冲刺 */
const MASTER_STALL_PATTERN: readonly StallKind[] = [
  'fish', 'fruit', 'veggie', 'bakery', 'fish', 'fruit', 'fish',
  'veggie', 'bakery', 'fish', 'fruit', 'fish', 'veggie', 'fish',
];

export const ALL_LEVELS: readonly LevelConfig[] = [
  {
    level: 1,
    name: '新手偷鱼课',
    subtitle: '跟着手势实操指引，吃掉 1 条鱼并甩开商贩即可过关',
    featureTag: '实操教学 · 不限时',
    icon: '🐾',
    targetFish: 1,
    timeLimitSec: 0,
    hasStartCountdown: false,
    isTutorial: true,
    baseSpeed: 10.6,
    vendorBaseSpeed: 13.2,
    stallSpacing: 16.5,
    patrolCount: 0,
    patrolSpeedScale: 1,
    doublePatrolLane: false,
    baitRingScale: 1.08,
    hasWallObstacles: false,
    wallObstacleSpacing: 0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: TUTORIAL_STALL_PATTERN,
  },
  {
    level: 2,
    name: '街巷初探',
    subtitle: '首次开启限时挑战，认准金圈鱼摊、小心水果错摊',
    featureTag: '限时 60 秒 · 错摊登场',
    icon: '⏱️',
    targetFish: 3,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 11.8,
    vendorBaseSpeed: 13.9,
    stallSpacing: 16.0,
    patrolCount: 2,
    patrolSpeedScale: 0.9,
    doublePatrolLane: false,
    baitRingScale: 1.0,
    hasWallObstacles: false,
    wallObstacleSpacing: 0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: EASY_STALL_PATTERN,
  },
  {
    level: 3,
    name: '早市抢鱼',
    subtitle: '鱼摊果摊菜摊全开张，快速上墙甩追兵抢时间',
    featureTag: '四类摊位混排',
    icon: '🐟',
    targetFish: 5,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 12.4,
    vendorBaseSpeed: 14.5,
    stallSpacing: 15.5,
    patrolCount: 3,
    patrolSpeedScale: 1.0,
    doublePatrolLane: false,
    baitRingScale: 1.0,
    hasWallObstacles: false,
    wallObstacleSpacing: 0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: STANDARD_STALL_PATTERN,
  },
  {
    level: 4,
    name: '商贩暴走',
    subtitle: '商贩提速且窄道双人巡逻，打出白色闪电才能甩开',
    featureTag: '暴走追兵 · 双人窄道',
    icon: '⚡',
    targetFish: 6,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 12.9,
    vendorBaseSpeed: 15.1,
    stallSpacing: 15.2,
    patrolCount: 3,
    patrolSpeedScale: 1.18,
    doublePatrolLane: true,
    baitRingScale: 0.96,
    hasWallObstacles: false,
    wallObstacleSpacing: 0,
    hasGoldenFish: false,
    hasEndingVideo: false,
    stallPattern: STANDARD_STALL_PATTERN,
  },
  {
    level: 5,
    name: '墙头惊魂',
    subtitle: '白墙新增警示障碍需及时下墙，刷出双倍大金鱼可翻盘',
    featureTag: '白墙障碍 · 双倍大金鱼',
    icon: '🚧',
    targetFish: 7,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.2,
    vendorBaseSpeed: 15.4,
    stallSpacing: 15.0,
    patrolCount: 3,
    patrolSpeedScale: 1.2,
    doublePatrolLane: true,
    baitRingScale: 0.95,
    hasWallObstacles: true,
    wallObstacleSpacing: 52,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
  },
  {
    level: 6,
    name: '窄巷突围',
    subtitle: '摊位节奏更紧，灵活上下白墙穿梭窄巷',
    featureTag: '紧凑摊位 · 灵活上下墙',
    icon: '🏘️',
    targetFish: 8,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.5,
    vendorBaseSpeed: 15.7,
    stallSpacing: 14.6,
    patrolCount: 3,
    patrolSpeedScale: 1.26,
    doublePatrolLane: true,
    baitRingScale: 0.9,
    hasWallObstacles: true,
    wallObstacleSpacing: 46,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
  },
  {
    level: 7,
    name: '集市急行',
    subtitle: '鱼摊金圈收窄考验眼力，盯紧双倍大金鱼稳赚两条',
    featureTag: '眼力辨摊 · 金圈收窄',
    icon: '👀',
    targetFish: 9,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 13.8,
    vendorBaseSpeed: 16.0,
    stallSpacing: 14.4,
    patrolCount: 3,
    patrolSpeedScale: 1.32,
    doublePatrolLane: true,
    baitRingScale: 0.82,
    hasWallObstacles: true,
    wallObstacleSpacing: 43,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: CHALLENGING_STALL_PATTERN,
  },
  {
    level: 8,
    name: '电光穿梭',
    subtitle: '全街提速狂奔，贴墙冲刺与闪电切线缺一不可',
    featureTag: '极速街巷 · 高频墙障',
    icon: '🌩️',
    targetFish: 10,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 14.1,
    vendorBaseSpeed: 16.3,
    stallSpacing: 14.2,
    patrolCount: 3,
    patrolSpeedScale: 1.36,
    doublePatrolLane: true,
    baitRingScale: 0.8,
    hasWallObstacles: true,
    wallObstacleSpacing: 40,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: MASTER_STALL_PATTERN,
  },
  {
    level: 9,
    name: '满街追兵',
    subtitle: '终章前最后一战！别踩错摊，一鼓作气偷满 11 条',
    featureTag: '高密错摊 · 极限抢鱼',
    icon: '🔥',
    targetFish: 11,
    timeLimitSec: 60,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 14.4,
    vendorBaseSpeed: 16.6,
    stallSpacing: 14.0,
    patrolCount: 3,
    patrolSpeedScale: 1.4,
    doublePatrolLane: true,
    baitRingScale: 0.78,
    hasWallObstacles: true,
    wallObstacleSpacing: 38,
    hasGoldenFish: true,
    hasEndingVideo: false,
    stallPattern: MASTER_STALL_PATTERN,
  },
  {
    level: 10,
    name: '回家开饭',
    subtitle: '终极冲刺！备齐 12 条肥美鲜鱼并甩掉追兵，揭晓温情真相',
    featureTag: '终章 · 专属温情结局',
    icon: '🎬',
    targetFish: 12,
    timeLimitSec: 65,
    hasStartCountdown: true,
    isTutorial: false,
    baseSpeed: 14.6,
    vendorBaseSpeed: 16.8,
    stallSpacing: 13.8,
    patrolCount: 3,
    patrolSpeedScale: 1.42,
    doublePatrolLane: true,
    baitRingScale: 0.8,
    hasWallObstacles: true,
    wallObstacleSpacing: 38,
    hasGoldenFish: true,
    hasEndingVideo: true,
    stallPattern: MASTER_STALL_PATTERN,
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
  subtitle: '速度随时间不断攀升，尽可能多偷鲜鱼冲上全服鱼数榜！',
  featureTag: '越跑越快 · 无限偷鱼',
  icon: '⚡',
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
  hasWallObstacles: true,
  wallObstacleSpacing: 56,
  hasGoldenFish: true,
  hasEndingVideo: false,
  stallPattern: ENDLESS_STALL_PATTERN,
};
