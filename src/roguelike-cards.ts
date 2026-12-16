/**
 * 10 张「《街头猫王秘籍》 / 开局大吉盲盒」立竿见影能力卡系统：
 * - 开局大吉盲盒：翻开 3 张候选卡，从中挑选 1 张带入本局（统一 3 选 1）；
 * - 肉鸽无限模式：每累积存满 5 条鱼下墙落地时弹出 3 选 1 肉鸽构筑；
 * - 按当前关卡/模式动态过滤（例如限时关卡第 2~9 关可抽单局加时 +10 秒；第 2 关剔除猫薄荷类卡牌）；
 * - 集齐 3 张 / 6 张触发局内形态进化（猫体微放大 1.08x / 1.16x + 金色电弧与拖尾）。
 */

export type RoguelikeCardId =
  | 'time_extend'
  | 'fish_immunity'
  | 'auto_snatch'
  | 'orange_cannon'
  | 'catnip_spawn'
  | 'catnip_duration'
  | 'bottomless_stomach'
  | 'golden_fortune'
  | 'buy_one_get_one'
  | 'high_voltage';

export type RoguelikeCardRarity = 'common' | 'rare' | 'legend';

export interface RoguelikeCardSpec {
  readonly id: RoguelikeCardId;
  readonly icon: string;
  readonly rarity: RoguelikeCardRarity;
  readonly maxStacks: number;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly descZh: string;
  readonly descEn: string;
  readonly tagZh: string;
  readonly tagEn: string;
}

export const ROGUELIKE_CARDS: readonly RoguelikeCardSpec[] = [
  {
    id: 'time_extend',
    icon: 'clock',
    rarity: 'common',
    maxStacks: 2,
    nameZh: '单局加时',
    nameEn: 'Extra 10 Seconds',
    descZh: '本关倒计时立刻 +10 秒！从容偷鱼，轻松拿满三星时间！',
    descEn: 'Instantly +10s to stage timer for an easy 3-star clear!',
    tagZh: '时间 +10秒',
    tagEn: '+10s Timer',
  },
  {
    id: 'fish_immunity',
    icon: 'shield',
    rarity: 'common',
    maxStacks: 3,
    nameZh: '护鱼金牌',
    nameEn: 'No-Drop Shield',
    descZh: '获得 2 次免丢鱼护身！被扫把、渔网、挑担或电击命中绝不掉鱼！',
    descEn: 'Gain 2 No-Drop shields! Keep all fish on broom, net, peddler or shock hits!',
    tagZh: '免丢鱼 ×2',
    tagEn: 'No-Drop ×2',
  },
  {
    id: 'auto_snatch',
    icon: 'magnet',
    rarity: 'common',
    maxStacks: 1,
    nameZh: '顺手牵鱼',
    nameEn: 'Magnet Paws',
    descZh: '自带 3 米吸鱼磁场！路过鱼摊免按跳摊，鲜鱼自动飞入嘴中并提速！',
    descEn: '3m fish magnet! Auto-snatch fish as you pass stalls with a speed zip!',
    tagZh: '自动吸鱼',
    tagEn: 'Auto-Grab',
  },
  {
    id: 'orange_cannon',
    icon: 'orange',
    rarity: 'common',
    maxStacks: 2,
    nameZh: '追踪滚橙炮',
    nameEn: 'Homing Citrus',
    descZh: '偷鱼或被追击时自动发射追踪大滚橙，当场砸翻追兵、震碎红圈渔网！',
    descEn: 'Auto-fires homing giant oranges while stealing or chased, smashing chasers & nets!',
    tagZh: '自动轰追兵',
    tagEn: 'Auto Citrus',
  },
  {
    id: 'catnip_spawn',
    icon: 'catnip_pot',
    rarity: 'rare',
    maxStacks: 2,
    nameZh: '薄荷满街',
    nameEn: 'Catnip Bloom',
    descZh: '街头猫薄荷出现频率翻倍，且选中后立刻在正前方刷出 1 盆猫薄荷！',
    descEn: 'Doubles catnip spawn rate & instantly spawns 1 catnip pot right ahead!',
    tagZh: '薄荷频率 ×2',
    tagEn: '2x Catnip',
  },
  {
    id: 'catnip_duration',
    icon: 'leaf',
    rarity: 'rare',
    maxStacks: 2,
    nameZh: '超长薄荷',
    nameEn: 'Endless Catnip',
    descZh: '猫薄荷狂奔延长 +3.5 秒（撞摊必爆 +1 鱼），选中立刻狂奔 3 秒！',
    descEn: '+3.5s catnip duration (+1 fish per stall smash) & instant 3s rush now!',
    tagZh: '薄荷 +3.5秒',
    tagEn: '+3.5s Rush',
  },
  {
    id: 'bottomless_stomach',
    icon: 'bowl',
    rarity: 'rare',
    maxStacks: 2,
    nameZh: '无底大胃王',
    nameEn: 'Bottomless Belly',
    descZh: '嘴部容量立刻 +2 格！单趟一口气多叼 2 条鱼，连送赏金暴涨！',
    descEn: 'Instantly +2 mouth slots to haul way more fish & rack up huge bounties!',
    tagZh: '嘴容量 +2',
    tagEn: '+2 Mouth',
  },
  {
    id: 'golden_fortune',
    icon: 'goldfish',
    rarity: 'rare',
    maxStacks: 2,
    nameZh: '满街大金鱼',
    nameEn: 'Golden Jackpot',
    descZh: '双倍大金鱼率 +40%，且立刻将前方最近 2 个鱼摊点化为双倍金鱼！',
    descEn: '+40% double-goldfish rate & turns the next 2 fish stalls golden right now!',
    tagZh: '金鱼率 +40%',
    tagEn: '+40% Gold',
  },
  {
    id: 'buy_one_get_one',
    icon: 'bogo',
    rarity: 'legend',
    maxStacks: 1,
    nameZh: '吃一送一',
    nameEn: 'Buy 1 Get 1 Fish',
    descZh: '偷鱼蓄能：完整跑完下墙存鱼时额外白送等量鲜鱼入篓；第 10 关下墙多 +1 伤！',
    descEn: 'Charges matching fish value: banks double fish on wall completion, or +1 Boss DMG!',
    tagZh: '吃一鱼送一鱼',
    tagEn: 'Buy 1 Get 1',
  },
  {
    id: 'high_voltage',
    icon: 'bolt',
    rarity: 'legend',
    maxStacks: 3,
    nameZh: '带电闪电墙',
    nameEn: 'Electric Wall Dash',
    descZh: '获 2 次带电上墙：跳通电墙直接变闪电左右加速（最长 3 秒），随时按 ↓/S 下墙存鱼！',
    descEn: '2 Electric Climbs: ride electrified walls in a 3s lightning dash; press ↓/S anytime to bank!',
    tagZh: '带电冲刺 ×2',
    tagEn: 'Volt Dash ×2',
  },
] as const;

export const ROGUELIKE_CARD_MAP: Record<RoguelikeCardId, RoguelikeCardSpec> = Object.fromEntries(
  ROGUELIKE_CARDS.map((card) => [card.id, card]),
) as Record<RoguelikeCardId, RoguelikeCardSpec>;

export function getRoguelikeCardSpec(id: RoguelikeCardId): RoguelikeCardSpec {
  return ROGUELIKE_CARD_MAP[id];
}

export const ROGUELIKE_FISH_MILESTONE = 5;
export const PREGAME_BLINDBOX_COST_FISH = 5;
export const PREGAME_BLINDBOX_CARD_COUNT = 3;
export const PREGAME_BLINDBOX_PICK_COUNT = 1;
export const ROGUELIKE_EVO_TIER1_CARDS = 3;
export const ROGUELIKE_EVO_TIER2_CARDS = 6;

export type ActiveCardStacks = Partial<Record<RoguelikeCardId, number>>;

export interface CardPoolContext {
  mode?: 'stage' | 'endless';
  level?: number;
  hasTimer?: boolean;
  hasCatnip?: boolean;
  hasGoldenFish?: boolean;
  catStealCapacity?: number;
  currentStacks?: ActiveCardStacks;
}

/** 按当前关卡/模式开放的机制动态过滤（限时关才出单局加时；无猫薄荷的第 2 关剔除猫薄荷卡） */
export function isCardAvailableInContext(card: RoguelikeCardSpec, ctx?: CardPoolContext): boolean {
  if (card.id === 'time_extend') {
    if (!ctx || ctx.mode !== 'stage') return false;
    const lv = Math.max(1, Math.floor(ctx.level ?? 1));
    const hasTimer = ctx.hasTimer ?? (lv > 1 && lv < 10);
    return hasTimer && lv > 1 && lv < 10;
  }
  if (!ctx) return true;
  if (ctx.mode === 'stage') {
    const lv = Math.max(1, Math.floor(ctx.level ?? 1));
    const hasCatnip = ctx.hasCatnip ?? lv >= 3;
    if ((card.id === 'catnip_spawn' || card.id === 'catnip_duration') && !hasCatnip) {
      return false;
    }
  }
  return true;
}

export function totalActiveCardCount(stacks: ActiveCardStacks): number {
  let sum = 0;
  for (const key of Object.keys(stacks) as RoguelikeCardId[]) {
    sum += Math.max(0, Math.floor(stacks[key] ?? 0));
  }
  return sum;
}

/** 根据已累计收集的秘籍/能力卡张数计算局内进化档位与模型缩放（1.0 -> 1.08 -> 1.16） */
export function computeEvolutionTier(totalPickedCount: number): {
  tier: 0 | 1 | 2;
  scaleMul: number;
  goldenAura: boolean;
  nextMilestone: number | null;
} {
  const safe = Math.max(0, Math.floor(totalPickedCount));
  if (safe >= 6) {
    return { tier: 2, scaleMul: 1.16, goldenAura: true, nextMilestone: null };
  }
  if (safe >= 3) {
    return { tier: 1, scaleMul: 1.08, goldenAura: true, nextMilestone: 6 };
  }
  return { tier: 0, scaleMul: 1.0, goldenAura: false, nextMilestone: 3 };
}

/** 开局大吉盲盒：按当前关卡卡池抽取 3 张互不重复的候选能力卡（由玩家任选 1 张开局） */
export function drawBlindboxThreeCards(
  rng: () => number = Math.random,
  ctx?: CardPoolContext,
): RoguelikeCardSpec[] {
  const available = ROGUELIKE_CARDS.filter((c) => isCardAvailableInContext(c, ctx));
  const pool = available.length >= PREGAME_BLINDBOX_CARD_COUNT ? [...available] : [...ROGUELIKE_CARDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(rng() * (i + 1))));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, PREGAME_BLINDBOX_CARD_COUNT);
}

/** 无尽 / 每日模式三选一抽卡：优先抽取当前可用且尚未满级的卡牌，尽量保证 3 张不重复 */
export function rollRoguelikeChoices(
  currentStacks: ActiveCardStacks,
  rng: () => number = Math.random,
  ctx?: CardPoolContext,
): RoguelikeCardSpec[] {
  const available = ROGUELIKE_CARDS.filter((c) => isCardAvailableInContext(c, ctx));
  const eligible = available.filter((c) => (currentStacks[c.id] ?? 0) < c.maxStacks);
  const pool =
    eligible.length >= 3
      ? [...eligible]
      : available.length >= 3
        ? [...available]
        : [...ROGUELIKE_CARDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.max(0, Math.min(i, Math.floor(rng() * (i + 1))));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  return pool.slice(0, 3);
}
