import type { GameMode } from './types';

export type BossAttackKind = 'charge' | 'net' | 'wall_slam';
export type BossStateKind = 'inactive' | 'pursuit' | 'windup' | 'strike' | 'staggered' | 'finale_splash';
export type NetHazardStateKind = 'idle' | 'windup' | 'landed';

export interface ActiveStageMechanics {
  readonly catnip: boolean;
  readonly catnipBeforeTwinPatrol: boolean;
  readonly clothesline: boolean;
  readonly clotheslineObstacle: boolean;
  readonly vendorNet: boolean;
  readonly bossAvailable: boolean;
  readonly duskNightMarket: boolean;
  /** 无限模式阶段（0:<30s 预热, 1:>=30s 猫薄荷, 2:>=40s 总管震地登场持续追击, 3:>=60s 晾衣绳, 4:>=90s 渔网） */
  readonly endlessStage: 0 | 1 | 2 | 3 | 4;
}

export interface CatnipState {
  frenzyTimer: number;
  groggyTimer: number;
}

export const STAGE_MECHANIC_TUNING = {
  CATNIP_DURATION_SEC: 4.0,
  CATNIP_GROGGY_DURATION_SEC: 0.8,
  CATNIP_SPEED_MULT: 1.95,
  CATNIP_GROGGY_SPEED_MULT: 1.0,
  CATNIP_SMASH_RADIUS: 2.0,
  CATNIP_SPAWN_SPACING: 235,
  CATNIP_PICKUP_COOLDOWN_SEC: 13.5,
  CATNIP_VISION_HORIZON_M: 68,
  CATNIP_PICKUP_RADIUS: 1.38,
  CATNIP_FIRST_Z_LV3: -24,
  CATNIP_TWIN_PATROL_LEAD: 8.5,

  CLOTHESLINE_Y: 4.04,
  CLOTHESLINE_HALF_W: 6.58,
  CLOTHESLINE_SAG: 0.22,
  CLOTHESLINE_JUMP_CLEAR_H: 1.35,

  NET_GLOBAL_COOLDOWN_SEC: 6.2,
  NET_WINDUP_SEC: 1.2,
  NET_LANDED_SEC: 1.5,
  NET_RADIUS_NORMAL: 2.7,
  NET_RADIUS_BOSS: 3.62,
  NET_RADIUS_BOSS_Z: 3.35,
  NET_STUN_SEC: 0.95,

  BOSS_SCALE: 1.6,
  BOSS_MAX_HP: 10,
  BOSS_BASE_SPEED_BONUS: 0.65,
  BOSS_CHARGE_SPEED_BONUS: 5.5,
  BOSS_SPEED_RAMP_PER_SEC: 0.095,
  BOSS_SPEED_RAMP_MAX: 7.5,
  BOSS_ATTACK_INTERVAL_SEC: 3.2,
  BOSS_CHARGE_WINDUP_SEC: 0.85,
  BOSS_CHARGE_DURATION_SEC: 1.35,
  BOSS_NET_WINDUP_SEC: 1.25,
  BOSS_WALL_SLAM_WINDUP_SEC: 0.95,
  BOSS_CATCH_RADIUS: 1.95,
  BOSS_HIT_STAGGER_SEC: 0.6,
  BOSS_STAGGER_SEC: 1.6,

  ENDLESS_CATNIP_SEC: 30,
  ENDLESS_BOSS_START_SEC: 40,
  ENDLESS_BOSS_QUAKE_INTERVAL_SEC: 0.62,
  ENDLESS_BOSS_SPAWN_DELAY_SEC: 1.75,
  ENDLESS_BOSS_ENTRY_DURATION_SEC: 3.6,
  ENDLESS_BOSS_SPAWN_GRACE_SEC: 3.8,
  ENDLESS_BOSS_FIRST_ATTACK_COOLDOWN_SEC: 5.2,
  ENDLESS_BOSS_BASE_SPEED_ADVANTAGE: 0.55,
  ENDLESS_BOSS_RAMP_PER_SEC: 0.012,
  ENDLESS_BOSS_MAX_SPEED_ADVANTAGE: 2.2,
  ENDLESS_CLOTHESLINE_SEC: 60,
  ENDLESS_CLOTHESLINE_OBSTACLE_SEC: 85,
  ENDLESS_NET_SEC: 90,
  ENDLESS_BOSS_CYCLE_SEC: 90,
  ENDLESS_BOSS_WINDOW_SEC: 22,
  ENDLESS_BOSS_REWARD_FISH: 3,
} as const;

/**
 * 无限模式到达 40s 起总管正式加入追击序列，并在后续全程持续追逐压迫玩家。
 */
export function isEndlessBossWindow(elapsedSec: number): boolean {
  if (!Number.isFinite(elapsedSec)) {
    return false;
  }
  return elapsedSec >= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_START_SEC;
}

export interface EndlessBossSpawnLayout {
  readonly spawnOffsetZ: number;
  readonly holdGapZ: number;
  readonly rubberBandThresholdZ: number;
  readonly dustOffsetZ: number;
}

/**
 * 依据横竖屏混合比例 portraitFactor（0=横屏，1=手机竖屏）计算无限模式总管的画面底端入场布局，
 * 确保总管从视野最底端之外走入，并先停留在下沿安全威慑距亮相，避免半路闪现或一出现即贴背。
 */
export function computeEndlessBossSpawnLayout(portraitFactor: number): EndlessBossSpawnLayout {
  const p = Math.max(0, Math.min(1, Number.isFinite(portraitFactor) ? portraitFactor : 0));
  return {
    spawnOffsetZ: 11.2 + (15.6 - 11.2) * p,
    holdGapZ: 5.4 + (7.6 - 5.4) * p,
    rubberBandThresholdZ: 6.8 + (9.2 - 6.8) * p,
    dustOffsetZ: 6.0 + (10.4 - 6.0) * p,
  };
}

/**
 * 计算无限模式下总管瞬时追击速度：
 * - 入场亮相期内禁用橡皮筋，让总管从画面最底端外平稳迈入 holdGapZ 后随行威慑，绝不刚登场就暴冲秒杀；
 * - 入场完成后以小幅初始速度优势起步，随追击秒数平稳累加，并提供有限制的远距橡皮筋防脱节。
 */
export function computeEndlessBossPursuitSpeed(opts: {
  catGroundBaseSpeed: number;
  catCurrentSpeed: number;
  gapZ: number;
  holdGapZ: number;
  rubberBandThresholdZ: number;
  entryRemainingSec: number;
  pursuitElapsedSec: number;
  pursuitRamp: number;
  stunned: boolean;
}): number {
  if (opts.entryRemainingSec > 0) {
    if (opts.gapZ > opts.holdGapZ + 0.25) {
      return (
        Math.max(opts.catCurrentSpeed, opts.catGroundBaseSpeed) +
        (opts.gapZ > opts.holdGapZ + 2.5 ? 2.2 : 1.15)
      );
    }
    return Math.max(0, opts.catCurrentSpeed - 0.4);
  }
  const speedAdv = Math.min(
    STAGE_MECHANIC_TUNING.ENDLESS_BOSS_MAX_SPEED_ADVANTAGE,
    STAGE_MECHANIC_TUNING.ENDLESS_BOSS_BASE_SPEED_ADVANTAGE +
      Math.max(0, opts.pursuitElapsedSec) * STAGE_MECHANIC_TUNING.ENDLESS_BOSS_RAMP_PER_SEC,
  );
  const rubberBand = Math.min(2.8, Math.max(0, opts.gapZ - opts.rubberBandThresholdZ) * 0.45);
  const targetSpeed = opts.catGroundBaseSpeed + speedAdv + rubberBand + (opts.stunned ? 1.8 : 0);
  const ramp = Math.max(0, Math.min(1, opts.pursuitRamp));
  return opts.catCurrentSpeed * 0.85 + (targetSpeed - opts.catCurrentSpeed * 0.85) * ramp;
}

/**
 * 按模式、关卡号与经过时间，计算当前启用的关卡机制矩阵：
 * - 第 3 关：猫薄荷狂奔（第 4–5 关提前出现在双人窄道前作为破局钥匙）
 * - 第 6 关：跨街晾衣绳（第 8 关引入绳中央床单障碍 ↑ 飞跃）
 * - 第 7 关起：鱼贩高抛撒网（1.2s 红圈与空中抛网预警 + 果蔬命中打断反制）
 * - 第 10 关：黄昏夜市 + 鱼市总管追逐战（三大可视化技能 + 扑空摔入大鱼盆喜剧收尾）
 * - 无限模式：按 30s / 40s / 60s / 90s 阶段依次解锁猫薄荷、总管追击、跨街晾衣绳与渔网反制
 */
export function resolveStageMechanics(
  mode: GameMode,
  level: number,
  elapsedSec: number,
): ActiveStageMechanics {
  if (mode === 'endless') {
    const t = Math.max(0, Number.isFinite(elapsedSec) ? elapsedSec : 0);
    const endlessStage: 0 | 1 | 2 | 3 | 4 =
      t >= STAGE_MECHANIC_TUNING.ENDLESS_NET_SEC
        ? 4
        : t >= STAGE_MECHANIC_TUNING.ENDLESS_CLOTHESLINE_SEC
          ? 3
          : t >= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_START_SEC
            ? 2
            : t >= STAGE_MECHANIC_TUNING.ENDLESS_CATNIP_SEC
              ? 1
              : 0;
    return {
      catnip: t >= STAGE_MECHANIC_TUNING.ENDLESS_CATNIP_SEC,
      catnipBeforeTwinPatrol: false,
      clothesline: t >= STAGE_MECHANIC_TUNING.ENDLESS_CLOTHESLINE_SEC,
      clotheslineObstacle: t >= STAGE_MECHANIC_TUNING.ENDLESS_CLOTHESLINE_OBSTACLE_SEC,
      vendorNet: t >= STAGE_MECHANIC_TUNING.ENDLESS_NET_SEC,
      bossAvailable: isEndlessBossWindow(t),
      duskNightMarket: false,
      endlessStage,
    };
  }

  return {
    catnip: level >= 3,
    catnipBeforeTwinPatrol: level === 4 || level === 5,
    clothesline: level >= 6,
    clotheslineObstacle: level >= 8,
    vendorNet: level >= 7,
    bossAvailable: level === 10,
    duskNightMarket: level === 10,
    endlessStage: 0,
  };
}

/**
 * 推进猫薄荷狂奔与结尾迷糊倒计时：
 * - 狂奔时间耗尽且落在地面时进入 1.0s 迷糊打滚降速；
 * - 若狂奔恰巧在墙头结束，仅安全清零，不让玩家在节拍判定上猝死。
 */
export function stepCatnipState(
  state: CatnipState,
  dt: number,
  onWall: boolean,
): { endedFrenzy: boolean; enteredGroggy: boolean } {
  let endedFrenzy = false;
  let enteredGroggy = false;
  if (state.frenzyTimer > 0) {
    state.frenzyTimer = Math.max(0, state.frenzyTimer - dt);
    if (state.frenzyTimer === 0) {
      endedFrenzy = true;
      if (!onWall) {
        state.groggyTimer = STAGE_MECHANIC_TUNING.CATNIP_GROGGY_DURATION_SEC;
        enteredGroggy = true;
      }
    }
  } else if (state.groggyTimer > 0) {
    state.groggyTimer = Math.max(0, state.groggyTimer - dt);
  }
  return { endedFrenzy, enteredGroggy };
}

/**
 * 按当前周期与猫咪位置（地面 / 墙上）决定总管下一招，确保三大可视技能完整登场且节奏清晰：
 * - 玩家在地面时：首招必放天罗地网飞网（'net'），随后轮换蛮牛红毯冲锋（'charge'）与霸王跺地冲击波（'wall_slam'）；
 * - 玩家在墙上时：交替使用跺地震墙落猫（'wall_slam'）与预判封路巨网（'net'）。
 */
export function resolveBossAttackKind(cycleIndex: number, targetOnWall: boolean): BossAttackKind {
  const step = Math.abs(Math.floor(cycleIndex)) % 3;
  if (targetOnWall) {
    return step === 1 ? 'net' : 'wall_slam';
  }
  if (step === 0) return 'net';
  if (step === 1) return 'charge';
  return 'wall_slam';
}

/**
 * 判断总管当前是否处于技能释放霸体（不被打断施法，但上墙存鱼照常扣血）状态：
 * 覆盖三大技能（蛮牛冲撞 'charge'、封路巨网 'net'、霸王跺地冲击波 'wall_slam'）
 * 从蓄力预警（'windup'）到招式生效收招（'strike'）的完整释放周期。
 */
export function isBossSkillSuperArmorState(state: BossStateKind): boolean {
  return state === 'windup' || state === 'strike';
}

/** 兼容旧名引用 */
export const isBossSkillInvincibleState = isBossSkillSuperArmorState;

export interface SpringQuakeState {
  y: number;
  vy: number;
  pitch: number;
  vpitch: number;
}

export function createSpringQuakeState(): SpringQuakeState {
  return { y: 0, vy: 0, pitch: 0, vpitch: 0 };
}

export function impulseSpringQuake(state: SpringQuakeState, velY: number, velPitch = 0): void {
  state.vy += velY;
  state.vpitch += velPitch;
}

/**
 * 二阶欠阻尼弹簧谐振子：把总管重跺脚的瞬间冲量转化为自然衰减的多波地面上下晃动与俯仰余波。
 */
export function stepSpringQuake(state: SpringQuakeState, rawDt: number): void {
  const clampedDt = Math.max(0, Math.min(0.08, rawDt));
  if (clampedDt === 0) return;
  const subSteps = Math.max(1, Math.ceil(clampedDt / 0.004));
  const h = clampedDt / subSteps;
  const omegaY = 26;
  const zetaY = 0.16;
  const omegaP = 22;
  const zetaP = 0.18;

  for (let i = 0; i < subSteps; i++) {
    const ay = -omegaY * omegaY * state.y - 2 * zetaY * omegaY * state.vy;
    state.vy += ay * h;
    state.y += state.vy * h;

    const ap = -omegaP * omegaP * state.pitch - 2 * zetaP * omegaP * state.vpitch;
    state.vpitch += ap * h;
    state.pitch += state.vpitch * h;
  }

  state.y = Math.max(-0.85, Math.min(0.85, state.y));
  state.pitch = Math.max(-0.08, Math.min(0.08, state.pitch));
  if (
    Math.abs(state.y) < 1e-4 &&
    Math.abs(state.vy) < 1e-3 &&
    Math.abs(state.pitch) < 1e-5 &&
    Math.abs(state.vpitch) < 1e-4
  ) {
    state.y = 0;
    state.vy = 0;
    state.pitch = 0;
    state.vpitch = 0;
  }
}

/**
 * 判断第 10 关终章总管是否应当登场：
 * 第 10 关开局特写结束进入街道追逐后即刻登场穷追不舍。
 */
export function shouldSpawnStage10Boss(
  level: number,
  elapsedSec: number,
  _timeRemainingSec: number,
  _bankedFish: number,
  _targetFish: number,
): boolean {
  return level === 10 && elapsedSec >= 0.4;
}
