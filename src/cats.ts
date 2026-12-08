/**
 * 五只猫咪角色设定：
 * - 01 柚子（yuzi）：主角橘猫，默认拥有
 * - 02 栗子（lizi）：重点色暹罗猫，20 条鱼兑换
 * - 03 饭团（fantuan）：黑白奶牛猫（使用黑猫 3D 模型与黑色闪电），50 条鱼兑换
 * - 04 芋圆（yuyuan）：蓝灰英短，100 条鱼兑换
 * - 05 云朵（yunduo）：纯白长毛猫，完整建模但暂不列在兑换列表中（留待后续玩法使用）
 */

export type CatId = 'yuzi' | 'lizi' | 'fantuan' | 'yuyuan' | 'yunduo';

export interface CatPalette {
  /** 主毛色 */
  primary: string;
  /** 次色 / 斑纹 / 重点色 / 毛发阴影层 */
  secondary: string;
  /** 腹毛 / 胸兜 / 嘴套 / 白袜色 */
  accent: string;
  /** 内耳颜色 */
  innerEar: string;
  /** 鼻头颜色 */
  nose: string;
  /** 柔和腮红 */
  blush: string;
  /** 虹膜外圈深色与内部亮色 */
  eyeOuter: string;
  eyeInner: string;
  /** 蛇形尾尖色 */
  snakeTip: string;
  /** 蛇形是否带虎斑条纹（仅橘猫） */
  snakeHasStripes: boolean;
  /** 蛇形是否带浅色腹底 */
  snakeHasBelly: boolean;
  /** 蛇形尾段是否渐变重点色（仅暹罗） */
  snakeDarkTail: boolean;
  /** UI 头像卡片暖色背景渐变 */
  badgeBg: [string, string];
}

export interface CatPerk {
  /** 墙头节拍判定窗口加宽（毫秒） */
  wallWindowBonusMs: number;
  /** 横向变道速度倍率 */
  laneSpeedMul: number;
  /** 墙头极限加速上限倍率 */
  wallSpeedCapMul: number;
  /** 完美全中下墙额外疾跑冲刺秒数 */
  perfectDashBonusSec: number;
  /** 眩晕时长倍率（<1 更耐晕） */
  stunDurationMul: number;
  /** 被挑担阿姨往后推的距离倍率（<1 更稳重） */
  peddlerPushMul: number;
  labelZh: string;
  labelEn: string;
}

export interface CatDefinition {
  id: CatId;
  code: string;
  name: string;
  breedLabel: string;
  tagline: string;
  /** 兑换所需鲜鱼条数（0 表示主角默认拥有） */
  price: number;
  /** 是否在猫舍兑换列表中展示（05 云朵为 false，不列出） */
  listedInShop: boolean;
  /** 是否默认已拥有 */
  defaultUnlocked: boolean;
  /**
   * 嘴里最多同时叼几件食物（普通鱼、双倍金鱼、面包各计 1 件；水果和蔬菜不占槽位）。
   * 存鱼下墙、被商贩抢回或被挑担阿姨打落而使嘴里腾出空位后，即可继续上桌偷食物。
   */
  stealCapacity: number;
  /** 角色专属被动特性 */
  perk: CatPerk;
  palette: CatPalette;
}

export const DEFAULT_CAT_ID: CatId = 'yuzi';

export const ALL_CAT_IDS: readonly CatId[] = ['yuzi', 'lizi', 'fantuan', 'yuyuan', 'yunduo'];

export const CAT_DEFINITIONS: Record<CatId, CatDefinition> = {
  yuzi: {
    id: 'yuzi',
    code: '01',
    name: '柚子',
    breedLabel: '元气胖橘',
    tagline: '圆滚短腿暖橘虎斑，张嘴大笑的偷鱼天选主角！',
    price: 0,
    listedInShop: true,
    defaultUnlocked: true,
    stealCapacity: 2,
    perk: {
      wallWindowBonusMs: 20,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      labelZh: '墙头判定窗 +20ms',
      labelEn: 'Wall beat window +20ms',
    },
    palette: {
      primary: '#ea8934',
      secondary: '#be581a',
      accent: '#fdf6e7',
      innerEar: '#f3a4ab',
      nose: '#ee878f',
      blush: '#f5a59f',
      eyeOuter: '#8d470d',
      eyeInner: '#f5b739',
      snakeTip: '#fdf5e3',
      snakeHasStripes: true,
      snakeHasBelly: true,
      snakeDarkTail: false,
      badgeBg: ['#fff1d8', '#ffd8a4'],
    },
  },
  lizi: {
    id: 'lizi',
    code: '02',
    name: '栗子',
    breedLabel: '黑脸暹罗',
    tagline: '大耳蓝眼细长美腿，焦糖重点色机灵小贵族！',
    price: 20,
    listedInShop: true,
    defaultUnlocked: false,
    stealCapacity: 3,
    perk: {
      wallWindowBonusMs: 0,
      laneSpeedMul: 1.15,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      labelZh: '横向变道速度 +15%',
      labelEn: 'Lateral weave +15%',
    },
    palette: {
      primary: '#efe0c8',
      secondary: '#3a231a',
      accent: '#f7ecdb',
      innerEar: '#704434',
      nose: '#2c1913',
      blush: '#d69784',
      eyeOuter: '#175fb6',
      eyeInner: '#54c8ff',
      snakeTip: '#3a231a',
      snakeHasStripes: false,
      snakeHasBelly: false,
      snakeDarkTail: true,
      badgeBg: ['#f7eee3', '#e5cbb0'],
    },
  },
  fantuan: {
    id: 'fantuan',
    code: '03',
    name: '饭团',
    breedLabel: '黑白奶牛',
    tagline: '偏分蓬松酷刘海配翠绿大眼，化作黑色闪电穿梭街头！',
    price: 50,
    listedInShop: true,
    defaultUnlocked: false,
    stealCapacity: 4,
    perk: {
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1.12,
      perfectDashBonusSec: 0.5,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      labelZh: '墙头极速 +12% · 完美冲刺更久',
      labelEn: 'Wall top speed +12% · Longer dash',
    },
    palette: {
      primary: '#252830',
      secondary: '#171920',
      accent: '#fbfaf6',
      innerEar: '#f0a6ae',
      nose: '#ef939c',
      blush: '#f2a9ab',
      eyeOuter: '#1b6d34',
      eyeInner: '#61d95a',
      snakeTip: '#252830',
      snakeHasStripes: false,
      snakeHasBelly: true,
      snakeDarkTail: false,
      badgeBg: ['#eef1f6', '#d6dee9'],
    },
  },
  yuyuan: {
    id: 'yuyuan',
    code: '04',
    name: '芋圆',
    breedLabel: '发腮灰短',
    tagline: '浑圆蓝灰大胖团子，半眯金眼淡定拿捏整条街！',
    price: 100,
    listedInShop: true,
    defaultUnlocked: false,
    stealCapacity: 5,
    perk: {
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 0.7,
      peddlerPushMul: 0.55,
      labelZh: '眩晕 -30% · 挑担抗推减半',
      labelEn: 'Stun -30% · Half peddler pushback',
    },
    palette: {
      primary: '#a29eb5',
      secondary: '#7e7a92',
      accent: '#b8b4c9',
      innerEar: '#c8aab6',
      nose: '#8b7783',
      blush: '#bca0ad',
      eyeOuter: '#8c5a14',
      eyeInner: '#eab33b',
      snakeTip: '#a29eb5',
      snakeHasStripes: false,
      snakeHasBelly: false,
      snakeDarkTail: false,
      badgeBg: ['#efedf7', '#d8d3e9'],
    },
  },
  yunduo: {
    id: 'yunduo',
    code: '05',
    name: '云朵',
    breedLabel: '雪白长毛',
    tagline: '波浪卷刘海与狮鬃大围脖，蓬松如云的隐藏长毛白猫。',
    price: 0,
    listedInShop: false,
    defaultUnlocked: false,
    stealCapacity: 2,
    perk: {
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      labelZh: '轻盈隐身小猫',
      labelEn: 'Fluffy cloud cat',
    },
    palette: {
      primary: '#fcfaf5',
      secondary: '#eae2d6',
      accent: '#ffffff',
      innerEar: '#f4bcc2',
      nose: '#f09ba5',
      blush: '#f6bac0',
      eyeOuter: '#2b7a45',
      eyeInner: '#73ce78',
      snakeTip: '#ffffff',
      snakeHasStripes: false,
      snakeHasBelly: false,
      snakeDarkTail: false,
      badgeBg: ['#faf7f2', '#ece5dc'],
    },
  },
};

/** 猫舍兑换界面公开展示的角色顺序（绝不包含 05 云朵） */
export const SHOP_CAT_LIST: readonly CatDefinition[] = [
  CAT_DEFINITIONS.yuzi,
  CAT_DEFINITIONS.lizi,
  CAT_DEFINITIONS.fantuan,
  CAT_DEFINITIONS.yuyuan,
];

export function isCatId(value: unknown): value is CatId {
  return typeof value === 'string' && value in CAT_DEFINITIONS;
}

/** 兼容旧存档：历史版本中的 heitan（黑炭）已合并为 50 鱼档位的 fantuan（饭团）。 */
export function normalizeCatId(value: unknown): CatId | null {
  if (value === 'heitan') return 'fantuan';
  return isCatId(value) ? value : null;
}

export function isShopCatId(value: unknown): value is CatId {
  return isCatId(value) && CAT_DEFINITIONS[value].listedInShop;
}

/** 上墙闪电的角色专属颜色。 */
export function getCatLightningColor(id: CatId): string {
  if (id === 'lizi') return '#8b451f';
  if (id === 'fantuan') return '#22232d';
  if (id === 'yuyuan') return '#268dff';
  if (id === 'yuzi') return '#ff8a20';
  return '#a4e7ff';
}

export function getCatDefinition(id: CatId): CatDefinition {
  return CAT_DEFINITIONS[id] ?? CAT_DEFINITIONS[DEFAULT_CAT_ID];
}
