/**
 * 猫舍 4 项永久小天赋（解决 170 鱼买空角色后的长期消耗与 IAA 转化）：
 * - 每项最高 5 级，逐级消耗鲜鱼：[15, 25, 40, 60, 85]（单项满级 225 鱼，四项满级 900 鱼）；
 * - 本地缓存与云端存档均按各字段独立取 Math.max 合并，不丢成长。
 */

export type ShopTalentId = 'bounty_plus' | 'catnip_duration' | 'orange_stun' | 'golden_chance';

export interface ShopTalentSpec {
  readonly id: ShopTalentId;
  readonly icon: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly descZh: (level: number) => string;
  readonly descEn: (level: number) => string;
  readonly maxLevel: number;
  readonly costs: readonly number[];
}

export type ShopTalentLevels = Record<ShopTalentId, number>;

export const ALL_SHOP_TALENT_IDS: readonly ShopTalentId[] = [
  'bounty_plus',
  'catnip_duration',
  'orange_stun',
  'golden_chance',
];

export const TALENT_UPGRADE_COSTS: readonly number[] = [15, 25, 40, 60, 85];
export const MAX_SHOP_TALENT_LEVEL = TALENT_UPGRADE_COSTS.length;

export const SHOP_TALENT_SPECS: Record<ShopTalentId, ShopTalentSpec> = {
  bounty_plus: {
    id: 'bounty_plus',
    icon: 'bogo_fish',
    nameZh: '连偷赏金加成',
    nameEn: 'Haul Bounty+',
    descZh: (lv) => {
      const bonus = getTalentBountyExtra(lv);
      const next = getTalentBountyExtra(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1));
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `已满级：连送 ≥2 条鱼额外再赏 +${bonus} 鱼`
        : `连送 ≥2 鱼额外 +${bonus} 鱼（下级 +${next}）`;
    },
    descEn: (lv) => {
      const bonus = getTalentBountyExtra(lv);
      const next = getTalentBountyExtra(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1));
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `MAX: +${bonus} extra fish on ≥2-fish haul`
        : `+${bonus} bonus fish on ≥2 haul (next +${next})`;
    },
    maxLevel: MAX_SHOP_TALENT_LEVEL,
    costs: TALENT_UPGRADE_COSTS,
  },
  catnip_duration: {
    id: 'catnip_duration',
    icon: 'catnip_pot',
    nameZh: '猫薄荷狂奔时长',
    nameEn: 'Catnip Rush+',
    descZh: (lv) => {
      const sec = getTalentCatnipExtraSec(lv).toFixed(2).replace(/\.?0+$/, '');
      const next = getTalentCatnipExtraSec(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)).toFixed(2).replace(/\.?0+$/, '');
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `已满级：猫薄荷无敌狂奔延长 +${sec} 秒`
        : `薄荷狂奔 +${sec} 秒（下级 +${next}s）`;
    },
    descEn: (lv) => {
      const sec = getTalentCatnipExtraSec(lv).toFixed(2).replace(/\.?0+$/, '');
      const next = getTalentCatnipExtraSec(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)).toFixed(2).replace(/\.?0+$/, '');
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `MAX: Catnip frenzy +${sec}s longer`
        : `Catnip frenzy +${sec}s (next +${next}s)`;
    },
    maxLevel: MAX_SHOP_TALENT_LEVEL,
    costs: TALENT_UPGRADE_COSTS,
  },
  orange_stun: {
    id: 'orange_stun',
    icon: 'orange',
    nameZh: '滚橙反制增幅',
    nameEn: 'Citrus Knockback+',
    descZh: (lv) => {
      const pct = Math.round((getTalentCounterPowerMul(lv) - 1) * 100);
      const next = Math.round((getTalentCounterPowerMul(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)) - 1) * 100);
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `已满级：果蔬反制打退距离与失衡时间 +${pct}%`
        : `果蔬打退与击晕时间 +${pct}%（下级 +${next}%）`;
    },
    descEn: (lv) => {
      const pct = Math.round((getTalentCounterPowerMul(lv) - 1) * 100);
      const next = Math.round((getTalentCounterPowerMul(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)) - 1) * 100);
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `MAX: Produce knockback & stun +${pct}%`
        : `Produce knockback +${pct}% (next +${next}%)`;
    },
    maxLevel: MAX_SHOP_TALENT_LEVEL,
    costs: TALENT_UPGRADE_COSTS,
  },
  golden_chance: {
    id: 'golden_chance',
    icon: 'goldfish_basket',
    nameZh: '双倍金鱼吉运',
    nameEn: 'Golden Fish Luck',
    descZh: (lv) => {
      const pct = Math.round(getTalentGoldenBonusChance(lv) * 100);
      const next = Math.round(getTalentGoldenBonusChance(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)) * 100);
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `已满级：街道鱼摊双倍大金鱼概率 +${pct}%`
        : `双倍金鱼出现率 +${pct}%（下级 +${next}%）`;
    },
    descEn: (lv) => {
      const pct = Math.round(getTalentGoldenBonusChance(lv) * 100);
      const next = Math.round(getTalentGoldenBonusChance(Math.min(MAX_SHOP_TALENT_LEVEL, lv + 1)) * 100);
      return lv >= MAX_SHOP_TALENT_LEVEL
        ? `MAX: Double-gold fish chance +${pct}%`
        : `Golden fish rate +${pct}% (next +${next}%)`;
    },
    maxLevel: MAX_SHOP_TALENT_LEVEL,
    costs: TALENT_UPGRADE_COSTS,
  },
};

export function createDefaultTalentLevels(): ShopTalentLevels {
  return {
    bounty_plus: 0,
    catnip_duration: 0,
    orange_stun: 0,
    golden_chance: 0,
  };
}

export function clampTalentLevel(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_SHOP_TALENT_LEVEL, Math.floor(n));
}

export function normalizeTalentLevels(raw: unknown): ShopTalentLevels {
  const out = createDefaultTalentLevels();
  if (!raw) return out;
  if (typeof raw === 'string') {
    for (const pair of raw.split(',')) {
      const [k, v] = pair.split(':');
      const key = k?.trim() as ShopTalentId;
      if (key && key in out) {
        out[key] = clampTalentLevel(v);
      }
    }
    return out;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    for (const id of ALL_SHOP_TALENT_IDS) {
      out[id] = clampTalentLevel(obj[id]);
    }
  }
  return out;
}

export function serializeTalentLevels(levels: ShopTalentLevels): string {
  const parts: string[] = [];
  for (const id of ALL_SHOP_TALENT_IDS) {
    const lv = clampTalentLevel(levels[id]);
    if (lv > 0) parts.push(`${id}:${lv}`);
  }
  return parts.join(',');
}

export function mergeTalentLevels(a: ShopTalentLevels, b: ShopTalentLevels): ShopTalentLevels {
  return {
    bounty_plus: Math.max(clampTalentLevel(a.bounty_plus), clampTalentLevel(b.bounty_plus)),
    catnip_duration: Math.max(clampTalentLevel(a.catnip_duration), clampTalentLevel(b.catnip_duration)),
    orange_stun: Math.max(clampTalentLevel(a.orange_stun), clampTalentLevel(b.orange_stun)),
    golden_chance: Math.max(clampTalentLevel(a.golden_chance), clampTalentLevel(b.golden_chance)),
  };
}

export function getNextTalentCost(currentLevel: number): number | null {
  const lv = clampTalentLevel(currentLevel);
  if (lv >= MAX_SHOP_TALENT_LEVEL) return null;
  return TALENT_UPGRADE_COSTS[lv] ?? null;
}

export function getTalentCumulativeSpent(levels: ShopTalentLevels): number {
  let sum = 0;
  for (const id of ALL_SHOP_TALENT_IDS) {
    const lv = clampTalentLevel(levels[id]);
    for (let i = 0; i < lv; i++) {
      sum += TALENT_UPGRADE_COSTS[i] ?? 0;
    }
  }
  return sum;
}

/** 每次连送 ≥2 鱼时额外增加的猫舍赏金鱼数量（0 / +1 / +1 / +2 / +2 / +3） */
export function getTalentBountyExtra(level: number): number {
  const lv = clampTalentLevel(level);
  if (lv <= 0) return 0;
  return Math.ceil(lv / 2);
}

/** 猫薄荷狂奔持续时间加成（每级 +0.35s，满级 +1.75s） */
export function getTalentCatnipExtraSec(level: number): number {
  return clampTalentLevel(level) * 0.35;
}

/** 滚橙与菜叶反制击退与失衡时长倍率（每级 +15%，满级 1.75x） */
export function getTalentCounterPowerMul(level: number): number {
  return 1 + clampTalentLevel(level) * 0.15;
}

/** 双倍金鱼出现率加成（每级 +3%，满级 +15%） */
export function getTalentGoldenBonusChance(level: number): number {
  return clampTalentLevel(level) * 0.03;
}
