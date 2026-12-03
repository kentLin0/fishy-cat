/**
 * 五只猫咪角色设定（严格对照三视图）：
 * - 01 柚子（yuzi）：主角橘猫，默认拥有
 * - 04 栗子（lizi）：重点色暹罗猫，50 条鱼兑换
 * - 02 饭团（fantuan）：黑白奶牛猫，200 条鱼兑换
 * - 03 芋圆（yuyuan）：蓝灰英短（灰短），300 条鱼兑换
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
    code: '04',
    name: '栗子',
    breedLabel: '黑脸暹罗',
    tagline: '大耳蓝眼细长美腿，焦糖重点色机灵小贵族！',
    price: 50,
    listedInShop: true,
    defaultUnlocked: false,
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
    code: '02',
    name: '饭团',
    breedLabel: '黑白奶牛',
    tagline: '偏分蓬松酷刘海配翠绿大眼，嘴角一颗帅气黑痣！',
    price: 200,
    listedInShop: true,
    defaultUnlocked: false,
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
    code: '03',
    name: '芋圆',
    breedLabel: '发腮灰短',
    tagline: '浑圆蓝灰大胖团子，半眯金眼淡定拿捏整条街！',
    price: 300,
    listedInShop: true,
    defaultUnlocked: false,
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

export function isShopCatId(value: unknown): value is CatId {
  return isCatId(value) && CAT_DEFINITIONS[value].listedInShop;
}

export function getCatDefinition(id: CatId): CatDefinition {
  return CAT_DEFINITIONS[id] ?? CAT_DEFINITIONS[DEFAULT_CAT_ID];
}
