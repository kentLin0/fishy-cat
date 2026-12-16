import type { MouthItem } from './run-loot';
import type { WallKey } from './sfx';
import { isBossSkillSuperArmorState, type BossStateKind } from './stage-mechanics';

/**
 * 「吃一送一」传奇卡地面蓄能计算：仅按嘴中真实鱼值（普通鱼 1 / 双倍大金鱼 2）累加，
 * 绝不在地面隔空存鱼或提前扣 Boss 血量。
 */
export function accumulateBogoFish(
  pendingBogoFish: number,
  hasBogoCard: boolean,
  fishValue: number,
): { nextPending: number; gain: number } {
  const safePending = Math.max(0, Math.floor(Number.isFinite(pendingBogoFish) ? pendingBogoFish : 0));
  if (!hasBogoCard) {
    return { nextPending: safePending, gain: 0 };
  }
  const gain = Math.max(1, Math.floor(Number.isFinite(fishValue) ? fishValue : 1));
  return {
    nextPending: safePending + gain,
    gain,
  };
}

/**
 * 受击掉物时按嘴中真实剩余鱼价值（fishValue，非 fishCount）同步裁剪待赠「吃一送一」蓄能。
 * 掉落面包或嘴空受击时不影响待赠蓄能。
 */
export function clampBogoFishOnDrop(
  pendingBogoFish: number,
  droppedItem: MouthItem | null,
  remainingFishValue: number,
): number {
  const safePending = Math.max(0, Math.floor(Number.isFinite(pendingBogoFish) ? pendingBogoFish : 0));
  if (droppedItem !== 'fish' && droppedItem !== 'gold') {
    return safePending;
  }
  const safeRemaining = Math.max(0, Math.floor(Number.isFinite(remainingFishValue) ? remainingFishValue : 0));
  return Math.min(safePending, safeRemaining);
}

/**
 * 完整跑完墙头节奏或带电闪电冲刺下墙时的「吃一送一」结算：
 * - 非 Boss 关：按 mouthBankedFish > 0 时白送 pendingBogoFish 等量鲜鱼入篓；
 * - 第 10 关 Boss 关：拥有吃一送一时每趟额外 +1 Boss 伤害（口内直扣不虚增）。
 */
export function settleWallBankWithBogo(params: {
  mouthBankedFish: number;
  pendingBogoFish: number;
  isBossLevel: boolean;
  hasBogoCard: boolean;
}): {
  directBogoFish: number;
  bankedThisDrop: number;
  bossDamage: number;
} {
  const banked = Math.max(0, Math.floor(Number.isFinite(params.mouthBankedFish) ? params.mouthBankedFish : 0));
  if (banked <= 0) {
    return { directBogoFish: 0, bankedThisDrop: 0, bossDamage: 0 };
  }
  if (params.isBossLevel) {
    return {
      directBogoFish: 0,
      bankedThisDrop: banked,
      bossDamage: banked + (params.hasBogoCard ? 1 : 0),
    };
  }
  const directBogoFish = Math.max(0, Math.floor(Number.isFinite(params.pendingBogoFish) ? params.pendingBogoFish : 0));
  return {
    directBogoFish,
    bankedThisDrop: banked + directBogoFish,
    bossDamage: 0,
  };
}

/**
 * 墙头主动按 ↓/S（或点按常驻下墙按钮）行为仲裁：
 * 唯有零漏按、已到末尾第 5 拍且非跨绳悬停状态下才执行存鱼扣血，
 * 其余任何早按场景一律安全提前下墙并完整保留口内鱼和面包（不眩晕、不存鱼）。
 */
export function resolveWallDownAction(params: {
  missCount: number;
  cursor: number;
  noteCount: number;
  currentNoteKey?: WallKey;
  currentNoteTime?: number;
  pressTime: number;
  earlyWindowSec: number;
  ropeActive: boolean;
}): 'bank' | 'early_keep_fish' {
  const readyToBank =
    params.missCount === 0 &&
    params.noteCount > 0 &&
    params.cursor >= params.noteCount - 1 &&
    !params.ropeActive &&
    params.currentNoteKey === 'down' &&
    typeof params.currentNoteTime === 'number' &&
    Number.isFinite(params.currentNoteTime) &&
    params.pressTime >= params.currentNoteTime - params.earlyWindowSec;
  return readyToBank ? 'bank' : 'early_keep_fish';
}

/**
 * 第 10 关终极 Boss 伤害与技能霸体裁决：
 * - 完整下墙存鱼无论 Boss 是否在释放技能（windup/strike）均正常扣血；
 * - 若未击杀且 Boss 处于技能霸体期间，绝不打断其当前蓄力或施法动作，仅在血量归零时斩杀打断。
 */
export function resolveBossDamageOutcome(params: {
  bossHp: number;
  damage: number;
  bossState: BossStateKind;
}): {
  actualDamage: number;
  nextHp: number;
  defeated: boolean;
  interruptSkill: boolean;
  superArmorHit: boolean;
} {
  const safeHp = Math.max(0, Math.floor(Number.isFinite(params.bossHp) ? params.bossHp : 0));
  const safeDamage = Math.max(1, Math.floor(Number.isFinite(params.damage) ? params.damage : 1));
  const actualDamage = safeHp > 0 ? Math.max(1, Math.min(safeHp, safeDamage)) : 0;
  const nextHp = Math.max(0, safeHp - actualDamage);
  const defeated = nextHp <= 0;
  const superArmorHit = !defeated && isBossSkillSuperArmorState(params.bossState);
  return {
    actualDamage,
    nextHp,
    defeated,
    interruptSkill: defeated || !superArmorHit,
    superArmorHit,
  };
}

/**
 * 太阳阴影视锥盒与全视距街段/摊位/角色/路人远雾裁剪统一策略（纯数值真源）：
 * - 保证近景至屏外余量全部投射完整斜影，彻底消除画面内阴影截断、人数限额或对象弹隐；
 * - 巡逻路人与远景彩旗裁剪边界统一推导，便于在不依赖 Three.js 的单测中直接验证。
 */
export const SHADOW_AND_CULLING_POLICY = {
  shadowSpan: 96,
  shadowCameraNear: 2,
  shadowCameraFar: 180,
  sunDistanceScale: 2.5,
  forwardLeadHorizon: 28,
  forwardLeadPlayMin: 20,
  forwardLeadPlayMax: 28,
  maxStallDzHorizon: 88,
  maxStallDzPlayMin: 74,
  maxStallDzPlayMax: 98,
  maxShadowDzHorizon: 84,
  maxShadowDzPlayMin: 66,
  maxShadowDzPlayMax: 90,
  maxSegDzPlayMin: 92,
  maxSegDzPlayMax: 116,
  segShadowDzHorizon: 96,
  segShadowDzPlayMin: 76,
  segShadowDzPlayMax: 102,
  buntingFarDzHorizon: 96,
  buntingFarDzPlayMin: 82,
  buntingFarDzPlayMax: 108,
  patrolRespawnHorizonDz: 76,
  disableInViewShadowCap: true,
  alwaysShowSegmentPropsFencesMurals: true,
} as const;

export interface ViewCullingWindows {
  portraitFactor: number;
  forwardLead: number;
  maxStallDz: number;
  maxVendorDz: number;
  maxShadowDz: number;
  maxSegDz: number;
  fogMaxSegDz: number;
  limitSegDz: number;
  minBehindSegDz: number;
  segShadowDz: number;
  buntingFarDz: number;
}

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 按相机宽高比、当前视野类型与单段长度统一计算阴影视锥前移与远裁剪阈值 */
export function computeViewCullingWindows(
  aspect: number,
  isHorizonView: boolean,
  segLen: number,
): ViewCullingWindows {
  const safeAspect = Math.max(0.4, Number.isFinite(aspect) ? aspect : 16 / 9);
  const portraitFactor = Math.min(1, Math.max(0, (1.15 - safeAspect) / 0.65));
  const maxStallDz = isHorizonView
    ? SHADOW_AND_CULLING_POLICY.maxStallDzHorizon
    : lerpScalar(
        SHADOW_AND_CULLING_POLICY.maxStallDzPlayMin,
        SHADOW_AND_CULLING_POLICY.maxStallDzPlayMax,
        portraitFactor,
      );
  const maxSegDz =
    lerpScalar(
      SHADOW_AND_CULLING_POLICY.maxSegDzPlayMin,
      SHADOW_AND_CULLING_POLICY.maxSegDzPlayMax,
      portraitFactor,
    ) +
    segLen * 0.55;
  const fogMaxSegDz = SHADOW_AND_CULLING_POLICY.maxSegDzPlayMax + segLen * 0.55;
  return {
    portraitFactor,
    forwardLead: isHorizonView
      ? SHADOW_AND_CULLING_POLICY.forwardLeadHorizon
      : lerpScalar(
          SHADOW_AND_CULLING_POLICY.forwardLeadPlayMin,
          SHADOW_AND_CULLING_POLICY.forwardLeadPlayMax,
          portraitFactor,
        ),
    maxStallDz,
    maxVendorDz: maxStallDz,
    maxShadowDz: isHorizonView
      ? SHADOW_AND_CULLING_POLICY.maxShadowDzHorizon
      : lerpScalar(
          SHADOW_AND_CULLING_POLICY.maxShadowDzPlayMin,
          SHADOW_AND_CULLING_POLICY.maxShadowDzPlayMax,
          portraitFactor,
        ),
    maxSegDz,
    fogMaxSegDz,
    limitSegDz: isHorizonView ? fogMaxSegDz : maxSegDz,
    minBehindSegDz: isHorizonView ? -segLen * 1.15 : -segLen * 0.68,
    segShadowDz: isHorizonView
      ? SHADOW_AND_CULLING_POLICY.segShadowDzHorizon
      : lerpScalar(
          SHADOW_AND_CULLING_POLICY.segShadowDzPlayMin,
          SHADOW_AND_CULLING_POLICY.segShadowDzPlayMax,
          portraitFactor,
        ),
    buntingFarDz: isHorizonView
      ? SHADOW_AND_CULLING_POLICY.buntingFarDzHorizon
      : lerpScalar(
          SHADOW_AND_CULLING_POLICY.buntingFarDzPlayMin,
          SHADOW_AND_CULLING_POLICY.buntingFarDzPlayMax,
          portraitFactor,
        ),
  };
}
