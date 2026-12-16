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

export type CatSpecialSkillId =
  | 'glutton_sprint'
  | 'acrobat_grace'
  | 'catnip_maniac'
  | 'armored_chonker'
  | 'street_charmer';

export interface CatPerk {
  /** 专属机制级流派特技标识 */
  specialSkill: CatSpecialSkillId;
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
  /** 嘴里每叼 1 件食物的地面移速加成 */
  mouthSpeedBonusPerItem?: number;
  /** 单趟连送 >=2 鱼额外赏金鱼 */
  multiBankBonusFish?: number;
  /** 每次上墙免疫横栏/电击失误次数 */
  wallGraceShield?: number;
  /** 街道猫薄荷刷新频率倍率（2 = 刷新间距减半、冷却减半） */
  catnipSpawnRateMul?: number;
  /** 猫薄荷撞飞摊贩爆出额外鲜鱼概率（0..1） */
  catnipBashFishChance?: number;
  /** 开局自带不占嘴容量的永久护盾层数 */
  startingArmorShield?: number;
  /** 面对挑担阿姨直接撞开不退且免伤 */
  ramPeddler?: boolean;
  /** 靠近地面摊贩触发萌化愣神秒数 */
  charmDazeSec?: number;
  /** 自动小范围吸取鱼摊鲜鱼半径（米） */
  autoFishMagnetRadius?: number;
  labelZh: string;
  labelEn: string;
}

export interface CatDefinition {
  id: CatId;
  code: string;
  name: string;
  breedLabel: string;
  tagline: string;
  /** 兑换所需鲜鱼条数（0 表示主角默认拥有或特殊途径解锁） */
  price: number;
  /** 是否通过集齐全部 9 项成就自动免费解锁 */
  unlockByAllAchievements?: boolean;
  /** 是否在猫舍兑换列表中展示 */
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
      specialSkill: 'glutton_sprint',
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      mouthSpeedBonusPerItem: 0.04,
      multiBankBonusFish: 1,
      labelZh: '贪吃加速：嘴内每多叼 1 件移速 +4% · 连偷 ≥2 鱼送回额外赏 +1 鱼',
      labelEn: 'Glutton Dash: +4% speed per mouth item · +1 bonus fish on ≥2-fish bank',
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
      specialSkill: 'acrobat_grace',
      wallWindowBonusMs: 15,
      laneSpeedMul: 1.12,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      wallGraceShield: 1,
      labelZh: '飞檐身法：每次上墙自动免疫 1 次横栏失误或轻度电击，不断连',
      labelEn: 'Roof Acrobat: Auto-negates 1 wall barrier hit or shock per climb',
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
      specialSkill: 'catnip_maniac',
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0.3,
      stunDurationMul: 1,
      peddlerPushMul: 1,
      catnipSpawnRateMul: 2,
      catnipBashFishChance: 0.55,
      labelZh: '癫狂哈基米：猫薄荷刷新翻倍 · 薄荷撞飞摊贩概率爆 +1 鲜鱼',
      labelEn: 'Feral Catnip: 2x catnip spawns · Bashing vendors can drop +1 bonus fish',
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
      specialSkill: 'armored_chonker',
      wallWindowBonusMs: 0,
      laneSpeedMul: 1,
      wallSpeedCapMul: 1,
      perfectDashBonusSec: 0,
      stunDurationMul: 0.85,
      peddlerPushMul: 0,
      startingArmorShield: 1,
      ramPeddler: true,
      labelZh: '重装大团子：开局自带 1 层永久护盾 · 直接撞开挑担阿姨不后退',
      labelEn: 'Armored Chonker: Starts with 1 permanent shield · Rams peddlers aside',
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
    tagline: '集齐全部 9 枚成就金币唤醒的蓬松雪白长毛传奇小猫！',
    price: 0,
    unlockByAllAchievements: true,
    listedInShop: true,
    defaultUnlocked: false,
    stealCapacity: 4,
    perk: {
      specialSkill: 'street_charmer',
      wallWindowBonusMs: 20,
      laneSpeedMul: 1.08,
      wallSpeedCapMul: 1.06,
      perfectDashBonusSec: 0.35,
      stunDurationMul: 0.85,
      peddlerPushMul: 0.75,
      charmDazeSec: 0.8,
      autoFishMagnetRadius: 2.35,
      labelZh: '全街萌神：靠近摊贩触发 0.8s 萌化愣神减缓追击 · 自带小范围自动吸鱼',
      labelEn: 'Street Charmer: Charms nearby vendors for 0.8s · Auto fish magnet aura',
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

/** 猫舍兑换界面公开展示的角色顺序 */
export const SHOP_CAT_LIST: readonly CatDefinition[] = [
  CAT_DEFINITIONS.yuzi,
  CAT_DEFINITIONS.lizi,
  CAT_DEFINITIONS.fantuan,
  CAT_DEFINITIONS.yuyuan,
  CAT_DEFINITIONS.yunduo,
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
