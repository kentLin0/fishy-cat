import * as THREE from 'three';
import type {
  AudioVisualCueKind,
  AudioVisualCueSide,
  BossAttackState,
  BossPhaseState,
  CaughtKind,
  DamageDirection,
  DirectionKey,
  GameConfig,
  GameMode,
  GamePhase,
  GameProbeSnapshot,
  GuideHighlightTarget,
  GuidePromptState,
  GuideStep,
  HudSnapshot,
  StallKind,
  ToastNotice,
  WallSide,
} from './types';
import {
  STAGE_MECHANIC_TUNING,
  resolveStageMechanics,
  stepCatnipState,
  resolveBossAttackKind,
  isBossSkillSuperArmorState,
  shouldSpawnStage10Boss,
  computeEndlessBossSpawnLayout,
  computeEndlessBossPursuitSpeed,
  createSpringQuakeState,
  impulseSpringQuake,
  stepSpringQuake,
  type ActiveStageMechanics,
  type BossAttackKind,
  type CatnipState,
  type SpringQuakeState,
} from './stage-mechanics';
import {
  createStageMechanicMaterials,
  createCatnipPotVisual,
  createNetCastVisual,
  createClotheslineVisual,
  attachBossAccessories,
  createFinaleBossBasinVisual,
  createBossChargeLaneVisual,
  createBossShockwaveVisual,
  type StageMechanicMaterials,
  type CatnipPotRig,
  type NetCastRig,
  type ClotheslineRig,
  type FinaleBossBasinRig,
  type BossChargeLaneRig,
  type BossShockwaveRig,
} from './stage-mechanics-visuals';
import { getLocalizedLevelCopy, L } from './i18n';
import { ChaserMarkers, ChaserVisuals, releaseVendorRig, type ChaserView } from './chaser-visuals';
import { GameAudio } from './audio';
import { CatGait } from './cat-gait';
import { RunLoot, type MouthItem } from './run-loot';
import {
  SHADOW_AND_CULLING_POLICY,
  accumulateBogoFish,
  clampBogoFishOnDrop,
  computeViewCullingWindows,
  resolveBossDamageOutcome,
  resolveWallDownAction,
  settleWallBankWithBogo,
} from './run-rules';
import {
  CameraShake,
  FloatingScore,
  ParticlePool,
  easeOutCubic,
  elasticOut,
  type BurstOptions,
  type ParticleKind,
} from './fx';
import type { ActiveInputDevice, GameInput } from './input/input-layer';
import {
  WALL_CUE_GO_AT,
  WALL_JUMP_FALL_SEC,
  WALL_OBSTACLE_APPROACH_SEC,
  WALL_PLAN_QUEUE_SIZE,
  WALL_WINDOW,
  WallPlanQueue,
  evalWallJumpArc,
  wallTickSeconds,
  type ResolvedWallPlan,
  type WallKey,
  type WallNote,
  type WallPlanSpec,
} from './sfx';
import { WallRhythmHud, type WallBeatKeyHints } from './ui/wall-rhythm';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { DEFAULT_CAT_ID, getCatDefinition, getCatLightningColor, type CatId } from './cats';
import { createHorizonBackdrop, type HorizonBackdropHandle } from './env-lighting';
import type { AchievementId } from './achievements';
import { resolveEasyParkourMode, type AccessibilityAndAudioSettings } from './settings';
import {
  ROGUELIKE_FISH_MILESTONE,
  computeEvolutionTier,
  getRoguelikeCardSpec,
  rollRoguelikeChoices,
  totalActiveCardCount,
  type ActiveCardStacks,
  type RoguelikeCardId,
  type RoguelikeCardSpec,
} from './roguelike-cards';
import { createSeededRng, type DailySpecialConfig } from './daily-special';
import {
  createDefaultTalentLevels,
  getTalentBountyExtra,
  getTalentCatnipExtraSec,
  getTalentCounterPowerMul,
  getTalentGoldenBonusChance,
  type ShopTalentLevels,
} from './shop-talents';
import { VendorBarkOverlay } from './vendor-barks';
import { createDetailedCatModel } from './cat-models';
import { isCatGlbReady } from './yuzi-glb';
import { NIGHT_RIM_UNIFORM } from './auto-rig';
import {
  createGlbVendorRig,
  isBroomGlbReady,
  isVendorGlbReady,
  resolveVendorGlbId,
  type VendorGlbId,
} from './vendor-glb';
import {
  STALL_PLAN_BATCH_SIZE,
  StallPlanQueue,
  type PrecomputedStallPlan,
  type StallPlanSpec,
} from './stall-plan-queue';
import {
  ENDLESS_LEVEL_CONFIG,
  evaluateLevelClearStars,
  getLevelConfig,
  TOTAL_LEVELS,
  type LevelConfig,
  type LevelStarEvalResult,
} from './levels';
import type { EndlessRunRecord, LevelClearRecord } from './progression';
import {
  WORLD_METRICS,
  CAT_SPINE,
  snakeWeaveX,
  snakeWeaveDxDz,
  GeometryTracker,
  createMaterialLibrary,
  createFishStallModel,
  createVendorModel,
  createStreetSegment,
  createCloudMesh,
  createWallObstacleModel,
  createFinaleCatDoorModel,
  WallElectricArcSystem,
  CatLightningArcSystem,
  OutrageAggroRing,
  CharacterShadowProxyPool,
  type HumanoidShadowProxySlot,
  type MaterialLibrary,
  type CatRig,
  type FinaleCatDoorRig,
  type FishStallRig,
  type VendorRig,
} from './geometry';

const TRAIL_WARM_BASE = new THREE.Color('#fffdf2');

const SPINE_SNAKE_Z = CAT_SPINE.snakeZ;
const WALL_JUMP_SECONDS = 0.68;
const WALL_TUTORIAL_TIME_SCALE = 0.48;
const WALL_TUTORIAL_EARLY_WINDOW = 0.28;

function wallKeyToAction(key: WallKey): 'wallLeft' | 'wallRight' | 'wallUp' | 'dropWall' {
  return key === 'left' ? 'wallLeft' : key === 'right' ? 'wallRight' : key === 'up' ? 'wallUp' : 'dropWall';
}

export interface BroomSwatPose {
  armX: number;
  armY: number;
  armZ: number;
  elbowX: number;
  spineX: number;
  spineY: number;
}

/**
 * 商贩追击非对称挥舞扫把打猫关键帧（高举蓄力 -> 极速斜劈下砸 -> 砸落微弹 -> 回抬），
 * 首尾姿态在周期端点完全闭合以保证零跳变连贯循环。
 */
export function evalBroomSwat(u: number, intensity = 0.6): BroomSwatPose {
  const k = Math.max(0, Math.min(1.25, intensity));
  const p = ((u % 1) + 1) % 1;
  const smooth = (x: number): number => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  const lerpPose = (a: BroomSwatPose, b: BroomSwatPose, t: number): BroomSwatPose => ({
    armX: a.armX + (b.armX - a.armX) * t,
    armY: a.armY + (b.armY - a.armY) * t,
    armZ: a.armZ + (b.armZ - a.armZ) * t,
    elbowX: a.elbowX + (b.elbowX - a.elbowX) * t,
    spineX: a.spineX + (b.spineX - a.spineX) * t,
    spineY: a.spineY + (b.spineY - a.spineY) * t,
  });

  const restPose: BroomSwatPose = {
    armX: -1.45,
    armY: 0.06,
    armZ: 0.24,
    elbowX: -0.24,
    spineX: 0.04,
    spineY: -0.06,
  };
  const peakPose: BroomSwatPose = {
    armX: -2.18 - 0.14 * k,
    armY: 0.14,
    armZ: 0.42 + 0.10 * k,
    elbowX: -0.46 - 0.12 * k,
    spineX: -0.05,
    spineY: -0.22 * (0.7 + 0.3 * k),
  };
  const hitPose: BroomSwatPose = {
    armX: -0.04 + 0.22 * k,
    armY: 0.08,
    armZ: 0.18,
    elbowX: -0.02,
    spineX: 0.26 + 0.12 * k,
    spineY: 0.24 * (0.7 + 0.3 * k),
  };
  const bouncePose: BroomSwatPose = {
    armX: hitPose.armX - 0.14,
    armY: 0.10,
    armZ: 0.24,
    elbowX: -0.10,
    spineX: hitPose.spineX - 0.05,
    spineY: hitPose.spineY * 0.7,
  };

  if (p < 0.42) {
    return lerpPose(restPose, peakPose, smooth(p / 0.42));
  }
  if (p < 0.64) {
    // 爆发斜劈：先加速后重重砸落
    const t = (p - 0.42) / 0.22;
    const snap = Math.min(1, Math.pow(t, 0.72) * (1 - 0.15 * Math.sin(t * Math.PI)) + 0.15 * t);
    return lerpPose(peakPose, hitPose, snap);
  }
  if (p < 0.78) {
    return lerpPose(hitPose, bouncePose, smooth((p - 0.64) / 0.14));
  }
  return lerpPose(bouncePose, restPose, smooth((p - 0.78) / 0.22));
}

const EMPTY_GUIDE: GuidePromptState = {
  active: false,
  step: 'none',
  stepIndex: 0,
  totalSteps: 3,
  steerDir: null,
  wallKey: null,
  slowMo: false,
  waitingForInput: false,
  message: '',
  highlightTarget: null,
  wallSpecial: null,
  holdProgress: 0,
};

const SEEN_ROPE_GUIDES_STORAGE_KEY = 'fishy_hajimi_seen_rope_guides_v1';

interface VendorPost { vendorRig: VendorRig }

interface StallEntity extends VendorPost {
  kind: StallKind;
  side: 'left' | 'right';
  variant: 0 | 1;
  planSeq: number;
  z: number;
  /** 摊位是否尚未被跳上 / 掀翻 */
  intact: boolean;
  /** 甩开该追击商贩时是否算偷到鱼（仅鱼摊为 true） */
  rewardsFish: boolean;
  /** 是否为「双倍大金鱼」鱼摊（吃掉 +2 条鱼） */
  isGoldenFish: boolean;
  /** 开局首摊（seq === 0）按 10% 概率抽签决定的金鱼标记 */
  planFirstGolden?: boolean;
  stallRig: FishStallRig;
  /** 仅金鱼摊借用第二个岗位；普通摊不持有第二套在场模型。 */
  partner?: VendorPost;
  vendorState: 'idle' | 'chasing' | 'exhausted';
  vendorX: number;
  vendorZ: number;
  enragedSprint: boolean;
  alertTimer: number;
  /** 已进入追击状态的持续时长（秒），防止极端后缘偷鱼刚落地就秒判甩脱白嫖得分 */
  chaseElapsed: number;
  spillActive: boolean;
  spillTime: number;
  /** 猫薄荷狂奔期间：整座摊位连桌带架旋转掀翻标志 */
  frenzyFlipped: boolean;
  frenzyFlipTime: number;
  frenzyFlipDir: number;
  animPhase: number;
  /** 0..1 发现被偷的惊跳与「!」弹出进度（1 = 已结束） */
  alertPop: number;
  /** 追击时头顶冒气计时 */
  steamTimer: number;
  /** 摊上鲜鱼偶尔扑腾的相位 */
  fishFlop: number;
  /** 05 云朵全街萌神触发的萌化愣神冷却 */
  charmedCooldown?: number;
}

type ChaseMode = 'alert' | 'pursuit' | 'orange' | 'leaf' | 'settled';
interface Chaser {
  kind: StallKind;
  mode: ChaseMode;
  /** 是否因猫咪嘴满引发民愤主动出击（与踩翻摊位触发的追兵共用回收与追击体系） */
  outrage?: boolean;
  recoveredItem?: MouthItem;
  x: number; z: number; yaw: number;
  flank: number; // 双老板从猫的两侧追，避免追近后两个模型完全重叠。
  age: number; modeTime: number; phase: number; swatPhase: number; swatStrike: number; steam: number;
  /** 被滚橙激怒的额外追击强度，出屏和摊位回收都不清除。 */
  anger: number;
  exitSide: number;
  countedActive: boolean;
  view?: ChaserView;
  /** 挥扫把前 0.28s 蓄力预警是否已触发及警示脉冲余时 */
  windupWarned?: boolean;
  windupPulse?: number;
  /** 只借用还没循环的原摊位模型，逻辑坐标始终独立。 */
  visualHome?: VendorPost;
  /** 创意 C：撒网蓄力倒计时与关联预警红圈 */
  netWindupTimer?: number;
  netHazard?: NetPoolItem;
  /** 05 云朵全街萌神造成的萌化愣神剩余秒数 */
  charmDazeTimer?: number;
  /** Outrage Fever / 满载地震波 集体扑倒眩晕剩余秒数 */
  feverFallTimer?: number;
}
interface ProduceThrow {
  kind: 'leaf' | 'orange'; target?: Chaser; targetBoss?: boolean; mesh: THREE.Group;
  x: number; z: number; age: number; duration: number; exitSide: number;
  ballistic?: boolean; vx?: number; vz?: number; hitBoss?: boolean;
}
interface CatnipPoolItem {
  rig: CatnipPotRig;
  active: boolean;
  x: number;
  z: number;
  phase: number;
}
interface NetPoolItem {
  rig: NetCastRig;
  active: boolean;
  state: 'windup' | 'landed';
  timer: number;
  maxTimer: number;
  x: number;
  z: number;
  radius: number;
  radiusX: number;
  radiusZ: number;
  startX: number;
  startY: number;
  startZ: number;
  arcHeight: number;
  trailTimer: number;
  ownerIsBoss: boolean;
  ownerChaser?: Chaser;
  triggered: boolean;
}
interface ClotheslinePoolItem {
  rig: ClotheslineRig;
  active: boolean;
  fromSide: 'left' | 'right';
  withObstacle: boolean;
  z: number;
}

interface PatrolEntity {
  rig: VendorRig;
  active: boolean;
  x: number;
  baseX: number;
  z: number;
  patrolAmp: number;
  patrolPhase: number;
  walkPhase: number;
  cueWarned?: boolean;
  /** 0 = 无；(0,1) 被猫撞到时压扁后仰的进度 */
  bump: number;
  /** 猫薄荷狂奔 2m 掀翻飞天计时：>0 表示正在腾空翻飞 */
  frenzyFlyTimer: number;
  frenzyFlyDir: number;
  frenzyFlyStartX: number;
  frenzyFlyStartZ: number;
}

interface WallObstacleEntity {
  mesh: THREE.Group;
  side: 'left' | 'right';
  noteTick: number;
  noteTime: number;
  contactTime: number;
  z: number;
  active: boolean;
  locked: boolean;
  cleared: boolean;
  hit: boolean;
}

interface CloudEntity {
  mesh: THREE.Group;
  baseX: number;
  y: number;
  z: number;
  driftPhase: number;
}

export interface GameCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onToast: (toast: ToastNotice) => void;
  onDamageFeedback?: (dir: DamageDirection, heavy: boolean) => void;
  onAudioVisualCue?: (kind: AudioVisualCueKind, side: AudioVisualCueSide) => void;
  isBankDeliveryInFlight?: () => boolean;
  prepareFinaleDoor?: (door: THREE.Group) => void;
  onFishEarned?: (delta: number, runFishEaten: number, mode: GameMode, level: number) => void;
  onBonusWalletFish?: (bonus: number) => void;
  onAchievementUnlock?: (id: AchievementId) => void;
  onLevelCleared?: (level: number, runFishEaten: number, clearTimeMs: number, stars: number) => LevelClearRecord | void;
  onEndlessFinished?: (runFishEaten: number, elapsedMs: number) => EndlessRunRecord | void;
  onRunFinished?: (runFishEaten: number) => void;
  onRunFailed?: (info: {
    level: number;
    mode: GameMode;
    score: number;
    duration_ms: number;
    step: CaughtKind;
  }) => void;
  onRequestRoguelikePick?: (choices: RoguelikeCardSpec[], state: { totalPicked: number; bankedFish: number }) => void;
  onFamilyMemoryStep?: (step: number) => void;
  onDailySpecialSettled?: (dateKey: string, runFishEaten: number) => void;
  getProgress?: () => {
    fishBalance: number;
    totalFishEarned: number;
    bestFish: number;
    currentLevel: number;
    highestLevelCleared: number;
    levelBestTimesMs: Record<number, number>;
    endlessBestFish: number;
    endlessBestTimeMs: number;
    selectedCat: CatId;
    talents?: ShopTalentLevels;
    familyMemoriesCount?: number;
    dailyBestFish?: Record<string, number>;
  };
}

export interface RunLaunchOptions {
  blindboxCards?: readonly RoguelikeCardId[];
  dailySpecial?: DailySpecialConfig | null;
}

type TimeOfDayKey = 'morning' | 'noon' | 'sunset' | 'dusk';

interface TimeOfDayPreset {
  sky: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunOffset: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  windowEmissive: string;
  windowIntensity: number;
  lanternColor: string;
  lanternEmissive: string;
  lanternIntensity: number;
}

const TIME_OF_DAY_PRESETS: Record<TimeOfDayKey, TimeOfDayPreset> = {
  morning: {
    sky: '#d8eae8',
    fogNear: 74,
    fogFar: 156,
    hemiSky: '#fffef8',
    hemiGround: '#a6b38f',
    hemiIntensity: 1.22,
    sunColor: '#fff5dc',
    sunIntensity: 2.68,
    sunOffset: [-17, 21, 14],
    fillColor: '#cce8ff',
    fillIntensity: 0.42,
    windowEmissive: '#5e4618',
    windowIntensity: 0.1,
    lanternColor: '#fff7de',
    lanternEmissive: '#ffe49e',
    lanternIntensity: 0.18,
  },
  noon: {
    sky: '#ecdfc2',
    fogNear: 74,
    fogFar: 156,
    hemiSky: '#fffdf5',
    hemiGround: '#a89872',
    hemiIntensity: 1.20,
    sunColor: '#fff6e5',
    sunIntensity: 2.78,
    sunOffset: [-13, 24, 15],
    fillColor: '#f4f7e8',
    fillIntensity: 0.4,
    windowEmissive: '#664a1a',
    windowIntensity: 0.16,
    lanternColor: '#fff5d6',
    lanternEmissive: '#ffd573',
    lanternIntensity: 0.25,
  },
  sunset: {
    sky: '#e8ae7c',
    fogNear: 54,
    fogFar: 124,
    hemiSky: '#ffd9a8',
    hemiGround: '#8c624a',
    hemiIntensity: 1.12,
    sunColor: '#ffaf60',
    sunIntensity: 2.48,
    sunOffset: [-20, 16, 13],
    fillColor: '#ffc4d8',
    fillIntensity: 0.38,
    windowEmissive: '#ffbd52',
    windowIntensity: 1.35,
    lanternColor: '#ffe79c',
    lanternEmissive: '#ffb638',
    lanternIntensity: 1.75,
  },
  dusk: {
    sky: '#221f42',
    fogNear: 48,
    fogFar: 116,
    hemiSky: '#7482c4',
    hemiGround: '#4c5684',
    hemiIntensity: 0.94,
    sunColor: '#dce6ff',
    sunIntensity: 1.06,
    sunOffset: [0.5, 28, 16],
    fillColor: '#a8bef4',
    fillIntensity: 0.68,
    windowEmissive: '#ffc658',
    windowIntensity: 2.95,
    lanternColor: '#fffbe6',
    lanternEmissive: '#ffd56a',
    lanternIntensity: 4.8,
  },
};

export type TitleCatIdleStyle = 'combo_loop';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smooth01(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

export class CatGoingOutGame {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly config: GameConfig;
  private readonly input: GameInput;
  private readonly callbacks: GameCallbacks;
  private readonly audio: GameAudio;
  private readonly textures: ProceduralTextureSet;
  private readonly mats: MaterialLibrary;
  private readonly geo = new GeometryTracker();
  private stallGeo = new GeometryTracker();

  private readonly hemi: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight = new THREE.DirectionalLight('#f4f7e8', 0.55);
  private readonly fillTarget = new THREE.Object3D();
  private readonly baseFillColor = new THREE.Color('#f4f7e8');
  private readonly introKeyColor = new THREE.Color('#ffe8c8');
  private readonly titleDuskCatColor = new THREE.Color('#ffd698');
  private readonly fillTargetPos = new THREE.Vector3();
  private readonly fillSourcePos = new THREE.Vector3();
  private readonly fillTargetGoal = new THREE.Vector3();
  private readonly fillSourceGoal = new THREE.Vector3();
  private readonly dayWhiteCol = new THREE.Color('#ffffff');
  private readonly duskLawnCol = new THREE.Color('#66737a');
  private readonly duskCanopyCol = new THREE.Color('#75808a');
  private readonly duskStreetCol = new THREE.Color('#7081a8');
  private readonly duskStoneCol = new THREE.Color('#97a7cc');
  private readonly dayCurbCol = new THREE.Color('#e4dfd0');
  private readonly duskCurbCol = new THREE.Color('#7887a8');
  private readonly dayCloudCol = new THREE.Color('#fbf9f0');
  private readonly duskCloudCol = new THREE.Color('#38366a');
  private baseFillIntensity = 0.55;
  private finaleFillBoost = 0;
  private lastNightFactor = 0;
  private titleNightDimFactor = 0;
  private currentTimeOfDayKey: TimeOfDayKey | '' = '';
  private readonly sunTarget: THREE.Object3D;
  private readonly sunBaseOffset = new THREE.Vector3(-13, 24, 15);
  private readonly shadowSpan = SHADOW_AND_CULLING_POLICY.shadowSpan;
  private shadowMapSize = 1024;
  private readonly lightForward = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private readonly todWorldUp = new THREE.Vector3(0, 1, 0);
  private readonly todColA = new THREE.Color();
  private readonly todColB = new THREE.Color();
  private readonly todSkyCol = new THREE.Color();
  private readonly projVec = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly vendorShadowProxyPool = new CharacterShadowProxyPool(32);
  private readonly vendorShadowProxySlots: HumanoidShadowProxySlot[] = Array.from({ length: 32 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    scaleXZ: 1,
    scaleY: 1,
  }));
  private lastWallReadyToBank = false;

  private readonly segments: Array<{ group: THREE.Group; z: number }> = [];
  private readonly muralRunSeed: number;
  private readonly stalls: StallEntity[] = [];
  private readonly stallPlanQueue = new StallPlanQueue(STALL_PLAN_BATCH_SIZE);
  private readonly freeStallRigs = new Map<string, FishStallRig[]>();
  private readonly freeVendorRigs = new Map<StallKind, VendorRig[]>();
  private readonly expiredStallsBuf: StallEntity[] = [];
  private stallReplenishedCount = 0;
  private readonly chasers: Chaser[] = [];
  private readonly chaserAtStall = new Map<VendorPost, Chaser>();
  private readonly freeGoldPosts: VendorPost[] = [];
  private readonly produceThrows: ProduceThrow[] = [];
  private activeChaserCount = 0;
  private chaserHitGrace = 0;
  /** 仅真实被商贩/总管打掉食物触发的无敌闪烁计时（正常下墙 0.85s 缓冲不触发闪烁） */
  private chaserHitFlashTimer = 0;
  private chaserMarkerTick = 0;
  private chaserVisuals?: ChaserVisuals;
  private fallbackVendorPending = false;
  private fallbackUpgradeTimer = 0;
  private readonly chaserMarkers = new ChaserMarkers();
  private readonly chaserFrustum = new THREE.Frustum();
  private readonly chaserClipMatrix = new THREE.Matrix4();
  private readonly chaserBounds = new THREE.Sphere(new THREE.Vector3(), 1.72);
  private readonly patrols: PatrolEntity[] = [];
  private readonly wallObstacles: WallObstacleEntity[] = [];
  private readonly wallPlanQueue = new WallPlanQueue(WALL_PLAN_QUEUE_SIZE);
  private readonly clouds: CloudEntity[] = [];
  private readonly finaleCatDoor: FinaleCatDoorRig;
  private readonly horizonBackdrop: HorizonBackdropHandle;
  private readonly wallElectricArcs: WallElectricArcSystem;
  private readonly catLightningArcs = new CatLightningArcSystem();
  private readonly outrageRing: OutrageAggroRing;
  /** 全部粒子共用一个实例化网格（一次绘制调用），对象池复用 */
  private readonly fx: ParticlePool;
  private readonly floatScore: FloatingScore;
  private readonly shake: CameraShake;
  private readonly reducedMotion: boolean;
  private reduceFlashing = false;
  private cameraShakeEnabled = true;
  private wallAudioOffsetSec = 0;
  private relaxedWallBeat = false;
  private easyParkourMode = false;
  private readonly vendorBarks = new VendorBarkOverlay();

  // 肉鸽 / 盲盒能力卡、护鱼免丢、带电闪电墙、形态进化、每日特供与 Outrage Fever 状态
  private activeCardStacks: ActiveCardStacks = {};
  private activeCardOrder: RoguelikeCardId[] = [];
  private roguelikePickPending = false;
  private nextRoguelikeMilestoneFish = ROGUELIKE_FISH_MILESTONE;
  private bonusTimeLimitSec = 0;
  private fishImmunityCharges = 0;
  private electricWallCharges = 0;
  private pendingBogoFish = 0;
  private electricWallDashActive = false;
  private electricWallDashTimer = 0;
  private electricWallCruiseSpeed = 24;
  private autoOrangeCooldown = 0;
  private armorShieldCount = 0;
  private wallGraceShieldCount = 0;
  private dailySpecial: DailySpecialConfig | null = null;
  private lastEndlessDailyConfig: DailySpecialConfig | null = null;
  private dailyRng: (() => number) | null = null;
  private outrageFeverTimer = 0;
  private outrageFeverFreezeTimer = 0;
  private goldenFishStolenCount = 0;
  private outrageCount = 0;
  private shockSurvivedCount = 0;
  private bestSingleHaulCount = 0;
  private autoSnatchCooldown = 0;
  private lastAutoSnatchStall: StallEntity | null = null;
  private firstFamilyMemoryEmitted = false;
  private evolutionTier: 0 | 1 | 2 = 0;
  private catEvolutionScale = 1.0;

  private cat: CatRig;
  private readonly catFootHaloTex: THREE.CanvasTexture;
  private readonly catFootHaloMat: THREE.MeshBasicMaterial;
  private readonly catFootHalo: THREE.Mesh;
  private activeCatId: CatId = DEFAULT_CAT_ID;
  private shopShowcase = false;
  private shopSpinOffset = 0;
  private titleIdleStyle: TitleCatIdleStyle = 'combo_loop';
  private freezeTitleCameraSway = false;
  private forceFullIdleMotion = false;
  private inspectMode: 'front' | 'side' | 'back' | 'wall' | null = null;
  private readonly cameraTarget = new THREE.Vector3(0, 1.1, -3.8);

  private phase: GamePhase = 'title';
  private ready = false;
  private frameCount = 0;

  // 猫咪物理、镜头滚动基准与路人阻挡后推状态
  private catX = 0;
  private catY = 0;
  private catZ = 0;
  private cameraAnchorZ = 0;
  private speed = 0;
  private readonly gait = new CatGait();
  private idleTime = 0;
  private playTime = 0;
  private passerbyToastCooldown = 0;
  private patrolContact: PatrolEntity | null = null;
  private pushedByPasserby = false;
  private pushBackOffset = 0;
  private wallChaseWarnCooldown = 0;
  private stealLimitToastCooldown = 0;
  private outrageToastCooldown = 0;
  private outrageAlertSfxCooldown = 0;
  private wasOutrageActive = false;

  // 嘴里货物按取得顺序堆叠，鱼篮只保存成功送回的鱼数。
  private readonly loot = new RunLoot();
  private creditedRun = false;
  private creditedNetFish = 0;
  private runSeq = 0;
  private revivedThisRun = false;
  private reviveGraceTimer = 0;
  private pendingBonusFish = 0;
  private get carryingFish(): boolean { return this.loot.fishValue > 0; }
  private get carryingGoldenFish(): boolean { return this.loot.top === 'gold'; }
  /** 当前角色嘴里最多同时叼几件食物（普通鱼、双倍金鱼、面包各计 1 件；水果和蔬菜不占槽位）。 */
  private get stealCapacity(): number {
    const base = getCatDefinition(this.activeCatId).stealCapacity;
    const cardBonus = (this.activeCardStacks.bottomless_stomach ?? 0) * 2;
    const dailyBonus = this.dailySpecial?.theme.startingBonusFishSlots ?? 0;
    return Math.max(1, base + cardBonus + dailyBonus);
  }
  private getShopTalents(): ShopTalentLevels {
    return this.callbacks.getProgress?.()?.talents ?? createDefaultTalentLevels();
  }
  private getCardStack(id: RoguelikeCardId): number {
    return this.activeCardStacks[id] ?? 0;
  }
  private getEvolutionScale(): number {
    return computeEvolutionTier(totalActiveCardCount(this.activeCardStacks)).scaleMul;
  }
  private syncEvolutionTier(announce = true): void {
    const info = computeEvolutionTier(totalActiveCardCount(this.activeCardStacks));
    const prevTier = this.evolutionTier;
    this.evolutionTier = info.tier;
    this.catEvolutionScale = info.scaleMul;
    this.cat.root.scale.setScalar(info.scaleMul);
    if (announce && info.tier > prevTier) {
      this.audio.playBigHaul();
      this.shake.add(0.24);
      this.spawnBurst(this.catX, this.catY + 0.8, this.catZ, 'lightning', 18);
      this.spawnBurst(this.catX, this.catY + 0.9, this.catZ, 'star', 14);
      this.floatScore.show(
        info.tier >= 2 ? L('终极形态：菜市场霸主！', 'APEX EVOLUTION!') : L('形态进化！金色电光！', 'EVOLVED! GOLD AURA!'),
        this.catX,
        this.catY + 1.85,
        this.catZ,
      );
      this.emitToast(
        info.tier >= 2
          ? L('集齐 6 张秘籍！进化为【终极菜市场霸主】！', '6 Cards! Evolved into Apex Market Overlord!')
          : L('集齐 3 张秘籍！体格进化 + 金色霸主电弧觉醒！', '3 Cards! Evolved with Golden Lightning Aura!'),
        'score',
      );
    }
  }
  /** 嘴里食物槽已满：不能再上鱼摊或面包摊，但可经过或主动踩水果/蔬菜摊反制，或被抢回/送鱼腾出槽位后继续上桌。 */
  private get stealLimitReached(): boolean {
    return this.loot.isFull(this.stealCapacity);
  }
  private resolveWallBeatKeyHints(): WallBeatKeyHints | undefined {
    const probe = this.input as {
      getGuideActionBadge?: (action: 'wallLeft' | 'wallRight' | 'wallUp' | 'dropWall') => string;
    };
    if (typeof probe.getGuideActionBadge !== 'function') return undefined;
    return {
      left: probe.getGuideActionBadge('wallLeft'),
      right: probe.getGuideActionBadge('wallRight'),
      up: probe.getGuideActionBadge('wallUp'),
      down: probe.getGuideActionBadge('dropWall'),
    };
  }
  /** 跳上墙全过程（含扑向安全墙和飞向电墙）以及墙头奔跑期间对地面/墙根攻击完全免疫。 */
  private isWallImmune(): boolean {
    return this.onWall || this.pendingElectrocuteSide !== null;
  }
  /** 嘴里叼着的鱼与面包总数达到当前猫咪容量上限时激发 10m 民愤（踩水果摊、蔬菜摊不占嘴部容量也不激发民愤）。 */
  private isOutrageActive(): boolean {
    if (this.phase !== 'playing' || this.levelClearPending || this.isWallImmune()) return false;
    return this.stealLimitReached;
  }
  private get outrageAggroRadius(): number {
    return Math.max(4, this.config.outrageAggroRadius ?? CatGoingOutGame.DEFAULT_OUTRAGE_AGGRO_RADIUS);
  }
  private getOutrageChaserCount(): number {
    let count = 0;
    for (const c of this.chasers) {
      if (c.outrage && c.mode !== 'settled') count++;
    }
    return count;
  }
  private fishStallSpawnCounter = 0;
  private tableLeapStage: 'none' | 'up' | 'down' = 'none';
  private tableLeapStall: StallEntity | null = null;
  private tableHopCount = 0;
  private hopTableBufferTimer = 0;
  private climbWallBufferTimer = 0;
  private nearHopStall: StallEntity | null = null;
  private spilledStalls = 0;
  private wrongStallsHit = 0;

  // 跳跃/跌落插值
  private transitionActive = false;
  private transitionTimer = 0;
  private transitionDuration = 0.25;
  private transStartX = 0;
  private transStartY = 0;
  private transEndX = 0;
  private transEndY = 0;
  private transArcHeight = 1.1;

  // 围墙防盗网蛇形穿梭、按速加速与变白闪电状态
  private static readonly WALL_ELECTRIFY_AFTER_LAND_SEC = 0.5;
  private static readonly DEFAULT_OUTRAGE_AGGRO_RADIUS = 10;
  private static readonly MAX_ENDLESS_ACTIVE_CHASERS = 8;
  private onWall = false;
  private wallSide: WallSide = 'none';
  private electrifiedWallSide: WallSide = 'none';
  private pendingElectrifyWallSide: WallSide = 'none';
  private pendingElectrifyDelay = -1;
  private shownWallElectrifyTip = false;
  private wallVisits = 0;
  private wallRun: {
    hud: WallRhythmHud;
    notes: WallNote[];
    tickSeconds: number;
    cursor: number;
    time: number;
    travelTime: number;
    wallStartZ: number;
    wallCruiseSpeed: number;
    extraSprintZ: number;
    jumpAt: number;
    jumpApexAt: number;
    jumpFallDuration: number;
    jumpStartHeight: number;
    jumpDuration: number;
    goAt: number;
    cueStage: number;
    tutorialMode: boolean;
    waitingForKey: boolean;
    missCount: number;
    lastHitKey: WallKey | null;
    lastDevice?: ActiveInputDevice;
    hasClothesline: boolean;
    clotheslineWithObstacle: boolean;
    clotheslineItem: ClotheslinePoolItem | null;
    ropeCrossing: boolean;
    ropePhase: 'none' | 'holding' | 'await_jump' | 'vaulting' | 'done' | 'aborted';
    ropeHoldKey: WallKey | null;
    ropeHoldStartTime: number;
    ropeHoldEndTime: number;
    ropeHoldProgress: number;
    ropeLastHeldTime: number;
    ropeVaultStartTime: number;
    ropeVaultEndTime: number;
    hudHeldKey: WallKey | null;
    guidePauseKind: 'none' | 'rope_hold' | 'rope_sheet';
    guideCrossTriggered: boolean;
    guideSheetTriggered: boolean;
    ropeFromSide: 'left' | 'right';
    ropeToSide: 'left' | 'right';
    ropeStartTime: number;
    ropeEndTime: number;
    ropeCrossed: boolean;
    ropeObstacleCleared: boolean;
  } | null = null;
  private perfectDashTimer = 0;
  private shockedThisRun = false;
  private fruitHitCount = 0;

  // 四大关卡机制与无限事件轮换对象池与运行时状态
  private mechMats!: StageMechanicMaterials;
  private readonly catnipPots: CatnipPoolItem[] = [];
  private readonly netHazards: NetPoolItem[] = [];
  private readonly clotheslines: ClotheslinePoolItem[] = [];
  private bossRig!: VendorRig;
  private finaleBossBasin!: FinaleBossBasinRig;
  private bossChargeLaneRig!: BossChargeLaneRig;
  private bossShockwaveRig!: BossShockwaveRig;
  private readonly catnipState: CatnipState = { frenzyTimer: 0, groggyTimer: 0 };
  private catnipCooldownTimer = 0;
  private catnipPickups = 0;
  private catnipKnocks = 0;
  private ropeCrossCount = 0;
  private netGlobalCooldown = 3.2;
  private netCounters = 0;
  private netHits = 0;
  private bossActive = false;
  private bossState: BossPhaseState = 'inactive';
  private bossAttack: BossAttackState = 'none';
  private bossStateTimer = 0;
  private bossAttackCooldown = 1.8;
  private bossCycleIndex = 0;
  private bossChargeLaneX = 0;
  private bossWaveActive = false;
  private bossWaveOriginX = 0;
  private bossWaveOriginZ = 0;
  private bossWaveRadius = 0;
  private bossWaveMaxRadius = 24;
  private bossWaveSpeed = 25;
  private bossWaveHit = false;
  private bossX = 0;
  private bossZ = 0;
  private bossYaw = 0;
  private bossPhase = 0;
  private bossHp = 10;
  private bossMaxHp = 10;
  private bossHits = 0;
  private bossSpawnGrace = 0;
  private bossEntryTimer = 0;
  private endlessBossPursuitSec = 0;
  private bossStaggers = 0;
  private bossInvincibleToastCooldown = 0;
  private bossSplashPlayed = false;
  private bossWindowWasOpen = false;
  private endlessBossQuakeActive = false;
  private endlessBossQuakeTimer = 0;
  private endlessBossQuakeStomps = 0;
  private bossIntroActive = false;
  private bossIntroTime = 0;
  private bossIntroStompCount = 0;
  private bossIntroSmokeTimer = 0;
  private bossSmokeTimer = 0;
  private bossSwatPhase = 0;
  private bossSwatStrike = 0;
  private bossNearWarned = false;
  private bossPursuitRamp = 0;
  private readonly quakeState: SpringQuakeState = createSpringQuakeState();
  private lastEndlessStage: 0 | 1 | 2 | 3 | 4 = 0;
  private mechGlowPulse = 0;
  private wallCombo = 0;
  private wallBoost = false;
  private wallBoostTimer = 0;
  private wallTapRate = 0;
  private wallDustTimer = 0;
  private lastWallTapTime = -10;
  private hudDirty = false;
  private snakeMorph = 0;
  private snakeWavePhase = 0;
  private lightningLevel = 0;
  private lightningSparkTimer = 0;
  /** 闪电档位：0 普通 / 1 闪电加速 / 2 白色闪电（带回差，驱动变身音效） */
  private lightningTier = 0;
  private lightningFxCooldown = 0;
  private snakeOffset = 0;
  private snakeTargetOffset = 0;
  private catYaw = 0;
  private catRoll = 0;

  // 动效状态：弹性挤压、跳跃俯仰、眨眼、吃鱼、被抓定格与镜头推近
  private squash = 0;
  private squashVel = 0;
  private bodyPitch = 0;
  private earFlop = 0;
  private prevCatY = 0;
  private blinkTimer = 2.4;
  private blinkT = -1;
  private chompTimer = 0;
  private chompBite = -1;
  private mouthFishPop = 1;
  private mouthOpen = 0;
  private debugMouthOverride: number | null = null;
  private hitStop = 0;
  private catchZoom = 0;
  private runDustTimer = 0;
  private titleIntroTimer = 0;
  private titleYawBlend = 0;
  private coverShowcase = false;
  private coverShowcaseMode: 'wide' | 'square' | 'auntie' | 'auntieTop' = 'wide';
  private cameraInitialized = false;
  private readonly cameraBasePos = new THREE.Vector3();
  private readonly desiredCamPos = new THREE.Vector3();
  private readonly desiredCamTarget = new THREE.Vector3();
  private readonly focusVec = new THREE.Vector3();
  private readonly shadowCenter = new THREE.Vector3();
  private readonly shadowSnapped = new THREE.Vector3();

  private stunned = false;
  private stunRemaining = 0;
  private electrocuted = false;
  private electrocuteTimer = 0;
  private electrocuteSide: 'left' | 'right' = 'left';
  private electrocuteShockPhase = 0;
  private pendingElectrocuteSide: 'left' | 'right' | null = null;
  private wallElectricSparkTimer = 0;
  private electrocuteSparkTimer = 0;
  private caught = false;
  private caughtKind: CaughtKind | undefined = undefined;
  private caughtReason = '';

  // 关卡、模式、倒计时、鲜鱼进度与第一关实操引导状态
  private gameMode: GameMode = 'stage';
  private currentLevelConfig: LevelConfig = getLevelConfig(1);
  // 兼容旧 HUD/存档字段名；游戏中始终是当前可结算的净鱼数。
  private get levelFishEaten(): number { return this.loot.bankedFish + this.loot.fishValue; }
  private debugCheatedRun = false;
  private bestFish = 0;
  private endlessBestFishCache = 0;
  private endlessRunStartBestFish = 0;
  private endlessSpeedBonus = 0;
  private speedMultiplier = 1;
  private peakSpeedMultiplier = 1;
  private lastSpeedMilestone = 0;
  private isNewEndlessRecord = false;
  private endlessRecordToastShown = false;
  private distance = 0;
  private fishStolen = 0;
  private hate = 0;
  private escapedCount = 0;
  private escapeProgress = 0;
  private timeRemaining = 0;
  private elapsedMs = 0;
  private clearTimeMs = 0;
  private bestLevelTimeMs = 0;
  private isNewTimeRecord = false;
  private runBonusFishTotal = 0;
  private runStunCount = 0;
  private runHitCount = 0;
  private runFishLostCount = 0;
  private clearStars = 0;
  private clearStarEval: LevelStarEvalResult | null = null;
  private clearTimeRemainingSec = 0;
  private startCountdownTimer = 0;
  private lastCountdownStep = -1;
  private lastUrgentSec = -1;
  private waitingClearHate = false;
  private clearHateWarned = false;
  private levelClearPending = false;
  private levelClearDelay = 0;
  private finalBankPresented = false;
  private finaleCutsceneActive = false;
  private finaleCutsceneTime = 0;
  private finalePortalZ = 0;
  private finaleWhiteFade = 0;

  // 第一关交互式实操引导状态机
  private guideState: GuidePromptState = { ...EMPTY_GUIDE };
  private choiceRemaining = 0;
  private wallDropGuideCooldown = 0;
  private guideTimeScale = 1;
  private peddlerCueTimer = 0;
  private goldenRushTriggered = false;
  private goldenRushTimer = 0;

  // HUD 节流与生命周期
  private toastSeq = 0;
  private hudTimer = 0;
  private disposed = false;
  private readonly catShopEnabled: boolean;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    config: GameConfig,
    input: GameInput,
    callbacks: GameCallbacks,
    options: {
      maxAnisotropy?: number;
      initialCatId?: CatId;
      catShopEnabled?: boolean;
      muralSeed?: number;
      textures?: ProceduralTextureSet;
      deferSegments?: boolean;
      audio?: GameAudio;
    } = {},
  ) {
    this.scene = scene;
    this.camera = camera;
    this.config = config;
    this.input = input;
    this.callbacks = callbacks;
    this.audio = options.audio ?? new GameAudio();
    this.catShopEnabled = options.catShopEnabled ?? true;
    this.easyParkourMode = input.platform === 'mobile';

    this.bestFish = callbacks.getProgress?.().bestFish ?? 0;
    this.currentLevelConfig = getLevelConfig(callbacks.getProgress?.().currentLevel ?? 1);
    this.activeCatId = options.initialCatId ?? this.getEffectiveSelectedCatId();

    // 暖奶油日光天幕与柔和远景雾（呼应绘本微缩风：雾远边界远低于远裁面，保证尽头完全融于天色无硬截断）
    this.scene.background = new THREE.Color(config.background);
    this.scene.fog = new THREE.Fog(config.background, 58, 132);
    this.camera.far = 225;
    this.camera.updateProjectionMatrix();

    // 柔和奶油日光三点布光
    this.hemi = new THREE.HemisphereLight('#fffdf5', '#a89872', 1.06);
    this.scene.add(this.hemi);

    this.fillLight.position.set(12, 13, 16);
    this.scene.add(this.fillTarget);
    this.fillLight.target = this.fillTarget;
    this.scene.add(this.fillLight);

    this.sunLight = new THREE.DirectionalLight('#fff6e5', 2.65);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    const halfSpan = this.shadowSpan / 2;
    this.sunLight.shadow.camera.left = -halfSpan;
    this.sunLight.shadow.camera.right = halfSpan;
    this.sunLight.shadow.camera.top = halfSpan;
    this.sunLight.shadow.camera.bottom = -halfSpan;
    this.sunLight.shadow.camera.near = SHADOW_AND_CULLING_POLICY.shadowCameraNear;
    this.sunLight.shadow.camera.far = SHADOW_AND_CULLING_POLICY.shadowCameraFar;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.shadow.radius = 1.8;

    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunLight);

    // 光空间正交基（用于阴影纹素量化，避免跑酷前进时投影闪烁）
    this.lightForward.copy(this.sunBaseOffset).negate().normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    this.lightRight.crossVectors(this.lightForward, worldUp).normalize();
    this.lightUp.crossVectors(this.lightRight, this.lightForward).normalize();

    const aniso = options.maxAnisotropy ?? 1;
    this.textures = options.textures ?? createProceduralTextures({ anisotropy: aniso });
    this.mats = createMaterialLibrary(this.textures, aniso);

    this.reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    this.reduceFlashing = this.reducedMotion;
    this.cameraShakeEnabled = !this.reducedMotion;
    this.fx = new ParticlePool(280);
    this.scene.add(this.fx.mesh, this.fx.softMesh);
    this.floatScore = new FloatingScore();
    this.scene.add(this.floatScore.sprite);
    this.shake = new CameraShake(this.reducedMotion ? 0 : 1);

    // 每段独立实例化构成环形街景闭环，确保跨段粉笔画与稀疏树位顺滑衔接不重样。
    this.muralRunSeed = options.muralSeed ?? Math.floor(Math.random() * 100000);
    if (!options.deferSegments) {
      this.buildNextStreetSegments(WORLD_METRICS.SEGMENT_COUNT);
    }

    // 构建主角脚下双层同心接触暗影 + 柔暖定位光环（NormalBlending：白昼内圈暖褐稳托剪影，夜晚外圈金环清晰高亮）
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 64;
    haloCanvas.height = 64;
    const hctx = haloCanvas.getContext('2d')!;
    const hGrad = hctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    hGrad.addColorStop(0.0, 'rgba(58, 34, 14, 0.72)');
    hGrad.addColorStop(0.36, 'rgba(58, 34, 14, 0.34)');
    hGrad.addColorStop(0.46, 'rgba(58, 34, 14, 0.08)');
    hGrad.addColorStop(0.54, 'rgba(255, 236, 172, 0.36)');
    hGrad.addColorStop(0.72, 'rgba(255, 236, 172, 0.62)');
    hGrad.addColorStop(0.88, 'rgba(255, 236, 172, 0.18)');
    hGrad.addColorStop(1.0, 'rgba(255, 236, 172, 0)');
    hctx.fillStyle = hGrad;
    hctx.fillRect(0, 0, 64, 64);
    this.catFootHaloTex = new THREE.CanvasTexture(haloCanvas);
    this.catFootHaloTex.colorSpace = THREE.SRGBColorSpace;
    this.catFootHaloMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: this.catFootHaloTex,
      transparent: true,
      opacity: 0.58,
      blending: THREE.NormalBlending,
      depthWrite: false,
    });
    const haloGeo = this.geo.track(new THREE.PlaneGeometry(2.35, 2.35));
    haloGeo.rotateX(-Math.PI / 2);
    this.catFootHalo = new THREE.Mesh(haloGeo, this.catFootHaloMat);
    this.catFootHalo.position.set(0, 0.014, 0);
    this.catFootHalo.renderOrder = 1;
    this.catFootHalo.castShadow = false;
    this.catFootHalo.receiveShadow = false;

    this.cat = createDetailedCatModel(this.activeCatId, this.mats);
    this.attachCatAccessories();
    this.scene.add(this.cat.root);

    // 构建当前关卡对应的市井商贩池（不同关卡动态切换鱼摊与错摊编排）
    this.rebuildStallsForLevel(this.currentLevelConfig);

    // 构建道路中央漫步行人池（按关卡配置决定启用数量；第 1 关禁用无干扰）
    for (let i = 0; i < 3; i++) {
      const rig = this.buildVendorRig(this.geo, (i % 2) as 0 | 1, true, 'fish');
      this.scene.add(rig.root);
      this.patrols.push({
        rig,
        active: true,
        x: 0,
        baseX: 0,
        z: -56 - i * 54,
        patrolAmp: i === 0 ? 0.16 : 1.15,
        patrolPhase: i * 1.7,
        walkPhase: i * 1.7,
        cueWarned: false,
        bump: 0,
        frenzyFlyTimer: 0,
        frenzyFlyDir: 1,
        frenzyFlyStartX: 0,
        frenzyFlyStartZ: 0,
      });
    }

    // 同时预告当前谱面的上箭头，并保留刚跨过的横栏直至出镜（预留 6 枚池位避免连续上墙抢占）。
    for (let i = 0; i < 6; i++) {
      const mesh = createWallObstacleModel(this.mats, this.geo);
      mesh.visible = false;
      this.scene.add(mesh);
      this.wallObstacles.push({
        mesh,
        side: i % 2 === 0 ? 'left' : 'right',
        noteTick: 0,
        noteTime: 0,
        z: -50 - i * 48,
        contactTime: 0,
        active: false,
        locked: false,
        cleared: false,
        hit: false,
      });
    }

    // 构建飘浮在平视天际高空的柔和粘土白云（收敛横向带位置，避免竖屏边缘硬切半朵白云）
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const mesh = createCloudMesh(this.mats, this.geo, 0.86 + (i % 3) * 0.2);
      const baseX = side * (6.2 + (i % 3) * 4.4);
      const y = 16.0 + (i % 2) * 2.2;
      const z = -42 - i * 24;
      mesh.position.set(baseX, y, z);
      this.scene.add(mesh);
      this.clouds.push({ mesh, baseX, y, z, driftPhase: i * 1.3 });
    }

    // 第 10 关终章死胡同白光猫洞（平时隐藏，通关第 10 关时现身在道路尽头）
    this.finaleCatDoor = createFinaleCatDoorModel(this.mats, this.geo);
    this.scene.add(this.finaleCatDoor.root);

    // 街道远端低饱和远山与屋脊剪影（消除尽头雾切硬边）
    this.horizonBackdrop = createHorizonBackdrop(this.geo);
    this.scene.add(this.horizonBackdrop.group);

    // 围墙栏杆头蓝色高压电流系统与满嘴民愤贴地范围圈
    this.wallElectricArcs = new WallElectricArcSystem();
    this.scene.add(this.wallElectricArcs.root);
    this.outrageRing = new OutrageAggroRing();
    this.scene.add(this.outrageRing.root);
    this.scene.add(this.vendorShadowProxyPool.mesh);

    // 四大新机制预分配对象池（全程零动态分配，平时隐藏不耗 Draw Calls）
    this.mechMats = createStageMechanicMaterials();
    for (let i = 0; i < 3; i++) {
      const rig = createCatnipPotVisual(this.mechMats, this.geo);
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.catnipPots.push({ rig, active: false, x: 0, z: -24, phase: i * 1.1 });
    }
    for (let i = 0; i < 3; i++) {
      const rig = createNetCastVisual(this.mechMats, this.geo);
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.netHazards.push({
        rig,
        active: false,
        state: 'windup',
        timer: 0,
        maxTimer: 1,
        x: 0,
        z: 0,
        radius: STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL,
        radiusX: STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL,
        radiusZ: STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL,
        startX: 0,
        startY: 1.85,
        startZ: 0,
        arcHeight: 4.6,
        trailTimer: 0,
        ownerIsBoss: false,
        triggered: false,
      });
    }
    for (let i = 0; i < 2; i++) {
      const rig = createClotheslineVisual(this.mats, this.mechMats, this.geo);
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.clotheslines.push({ rig, active: false, fromSide: 'left', withObstacle: false, z: 0 });
    }
    this.bossRig = this.buildVendorRig(this.geo, 0, false, 'fish', 'boss');
    attachBossAccessories(this.bossRig, this.mechMats, this.geo);
    this.bossRig.root.scale.setScalar(STAGE_MECHANIC_TUNING.BOSS_SCALE);
    this.bossRig.root.visible = false;
    this.scene.add(this.bossRig.root);

    this.finaleBossBasin = createFinaleBossBasinVisual(this.mats, this.mechMats, this.geo);
    this.finaleBossBasin.root.visible = false;
    this.scene.add(this.finaleBossBasin.root);

    this.bossChargeLaneRig = createBossChargeLaneVisual(this.mechMats, this.geo);
    this.bossChargeLaneRig.root.visible = false;
    this.scene.add(this.bossChargeLaneRig.root);

    this.bossShockwaveRig = createBossShockwaveVisual(this.mechMats, this.geo);
    this.bossShockwaveRig.root.visible = true;
    this.scene.add(this.bossShockwaveRig.root);

    this.resetWorld('title');
  }

  /** 按批增量构建并安置街景段，拆分冷启主线程峰值并保持全部完成后再同步远景视锥状态。 */
  buildNextStreetSegments(batchCount = 2): boolean {
    const target = Math.min(
      WORLD_METRICS.SEGMENT_COUNT,
      this.segments.length + Math.max(1, batchCount),
    );
    while (this.segments.length < target) {
      const idx = this.segments.length;
      const seg = createStreetSegment(this.mats, this.geo, idx, this.muralRunSeed);
      const z = WORLD_METRICS.SEGMENT_LENGTH * (0.5 - idx);
      seg.position.set(0, 0, z);
      this.scene.add(seg);
      this.segments.push({ group: seg, z });
    }
    if (this.segments.length >= WORLD_METRICS.SEGMENT_COUNT) {
      this.syncVendorShadowDetail();
      return false;
    }
    return true;
  }

  /** 确保开局前全量 9 段循环街景全部建造完成，严防首帧异步建段遗漏。 */
  ensureAllSegmentsBuilt(): void {
    while (this.buildNextStreetSegments(WORLD_METRICS.SEGMENT_COUNT)) {
      /* 同步补齐余下街段 */
    }
  }

  private clearStallModels(): void {
    for (const s of this.stalls) {
      s.stallRig.root.removeFromParent();
      releaseVendorRig(s.vendorRig);
      if (s.partner) releaseVendorRig(s.partner.vendorRig);
    }
    for (const post of this.freeGoldPosts) releaseVendorRig(post.vendorRig);
    for (const list of this.freeStallRigs.values()) {
      for (const rig of list) rig.root.removeFromParent();
    }
    for (const list of this.freeVendorRigs.values()) {
      for (const rig of list) releaseVendorRig(rig);
    }
    this.freeStallRigs.clear();
    this.freeVendorRigs.clear();
    this.stalls.length = this.freeGoldPosts.length = 0;
    this.stallGeo.dispose();
  }

  private stallRigPoolKey(side: 'left' | 'right', kind: StallKind, variant: 0 | 1): string {
    return kind === 'fish' ? `${side}:fish:${variant}` : `${side}:${kind}:0`;
  }

  private acquireStallRig(side: 'left' | 'right', kind: StallKind, variant: 0 | 1): FishStallRig {
    const key = this.stallRigPoolKey(side, kind, variant);
    const bucket = this.freeStallRigs.get(key);
    if (bucket && bucket.length > 0) {
      const rig = bucket.pop()!;
      if (!rig.root.parent) this.scene.add(rig.root);
      return rig;
    }
    const rig = createFishStallModel(this.mats, this.stallGeo, side, kind === 'fish' ? variant : 0, kind);
    this.scene.add(rig.root);
    return rig;
  }

  private releaseStallRig(side: 'left' | 'right', kind: StallKind, variant: 0 | 1, rig: FishStallRig): void {
    rig.root.visible = false;
    rig.root.removeFromParent();
    const key = this.stallRigPoolKey(side, kind, variant);
    let bucket = this.freeStallRigs.get(key);
    if (!bucket) {
      bucket = [];
      this.freeStallRigs.set(key, bucket);
    }
    bucket.push(rig);
  }

  private acquireVendorRig(kind: StallKind, variant: 0 | 1): VendorRig {
    const bucket = this.freeVendorRigs.get(kind);
    if (bucket && bucket.length > 0) {
      const glbIdx = bucket.findIndex((r) => r.isGlbBacked);
      const rig = glbIdx >= 0 ? bucket.splice(glbIdx, 1)[0] : bucket.pop()!;
      if (!rig.root.parent) this.scene.add(rig.root);
      return rig;
    }
    const rig = this.buildVendorRig(this.stallGeo, variant, false, kind);
    this.scene.add(rig.root);
    return rig;
  }

  private releaseVendorRigToPool(kind: StallKind, rig: VendorRig): void {
    rig.root.visible = false;
    rig.angryBrows.visible = false;
    rig.alertMark.visible = false;
    rig.root.removeFromParent();
    let bucket = this.freeVendorRigs.get(kind);
    if (!bucket) {
      bucket = [];
      this.freeVendorRigs.set(kind, bucket);
    }
    bucket.push(rig);
  }

  private applyStallPlan(stall: StallEntity, plan: PrecomputedStallPlan): void {
    this.detachBorrower(stall);
    if (stall.partner) {
      this.detachBorrower(stall.partner);
      stall.partner.vendorRig.root.visible = false;
      stall.partner.vendorRig.root.removeFromParent();
      this.freeGoldPosts.push(stall.partner);
      stall.partner = undefined;
    }

    const oldRigKey = this.stallRigPoolKey(stall.side, stall.kind, stall.variant);
    const nextRigKey = this.stallRigPoolKey(plan.side, plan.kind, plan.variant);
    if (oldRigKey !== nextRigKey) {
      this.releaseStallRig(stall.side, stall.kind, stall.variant, stall.stallRig);
      stall.stallRig = this.acquireStallRig(plan.side, plan.kind, plan.variant);
    }
    if (stall.kind !== plan.kind) {
      this.releaseVendorRigToPool(stall.kind, stall.vendorRig);
      stall.vendorRig = this.acquireVendorRig(plan.kind, plan.variant);
    }

    stall.kind = plan.kind;
    stall.side = plan.side;
    stall.variant = plan.variant;
    stall.planSeq = plan.seq;
    stall.planFirstGolden = Boolean(plan.firstStallGolden);
    stall.frenzyFlipDir = plan.side === 'left' ? -1 : 1;
  }

  /** 在开局前确保各类摊台及商贩模型池具备隐藏备用件，跑动途中补摊零实时新建几何与着色器编译。 */
  private prewarmStallPools(): void {
    const stallSpecs: ReadonlyArray<readonly [StallKind, 0 | 1]> = [
      ['fish', 0],
      ['fish', 1],
      ['fruit', 0],
      ['veggie', 0],
      ['bakery', 0],
    ];
    for (const side of ['left', 'right'] as const) {
      for (const [kind, variant] of stallSpecs) {
        const key = this.stallRigPoolKey(side, kind, variant);
        let bucket = this.freeStallRigs.get(key);
        if (!bucket) {
          bucket = [];
          this.freeStallRigs.set(key, bucket);
        }
        while (bucket.length < 2) {
          const rig = createFishStallModel(this.mats, this.stallGeo, side, variant, kind);
          rig.root.visible = false;
          bucket.push(rig);
        }
      }
    }

    const vendorKinds: readonly StallKind[] = ['fish', 'fruit', 'veggie', 'bakery'];
    for (const kind of vendorKinds) {
      let bucket = this.freeVendorRigs.get(kind);
      if (!bucket) {
        bucket = [];
        this.freeVendorRigs.set(kind, bucket);
      }
      while (bucket.length < 3) {
        const rig = this.buildVendorRig(this.stallGeo, 0, false, kind);
        rig.root.visible = false;
        bucket.push(rig);
      }
    }
  }

  private buildStallPlanSpec(levelCfg: LevelConfig): StallPlanSpec {
    const talents = this.getShopTalents();
    const goldenBonus =
      getTalentGoldenBonusChance(talents.golden_chance) +
      this.getCardStack('golden_fortune') * 0.4 +
      (this.dailySpecial?.theme.goldenFishBonusChance ?? 0);
    return {
      level: this.isEndlessMode() ? 0 : levelCfg.level,
      isTutorial: levelCfg.isTutorial,
      basePattern: levelCfg.stallPattern,
      rng: this.dailyRng ?? undefined,
      firstStallGoldenBonusChance: goldenBonus,
      extraProduceStalls: Boolean(this.dailySpecial?.theme.extraProduceStalls),
    };
  }

  private buildPreviewStallPlans(levelCfg: LevelConfig): PrecomputedStallPlan[] {
    const base = levelCfg.stallPattern;
    const plans: PrecomputedStallPlan[] = [];
    for (let i = 0; i < STALL_PLAN_BATCH_SIZE; i++) {
      plans.push({
        seq: i,
        kind: base[i % base.length],
        side: i % 2 === 0 ? 'left' : 'right',
        variant: i % 4 < 2 ? 0 : 1,
      });
    }
    return plans;
  }

  private ensureStallSlotsCreated(initialPlans: readonly PrecomputedStallPlan[]): void {
    if (this.stalls.length === 0) {
      for (let i = 0; i < initialPlans.length; i++) {
        const plan = initialPlans[i];
        const stallRig = this.acquireStallRig(plan.side, plan.kind, plan.variant);
        const vendorRig = this.acquireVendorRig(plan.kind, plan.variant);
        this.stalls.push({
          kind: plan.kind,
          side: plan.side,
          variant: plan.variant,
          planSeq: plan.seq,
          z: 0,
          intact: true,
          rewardsFish: false,
          isGoldenFish: false,
          planFirstGolden: Boolean(plan.firstStallGolden),
          stallRig,
          vendorRig,
          vendorState: 'idle',
          vendorX: 0,
          vendorZ: 0,
          enragedSprint: false,
          alertTimer: 0,
          chaseElapsed: 0,
          spillActive: false,
          spillTime: 0,
          frenzyFlipped: false,
          frenzyFlipTime: 0,
          frenzyFlipDir: plan.side === 'left' ? -1 : 1,
          animPhase: i * 1.1,
          alertPop: 1,
          steamTimer: 0,
          fishFlop: i * 0.73,
        });
      }
      return;
    }

    for (let i = 0; i < this.stalls.length && i < initialPlans.length; i++) {
      this.applyStallPlan(this.stalls[i], initialPlans[i]);
    }
  }

  /**
   * 按 20 个一组构建并切换场上摊位与商贩：
   * - 游玩开局前（randomizeRun = true）提前随机算好首批 20 个与队列待补 20 个摊位并预热模型池；
   * - 首页标题预览（randomizeRun = false）使用确定性序列保持封面构图稳定。
   */
  private rebuildStallsForLevel(levelCfg: LevelConfig, randomizeRun = false): void {
    const plans = randomizeRun
      ? this.stallPlanQueue.prepareRun(this.buildStallPlanSpec(levelCfg))
      : this.buildPreviewStallPlans(levelCfg);
    if (randomizeRun) {
      this.stallReplenishedCount = 0;
    }
    this.ensureStallSlotsCreated(plans);
    if (randomizeRun) {
      this.prewarmStallPools();
    }
  }

  /** 将全部 20 个摊位与摊主摆放到两侧人行道正确 Z 轴位置，防止重建后堆叠在马路正中央 (0,0,0) */
  private layoutStallsForLevel(levelCfg: LevelConfig, allowGolden: boolean): void {
    const firstStallZ = levelCfg.isTutorial ? -17.5 : -15;
    for (let i = 0; i < this.stalls.length; i++) {
      this.placeStall(this.stalls[i], firstStallZ - i * levelCfg.stallSpacing, allowGolden);
    }
  }

  /** 首页标题态将哈基米安置在左下前景暖阳街边，避开居中卡与左侧邻卡遮挡 */
  private syncTitleCatPosition(): void {
    if (this.phase !== 'title' || this.inspectMode || this.coverShowcase) return;
    if (this.shopShowcase) {
      this.cat.root.position.set(0, 0, 0);
      return;
    }
    const aspect = Math.max(0.4, this.camera.aspect);
    const portraitFactor = clamp((1.15 - aspect) / 0.65, 0, 1);
    const narrowPortrait = clamp((0.72 - aspect) / 0.28, 0, 1);
    const wideFactor = clamp((aspect - 1.7) / 0.5, 0, 1);
    // 落在平坦马路内侧（道路左缘 -3.10 以右留出充足余量），横屏避开左邻卡、竖屏落于分页圆点与 Play 木牌之间空地
    const landX = THREE.MathUtils.lerp(-2.58, -2.74, wideFactor);
    const portraitX = THREE.MathUtils.lerp(-0.54, -0.32, narrowPortrait);
    const portraitZ = THREE.MathUtils.lerp(1.78, 1.90, narrowPortrait);
    const tx = THREE.MathUtils.lerp(landX, portraitX, portraitFactor);
    const tz = THREE.MathUtils.lerp(2.14, portraitZ, portraitFactor);
    this.cat.root.position.set(tx, 0, tz);
  }

  pauseAudioForVideo(): void {
    this.audio.pauseForEndingVideo();
  }

  resumeAudioAfterVideo(): void {
    this.audio.resumeAfterEndingVideo();
  }

  private titleBackdropForceDaylight = false;

  setTitleBackdropForceDaylight(forceDaylight: boolean): void {
    const next = Boolean(forceDaylight);
    if (this.titleBackdropForceDaylight === next) return;
    this.titleBackdropForceDaylight = next;
    if (this.phase === 'title') {
      this.applyTimeOfDayLighting(true);
    }
  }

  setSelectedLevel(level: number): void {
    if (this.phase !== 'title') return;
    const nextCfg = getLevelConfig(level);
    if (this.currentLevelConfig.level === nextCfg.level) return;
    this.currentLevelConfig = nextCfg;
    this.applyTimeOfDayLighting(true);
    this.rebuildStallsForLevel(nextCfg);
    this.layoutStallsForLevel(nextCfg, false);
    if (this.bossRig) {
      this.bossRig.root.visible = false;
      this.bossRig.alertMark.visible = false;
      this.bossRig.angryBrows.visible = false;
    }
    for (const s of this.stalls) {
      s.vendorRig.alertMark.visible = false;
      if (s.partner) s.partner.vendorRig.alertMark.visible = false;
    }
    for (const p of this.patrols) {
      p.rig.alertMark.visible = false;
    }
    this.emitHud();
  }

  applySettings(settings: AccessibilityAndAudioSettings): void {
    this.audio.setBgmVolume(settings.bgmVolume);
    this.audio.setSfxVolume(settings.sfxVolume);
    this.reduceFlashing = settings.reduceFlashing;
    this.cameraShakeEnabled = settings.cameraShake;
    this.wallAudioOffsetSec = clamp(settings.audioOffsetMs ?? 0, -150, 150) * 0.001;
    this.relaxedWallBeat = Boolean(settings.relaxedWallBeat);
    this.easyParkourMode = resolveEasyParkourMode(settings, this.input.platform);
    this.floatScore.setSuppressed(Boolean(settings.zeroHud));
    this.shake.setIntensity(settings.cameraShake && !this.reducedMotion ? 1 : 0);
    this.syncControlsForState();
  }

  playAchievementSound(): void {
    this.audio.playAchievement();
  }

  playStarPopSound(starIndex: 1 | 2 | 3): void {
    this.audio.playStarPop(starIndex);
  }

  playStarLostSound(): void {
    this.audio.playStarLost();
  }

  playRewardTickSound(progress01 = 0.5): void {
    this.audio.playRewardTick(progress01);
  }

  playUiTapSound(): void {
    this.audio.unlock();
    this.audio.playUiTap();
  }

  private getPresetSkyHex(key: TimeOfDayKey): string {
    return key === 'noon' ? this.config.background : TIME_OF_DAY_PRESETS[key].sky;
  }

  private sampleEndlessTimeOfDay(sec: number): { from: TimeOfDayKey; to: TimeOfDayKey; t: number } {
    const s = ((sec % 88) + 88) % 88;
    if (s < 10) return { from: 'morning', to: 'morning', t: 0 };
    if (s < 22) return { from: 'morning', to: 'noon', t: (s - 10) / 12 };
    if (s < 28) return { from: 'noon', to: 'noon', t: 0 };
    if (s < 42) return { from: 'noon', to: 'sunset', t: (s - 28) / 14 };
    if (s < 48) return { from: 'sunset', to: 'sunset', t: 0 };
    if (s < 64) return { from: 'sunset', to: 'dusk', t: (s - 48) / 16 };
    if (s < 74) return { from: 'dusk', to: 'dusk', t: 0 };
    return { from: 'dusk', to: 'morning', t: (s - 74) / 14 };
  }

  private applyBlendedTimeOfDay(fromKey: TimeOfDayKey, toKey: TimeOfDayKey, rawT: number): void {
    const a = TIME_OF_DAY_PRESETS[fromKey];
    const b = TIME_OF_DAY_PRESETS[toKey];
    const t = clamp(rawT, 0, 1);
    const e = fromKey === toKey || t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);

    this.todColA.set(this.getPresetSkyHex(fromKey));
    this.todColB.set(this.getPresetSkyHex(toKey));
    this.todSkyCol.copy(this.todColA).lerp(this.todColB, e);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.copy(this.todSkyCol);
    } else {
      this.scene.background = this.todSkyCol.clone();
    }
    const nightFactorFor = (k: TimeOfDayKey): number => (k === 'dusk' ? 1 : k === 'sunset' ? 0.42 : 0);
    const nf = THREE.MathUtils.lerp(nightFactorFor(fromKey), nightFactorFor(toKey), e);
    const titleNightDim = this.phase === 'title' && !this.shopShowcase && !this.coverShowcase ? nf : 0;
    this.lastNightFactor = nf;
    this.titleNightDimFactor = titleNightDim;

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(this.todSkyCol);
      const baseFogNear = THREE.MathUtils.lerp(a.fogNear, b.fogNear, e);
      const baseFogFar = THREE.MathUtils.lerp(a.fogFar, b.fogFar, e);
      this.scene.fog.near = THREE.MathUtils.lerp(baseFogNear, 24, titleNightDim * 0.85);
      this.scene.fog.far = THREE.MathUtils.lerp(baseFogFar, 116, titleNightDim * 0.85);
    }

    this.todColA.set(a.hemiSky);
    this.todColB.set(b.hemiSky);
    this.hemi.color.copy(this.todColA).lerp(this.todColB, e);
    this.todColA.set(a.hemiGround);
    this.todColB.set(b.hemiGround);
    this.hemi.groundColor.copy(this.todColA).lerp(this.todColB, e);
    this.hemi.intensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, e) * (1 - 0.26 * titleNightDim);

    this.todColA.set(a.sunColor);
    this.todColB.set(b.sunColor);
    this.sunLight.color.copy(this.todColA).lerp(this.todColB, e);
    this.sunLight.intensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, e) * (1 - 0.28 * titleNightDim);
    this.sunBaseOffset.set(
      THREE.MathUtils.lerp(a.sunOffset[0], b.sunOffset[0], e),
      THREE.MathUtils.lerp(a.sunOffset[1], b.sunOffset[1], e),
      THREE.MathUtils.lerp(a.sunOffset[2], b.sunOffset[2], e),
    );
    this.lightForward.copy(this.sunBaseOffset).negate().normalize();
    this.lightRight.crossVectors(this.lightForward, this.todWorldUp).normalize();
    this.lightUp.crossVectors(this.lightRight, this.lightForward).normalize();

    this.todColA.set(a.fillColor);
    this.todColB.set(b.fillColor);
    this.baseFillColor.copy(this.todColA).lerp(this.todColB, e);
    this.baseFillIntensity = THREE.MathUtils.lerp(a.fillIntensity, b.fillIntensity, e);
    this.syncDynamicFillLight();

    this.todColA.set(a.windowEmissive);
    this.todColB.set(b.windowEmissive);
    this.mats.windowPane.emissive.copy(this.todColA).lerp(this.todColB, e);
    const windowIntensity = THREE.MathUtils.lerp(a.windowIntensity, b.windowIntensity, e);
    this.mats.windowPane.emissiveIntensity = windowIntensity;

    this.todColA.set(a.lanternColor);
    this.todColB.set(b.lanternColor);
    this.mats.lanternGlow.color.copy(this.todColA).lerp(this.todColB, e);
    this.todColA.set(a.lanternEmissive);
    this.todColB.set(b.lanternEmissive);
    this.mats.lanternGlow.emissive.copy(this.todColA).lerp(this.todColB, e);
    this.mats.lanternGlow.emissiveIntensity = THREE.MathUtils.lerp(a.lanternIntensity, b.lanternIntensity, e);
    this.mats.glowWarmPalette.emissive.copy(this.todColA).lerp(this.todColB, e);
    this.mats.glowWarmPalette.emissiveIntensity = windowIntensity * 1.1;
    this.mats.yardGrass.color.copy(this.dayWhiteCol).lerp(this.duskLawnCol, nf);
    this.mats.streetSurface.color.copy(this.dayWhiteCol).lerp(this.duskStreetCol, nf);
    this.mats.stonePalette.color.copy(this.dayWhiteCol).lerp(this.duskStoneCol, nf);
    this.mats.curb.color.copy(this.dayCurbCol).lerp(this.duskCurbCol, nf);
    this.mats.canopyPalette.color.copy(this.dayWhiteCol).lerp(this.duskCanopyCol, nf);
    this.mats.cloud.color.copy(this.dayCloudCol).lerp(this.duskCloudCol, nf);
    this.horizonBackdrop.applyTint(this.todSkyCol);

    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.42, 0.08, nf) * (1 - 0.32 * titleNightDim);
    const glowOpacity = THREE.MathUtils.clamp(nf * 0.58, 0, 0.60);
    this.mats.nightLampPool.opacity = glowOpacity;
    const showNightGlow = glowOpacity > 0.03;
    for (let i = 0; i < this.segments.length; i++) {
      const gm = this.segments[i].group.userData.nightGlowMesh as THREE.Object3D | undefined;
      if (gm && gm.visible !== showNightGlow) {
        gm.visible = showNightGlow;
      }
    }
  }

  private resolveTimeOfDayKey(): TimeOfDayKey {
    if (this.phase === 'title' && this.titleBackdropForceDaylight) {
      return 'morning';
    }
    const lv = this.currentLevelConfig.level;
    if (lv <= 3) return 'morning';
    if (lv <= 6) return 'noon';
    if (lv <= 9) return 'sunset';
    return 'dusk';
  }

  private applyTimeOfDayLighting(force = false): void {
    if (this.isEndlessMode() && this.phase === 'playing') {
      this.currentTimeOfDayKey = '';
      const { from, to, t } = this.sampleEndlessTimeOfDay(this.elapsedMs * 0.001);
      this.applyBlendedTimeOfDay(from, to, t);
      return;
    }
    const key = this.resolveTimeOfDayKey();
    if (!force && key === this.currentTimeOfDayKey) return;
    this.currentTimeOfDayKey = key;
    this.applyBlendedTimeOfDay(key, key, 0);
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  /** 仅加载首页关键摊位核心鱼道具 GLB，消除揭幕首秒桌面几何鱼替身 */
  preloadEssentialMarketProps(anisotropy: number): Promise<void> {
    return this.mats.marketProps.preloadEssential(['fish'], anisotropy);
  }

  /**
   * 等待全部 6 张外墙粉笔画贴图下载解码完成并预先上传至 GPU 显存（带软超时防异常离线死锁），
   * 确保揭幕首帧及远景房屋进入画面前粉笔画已 100% 就绪、零延迟、零着色器重编译。
   */
  async preloadChalkMurals(renderer?: THREE.WebGLRenderer, timeoutMs = 6000): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.mats.chalkMurals.ready,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (this.disposed || !renderer) return;
    for (const tex of this.mats.chalkMurals.textures) {
      renderer.initTexture(tex);
    }
  }

  /** 返回 6 张粉笔画材质加载与可见街段中墙画/栏杆可见性统计（供只读健康检查与测试使用）。 */
  getChalkMuralReadiness(): {
    totalMaterials: number;
    loadedMaterials: number;
    visibleMaterials: number;
    visibleSegments: number;
    hiddenMuralsInVisibleSegments: number;
    hiddenFencesInVisibleSegments: number;
  } {
    let loadedMaterials = 0;
    let visibleMaterials = 0;
    for (const entry of this.mats.chalkMurals.entries) {
      const mat = entry.material;
      const img = mat.map?.image as { width?: number; naturalWidth?: number } | undefined;
      if (mat.map && ((img?.naturalWidth ?? img?.width ?? 0) > 0 || mat.map.image != null)) {
        loadedMaterials++;
      }
      if (mat.visible) visibleMaterials++;
    }
    let visibleSegments = 0;
    let hiddenMuralsInVisibleSegments = 0;
    let hiddenFencesInVisibleSegments = 0;
    for (const seg of this.segments) {
      if (!seg.group.visible) continue;
      visibleSegments++;
      const decals = seg.group.userData.muralDecals as THREE.Object3D[] | undefined;
      if (decals) {
        for (const d of decals) {
          if (!d.visible) hiddenMuralsInVisibleSegments++;
        }
      }
      const fences = seg.group.userData.fenceInsts as THREE.Object3D[] | undefined;
      if (fences) {
        for (const f of fences) {
          if (!f.visible) hiddenFencesInVisibleSegments++;
        }
      }
    }
    return {
      totalMaterials: this.mats.chalkMurals.entries.length,
      loadedMaterials,
      visibleMaterials,
      visibleSegments,
      hiddenMuralsInVisibleSegments,
      hiddenFencesInVisibleSegments,
    };
  }

  /** 返回当前视口范围（dz ∈ [-4, 50]）内所有阴影投射与景物可见性统计（供只读健康检查与实机审计使用）。 */
  getShadowAndVisibilityReadiness(): {
    shadowSpan: number;
    shadowCameraFar: number;
    shadowCenterLead: number;
    missingShadowSegments: number;
    missingShadowStalls: number;
    missingShadowVendors: number;
    missingShadowPatrols: number;
    missingShadowChasers: number;
    hiddenPropsInVisibleStalls: number;
    hiddenBuntingInVisibleSegments: number;
    hiddenFencesInVisibleSegments: number;
    hiddenMuralsInVisibleSegments: number;
  } {
    const camZ = this.camera.position.z;
    const isPlaying = this.phase === 'playing';
    let missingShadowSegments = 0;
    let hiddenBuntingInVisibleSegments = 0;
    let hiddenFencesInVisibleSegments = 0;
    let hiddenMuralsInVisibleSegments = 0;
    for (const seg of this.segments) {
      if (!seg.group.visible) continue;
      const segDz = camZ - seg.z;
      if (segDz < -4 || segDz > 50) continue;
      const casters = seg.group.userData.shadowCasters as THREE.Object3D[] | undefined;
      if (casters && casters.some((m) => !m.castShadow)) missingShadowSegments++;
      const decals = seg.group.userData.muralDecals as THREE.Object3D[] | undefined;
      if (decals) {
        for (const d of decals) {
          if (!d.visible) hiddenMuralsInVisibleSegments++;
        }
      }
      const fences = seg.group.userData.fenceInsts as THREE.Object3D[] | undefined;
      if (fences) {
        for (const f of fences) {
          if (!f.visible) hiddenFencesInVisibleSegments++;
        }
      }
      const bunting = seg.group.userData.buntingGroup as THREE.Object3D | undefined;
      const hideForTitle = this.phase === 'title' && !this.shopShowcase && segDz < 27 && segDz > -18;
      if (bunting && !bunting.visible && (isPlaying || !hideForTitle)) {
        hiddenBuntingInVisibleSegments++;
      }
    }

    const proxyPoolReady =
      this.vendorShadowProxyPool.mesh.visible &&
      this.vendorShadowProxyPool.mesh.castShadow &&
      this.vendorShadowProxyPool.mesh.count > 0;
    const vendorMissingShadow = (rig: VendorRig): boolean => {
      if (!rig.bodyGroup.visible) return true;
      if (rig.isGlbBacked) {
        return !(rig.bodyGroup.userData.shadowProxyActive === true && proxyPoolReady);
      }
      if (rig.shadowMeshes && rig.shadowMeshes.length > 0) {
        return rig.shadowMeshes.some((m) => !m.castShadow);
      }
      let missing = false;
      rig.bodyGroup.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh && !m.userData?.noCastShadow && !m.castShadow) missing = true;
      });
      return missing;
    };

    let missingShadowStalls = 0;
    let missingShadowVendors = 0;
    let hiddenPropsInVisibleStalls = 0;
    for (const s of this.stalls) {
      const dz = camZ - s.z;
      if (dz < -4 || dz > 50 || !s.stallRig.root.visible) continue;
      const cachedCasters = s.stallRig.root.userData.shadowCasters as THREE.Mesh[] | undefined;
      if (cachedCasters && cachedCasters.some((m) => !m.castShadow)) missingShadowStalls++;
      if (s.stallRig.staticSpilledGroup) {
        const isSpilled = Boolean(s.spillActive || s.frenzyFlipped);
        if (isSpilled) {
          if (s.stallRig.spilledFish.some((sp) => !sp.mesh.visible)) hiddenPropsInVisibleStalls++;
        } else if (!s.stallRig.staticSpilledGroup.visible) {
          hiddenPropsInVisibleStalls++;
        }
      } else if (s.stallRig.spilledFish.some((sp) => !sp.mesh.visible)) {
        hiddenPropsInVisibleStalls++;
      }
      if (!this.chaserAtStall.has(s) && s.vendorRig.root.visible && vendorMissingShadow(s.vendorRig)) {
        missingShadowVendors++;
      }
      if (s.partner && !this.chaserAtStall.has(s.partner) && s.partner.vendorRig.root.visible && vendorMissingShadow(s.partner.vendorRig)) {
        missingShadowVendors++;
      }
    }

    let missingShadowPatrols = 0;
    for (const p of this.patrols) {
      if (!p.active || !p.rig.root.visible) continue;
      const dz = camZ - p.z;
      if (dz >= -4 && dz <= 50 && vendorMissingShadow(p.rig)) missingShadowPatrols++;
    }

    let missingShadowChasers = 0;
    for (const c of this.chasers) {
      if (!c.view || !c.view.rig.root.visible) continue;
      const dz = camZ - c.view.rig.root.position.z;
      if (dz >= -4 && dz <= 50 && vendorMissingShadow(c.view.rig)) missingShadowChasers++;
    }

    return {
      shadowSpan: this.shadowSpan,
      shadowCameraFar: this.sunLight.shadow.camera.far,
      shadowCenterLead: Number((this.cameraAnchorZ - this.shadowCenter.z).toFixed(2)),
      missingShadowSegments,
      missingShadowStalls,
      missingShadowVendors,
      missingShadowPatrols,
      missingShadowChasers,
      hiddenPropsInVisibleStalls,
      hiddenBuntingInVisibleSegments,
      hiddenFencesInVisibleSegments,
      hiddenMuralsInVisibleSegments,
    };
  }

  /** 为高光/金属材质按需挂载暖阳天空环境反射贴图（零全屏哑光 IBL 开销）。 */
  applySkyEnvironment(envMap: THREE.Texture | null, intensity = 0.42): void {
    this.mats.applyEnvironmentMap(envMap, intensity);
  }

  /** 自适应画质触发降档时同步将阴影贴图降至 768 并安全重建 shadow.map */
  setShadowQualityTier(low: boolean): void {
    const nextSize = low ? 768 : 1024;
    if (this.shadowMapSize === nextSize) return;
    this.shadowMapSize = nextSize;
    this.sunLight.shadow.mapSize.set(nextSize, nextSize);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  preloadMarketProps(anisotropy: number): Promise<void> {
    return this.mats.marketProps.preload(anisotropy).then(() => {
      if (this.disposed) return;
      for (const s of this.stalls) {
        s.stallRig.root.userData.shadowEnabled = undefined;
      }
      for (const list of this.freeStallRigs.values()) {
        for (const rig of list) {
          rig.root.userData.shadowEnabled = undefined;
        }
      }
      for (const p of this.patrols) {
        p.rig.bodyGroup.userData.shadowEnabled = undefined;
      }
      this.syncVendorShadowDetail();
    });
  }

  startTitleMusic(): void {
    this.audio.startTitleMusic();
  }

  toggleMuted(): boolean {
    return this.audio.toggleMuted();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  isMuted(): boolean {
    return this.audio.isMuted();
  }

  setHostMuted(hostMuted: boolean): void {
    this.audio.setHostMuted(hostMuted);
  }

  suspendForBackground(): void {
    this.audio.suspendForBackground();
  }

  resumeFromBackground(): void {
    this.audio.resumeFromBackground();
  }

  refreshCamera(): void {
    this.syncTitleCatPosition();
    this.updateCamera(1);
  }

  setTitleIdleStyle(style: TitleCatIdleStyle): void {
    this.titleIdleStyle = style;
    this.idleTime = 0;
  }

  setTitleCameraSwayFrozen(frozen: boolean): void {
    this.freezeTitleCameraSway = frozen;
  }

  setForceFullIdleMotion(force: boolean): void {
    this.forceFullIdleMotion = force;
  }

  getActiveCatId(): CatId {
    return this.activeCatId;
  }

  /**
   * 运行期热切换当前 3D 猫咪模型（安全释放旧贴图、几何体与材质，零泄漏）。
   * celebrate = true 时伴随 Q 弹跳跃与金星粒子反馈（用于兑换解锁 / 切换出战猫）。
   */
  setCat(catId: CatId, celebrate = false): void {
    if (this.disposed) return;
    if (catId === this.activeCatId) {
      if (celebrate) {
        this.kickSquash(-0.14, 5.2);
        this.spawnBurst(this.catX, this.catY + 0.72, this.catZ, 'star', 10, { jitter: 0.45 });
      }
      return;
    }

    const prevPos = this.cat.root.position.clone();
    const prevRot = this.cat.root.rotation.clone();
    this.scene.remove(this.cat.root);
    this.cat.disposeCoat();

    this.activeCatId = catId;
    this.cat = createDetailedCatModel(catId, this.mats);
    this.attachCatAccessories();
    this.cat.root.scale.setScalar(this.catEvolutionScale);
    this.cat.root.position.copy(prevPos);
    this.cat.root.rotation.copy(prevRot);
    this.scene.add(this.cat.root);

    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.setMouthItem(this.loot.top);
    this.cat.setMouthOpen?.(this.mouthOpen);
    if (!this.onWall && this.wallPlanQueue.size > 0) {
      this.wallPlanQueue.prefill(this.buildCurrentWallPlanSpec());
    }
    if (this.phase === 'playing' && this.startCountdownTimer <= 0.35) this.poseRunningPaws();
    if (celebrate) {
      this.kickSquash(-0.16, 5.8);
      this.spawnBurst(this.catX, this.catY + 0.78, this.catZ, 'star', 14, { jitter: 0.55 });
    }
    this.emitHud();
  }

  /** 猫咪 GLB 异步加载就绪后保持当前状态并无缝替换模型。 */
  upgradeYuziToGlbIfActive(catId: CatId = 'yuzi'): boolean {
    if (this.activeCatId !== catId || this.cat.isGlbBacked || !isCatGlbReady(catId)) {
      return false;
    }
    const prevPos = this.cat.root.position.clone();
    const prevRot = this.cat.root.rotation.clone();
    const prevMouthVisible = this.cat.mouthFish.visible || this.cat.mouthBread.visible;
    const prevLightningVisible = this.cat.lightningGroup.visible;
    const prevBoostVisible = this.cat.boostTrail.visible;
    const prevStunVisible = this.cat.stunGroup.visible;

    this.scene.remove(this.cat.root);
    this.cat.disposeCoat();

    this.cat = createDetailedCatModel(catId, this.mats);
    this.attachCatAccessories();
    this.cat.root.position.copy(prevPos);
    this.cat.root.rotation.copy(prevRot);
    this.cat.setMouthItem(prevMouthVisible || this.loot.top ? this.loot.top ?? 'fish' : null);
    this.cat.lightningGroup.visible = prevLightningVisible;
    this.cat.boostTrail.visible = prevBoostVisible;
    this.cat.stunGroup.visible = prevStunVisible;
    this.scene.add(this.cat.root);

    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.setMouthOpen?.(this.mouthOpen);
    const weaveAmp = this.getSnakeWeaveAmp(this.snakeMorph, this.lightningLevel);
    this.cat.updateGlbAnimation?.({
      dt: 0,
      mode: this.inspectMode
        ? 'inspect'
        : this.caught
          ? 'caught'
          : this.phase === 'playing'
            ? this.stunned
              ? 'stunned'
              : 'run'
            : 'idle',
      gait: this.gait,
      speed: this.speed,
      airborne: this.gait.air > 0.01,
      reducedMotion: this.reducedMotion,
      headYaw: this.cat.headGroup.rotation.y,
      headPitch: this.cat.headGroup.rotation.x,
      headRoll: this.cat.headGroup.rotation.z,
      earBack: this.snakeMorph * (0.48 + this.lightningLevel * 0.3),
      earFlop: this.earFlop,
      snakeMorph: this.snakeMorph,
      lightningLevel: this.lightningLevel,
      catZ: this.catZ,
      weaveAmp,
    });
    if (this.phase === 'playing' && this.startCountdownTimer <= 0.35) this.poseRunningPaws();
    return true;
  }

  /** 优先基于高保真 GLB 构建商贩或巡街行人，未解码完成前无缝回退程序化模型 */
  private buildVendorRig(
    geo: GeometryTracker,
    variant: 0 | 1,
    patrol: boolean,
    stallKind: StallKind,
    forcedId?: VendorGlbId,
  ): VendorRig {
    const desiredId = forcedId ?? resolveVendorGlbId(stallKind, patrol);
    const glbRig = createGlbVendorRig(this.mats, geo, stallKind, patrol, forcedId);
    if (glbRig) {
      if ((!patrol && !glbRig.hasGlbBroom) || glbRig.glbId !== desiredId) {
        this.fallbackVendorPending = true;
      }
      return glbRig;
    }
    this.fallbackVendorPending = true;
    return createVendorModel(this.mats, geo, variant, patrol, stallKind);
  }

  /**
   * 商贩与扫把 3D GLB 模型异步解码完成后无感热升级：
   * - 原地保持每个商贩与巡街行人的坐标、朝向、可见性、惊觉感叹号与追击姿态，零闪烁零跳变；
   * - 若某类 GLB 此前暂借用其他高精 GLB 顶班，真身加载完成后同样无缝升级为目标角色；
   * - 返回本次实际升级的角色数量。
   */
  upgradeVendorsToGlb(maxRigs = Infinity): number {
    let upgraded = 0;

    const upgrade = (old: VendorRig, kind: StallKind, geo: GeometryTracker, forcedId?: VendorGlbId) => {
      const wantId = forcedId ?? resolveVendorGlbId(kind, false);
      const wantGlbReady = isVendorGlbReady(wantId);
      const wantBroomReady = isBroomGlbReady();
      if (!old.isGlbBacked) {
        if (!wantGlbReady && !isVendorGlbReady('fish')) return;
      } else if ((old.glbId === wantId || !wantGlbReady) && (old.hasGlbBroom || !wantBroomReady)) {
        return;
      }
      const next = createGlbVendorRig(this.mats, geo, kind, false, forcedId);
      if (!next) return;
      next.root.position.copy(old.root.position); next.root.rotation.copy(old.root.rotation);
      next.root.visible = old.root.visible;
      next.angryBrows.visible = old.angryBrows.visible; next.alertMark.visible = old.alertMark.visible;
      next.alertMark.scale.copy(old.alertMark.scale);
      old.root.parent?.add(next.root); // 池内的空闲模型保持离场。
      releaseVendorRig(old);
      return next;
    };
    const upgradePost = (post: VendorPost, kind: StallKind, phase: number) => {
      if (upgraded >= maxRigs) return;
      const next = upgrade(post.vendorRig, kind, this.stallGeo);
      if (!next) return;
      post.vendorRig = next;
      const borrower = this.chaserAtStall.get(post);
      if (borrower?.view && this.chaserVisuals) {
        if (next.root.visible) this.showChaser(borrower, this.chaserVisuals, 0);
        else this.dropChaserView(borrower);
      } else if (next.root.parent) this.animateVendor(next, phase, 'idle');
      upgraded++;
    };
    for (const stall of this.stalls) {
      if (upgraded >= maxRigs) break;
      upgradePost(stall, stall.kind, stall.animPhase);
      if (stall.partner) upgradePost(stall.partner, 'fish', stall.animPhase + 1.7);
    }
    for (const post of this.freeGoldPosts) upgradePost(post, 'fish', 0);
    for (const [kind, pool] of this.freeVendorRigs) {
      if (upgraded >= maxRigs) break;
      for (let i = 0; i < pool.length && upgraded < maxRigs; i++) {
        const next = upgrade(pool[i], kind, this.stallGeo);
        if (!next) continue;
        pool[i] = next;
        upgraded++;
      }
    }
    if (this.chaserVisuals && upgraded < maxRigs) upgraded += this.chaserVisuals.upgradeRigs(upgrade, maxRigs - upgraded);

    for (let i = 0; i < this.patrols.length && upgraded < maxRigs; i++) {
      const patrol = this.patrols[i];
      const oldRig = patrol.rig;
      const targetId = resolveVendorGlbId('fish', true);
      if ((oldRig.isGlbBacked && oldRig.glbId === targetId) || !isVendorGlbReady(targetId)) {
        continue;
      }

      const nextRig = createGlbVendorRig(this.mats, this.geo, 'fish', true);
      if (!nextRig) continue;

      nextRig.root.position.copy(oldRig.root.position);
      nextRig.root.rotation.copy(oldRig.root.rotation);
      nextRig.root.visible = oldRig.root.visible;

      this.scene.remove(oldRig.root);
      releaseVendorRig(oldRig);
      this.scene.add(nextRig.root);
      patrol.rig = nextRig;
      this.animateVendor(nextRig, patrol.patrolPhase * 2, 'walk', { bump: patrol.bump });
      upgraded++;
    }

    if (upgraded > 0) this.syncVendorShadowDetail();
    let stillPending = Boolean(this.chaserVisuals?.hasPendingUpgrade());
    const rigNeedsUpgrade = (rig: VendorRig, wantId: VendorGlbId, needsBroom: boolean): boolean =>
      !rig.isGlbBacked || rig.glbId !== wantId || (needsBroom && !rig.hasGlbBroom);
    if (!stillPending) {
      for (const s of this.stalls) {
        const wantId = resolveVendorGlbId(s.kind, false);
        if (rigNeedsUpgrade(s.vendorRig, wantId, true)) {
          stillPending = true;
          break;
        }
        if (s.partner && rigNeedsUpgrade(s.partner.vendorRig, 'fish', true)) {
          stillPending = true;
          break;
        }
      }
    }
    if (!stillPending) {
      for (const post of this.freeGoldPosts) {
        if (rigNeedsUpgrade(post.vendorRig, 'fish', true)) {
          stillPending = true;
          break;
        }
      }
    }
    if (!stillPending) {
      for (const [kind, pool] of this.freeVendorRigs) {
        const wantId = resolveVendorGlbId(kind, false);
        for (const rig of pool) {
          if (rigNeedsUpgrade(rig, wantId, true)) {
            stillPending = true;
            break;
          }
        }
        if (stillPending) break;
      }
    }
    if (!stillPending) {
      const auntieId = resolveVendorGlbId('fish', true);
      for (const p of this.patrols) {
        if (rigNeedsUpgrade(p.rig, auntieId, false)) {
          stillPending = true;
          break;
        }
      }
    }
    if (this.bossRig && upgraded < maxRigs) {
      const nextBoss = upgrade(this.bossRig, 'fish', this.geo, 'boss');
      if (nextBoss) {
        attachBossAccessories(nextBoss, this.mechMats, this.geo);
        nextBoss.root.scale.setScalar(STAGE_MECHANIC_TUNING.BOSS_SCALE);
        if (this.bossIntroActive) {
          nextBoss.root.visible = true;
          nextBoss.angryBrows.visible = true;
          nextBoss.alertMark.visible = false;
        }
        this.scene.add(nextBoss.root);
        this.bossRig = nextBoss;
        upgraded++;
      }
      if (rigNeedsUpgrade(this.bossRig, 'boss', true)) {
        stillPending = true;
      }
    }
    this.fallbackVendorPending = stillPending;
    return upgraded;
  }

  /** 验收辅助：强制设定主角嘴巴张开度（0 闭合 / 1 张开 / null 恢复自动音频驱动） */
  setDebugMouthOpen(value: number | null): void {
    this.debugMouthOverride = value === null ? null : clamp(value, 0, 1);
    if (this.debugMouthOverride !== null) {
      this.mouthOpen = this.debugMouthOverride;
      this.cat.setMouthOpen?.(this.mouthOpen);
    }
  }

  /** 验收辅助：触发一次真猫叫（驱动嘴部随声波包络张合） */
  debugTriggerMeow(): void {
    this.audio.unlock();
    this.audio.playMeow('start', 0);
  }

  /** 验收辅助：快速进入指定关卡并触发达标过关（用于验证防跳关、星级分支与第 10 关白光猫洞过场） */
  debugTriggerLevelClear(
    level?: number,
    opts?: { fishLostCount?: number; timeRemainingSec?: number; clearTimeMs?: number },
  ): void {
    const targetLevel = level ?? this.currentLevelConfig.level;
    const wasPlaying = this.phase === 'playing';
    this.gameMode = 'stage';
    this.currentLevelConfig = getLevelConfig(targetLevel);
    if (!wasPlaying) {
      this.resetWorld('playing', false);
    } else {
      this.timeRemaining = this.currentLevelConfig.timeLimitSec;
    }
    this.debugCheatedRun = true;
    this.startCountdownTimer = 0;
    this.lastCountdownStep = -1;
    this.runFishLostCount =
      opts?.fishLostCount !== undefined ? Math.max(0, Math.floor(opts.fishLostCount)) : 0;
    if (opts?.timeRemainingSec !== undefined) {
      this.timeRemaining = Math.max(0, opts.timeRemainingSec);
    }
    this.goldenFishStolenCount = 0;
    this.outrageCount = 0;
    this.shockSurvivedCount = 0;
    this.bestSingleHaulCount = 0;
    this.outrageFeverTimer = 0;
    this.outrageFeverFreezeTimer = 0;
    this.autoSnatchCooldown = 0;
    this.lastAutoSnatchStall = null;
    this.firstFamilyMemoryEmitted = false;
    this.wallGraceShieldCount = 0;
    if (!wasPlaying) {
      this.activeCardStacks = {};
      this.activeCardOrder = [];
      this.roguelikePickPending = false;
      this.dailySpecial = null;
      this.dailyRng = null;
      this.armorShieldCount = 0;
      this.evolutionTier = 0;
      this.catEvolutionScale = 1.0;
      this.cat.root.scale.setScalar(1.0);
    }
    this.vendorBarks.clear();
    this.loot.reset();
    for (let i = 0; i < this.currentLevelConfig.targetFish; i++) this.loot.push('fish');
    this.loot.bankFish();
    if (this.currentLevelConfig.isBossLevel) {
      this.bossActive = true;
      this.bossHp = 0;
      this.bossHits = this.bossMaxHp;
    }
    this.stopWallRhythm();
    this.onWall = false;
    this.wallSide = 'none';
    this.transitionActive = false;
    this.tableLeapStage = 'none';
    this.catY = 0;
    this.elapsedMs =
      opts?.clearTimeMs !== undefined ? Math.max(500, opts.clearTimeMs) : Math.max(this.elapsedMs, 12340);
    for (const s of this.stalls) {
      s.vendorState = 'idle';
      s.rewardsFish = false;
    }
    this.hate = 0;
    this.beginLevelClear();
  }

  /** E2E 验证辅助：直接进入指定关卡，跳过 3-2-1 倒计时（可选开启第 10 关开场总管跺脚特写） */
  debugStartLevel(level: number, opts?: { withBossIntro?: boolean } & RunLaunchOptions): void {
    this.gameMode = 'stage';
    this.currentLevelConfig = getLevelConfig(level);
    this.configureRunModifiers({ blindboxCards: opts?.blindboxCards, dailySpecial: null });
    this.resetWorld('playing', false);
    this.activateInitialRunPerks();
    this.debugCheatedRun = true;
    this.startCountdownTimer = 0;
    this.lastCountdownStep = -1;
    if (opts?.withBossIntro && this.currentLevelConfig.isBossLevel) {
      this.startBossIntroCloseup();
      this.updateCamera(1);
    }
    this.speed = this.currentLevelConfig.baseSpeed;
    this.syncControlsForState();
    this.emitHud();
  }

  /** E2E 验证辅助：直接进入无限模式，跳过 3-2-1 倒计时 */
  debugStartEndless(opts?: RunLaunchOptions): void {
    this.gameMode = 'endless';
    this.currentLevelConfig = opts?.dailySpecial?.theme.twinPatrolAlways
      ? { ...ENDLESS_LEVEL_CONFIG, doublePatrolLane: true, patrolCount: Math.max(4, ENDLESS_LEVEL_CONFIG.patrolCount) }
      : ENDLESS_LEVEL_CONFIG;
    this.configureRunModifiers(opts);
    this.resetWorld('playing', false);
    this.activateInitialRunPerks();
    this.debugCheatedRun = true;
    this.startCountdownTimer = 0;
    this.lastCountdownStep = -1;
    this.speed = this.currentLevelConfig.baseSpeed;
    this.syncControlsForState();
    this.emitHud();
  }

  /** E2E 验证辅助：推进无限模式时间轴，测试阶段事件轮换与 40s 总管登场震动追击 */
  debugAdvanceEndlessTime(elapsedSec: number): void {
    if (!this.isEndlessMode()) return;
    const clampedSec = Math.max(0, elapsedSec);
    this.elapsedMs = clampedSec * 1000;
    const mech = this.getActiveMechanics();
    this.lastEndlessStage = mech.endlessStage;
    if (mech.catnip && this.catnipPots.every((p) => !p.active)) {
      this.layoutCatnipPots(this.catZ - 16);
    }
    const spawnAt =
      STAGE_MECHANIC_TUNING.ENDLESS_BOSS_START_SEC +
      STAGE_MECHANIC_TUNING.ENDLESS_BOSS_SPAWN_DELAY_SEC;
    if (clampedSec < STAGE_MECHANIC_TUNING.ENDLESS_BOSS_START_SEC) {
      this.bossActive = false;
      this.bossState = 'inactive';
      this.bossAttack = 'none';
      this.bossWindowWasOpen = false;
      this.bossEntryTimer = 0;
      this.endlessBossPursuitSec = 0;
      this.endlessBossQuakeActive = false;
      this.endlessBossQuakeTimer = 0;
      this.endlessBossQuakeStomps = 0;
      if (this.bossRig) this.bossRig.root.visible = false;
    } else if (clampedSec < spawnAt) {
      // 保留三连震动起播窗口，方便在下一帧触发完整三次震动并从画面下方切入总管
      this.bossActive = false;
      this.bossState = 'inactive';
      this.bossAttack = 'none';
      this.bossWindowWasOpen = false;
      this.bossEntryTimer = 0;
      this.endlessBossPursuitSec = 0;
      this.endlessBossQuakeActive = false;
      this.endlessBossQuakeTimer = 0;
      this.endlessBossQuakeStomps = 0;
      if (this.bossRig) this.bossRig.root.visible = false;
    } else {
      this.bossWindowWasOpen = true;
      this.endlessBossQuakeActive = false;
      this.endlessBossQuakeTimer = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_SPAWN_DELAY_SEC;
      this.endlessBossQuakeStomps = 3;
      if (!this.bossActive) {
        this.spawnStageBoss({ fromBottomEdge: true });
      }
    }
    this.hudDirty = true;
    this.emitHud();
  }

  /** E2E 验证辅助：立刻召唤鱼市总管并重置首击冷却 */
  debugForceBossSpawn(): void {
    if (!this.bossActive) {
      this.spawnStageBoss();
    }
    this.bossAttackCooldown = 0.05;
    this.bossSpawnGrace = 0;
    this.hudDirty = true;
    this.emitHud();
  }

  /** E2E 验证辅助：以果蔬攻击命中鱼市总管指定次数（第 10 关击退硬直不扣血；无限模式仍计赏金） */
  debugHitBoss(hits = 1): void {
    if (this.phase !== 'playing' || this.levelClearPending) return;
    if (!this.bossActive) this.spawnStageBoss();
    const count = Math.max(1, Math.floor(hits));
    for (let i = 0; i < count; i++) {
      if (!this.bossActive || this.levelClearPending || this.phase !== 'playing') break;
      this.applyBossProduceHit(i % 2 === 1);
    }
    this.hudDirty = true;
    this.emitHud();
  }

  /** E2E 验证辅助：直接以偷鱼送回削减第 10 关总管血条 */
  debugBankBossFish(count = 1): void {
    if (this.phase !== 'playing' || this.levelClearPending || !this.currentLevelConfig.isBossLevel) return;
    if (!this.bossActive) this.spawnStageBoss();
    this.damageBossByBankedFish(Math.max(1, Math.floor(count)), this.elapsedMs);
    this.hudDirty = true;
    this.emitHud();
  }

  /** E2E 验证辅助：立即触发一次鱼贩或总管撒网预警 */
  debugForceNetCast(): boolean {
    if (this.phase !== 'playing') return false;
    this.netGlobalCooldown = 0;
    const chaser = this.chasers.find((c) => c.mode === 'pursuit' && !c.netWindupTimer);
    if (chaser && !this.currentLevelConfig.isBossLevel) {
      return this.tryCastVendorNet(chaser, STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL, false);
    }
    if (this.bossActive) {
      return this.tryCastVendorNet(
        undefined,
        STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS,
        true,
        STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS_Z,
      );
    }
    if (this.currentLevelConfig.level >= 7) {
      return this.tryCastVendorNet(undefined, STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL, false);
    }
    return false;
  }

  /** E2E 验证辅助：指定触发第 10 关总管三大可视技能中的任意一招 */
  debugForceBossSkill(kind: BossAttackKind): boolean {
    if (this.phase !== 'playing' || this.levelClearPending) return false;
    if (!this.bossActive) this.spawnStageBoss();
    this.bossIntroActive = false;
    this.bossSpawnGrace = 0;
    this.bossState = 'windup';
    this.bossAttack = kind;
    this.bossX = clamp(this.catX, -2.5, 2.5);
    this.bossZ = this.catZ + 4.4;
    if (kind === 'charge') {
      this.bossChargeLaneX = this.bossX;
      this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_CHARGE_WINDUP_SEC;
      this.bossChargeLaneRig.root.position.set(this.bossChargeLaneX, 0, this.catZ);
      this.bossChargeLaneRig.root.visible = true;
    } else if (kind === 'net') {
      this.bossStateTimer =
        this.bossHp <= Math.ceil(this.bossMaxHp * 0.5)
          ? Math.max(0.95, STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC - 0.2)
          : STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC;
      this.tryCastVendorNet(
        undefined,
        STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS,
        true,
        STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS_Z,
      );
    } else {
      this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_WALL_SLAM_WINDUP_SEC;
    }
    this.hudDirty = true;
    this.emitHud();
    return true;
  }

  /** DEV 验证辅助：直接测试「带电闪电墙」跳上通电围墙直接变闪电加速 */
  debugTestElectricWallDash(side: 'left' | 'right' = 'left'): void {
    if (this.phase !== 'playing') return;
    this.electricWallCharges = Math.max(2, this.electricWallCharges);
    if (this.loot.fishCount === 0) {
      this.loot.push('fish');
      this.cat.setMouthItem(this.loot.top);
    }
    this.onWall = false;
    this.transitionActive = false;
    this.startCountdownTimer = 0;
    this.lastCountdownStep = -1;
    this.catX = side === 'left' ? -2.2 : 2.2;
    this.catY = 0;
    this.electrifiedWallSide = side;
    this.jumpToWall();
  }

  /** E2E 验证辅助：直接开启指定秒数的地面猫薄荷狂奔 */
  debugTriggerCatnipFrenzy(durationSec: number = STAGE_MECHANIC_TUNING.CATNIP_DURATION_SEC): void {
    if (this.phase !== 'playing' || this.levelClearPending) return;
    this.catnipState.frenzyTimer = Math.max(0, durationSec);
    this.catnipState.groggyTimer = 0;
    this.hudDirty = true;
    this.emitHud();
  }

  private getEffectiveSelectedCatId(): CatId {
    if (!this.catShopEnabled) return DEFAULT_CAT_ID;
    return this.callbacks.getProgress?.().selectedCat ?? DEFAULT_CAT_ID;
  }

  /** 猫舍 3D 展示台模式：拉近镜头并缓缓旋转展示猫咪正/侧/背精细细节 */
  setShopShowcase(active: boolean, previewCatId?: CatId): void {
    if (active && !this.catShopEnabled) return;
    if (active && this.phase !== 'title') {
      this.resetWorld('title', false);
    }
    this.shopShowcase = active;
    if (active) {
      this.shopSpinOffset = 0;
      if (previewCatId) {
        this.setCat(previewCatId, false);
      }
      this.emitHud();
    } else {
      const selected = this.getEffectiveSelectedCatId();
      if (this.activeCatId !== selected) {
        this.setCat(selected, false);
      }
    }
    this.syncTitleCatPosition();
    this.applyTimeOfDayLighting(true);
  }

  /** 在猫舍展示台中手动转 90°，方便玩家细看三视图 */
  spinShopShowcase(): void {
    if (!this.shopShowcase) return;
    this.shopSpinOffset += Math.PI * 0.5;
    this.kickSquash(-0.08, 3.2);
  }

  /** 外部存档异步恢复时同步刷新最高鱼数、当前关卡与出战猫 */
  syncProgressFromStore(): void {
    const prog = this.callbacks.getProgress?.();
    if (!prog) return;
    if (prog.bestFish > this.bestFish) {
      this.bestFish = prog.bestFish;
    }
    if (prog.endlessBestFish > this.endlessBestFishCache) {
      this.endlessBestFishCache = prog.endlessBestFish;
    }
    if (this.phase === 'title') {
      const nextCfg = getLevelConfig(prog.currentLevel);
      if (nextCfg.level !== this.currentLevelConfig.level) {
        this.currentLevelConfig = nextCfg;
        this.applyTimeOfDayLighting(true);
        this.rebuildStallsForLevel(nextCfg);
        this.layoutStallsForLevel(nextCfg, false);
      }
    }
    if (this.phase !== 'playing' && !this.shopShowcase && !this.inspectMode) {
      const desiredCat = this.getEffectiveSelectedCatId();
      if (desiredCat !== this.activeCatId) {
        this.setCat(desiredCat, false);
      }
    }
    this.emitHud();
  }

  /**
   * 仅用于开发/视觉验收的三视图与上墙蛇形摆拍模式（URL 显式带 ?catPreview=... 时调用），
   * 允许完整核验含隐藏白猫云朵在内的全部 5 只猫精细建模。
   */
  setupCatInspection(catId: CatId, angle: 'front' | 'side' | 'back' | 'wall' = 'front'): void {
    this.resetWorld('title', false);
    this.setCat(catId, false);
    this.inspectMode = angle;
    this.shopShowcase = false;
    this.coverShowcase = false;

    if (angle === 'wall') {
      this.onWall = true;
      this.wallSide = 'left';
      this.wallBoost = true;
      this.loot.push('fish');
      this.snakeMorph = 1;
      this.lightningLevel = 0.25;
      this.catX = -WORLD_METRICS.WALL_CENTER_X;
      this.catY = WORLD_METRICS.WALL_TOP_Y;
      this.catZ = -12;
      this.cameraAnchorZ = -12;
      this.cat.root.position.set(this.catX, this.catY, this.catZ);
      this.cat.root.rotation.set(0, 0, 0);
      this.cat.mouthFish.visible = true;
      this.applyCatMorphAndLightning(1, this.lightningLevel);
      this.cat.lightningGroup.visible = true;
      this.cat.boostTrail.visible = true;
      const headZ = -0.92;
      const weaveAmp = this.getSnakeWeaveAmp(1, this.lightningLevel);
      const snakeHeadYaw = Math.atan(snakeWeaveDxDz(this.catZ + headZ, weaveAmp)) * 0.62;
      this.cat.updateGlbAnimation?.({
        dt: 0,
        mode: 'run',
        speed: 18,
        airborne: false,
        reducedMotion: true,
        headYaw: snakeHeadYaw,
        headPitch: 0,
        headRoll: 0,
        earBack: 0.48 + this.lightningLevel * 0.3,
        earFlop: 0,
        snakeMorph: 1,
        lightningLevel: this.lightningLevel,
        catZ: this.catZ,
        weaveAmp,
      });
    } else {
      this.catX = 0;
      this.catY = 0;
      this.catZ = 0;
      this.cat.root.position.set(0, 0, 0);
      this.cat.root.rotation.set(0, 0, 0);
      this.cat.headGroup.rotation.set(0, 0, 0);
      this.applyCatMorphAndLightning(0, 0);
      this.cat.updateGlbAnimation?.({
        dt: 0,
        mode: 'inspect',
        speed: 0,
        airborne: false,
        reducedMotion: true,
        headYaw: 0,
        headPitch: 0,
        headRoll: 0,
        earBack: 0,
        earFlop: 0,
        snakeMorph: 0,
        lightningLevel: 0,
        catZ: 0,
        weaveAmp: 0,
      });
    }
    this.updateCamera(1);
    this.updateQuantizedSunShadow();
  }

  /**
   * 仅通过语义输入接口同步移动端虚拟控件上下文显隐、墙头高光与第一关实操引导高亮。
   */
  private syncControlsForState(): void {
    const inStartLock = this.startCountdownTimer > 0.35 || this.bossIntroActive;
    if (this.phase !== 'playing' || !this.onWall || this.electricWallDashActive || this.levelClearPending || inStartLock) {
      this.stopWallRhythm();
    }
    if (this.phase !== 'playing' || this.levelClearPending || inStartLock) {
      this.input.setControlsVisible(false);
      this.input.setActionHighlighted('hopTable', false);
      this.input.setActionHighlighted('wallLeft', false);
      this.input.setActionHighlighted('wallRight', false);
      this.input.setActionHighlighted('wallUp', false);
      this.input.setActionHighlighted('dropWall', false);
      this.input.setActionGuideHighlight('hopTable', false);
      this.input.setActionGuideHighlight('wallLeft', false);
      this.input.setActionGuideHighlight('wallRight', false);
      this.input.setActionGuideHighlight('wallUp', false);
      this.input.setActionGuideHighlight('dropWall', false);
      this.input.setActionGuideDimmed('wallLeft', false);
      this.input.setActionGuideDimmed('wallRight', false);
      this.input.setActionGuideDimmed('wallUp', false);
      this.input.setActionGuideDimmed('dropWall', false);
      this.input.setActionGuideHighlight('jumpWall', false);
      this.input.setAxisGuideHighlight('move', null);
      return;
    }

    this.input.setControlsVisible(true);
    const controlLocked = this.stunned || this.electrocuted || this.pendingElectrocuteSide !== null;
    const isElectricDash = this.onWall && this.electricWallDashActive;
    const canUseGround = !this.onWall && !controlLocked;
    const canUseWall = this.onWall && !controlLocked && !isElectricDash;
    const canJumpNow = canUseGround && (!this.transitionActive || this.tableLeapStage === 'down');
    this.input.setWallSwipeEnabled(canUseWall && this.easyParkourMode && !this.roguelikePickPending);
    this.input.setAxisControlVisible('move', canUseGround);
    this.input.setActionButtonVisible('hopTable', canJumpNow);
    this.input.setActionButtonVisible('jumpWall', canJumpNow);
    const expected =
      this.wallRun?.ropePhase === 'holding'
        ? (this.wallRun.ropeHoldKey ?? undefined)
        : this.wallRun?.notes[this.wallRun.cursor]?.key;
    const gt = this.guideState.active ? this.guideState.highlightTarget : null;
    const tutorialWallGuiding =
      canUseWall &&
      this.guideState.active &&
      this.guideState.step === 'wall_beat' &&
      (gt === 'wallLeft' || gt === 'wallRight' || gt === 'wallUp' || gt === 'dropWall');
    for (const [action, key] of [['wallLeft', 'left'], ['wallRight', 'right'], ['wallUp', 'up'], ['dropWall', 'down']] as const) {
      this.input.setActionButtonVisible(action, canUseWall);
      this.input.setActionHighlighted(action, canUseWall && !tutorialWallGuiding && key === expected);
      this.input.setActionGuideHighlight(action, tutorialWallGuiding && gt === action);
      this.input.setActionGuideDimmed(action, tutorialWallGuiding && gt !== action);
    }

    const canHopNearStall =
      this.nearHopStall !== null &&
      (!this.stealLimitReached ||
        (this.nearHopStall.kind !== 'fish' && this.nearHopStall.kind !== 'bakery'));
    this.input.setActionHighlighted('hopTable', canJumpNow && canHopNearStall && gt !== 'hopTable');
    this.input.setActionGuideHighlight('hopTable', gt === 'hopTable');
    this.input.setAxisGuideHighlight('move', gt === 'move' ? this.guideState.steerDir : null);
    this.input.setActionGuideHighlight('jumpWall', gt === 'jumpWall');
  }

  private isEndlessMode(): boolean {
    return this.gameMode === 'endless';
  }

  /**
   * 无限模式随游玩时间持续提速曲线：
   * - 前 60s 快速攀升至 ~1.8x（明显感知越跑越快）；
   * - 90s 突破 2.0x，180s 突破 2.5x，随后仍持续上升不封死，配合合理上限防高速穿模。
   */
  private computeEndlessSpeedBonus(): number {
    if (!this.isEndlessMode()) return 0;
    const tSec = Math.max(0, this.elapsedMs / 1000);
    return 11.5 * (1 - Math.exp(-tSec / 65)) + Math.min(9.5, tSec * 0.042);
  }

  private computePlannedWallCruiseSpeed(): number {
    const cfg = this.currentLevelConfig;
    const wallCapMul = getCatDefinition(this.activeCatId).perk.wallSpeedCapMul;
    if (this.isEndlessMode()) {
      const base = cfg.baseSpeed + this.computeEndlessSpeedBonus();
      const cap = Math.min(54, Math.max(this.config.maxWallBoostSpeed, base + 16.5));
      return THREE.MathUtils.lerp(base, cap, 0.52) * wallCapMul;
    }
    return THREE.MathUtils.lerp(cfg.baseSpeed, this.config.maxWallBoostSpeed, 0.52) * wallCapMul;
  }

  private buildCurrentWallPlanSpec(): WallPlanSpec {
    const tickSeconds = wallTickSeconds(this.currentLevelConfig.level);
    const tutorialMode = this.currentLevelConfig.isTutorial;
    const mech = this.getActiveMechanics();
    const hasClothesline = !tutorialMode && (mech.clothesline || Boolean(this.dailySpecial?.theme.highFreqClothesline));
    const clotheslineWithObstacle = hasClothesline && mech.clotheslineObstacle;
    return {
      tickSeconds,
      plannedWallSpeed: this.computePlannedWallCruiseSpeed(),
      ensureUp: tutorialMode,
      hasClothesline,
      clotheslineWithObstacle,
      endlessVariant: this.isEndlessMode(),
    };
  }

  private currentWallJumpHeight(run = this.wallRun): number {
    return run
      ? evalWallJumpArc(run.time, run.jumpAt, run.jumpApexAt, run.jumpFallDuration, run.jumpStartHeight)
      : 0;
  }

  private getDynamicSpeedProfile(): {
    groundTarget: number;
    maxWallCap: number;
    distanceSpeedBonus: number;
    endlessBonus: number;
  } {
    const cfg = this.currentLevelConfig;
    const perk = getCatDefinition(this.activeCatId).perk;
    const wallCapMul = perk.wallSpeedCapMul;
    const mouthBonusMul =
      perk.mouthSpeedBonusPerItem && this.loot.count > 0
        ? 1 + this.loot.count * perk.mouthSpeedBonusPerItem
        : 1;
    const dashBoost = this.perfectDashTimer > 0 ? 3.2 : 0;
    const catnipMul =
      this.catnipState.frenzyTimer > 0
        ? STAGE_MECHANIC_TUNING.CATNIP_SPEED_MULT
        : this.catnipState.groggyTimer > 0
          ? STAGE_MECHANIC_TUNING.CATNIP_GROGGY_SPEED_MULT
          : 1;
    const dailySpeedMul = this.dailySpecial?.theme.baseSpeedMul ?? 1;
    if (this.isEndlessMode()) {
      const endlessBonus = this.computeEndlessSpeedBonus();
      const groundTarget = (cfg.baseSpeed * dailySpeedMul + endlessBonus + dashBoost) * catnipMul * mouthBonusMul;
      const maxWallCap = Math.min(54, Math.max(this.config.maxWallBoostSpeed, groundTarget + 16.5) * wallCapMul);
      return {
        groundTarget,
        maxWallCap,
        distanceSpeedBonus: endlessBonus,
        endlessBonus,
      };
    }
    const distanceSpeedBonus = Math.min(2.2, this.distance * 0.0035);
    const groundTarget = (cfg.baseSpeed + distanceSpeedBonus + dashBoost) * catnipMul * mouthBonusMul;
    const maxWallCap = (this.config.maxWallBoostSpeed + distanceSpeedBonus * 0.6) * wallCapMul;
    return {
      groundTarget,
      maxWallCap,
      distanceSpeedBonus,
      endlessBonus: 0,
    };
  }

  private clearStaleButtonFocus(): void {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      !active.isContentEditable &&
      !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)
    ) {
      active.blur();
    }
  }

  private configureRunModifiers(opts?: RunLaunchOptions): void {
    this.activeCardStacks = {};
    this.activeCardOrder = [];
    this.roguelikePickPending = false;
    this.nextRoguelikeMilestoneFish = ROGUELIKE_FISH_MILESTONE;
    this.bonusTimeLimitSec = 0;
    this.fishImmunityCharges = 0;
    this.electricWallCharges = 0;
    this.pendingBogoFish = 0;
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.autoOrangeCooldown = 0;
    this.dailySpecial = opts?.dailySpecial ?? null;
    this.dailyRng = this.dailySpecial ? createSeededRng(this.dailySpecial.seed) : null;
    if (this.isEndlessMode()) {
      this.lastEndlessDailyConfig = this.dailySpecial;
    } else {
      this.lastEndlessDailyConfig = null;
    }
    if (opts?.blindboxCards?.length) {
      for (const cardId of opts.blindboxCards) {
        this.applyRoguelikeCardPick(cardId, true);
      }
    }
  }

  private activateInitialRunPerks(): void {
    const perk = getCatDefinition(this.activeCatId).perk;
    this.armorShieldCount = perk.startingArmorShield ?? 0;
    this.syncEvolutionTier(false);

    if (this.bonusTimeLimitSec > 0 && !this.isEndlessMode() && this.currentLevelConfig.timeLimitSec > 0) {
      this.floatScore.show(L(`开局加时 +${this.bonusTimeLimitSec}s！`, `+${this.bonusTimeLimitSec}s TIME!`), this.catX, 1.8, this.catZ);
    }
    if (this.getCardStack('catnip_spawn') > 0) {
      this.spawnImmediateCatnipAhead();
    }
    if (this.getCardStack('catnip_duration') > 0) {
      this.catnipState.frenzyTimer = Math.max(this.catnipState.frenzyTimer, 3.0);
    }
    if (this.getCardStack('golden_fortune') > 0) {
      this.upgradeUpcomingFishStallsToGolden(2 * this.getCardStack('golden_fortune'));
    }

    if (this.dailySpecial) {
      const th = this.dailySpecial.theme;
      if (th.catnipStartBonusSec > 0) {
        this.catnipState.frenzyTimer = Math.max(this.catnipState.frenzyTimer, th.catnipStartBonusSec);
      }
      if (th.immediateBoss && !this.bossActive) {
        this.bossWindowWasOpen = true;
        this.spawnStageBoss({ fromBottomEdge: true });
      }
    }
  }

  private spawnImmediateCatnipAhead(): void {
    if (this.catnipPots.length === 0) return;
    if (this.catnipPots.every((p) => !p.active)) {
      this.layoutCatnipPots(this.catZ - 15);
    }
    const leadPot = this.catnipPots[0];
    if (leadPot) {
      leadPot.active = true;
      leadPot.x = 0;
      leadPot.z = this.catZ - 15;
      leadPot.rig.root.position.set(0, 0, leadPot.z);
      leadPot.rig.root.visible = true;
    }
  }

  private upgradeUpcomingFishStallsToGolden(limit = 2): void {
    const candidates = this.stalls
      .filter((s) => s.intact && s.kind === 'fish' && !s.isGoldenFish && s.z < this.catZ - 1)
      .sort((a, b) => b.z - a.z)
      .slice(0, Math.max(1, limit));
    for (const s of candidates) {
      const sign = s.side === 'left' ? -1 : 1;
      s.isGoldenFish = true;
      const rig = s.stallRig;
      rig.setGoldenFish(true);
      rig.stolenFish.scale.setScalar(1.88);
      rig.stolenFish.position.set(rig.basinOriginX - sign * 0.42, 1.48, 0.53);
      rig.stolenFish.rotation.y = sign * 1.20;
      this.spawnBurst(rig.root.position.x, 1.5, s.z, 'star', 8);
    }
  }

  /** 外部（肉鸽三选一弹窗 / 开局大吉盲盒）选定一张能力卡后激活并解除暂停 */
  applyRoguelikeCardPick(cardId: RoguelikeCardId, silent = false): void {
    const spec = getRoguelikeCardSpec(cardId);
    if (!spec) {
      this.roguelikePickPending = false;
      return;
    }
    const prev = this.activeCardStacks[cardId] ?? 0;
    const next = Math.min(spec.maxStacks, prev + 1);
    this.activeCardStacks[cardId] = next;
    this.activeCardOrder.push(cardId);

    if (cardId === 'time_extend') {
      if (!this.isEndlessMode() && this.currentLevelConfig.timeLimitSec > 0) {
        this.bonusTimeLimitSec += 10;
        if (!silent) {
          this.timeRemaining = Math.max(0, this.timeRemaining) + 10;
          this.lastUrgentSec = -1;
        }
      }
    } else if (cardId === 'fish_immunity') {
      this.fishImmunityCharges += 2;
    } else if (cardId === 'high_voltage') {
      this.electricWallCharges += 2;
    } else if (!silent) {
      if (cardId === 'catnip_spawn') {
        this.spawnImmediateCatnipAhead();
      } else if (cardId === 'catnip_duration') {
        this.catnipState.frenzyTimer = Math.max(this.catnipState.frenzyTimer, 3.0);
      } else if (cardId === 'golden_fortune') {
        this.upgradeUpcomingFishStallsToGolden(2);
      }
    }

    if (!silent) {
      this.audio.playBigHaul();
      this.spawnBurst(this.catX, this.catY + 0.85, this.catZ, 'star', 12);
      this.floatScore.show(
        L(`习得「${spec.nameZh}」！`, `${spec.nameEn}!`),
        this.catX,
        this.catY + 1.55,
        this.catZ,
      );
      this.emitToast(
        L(`秘籍生效：${spec.nameZh} — ${spec.descZh}`, `${spec.nameEn}: ${spec.descEn}`),
        'score',
      );
    }

    this.syncEvolutionTier(!silent);
    this.roguelikePickPending = false;
    this.syncControlsForState();
    this.hudDirty = true;
    this.emitHud();
  }

  /** 为无尽 / 每日模式每存满 5 条鱼自动触发三选一弹窗（每次仅消耗 1 档，连跨多档由主循环落地检测逐次弹出） */
  private maybeTriggerRoguelikeMilestone(): boolean {
    if (!this.isEndlessMode()) return false;
    if (this.loot.bankedFish < this.nextRoguelikeMilestoneFish) return false;
    this.nextRoguelikeMilestoneFish += ROGUELIKE_FISH_MILESTONE;
    const choices = rollRoguelikeChoices(this.activeCardStacks, Math.random, {
      mode: this.gameMode,
      hasTimer: false,
      hasCatnip: true,
      hasGoldenFish: true,
    });
    if (choices.length === 0) return false;
    if (this.callbacks.onRequestRoguelikePick) {
      this.roguelikePickPending = true;
      this.syncControlsForState();
      this.callbacks.onRequestRoguelikePick(choices, {
        totalPicked: totalActiveCardCount(this.activeCardStacks),
        bankedFish: this.loot.bankedFish,
      });
      this.emitHud();
      return true;
    }
    return false;
  }

  startRun(levelOverride?: number, opts?: RunLaunchOptions): void {
    this.audio.unlock();
    if (this.phase === 'playing') return;
    this.clearStaleButtonFocus();
    this.shopShowcase = false;
    this.inspectMode = null;
    this.gameMode = 'stage';
    const prog = this.callbacks.getProgress?.();
    const selected = this.getEffectiveSelectedCatId();
    if (selected !== this.activeCatId) {
      this.setCat(selected, false);
    }
    const desiredLevel = levelOverride ?? prog?.currentLevel ?? this.currentLevelConfig.level;
    this.currentLevelConfig = getLevelConfig(desiredLevel);
    this.configureRunModifiers({ blindboxCards: opts?.blindboxCards, dailySpecial: null });

    const fromTitle = this.phase === 'title';
    this.resetWorld('playing', fromTitle && !this.reducedMotion);
    this.activateInitialRunPerks();
    if (fromTitle && !this.reducedMotion) {
      this.titleIntroTimer = 0.78;
      this.titleYawBlend = 1;
      this.kickSquash(-0.14, -4.4);
      this.spawnBurst(this.catX, 0.08, this.catZ, 'dust', 9, { ring: true, speedScale: 0.9 });
    }
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    const cfg = this.currentLevelConfig;
    const lvCopy = getLocalizedLevelCopy(cfg.level, cfg);
    if (cfg.isTutorial) {
      this.emitToast(
        L(
          '第 1 关：猫会自动前跑！按 A/← 靠左去鱼摊按 Space 偷鱼，再按 W 上墙送回！',
          'Stage 1: Auto-running! Steer left (A/←) to the fish stall, press Space to steal, then W to climb!',
        ),
        'boost',
      );
    } else if (cfg.isBossLevel) {
      const hpNeed = cfg.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP;
      this.emitToast(
        L(
          `终章第 ${cfg.level} 关 ${lvCopy.name}：偷鱼上墙送回扣总管 ${hpNeed} 血，踩果蔬可击退他！`,
          `Stage ${cfg.level} · ${lvCopy.name}: Bank stolen fish from the wall to drain ${hpNeed} Boss HP! Produce staggers him!`,
        ),
        'boost',
      );
    } else {
      this.emitToast(
        L(
          `第 ${cfg.level} 关 ${lvCopy.name}：${cfg.timeLimitSec} 秒内从墙头送回 ${cfg.targetFish} 条鱼！`,
          `Stage ${cfg.level} · ${lvCopy.name}: Bank ${cfg.targetFish} fish from the wall within ${cfg.timeLimitSec}s!`,
        ),
        'boost',
      );
    }
    this.emitHud();
  }

  /** 揭幕后温和预热次级音轨，确保首屏网络专注主场景与墙面壁画 */
  warmSecondaryAudio(): void {
    this.audio.warmSecondaryAudio();
  }

  startEndlessRun(opts?: RunLaunchOptions): void {
    this.audio.unlock();
    if (this.phase === 'playing') return;
    this.clearStaleButtonFocus();
    this.shopShowcase = false;
    this.inspectMode = null;
    this.gameMode = 'endless';
    const selected = this.getEffectiveSelectedCatId();
    if (selected !== this.activeCatId) {
      this.setCat(selected, false);
    }
    const baseEndless = ENDLESS_LEVEL_CONFIG;
    this.currentLevelConfig = opts?.dailySpecial?.theme.twinPatrolAlways
      ? { ...baseEndless, doublePatrolLane: true, patrolCount: Math.max(4, baseEndless.patrolCount) }
      : baseEndless;
    this.configureRunModifiers(opts);

    const fromTitle = this.phase === 'title';
    this.resetWorld('playing', fromTitle && !this.reducedMotion);
    this.activateInitialRunPerks();
    if (fromTitle && !this.reducedMotion) {
      this.titleIntroTimer = 0.78;
      this.titleYawBlend = 1;
      this.kickSquash(-0.14, -4.4);
      this.spawnBurst(this.catX, 0.08, this.catZ, 'lightning', 10, { ring: true, speedScale: 0.95 });
    }
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    if (this.dailySpecial) {
      const th = this.dailySpecial.theme;
      this.emitToast(
        L(
          `肉鸽无限 · 今日特供「${th.nameZh}」！${th.subtitleZh}`,
          `Endless · "${th.nameEn}": ${th.subtitleEn}`,
        ),
        'score',
      );
    } else {
      this.emitToast(
        L(
          '无限肉鸽模式开启！每送回 5 条鱼可三选一【街头猫王秘籍】并进化！',
          'Endless Roguelike! Bank every 5 fish to draft a Street King Card & evolve!',
        ),
        'boost',
      );
    }
    this.emitHud();
  }

  restartRun(opts?: RunLaunchOptions): void {
    this.audio.unlock();
    this.shopShowcase = false;
    this.inspectMode = null;
    const selected = this.getEffectiveSelectedCatId();
    if (selected !== this.activeCatId) {
      this.setCat(selected, false);
    }
    const nextDaily = opts?.dailySpecial !== undefined ? opts.dailySpecial : this.isEndlessMode() ? this.lastEndlessDailyConfig : null;
    if (this.isEndlessMode()) {
      this.currentLevelConfig = nextDaily?.theme.twinPatrolAlways
        ? { ...ENDLESS_LEVEL_CONFIG, doublePatrolLane: true, patrolCount: Math.max(4, ENDLESS_LEVEL_CONFIG.patrolCount) }
        : ENDLESS_LEVEL_CONFIG;
    }
    this.configureRunModifiers({ blindboxCards: opts?.blindboxCards, dailySpecial: nextDaily });
    this.resetWorld('playing', false);
    this.activateInitialRunPerks();
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    const cfg = this.currentLevelConfig;
    this.emitToast(
      this.isEndlessMode()
        ? this.dailySpecial
          ? L(
              `再冲肉鸽无限 ·「${this.dailySpecial.theme.nameZh}」！满 5 鱼选秘籍突破纪录！`,
              `Endless · "${this.dailySpecial.theme.nameEn}" again! Draft cards every 5 fish!`,
            )
          : L(
              '再冲无限模式！越跑越快，挑战更高的偷鱼纪录！',
              'Endless Rush again! Beat your fish record as speed climbs!',
            )
        : cfg.isTutorial
          ? L('重练第 1 关：上墙，踩中末拍 ↓ 送回 1 条鱼！', 'Retry Stage 1: Bank a fish on the final ↓!')
          : cfg.isBossLevel
            ? L(
                `再战第 ${cfg.level} 关：偷鱼上墙送回扣总管 ${cfg.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP} 血，果蔬可击退他！`,
                `Retry Stage ${cfg.level}: Bank fish to deal ${cfg.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP} dmg to the Boss; produce knocks him back!`,
              )
            : L(
                `再战第 ${cfg.level} 关：${cfg.timeLimitSec} 秒内送回 ${cfg.targetFish} 条鱼！`,
                `Retry Stage ${cfg.level}: Bank ${cfg.targetFish} fish within ${cfg.timeLimitSec}s!`,
              ),
      'boost',
    );
    this.emitHud();
  }

  /** 语言切换后立刻推送一帧最新双语 HUD 与实操引导 */
  refreshHudForLocale(): void {
    this.emitHud();
  }

  startNextLevel(opts?: RunLaunchOptions): void {
    this.gameMode = 'stage';
    const nextLv = Math.min(TOTAL_LEVELS, this.currentLevelConfig.level + 1);
    this.startRun(nextLv, opts);
  }

  setUserPaused(paused: boolean): void {
    if (paused) {
      this.input.resetInputs();
      this.input.setControlsVisible(false);
      this.audio.suspendForBackground();
    } else {
      this.audio.resumeFromBackground();
      this.syncControlsForState();
    }
  }

  /** 玩家主动确认退出本局：仅无限模式保留并结算本局鲜鱼与纪录；闯关模式中途退出将丢失本局全部鲜鱼。 */
  exitRunWithSettlement(): void {
    if (this.phase === 'playing' && !this.levelClearPending) {
      this.stopWallRhythm();
      if (this.isEndlessMode()) {
        this.creditRemainingFish();
        if (this.levelFishEaten > this.bestFish) {
          this.bestFish = this.levelFishEaten;
        }
        const rec = this.debugCheatedRun
          ? undefined
          : this.callbacks.onEndlessFinished?.(this.levelFishEaten, this.elapsedMs);
        if (rec) {
          this.isNewEndlessRecord = rec.isNewFishRecord || this.isNewEndlessRecord;
          this.endlessBestFishCache = Math.max(this.endlessBestFishCache, rec.bestFish);
        } else if (this.levelFishEaten > this.endlessBestFishCache && this.levelFishEaten > 0) {
          this.isNewEndlessRecord = true;
          this.endlessBestFishCache = this.levelFishEaten;
        }
      } else {
        // 闯关模式中途退出：丢失本局全部鱼数（已送回 + 嘴里 + 暂存连送赏金），绝不写入钱包或最高纪录
        this.pendingBonusFish = 0;
        this.creditedRun = true;
      }
    }
    this.audio.resumeFromBackground();
    this.returnToTitle();
  }

  /** 看完激励视频后原地复活续关（每局仅限 1 次）：清除追兵、重置位置并提供 3 秒保护期，闯关额外 +20 秒。 */
  reviveFromAd(): boolean {
    if (this.phase !== 'gameover' || this.revivedThisRun) return false;
    this.revivedThisRun = true;
    this.reviveGraceTimer = 3.0;
    this.creditedRun = false;

    this.stopWallRhythm();
    this.phase = 'playing';
    this.caught = false;
    this.caughtKind = undefined;
    this.caughtReason = '';
    this.stunned = false;
    this.stunRemaining = 0;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.electrocuteShockPhase = 0;
    this.pendingElectrocuteSide = null;
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.hitStop = 0;
    this.catchZoom = 0;
    this.waitingClearHate = false;
    this.clearHateWarned = false;
    this.transitionActive = false;
    this.transitionTimer = 0;
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;
    this.patrolContact = null;
    this.pushedByPasserby = false;
    this.pushBackOffset = 0;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.wallDustTimer = 0;
    this.snakeMorph = 0;
    this.lightningLevel = 0;

    this.resetChasers();
    this.chaserHitGrace = Math.max(this.chaserHitGrace, 3.0);
    for (const p of this.patrols) {
      if (p.active && Math.abs(p.z - this.catZ) < 10) {
        p.z = this.catZ - 14;
        p.rig.root.position.z = p.z;
      }
    }
    if (this.bossActive && this.bossRig) {
      this.bossState = 'pursuit';
      this.bossAttack = 'none';
      if (this.isEndlessMode()) {
        const layout = this.getEndlessBossLayout();
        this.bossZ = Math.max(this.bossZ, this.catZ + layout.spawnOffsetZ);
        this.bossEntryTimer = 2.4;
        this.bossSpawnGrace = Math.max(this.bossSpawnGrace, 3.0);
        this.bossPursuitRamp = 0;
        this.bossAttackCooldown = Math.max(this.bossAttackCooldown, 4.2);
      } else {
        this.bossZ = Math.max(this.bossZ, this.catZ + 8.5);
        this.bossAttackCooldown = 3.0;
      }
      this.bossChargeLaneRig.root.visible = false;
      this.bossShockwaveRig.chargeAura.visible = false;
      this.bossShockwaveRig.wallWarnLeft.visible = false;
      this.bossShockwaveRig.wallWarnRight.visible = false;
    }

    this.catX = 0;
    this.catY = 0;
    this.catYaw = 0;
    this.catRoll = 0;
    this.cat.setElectrocute?.(0, 0, this.reduceFlashing);
    this.cat.stunGroup.visible = false;
    this.cat.boostTrail.visible = false;
    this.cat.lightningGroup.visible = false;
    this.catLightningArcs.root.visible = false;
    this.cat.bodyGroup.visible = true;
    this.cat.bodyGroup.scale.set(1, 1, 1);
    this.cat.bodyGroup.rotation.set(0, 0, 0);
    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    this.cat.root.rotation.set(0, 0, 0);
    this.speed = this.isEndlessMode()
      ? this.currentLevelConfig.baseSpeed * Math.max(1, this.speedMultiplier)
      : this.currentLevelConfig.baseSpeed;

    if (!this.isEndlessMode() && this.currentLevelConfig.timeLimitSec > 0) {
      this.timeRemaining = Math.max(0, this.timeRemaining) + 20;
      this.lastUrgentSec = -1;
    }

    this.audio.unlock();
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    this.input.resetInputs();
    this.syncControlsForState();
    this.emitToast(
      !this.isEndlessMode() && this.currentLevelConfig.timeLimitSec > 0
        ? L('复活成功！追兵已清除，限时 +20 秒！', 'Revived! Chasers cleared & +20s!')
        : L('复活成功！追兵已清除，继续冲刺！', 'Revived! Chasers cleared, keep dashing!'),
      'boost',
    );
    this.emitHud();
    return true;
  }

  returnToTitle(): void {
    this.audio.unlock();
    this.shopShowcase = false;
    this.inspectMode = null;
    this.gameMode = 'stage';
    const prog = this.callbacks.getProgress?.();
    this.currentLevelConfig = getLevelConfig(prog?.currentLevel ?? 1);
    this.resetWorld('title', false);
    this.audio.startTitleMusic();
    this.emitHud();
  }

  triggerJumpOrDrop(): void {
    this.audio.unlock();
    if (this.phase !== 'playing' || this.stunned || this.electrocuted || this.pendingElectrocuteSide !== null || this.levelClearPending) return;
    if (this.onWall) {
      if (this.electricWallDashActive) {
        this.finishElectricWallDash('manual', this.elapsedMs);
        return;
      }
      const wallTime = this.wallRun?.tutorialMode ? this.wallRun.time : this.audio.wallTime() - this.wallAudioOffsetSec;
      this.handleWallKey('down', wallTime);
    } else if (!this.transitionActive || this.tableLeapStage === 'down') {
      this.tableLeapStage = 'none';
      this.tableLeapStall = null;
      this.jumpToWall();
    }
  }

  triggerWallKey(dir: WallKey): void {
    this.audio.unlock();
    if (this.phase !== 'playing' || this.stunned || this.electrocuted || this.pendingElectrocuteSide !== null || !this.onWall || this.levelClearPending) return;
    if (this.electricWallDashActive) {
      if (dir === 'down') {
        this.finishElectricWallDash('manual', this.elapsedMs);
      }
      return;
    }
    const wallTime = this.wallRun?.tutorialMode ? this.wallRun.time : this.audio.wallTime() - this.wallAudioOffsetSec;
    this.handleWallKey(dir, wallTime);
  }

  private resetWorld(nextPhase: GamePhase, preserveCamera = false): void {
    if (nextPhase === 'playing' && this.segments.length < WORLD_METRICS.SEGMENT_COUNT) {
      this.ensureAllSegmentsBuilt();
    }
    const cfg = this.currentLevelConfig;
    this.resetChasers();
    this.phase = nextPhase;
    this.wallVisits = 0;
    this.rebuildStallsForLevel(cfg, nextPhase === 'playing');
    this.debugCheatedRun = false;
    this.coverShowcase = false;
    this.titleIntroTimer = 0;
    this.titleYawBlend = 0;
    this.catX = 0;
    this.catY = 0;
    this.catZ = 0;
    this.cameraAnchorZ = 0;
    const willCountdown = nextPhase === 'playing' && cfg.hasStartCountdown;
    this.speed = nextPhase === 'playing' && !willCountdown ? cfg.baseSpeed : 0;
    this.gait.reset();
    this.cat.paws.reset();
    this.playTime = 0;
    this.passerbyToastCooldown = 0;
    this.patrolContact = null;
    this.pushedByPasserby = false;
    this.pushBackOffset = 0;
    this.wallChaseWarnCooldown = 0;
    this.stealLimitToastCooldown = 0;
    this.outrageToastCooldown = 0;
    this.outrageAlertSfxCooldown = 0;
    this.wasOutrageActive = false;
    this.peddlerCueTimer = 0;
    this.goldenRushTriggered = false;
    this.goldenRushTimer = 0;
    this.tableHopCount = 0;
    this.hopTableBufferTimer = 0;
    this.climbWallBufferTimer = 0;
    this.nearHopStall = null;
    this.bossIntroActive = false;
    this.bossIntroTime = 0;
    this.bossIntroStompCount = 0;
    this.bossIntroSmokeTimer = 0;
    this.bossSmokeTimer = 0;
    this.bossSwatPhase = 0;
    this.bossSwatStrike = 0;
    this.bossNearWarned = false;
    this.bossPursuitRamp = 0;
    this.quakeState.y = 0;
    this.quakeState.vy = 0;
    this.quakeState.pitch = 0;
    this.quakeState.vpitch = 0;
    for (const p of this.patrols) {
      p.cueWarned = false;
      p.rig.alertMark.visible = false;
      p.frenzyFlyTimer = 0;
      p.rig.root.rotation.set(0, 0, 0);
      p.rig.bodyGroup.rotation.set(0, 0, 0);
    }

    this.goldenFishStolenCount = 0;
    this.outrageCount = 0;
    this.shockSurvivedCount = 0;
    this.bestSingleHaulCount = 0;
    this.outrageFeverTimer = 0;
    this.outrageFeverFreezeTimer = 0;
    this.autoSnatchCooldown = 0;
    this.lastAutoSnatchStall = null;
    this.firstFamilyMemoryEmitted = false;
    this.wallGraceShieldCount = 0;
    this.pendingBogoFish = 0;
    if (nextPhase !== 'playing') {
      this.activeCardStacks = {};
      this.activeCardOrder = [];
      this.roguelikePickPending = false;
      this.dailySpecial = null;
      this.dailyRng = null;
      this.armorShieldCount = 0;
      this.fishImmunityCharges = 0;
      this.electricWallCharges = 0;
      this.bonusTimeLimitSec = 0;
      this.autoOrangeCooldown = 0;
      this.evolutionTier = 0;
      this.catEvolutionScale = 1.0;
      this.cat.root.scale.setScalar(1.0);
    }
    this.vendorBarks.clear();
    this.loot.reset();
    if (nextPhase === 'playing') {
      this.runSeq += 1;
    }
    this.creditedRun = false;
    this.creditedNetFish = 0;
    this.revivedThisRun = false;
    this.reviveGraceTimer = 0;
    this.pendingBonusFish = 0;
    this.runBonusFishTotal = 0;
    this.runStunCount = 0;
    this.runHitCount = 0;
    this.runFishLostCount = 0;
    this.clearStars = 0;
    this.clearStarEval = null;
    this.clearTimeRemainingSec = 0;
    this.fishStallSpawnCounter = 0;
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;
    this.spilledStalls = 0;
    this.wrongStallsHit = 0;

    this.transitionActive = false;
    this.transitionTimer = 0;

    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.wallDustTimer = 0;
    this.lastWallTapTime = -10;
    this.snakeMorph = 0;
    this.snakeWavePhase = 0;
    this.lightningLevel = 0;
    this.lightningSparkTimer = 0;
    this.lightningTier = 0;
    this.lightningFxCooldown = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;
    this.catYaw = 0;
    this.catRoll = 0;

    this.stunned = false;
    this.stunRemaining = 0;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.electrocuteShockPhase = 0;
    this.pendingElectrocuteSide = null;
    this.wallElectricSparkTimer = 0;
    this.electrocuteSparkTimer = 0;
    this.chaserHitFlashTimer = 0;
    this.cat.bodyGroup.visible = true;
    this.cat.setElectrocute?.(0, 0, this.reduceFlashing);
    this.wallElectricArcs.update('none', 0, 0, this.reducedMotion || this.reduceFlashing);
    this.outrageRing.update(false, 0, 0, this.outrageAggroRadius, 0, 1, this.reducedMotion || this.reduceFlashing);
    this.perfectDashTimer = 0;
    this.wallDropGuideCooldown = 0;
    this.shockedThisRun = false;
    this.applyTimeOfDayLighting(true);
    this.caught = false;
    this.caughtKind = undefined;
    this.caughtReason = '';

    this.distance = 0;
    this.fishStolen = 0;
    this.hate = 0;
    this.escapedCount = 0;
    this.escapeProgress = 0;
    this.timeRemaining = cfg.timeLimitSec > 0 ? cfg.timeLimitSec + this.bonusTimeLimitSec : 0;
    this.elapsedMs = 0;
    this.clearTimeMs = 0;
    const prog = this.callbacks.getProgress?.();
    this.bestLevelTimeMs = this.isEndlessMode() ? 0 : (prog?.levelBestTimesMs?.[cfg.level] ?? 0);
    this.isNewTimeRecord = false;
    this.endlessBestFishCache = prog?.endlessBestFish ?? 0;
    this.endlessRunStartBestFish = this.endlessBestFishCache;
    this.endlessSpeedBonus = 0;
    this.speedMultiplier = 1;
    this.peakSpeedMultiplier = 1;
    this.lastSpeedMilestone = 0;
    this.isNewEndlessRecord = false;
    this.endlessRecordToastShown = false;
    // 第 2~10 关与无限模式开局播放 3-2-1-开偷 倒计时（3: 2.15~1.55, 2: 1.55~0.95, 1: 0.95~0.35, 0 开偷: 0.35~0）
    this.startCountdownTimer = willCountdown ? 2.15 : 0;
    this.lastCountdownStep = willCountdown ? 3 : -1;
    this.lastUrgentSec = -1;
    this.waitingClearHate = false;
    this.clearHateWarned = false;
    this.levelClearPending = false;
    this.levelClearDelay = 0;
    this.finaleCutsceneActive = false;
    this.finaleCutsceneTime = 0;
    this.finalePortalZ = 0;
    this.finaleWhiteFade = 0;
    this.finaleCatDoor.root.visible = false;
    this.finaleFillBoost = 0;
    this.syncDynamicFillLight();
    this.mouthOpen = 0;
    this.cat.setMouthOpen?.(0);

    this.guideState = { ...EMPTY_GUIDE };
    this.choiceRemaining = 0;
    this.guideTimeScale = 1;
    this.input.resetInputs();

    this.fx.clear();
    this.floatScore.hide();
    this.shake.reset();
    this.squash = 0;
    this.squashVel = 0;
    this.bodyPitch = 0;
    this.earFlop = 0;
    this.runDustTimer = 0;
    this.prevCatY = 0;
    this.blinkT = -1;
    this.blinkTimer = 2.4;
    this.chompTimer = 0;
    this.chompBite = -1;
    this.mouthFishPop = 1;
    this.hitStop = 0;
    this.catchZoom = 0;

    // 从身后一段开始，向前铺满街景池；第 10 关开场镜头需朝猫身后看，确保后方街景铺够 115m 不出现断头路
    const segStartLead = nextPhase === 'playing' && cfg.isBossLevel ? 3.5 : 0.5;
    for (let i = 0; i < this.segments.length; i++) {
      const z = WORLD_METRICS.SEGMENT_LENGTH * (segStartLead - i);
      this.segments[i].z = z;
      this.segments[i].group.position.set(0, 0, z);
    }

    // 重置摊位与摊贩（第 1 关首摊贴近开局左侧方便第一眼就看清实操目标）
    this.layoutStallsForLevel(cfg, nextPhase === 'playing');

    // 重置路中漫步行人（按当前关卡配置启用；第 1 关隐藏无路人干扰）
    const endlessOpener = this.isEndlessMode();
    const patrolSpacing = endlessOpener ? 58 : cfg.doublePatrolLane ? 42 : 54;
    for (let i = 0; i < this.patrols.length; i++) {
      const patrol = this.patrols[i];
      const active = i < cfg.patrolCount;
      patrol.active = active;
      patrol.rig.root.visible = active;
      if (endlessOpener) {
        patrol.z = -62 - i * patrolSpacing;
        patrol.baseX = i === 0 ? 0 : i % 2 === 1 ? -1.2 : 1.2;
        patrol.patrolAmp = i === 0 ? 0.45 : 0.75;
      } else if (cfg.doublePatrolLane && i === 1) {
        // 第 4 关起：第 2 位行人贴近第 1 位做错位窄道阻挡
        patrol.z = -58;
        patrol.baseX = 1.45;
        patrol.patrolAmp = 0.72;
      } else {
        patrol.z = cfg.level === 2 && i === 0 ? -68 : -54 - i * patrolSpacing;
        patrol.baseX = cfg.doublePatrolLane && i === 0 ? -1.35 : i === 0 ? 0 : i % 2 === 1 ? -1.15 : 1.15;
        patrol.patrolAmp = cfg.doublePatrolLane && i === 0 ? 0.65 : i === 0 ? 0.25 : 1.15;
      }
      patrol.x = patrol.baseX;
      patrol.patrolPhase = i * 1.6;
      patrol.rig.root.position.set(patrol.x, 0, patrol.z);
      patrol.rig.root.rotation.set(0, 0, 0);
      patrol.rig.bodyGroup.rotation.set(0, 0, 0);
      patrol.bump = 0;
      patrol.frenzyFlyTimer = 0;
    }

    // 横栏只随本次墙上谱面的上箭头出现；进关卡前预计算满 10 组随机上墙顺序及障碍偏移队列。
    for (const obs of this.wallObstacles) obs.active = obs.mesh.visible = false;
    this.wallPlanQueue.prefill(this.buildCurrentWallPlanSpec());

    // 重置四大关卡新机制对象池与计数器
    this.resetStageMechanicsWorld(nextPhase);
    if (nextPhase === 'playing' && this.fallbackVendorPending) {
      this.upgradeVendorsToGlb(Infinity);
    }
    if (nextPhase === 'playing' && cfg.isBossLevel && willCountdown) {
      this.startBossIntroCloseup();
    }

    // 重置飘浮白云（高空远侧避开俯视视口）
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.z = -38 - i * 24;
      c.mesh.position.set(c.baseX, c.y, c.z);
    }
    this.updateClouds(0);

    this.cat.setMouthItem(null);
    this.cat.stunGroup.visible = false;
    this.cat.boostTrail.visible = false;
    this.cat.lightningGroup.visible = false;
    this.catLightningArcs.root.visible = false;
    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    this.syncTitleCatPosition();
    this.cat.root.rotation.set(0, nextPhase === 'title' ? -2.36 : preserveCamera ? -2.36 : 0, 0);
    this.cat.bodyGroup.rotation.set(0, 0, 0);
    this.cat.bodyGroup.scale.set(1, 1, 1);
    this.cat.headGroup.rotation.x = 0;
    this.cat.mouthFish.scale.setScalar(1.26);
    this.cat.mouthFish.rotation.z = 0;
    this.cat.mouthBread.scale.setScalar(1.18);
    this.cat.mouthBread.rotation.z = 0;
    for (const eye of this.cat.eyes) eye.scale.y = 1;
    this.cat.shadowDisc.position.y = 0.025;
    this.cat.shadowDisc.scale.setScalar(1);
    this.applyCatMorphAndLightning(0, 0);

    if (willCountdown && !this.bossIntroActive) {
      this.audio.playCountdownTick(false);
    }

    if (!preserveCamera) {
      this.updateCamera(1);
    }
    this.updateQuantizedSunShadow();
    this.syncControlsForState();
    this.emitHud();
    if (nextPhase === 'playing' && cfg.hasEndingVideo) this.callbacks.prepareFinaleDoor?.(this.finaleCatDoor.root);
  }

  private detachBorrower(post: VendorPost): void {
    const c = this.chaserAtStall.get(post);
    if (!c) return;
    this.dropChaserView(c); c.visualHome = undefined;
    this.chaserAtStall.delete(post);
  }

  private placeStall(stall: StallEntity, z: number, allowGolden = true): void {
    this.detachBorrower(stall);
    if (stall.partner) this.detachBorrower(stall.partner);
    const sign = stall.side === 'left' ? -1 : 1;
    stall.z = z;
    stall.intact = true;
    stall.rewardsFish = false;
    stall.isGoldenFish = false;
    stall.vendorState = 'idle';
    stall.enragedSprint = false;
    stall.alertTimer = 0;
    stall.chaseElapsed = 0;
    stall.spillActive = false;
    stall.spillTime = 0;
    stall.frenzyFlipped = false;
    stall.frenzyFlipTime = 0;
    stall.frenzyFlipDir = sign;
    stall.charmedCooldown = 0;

    if (stall.kind === 'fish' && allowGolden) {
      const goldenBonusChance =
        getTalentGoldenBonusChance(this.getShopTalents().golden_chance) +
        this.getCardStack('golden_fortune') * 0.4 +
        (this.dailySpecial?.theme.goldenFishBonusChance ?? 0);
      const rng = this.dailyRng ?? Math.random;
      if (stall.planSeq === 0) {
        if (this.currentLevelConfig.hasGoldenFish) {
          this.fishStallSpawnCounter += 1;
        }
        stall.isGoldenFish = Boolean(stall.planFirstGolden);
      } else if (this.currentLevelConfig.hasGoldenFish) {
        this.fishStallSpawnCounter += 1;
        // 第 5~10 关与无限模式每第 3 个鱼摊（及黄金鱼潮期间 75% 概率）刷出「双倍大金鱼」，再叠加天赋/卡牌/每日特供加成
        const rushActive = this.goldenRushTimer > 0;
        const baseGold = rushActive ? this.fishStallSpawnCounter % 4 !== 0 : this.fishStallSpawnCounter % 3 === 0;
        if (baseGold || (goldenBonusChance > 0 && rng() < goldenBonusChance)) {
          stall.isGoldenFish = true;
        }
      } else if (!this.currentLevelConfig.isTutorial && goldenBonusChance > 0 && rng() < goldenBonusChance) {
        stall.isGoldenFish = true;
      }
    }

    const rig = stall.stallRig;
    rig.root.visible = true;
    rig.root.position.set(sign * WORLD_METRICS.STALL_CENTER_X, 0, z);
    rig.root.rotation.set(0, 0, 0);
    rig.basinGroup.position.set(rig.basinOriginX, rig.basinOriginY, 0);
    rig.basinGroup.rotation.set(0, 0, 0);
    rig.stolenFish.visible = stall.kind === 'fish';
    rig.setGoldenFish(stall.isGoldenFish);
    rig.stolenFish.scale.setScalar(stall.isGoldenFish ? 1.88 : 1.38);
    rig.root.userData.propsVisible = true;
    for (const slot of rig.spilledFish) {
      slot.mesh.position.copy(slot.restPos);
      slot.mesh.rotation.set(0, slot.restRotY, slot.restRotZ);
    }
    rig.setSpilledVisualMode(false);
    // 去掉鱼摊前面地面圆圈，保持清爽街巷观感
    rig.baitRing.visible = false;
    // 金鱼靠货盘临街一侧，侧身面向来路，棚檐和近端摊主不会挡住整条鱼。
    rig.stolenFish.position.set(rig.basinOriginX - sign * (stall.isGoldenFish ? 0.42 : 0.12), stall.isGoldenFish ? 1.48 : 1.38, stall.isGoldenFish ? 0.53 : 0.02);
    rig.stolenFish.rotation.y = stall.isGoldenFish ? sign * 1.20 : 0.55 - sign * 0.35;
    // 木桌 Z 范围 [-1.47, +1.47]，两人在桌子对角，追击从各自站位开始。
    stall.vendorX = sign * (WORLD_METRICS.STALL_CENTER_X + (stall.isGoldenFish ? 0.30 : -0.26));
    stall.vendorZ = z + 2.08;
    const yaw = -sign * Math.PI * 0.45;
    this.placeVendor(stall.vendorRig, stall.vendorX, stall.vendorZ, yaw);
    if (stall.isGoldenFish) {
      if (!stall.partner) {
        stall.partner = this.freeGoldPosts.pop() ?? { vendorRig: this.buildVendorRig(this.stallGeo, 1, false, 'fish') };
        this.scene.add(stall.partner.vendorRig.root);
      }
      this.placeVendor(stall.partner.vendorRig, sign * (WORLD_METRICS.STALL_CENTER_X - 1.24), z - 1.94, yaw * 1.25);
    } else if (stall.partner) {
      stall.partner.vendorRig.root.removeFromParent();
      this.freeGoldPosts.push(stall.partner); stall.partner = undefined;
    }
    stall.alertPop = 1;
    stall.steamTimer = 0;
    rig.stolenFish.rotation.z = 0.36;
  }

  private placeVendor(rig: VendorRig, x: number, z: number, yaw: number): void {
    rig.root.visible = true; rig.bodyGroup.visible = true; rig.root.position.set(x, 0, z); rig.root.rotation.set(0, yaw, 0);
    rig.angryBrows.visible = rig.alertMark.visible = false;
    rig.alertMark.scale.setScalar(1);
    rig.bodyGroup.position.set(0, 0, 0); rig.bodyGroup.scale.setScalar(1); rig.bodyGroup.rotation.set(0, 0, 0);
  }

  /** 轻松跑酷 / 顺手牵鱼卡 / 云朵吸鱼光环：地面贴近鱼摊免按上桌直接顺手入嘴 */
  private performQuickAutoFishSnatch(stall: StallEntity, hasAutoCard: boolean, isMagnet: boolean): void {
    stall.intact = false;
    stall.stallRig.stolenFish.visible = false;
    stall.stallRig.baitRing.visible = false;
    stall.spillActive = true;
    stall.spillTime = 0;
    this.spilledStalls += 1;

    this.provokeStall(stall);
    const x = stall.stallRig.root.position.x;
    const stallPan = this.panFromWorldX(x);
    this.audio.playVendorAlert(stallPan);
    this.loot.push(stall.isGoldenFish ? 'gold' : 'fish');
    this.fishStolen++;
    if (stall.isGoldenFish) this.goldenFishStolenCount++;
    this.audio.playFishSteal(stallPan);
    this.spawnBurst(x, 1.35, stall.z, 'fish', stall.isGoldenFish ? 14 : 8);
    this.floatScore.show(
      stall.isGoldenFish
        ? L(isMagnet ? '吸金鱼 +2' : '顺金鱼 +2', '+2')
        : L(isMagnet ? '吸鱼 +1' : '顺鱼 +1', '+1'),
      x,
      1.65,
      stall.z,
    );
    this.vendorBarks.trigger(stall.isGoldenFish ? 'steal_gold' : 'steal_fish', stall.vendorX, 0, stall.vendorZ);
    this.mouthFishPop = 0;
    this.cat.setMouthItem(this.loot.top);
    this.kickSquash(-0.07, 3.2);
    if (hasAutoCard) {
      this.perfectDashTimer = Math.max(this.perfectDashTimer, 0.7);
    }
    if (this.getCardStack('orange_cannon') > 0) {
      this.launchAutoOrangeCounter(x, stall.z);
    }
    this.applyBuyOneGetOneFishBonus(x, stall.z, stall.isGoldenFish ? 2 : 1);
    if (this.isOutrageActive()) {
      this.outrageAlertSfxCooldown = Math.max(this.outrageAlertSfxCooldown, 0.2);
      this.updateOutrageAggro();
    }
    this.syncControlsForState();
    this.hudDirty = true;
    this.emitHud();
  }

  private startTableSteal(stall: StallEntity): void {
    const sign = stall.side === 'left' ? -1 : 1;
    this.tableLeapStage = 'up';
    this.tableLeapStall = stall;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.16;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * WORLD_METRICS.STALL_CENTER_X;
    this.transEndY = WORLD_METRICS.STALL_TABLE_TOP_Y;
    this.transArcHeight = 0.72;

    this.kickSquash(-0.12, 5.2);
    this.audio.playTableHop();
    this.syncControlsForState();
  }

  private completeTableFishSnatch(stall: StallEntity): void {
    stall.intact = false;
    stall.stallRig.stolenFish.visible = false;
    stall.stallRig.baitRing.visible = false;
    this.tableHopCount += 1;

    // 跳上桌面都会把货盘踩翻滚落满地
    stall.spillActive = true;
    stall.spillTime = 0;
    stall.stallRig.setSpilledVisualMode(true);
    this.spilledStalls += 1;

    this.provokeStall(stall);
    this.shake.add(0.15);
    const x = stall.stallRig.root.position.x;
    const stallPan = this.panFromWorldX(x);
    this.audio.playVendorAlert(stallPan);
    if (stall.kind === 'fish') {
      this.loot.push(stall.isGoldenFish ? 'gold' : 'fish');
      this.fishStolen++;
      if (stall.isGoldenFish) this.goldenFishStolenCount++;
      if (this.fishStolen === 1 && this.currentLevelConfig.isTutorial) this.choiceRemaining = 5;
      this.audio.playFishSteal(stallPan);
      this.spawnBurst(x, 1.35, stall.z, 'fish', stall.isGoldenFish ? 14 : 8);
      this.floatScore.show(stall.isGoldenFish ? '+2' : '+1', x, 1.65, stall.z);
      this.vendorBarks.trigger(stall.isGoldenFish ? 'steal_gold' : 'steal_fish', stall.vendorX, 0, stall.vendorZ);
      if (this.getCardStack('orange_cannon') > 0) {
        this.launchAutoOrangeCounter(x, stall.z);
      }
      this.applyBuyOneGetOneFishBonus(x, stall.z, stall.isGoldenFish ? 2 : 1);
    } else {
      if (stall.kind === 'bakery') {
        this.loot.push('bread');
        this.emitToast(L('叼到面包！下次被抓时，摊主拿走面包就不追了。', 'Bread on top! The next vendor to catch you stops for a snack.'), 'boost');
        this.vendorBarks.trigger('steal_bread', stall.vendorX, 0, stall.vendorZ);
      } else {
        this.wrongStallsHit++;
      }
      this.audio.playBumpPasserby(stallPan);
      this.spawnBurst(x, 1.28, stall.z, stall.kind === 'fruit' ? 'fruit' : stall.kind === 'veggie' ? 'veggie' : 'crumb', 10);
    }
    if (stall.kind === 'fish' || stall.kind === 'bakery') {
      this.mouthFishPop = 0;
      this.cat.setMouthItem(this.loot.top);
    }

    // 嘴满瞬间立即结算民愤吸引范围，拉起周边静止商贩主动出击
    if (this.isOutrageActive()) {
      this.outrageAlertSfxCooldown = Math.max(this.outrageAlertSfxCooldown, 0.2);
      this.updateOutrageAggro();
    }

    // 从商贩桌面顺势跃回道路
    const sign = stall.side === 'left' ? -1 : 1;
    this.tableLeapStage = 'down';
    this.tableLeapStall = null;
    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.19;
    this.transStartX = this.catX;
    this.transStartY = WORLD_METRICS.STALL_TABLE_TOP_Y;
    this.transEndX = sign * 2.45;
    this.transEndY = 0;
    this.transArcHeight = 0.5;
    this.kickSquash(0.04, 3);

    this.syncControlsForState();
    this.emitHud();
  }

  private jumpToWall(): void {
    if (
      this.currentLevelConfig.isTutorial &&
      this.fishStolen === 0 &&
      this.loot.count === 0 &&
      this.loot.bankedFish === 0
    ) {
      this.emitToast(
        L(
          '先靠左到鱼摊旁按 Space 偷到第 1 条鱼，再按 W / ↑ 上墙送回哦！',
          'Steer left to a fish stall and press Space first, then climb with W / ↑!',
        ),
        'boost',
      );
      return;
    }
    const moveDir = this.input.horizontal('move');
    const side: 'left' | 'right' =
      moveDir < -0.2 ? 'left' : moveDir > 0.2 ? 'right' : this.catX <= 0 ? 'left' : 'right';

    const sign = side === 'left' ? -1 : 1;

    // 落地后 0.5s 延迟窗口内若立刻跳回刚离开的同一侧墙，立即兑现通电防止同侧连刷；跳向对侧则静默取消预约
    if (this.pendingElectrifyWallSide !== 'none') {
      const pendingSide = this.pendingElectrifyWallSide;
      this.pendingElectrifyWallSide = 'none';
      this.pendingElectrifyDelay = -1;
      if (side === pendingSide) {
        this.electrifyWallOnDepart(pendingSide);
      }
    }

    // 跳向已通电的围墙时：若有带电上墙次数则直接化身闪电沿栏杆左右加速（最长 3 秒，可随时下墙存鱼）；若有飞檐护盾则消耗 1 层免伤断电；否则触电
    if (side === this.electrifiedWallSide) {
      if (this.electricWallCharges > 0) {
        this.electricWallCharges -= 1;
        this.electrifiedWallSide = 'none';
        this.pendingElectrocuteSide = null;
        this.pendingElectrifyWallSide = 'none';
        this.pendingElectrifyDelay = -1;
        this.wallElectricArcs.update('none', this.cameraAnchorZ, this.idleTime, this.reduceFlashing);
        this.stopWallRhythm();

        this.onWall = true;
        this.wallSide = side;
        this.electricWallDashActive = true;
        this.electricWallDashTimer = 3.0;
        this.wallCombo = 5;
        this.wallBoost = true;
        this.wallBoostTimer = 3.5;
        this.wallTapRate = 8.0;
        this.snakeMorph = 1;
        this.lightningLevel = 1;
        this.snakeOffset = 0;
        this.snakeTargetOffset = 0;
        const planSpec = this.buildCurrentWallPlanSpec();
        this.electricWallCruiseSpeed = planSpec.plannedWallSpeed * 1.42;
        this.speed = this.electricWallCruiseSpeed;
        this.shockSurvivedCount += 1;

        this.transitionActive = true;
        this.transitionTimer = 0;
        this.transitionDuration = 0.22;
        this.transStartX = this.catX;
        this.transStartY = this.catY;
        this.transEndX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.18);
        this.transEndY = WORLD_METRICS.WALL_TOP_Y;
        this.transArcHeight = 1.18;

        this.audio.playJumpWall();
        this.audio.playLightningTransform();
        this.kickSquash(-0.16, 6.2);
        this.shake.add(0.26);
        this.spawnBurst(sign * (WORLD_METRICS.WALL_CENTER_X - 0.18), WORLD_METRICS.WALL_TOP_Y + 0.5, this.catZ, 'lightning', 18);
        this.floatScore.show(
          L(`带电闪电冲刺！(剩${this.electricWallCharges}次)`, `VOLT WALL DASH! (${this.electricWallCharges} left)`),
          sign * (WORLD_METRICS.WALL_CENTER_X - 0.18),
          WORLD_METRICS.WALL_TOP_Y + 1.4,
          this.catZ,
        );
        this.emitToast(
          L(
            '带电冲刺 3s！随时按 ↓ 下墙存鱼',
            'Volt Dash 3s! Press ↓ anytime to bank',
          ),
          'score',
          true,
        );
        this.syncControlsForState();
        this.emitHud();
        return;
      } else if (this.consumeWallGraceShield(sign * WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y + 0.5)) {
        this.electrifiedWallSide = 'none';
        this.wallElectricArcs.update('none', this.cameraAnchorZ, this.idleTime, this.reduceFlashing);
        this.emitToast(L('飞檐身法轻点断电！免晕安稳上墙！', 'Roof Acrobat discharged the electric wall cleanly!'), 'boost');
      } else {
        this.pendingElectrocuteSide = side;
        this.transitionActive = true;
        this.transitionTimer = 0;
        this.transitionDuration = 0.22;
        this.transStartX = this.catX;
        this.transStartY = this.catY;
        this.transEndX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.36);
        this.transEndY = WORLD_METRICS.WALL_TOP_Y + 0.28;
        this.transArcHeight = 1.05;
        this.audio.playJumpWall();
        this.kickSquash(-0.15, 5.8);
        this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 6);
        this.syncControlsForState();
        this.emitHud();
        return;
      }
    }

    // 上墙到另一边安全围墙时，原带电围墙电流立刻消失
    if (this.electrifiedWallSide !== 'none') {
      const oldSign = this.electrifiedWallSide === 'left' ? -1 : 1;
      this.electrifiedWallSide = 'none';
      this.wallElectricArcs.update('none', this.cameraAnchorZ, this.idleTime, this.reducedMotion);
      this.spawnBurst(
        oldSign * WORLD_METRICS.WALL_CENTER_X,
        WORLD_METRICS.WALL_TOP_Y + WORLD_METRICS.WALL_BAR_HEIGHT,
        this.catZ - 4,
        'lightning',
        8,
      );
      this.emitToast(L('对侧围墙已断电！', 'Opposite wall discharged!'), 'boost');
    }

    this.onWall = true;
    this.wallSide = side;
    this.floatScore.hide();
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    const climbPerk = getCatDefinition(this.activeCatId).perk;
    this.wallGraceShieldCount = climbPerk.wallGraceShield ?? 0;
    if (this.chasers.length > 0 && !this.currentLevelConfig.isTutorial) {
      const nearestC = this.chasers.find((ch) => ch.mode === 'pursuit' && !this.isVendorOffScreen(ch));
      if (nearestC) this.vendorBarks.trigger('wall_escape', nearestC.x, 0, nearestC.z);
    }
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.wallDustTimer = 0;
    this.lastWallTapTime = -10;
    this.snakeOffset = this.snakeTargetOffset = -sign * 0.14;
    const wallStartZ = this.catZ;
    const planSpec = this.buildCurrentWallPlanSpec();
    this.wallPlanQueue.syncSpecIfChanged(planSpec);
    const plan = this.wallPlanQueue.consume(side, planSpec.plannedWallSpeed, planSpec);
    const { notes, tickSeconds, visit, hasClothesline: useClothesline, clotheslineWithObstacle, wallCruiseSpeed } = plan;
    this.wallVisits = visit + 1;
    this.speed = wallCruiseSpeed;
    const tutorialMode = this.currentLevelConfig.isTutorial;
    let clotheslineItem: ClotheslinePoolItem | null = null;
    if (useClothesline) {
      clotheslineItem = this.clotheslines.find((c) => !c.active) ?? this.clotheslines[0] ?? null;
      if (clotheslineItem) {
        clotheslineItem.active = true;
        clotheslineItem.fromSide = side;
        clotheslineItem.withObstacle = clotheslineWithObstacle;
        clotheslineItem.z = wallStartZ - plan.clotheslineOffsetZ;
        clotheslineItem.rig.obstacleGroup.visible = clotheslineWithObstacle;
        clotheslineItem.rig.root.position.set(0, 0, clotheslineItem.z);
        clotheslineItem.rig.root.visible = true;
      }
    }
    const inputProbe = this.input as {
      getWallDropPromptKey?: () => string;
      getActiveDevice?: () => ActiveInputDevice;
    };
    const dropHint = inputProbe.getWallDropPromptKey?.();
    const initialDevice = inputProbe.getActiveDevice?.() ?? 'keyboard';
    const initialKeyHints = this.resolveWallBeatKeyHints();
    const hud = new WallRhythmHud(
      this.input.isTouchUiVisible?.() ?? this.input.platform === 'mobile',
      tickSeconds,
      tutorialMode,
      (key, stamp) => {
        if (this.wallRun) this.wallRun.hudHeldKey = key;
        this.input.queuePress(wallKeyToAction(key), stamp);
      },
      dropHint,
      initialDevice,
      (key) => {
        if (this.wallRun && this.wallRun.hudHeldKey === key) {
          this.wallRun.hudHeldKey = null;
        }
      },
      initialKeyHints,
    );
    const goAt = WALL_CUE_GO_AT;
    this.wallRun = {
      hud,
      notes,
      tickSeconds,
      cursor: 0,
      time: 0,
      travelTime: 0,
      wallStartZ,
      wallCruiseSpeed,
      extraSprintZ: 0,
      jumpAt: -10,
      jumpApexAt: -10,
      jumpFallDuration: WALL_JUMP_FALL_SEC,
      jumpStartHeight: 0,
      jumpDuration: WALL_JUMP_SECONDS,
      goAt,
      cueStage: 0,
      tutorialMode,
      waitingForKey: false,
      missCount: 0,
      lastHitKey: null,
      lastDevice: initialDevice,
      hasClothesline: useClothesline,
      clotheslineWithObstacle,
      clotheslineItem,
      ropeCrossing: false,
      ropePhase: 'none',
      ropeHoldKey: null,
      ropeHoldStartTime: 0,
      ropeHoldEndTime: 0,
      ropeHoldProgress: 0,
      ropeLastHeldTime: -10,
      ropeVaultStartTime: 0,
      ropeVaultEndTime: 0,
      hudHeldKey: null,
      guidePauseKind: 'none',
      guideCrossTriggered: false,
      guideSheetTriggered: false,
      ropeFromSide: side,
      ropeToSide: side === 'left' ? 'right' : 'left',
      ropeStartTime: 0,
      ropeEndTime: 0,
      ropeCrossed: false,
      ropeObstacleCleared: false,
    };
    hud.batch(notes);
    hud.draw(notes, 0, 0, 0, { tutorial: tutorialMode, waiting: false });
    this.audio.startWallDj(tickSeconds, visit, tutorialMode);
    this.audio.updateWallDj(notes, tutorialMode ? 0 : this.audio.wallTime());
    this.placePrecomputedWallObstacles(plan, wallStartZ);

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.26;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.18) + this.snakeOffset;
    this.transEndY = WORLD_METRICS.WALL_TOP_Y;
    this.transArcHeight = 1.35;

    this.audio.playJumpWall();
    this.kickSquash(-0.16, 6.2);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 7);
    this.spawnBurst(this.catX, this.catY + 0.06, this.catZ, 'dust', 6, { ring: true, sizeScale: 0.85 });
    this.syncControlsForState();
    this.updateTutorialGuide(0);
    this.emitHud();
  }

  private resolveWallDropHintKey(): string {
    if (this.input.isTouchUiVisible?.()) return '↓';
    const probe = this.input as { getWallDropPromptKey?: () => string };
    return probe.getWallDropPromptKey?.() || '↓ / S';
  }

  private scheduleWallElectrifyOnDepart(departedSide: WallSide): void {
    if (departedSide === 'none' || this.phase !== 'playing' || this.levelClearPending) return;
    this.pendingElectrifyWallSide = departedSide;
    this.pendingElectrifyDelay = -1;
  }

  private electrifyWallOnDepart(departedSide: WallSide): void {
    if (departedSide === 'none' || this.phase !== 'playing') return;
    this.electrifiedWallSide = departedSide;
    this.wallElectricSparkTimer = 0.08;
    const sign = departedSide === 'left' ? -1 : 1;
    this.audio.playWallElectrify();
    this.spawnBurst(
      sign * (WORLD_METRICS.WALL_CENTER_X + 0.34),
      WORLD_METRICS.WALL_TOP_Y + WORLD_METRICS.WALL_BAR_HEIGHT + 0.04,
      this.catZ - 1.2,
      'lightning',
      10,
    );
    if (!this.shownWallElectrifyTip) {
      this.shownWallElectrifyTip = true;
      this.emitToast(
        L('该侧围墙已通蓝电！下次去另一边上墙即可断电。', 'Wall electrified! Climb the opposite wall next to discharge it.'),
        'warn',
        true,
      );
    }
    this.hudDirty = true;
  }

  private triggerWallElectrocution(side: 'left' | 'right'): void {
    const sign = side === 'left' ? -1 : 1;
    this.pendingElectrocuteSide = null;
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.transitionActive = false;
    this.transitionTimer = 0;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.electrifiedWallSide = side;

    this.electrocuted = true;
    this.shockedThisRun = true;
    this.shockSurvivedCount += 1;
    this.runHitCount++;
    this.electrocuteTimer = 0.58;
    this.electrocuteSide = side;
    this.electrocuteShockPhase = 0;
    this.electrocuteSparkTimer = 0;
    this.speed = 1.8;

    const immunityBlocked = this.loot.fishCount > 0 && this.tryConsumeFishImmunity(sign * WORLD_METRICS.WALL_CENTER_X);
    const lost = immunityBlocked ? null : this.loot.dropTopItem();
    this.recordDroppedItem(lost);
    if (lost) {
      this.mouthFishPop = 1;
      this.cat.setMouthItem(this.loot.top);
      this.floatScore.show(
        lost === 'gold' ? '−2' : lost === 'bread' ? L('−面包', '−BREAD') : '−1',
        sign * (WORLD_METRICS.WALL_CENTER_X - 0.44),
        WORLD_METRICS.WALL_TOP_Y + 1.26,
        this.catZ,
      );
      this.spawnBurst(
        sign * (WORLD_METRICS.WALL_CENTER_X - 0.44),
        WORLD_METRICS.WALL_TOP_Y + 0.81,
        this.catZ,
        lost === 'bread' ? 'crumb' : 'fish',
        8,
      );
      this.hudDirty = true;
    }

    this.catX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.44);
    this.catY = WORLD_METRICS.WALL_TOP_Y + 0.36;
    this.cat.setElectrocute?.(1, 0);
    this.audio.playElectrocute();
    this.callbacks.onDamageFeedback?.(side, true);
    this.shake.add(0.55);
    this.spawnBurst(this.catX, this.catY + 0.48, this.catZ, 'lightning', 16);
    this.emitToast(
      lost === 'bread'
        ? L('被电晕，面包掉了！去另一边上墙才能断电！', 'Electrocuted & dropped bread! Climb the other wall to discharge!')
        : lost
          ? L('被电晕，鱼掉了！去另一边上墙才能断电！', 'Electrocuted & dropped a fish! Climb the other wall to discharge!')
          : L('这边围墙通电了！去另一边上墙才能断电！', 'Wall electrified! Climb the other wall to discharge it!'),
      'danger',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private dropFromWall(delivery: HudSnapshot['bankDelivery']): void {
    const departedSide = this.wallSide;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.tableHopCount = 0;
    this.hopTableBufferTimer = 0;
    this.climbWallBufferTimer = 0;
    this.nearHopStall = null;
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.pendingElectrocuteSide = null;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.cat.setElectrocute?.(0, 0);
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.27;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * 2.15;
    this.transEndY = 0;
    this.transArcHeight = 0.72;

    this.audio.playDropWall();
    this.kickSquash(0.06, 2.4);
    this.scheduleWallElectrifyOnDepart(departedSide);
    // 正常存鱼下墙给予短促落地衔接缓冲，避免刚送完鱼就被墙根保留的追兵瞬间拦截
    this.chaserHitGrace = Math.max(this.chaserHitGrace, 0.85);
    this.wallDropGuideCooldown = 1.25;
    this.syncControlsForState();
    this.emitHud(delivery);
  }

  private stopWallRhythm(holdAudio = 0): void {
    if (!this.wallRun) return;
    if (this.wallRun.clotheslineItem) {
      this.wallRun.clotheslineItem.active = false;
      this.wallRun.clotheslineItem.rig.root.visible = false;
      this.wallRun.clotheslineItem = null;
    }
    this.wallRun.hud.dispose();
    this.wallRun = null;
    this.audio.stopWallDj(holdAudio);
    for (const obs of this.wallObstacles) obs.active = obs.mesh.visible = false;
  }

  /** 消耗 1 次飞檐身法护身（栗子 / 弹簧肉垫卡），免于横栏或通电失误并保留连击 */
  private consumeWallGraceShield(x: number, y: number): boolean {
    if (this.wallGraceShieldCount <= 0) return false;
    this.wallGraceShieldCount -= 1;
    this.audio.playPerfectWall();
    this.spawnBurst(x, y, this.catZ, 'boost', 10);
    this.floatScore.show(L('飞檐护身！', 'ACROBAT SAVE!'), x, y + 0.9, this.catZ);
    this.hudDirty = true;
    return true;
  }

  clearTransientPopups(): void {
    this.floatScore.hide();
    this.vendorBarks.update(0, this.camera, true);
  }

  /**
   * 提前或未按完前序所有拍点时安全下墙：
   * - 绝不眩晕、绝不掉鱼，嘴里的鱼和面包原样保留在口中（方便继续去偷更多鱼）；
   * - 不会提前存鱼，也不会在第 10 关提前扣总管血量；唯有完整跑完墙头按键才存鱼扣血。
   */
  private dropWallEarlyKeepFish(reason: 'early_manual' | 'incomplete_notes'): void {
    const run = this.wallRun;
    if (!run) return;
    if (run.guidePauseKind !== 'none') {
      run.guidePauseKind = 'none';
      this.audio.setWallDjWaiting(false);
      this.audio.setWallDjFrozen(false);
    }
    this.guideTimeScale = 1;
    if (run.ropePhase === 'holding' || run.ropeCrossing) {
      run.ropePhase = 'aborted';
      run.ropeCrossing = false;
      run.ropeHoldKey = null;
      run.hudHeldKey = null;
    }
    this.stopWallRhythm(0.08);
    this.dropFromWall(null);
    this.floatScore.show(
      L('保鱼下墙！', 'FISH KEPT!'),
      this.catX,
      1.75,
      this.catZ - 0.8,
    );
    this.emitToast(
      reason === 'early_manual'
        ? L(
            '提前安全下墙（不眩晕）！嘴中鲜鱼已保留，按完墙头全部节拍下墙才存鱼哦！',
            'Dropped early (no stun) — fish kept! Finish all wall beats to bank!',
          )
        : L(
            '前面节拍未按完（不眩晕），鲜鱼保留在嘴里！下次按完所有按键即可存鱼！',
            'Wall beats incomplete — fish kept safely in mouth! Hit all beats to bank!',
          ),
      'boost',
      true,
    );
  }

  /** 长帧跨过横栏和末拍时，先判定猫是否已经撞栏。仅当按完前序全部按键到达末尾才存鱼扣血！ */
  private finishWallPhrase(
    time: number,
    result: 'hit' | 'safe_auto',
    elapsedOnPress = this.elapsedMs,
    skipObstacleCheck = false,
  ): void {
    if (!this.wallRun) return;
    const run = this.wallRun;
    if (run.guidePauseKind !== 'none') {
      run.guidePauseKind = 'none';
      this.audio.setWallDjWaiting(false);
      this.audio.setWallDjFrozen(false);
    }
    if (run.ropePhase === 'holding' || run.ropeCrossing) {
      run.ropePhase = 'aborted';
      run.ropeCrossing = false;
      run.ropeHoldKey = null;
      run.hudHeldKey = null;
    }
    run.time = time;
    if (!skipObstacleCheck) {
      this.updateWallObstacles();
      if (!this.onWall) return;
    }

    const notes = this.wallRun.notes;
    const preciseDrop = result === 'hit';
    const wasPerfectWall = preciseDrop && this.wallRun.missCount === 0 && notes.length >= 3;
    const wasOutrageOnBank =
      (this.stealLimitReached || this.loot.count >= 2) && this.activeChaserCount > 0;
    const hadGolden = this.loot.hasGoldenFish;

    this.stopWallRhythm(Math.max(0, notes[notes.length - 1].time - time) + 0.18);
    this.audio.playWallFinish();
    // 闯关与无限模式都保底存鱼：闯关用存鱼数过关，无限模式累计条数并检查 5 鱼肉鸽三选一，连同面包一起清空嘴部。
    const clearedBread = this.loot.breadCount;
    const count = this.loot.bankFish();
    const bogoSettlement = settleWallBankWithBogo({
      mouthBankedFish: count,
      pendingBogoFish: this.pendingBogoFish,
      isBossLevel: Boolean(this.currentLevelConfig.isBossLevel),
      hasBogoCard: this.getCardStack('buy_one_get_one') > 0,
    });
    const bogoExtra = bogoSettlement.directBogoFish;
    this.pendingBogoFish = 0;
    if (bogoExtra > 0) {
      this.loot.addDirectBankedFish(bogoExtra);
      this.runBonusFishTotal += bogoExtra;
    }
    const bankedThisDrop = bogoSettlement.bankedThisDrop;
    if (bankedThisDrop > this.bestSingleHaulCount) {
      this.bestSingleHaulCount = bankedThisDrop;
    }
    this.cat.setMouthItem(this.loot.top);
    if (count > 0 || clearedBread > 0) this.hudDirty = true;

    let delivery: HudSnapshot['bankDelivery'] = null;
    const perk = getCatDefinition(this.activeCatId).perk;
    const talents = this.getShopTalents();

    if (count > 0) {
      if (this.currentLevelConfig.level === 1 && !this.firstFamilyMemoryEmitted) {
        this.firstFamilyMemoryEmitted = true;
        this.callbacks.onFamilyMemoryStep?.(1);
      }
      this.cat.mouthFish.getWorldPosition(this.projVec).project(this.camera);
      delivery = {
        total: this.loot.bankedFish,
        count: bankedThisDrop,
        originX: (this.projVec.x + 1) / 2,
        originY: (1 - this.projVec.y) / 2,
      };
      this.mouthOpen = Math.max(this.mouthOpen, 0.7);
      this.cat.setMouthOpen?.(this.mouthOpen);

      if (!this.currentLevelConfig.isBossLevel && bogoExtra > 0) {
        this.spawnBurst(this.catX, this.catY + 0.85, this.catZ, 'fish', 8);
        this.floatScore.show(
          L(`吃一送一 +${bogoExtra}鱼！`, `BOGO +${bogoExtra} FISH!`),
          this.catX,
          this.catY + 1.85,
          this.catZ - 0.3,
        );
      }

      // 计算基础连送赏金 + 柚子贪吃额外赏 + 猫舍天赋 + 金鱼招财猫 + 精准全中额外 +1 + 满载地震波 / Outrage Fever 翻倍
      let bonus = bankedThisDrop >= 2 ? (bankedThisDrop >= 5 ? 5 : bankedThisDrop >= 4 ? 3 : bankedThisDrop - 1) : 0;
      if (bankedThisDrop >= 2) {
        bonus += perk.multiBankBonusFish ?? 0;
        bonus += getTalentBountyExtra(talents.bounty_plus);
      }
      if (hadGolden && this.getCardStack('golden_fortune') > 0) {
        bonus += this.getCardStack('golden_fortune');
      }
      if (wasPerfectWall) {
        bonus += 1;
      }

      const triggerFever = bankedThisDrop >= 2 && wasOutrageOnBank;

      if (triggerFever) {
        bonus = Math.max(3, bonus * 2);
        this.triggerOutrageFeverShowdown(true);
      }

      if (bonus > 0) {
        this.pendingBonusFish += bonus;
        this.runBonusFishTotal += bonus;
        this.hudDirty = true;
        this.audio.playBigHaul();
        this.floatScore.show(
          triggerFever
            ? L(`传说爆发！赏金 +${bonus} 鱼`, `OUTRAGE FEVER +${bonus}!`)
            : L(`大丰收 +${bonus}`, `BIG HAUL +${bonus}`),
          this.catX,
          this.catY + 1.55,
          this.catZ - 0.5,
        );
        this.spawnBurst(this.catX, this.catY + 0.9, this.catZ, 'star', triggerFever ? 18 : 10, { jitter: 0.55 });
        this.emitToast(
          triggerFever
            ? L(
                `街巷传说爆发！甩翻追兵且天降赏金 +${bonus} 条鱼！`,
                `Outrage Fever! Chasers wiped out & +${bonus} bonus fish!`,
              )
            : this.isEndlessMode()
              ? L(
                  `一趟连送 ${bankedThisDrop} 条！本局额外赏金 +${bonus} 条鱼！`,
                  `Big Haul (${bankedThisDrop} fish)! +${bonus} bonus fish on run settle!`,
                )
              : L(
                  `一趟连送 ${bankedThisDrop} 条！过关额外赏金 +${bonus} 条鱼！`,
                  `Big Haul (${bankedThisDrop} fish)! +${bonus} bonus fish on stage clear!`,
                ),
          'score',
        );
        if (bankedThisDrop >= 3) {
          this.callbacks.onAchievementUnlock?.('big_haul');
        }
      }
    } else if (clearedBread > 0) {
      this.emitToast(
        L('下墙清空了嘴里的面包，空出嘴继续偷鱼吧！', 'Bread cleared on drop — mouth is free to steal fish!'),
        'boost',
      );
    }

    // 第 10 关由完整下墙存鱼扣总管血量（「吃一送一」下墙额外 +1 伤害，霸体期间可扣血但不打断施法）
    let bossBlockedDamage = false;
    if (bogoSettlement.bossDamage > 0) {
      bossBlockedDamage = !this.damageBossByBankedFish(bogoSettlement.bossDamage, elapsedOnPress);
      if (bossBlockedDamage) {
        delivery = null;
      }
    }
    const won =
      !this.isEndlessMode() &&
      (this.currentLevelConfig.isBossLevel
        ? this.bossHp <= 0
        : count > 0 && this.loot.bankedFish >= this.currentLevelConfig.targetFish);
    if (won) {
      this.elapsedMs = elapsedOnPress;
      this.timeRemaining = Math.max(
        0,
        this.currentLevelConfig.timeLimitSec > 0
          ? this.currentLevelConfig.timeLimitSec + this.bonusTimeLimitSec - elapsedOnPress / 1000
          : 0,
      );
    }

    this.dropFromWall(delivery);

    if (preciseDrop && !won) {
      this.perfectDashTimer = Math.max(
        this.perfectDashTimer,
        (wasPerfectWall ? 1.55 : 0.72) + perk.perfectDashBonusSec,
      );
      this.audio.playPerfectWall();
      this.floatScore.show(
        wasPerfectWall ? L('完美飞跃冲刺！', 'PURRFECT SPRINT!') : L('踩准飞跃！', 'BOOST DROP!'),
        this.catX,
        1.8,
        this.catZ - 1.0,
      );
      this.spawnBurst(this.catX, 0.65, this.catZ, 'lightning', wasPerfectWall ? 14 : 7);
      if (wasPerfectWall && !bossBlockedDamage) {
        this.emitToast(
          L('全拍零失误！获得余电疾跑冲刺 + 赏金加成！', 'Purrfect Wall Run! Post-drop sprint boost + bonus!'),
          'boost',
        );
      }
    } else if (!preciseDrop && count > 0 && !won && !bossBlockedDamage) {
      this.emitToast(
        L('已保底安全存鱼！踩准末拍 ↓ 可享飞跃冲刺与额外赏金', 'Fish banked safely! Hit final ↓ next time for sprint & bonus!'),
        'boost',
      );
    }

    if (wasPerfectWall) {
      this.callbacks.onAchievementUnlock?.('perfect_wall');
    }
    if (won) {
      this.beginLevelClear();
      return;
    }
    if (count > 0) {
      this.maybeTriggerRoguelikeMilestone();
    }
  }

  /** Outrage Fever / 满载地震波：高潮时刻扑倒全部贴身追兵、爆出漫天小鱼粒子雨与短促微距定格 */
  private triggerOutrageFeverShowdown(isFullOutrage: boolean): void {
    if (isFullOutrage) {
      this.outrageFeverTimer = 2.0;
      this.outrageFeverFreezeTimer = 0.42;
      if (!this.reduceFlashing && this.cameraShakeEnabled) {
        this.hitStop = Math.max(this.hitStop, 0.08);
      }
    }
    this.shake.add(isFullOutrage ? 0.45 : 0.32);
    this.spawnBurst(this.catX, 1.35, this.catZ, 'fish', isFullOutrage ? 26 : 16, { jitter: 1.6, speedScale: 1.2 });
    this.spawnBurst(this.catX, 0.65, this.catZ, 'dust', 16, { ring: true, speedScale: 1.25 });

    let barkSent = false;
    const waveRadius = isFullOutrage ? 14.5 : 16.5;
    for (const c of this.chasers) {
      if (c.mode === 'settled') continue;
      if (Math.hypot(c.x - this.catX, c.z - this.catZ) > waveRadius) continue;
      c.feverFallTimer = isFullOutrage ? 2.4 : 2.1;
      c.z += 2.6;
      this.cancelWindupNetForChaser(c);
      if (!barkSent && !this.isVendorOffScreen(c)) {
        barkSent = true;
        this.vendorBarks.trigger('outrage_fever_fall', c.x, 0, c.z, { force: true, durationSec: 2.1 });
      }
    }
  }

  private effectiveWallWindow(): number {
    return (
      WALL_WINDOW +
      getCatDefinition(this.activeCatId).perk.wallWindowBonusMs * 0.001 +
      (this.relaxedWallBeat ? 0.065 : 0)
    );
  }

  private hasSeenRopeGuide(kind: 'cross' | 'sheet'): boolean {
    try {
      const raw = window.localStorage.getItem(SEEN_ROPE_GUIDES_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as { seenCrossHold?: boolean; seenRopeSheet?: boolean } | null;
      return kind === 'cross' ? Boolean(parsed?.seenCrossHold) : Boolean(parsed?.seenRopeSheet);
    } catch {
      return false;
    }
  }

  private markRopeGuideSeen(kind: 'cross' | 'sheet'): void {
    try {
      const raw = window.localStorage.getItem(SEEN_ROPE_GUIDES_STORAGE_KEY);
      const parsed = (raw ? JSON.parse(raw) : {}) as { seenCrossHold?: boolean; seenRopeSheet?: boolean };
      if (kind === 'cross') parsed.seenCrossHold = true;
      else parsed.seenRopeSheet = true;
      window.localStorage.setItem(SEEN_ROPE_GUIDES_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      /* 忽略本地存储写入异常 */
    }
  }

  private isWallKeyHeld(key: WallKey | null): boolean {
    if (!key || !this.wallRun) return false;
    return this.input.isDown(wallKeyToAction(key)) || this.wallRun.hudHeldKey === key;
  }

  private completeClotheslineCross(): void {
    const run = this.wallRun;
    if (!run || run.ropeCrossed) return;
    run.ropePhase = 'done';
    run.ropeCrossing = false;
    run.ropeCrossed = true;
    run.ropeHoldKey = null;
    run.hudHeldKey = null;
    this.wallSide = run.ropeToSide;
    this.ropeCrossCount++;
    this.catX = (run.ropeToSide === 'left' ? -1 : 1) * (WORLD_METRICS.WALL_CENTER_X - 0.18);
    this.catY = WORLD_METRICS.WALL_TOP_Y;
    if (this.electrifiedWallSide !== 'none') {
      const oldSign = this.electrifiedWallSide === 'left' ? -1 : 1;
      this.electrifiedWallSide = 'none';
      this.wallElectricArcs.update('none', this.cameraAnchorZ, this.idleTime, this.reducedMotion);
      this.spawnBurst(
        oldSign * WORLD_METRICS.WALL_CENTER_X,
        WORLD_METRICS.WALL_TOP_Y + WORLD_METRICS.WALL_BAR_HEIGHT,
        this.catZ - 2,
        'lightning',
        8,
      );
    }
    this.pendingBonusFish += 1;
    this.runBonusFishTotal += 1;
    this.floatScore.show(L('走绳加鱼 +1', 'ROPE FISH +1'), this.catX, this.catY + 1.25, this.catZ - 0.5);
    this.spawnBurst(this.catX, this.catY + 0.45, this.catZ, 'fish', 7);
    const ropeWitness = this.chasers.find((ch) => ch.mode !== 'settled' && !this.isVendorOffScreen(ch));
    if (ropeWitness) {
      this.vendorBarks.trigger('rope_walk', ropeWitness.x, 0, ropeWitness.z);
    }
    this.emitToast(
      L('晾衣绳跨街成功！抖落晒干小鱼 +1，对侧电流已消散！', 'Crossed on the clothesline! +1 dried fish and opposite wall discharged!'),
      'score',
    );
    this.markRopeGuideSeen('cross');
    if (run.clotheslineWithObstacle) this.markRopeGuideSeen('sheet');
    this.hudDirty = true;
  }

  private finishClotheslineHold(time: number): void {
    const run = this.wallRun;
    if (!run || run.ropePhase !== 'holding') return;
    run.cursor++;
    run.lastHitKey = run.ropeHoldKey;
    run.ropeHoldProgress = 1;
    run.ropeHoldKey = null;
    run.hudHeldKey = null;
    this.wallCombo++;
    this.wallBoost = true;
    this.wallBoostTimer = this.currentWallBoostHoldSec();
    this.lastWallTapTime = time;
    this.wallTapRate = Math.min(8.4, 2.8 + this.wallCombo * 1.0);
    this.kickSquash(0, 2.2);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ + 0.35, this.wallCombo >= 4 ? 'lightning' : 'boost', 6);
    run.hud.hit(time, true);
    this.markRopeGuideSeen('cross');
    if (run.clotheslineWithObstacle) {
      run.ropePhase = 'await_jump';
      run.ropeHoldEndTime = time;
    } else {
      this.completeClotheslineCross();
    }
    this.syncControlsForState();
    this.hudDirty = true;
  }

  private abortClotheslineHold(): void {
    const run = this.wallRun;
    if (!run || run.ropePhase !== 'holding') return;
    run.ropePhase = 'aborted';
    run.ropeCrossing = false;
    run.ropeHoldKey = null;
    run.hudHeldKey = null;
    run.ropeHoldProgress = 0;
    run.cursor++;
    run.missCount++;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    const fromX = (run.ropeFromSide === 'left' ? -1 : 1) * (WORLD_METRICS.WALL_CENTER_X - 0.18);
    this.catX = fromX + this.snakeOffset;
    this.catY = WORLD_METRICS.WALL_TOP_Y;
    this.spawnBurst(this.catX, this.catY + 0.3, this.catZ, 'dust', 7);
    this.audio.playStarLost();
    run.hud.nudge(
      performance.now() * 0.001,
      L('松手太早！按住直到长条滑完', 'Released early — hold to bar end'),
    );
    this.emitToast(
      L('松手太早啦！退回本侧墙，按住直到长条滑完', 'Released early! Returned to wall — hold to the bar end'),
      'warn',
      true,
    );
    this.syncControlsForState();
    this.hudDirty = true;
  }

  private advanceWallChart(time: number): void {
    const run = this.wallRun;
    if (!run) return;
    const win = this.effectiveWallWindow();
    const previousCursor = run.cursor;
    while (run.cursor < run.notes.length && run.notes[run.cursor].time + win < time) {
      const missed = run.notes[run.cursor];
      if (missed.special === 'cross' && run.ropePhase === 'holding') {
        break;
      }
      if (!run.tutorialMode && missed.special === 'cross' && run.ropePhase === 'none') {
        run.ropePhase = 'aborted';
        run.cursor++;
        run.missCount++;
        this.audio.playStarLost();
        run.hud.nudge(
          performance.now() * 0.001,
          L('错过晾衣绳！继续本侧前行', 'Missed rope — stay on wall'),
        );
        this.emitToast(L('错过了晾衣绳！继续留在本侧墙前行', 'Missed clothesline — staying on current wall'), 'warn', true);
        continue;
      }
      if (!run.tutorialMode && missed.special === 'rope_up' && run.ropePhase === 'await_jump') {
        this.triggerWallStun('missedSheet', true);
        return;
      }
      if (missed.key === 'down') {
        run.cursor++;
        continue;
      }
      run.cursor++;
      run.missCount++;
      if (!run.tutorialMode) {
        const dropKey = this.resolveWallDropHintKey();
        if (run.missCount === 1) {
          this.audio.playStarLost();
          run.hud.nudge(
            performance.now() * 0.001,
            L(`漏拍！本次仅保鱼，按 ${dropKey} 安全下墙`, `Missed! Fish safe — press ${dropKey}`),
            1.45,
            0.78,
          );
          this.floatScore.show(
            L('漏拍·仅保鱼', 'MISSED · FISH SAFE'),
            this.catX,
            this.catY + 0.9,
            this.catZ - 0.5,
          );
          this.emitToast(
            L(
              `漏拍啦！本次上墙仅保鱼，随时按 ${dropKey} 安全下墙`,
              `Missed beat — fish still safe! Press ${dropKey} anytime to drop`,
            ),
            'warn',
            true,
          );
        } else {
          this.audio.playStarLost();
          run.hud.nudge(
            performance.now() * 0.001,
            L(`再漏啦！按 ${dropKey} 随时保鱼下墙`, `Missed again! ${dropKey} drops safely`),
            1.05,
            0.45,
          );
        }
      }
    }
    if (run.cursor === previousCursor) return;
    if (run.cursor === run.notes.length) {
      if (run.missCount === 0) {
        // 完整按完前 4 拍后由结尾自动兜底下墙存鱼，不眩晕
        this.finishWallPhrase(time, 'safe_auto');
      } else {
        // 有漏按未跑完全部拍点：安全下墙保留嘴中鲜鱼但不提前存鱼
        this.dropWallEarlyKeepFish('incomplete_notes');
      }
      return;
    }
    this.wallCombo = this.wallTapRate = this.wallBoostTimer = 0;
    this.wallBoost = false;
    this.syncControlsForState();
    this.hudDirty = true;
  }

  private handleWallKey(dir: WallKey, time: number, elapsedOnPress = this.elapsedMs): void {
    const run = this.wallRun;
    if (!run) return;
    this.audio.playWallTap(dir, this.wallCombo);
    if (run.tutorialMode) {
      const note = run.notes[run.cursor];
      if (dir === 'down') {
        const action = resolveWallDownAction({
          missCount: run.missCount,
          cursor: run.cursor,
          noteCount: run.notes.length,
          currentNoteKey: note?.key,
          currentNoteTime: note?.time,
          pressTime: time,
          earlyWindowSec: WALL_TUTORIAL_EARLY_WINDOW,
          ropeActive: false,
        });
        if (action === 'bank' && note) {
          run.waitingForKey = false;
          this.finishWallPhrase(note.time, 'hit', elapsedOnPress, true);
        } else {
          this.dropWallEarlyKeepFish('early_manual');
        }
        return;
      }
      if (!note) return;
      if (time < run.notes[0].time - WALL_TUTORIAL_EARLY_WINDOW) {
        if (dir === note.key) {
          run.hud.nudge(
            performance.now() * 0.001,
            L('等箭头到黄线再按', 'Wait for the gold line'),
          );
        }
        return;
      }
      if (note.key !== dir) {
        const keyLabel = note.key === 'left' ? '←' : note.key === 'right' ? '→' : note.key === 'up' ? '↑' : '↓';
        run.hud.nudge(
          performance.now() * 0.001,
          L(`请按高亮的 ${keyLabel}`, `Tap highlighted ${keyLabel}`),
        );
        return;
      }
      if (!run.waitingForKey && time < note.time - WALL_TUTORIAL_EARLY_WINDOW) {
        run.hud.nudge(
          performance.now() * 0.001,
          L('再等一下，箭头到黄线再按', 'Wait for the arrow to hit the line'),
        );
        return;
      }
      run.waitingForKey = false;
      if (dir === 'up') {
        this.triggerWallObstacleJump(note, time);
        if (!this.onWall) return;
      } else {
        this.applyWallStrafeOffset(dir);
      }
      run.cursor++;
      this.wallCombo++;
      this.wallBoost = true;
      this.wallBoostTimer = this.currentWallBoostHoldSec();
      this.lastWallTapTime = time;
      this.wallTapRate = Math.min(8.4, 2.8 + this.wallCombo * 1.0);
      this.kickSquash(0, dir === 'up' ? 4.0 : 2.0);
      this.spawnBurst(this.catX, this.catY + 0.35, this.catZ + 0.35, this.wallCombo >= 4 ? 'lightning' : 'boost', 4);
      run.hud.hit(time, true);
      this.syncControlsForState();
      this.hudDirty = true;
      return;
    }
    const win = this.effectiveWallWindow();
    if (dir === 'down') {
      const noteAtDown = run.notes[run.cursor];
      const action = resolveWallDownAction({
        missCount: run.missCount,
        cursor: run.cursor,
        noteCount: run.notes.length,
        currentNoteKey: noteAtDown?.key,
        currentNoteTime: noteAtDown?.time,
        pressTime: time,
        earlyWindowSec: win,
        ropeActive: run.ropePhase === 'holding' || run.ropeCrossing,
      });
      if (action === 'bank' && noteAtDown) {
        if (run.guidePauseKind !== 'none') {
          run.guidePauseKind = 'none';
          this.audio.setWallDjWaiting(false);
          this.audio.setWallDjFrozen(false);
        }
        this.finishWallPhrase(noteAtDown.time, 'hit', elapsedOnPress, true);
      } else {
        this.dropWallEarlyKeepFish('early_manual');
      }
      return;
    }
    if (run.guidePauseKind !== 'none') {
      const targetNote = run.notes[run.cursor];
      if (!targetNote) return;
      if (dir !== targetNote.key) {
        const keyLabel =
          targetNote.key === 'left' ? '←' : targetNote.key === 'right' ? '→' : targetNote.key === 'up' ? '↑' : '↓';
        run.hud.nudge(
          performance.now() * 0.001,
          run.guidePauseKind === 'rope_hold'
            ? L(`请按住高亮的 ${keyLabel} 不放`, `Hold highlighted ${keyLabel}`)
            : L(`请先松手再按 ${keyLabel}`, `Release and tap ${keyLabel}`),
        );
        return;
      }
      run.guidePauseKind = 'none';
      this.audio.setWallDjWaiting(false);
      this.audio.setWallDjFrozen(false);
      time = run.time;
    }
    if (time < run.notes[0].time - win) return; // 入场口令时允许试键，入场的 W 不会判成错拍。
    this.advanceWallChart(time);
    if (!this.onWall) return;
    if (run.ropePhase === 'holding') {
      if (dir === run.ropeHoldKey) return;
      if (run.clotheslineWithObstacle && dir === 'up' && run.ropeHoldProgress >= 0.58) {
        this.finishClotheslineHold(time);
      } else {
        return;
      }
    }
    const note = run.notes[run.cursor];
    // 同一方向短时连按防抖，避免玩家快速双击误判眩晕
    if (
      run.lastHitKey === dir &&
      time - this.lastWallTapTime >= 0 &&
      time - this.lastWallTapTime < 0.16 &&
      note?.key !== dir
    ) {
      return;
    }
    // 稍早按对方向但尚在提前容错区内时仅提示“等黄线”，不直接摔晕
    if (
      note &&
      note.key === dir &&
      time < note.time - win &&
      time >= note.time - win - 0.22
    ) {
      run.hud.nudge(performance.now() * 0.001, L('稍等一下，到黄线再按', 'A bit early — wait for the line'));
      return;
    }
    // 其他早按或错拍只断连击并柔和提示，绝不摔晕掉鱼（down 已在前方放行随时安全下墙）
    if (!note || note.key !== dir || time < note.time - win) {
      this.wallCombo = 0;
      this.wallBoost = false;
      this.wallTapRate = 0;
      run.hud.nudge(performance.now() * 0.001, L('节奏微偏，盯紧黄线再按', 'Off beat — watch the gold line'));
      return;
    }
    run.lastHitKey = dir;
    if (note.special === 'cross') {
      run.time = time;
      this.updateWallObstacles();
      if (!this.onWall) return;
      run.ropePhase = 'holding';
      run.ropeCrossing = true;
      run.ropeHoldKey = dir;
      run.ropeHoldStartTime = time;
      run.ropeHoldEndTime = note.time + (note.holdDuration ?? (run.clotheslineWithObstacle ? 2.6 : 2.8) * run.tickSeconds);
      run.ropeHoldProgress = 0;
      run.ropeLastHeldTime = time;
      this.snakeOffset = this.snakeTargetOffset = 0;
      this.wallBoost = true;
      this.wallBoostTimer = this.currentWallBoostHoldSec();
      this.lastWallTapTime = time;
      this.audio.playClotheslineZip();
      this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 6);
      this.syncControlsForState();
      this.updateTutorialGuide(0);
      this.hudDirty = true;
      return;
    } else if (dir === 'up') {
      if (note.special === 'rope_up') {
        run.time = time;
        run.jumpAt = time;
        run.jumpApexAt = time + 0.22;
        run.jumpFallDuration = WALL_JUMP_FALL_SEC;
        run.jumpStartHeight = 0;
        run.jumpDuration = 0.22 + WALL_JUMP_FALL_SEC;
        run.ropeObstacleCleared = true;
        if (run.ropePhase === 'await_jump') {
          run.ropePhase = 'vaulting';
          run.ropeVaultStartTime = time;
          run.ropeVaultEndTime = Math.max(time + 0.36, (run.notes[4]?.time ?? time + 0.8) - 0.28);
          this.markRopeGuideSeen('sheet');
          this.floatScore.show(L('越过床单！', 'HOP SHEET!'), this.catX, this.catY + 1.45, this.catZ - 0.4);
          this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 8);
        }
      } else {
        this.triggerWallObstacleJump(note, time);
        if (!this.onWall) return;
      }
    } else {
      this.applyWallStrafeOffset(dir);
    }
    run.cursor++;
    this.wallCombo++;
    this.wallBoost = true;
    this.wallBoostTimer = this.currentWallBoostHoldSec();
    this.lastWallTapTime = time;
    this.wallTapRate = Math.min(8.4, 2.8 + this.wallCombo * 1.0);
    this.kickSquash(0, dir === 'up' ? 4.0 : 2.0);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ + 0.35, this.wallCombo >= 4 ? 'lightning' : 'boost', 4);
    run.hud.hit(time, Math.abs(time - note.time) <= 0.085);
    this.syncControlsForState();
    this.hudDirty = true;
  }

  /** 命中墙头 ↑ 时标记对应静止横栏已安全跃过，并将跳跃顶点精确锁死在横栏正上方（绝不移动栏杆，也绝不压哨未升起即穿模） */
  private triggerWallObstacleJump(note: WallNote, pressTime: number): void {
    const run = this.wallRun;
    if (!run) return;
    run.time = pressTime;
    this.updateWallObstacles();
    if (!this.onWall) return;
    const curH = this.currentWallJumpHeight(run);
    let apexAt = pressTime + WALL_OBSTACLE_APPROACH_SEC;
    for (const obs of this.wallObstacles) {
      if (obs.active && !obs.hit && obs.noteTick === note.tick) {
        obs.cleared = true;
        obs.locked = true;
        apexAt = Math.max(pressTime + 0.09, obs.contactTime);
        break;
      }
    }
    run.jumpAt = pressTime;
    run.jumpApexAt = apexAt;
    run.jumpFallDuration = WALL_JUMP_FALL_SEC;
    run.jumpStartHeight = curH;
    run.jumpDuration = (apexAt - pressTime) + WALL_JUMP_FALL_SEC;
  }

  /** 左右走位踩拍，连续同方向按中时施加短促蓄力回弹脉冲以明确手感反馈（限定内侧青瓦跑道，远离外沿铁刺） */
  private applyWallStrafeOffset(dir: 'left' | 'right'): void {
    const nextOffset = dir === 'left' ? -0.20 : 0.20;
    if (Math.sign(this.snakeTargetOffset) === Math.sign(nextOffset)) {
      this.snakeOffset -= Math.sign(nextOffset) * 0.10;
    }
    this.snakeTargetOffset = nextOffset;
  }

  private consumeTutorialWallPresses(elapsedOnPress: number): boolean {
    const run = this.wallRun;
    if (!this.onWall || !run || !run.tutorialMode || this.stunned) return false;
    let consumed = false;
    for (const press of this.input.presses()) {
      const key = press.action === 'dropWall' ? 'down' : press.action === 'wallLeft' ? 'left' : press.action === 'wallRight' ? 'right' : press.action === 'wallUp' ? 'up' : null;
      if (key) {
        consumed = true;
        this.handleWallKey(key, run.time, elapsedOnPress);
      }
      if (!this.onWall) break;
    }
    return consumed;
  }

  private updateWallInput(
    frameStartMs: number,
    elapsedAtStart: number,
    deadlineMs: number,
    realDt = 0.016,
    skipPresses = false,
  ): void {
    if (this.stunned) return;
    if (!this.onWall) {
      if (
        (this.timeRemaining > 0 || this.isEndlessMode() || this.currentLevelConfig.timeLimitSec <= 0) &&
        (!this.transitionActive || this.tableLeapStage === 'down') &&
        (this.climbWallBufferTimer > 0 || this.input.wasPressed('jumpWall'))
      ) {
        this.climbWallBufferTimer = 0;
        this.audio.unlock();
        this.tableLeapStage = 'none';
        this.tableLeapStall = null;
        this.jumpToWall();
      }
      return;
    }
    if (this.electricWallDashActive) {
      for (const press of this.input.presses()) {
        if (press.action === 'dropWall' && press.time <= deadlineMs) {
          const elapsedOnPress = clamp(elapsedAtStart + press.time - frameStartMs, elapsedAtStart, this.elapsedMs);
          this.finishElectricWallDash('manual', elapsedOnPress);
          return;
        }
      }
      if (!this.transitionActive) {
        this.electricWallDashTimer = Math.max(0, this.electricWallDashTimer - realDt);
        this.hudDirty = true;
        if (this.electricWallDashTimer <= 0) {
          this.finishElectricWallDash('timeout', this.elapsedMs);
        }
      }
      return;
    }
    const run = this.wallRun;
    if (!run) return;
    const inputProbe = this.input as {
      getActiveDevice?: () => ActiveInputDevice;
      getWallDropPromptKey?: () => string;
    };
    const activeDev = inputProbe.getActiveDevice?.() ?? run.lastDevice ?? 'keyboard';
    if (activeDev !== run.lastDevice) {
      run.lastDevice = activeDev;
    }
    run.hud.setInputDevice(activeDev, inputProbe.getWallDropPromptKey?.(), this.resolveWallBeatKeyHints());
    if (run.tutorialMode) {
      if (!skipPresses) {
        this.consumeTutorialWallPresses(this.elapsedMs);
        if (!this.onWall) return;
      }
      if (!run.waitingForKey) {
        const rate = run.time < run.goAt ? 0.72 : WALL_TUTORIAL_TIME_SCALE;
        run.time += Math.min(realDt, 0.05) * rate;
        const nextNote = run.notes[run.cursor];
        if (nextNote && run.time >= nextNote.time) {
          run.time = nextNote.time;
          run.waitingForKey = true;
          this.syncControlsForState();
          this.hudDirty = true;
        }
      }
      if (run.cueStage < 1) {
        run.cueStage = 1;
        this.audio.speakWallCue('Ready');
      }
      if (run.cueStage < 2 && run.time >= run.goAt) {
        run.cueStage = 2;
        this.audio.speakWallCue('GO');
        this.audio.playCountdownTick(true);
        this.kickSquash(-0.1, 3.2);
      }
      this.audio.setWallDjWaiting(run.waitingForKey);
      this.audio.updateWallDj(run.notes, run.time);
      run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo, {
        tutorial: true,
        waiting: run.waitingForKey,
        windowSec: this.effectiveWallWindow(),
      });
      this.syncWallReadyDirtyFlag();
      return;
    }
    for (const press of this.input.presses()) {
      const key = press.action === 'dropWall' ? 'down' : press.action === 'wallLeft' ? 'left' : press.action === 'wallRight' ? 'right' : press.action === 'wallUp' ? 'up' : null;
      if (key && press.time <= deadlineMs) {
        const elapsedOnPress = clamp(elapsedAtStart + press.time - frameStartMs, elapsedAtStart, this.elapsedMs);
        const pressWallTime =
          run.guidePauseKind !== 'none'
            ? run.time
            : this.audio.wallTime(press.time) - this.wallAudioOffsetSec;
        this.handleWallKey(key, pressWallTime, elapsedOnPress);
      }
      if (!this.onWall) return;
    }
    if (run.guidePauseKind !== 'none') {
      this.audio.updateWallDj(run.notes, run.time);
      this.updateTutorialGuide(0);
      run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo, {
        waiting: true,
        windowSec: this.effectiveWallWindow(),
        holdingIndex: -1,
        holdProgress: 0,
        ropePhase: run.ropePhase === 'done' || run.ropePhase === 'aborted' ? 'none' : run.ropePhase,
      });
      return;
    }
    run.time = this.audio.wallTime();
    // 上墙节拍口令音：入墙先「准备」软提示，第一箭前一拍敲响清亮的「开跳 GO」。
    if (run.cueStage < 1) {
      run.cueStage = 1;
      this.audio.speakWallCue('Ready');
    }
    if (run.cueStage < 2 && run.time >= run.goAt) {
      run.cueStage = 2;
      this.audio.speakWallCue('GO');
      this.audio.playCountdownTick(true);
      this.kickSquash(-0.1, 3.2);
    }
    const pendingNote = run.notes[run.cursor];
    if (
      !run.guideCrossTriggered &&
      run.ropePhase === 'none' &&
      pendingNote?.special === 'cross' &&
      !this.hasSeenRopeGuide('cross') &&
      run.time >= pendingNote.time - 0.02
    ) {
      run.guideCrossTriggered = true;
      run.guidePauseKind = 'rope_hold';
      run.time = pendingNote.time;
      this.audio.setWallDjWaiting(true);
      this.audio.setWallDjFrozen(true);
      this.syncControlsForState();
      this.updateTutorialGuide(0);
      this.hudDirty = true;
      run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo, {
        waiting: true,
        windowSec: this.effectiveWallWindow(),
        holdingIndex: -1,
        holdProgress: 0,
        ropePhase: 'none',
      });
      return;
    }
    if (
      !run.guideSheetTriggered &&
      run.ropePhase === 'await_jump' &&
      pendingNote?.special === 'rope_up' &&
      !this.hasSeenRopeGuide('sheet') &&
      run.time >= pendingNote.time - 0.02
    ) {
      run.guideSheetTriggered = true;
      run.guidePauseKind = 'rope_sheet';
      run.time = pendingNote.time;
      this.audio.setWallDjWaiting(true);
      this.audio.setWallDjFrozen(true);
      this.syncControlsForState();
      this.updateTutorialGuide(0);
      this.hudDirty = true;
      run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo, {
        waiting: true,
        windowSec: this.effectiveWallWindow(),
        holdingIndex: -1,
        holdProgress: 1,
        ropePhase: 'await_jump',
      });
      return;
    }
    if (run.ropePhase === 'holding') {
      const span = Math.max(0.18, run.ropeHoldEndTime - run.ropeHoldStartTime);
      run.ropeHoldProgress = clamp((run.time - run.ropeHoldStartTime) / span, 0, 1);
      if (this.isWallKeyHeld(run.ropeHoldKey)) {
        run.ropeLastHeldTime = run.time;
        this.wallBoost = true;
        this.wallBoostTimer = this.currentWallBoostHoldSec();
        if (run.ropeHoldProgress >= 0.4) this.markRopeGuideSeen('cross');
        if (run.time >= run.ropeHoldEndTime || run.ropeHoldProgress >= 0.985) {
          this.finishClotheslineHold(run.time);
        }
      } else if (run.time - run.ropeLastHeldTime > 0.09) {
        if (run.ropeHoldProgress >= 0.62) {
          this.finishClotheslineHold(run.time);
        } else {
          this.abortClotheslineHold();
        }
      }
    }
    this.audio.updateWallDj(run.notes, run.time);
    this.advanceWallChart(run.time);
    if (!this.onWall) return;
    run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo, {
      windowSec: this.effectiveWallWindow(),
      holdingIndex: run.ropePhase === 'holding' ? run.cursor : -1,
      holdProgress: run.ropeHoldProgress,
      ropePhase: run.ropePhase === 'done' || run.ropePhase === 'aborted' ? 'none' : run.ropePhase,
    });
    this.syncWallReadyDirtyFlag();
  }

  /** 墙头连击保持时长：覆盖整整一拍间隔加宽容尾端（>=1.15s），防止正常 5 拍制途中自动断电。 */
  private currentWallBoostHoldSec(): number {
    return Math.max(1.15, (this.wallRun?.tickSeconds ?? 0.25) * 4.8);
  }

  /** 是否处于墙头高连击 / 尾段冲刺 / 带电闪电墙的闪电绕杆穿梭状态（空中跨街晾衣绳期间暂停绕杆）。 */
  private isWallFinalAccelActive(): boolean {
    if (this.onWall && this.electricWallDashActive && !this.transitionActive && !this.stunned && !this.electrocuted) {
      return true;
    }
    const run = this.wallRun;
    if (!this.onWall || !run || this.transitionActive || this.stunned || this.electrocuted || run.ropeCrossing) {
      return false;
    }
    return this.wallBoost && (this.wallCombo >= 3 || run.cursor >= 4);
  }

  /** 第 4 拍按完且本趟全部墙头静态横栏均已安全越过后，在末段直道解锁 1.38x 冲刺提速。 */
  private isWallTailSprintActive(): boolean {
    const run = this.wallRun;
    if (
      !this.onWall ||
      !run ||
      run.cursor < 4 ||
      !this.wallBoost ||
      this.transitionActive ||
      this.stunned ||
      this.electrocuted ||
      run.ropeCrossing ||
      run.waitingForKey ||
      run.guidePauseKind !== 'none'
    ) {
      return false;
    }
    return !this.wallObstacles.some((o) => o.active && !o.hit && this.catZ > o.z - 0.35);
  }

  /** 统一计算蛇形绕杆 S 波振幅：维持 ±0.22m 振幅在青瓦内侧飞檐穿行，彻底远离外沿铁刺。 */
  private getSnakeWeaveAmp(morph: number, lightning: number): number {
    const m = clamp(morph, 0, 1);
    const lt = clamp(lightning, 0, 1);
    const baseAmp = THREE.MathUtils.smoothstep(m, 0.08, 0.58) * (0.22 + lt * 0.02);
    const jumpH = this.onWall && !this.transitionActive ? this.currentWallJumpHeight(this.wallRun) : 0;
    const clearOfBars = THREE.MathUtils.smoothstep(jumpH, 0.75, 1.45);
    return baseAmp * (1 - clearOfBars * 0.42);
  }

  /** 上墙口令阶段：从上墙到第一箭的判定窗口结束（Ready → GO）。只有这段时间追兵保持距离、猫保持慢速。 */
  private isWallPrep(): boolean {
    const run = this.wallRun;
    return this.onWall && run !== null && run.time < WALL_CUE_GO_AT;
  }

  private updateWallSpeed(_dt: number, groundTarget: number, _maxWallCap: number): void {
    if (this.electricWallDashActive) {
      this.wallBoost = true;
      this.wallBoostTimer = 1.0;
      this.wallCombo = 5;
      this.wallTapRate = 8.0;
      this.speed = Math.max(groundTarget * 1.32, this.electricWallCruiseSpeed);
      return;
    }
    const time = this.wallRun?.time ?? 1;
    this.wallBoostTimer = Math.max(0, this.currentWallBoostHoldSec() - (time - this.lastWallTapTime));
    this.wallBoost = this.wallCombo > 0 && this.wallBoostTimer > 0;
    if (!this.wallBoost) this.wallTapRate = 0;
    // 前 4 拍严格按预计算确定性巡航速度对齐静态横栏；越过全部障碍进入最后加速冲刺段后提速至 1.38x
    const sprintMul = this.isWallTailSprintActive() ? 1.38 : 1;
    this.speed = this.wallRun ? this.wallRun.wallCruiseSpeed * sprintMul : groundTarget;
  }

  /** 撞到墙头横栏时弹落路面并短暂眩晕 */
  private triggerWallObstacleHit(): void {
    const departedSide = this.wallSide;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.pendingElectrocuteSide = null;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.cat.setElectrocute?.(0, 0);
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    const stunDur = 1.15 * getCatDefinition(this.activeCatId).perk.stunDurationMul;
    this.stunned = true;
    this.runStunCount++;
    this.stunRemaining = stunDur;
    this.speed = 2.2;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.32;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * 3.4;
    this.transEndY = 0;
    this.transArcHeight = 0.65;

    this.audio.playStun();
    this.audio.musicStun(stunDur);
    this.shake.add(0.42);
    this.kickSquash(0.12, 4.2);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.55, this.catZ, 'star', 12);
    this.scheduleWallElectrifyOnDepart(departedSide);
    this.floatScore.show(
      L('撞栏眩晕！鱼已保住', 'STUNNED! FISH KEPT'),
      this.catX,
      1.85,
      this.catZ - 0.8,
    );
    if (departedSide === 'left' || departedSide === 'right') {
      this.callbacks.onDamageFeedback?.(departedSide, true);
    }
    this.emitToast(
      L(
        '撞上横栏眩晕落回地面！嘴里鲜鱼已保住，快躲追兵再上墙',
        'Hit the barrier! Fish kept safely — dodge vendors & climb again.',
      ),
      'danger',
      true,
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private triggerWallStun(
    reason: 'missedSheet',
    centerDrop = false,
  ): void {
    const departedSide = this.wallSide;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.pendingElectrocuteSide = null;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.cat.setElectrocute?.(0, 0);
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    const stunDur = this.config.stunDuration * getCatDefinition(this.activeCatId).perk.stunDurationMul;
    this.stunned = true;
    this.runStunCount++;
    this.stunRemaining = stunDur;
    this.speed = 1.6;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.34;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = centerDrop ? 0 : sign * 3.85;
    this.transEndY = 0;
    this.transArcHeight = 0.55;

    this.audio.playStun();
    this.audio.musicStun(stunDur);
    this.shake.add(0.45);
    this.kickSquash(0.1, 4);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.5, this.catZ, 'star', 12);
    if (!centerDrop) this.scheduleWallElectrifyOnDepart(departedSide);

    this.floatScore.show(
      L('撞床单眩晕！鱼已保住', 'SHEET STUN! FISH KEPT'),
      this.catX,
      1.85,
      this.catZ - 0.8,
    );
    const messages: Record<'missedSheet', string> = {
      missedSheet: L(
        '撞上晾衣绳大床单落回地面！嘴里鲜鱼已保住，快躲追兵再上墙',
        'Hit the hanging sheet! Fish kept safely — dodge vendors & climb again.',
      ),
    };
    if (departedSide === 'left' || departedSide === 'right') {
      this.callbacks.onDamageFeedback?.(departedSide, true);
    }
    this.emitToast(messages[reason], 'danger', true);
    this.syncControlsForState();
    this.emitHud();
  }

  /** 按关卡处理一次与挑担阿姨的接触。 */
  private triggerPatrolBump(patrol: PatrolEntity): void {
    patrol.bump = 0.001;
    const dx = patrol.x - this.catX;
    const dir: DamageDirection = Math.abs(dx) > 0.65 ? (dx < 0 ? 'left' : 'right') : 'top';
    const perk = getCatDefinition(this.activeCatId).perk;
    if (perk.ramPeddler) {
      patrol.frenzyFlyTimer = 0.001;
      patrol.frenzyFlyDir = patrol.x >= this.catX ? 1 : -1;
      patrol.frenzyFlyStartX = patrol.x;
      patrol.frenzyFlyStartZ = patrol.z;
      this.audio.playCatnipKnock();
      this.shake.add(0.24);
      this.kickSquash(-0.08, 3.8);
      this.spawnBurst(patrol.x, 1.0, patrol.z, 'star', 10);
      this.floatScore.show(L('重装撞开！', 'TANK RAM!'), patrol.x, 1.9, patrol.z);
      this.vendorBarks.trigger('auntie_pushed', patrol.x, 0, patrol.z, { force: true });
      return;
    }
    this.vendorBarks.trigger('auntie_bump', patrol.x, 0, patrol.z);
    if (this.isEndlessMode()) {
      if (this.armorShieldCount > 0) {
        this.armorShieldCount -= 1;
        patrol.frenzyFlyTimer = 0.001;
        patrol.frenzyFlyDir = patrol.x >= this.catX ? 1 : -1;
        patrol.frenzyFlyStartX = patrol.x;
        patrol.frenzyFlyStartZ = patrol.z;
        this.audio.playVendorHit(true, this.panFromWorldX(patrol.x));
        this.spawnBurst(this.catX, 0.9, this.catZ, 'crumb', 10);
        this.floatScore.show(L('护盾抵消！', 'SHIELD SAVE!'), this.catX, 1.7, this.catZ);
        this.emitToast(L('护盾碎裂，成功挡住挑担阿姨一撞！', 'Armor shield saved you from the peddler!'), 'boost');
        this.hudDirty = true;
        return;
      }
      if (this.tryConsumeFishImmunity(patrol.x)) {
        patrol.frenzyFlyTimer = 0.001;
        patrol.frenzyFlyDir = patrol.x >= this.catX ? 1 : -1;
        patrol.frenzyFlyStartX = patrol.x;
        patrol.frenzyFlyStartZ = patrol.z;
        return;
      }
      this.callbacks.onDamageFeedback?.(dir, true);
      this.triggerCaught(L('撞到挑担阿姨，本次挑战结束！', 'The peddler ended the run!'), 'patrol');
      return;
    }
    const immunityBlocked = this.loot.fishCount > 0 && this.tryConsumeFishImmunity(patrol.x);
    const stun = !immunityBlocked && this.currentLevelConfig.level >= 7;
    const lost = immunityBlocked ? null : this.loot.dropTopItem();
    this.recordDroppedItem(lost);
    const stunDur = this.config.stunDuration * perk.stunDurationMul;
    this.runHitCount++;
    if (stun) {
      this.stunned = true;
      this.runStunCount++;
      this.stunRemaining = stunDur;
      this.speed = 1.6;
    }
    this.catZ = Math.max(this.catZ, patrol.z + 1.5 * perk.peddlerPushMul);

    if (lost) {
      this.mouthFishPop = 1;
      this.cat.setMouthItem(this.loot.top);
      this.floatScore.show(lost === 'gold' ? '−2' : lost === 'bread' ? L('−面包', '−BREAD') : '−1', this.catX, 1.5, this.catZ);
      this.hudDirty = true;
    }
    this.audio.playBumpPasserby(this.panFromWorldX(patrol.x));
    this.callbacks.onDamageFeedback?.(dir, Boolean(stun));
    if (stun) {
      this.audio.playStun();
      this.audio.musicStun(stunDur);
    }
    this.spawnBurst(this.catX, 0.8, this.catZ - 0.3, lost === 'bread' ? 'crumb' : 'star', lost ? 9 : 6);
    this.kickSquash(-0.12, -2);
    this.shake.add(0.3);
    this.emitToast(
      lost === 'bread' ? L('撞到挑担阿姨，面包掉了！', 'The peddler knocked your bread loose!')
        : lost ? L('撞到挑担阿姨，鱼掉了！', 'The peddler knocked your fish loose!')
          : stun ? L('撞到挑担阿姨，晕了！', 'The peddler stunned you!')
            : L('撞到挑担阿姨！', 'Bumped into the peddler!'),
      'danger',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  /** 按威胁源相对主角的横向偏移映射立体声左右声像 */
  private panFromWorldX(worldX: number): number {
    return clamp((worldX - this.catX) / 5.2, -0.78, 0.78);
  }

  private distanceFromCat(worldX: number, worldZ: number): number {
    return Math.hypot(worldX - this.catX, worldZ - this.catZ);
  }

  private resolveAudioCueSide(sourceX: number, sourceZ: number): AudioVisualCueSide {
    if (sourceZ > this.catZ + 3.2 && Math.abs(sourceX - this.catX) < 3.0) {
      return 'rear';
    }
    return sourceX < this.catX ? 'left' : 'right';
  }

  /** 仅掉鱼或金鱼计 1 次丢鱼，面包挡刀或嘴空受击不计 */
  private recordDroppedItem(item: MouthItem | null): void {
    if (item === 'fish' || item === 'gold') {
      this.runFishLostCount++;
    }
    this.pendingBogoFish = clampBogoFishOnDrop(this.pendingBogoFish, item, this.loot.fishValue);
  }

  /** 护鱼金牌（免丢鱼次数）与「吃一送一」直接入篓与「带电闪电墙」3秒极速冲刺结算 */
  private tryConsumeFishImmunity(sourceX = this.catX): boolean {
    if (this.fishImmunityCharges <= 0) return false;
    this.fishImmunityCharges -= 1;
    this.chaserHitGrace = Math.max(this.chaserHitGrace, 1.05);
    this.chaserHitFlashTimer = Math.max(this.chaserHitFlashTimer, 0.55);
    this.audio.playVendorHit(true, this.panFromWorldX(sourceX));
    this.spawnBurst(this.catX, this.catY + 0.85, this.catZ, 'star', 10);
    this.floatScore.show(
      L(`免丢鱼！(剩${this.fishImmunityCharges}次)`, `NO-DROP! (${this.fishImmunityCharges} left)`),
      this.catX,
      this.catY + 1.65,
      this.catZ,
    );
    this.emitToast(
      L(
        `护鱼金牌生效！本次受击绝不掉鱼（剩余 ${this.fishImmunityCharges} 次）！`,
        `No-Drop Shield saved your fish (${this.fishImmunityCharges} left)!`,
      ),
      'boost',
    );
    this.hudDirty = true;
    return true;
  }

  private applyBuyOneGetOneFishBonus(worldX: number, worldZ: number, fishValue = 1): void {
    const { nextPending, gain } = accumulateBogoFish(
      this.pendingBogoFish,
      this.getCardStack('buy_one_get_one') > 0,
      fishValue,
    );
    if (gain <= 0) return;
    this.pendingBogoFish = nextPending;
    this.hudDirty = true;
    this.spawnBurst(worldX, 1.55, worldZ, 'fish', gain > 1 ? 10 : 6);
    this.floatScore.show(
      this.currentLevelConfig.isBossLevel
        ? L('吃一送一 · 下墙多+1伤', 'BOGO · +1 DMG ON BANK')
        : L(`吃一送一 · 下墙送+${gain}鱼`, `BOGO · +${gain} ON BANK`),
      worldX,
      2.15,
      worldZ,
    );
  }

  private finishElectricWallDash(reason: 'manual' | 'timeout', elapsedOnPress = this.elapsedMs): void {
    if (!this.onWall || !this.electricWallDashActive) return;
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;

    const wasOutrageOnBank = (this.stealLimitReached || this.loot.count >= 2) && this.activeChaserCount > 0;
    const hadGolden = this.loot.hasGoldenFish;
    this.audio.playWallFinish();
    const clearedBread = this.loot.breadCount;
    const count = this.loot.bankFish();
    const bogoSettlement = settleWallBankWithBogo({
      mouthBankedFish: count,
      pendingBogoFish: this.pendingBogoFish,
      isBossLevel: Boolean(this.currentLevelConfig.isBossLevel),
      hasBogoCard: this.getCardStack('buy_one_get_one') > 0,
    });
    const bogoExtra = bogoSettlement.directBogoFish;
    this.pendingBogoFish = 0;
    if (bogoExtra > 0) {
      this.loot.addDirectBankedFish(bogoExtra);
      this.runBonusFishTotal += bogoExtra;
    }
    const bankedThisDrop = bogoSettlement.bankedThisDrop;
    if (bankedThisDrop > this.bestSingleHaulCount) {
      this.bestSingleHaulCount = bankedThisDrop;
    }
    this.cat.setMouthItem(this.loot.top);
    if (count > 0 || clearedBread > 0) this.hudDirty = true;

    let delivery: HudSnapshot['bankDelivery'] = null;
    const perk = getCatDefinition(this.activeCatId).perk;
    const talents = this.getShopTalents();

    if (count > 0) {
      if (this.currentLevelConfig.level === 1 && !this.firstFamilyMemoryEmitted) {
        this.firstFamilyMemoryEmitted = true;
        this.callbacks.onFamilyMemoryStep?.(1);
      }
      this.cat.mouthFish.getWorldPosition(this.projVec).project(this.camera);
      delivery = {
        total: this.loot.bankedFish,
        count: bankedThisDrop,
        originX: (this.projVec.x + 1) / 2,
        originY: (1 - this.projVec.y) / 2,
      };
      this.mouthOpen = Math.max(this.mouthOpen, 0.7);
      this.cat.setMouthOpen?.(this.mouthOpen);

      if (bogoExtra > 0) {
        this.spawnBurst(this.catX, this.catY + 0.85, this.catZ, 'fish', 8);
        this.floatScore.show(
          L(`吃一送一 +${bogoExtra}鱼！`, `BOGO +${bogoExtra} FISH!`),
          this.catX,
          this.catY + 1.85,
          this.catZ - 0.3,
        );
      }

      let bonus = bankedThisDrop >= 2 ? (bankedThisDrop >= 5 ? 5 : bankedThisDrop >= 4 ? 3 : bankedThisDrop - 1) : 0;
      if (bankedThisDrop >= 2) {
        bonus += perk.multiBankBonusFish ?? 0;
        bonus += getTalentBountyExtra(talents.bounty_plus);
      }
      if (hadGolden && this.getCardStack('golden_fortune') > 0) {
        bonus += this.getCardStack('golden_fortune');
      }
      bonus += 1;
      const triggerFever = bankedThisDrop >= 2 && wasOutrageOnBank;
      if (triggerFever) {
        bonus = Math.max(3, bonus * 2);
        this.triggerOutrageFeverShowdown(true);
      }
      if (bonus > 0) {
        this.pendingBonusFish += bonus;
        this.runBonusFishTotal += bonus;
        this.hudDirty = true;
        this.audio.playBigHaul();
      }
      if (bankedThisDrop >= 3) {
        this.callbacks.onAchievementUnlock?.('big_haul');
      }
    }

    let bossBlockedDamage = false;
    if (bogoSettlement.bossDamage > 0) {
      bossBlockedDamage = !this.damageBossByBankedFish(bogoSettlement.bossDamage, elapsedOnPress);
      if (bossBlockedDamage) {
        delivery = null;
      }
    }
    const won =
      !this.isEndlessMode() &&
      (this.currentLevelConfig.isBossLevel
        ? this.bossHp <= 0
        : count > 0 && this.loot.bankedFish >= this.currentLevelConfig.targetFish);
    if (won) {
      this.elapsedMs = elapsedOnPress;
      this.timeRemaining = Math.max(
        0,
        this.currentLevelConfig.timeLimitSec > 0
          ? this.currentLevelConfig.timeLimitSec + this.bonusTimeLimitSec - elapsedOnPress / 1000
          : 0,
      );
    }

    this.dropFromWall(delivery);

    if (!won) {
      this.perfectDashTimer = Math.max(this.perfectDashTimer, 0.95 + perk.perfectDashBonusSec);
      this.audio.playPerfectWall();
      this.floatScore.show(
        reason === 'manual' ? L('闪电下墙存鱼！', 'VOLT BANK!') : L('3秒满电存鱼！', 'MAX VOLT BANK!'),
        this.catX,
        1.8,
        this.catZ - 0.8,
      );
      this.spawnBurst(this.catX, 0.65, this.catZ, 'lightning', 14);
      if (!bossBlockedDamage) {
        this.emitToast(
          count > 0
            ? L(
                `带电冲刺安全存回 ${bankedThisDrop} 条鱼！获得余电疾跑！`,
                `Electric Dash banked ${bankedThisDrop} fish + surge boost!`,
              )
            : L('带电闪电墙结束，落地余电加速！', 'Electric Wall Dash finished — surge speed on landing!'),
          'score',
        );
      }
    }

    if (won) {
      this.beginLevelClear();
      return;
    }
    if (count > 0) {
      this.maybeTriggerRoguelikeMilestone();
    }
  }

  /** 一次接触优先消耗不占嘴容量的永久护盾，其次消耗护鱼金牌，最后消耗嘴部食物；不退出墙上模式，也不叠加眩晕。 */
  private takeChaserHit(byBoss = false, sourceX = this.catX): MouthItem | null {
    const hitPan = this.panFromWorldX(sourceX);
    if (this.armorShieldCount > 0) {
      this.armorShieldCount -= 1;
      this.runHitCount++;
      this.hudDirty = true;
      this.audio.playVendorHit(true, hitPan);
      this.spawnBurst(this.catX, this.catY + 0.85, this.catZ, 'crumb', 9);
      this.floatScore.show(L('护盾挡扫把！', 'SHIELD BLOCK!'), this.catX, 1.65, this.catZ);
      this.emitToast(
        byBoss
          ? L('重装护盾挡住鱼市总管一扫把！一条鱼都没掉！', 'Armor shield blocked the Boss’s broom—zero fish lost!')
          : L('重装护盾稳稳挡住扫把！未损失嘴里任何一条鱼！', 'Armor shield absorbed the hit cleanly!'),
        'boost',
      );
      return 'bread';
    }
    if ((this.loot.fishCount > 0 || this.loot.count === 0) && this.tryConsumeFishImmunity(sourceX)) {
      this.repelNearbyChasersOnHit(null);
      return 'bread';
    }
    const item = this.loot.pop();
    if (!item) {
      this.audio.playVendorHit(false, hitPan);
      this.triggerCaught(
        byBoss
          ? L('嘴里没有鱼或面包，被鱼市总管一把逮住了！', 'Caught empty-mouthed by the Market Boss!')
          : L('嘴里没有鱼或面包，被摊主逮住了！', 'Caught with no fish or bread left!'),
        this.onWall ? 'wall_caught' : 'vendor',
      );
      return null;
    }
    this.recordDroppedItem(item);
    this.cat.setMouthItem(this.loot.top);
    this.mouthFishPop = this.loot.top ? 0.35 : 1;
    this.runHitCount++;
    this.hudDirty = true;
    if (!this.reduceFlashing && this.cameraShakeEnabled) {
      this.hitStop = Math.max(this.hitStop, 0.038);
    }
    if (item === 'bread') {
      this.audio.playVendorHit(true, hitPan);
      this.spawnBurst(this.catX, this.catY + 0.8, this.catZ, 'crumb', 6);
      this.emitToast(
        byBoss
          ? L('面包挡了鱼市总管一扫把！快偷鱼上墙反击他！', 'Bread blocked the Boss’s broom! Steal fish & bank to hurt him!')
          : L('面包挡了一次！这位摊主停下来吃面包了。', 'Bread saved you! This vendor stopped to eat.'),
        'boost',
      );
      return 'bread';
    }
    this.floatScore.show(item === 'gold' ? '−2' : '−1', this.catX, this.catY + 1.5, this.catZ);
    this.audio.playVendorHit(false, hitPan);
    this.emitToast(
      byBoss
        ? item === 'gold'
          ? L('鱼市总管扫把打飞金鱼（−2）！快偷鱼上墙扣他血！', 'Market Boss knocked away golden fish (−2)! Bank fish to hurt him!')
          : L('鱼市总管扫把打飞了一条鱼！快偷鱼上墙扣他血！', 'Market Boss knocked away a fish! Bank fish to hurt him!')
        : item === 'gold'
          ? L('摊主拿回金鱼（−2），不追了！', 'The vendor took the golden fish (−2) and stopped chasing!')
          : L('摊主拿回一条鱼，不追了！', 'The vendor took a fish back and stopped chasing!'),
      'warn',
    );
    return item;
  }

  /** 仅在终局记账。此前 HUD 变动不触碰钱包、历史纪录或排行榜；复活后仅补发增量。 */
  private creditRemainingFish(): void {
    if (this.creditedRun) return;
    this.creditedRun = true;
    if (this.debugCheatedRun) return;
    const net = this.levelFishEaten;
    const delta = Math.max(0, net - this.creditedNetFish);
    if (delta > 0) {
      this.creditedNetFish += delta;
      this.callbacks.onFishEarned?.(delta, net, this.gameMode, this.currentLevelConfig.level);
    }
    if (this.pendingBonusFish > 0) {
      const bonus = this.pendingBonusFish;
      this.pendingBonusFish = 0;
      this.callbacks.onBonusWalletFish?.(bonus);
    }
    if (this.isEndlessMode() && net > this.endlessRunStartBestFish) this.isNewEndlessRecord = true;
  }

  private triggerCaught(reason: string, kind: CaughtKind): void {
    if (this.phase !== 'playing' || this.levelClearPending) return;
    if (this.reviveGraceTimer > 0 && kind !== 'timeout') return;
    this.creditRemainingFish();
    this.caught = true;
    this.caughtKind = kind;
    this.caughtReason = reason;
    this.phase = 'gameover';
    this.floatScore.hide();
    this.speed = 0;
    this.wallBoost = false;
    this.wallTapRate = 0;
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.pendingElectrocuteSide = null;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.cat.setElectrocute?.(0, 0);
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;
    this.guideState = { ...EMPTY_GUIDE };
    this.guideTimeScale = 1;
    this.syncControlsForState();
    if (this.levelFishEaten > this.bestFish) {
      this.bestFish = this.levelFishEaten;
    }
    if (this.isEndlessMode()) {
      const rec = this.debugCheatedRun
        ? undefined
        : this.callbacks.onEndlessFinished?.(this.levelFishEaten, this.elapsedMs);
      if (!this.debugCheatedRun && this.dailySpecial) {
        this.callbacks.onDailySpecialSettled?.(this.dailySpecial.dateKey, this.levelFishEaten);
      }
      if (rec) {
        this.isNewEndlessRecord = rec.isNewFishRecord || this.isNewEndlessRecord;
        this.endlessBestFishCache = Math.max(this.endlessBestFishCache, rec.bestFish);
      } else if (this.levelFishEaten > this.endlessBestFishCache && this.levelFishEaten > 0) {
        this.isNewEndlessRecord = true;
        this.endlessBestFishCache = this.levelFishEaten;
      }
    } else if (!this.debugCheatedRun) {
      this.callbacks.onRunFinished?.(this.levelFishEaten);
      this.callbacks.onRunFailed?.({
        level: this.currentLevelConfig.level,
        mode: this.gameMode,
        score: this.levelFishEaten,
        duration_ms: Math.round(this.elapsedMs),
        step: kind,
      });
    }
    this.audio.playCaught('vendor');
    this.audio.musicCaught();
    // 定格一下 → 镜头震动并推近 → 猫咪压扁、闭眼、头顶转晕圈
    this.hitStop = 0.14;
    this.shake.add(0.75);
    this.kickSquash(-0.2, -3);
    this.spawnBurst(this.catX, this.catY + 0.9, this.catZ, 'star', 14);
    this.emitToast(
      this.isEndlessMode()
        ? this.isNewEndlessRecord
          ? L(
              `无限模式新纪录！本局偷吃 ${this.levelFishEaten} 条鲜鱼！`,
              `New Endless Record! ${this.levelFishEaten} fish snatched!`,
            )
          : L(
              `无限狂飙结算！本局偷吃 ${this.levelFishEaten} 条鲜鱼！`,
              `Endless Run Complete! ${this.levelFishEaten} fish snatched!`,
            )
        : kind === 'timeout'
          ? L('时间到啦！再冲一次！', "Time's up! Give it another dash!")
          : L('偷鱼翻车啦！', 'Busted! Fish heist foiled!'),
      this.isEndlessMode() && this.isNewEndlessRecord ? 'score' : 'danger',
    );
    this.emitHud();
  }

  /** 安全下墙已送达目标或第 10 关打空总管血条。锁定本次成功，演出期间不再计时、偷鱼或受击。 */
  private beginLevelClear(): void {
    const cfg = this.currentLevelConfig;
    const cleared = cfg.isBossLevel ? this.bossHp <= 0 : this.loot.bankedFish >= cfg.targetFish;
    if (this.levelClearPending || this.phase !== 'playing' || this.isEndlessMode() || !cleared) return;
    this.levelClearPending = true;
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.creditRemainingFish();
    if (this.shockedThisRun && !this.debugCheatedRun) {
      this.callbacks.onAchievementUnlock?.('shock_survivor');
    }
    this.clearTimeMs = Math.max(500, Math.round(this.elapsedMs));
    this.clearTimeRemainingSec = Number(Math.max(0, this.timeRemaining).toFixed(2));
    this.clearStarEval = evaluateLevelClearStars({
      config: cfg,
      fishLostCount: this.runFishLostCount,
      timeRemainingSec: this.timeRemaining,
      clearTimeMs: this.clearTimeMs,
    });
    this.clearStars = this.clearStarEval.stars;
    this.waitingClearHate = false;
    this.guideState = { ...EMPTY_GUIDE };
    this.guideTimeScale = 1;

    this.finalBankPresented = false;
    if (!cfg.hasEndingVideo) {
      this.levelClearDelay = 0.70;
      this.audio.playLevelClear();
      this.audio.playMeow('steal', 0.08);
    }

    this.syncControlsForState();
    for (const pot of this.catnipPots) {
      pot.active = false;
      pot.rig.root.visible = false;
    }
    for (const net of this.netHazards) {
      net.active = false;
      net.rig.root.visible = false;
      net.rig.flyingNet.visible = false;
      for (const dot of net.rig.arcDots) dot.visible = false;
    }
    this.spawnBurst(this.catX, this.catY + 1.15, this.catZ, 'star', 20, { jitter: 0.75 });
    this.emitHud();
  }

  private startFinaleCutscene(): void {
    this.finaleCutsceneActive = true;
    this.finaleCutsceneTime = 0;
    this.finaleWhiteFade = 0;
    this.levelClearDelay = 3.85;
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.pendingElectrocuteSide = null;
    this.electrocuted = false;
    this.electrocuteTimer = 0;
    this.cat.setElectrocute?.(0, 0);
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.stunned = false;
    this.stunRemaining = 0;
    this.transitionActive = false;
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;

    // 在道路前方安置暖米老石墙与散发柔和白色亮光的方形石洞，并隐藏墙后及紧邻处的障碍物
    this.finalePortalZ = this.catZ - 10.6;
    this.finaleCatDoor.root.position.set(0, 0, this.finalePortalZ);
    this.finaleCatDoor.root.visible = true;
    this.finaleCatDoor.glowHalo.visible = true;
    this.finaleCatDoor.floorGlow.visible = true;
    this.finaleCatDoor.glowHalo.scale.setScalar(1);
    this.finaleCatDoor.haloMat.opacity = 0.46;
    this.finaleCatDoor.floorGlowMat.opacity = 0.44;

    // 已到结局；已脱离原摊的追兵、手持物与飞行投掷物也要退出镜头。
    this.resetChasers();
    for (const s of this.stalls) {
      if (s.z < this.catZ + 12) {
        s.stallRig.root.visible = false;
        s.vendorRig.root.visible = false;
        if (s.partner) s.partner.vendorRig.root.visible = false;
      }
    }
    for (const p of this.patrols) {
      p.rig.root.visible = false;
    }
    for (const obs of this.wallObstacles) {
      obs.mesh.visible = false;
    }

    this.audio.pauseForEndingVideo();
    this.audio.playLevelClear();
    this.audio.playMeow('steal', 0.12);

    // 终章喜剧收尾准备：放置大木鱼盆并派鱼市总管从后方飞扑出场，扑空一头栽进大鱼盆！
    this.bossActive = true;
    this.bossState = 'finale_splash';
    this.bossAttack = 'none';
    this.bossSplashPlayed = false;
    for (const net of this.netHazards) {
      net.active = false;
      net.rig.root.visible = false;
    }
    this.finaleBossBasin.root.position.set(2.55, 0, this.finalePortalZ + 4.45);
    this.finaleBossBasin.root.visible = true;
    for (let i = 0; i < this.finaleBossBasin.fishes.length; i++) {
      const f = this.finaleBossBasin.fishes[i];
      const sx = i === 0 ? -0.52 : 0.52;
      f.position.set(sx, 0.8, 0.1);
      f.rotation.set(0, 0, sx * 0.4);
    }
    this.bossX = 2.25;
    this.bossZ = this.finalePortalZ + 11.2;
    this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
    this.bossRig.root.rotation.set(0, Math.PI, 0);
    this.bossRig.bodyGroup.rotation.set(0, 0, 0);
    this.bossRig.bodyGroup.position.set(0, 0, 0);
    this.bossRig.angryBrows.visible = true;
    this.bossRig.alertMark.visible = true;
    this.bossRig.root.visible = true;
    this.vendorBarks.trigger('boss_entry', this.bossX, 0, this.bossZ, { force: true, durationSec: 2.3 });

    this.emitHud();
  }

  private finalizeLevelClear(): void {
    if (this.phase !== 'playing') return;
    const clearedCfg = this.currentLevelConfig;
    this.levelClearPending = false;
    this.finaleCutsceneActive = false;
    this.finaleWhiteFade = 0;
    this.phase = 'levelclear';
    this.floatScore.hide();
    this.speed = 0;
    this.wallBoost = false;
    this.wallTapRate = 0;
    this.guideState = { ...EMPTY_GUIDE };
    this.guideTimeScale = 1;
    if (this.levelFishEaten > this.bestFish) {
      this.bestFish = this.levelFishEaten;
    }
    const rec = this.debugCheatedRun
      ? undefined
      : this.callbacks.onLevelCleared?.(
          clearedCfg.level,
          this.levelFishEaten,
          this.clearTimeMs,
          this.clearStars,
        );
    // 严格锁定本局结算关配置，绝不允许进度回调同步首页选关轮播时篡改正在结算的关卡
    this.currentLevelConfig = clearedCfg;
    if (rec) {
      this.bestLevelTimeMs = rec.bestMs;
      this.isNewTimeRecord = rec.isNewRecord;
    }
    if (clearedCfg.hasEndingVideo) {
      // 第 10 关结算画面自动播放温情结局视频，先把游戏 BGM 柔和淡出让出原声舞台
      this.audio.pauseForEndingVideo();
    }
    this.syncControlsForState();
    this.emitHud();
  }

  private spawnBurst(x: number, y: number, z: number, kind: ParticleKind, count: number, options?: BurstOptions): void {
    this.fx.burst(kind, x, y, z, count, kind === 'lightning'
      ? { ...options, color: getCatLightningColor(this.activeCatId) }
      : options);
  }

  /** 弹性挤压：offset 立即形变（负 = 压扁，正 = 拉长），velocity 给弹簧初速度 */
  private kickSquash(offset: number, velocity: number): void {
    this.squash = clamp(this.squash + offset, -0.35, 0.35);
    this.squashVel += velocity;
  }

  /** 落地反馈：压扁回弹、烟尘环、软垫闷响与轻微镜头震动 */
  private onCatLanded(kind: 'ground' | 'wall' | 'table' | 'stun'): void {
    const strength = kind === 'stun' ? 1 : kind === 'ground' ? 0.8 : kind === 'wall' ? 0.7 : 0.55;
    this.kickSquash(-0.1 * strength, -5.5 * strength);
    this.spawnBurst(this.catX, this.catY + 0.06, this.catZ, 'dust', kind === 'stun' ? 12 : 8, {
      ring: true,
      speedScale: kind === 'wall' ? 0.55 : 1,
      sizeScale: kind === 'stun' ? 1.25 : 1,
    });
    this.audio.playLand(strength);
    this.shake.add(kind === 'stun' ? 0.3 : kind === 'wall' ? 0.06 : 0.04);
  }

  private emitToast(text: string, tone: ToastNotice['tone'], forceInPlay = false): void {
    this.toastSeq += 1;
    this.callbacks.onToast({
      id: forceInPlay ? -this.toastSeq : this.toastSeq,
      text,
      tone,
      priority: forceInPlay,
    });
  }

  private currentStartCountdownValue(): number {
    if (this.phase !== 'playing' || !this.currentLevelConfig.hasStartCountdown || this.startCountdownTimer <= 0) {
      return -1;
    }
    if (this.startCountdownTimer > 1.55) return 3;
    if (this.startCountdownTimer > 0.95) return 2;
    if (this.startCountdownTimer > 0.35) return 1;
    return 0; // '开偷！'
  }

  private computeWallReadyToBank(): boolean {
    const wallRun = this.wallRun;
    if (!this.onWall || this.electricWallDashActive || !wallRun) return false;
    const wallNoteAtDown = wallRun.notes[wallRun.cursor];
    if (wallRun.tutorialMode) {
      // 教学关：只有箭头真正停在或极贴近黄线（<=0.14s）时按钮才亮绿切「末拍存鱼！」，而实际按下判定保持 0.28s 必存鱼不误判
      return Boolean(
        wallRun.missCount === 0 &&
          wallRun.notes.length > 0 &&
          wallRun.cursor >= wallRun.notes.length - 1 &&
          wallNoteAtDown?.key === 'down' &&
          (wallRun.waitingForKey || wallRun.time >= wallNoteAtDown.time - 0.14),
      );
    }
    const wallPressTime =
      wallRun.guidePauseKind !== 'none'
        ? wallRun.time
        : this.audio.wallTime() - this.wallAudioOffsetSec;
    return (
      resolveWallDownAction({
        missCount: wallRun.missCount,
        cursor: wallRun.cursor,
        noteCount: wallRun.notes.length,
        currentNoteKey: wallNoteAtDown?.key,
        currentNoteTime: wallNoteAtDown?.time,
        pressTime: wallPressTime,
        earlyWindowSec: this.effectiveWallWindow(),
        ropeActive: wallRun.ropePhase === 'holding' || wallRun.ropeCrossing,
      }) === 'bank'
    );
  }

  private syncWallReadyDirtyFlag(): void {
    const ready = this.computeWallReadyToBank();
    if (ready !== this.lastWallReadyToBank) {
      this.lastWallReadyToBank = ready;
      this.hudDirty = true;
    }
  }

  private emitHud(bankDelivery: HudSnapshot['bankDelivery'] = null): void {
    if (this.phase !== 'playing' || this.levelClearPending) this.chaserMarkers.hide();
    const chasingCount = this.activeChaserCount;
    const expectedWallKey = this.wallRun?.notes[this.wallRun.cursor]?.key ?? 'any';
    const cfg = this.currentLevelConfig;
    const startCountdown = this.currentStartCountdownValue();
    const inFinalTenSeconds =
      this.phase === 'playing' &&
      !this.levelClearPending &&
      cfg.timeLimitSec > 0 &&
      startCountdown <= 0 &&
      this.timeRemaining > 0 &&
      this.timeRemaining <= 10;

    const prog = this.callbacks.getProgress?.();
    const savedLevelBest = this.isEndlessMode() ? 0 : (prog?.levelBestTimesMs?.[cfg.level] ?? 0);
    const bestLevelTimeMs =
      this.bestLevelTimeMs > 0
        ? savedLevelBest > 0
          ? Math.min(this.bestLevelTimeMs, savedLevelBest)
          : this.bestLevelTimeMs
        : savedLevelBest;
    const endlessBestFish = Math.max(
      this.endlessBestFishCache,
      prog?.endlessBestFish ?? 0,
      this.isEndlessMode() ? this.loot.bankedFish : 0,
    );
    const endlessBestTimeMs = Math.max(
      prog?.endlessBestTimeMs ?? 0,
      this.isEndlessMode() ? Math.round(this.elapsedMs) : 0,
    );

    const wallRun = this.wallRun;
    const wallReadyToBank = this.computeWallReadyToBank();
    this.lastWallReadyToBank = wallReadyToBank;
    const wallMissedNotes = Boolean(
      this.onWall && !this.electricWallDashActive && wallRun && wallRun.missCount > 0,
    );
    this.callbacks.onHudUpdate({
      phase: this.phase,
      mode: this.gameMode,
      level: cfg.level,
      levelName: this.isEndlessMode() ? L('无限模式', 'Endless') : cfg.name,
      targetFish: cfg.targetFish,
      levelFishEaten: this.levelFishEaten,
      pendingBonusFish: this.pendingBonusFish,
      runBonusFish: this.runBonusFishTotal,
      clearStars: this.clearStars,
      fishLostCount: this.runFishLostCount,
      starMaxFishLost: cfg.starRules.maxFishLost,
      starMinRemainingSec: cfg.starRules.minRemainingSec,
      starMaxClearTimeSec: cfg.starRules.maxClearTimeSec,
      starTutorialAutoThree: Boolean(cfg.starRules.tutorialAutoThreeStars),
      clearStarCriteria: this.clearStarEval?.criteria,
      clearTimeRemainingSec: this.clearTimeRemainingSec,
      stealCapacity: this.stealCapacity,
      bankedFish: this.loot.bankedFish,
      carriedFish: this.loot.fishValue,
      bankDelivery,
      timeLimitSec: cfg.timeLimitSec,
      timeRemaining: Number(Math.max(0, this.timeRemaining).toFixed(2)),
      elapsedMs: Math.round(this.elapsedMs),
      clearTimeMs: this.clearTimeMs,
      bestLevelTimeMs,
      isNewTimeRecord: this.isNewTimeRecord,
      speedMultiplier: Number(this.speedMultiplier.toFixed(2)),
      peakSpeedMultiplier: Number(this.peakSpeedMultiplier.toFixed(2)),
      endlessBestFish,
      endlessBestTimeMs,
      isNewEndlessRecord: this.isNewEndlessRecord,
      startCountdown,
      inFinalTenSeconds,
      waitingClearHate: this.waitingClearHate,
      hasEndingVideo: cfg.hasEndingVideo,
      inFinaleCutscene: this.finaleCutsceneActive,
      finaleWhiteFade: Number(this.finaleWhiteFade.toFixed(3)),
      isTutorialLevel: cfg.isTutorial,
      highestLevelCleared: prog?.highestLevelCleared ?? 0,
      bestFish: Math.max(this.bestFish, prog?.bestFish ?? 0),
      distance: Math.floor(this.distance),
      fishStolen: this.fishStolen,
      carryingFish: this.carryingFish,
      carryingGoldenFish: this.carryingGoldenFish,
      mouthItem: this.loot.top,
      breadCount: this.loot.breadCount,
      lootCount: this.loot.count,
      mouthFull: this.stealLimitReached,
      outrageActive: this.isOutrageActive(),
      outrageRadius: this.outrageAggroRadius,
      hate: Math.round(this.hate),
      chasingCount,
      escapeProgress: this.escapeProgress,
      escapedCount: this.escapedCount,
      onWall: this.onWall,
      wallSide: this.wallSide,
      electrifiedWallSide: this.electrifiedWallSide,
      electrocuted: this.electrocuted,
      wallBoost: this.wallBoost,
      wallCombo: this.wallCombo,
      lightningLevel: Number(this.lightningLevel.toFixed(2)),
      expectedWallKey,
      stunned: this.stunned,
      stunRemaining: Number(this.stunRemaining.toFixed(1)),
      caught: this.caught,
      caughtKind: this.caughtKind,
      caughtReason: this.caughtReason,
      speed: Number(this.speed.toFixed(1)),
      dangerLevel: Number(this.computeDangerLevel(chasingCount, inFinalTenSeconds).toFixed(2)),
      catId: this.activeCatId,
      fishBalance: prog?.fishBalance ?? 0,
      totalFishEarned: prog?.totalFishEarned ?? 0,
      guide: { ...this.guideState },
      catnipRemaining: Number(this.catnipState.frenzyTimer.toFixed(2)),
      catnipGroggyRemaining: Number(this.catnipState.groggyTimer.toFixed(2)),
      ropeCrossing: Boolean(this.wallRun?.ropeCrossing),
      activeNetWarnings: this.netHazards.filter((n) => n.active && n.state === 'windup').length,
      isBossLevel: Boolean(cfg.isBossLevel),
      bossActive: this.bossActive,
      bossState: this.bossState,
      bossAttack: this.bossAttack,
      bossHp: this.bossHp,
      bossMaxHp: this.bossMaxHp,
      bossHits: this.bossHits,
      bossIntroActive: this.bossIntroActive,
      endlessBossQuakeActive: this.endlessBossQuakeActive,
      endlessEventStage: this.getActiveMechanics().endlessStage,
      runId: this.runSeq,
      revivedThisRun: this.revivedThisRun,
      canRevive: this.phase === 'gameover' && !this.revivedThisRun,
      activeCards: [...this.activeCardOrder],
      cardStacks: { ...this.activeCardStacks },
      evolutionTier: this.evolutionTier,
      armorShieldCount: this.armorShieldCount,
      fishImmunityCharges: this.fishImmunityCharges,
      electricWallCharges: this.electricWallCharges,
      electricWallDashActive: this.electricWallDashActive,
      electricWallDashRemainingSec: Number(Math.max(0, this.electricWallDashTimer).toFixed(2)),
      wallReadyToBank,
      wallMissedNotes,
      wallGraceShieldCount: this.wallGraceShieldCount,
      isDailySpecial: Boolean(this.dailySpecial),
      dailyDateKey: this.dailySpecial?.dateKey,
      dailyThemeName: this.dailySpecial ? (L(this.dailySpecial.theme.nameZh, this.dailySpecial.theme.nameEn)) : undefined,
      outrageFeverActive: this.outrageFeverTimer > 0,
      goldenFishStolen: this.goldenFishStolenCount,
      netCounters: this.netCounters,
      produceHits: this.fruitHitCount,
      catnipKnocks: this.catnipKnocks,
      outrageCount: this.outrageCount,
      shockSurvivedCount: this.shockSurvivedCount,
      shockedThisRun: this.shockedThisRun,
      bestSingleHaul: this.bestSingleHaulCount,
      easyParkourActive: this.easyParkourMode,
    });
  }

  /** 危险程度：墙上与跳墙全程免疫不触发红屏，仅地面追兵/总管逼近或末 10 秒倒计时升高 */
  private computeDangerLevel(chasingCount: number, inFinalTenSeconds = false): number {
    if (this.phase !== 'playing' || this.levelClearPending) return 0;
    let danger = 0;
    if (chasingCount > 0 && !this.isWallImmune()) {
      danger = this.stunned ? 1 : clamp(1 - this.escapeProgress, 0, 1);
    }
    if (
      this.bossActive &&
      this.bossState !== 'inactive' &&
      this.bossState !== 'staggered' &&
      this.bossState !== 'finale_splash' &&
      !this.isWallImmune()
    ) {
      const bossGap = Math.max(0, this.bossZ - this.catZ - 1.2);
      const bossDanger = clamp(1 - bossGap / 5.5, 0, 0.85);
      danger = Math.max(danger, bossDanger);
    }
    if (inFinalTenSeconds) {
      const urg = clamp((10 - this.timeRemaining) / 10, 0, 1);
      danger = Math.max(danger, 0.28 + urg * 0.45);
    }
    return danger;
  }

  /** 背景音乐追逐叠加层强度：被追时满强度，墙上闪电冲刺时随速度部分叠加 */
  /**
   * 闪电档位（带回差，避免在门槛附近反复触发）：
   * ≥0.40 进入「闪电加速」播起电声；≥0.72 进入「白色闪电」播变身声并迸发电光；
   * 回落到 0.60 以下退回一档，回落到 0.30 以下退场并播放电（眩晕摔落时不播，由眩晕音效接管）。
   */
  private updateLightningTier(dt: number): void {
    if (this.lightningFxCooldown > 0) this.lightningFxCooldown = Math.max(0, this.lightningFxCooldown - dt);
    const lv = this.lightningLevel;
    const prev = this.lightningTier;
    let tier = prev;
    if (lv >= 0.72) tier = 2;
    else if (lv >= 0.4) tier = Math.max(tier, 1);
    if (tier === 2 && lv < 0.6) tier = 1;
    if (tier >= 1 && lv < 0.3) tier = 0;
    if (tier === prev) return;
    this.lightningTier = tier;
    if (tier > prev) {
      if (tier === 2) {
        if (this.lightningFxCooldown <= 0) {
          this.lightningFxCooldown = 1.2;
          this.audio.playLightningTransform();
          this.shake.add(0.16);
          this.spawnBurst(this.catX, this.catY + 0.55, this.catZ, 'lightning', 14);
        }
      } else {
        this.audio.playLightningCharge();
      }
    } else if (tier === 0 && !this.stunned && this.phase === 'playing') {
      this.audio.playLightningEnd();
    }
  }

  private musicChaseLevel(): number {
    if (this.phase !== 'playing') return 0;
    if (this.activeChaserCount > 0) return 1;
    if (!this.onWall && this.catnipState.frenzyTimer > 0) return 0.55;
    return this.onWall && this.wallBoost ? this.lightningLevel * 0.55 : 0;
  }

  update(rawDt: number, frameEndMs = performance.now()): void {
    if (this.disposed) return;
    const previousAnchorZ = this.cameraAnchorZ;
    const realDt = Math.min(Math.max(rawDt, 0), 0.05);
    // 被抓瞬间定格：世界几乎静止一小会儿，镜头震动照常
    let dt = realDt;
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - realDt);
      dt = realDt * 0.06;
    }
    if (this.caught && this.catchZoom < 1) this.catchZoom = Math.min(1, this.catchZoom + realDt / 0.5);
    this.idleTime += dt;
    if (this.passerbyToastCooldown > 0) {
      this.passerbyToastCooldown = Math.max(0, this.passerbyToastCooldown - dt);
    }
    if (this.wallChaseWarnCooldown > 0) this.wallChaseWarnCooldown = Math.max(0, this.wallChaseWarnCooldown - dt);
    if (this.stealLimitToastCooldown > 0) this.stealLimitToastCooldown = Math.max(0, this.stealLimitToastCooldown - dt);
    if (this.outrageToastCooldown > 0) this.outrageToastCooldown = Math.max(0, this.outrageToastCooldown - dt);
    if (this.outrageAlertSfxCooldown > 0) this.outrageAlertSfxCooldown = Math.max(0, this.outrageAlertSfxCooldown - dt);

    if (this.coverShowcase) {
      this.mats.windTime.value = this.reducedMotion || this.reduceFlashing ? 0 : this.idleTime;
      this.updateCamera(1);
      this.updateQuantizedSunShadow();
      return;
    }

    if (this.roguelikePickPending && this.phase === 'playing') {
      this.animateCatIdle(realDt * 0.5);
      this.fx.update(realDt * 0.15);
      this.floatScore.update(realDt);
      this.updateCamera(realDt * 0.25);
      this.vendorBarks.update(realDt, this.camera, false);
      return;
    }

    if (this.outrageFeverTimer > 0) {
      this.outrageFeverTimer = Math.max(0, this.outrageFeverTimer - realDt);
    }
    if (this.outrageFeverFreezeTimer > 0) {
      this.outrageFeverFreezeTimer = Math.max(0, this.outrageFeverFreezeTimer - realDt);
      dt *= 0.45;
    }
    if (this.autoSnatchCooldown > 0) {
      this.autoSnatchCooldown = Math.max(0, this.autoSnatchCooldown - realDt);
    }
    if (this.wallDropGuideCooldown > 0) {
      this.wallDropGuideCooldown = Math.max(0, this.wallDropGuideCooldown - realDt);
    }

    // 若之前因 GLB 尚未加载完成而降级生成了程序化商贩/扫把，待模型解码后按节流自动无缝热替换
    if (this.fallbackVendorPending) {
      this.fallbackUpgradeTimer -= realDt;
      if (this.fallbackUpgradeTimer <= 0) {
        this.fallbackUpgradeTimer = 0.18;
        this.upgradeVendorsToGlb(2);
      }
    }

    if (this.hopTableBufferTimer > 0) {
      this.hopTableBufferTimer = Math.max(0, this.hopTableBufferTimer - realDt);
    }
    if (this.climbWallBufferTimer > 0) {
      this.climbWallBufferTimer = Math.max(0, this.climbWallBufferTimer - realDt);
    }
    if (
      this.phase === 'playing' &&
      !this.levelClearPending &&
      !this.bossIntroActive &&
      this.startCountdownTimer <= 0.35 &&
      !this.onWall &&
      this.input.wasPressed('jumpWall')
    ) {
      this.climbWallBufferTimer = 0.20;
      this.audio.unlock();
    }
    if (
      this.phase === 'playing' &&
      !this.levelClearPending &&
      !this.bossIntroActive &&
      this.startCountdownTimer <= 0.35 &&
      !this.onWall &&
      !this.stunned &&
      !this.electrocuted &&
      !this.pendingElectrocuteSide &&
      this.input.wasPressed('hopTable')
    ) {
      this.hopTableBufferTimer = 0.22;
      this.audio.unlock();
    }

    if (this.phase === 'playing') {
      if (this.reviveGraceTimer > 0 && !this.levelClearPending) {
        this.reviveGraceTimer = Math.max(0, this.reviveGraceTimer - realDt);
      }
      // 0a. 过关欢庆滑行：普通关啃完最后一口鱼后结算；第 10 关走入道路尽头白光猫洞并平滑白光转场
      if (this.levelClearPending) {
        if (this.finaleCutsceneActive) {
          this.finaleCutsceneTime += realDt;
          this.levelClearDelay -= realDt;
          const t = this.finaleCutsceneTime;
          this.playTime += realDt * 0.52;

          // 柔和回中落地并褪去蛇形/闪电，准备从容走进发光猫洞
          const settleRate = 1 - Math.exp(-realDt * 6.5);
          this.catX = THREE.MathUtils.lerp(this.catX, 0, settleRate);
          this.catY = THREE.MathUtils.lerp(this.catY, 0, 1 - Math.exp(-realDt * 8.5));
          this.catYaw = THREE.MathUtils.lerp(this.catYaw, 0, settleRate);
          this.catRoll = THREE.MathUtils.lerp(this.catRoll, 0, settleRate);
          this.snakeMorph = THREE.MathUtils.lerp(this.snakeMorph, 0, 1 - Math.exp(-realDt * 10));
          this.lightningLevel = Math.max(0, this.lightningLevel - realDt * 3.5);

          // 缓步稳稳走向并钻入深邃方形石洞
          const walkRamp = THREE.MathUtils.smoothstep(t, 0.15, 0.72);
          const walkSpeed = THREE.MathUtils.lerp(2.2, 3.25, walkRamp);
          this.speed = walkSpeed;
          const stopZ = this.finalePortalZ - 0.95;
          if (this.catZ > stopZ) {
            this.catZ = Math.max(stopZ, this.catZ - walkSpeed * realDt);
          }
          this.cameraAnchorZ = Math.min(this.cameraAnchorZ, this.catZ);
          this.animateCatRunning(realDt);
          this.animateStallsIdle(realDt * 0.35);
          this.updateFinaleBossCutscene(t, realDt);

          const distToDoor = Math.max(0, this.catZ - this.finalePortalZ);
          const proximity = clamp(1 - distToDoor / 10.6, 0, 1);
          const pulse = 0.05 * Math.sin(t * 5.2);
          this.finaleCatDoor.haloMat.opacity = clamp(0.42 + proximity * 0.46 + pulse, 0, 0.96);
          this.finaleCatDoor.glowHalo.scale.setScalar(1 + proximity * 0.34 + pulse * 0.2);
          this.finaleCatDoor.floorGlowMat.opacity = clamp(0.42 + proximity * 0.36, 0, 0.88);
          this.finaleFillBoost = 0.75 * proximity * proximity;
          this.syncDynamicFillLight();

          if (Math.random() < realDt * 6 && proximity > 0.15) {
            this.spawnBurst(
              (Math.random() - 0.5) * 1.35,
              0.48 + Math.random() * 1.05,
              this.finalePortalZ + 0.3,
              'star',
              1,
              { speedScale: 0.45, sizeScale: 0.85 },
            );
          }

          this.finaleWhiteFade = THREE.MathUtils.smoothstep(t, 2.55, 3.72);
          this.hudDirty = true;

          if (this.levelClearDelay <= 0) {
            this.finaleWhiteFade = 1;
            this.finalizeLevelClear();
          }
        } else {
          if (!this.currentLevelConfig.hasEndingVideo) this.levelClearDelay -= realDt;
          if (this.transitionActive) this.advanceCatTransition(realDt);
          const slowDt = realDt * 0.45;
          this.playTime += slowDt;
          this.catZ -= this.speed * slowDt;
          this.cameraAnchorZ = Math.min(this.cameraAnchorZ, this.catZ);
          this.animateCatRunning(slowDt);
          this.animateStallsIdle(slowDt);
          if (this.currentLevelConfig.hasEndingVideo) {
            // 最后一条飞鱼到齐且猫落地后，留一帧显示最终数字，再把镜头交给猫洞。
            const ready = !this.transitionActive && !this.callbacks.isBankDeliveryInFlight?.();
            if (ready && this.finalBankPresented) this.startFinaleCutscene();
            this.finalBankPresented = ready;
          } else if (this.levelClearDelay <= 0) {
            this.finalizeLevelClear();
          }
        }
      } else if (this.bossIntroActive) {
        // 0b-intro. 第 10 关开场总管怒吼跺脚冒烟物理地震特写（完结后转入 3-2-1 倒计时）
        this.updateBossIntroCloseup(realDt);
      } else if (this.startCountdownTimer > 0.35) {
        // 0b. 第 2~10 关开局 3-2-1 倒计时蓄力预备阶段（不扣限时，禁止起跑）
        this.startCountdownTimer = Math.max(0, this.startCountdownTimer - realDt);
        const step = this.currentStartCountdownValue();
        if (step !== this.lastCountdownStep) {
          this.lastCountdownStep = step;
          if (step >= 1) {
            this.audio.playCountdownTick(false);
            this.kickSquash(-0.1, -3.5);
          } else if (step === 0) {
            this.audio.playCountdownTick(true);
            this.speed = this.currentLevelConfig.baseSpeed;
            this.kickSquash(-0.16, 5.5);
            this.spawnBurst(this.catX, 0.08, this.catZ, 'dust', 10, { ring: true });
            this.syncControlsForState();
          }
          this.emitHud();
        }
        this.animateCatStartReady(realDt);
        this.animateStallsIdle(realDt);
        if (this.bossActive && this.bossRig) {
          this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
          this.bossRig.root.rotation.set(0, Math.PI, 0);
          this.animateVendor(this.bossRig, this.idleTime * 5.2, 'chase', {
            swatPhase: this.bossSwatPhase,
            strikeIntensity: 0.75,
          });
        }
      } else {
        if (this.startCountdownTimer > 0) {
          this.startCountdownTimer = Math.max(0, this.startCountdownTimer - realDt);
          if (this.startCountdownTimer === 0 && this.lastCountdownStep !== -1) {
            this.lastCountdownStep = -1;
            this.syncControlsForState();
            this.emitHud();
          }
        }

        // 第一关墙头教学如已定格等待按键，先消费本帧按键；若仍等待，则本帧冻结倒计时与世界演进
        let tutorialPressedThisFrame = false;
        if (this.onWall && this.wallRun?.tutorialMode) {
          tutorialPressedThisFrame = this.consumeTutorialWallPresses(this.elapsedMs);
        }
        const tutorialWallFrozen = Boolean(
          this.onWall &&
            ((this.wallRun?.tutorialMode && this.wallRun.waitingForKey) ||
              (this.wallRun && this.wallRun.guidePauseKind !== 'none')),
        );

        // 第一关实操引导状态机：动态追踪实操步骤与慢动作等待
        this.updateTutorialGuide(realDt);
        this.updatePeddlerApproachCue(realDt);
        this.updateGoldenFishRush(realDt);
        const peddlerSlowFactor = this.peddlerCueTimer > 0 && !this.reducedMotion ? 0.45 : 1;
        const simDt = dt * this.guideTimeScale * peddlerSlowFactor;
        this.playTime += simDt;
        const clockDt = tutorialWallFrozen ? 0 : realDt;
        const frameStartMs = frameEndMs - clockDt * 1000;
        const elapsedAtStart = this.elapsedMs;
        const hasTimer = !this.isEndlessMode() && this.currentLevelConfig.timeLimitSec > 0;
        const runDt = hasTimer ? Math.min(this.timeRemaining, clockDt) : clockDt;
        this.elapsedMs += runDt * 1000;

        // 所有闯关的限时倒计时及最后 10 秒紧迫提醒
        if (hasTimer && clockDt > 0) {
          const remaining = this.timeRemaining - clockDt;
          this.timeRemaining = remaining > 1e-9 ? remaining : 0;
          if (this.timeRemaining > 0 && this.timeRemaining <= 10) {
            const secCeil = Math.ceil(this.timeRemaining);
            if (secCeil !== this.lastUrgentSec) {
              this.lastUrgentSec = secCeil;
              this.audio.playUrgentTick(secCeil);
              this.emitHud();
            }
          }
        }

        // 在归零的长帧先消费截止前按下的末拍。落地和庆祝不计入速通用时。
        const expired = hasTimer && this.timeRemaining === 0;
        this.updateWallInput(
          frameStartMs,
          elapsedAtStart,
          expired ? frameStartMs + runDt * 1000 : Infinity,
          realDt,
          tutorialPressedThisFrame,
        );
        if (expired && !this.levelClearPending) {
          const missing = this.currentLevelConfig.targetFish - this.loot.bankedFish;
          this.triggerCaught(L(`时间到，还差 ${missing} 条鱼没送回。`, `Time’s up — bank ${missing} more fish.`), 'timeout');
        }

        if (this.phase === 'playing' && !this.levelClearPending) {
          this.updatePlaying(simDt, realDt);
        }
      }
    } else {
      this.animateCatIdle(dt);
      this.animateStallsIdle(dt);
      if (this.phase === 'gameover') {
        if (this.bossActive && this.bossRig && this.bossSwatStrike > 0 && this.bossSwatStrike < 1) {
          this.bossSwatStrike = Math.min(1, this.bossSwatStrike + realDt / 0.34);
          this.animateVendor(this.bossRig, this.bossPhase, 'chase', {
            alertPop: 1,
            swatPhase: this.bossSwatPhase,
            strikeIntensity: 1.25,
            swatStrike: this.bossSwatStrike,
          });
        }
        for (const c of this.chasers) {
          if (c.swatStrike > 0 && c.swatStrike < 1) {
            c.swatStrike = Math.min(1, c.swatStrike + realDt / 0.34);
            if (c.view) {
              this.animateVendor(c.view.rig, c.phase, 'chase', {
                alertPop: 1,
                swatPhase: c.swatPhase,
                strikeIntensity: 1.25,
                swatStrike: c.swatStrike,
              });
            }
          }
        }
      }
    }

    this.updateClouds(dt);
    this.updateCatMouth(realDt);
    this.fx.update(dt);
    if (this.perfectDashTimer > 0) {
      this.perfectDashTimer = Math.max(0, this.perfectDashTimer - realDt);
      if (this.phase === 'playing' && !this.onWall && Math.random() < realDt * 18) {
        this.spawnBurst(this.catX, 0.42, this.catZ + 0.35, 'star', 1, { speedScale: 0.45, sizeScale: 0.7 });
      }
    }
    if (this.isEndlessMode() && this.phase === 'playing') {
      this.applyTimeOfDayLighting(false);
    }
    this.wallElectricArcs.update(
      this.electrifiedWallSide,
      this.cameraAnchorZ,
      this.idleTime,
      this.reducedMotion || this.reduceFlashing,
    );
    this.outrageRing.update(
      this.isOutrageActive() && !this.electrocuted,
      this.catX,
      this.catZ,
      this.outrageAggroRadius,
      this.idleTime,
      realDt,
      this.reducedMotion || this.reduceFlashing,
    );
    this.floatScore.update(realDt);
    this.shake.update(realDt);
    this.vendorBarks.update(realDt, this.camera, this.phase !== 'playing' || this.levelClearPending);
    stepSpringQuake(this.quakeState, realDt);
    this.updateCamera(dt, this.cameraAnchorZ - previousAnchorZ);
    this.updateQuantizedSunShadow();
    this.mats.windTime.value = this.reducedMotion || this.reduceFlashing ? 0 : this.idleTime;
    this.audio.setChaseLevel(this.musicChaseLevel());
    // 白色闪电持续电流嗡鸣：墙头加速与地面猫薄荷狂奔共享
    const humActive =
      this.phase === 'playing' &&
      !this.stunned &&
      ((this.onWall && this.wallBoost) || (!this.onWall && this.catnipState.frenzyTimer > 0));
    this.audio.setLightningHum(
      humActive ? clamp((this.lightningLevel - 0.25) / 0.75, 0, 1) : 0,
    );

    this.hudTimer += dt;
    if (this.hudDirty || (this.phase === 'playing' && this.hudTimer >= 0.08)) {
      this.hudTimer = 0;
      this.hudDirty = false;
      this.emitHud();
    }
  }

  private updateClouds(dt: number): void {
    const freezeMotion = this.reducedMotion || this.reduceFlashing;
    const showClouds = (this.phase === 'title' && !this.shopShowcase && !this.inspectMode) || this.coverShowcase;
    let frontCloudZ = Infinity;
    for (const c of this.clouds) {
      if (c.z < frontCloudZ) frontCloudZ = c.z;
    }
    for (const c of this.clouds) {
      if (c.mesh.visible !== showClouds) c.mesh.visible = showClouds;
      if (!showClouds) continue;
      if (!freezeMotion) {
        c.driftPhase += dt * 0.45;
      }
      c.mesh.position.x = c.baseX + Math.sin(c.driftPhase) * 0.9;
      c.mesh.position.y = c.y + Math.cos(c.driftPhase * 0.8) * 0.25;
      if (c.z - this.cameraAnchorZ > 24) {
        frontCloudZ -= 24;
        c.z = frontCloudZ;
      }
      c.mesh.position.z = c.z;
    }
  }

  /** 读取/记录已看过的规则警示档位（与外部 ? 回看共用存储键，避免重复打断玩家） */
  private getPeddlerCueSpec(): { key: string; text: string } | null {
    if (this.isEndlessMode()) {
      return {
        key: 'endless',
        text: L(
          '小心挑担阿姨！无限模式撞上会直接结束挑战，左右绕开或上墙！',
          'Watch the peddler! In Endless mode a bump ends the run — steer around or climb!',
        ),
      };
    }
    const lv = this.currentLevelConfig.level;
    if (lv >= 2 && lv <= 3) {
      return {
        key: 'lv2',
        text: L(
          '前方挑担阿姨！撞上会被往后推，左右绕开或跳上白墙！',
          'Peddler ahead! She pushes you back — dodge left/right or climb the wall!',
        ),
      };
    }
    if (lv >= 4 && lv <= 6) {
      return {
        key: 'lv4',
        text: L(
          '挑担阿姨升级！撞上会打掉嘴里最后一件食物！',
          'Peddler hazard! Bumping her knocks your last stolen item loose!',
        ),
      };
    }
    if (lv >= 7 && lv <= 9) {
      return {
        key: 'lv7',
        text: L(
          '危险升级！撞上挑担阿姨会掉货并原地眩晕！',
          'High hazard! Bumping the peddler drops your last item and stuns you!',
        ),
      };
    }
    if (lv >= 10) {
      return {
        key: 'lv10',
        text: L(
          '终局警告！第 10 关撞上挑担阿姨本局立即结束！',
          'Finale warning! Hitting the peddler ends Stage 10 immediately!',
        ),
      };
    }
    return null;
  }

  private updatePeddlerApproachCue(realDt: number): void {
    if (this.peddlerCueTimer > 0) {
      this.peddlerCueTimer = Math.max(0, this.peddlerCueTimer - realDt);
    }
    if (
      this.phase !== 'playing' ||
      this.levelClearPending ||
      this.startCountdownTimer > 0 ||
      this.onWall ||
      this.currentLevelConfig.isTutorial ||
      this.currentLevelConfig.patrolCount <= 0
    ) {
      return;
    }
    const spec = this.getPeddlerCueSpec();
    if (!spec) return;
    let seenList: string[] = [];
    try {
      const raw = window.localStorage.getItem('fishy_hajimi_seen_rule_demos_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) seenList = parsed.filter((x): x is string => typeof x === 'string');
      }
    } catch {
      /* 忽略本地存储读取异常 */
    }
    if (seenList.includes(spec.key)) return;

    for (const p of this.patrols) {
      if (!p.active) continue;
      const gap = this.catZ - p.z;
      if (gap >= 6.5 && gap <= 16.5) {
        seenList.push(spec.key);
        try {
          window.localStorage.setItem('fishy_hajimi_seen_rule_demos_v1', JSON.stringify(seenList));
        } catch {
          /* 忽略本地存储写入异常 */
        }
        p.cueWarned = true;
        p.rig.alertMark.visible = true;
        this.peddlerCueTimer = 1.05;
        this.audio.playGuideCue();
        this.emitToast(spec.text, 'warn', true);
        break;
      }
    }
  }

  /** 第 5 关与第 10 关中段触发「集市黄金鱼潮」高光事件 */
  private updateGoldenFishRush(realDt: number): void {
    if (this.goldenRushTimer > 0) {
      this.goldenRushTimer = Math.max(0, this.goldenRushTimer - realDt);
    }
    const lv = this.currentLevelConfig.level;
    if (
      this.goldenRushTriggered ||
      this.isEndlessMode() ||
      (lv !== 5 && lv !== 10) ||
      this.phase !== 'playing' ||
      this.levelClearPending ||
      this.loot.bankedFish < Math.ceil(this.currentLevelConfig.targetFish * 0.5)
    ) {
      return;
    }
    this.goldenRushTriggered = true;
    this.goldenRushTimer = 14;
    const candidates = this.stalls
      .filter((s) => s.kind === 'fish' && s.intact && !s.isGoldenFish && this.catZ - s.z > 8)
      .sort((a, b) => (this.catZ - a.z) - (this.catZ - b.z));
    for (let i = 0; i < candidates.length && i < 2; i++) {
      const s = candidates[i];
      s.isGoldenFish = true;
      s.stallRig.setGoldenFish(true);
      s.stallRig.stolenFish.scale.setScalar(1.88);
      const sign = s.side === 'left' ? -1 : 1;
      s.stallRig.stolenFish.position.set(s.stallRig.basinOriginX - sign * 0.42, 1.48, 0.53);
      s.stallRig.stolenFish.rotation.y = sign * 1.2;
    }
    this.audio.playBigHaul();
    this.emitToast(
      L('集市黄金鱼潮！前方刷出双倍大金鱼摊！', 'Golden Fish Rush! Double-value golden fish stalls ahead!'),
      'score',
    );
  }

  /** 开局 3-2-1 倒计时期间的蓄力起跑动作（压低身子、抖耳、摆尾，随时冲刺） */
  private animateCatStartReady(dt: number): void {
    this.updateSquashSpring(dt);
    this.updateBlink(dt);
    const pulse = Math.sin(this.idleTime * 12);
    this.cat.bodyGroup.position.y = this.cat.isGlbBacked ? 0 : Math.max(0, pulse * 0.03);
    this.cat.bodyGroup.rotation.x = 0.08 + pulse * 0.025;
    this.cat.headGroup.rotation.x = -0.06;
    this.cat.headGroup.rotation.y = Math.sin(this.idleTime * 4.5) * 0.1;
    this.earFlop = Math.sin(this.idleTime * 11) * 0.09;
    for (const ear of this.cat.ears) {
      ear.rotation.x = 0.16 + this.earFlop;
    }
    for (let i = 0; i < this.cat.tailSegments.length; i++) {
      this.cat.tailSegments[i].rotation.y = Math.sin(this.idleTime * 9 - i * 0.7) * 0.42;
    }
    this.cat.updateGlbAnimation?.({
      dt,
      mode: 'idle',
      speed: 0,
      airborne: false,
      reducedMotion: this.reducedMotion,
      headYaw: this.cat.headGroup.rotation.y,
      headPitch: this.cat.headGroup.rotation.x,
      headRoll: 0,
      earBack: 0.16,
      earFlop: this.earFlop,
      snakeMorph: 0,
      lightningLevel: 0,
      catZ: this.catZ,
      weaveAmp: 0,
    });
    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    if (this.electrocuted) {
      this.cat.root.rotation.y =
        (this.electrocuteSide === 'left' ? 1 : -1) * 0.56 + Math.sin(this.electrocuteShockPhase * 92) * 0.12;
    } else if (this.titleYawBlend > 0) {
      this.titleYawBlend = Math.max(0, this.titleYawBlend - dt / 0.28);
      this.cat.root.rotation.y = -2.42 * (this.titleYawBlend * this.titleYawBlend);
    } else if (this.cat.root.rotation.y !== 0) {
      this.cat.root.rotation.y = 0;
    }
  }

  /** 第一摊教靠边；到手后示范上墙或连偷；上墙后进入慢动作与到线定格教学；第 6/8 关首次跨街滑绳/越床单定格引导。 */
  private updateTutorialGuide(realDt: number): void {
    let step: GuideStep = 'none';
    let dir: DirectionKey | null = null;
    let wallKey: WallKey | null = null;
    let wallSpecial: GuidePromptState['wallSpecial'] = null;
    let holdProgress = 0;
    let waitingForInput = false;
    let highlightTarget: GuidePromptState['highlightTarget'] = null;
    let scale = 1;
    let message = '';
    let isOneShotRopeGuide = false;
    if (this.currentLevelConfig.isTutorial && !this.stunned && !this.electrocuted && !this.pendingElectrocuteSide) {
      if (this.onWall && this.wallRun) {
        this.choiceRemaining = 0;
        const note = this.wallRun.notes[this.wallRun.cursor] ?? null;
        if (note) {
          step = 'wall_beat';
          wallKey = note.key;
          wallSpecial = note.special === 'cross' || note.special === 'rope_up' ? note.special : null;
          holdProgress = this.wallRun.ropeHoldProgress;
          waitingForInput = this.wallRun.waitingForKey;
          scale = waitingForInput ? 0 : (this.transitionActive ? 0.65 : WALL_TUTORIAL_TIME_SCALE);
          highlightTarget = wallKeyToAction(note.key);
          const arrowText =
            note.key === 'left' ? '←' : note.key === 'right' ? '→' : note.key === 'up' ? '↑' : '↓';
          message = waitingForInput
            ? note.key === 'up'
              ? L(`已暂停，按 ${arrowText} 跳过横栏`, `Paused: tap ${arrowText} to jump`)
              : note.key === 'down'
                ? L(`已暂停，按 ${arrowText} 下墙送鱼`, `Paused: tap ${arrowText} to bank fish`)
                : L(`已暂停，按 ${arrowText} 躲避节奏`, `Paused: tap ${arrowText}`)
            : L(`慢动作，准备按 ${arrowText}`, `Slow-mo: get ready for ${arrowText}`);
        }
      } else if (this.fishStolen === 0) {
        let nearest = Infinity;
        let nearestStall: StallEntity | null = null;
        for (const stall of this.stalls) {
          const gap = this.catZ - stall.z;
          if (stall.kind !== 'fish' || !stall.intact || gap < -1 || gap > 18 || gap >= nearest) continue;
          nearest = gap;
          dir = stall.side;
          nearestStall = stall;
        }
        if (dir && nearestStall) {
          const inZ = this.catZ <= nearestStall.z + 3.1 && this.catZ >= nearestStall.z - 1.15;
          const inSide = nearestStall.side === 'left' ? this.catX < -2.35 : this.catX > 2.35;
          if (inZ && inSide && !this.transitionActive && this.tableLeapStage === 'none') {
            step = 'steer_to_fish';
            highlightTarget = 'hopTable';
            waitingForInput = true;
            scale = 0.22;
            message = L('按 Space / 点「跳摊」跳上鱼摊偷鱼', 'Press Space / Hop to steal fish');
          } else {
            step = 'steer_to_fish';
            highlightTarget = 'move';
            scale = Math.abs(this.catX) > 2.35 ? 0.86 : nearest < 7 ? 0.30 : 0.7;
            message =
              dir === 'left'
                ? L('自动前跑中 · 靠左靠近菱形鱼牌后按 Space 跳摊', 'Auto-running! Steer left to fish sign, then press Space')
                : L('自动前跑中 · 靠右靠近菱形鱼牌后按 Space 跳摊', 'Auto-running! Steer right to fish sign, then press Space');
          }
        }
      } else if (
        this.fishStolen >= 1 &&
        this.loot.bankedFish < this.currentLevelConfig.targetFish &&
        this.tableLeapStage === 'none' &&
        !this.transitionActive &&
        this.wallDropGuideCooldown <= 0
      ) {
        this.choiceRemaining = Math.max(0, this.choiceRemaining - realDt);
        step = 'chain_choice';
        highlightTarget = 'jumpWall';
        const fullMouth = this.loot.count >= this.stealCapacity;
        if (!fullMouth) {
          let nearest = Infinity;
          for (const stall of this.stalls) {
            const gap = this.catZ - stall.z;
            if (stall.kind === 'fish' && stall.intact && gap >= 0 && gap < nearest) {
              nearest = gap;
              dir = stall.side;
            }
          }
        }
        scale = this.choiceRemaining > 0 ? 0.45 : 0.78;
        message = fullMouth
          ? L('嘴里叼满啦！按 W / ↑ 跳上围墙送鱼', 'Mouth full! Press W / ↑ to climb the wall & bank')
          : L('按 W / ↑ 跳上围墙送鱼，也可顺路再偷一摊', 'Press W / ↑ to climb the wall & bank, or snatch one more');
      }
    } else if (
      this.onWall &&
      this.wallRun &&
      this.wallRun.guidePauseKind !== 'none' &&
      !this.stunned &&
      !this.electrocuted &&
      !this.pendingElectrocuteSide
    ) {
      this.choiceRemaining = 0;
      const run = this.wallRun;
      const note = run.notes[run.cursor] ?? null;
      isOneShotRopeGuide = true;
      step = 'wall_beat';
      waitingForInput = true;
      scale = 0;
      holdProgress = run.ropeHoldProgress;
      if (run.guidePauseKind === 'rope_hold') {
        wallKey = note?.key ?? (run.ropeToSide === 'right' ? 'right' : 'left');
        wallSpecial = 'cross';
        highlightTarget = wallKeyToAction(wallKey);
        const arrowText = wallKey === 'left' ? '←' : '→';
        message = L(`按住 ${arrowText} 不放滑到对侧`, `Hold ${arrowText} to slide across`);
      } else {
        wallKey = 'up';
        wallSpecial = 'rope_up';
        highlightTarget = 'wallUp';
        message = L('松开方向键，点 1 下 ↑ 飞越床单', 'Release arrow and tap ↑ over the sheet');
      }
    } else if (this.onWall) {
      this.choiceRemaining = 0;
    }
    this.guideTimeScale = scale;
    const totalSteps = isOneShotRopeGuide ? 1 : 3;
    const stepIndex =
      step === 'steer_to_fish' ? 1 : step === 'chain_choice' ? 2 : step === 'wall_beat' ? (isOneShotRopeGuide ? 1 : 3) : 0;
    const slowMo = scale < 0.8;
    if (
      this.guideState.step === step &&
      this.guideState.stepIndex === stepIndex &&
      this.guideState.totalSteps === totalSteps &&
      this.guideState.steerDir === dir &&
      this.guideState.wallKey === wallKey &&
      this.guideState.wallSpecial === wallSpecial &&
      this.guideState.holdProgress === holdProgress &&
      this.guideState.waitingForInput === waitingForInput &&
      this.guideState.slowMo === slowMo &&
      this.guideState.highlightTarget === highlightTarget &&
      this.guideState.message === message
    ) {
      return;
    }
    const stepChanged = this.guideState.step !== step || this.guideState.wallSpecial !== wallSpecial;
    this.guideState = {
      active: step !== 'none',
      step,
      stepIndex,
      totalSteps,
      steerDir: dir,
      wallKey,
      wallSpecial,
      holdProgress,
      slowMo,
      waitingForInput,
      message,
      highlightTarget,
    };
    if (step !== 'none' && stepChanged) this.audio.playGuideCue();
    this.syncControlsForState();
    this.hudDirty = true;
  }

  private advanceCatTransition(dt: number): void {
    this.transitionTimer += dt;
    const t = clamp(this.transitionTimer / this.transitionDuration, 0, 1);
    const ease = 1 - (1 - t) * (1 - t);
    this.catX = THREE.MathUtils.lerp(this.transStartX, this.transEndX, ease);
    this.catY =
      THREE.MathUtils.lerp(this.transStartY, this.transEndY, ease) +
      Math.sin(t * Math.PI) * this.transArcHeight;
    const dirSign = Math.sign(this.transEndX - this.transStartX);
    this.catYaw = THREE.MathUtils.lerp(this.catYaw, -dirSign * 0.25, Math.min(1, dt * 12));
    this.catRoll = THREE.MathUtils.lerp(this.catRoll, -dirSign * 0.16, Math.min(1, dt * 12));

    if (this.pendingElectrocuteSide && t >= 0.72) {
      this.triggerWallElectrocution(this.pendingElectrocuteSide);
      return;
    }

    if (t >= 1) {
      this.catX = this.transEndX;
      this.catY = this.transEndY;
      if (this.tableLeapStage === 'up' && this.tableLeapStall) {
        this.onCatLanded('table');
        this.completeTableFishSnatch(this.tableLeapStall);
      } else {
        this.transitionActive = false;
        this.tableLeapStage = 'none';
        this.tableLeapStall = null;
        this.syncControlsForState();
        this.onCatLanded(this.onWall ? 'wall' : this.stunned ? 'stun' : 'ground');
        if (!this.onWall && this.pendingElectrifyWallSide !== 'none' && this.pendingElectrifyDelay < 0) {
          this.pendingElectrifyDelay = CatGoingOutGame.WALL_ELECTRIFY_AFTER_LAND_SEC;
        }
      }
    }
  }

  private updatePlaying(dt: number, realDt = dt): void {
    // 1. 速度与按速驱动的防盗网闪电加速状态更新（无限模式随时间持续提速）
    const { groundTarget, maxWallCap, endlessBonus } = this.getDynamicSpeedProfile();
    this.endlessSpeedBonus = endlessBonus;
    if (this.isEndlessMode()) {
      this.speedMultiplier = groundTarget / Math.max(1, this.currentLevelConfig.baseSpeed);
      if (this.speedMultiplier > this.peakSpeedMultiplier) {
        this.peakSpeedMultiplier = this.speedMultiplier;
      }
      const milestone = Math.floor((this.speedMultiplier - 1) / 0.25);
      if (milestone > this.lastSpeedMilestone && milestone >= 1) {
        this.lastSpeedMilestone = milestone;
        const multLabel = (1 + milestone * 0.25).toFixed(2);
        this.emitToast(
          L(
            `无限提速至 ${multLabel}x！稳住节奏继续偷鱼！`,
            `Speed ramped to ${multLabel}x! Keep snatching fish!`,
          ),
          'boost',
        );
      }
    } else {
      this.speedMultiplier = 1;
      this.peakSpeedMultiplier = 1;
    }

    if (this.electrocuted) {
      this.electrocuteTimer -= dt;
      this.electrocuteShockPhase += dt;
      this.wallTapRate = 0;
      this.speed = THREE.MathUtils.lerp(this.speed, 1.8, Math.min(1, dt * 10));
      const sign = this.electrocuteSide === 'left' ? -1 : 1;
      this.electrocuteSparkTimer -= dt;
      if (this.electrocuteSparkTimer <= 0) {
        this.electrocuteSparkTimer = 0.075;
        this.spawnBurst(
          sign * (WORLD_METRICS.WALL_CENTER_X - 0.35),
          WORLD_METRICS.WALL_TOP_Y + 0.55,
          this.catZ,
          'lightning',
          4,
        );
      }
      if (this.electrocuteTimer <= 0) {
        this.electrocuted = false;
        this.electrocuteTimer = 0;
        this.cat.setElectrocute?.(0, 0);
        this.cat.root.rotation.y = 0;

        this.stunned = true;
        this.runStunCount++;
        this.stunRemaining = this.config.stunDuration;
        this.speed = 1.6;

        this.transitionActive = true;
        this.transitionTimer = 0;
        this.transitionDuration = 0.34;
        this.transStartX = this.catX;
        this.transStartY = this.catY;
        this.transEndX = sign * 3.55;
        this.transEndY = 0;
        this.transArcHeight = 0.45;

        this.audio.playStun();
        this.audio.musicStun(this.config.stunDuration);
        this.shake.add(0.4);
        this.kickSquash(0.1, 4);
        this.spawnBurst(this.catX, this.catY + 0.45, this.catZ, 'star', 12);
        this.syncControlsForState();
        this.emitHud();
      }
    } else if (this.stunned) {
      this.stunRemaining -= dt;
      this.wallTapRate = 0;
      this.speed = THREE.MathUtils.lerp(this.speed, 1.4, Math.min(1, dt * 8));
      if (this.stunRemaining <= 0) {
        this.stunned = false;
        this.stunRemaining = 0;
        this.syncControlsForState();
      }
    } else if (this.onWall) {
      this.updateWallSpeed(realDt, groundTarget, maxWallCap);
    } else {
      this.wallTapRate = 0;
      this.speed = THREE.MathUtils.lerp(this.speed, groundTarget, Math.min(1, dt * 14));
    }

    // 2. 更新猫咪横向位置与跳跃/跳桌/围墙姿态
    if (this.transitionActive) {
      this.advanceCatTransition(dt);
    } else if (this.electrocuted) {
      const sign = this.electrocuteSide === 'left' ? -1 : 1;
      this.catX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.44) + Math.sin(this.electrocuteShockPhase * 120) * 0.05;
      this.catY = WORLD_METRICS.WALL_TOP_Y + 0.34 + Math.cos(this.electrocuteShockPhase * 145) * 0.05;
      this.catYaw = 0;
      this.catRoll = Math.sin(this.electrocuteShockPhase * 92) * 0.14;
    } else if (this.onWall) {
      const run = this.wallRun;
      if (run?.clotheslineItem?.active) {
        if (run.ropeCrossing) {
          const fromX = (run.ropeFromSide === 'left' ? -1 : 1) * (WORLD_METRICS.WALL_CENTER_X - 0.18);
          const toX = (run.ropeToSide === 'left' ? -1 : 1) * (WORLD_METRICS.WALL_CENTER_X - 0.18);
          let u = 0;
          let extraHop = 0;
          let vaultDone = false;
          if (run.ropePhase === 'holding') {
            u = run.clotheslineWithObstacle
              ? clamp(run.ropeHoldProgress * 0.44, 0, 0.44)
              : clamp(run.ropeHoldProgress, 0, 1);
          } else if (run.ropePhase === 'await_jump') {
            const approach = clamp((run.time - run.ropeHoldEndTime) / 0.16, 0, 1);
            u = 0.44 + approach * 0.05;
            extraHop = Math.sin(approach * Math.PI) * 0.08;
          } else if (run.ropePhase === 'vaulting') {
            const vSpan = Math.max(0.24, run.ropeVaultEndTime - run.ropeVaultStartTime);
            const v = clamp((run.time - run.ropeVaultStartTime) / vSpan, 0, 1);
            u = 0.49 + v * 0.51;
            extraHop = Math.sin(v * Math.PI) * 1.65;
            vaultDone = v >= 1;
          }
          const smoothU = u * u * (3 - 2 * u);
          const desiredX = THREE.MathUtils.lerp(fromX, toX, smoothU);
          const vx = (desiredX - this.catX) / Math.max(dt, 0.008);
          this.catX = desiredX;
          const ropeY =
            STAGE_MECHANIC_TUNING.CLOTHESLINE_Y -
            4 * STAGE_MECHANIC_TUNING.CLOTHESLINE_SAG * smoothU * (1 - smoothU);
          this.catY = ropeY + extraHop;
          this.catYaw = THREE.MathUtils.lerp(this.catYaw, clamp(-vx * 0.045, -0.45, 0.45), Math.min(1, dt * 14));
          this.catRoll = THREE.MathUtils.lerp(this.catRoll, clamp(-vx * 0.035, -0.32, 0.32), Math.min(1, dt * 14));
          run.clotheslineItem.z = this.catZ;
          run.clotheslineItem.rig.root.position.z = this.catZ;

          if (vaultDone) {
            this.completeClotheslineCross();
          }
        } else if (!run.ropeCrossed && run.ropePhase === 'none' && run.notes[2]) {
          run.clotheslineItem.rig.root.position.z = run.clotheslineItem.z;
        }
      }
      if (!run?.ropeCrossing) {
        const sign = this.wallSide === 'left' ? -1 : 1;
        // 锁定在围墙内侧宽敞青瓦跑道中线 (±6.40m)，彻底远离外侧 ±6.92m 防盗铁刺与矮于墙顶的路灯
        const wallTrackCenter = sign * (WORLD_METRICS.WALL_CENTER_X - 0.18);
        const snakeFollow = 12 + this.lightningLevel * 12;
        this.snakeOffset = THREE.MathUtils.lerp(
          this.snakeOffset,
          this.snakeTargetOffset,
          Math.min(1, dt * snakeFollow),
        );
        const centerLock = THREE.MathUtils.smoothstep(this.snakeMorph, 0.05, 0.45);
        const desiredX = wallTrackCenter + this.snakeOffset * (1 - centerLock);
        const vx = (desiredX - this.catX) / Math.max(dt, 0.008);
        this.catX = desiredX;
        const height = this.currentWallJumpHeight(this.wallRun);
        this.catY = WORLD_METRICS.WALL_TOP_Y + height;
        this.catYaw = THREE.MathUtils.lerp(this.catYaw, clamp(-vx * 0.055, -0.48, 0.48), Math.min(1, dt * 15));
        this.catRoll = THREE.MathUtils.lerp(this.catRoll, clamp(-vx * 0.04, -0.34, 0.34), Math.min(1, dt * 15));
        if (height <= 0.08 && !this.transitionActive && this.speed > 4) {
          this.wallDustTimer -= dt;
          if (this.wallDustTimer <= 0) {
            this.wallDustTimer = 0.16;
            this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.05, this.catZ + 0.32, 'dust', 2, {
              speedScale: 0.45,
              sizeScale: 0.42,
            });
          }
        }
      }
    } else {
      const moveDir = this.stunned || this.electrocuted || this.pendingElectrocuteSide ? 0 : this.input.horizontal('move');
      // 慢动作等玩家靠拢鱼摊时仍用 realDt 驱动横向挪动，手感顺滑不粘手；无限模式高速时同步增强横向响应
      const lateralDt = this.guideState.active && !this.onWall ? realDt : dt;
      const perk = getCatDefinition(this.activeCatId).perk;
      const lateralScale = this.isEndlessMode()
        ? 1 + Math.min(0.65, (this.speedMultiplier - 1) * 0.42)
        : 1;
      const nextX = clamp(
        this.catX + moveDir * this.config.lateralSpeed * lateralScale * perk.laneSpeedMul * lateralDt,
        -WORLD_METRICS.GROUND_BOUND_X,
        WORLD_METRICS.GROUND_BOUND_X,
      );

      this.catX = nextX;
      this.catY = 0;
      const targetYaw = this.stunned ? Math.sin(this.idleTime * 16) * 0.45 : -moveDir * 0.24;
      const targetRoll = this.stunned ? Math.cos(this.idleTime * 14) * 0.28 : -moveDir * 0.12;
      this.catYaw = THREE.MathUtils.lerp(this.catYaw, targetYaw, Math.min(1, dt * 12));
      this.catRoll = THREE.MathUtils.lerp(this.catRoll, targetRoll, Math.min(1, dt * 12));
    }

    // 低关卡保留持续推挡；芋圆重装大团子全程无视推挡并直接撞飞挑担阿姨；猫薄荷狂奔期间直接无伤撞飞。
    const blockingPatrol = this.updatePatrolPassersby(dt);
    const activePerk = getCatDefinition(this.activeCatId).perk;
    const pushOnly = !this.isEndlessMode() && this.currentLevelConfig.level <= 3 && !activePerk.ramPeddler;
    const previousContact = this.patrolContact;
    this.patrolContact = blockingPatrol;
    if (blockingPatrol && this.catnipState.frenzyTimer > 0 && !this.onWall) {
      this.pushedByPasserby = false;
      this.knockPatrolInFrenzy(blockingPatrol);
    } else {
      this.pushedByPasserby = Boolean(blockingPatrol && pushOnly);
      if (blockingPatrol && pushOnly) {
        const pushScale = getCatDefinition(this.activeCatId).perk.peddlerPushMul;
        this.catZ = Math.max(this.catZ, blockingPatrol.z + 1.04);
        this.cameraAnchorZ -= 3.9 * pushScale * dt;
        if (previousContact !== blockingPatrol) {
          blockingPatrol.bump = 0.001;
          const dx = blockingPatrol.x - this.catX;
          const dir: DamageDirection = Math.abs(dx) > 0.65 ? (dx < 0 ? 'left' : 'right') : 'top';
          this.callbacks.onDamageFeedback?.(dir, false);
          this.audio.playBumpPasserby(this.panFromWorldX(blockingPatrol.x));
          this.spawnBurst(this.catX, 0.7, this.catZ - 0.3, 'star', 5);
          if (this.passerbyToastCooldown <= 0) {
            this.passerbyToastCooldown = 2.2;
            this.emitToast(L('被挑担阿姨挡住了！左右绕开或上墙！', 'The peddler is pushing you back! Dodge or climb!'), 'warn');
          }
        }
      } else if (blockingPatrol && previousContact !== blockingPatrol && !this.stunned && !this.electrocuted) {
        this.triggerPatrolBump(blockingPatrol);
        if (this.phase !== 'playing') return;
      }
    }

    // 4. 沿 -Z 推进猫咪位置与镜头滚动基准
    if (this.onWall && this.wallRun && !this.electrocuted) {
      // 前 4 拍确定性对齐静态横栏；越过全部障碍进入最后加速阶段后平稳叠加 0.38x 冲刺距离冲向下墙
      const run = this.wallRun;
      if (this.isWallTailSprintActive()) {
        run.extraSprintZ += run.wallCruiseSpeed * 0.38 * dt;
      }
      // 从起跳起连续推进，逐帧吸收音频输出延迟，避免落到墙头时突然倒退。
      // 判拍仍直接读取 run.time。教学慢放和等键停顿按谱面逐帧走。
      const beatTime = Math.max(0, run.time);
      const travel = run.tutorialMode || run.guidePauseKind !== 'none'
        ? beatTime
        : THREE.MathUtils.damp(run.travelTime + realDt, beatTime, 18, realDt);
      run.travelTime = Math.max(run.travelTime, travel);
      const targetZ = run.wallStartZ - run.wallCruiseSpeed * run.travelTime - run.extraSprintZ;
      const wallDz = this.catZ - targetZ;
      this.catZ = targetZ;
      this.distance += wallDz;
      if (this.catZ < this.cameraAnchorZ) {
        this.cameraAnchorZ = this.catZ;
      } else if (this.catZ > this.cameraAnchorZ) {
        this.cameraAnchorZ = THREE.MathUtils.lerp(this.cameraAnchorZ, this.catZ, Math.min(1, dt * 10));
      }
    } else {
      const dz = this.speed * dt;
      if (!this.pushedByPasserby) {
        this.catZ -= dz;
        this.distance += dz;
        if (this.catZ < this.cameraAnchorZ) {
          this.cameraAnchorZ = this.catZ;
        } else if (this.catZ > this.cameraAnchorZ) {
          const lag = this.catZ - this.cameraAnchorZ;
          const catchUp = Math.min(lag, (this.onWall ? 13 : 8.5) * dt);
          this.catZ -= catchUp;
          this.distance += catchUp;
          this.cameraAnchorZ -= dz * 0.65;
          if (this.catZ < this.cameraAnchorZ) this.cameraAnchorZ = this.catZ;
        }
      }
    }
    this.pushBackOffset = Math.max(0, this.catZ - this.cameraAnchorZ);
    if (this.pushedByPasserby && this.pushBackOffset >= 11.2) {
      this.triggerCaught(L('被挑担阿姨推出了画面！', 'The peddler pushed you off screen!'), 'pushed');
      return;
    }

    // 5. 更新猫咪蛇形变形、变白闪电光效与奔跑动画（地面猫薄荷享受与墙头终极加速一致闪电特效）
    const catnipGroundFrenzy = !this.onWall && this.catnipState.frenzyTimer > 0 && !this.stunned;
    const wallFinalAccel = this.isWallFinalAccelActive();
    const targetLightning = catnipGroundFrenzy
      ? 1
      : wallFinalAccel
        ? 1
        : this.onWall && this.wallBoost && !this.stunned
          ? clamp(
              Math.max(
                (this.speed - (groundTarget + 2.2)) / Math.max(7, maxWallCap - (groundTarget + 2.2)),
                clamp((this.wallTapRate - 2.0) / 5.5, 0, 1) * 0.94,
                this.wallCombo >= 2 ? 0.56 : 0.34,
              ),
              0,
              1,
            )
          : 0;
    this.lightningLevel = THREE.MathUtils.lerp(
      this.lightningLevel,
      targetLightning,
      Math.min(1, dt * (targetLightning > this.lightningLevel ? (wallFinalAccel ? 12 : 8.5) : 12.5)),
    );
    if (targetLightning === 0 && this.lightningLevel < 0.02) {
      this.lightningLevel = 0;
    }
    this.updateLightningTier(dt);
    this.animateCatRunning(dt);

    // 高速闪电冲刺时持续迸发白蓝电火花；地面奔跑时脚下轻扬暖沙尘点
    if ((this.onWall || catnipGroundFrenzy) && this.lightningLevel > 0.35 && !this.stunned) {
      this.lightningSparkTimer -= dt;
      if (this.lightningSparkTimer <= 0) {
        this.lightningSparkTimer = THREE.MathUtils.lerp(0.11, 0.035, this.lightningLevel);
        this.spawnBurst(
          this.catX + (Math.random() - 0.5) * 0.35,
          this.catY + 0.45,
          this.catZ + 0.55,
          'lightning',
          2,
          { sizeScale: 0.75 },
        );
        this.audio.playLightningSpark(this.lightningLevel);
      }
    } else if (!this.onWall && !this.transitionActive && !this.stunned && !this.electrocuted && this.speed > 6) {
      this.runDustTimer -= dt;
      if (this.runDustTimer <= 0) {
        this.runDustTimer = 0.16 + Math.random() * 0.08;
        this.spawnBurst(
          this.catX + (Math.random() - 0.5) * 0.32,
          0.07,
          this.catZ + 0.48,
          'dust',
          1,
          { speedScale: 0.42, sizeScale: 0.52 },
        );
      }
    }

    // 离墙落地后延迟 0.5s 再通电，避免空中就通电造成“被电下来”的视觉错觉
    if (this.pendingElectrifyWallSide !== 'none') {
      if (this.phase !== 'playing' || this.levelClearPending || this.onWall) {
        this.pendingElectrifyWallSide = 'none';
        this.pendingElectrifyDelay = -1;
      } else {
        if (this.pendingElectrifyDelay < 0 && !this.transitionActive && this.catY <= 0.05) {
          this.pendingElectrifyDelay = CatGoingOutGame.WALL_ELECTRIFY_AFTER_LAND_SEC;
        }
        if (this.pendingElectrifyDelay >= 0) {
          this.pendingElectrifyDelay -= realDt;
          if (this.pendingElectrifyDelay <= 0) {
            const side = this.pendingElectrifyWallSide;
            this.pendingElectrifyWallSide = 'none';
            this.pendingElectrifyDelay = -1;
            this.electrifyWallOnDepart(side);
          }
        }
      }
    }

    // 通电侧围墙栏杆头间歇迸发蓝色高压电火花
    if (this.electrifiedWallSide !== 'none' && this.phase === 'playing') {
      this.wallElectricSparkTimer -= dt;
      if (this.wallElectricSparkTimer <= 0) {
        this.wallElectricSparkTimer = 0.16 + Math.random() * 0.08;
        const eSign = this.electrifiedWallSide === 'left' ? -1 : 1;
        this.spawnBurst(
          eSign * (WORLD_METRICS.WALL_CENTER_X + 0.34),
          WORLD_METRICS.WALL_TOP_Y + WORLD_METRICS.WALL_BAR_HEIGHT + 0.04,
          this.catZ - 6 - Math.random() * 16,
          'lightning',
          2,
        );
      }
    }

    // 6. 循环复用街道段（含围墙正中防盗网）
    const segLen = WORLD_METRICS.SEGMENT_LENGTH;
    let frontMostZ = Infinity;
    for (const s of this.segments) {
      if (s.z < frontMostZ) frontMostZ = s.z;
    }
    for (const s of this.segments) {
      if (s.z - this.cameraAnchorZ > segLen * 1.15) {
        frontMostZ -= segLen;
        s.z = frontMostZ;
        s.group.position.z = s.z;
      }
    }

    // 7. 更新墙上谱面横栏检测与循环复用
    this.updateWallObstacles();

    // 8. 更新鱼摊跳桌偷鱼、鱼盆倾覆、商贩追击
    this.updateStallsAndChasers(dt);
    if (
      this.isEndlessMode() &&
      !this.onWall &&
      !this.transitionActive &&
      this.tableLeapStage === 'none' &&
      !this.roguelikePickPending &&
      !this.levelClearPending &&
      this.loot.bankedFish >= this.nextRoguelikeMilestoneFish
    ) {
      this.maybeTriggerRoguelikeMilestone();
    }

    // 9. 推进四大新机制与无限模式阶段事件
    this.updateStageMechanicsFrame(dt, realDt);
  }

  /** 直接消费预计算队列中的障碍物相对偏移，上墙首帧即全部焊死静止、永不漂移 */
  private placePrecomputedWallObstacles(plan: ResolvedWallPlan, wallStartZ: number): void {
    for (const item of plan.obstacles) {
      const obs = this.wallObstacles.find(o => !o.active) ?? this.wallObstacles.find(o => o.hit);
      if (!obs) continue;
      obs.side = item.side;
      obs.noteTick = item.noteTick;
      obs.noteTime = item.noteTime;
      obs.contactTime = item.contactTime;
      obs.z = wallStartZ - item.offsetZ;
      obs.mesh.position.set(
        (obs.side === 'left' ? -1 : 1) * (WORLD_METRICS.WALL_CENTER_X - 0.18),
        WORLD_METRICS.WALL_TOP_Y,
        obs.z,
      );
      obs.active = obs.mesh.visible = true;
      obs.locked = true;
      obs.cleared = false;
      obs.hit = false;
    }
  }

  private updateWallObstacles(): void {
    const run = this.wallRun;
    if (!run) return;
    const win = this.effectiveWallWindow();
    for (const obs of this.wallObstacles) {
      if (!obs.active) continue;
      if (obs.z - this.catZ > 14) {
        obs.active = obs.mesh.visible = false;
        continue;
      }
      if (obs.hit) continue;
      if (obs.cleared) {
        if (this.catZ <= obs.z - 0.6) {
          obs.hit = true;
        }
        continue;
      }
      // 未命中 ↑ 跳跃：由于 contactTime (noteTime + 0.42s) 严格晚于判定窗末尾 (<= 0.315s)，
      // 猫抵达栏杆前缘 (obs.z + 0.38) 时窗口必然已关闭，按真实离地高度直接弹飞，绝不穿模后再触发。
      if (
        run.time > obs.noteTime + win &&
        (this.catZ <= obs.z + 0.38 || run.time >= obs.contactTime)
      ) {
        obs.hit = true;
        if (this.currentWallJumpHeight(run) < 1.35) {
          if (this.consumeWallGraceShield(this.catX, this.catY + 0.4)) {
            obs.cleared = true;
            this.emitToast(L('飞檐身法轻巧踏栏而过，不断连！', 'Acrobat Grace vaulted cleanly over the barrier!'), 'boost');
            continue;
          }
          this.triggerWallObstacleHit();
          return;
        }
      }
    }
  }

  private updateStallSpill(stall: StallEntity, dt: number): void {
    const rig = stall.stallRig;
    const inward = stall.side === 'left' ? 1 : -1;
    if (stall.frenzyFlipped) {
      stall.frenzyFlipTime += dt;
      const fp = clamp(stall.frenzyFlipTime / 0.58, 0, 1);
      const fe = 1 - (1 - fp) * (1 - fp);
      const baseX = stall.side === 'left' ? -WORLD_METRICS.STALL_CENTER_X : WORLD_METRICS.STALL_CENTER_X;
      rig.root.position.set(
        baseX + stall.frenzyFlipDir * fe * 3.85,
        Math.sin(fp * Math.PI) * 2.55,
        stall.z + fe * 0.9,
      );
      rig.root.rotation.set(fe * 1.35, stall.frenzyFlipDir * fe * 0.95, -stall.frenzyFlipDir * fe * 2.25);
    }
    if (!stall.spillActive) return;
    stall.spillTime += dt;
    const dur = 0.44;
    const p = clamp(stall.spillTime / dur, 0, 1);
    const ease = 1 - (1 - p) * (1 - p);

    // 木盆向路边倾覆翻落地面（带落地微弹跳）
    const bounce = p > 0.72 ? Math.sin(((p - 0.72) / 0.28) * Math.PI) * 0.14 : 0;
    const arcY = Math.sin(p * Math.PI) * 0.42;
    const bx = THREE.MathUtils.lerp(rig.basinOriginX, inward * 1.55, ease);
    const by = THREE.MathUtils.lerp(rig.basinOriginY, 0.24, ease * ease) + arcY + bounce;
    rig.basinGroup.position.set(bx, Math.max(0.22, by), ease * 0.24);
    rig.basinGroup.rotation.set(ease * 0.32, 0, -inward * ease * 2.08);

    // 鱼摊剩余鲜鱼落地后微颤；水果 / 蔬菜 / 面包落地滚停
    const flop =
      stall.kind === 'fish' && p >= 1
        ? Math.sin(stall.spillTime * 15) * 0.04 * Math.max(0, 1 - (stall.spillTime - dur) * 0.45)
        : 0;
    for (let i = 0; i < rig.spilledFish.length; i++) {
      const slot = rig.spilledFish[i];
      const fx = THREE.MathUtils.lerp(slot.restPos.x, slot.landOffsetX, ease);
      const fz = THREE.MathUtils.lerp(slot.restPos.z, slot.landOffsetZ, ease);
      const fy = THREE.MathUtils.lerp(slot.restPos.y, 0.14, ease * ease) + Math.sin(p * Math.PI) * (0.58 + i * 0.14);
      slot.mesh.position.set(fx, Math.max(0.13, fy) + Math.abs(flop), fz);
      slot.mesh.rotation.set(
        flop * 2.4,
        slot.restRotY + ease * (i === 0 ? -0.9 : 0.8),
        THREE.MathUtils.lerp(slot.restRotZ, inward * Math.PI * 0.5, ease),
      );
    }
  }

  private isVendorOffScreen(c: Chaser): boolean {
    if (c.z > this.camera.position.z + 7) return true;
    this.chaserBounds.center.set(c.x, 1.42, c.z);
    return !this.chaserFrustum.intersectsSphere(this.chaserBounds);
  }

  private resetChasers(): void {
    for (const shot of this.produceThrows) shot.mesh.removeFromParent();
    for (const c of this.chasers) {
      c.netWindupTimer = 0;
      c.netHazard = undefined;
      this.dropChaserView(c);
    }
    for (const net of this.netHazards) {
      net.active = false;
      net.triggered = false;
      net.ownerChaser = undefined;
      net.rig.root.visible = false;
    }
    this.chaserAtStall.clear();
    this.produceThrows.length = this.chasers.length = 0;
    this.activeChaserCount = this.chaserHitGrace = this.chaserHitFlashTimer = this.chaserMarkerTick = 0;
    this.hate = this.escapeProgress = 0;
    this.chaserVisuals?.dispose(); this.chaserVisuals = undefined;
    this.chaserMarkers.dispose();
  }

  private refreshChaserHate(): void {
    // 拿回货物后，只移除这名商贩的仇恨贡献。
    let threat = 0;
    for (const c of this.chasers) {
      if (c.mode !== 'settled') threat += this.config.hatePerFish * (c.kind === 'fish' ? 1 : 0.65) + c.anger * 18;
    }
    this.hate = Math.min(100, threat);
  }

  private provokeStall(stall: StallEntity): void {
    if (stall.vendorState === 'exhausted') return;
    const visuals = this.chaserVisuals ??= new ChaserVisuals(this.scene, this.mats,
      (geo, kind) => this.buildVendorRig(geo, 0, false, kind));
    const produce = stall.kind === 'fruit' || stall.kind === 'veggie';
    if (produce) {
      const kind = stall.kind === 'fruit' ? 'orange' : 'leaf';
      const exitSide = -(Math.sign(this.catX) || (stall.side === 'left' ? -1 : 1));
      const bossVulnerable = this.bossActive && this.bossState === 'pursuit';
      const bossPresent = this.bossActive && this.bossState !== 'inactive' && this.bossState !== 'finale_splash';

      let netTarget: Chaser | undefined;
      let netBest = Infinity;
      for (const c of this.chasers) {
        if (c.mode !== 'pursuit' || !(c.netWindupTimer && c.netWindupTimer > 0)) continue;
        const d2 = (c.x - this.catX) ** 2 + (c.z - this.catZ) ** 2;
        if (d2 < netBest) {
          netBest = d2;
          netTarget = c;
        }
      }
      let fallbackTarget: Chaser | undefined = netTarget;
      let fallbackBest = netBest;
      if (!fallbackTarget) {
        for (const c of this.chasers) {
          if (c.mode === 'settled' || (c.mode === 'alert' && (c.kind === 'fruit' || c.kind === 'veggie')) || c.z < this.catZ) continue;
          const d2 = (c.x - this.catX) ** 2 + (c.z - this.catZ) ** 2;
          if (d2 < fallbackBest) { fallbackBest = d2; fallbackTarget = c; }
        }
      }

      // 第 10 关在总管可受击或场上无普通追兵时向总管飞射直线微偏弹道果蔬；无敌放技能期若场上有普通追兵则优先转火普通追兵
      if (this.currentLevelConfig.isBossLevel && (bossVulnerable || (!fallbackTarget && bossPresent))) {
        const mesh = visuals.borrowProp(kind);
        const sx = stall.stallRig.root.position.x;
        const sz = stall.z;
        mesh.position.set(sx, 1.15, sz);
        this.scene.add(mesh);
        const dx = this.bossX - sx;
        const dz = this.bossZ - sz;
        const baseAngle = Math.atan2(dx, dz);
        const spread = (Math.random() - 0.5) * 0.42;
        const spd = 25;
        this.produceThrows.push({
          kind,
          targetBoss: true,
          mesh,
          x: sx,
          z: sz,
          age: 0,
          duration: clamp(Math.hypot(dx, dz) / spd + 0.35, 0.42, 1.15),
          exitSide,
          ballistic: true,
          vx: Math.sin(baseAngle + spread) * spd,
          vz: Math.cos(baseAngle + spread) * spd,
        });
      } else if (!netTarget && bossVulnerable) {
        const mesh = visuals.borrowProp(kind);
        mesh.position.set(stall.stallRig.root.position.x, 1.15, stall.z);
        this.scene.add(mesh);
        const bossDist = Math.hypot(this.bossX - mesh.position.x, this.bossZ - stall.z);
        this.produceThrows.push({
          kind,
          targetBoss: true,
          mesh,
          x: mesh.position.x,
          z: stall.z,
          age: 0,
          duration: clamp(bossDist / 30, 0.16, 0.42),
          exitSide,
        });
      } else if (fallbackTarget) {
        const mesh = visuals.borrowProp(kind);
        mesh.position.set(stall.stallRig.root.position.x, 1.15, stall.z);
        this.scene.add(mesh);
        this.produceThrows.push({
          kind,
          target: fallbackTarget,
          mesh,
          x: mesh.position.x,
          z: stall.z,
          age: 0,
          duration: clamp(Math.sqrt(fallbackBest) / 28, 0.18, 0.52),
          exitSide,
        });
      }
    }
    // 原地摊主直接转身，不在首偷帧新建蒙皮。只临时出借外观，不共享位置或逻辑。
    stall.vendorState = 'exhausted';
    const flank = stall.partner ? (stall.side === 'left' ? -0.72 : 0.72) : 0;
    this.alertVendor(stall, stall.kind, stall.animPhase, !produce, flank);
    if (stall.partner) this.alertVendor(stall.partner, 'fish', stall.animPhase + 1.7, true, -flank);
    this.refreshChaserHate();
    this.hudDirty = true;
  }

  private evictChaserAt(index: number): void {
    const victim = this.chasers[index];
    if (!victim) return;
    if (victim.netHazard) {
      victim.netHazard.active = false;
      victim.netHazard.ownerChaser = undefined;
      victim.netHazard.rig.root.visible = false;
      victim.netHazard = undefined;
    }
    victim.netWindupTimer = 0;
    if (victim.countedActive) {
      victim.countedActive = false;
      this.activeChaserCount = Math.max(0, this.activeChaserCount - 1);
    }
    for (let i = this.produceThrows.length - 1; i >= 0; i--) {
      const shot = this.produceThrows[i];
      if (shot.target !== victim) continue;
      if (this.chaserVisuals) this.chaserVisuals.releaseProp(shot.kind, shot.mesh);
      else shot.mesh.removeFromParent();
      this.produceThrows.splice(i, 1);
    }
    this.dropChaserView(victim);
    if (victim.visualHome) {
      this.chaserAtStall.delete(victim.visualHome);
      victim.visualHome = undefined;
    }
    this.chasers.splice(index, 1);
  }

  private trimEndlessChasersToCap(cap: number, protect: Chaser): void {
    const camLimitZ = this.camera.position.z + 7;
    while (true) {
      let activeOrPending = 0;
      let victimIdx = -1;
      let victimOffscreen = false;
      let victimZ = -Infinity;
      let victimAge = -Infinity;
      for (let i = 0; i < this.chasers.length; i++) {
        const c = this.chasers[i];
        if (c.mode === 'settled') continue;
        activeOrPending++;
        if (c === protect) continue;
        const offscreen = !c.view || c.z > camLimitZ;
        const take =
          victimIdx < 0 ||
          (offscreen !== victimOffscreen
            ? offscreen
            : Math.abs(c.z - victimZ) >= 0.5
              ? c.z > victimZ
              : c.age > victimAge);
        if (take) {
          victimIdx = i;
          victimOffscreen = offscreen;
          victimZ = c.z;
          victimAge = c.age;
        }
      }
      if (activeOrPending <= cap || victimIdx < 0) break;
      this.evictChaserAt(victimIdx);
    }
  }

  private alertVendor(
    post: VendorPost,
    kind: StallKind,
    phase: number,
    immediate: boolean,
    flank: number,
    outrage = false,
  ): void {
    const charmSec = (post as StallEntity).charmedCooldown ? (getCatDefinition(this.activeCatId).perk.charmDazeSec ?? 0) : 0;
    const rig = post.vendorRig, { x, z } = rig.root.position;
    const c: Chaser = { kind, mode: 'alert', outrage, x, z, yaw: rig.root.rotation.y, age: 0, modeTime: 0,
      phase, swatPhase: Math.random() * 0.35, swatStrike: 0, flank, steam: 0.45, anger: 0, exitSide: 0, countedActive: immediate, visualHome: post, view: { kind, rig },
      charmDazeTimer: charmSec > 0 ? charmSec : undefined };
    this.chaserAtStall.set(post, c); this.chasers.push(c);
    if (immediate) this.activeChaserCount++;
    if (this.isEndlessMode()) {
      this.trimEndlessChasersToCap(CatGoingOutGame.MAX_ENDLESS_ACTIVE_CHASERS, c);
    }
  }

  /** 嘴满引发民愤：不掀翻摊位货盘，直接让范围内静止商贩暴怒冲出主动攻击。 */
  private provokeStallByOutrage(stall: StallEntity): void {
    if (stall.vendorState === 'exhausted') return;
    this.chaserVisuals ??= new ChaserVisuals(this.scene, this.mats,
      (geo, kind) => this.buildVendorRig(geo, 0, false, kind));
    stall.vendorState = 'exhausted';
    const flank = stall.partner
      ? (stall.side === 'left' ? -0.72 : 0.72)
      : (stall.side === 'left' ? -0.35 : 0.35);
    this.alertVendor(stall, stall.kind, stall.animPhase, true, flank, true);
    if (stall.partner) this.alertVendor(stall.partner, 'fish', stall.animPhase + 1.7, true, -flank, true);
    this.spawnBurst(stall.vendorX, 2.35, stall.vendorZ, 'steam', 4, { jitter: 0.25 });
    if (this.outrageAlertSfxCooldown <= 0) {
      this.outrageAlertSfxCooldown = 0.35;
      this.audio.playVendorAlert(
        this.panFromWorldX(stall.vendorX),
        this.distanceFromCat(stall.vendorX, stall.vendorZ),
      );
      if (!this.currentLevelConfig.isTutorial) {
        this.callbacks.onAudioVisualCue?.('whistle', this.resolveAudioCueSide(stall.vendorX, stall.vendorZ));
      }
    }
    this.refreshChaserHate();
    this.hudDirty = true;
  }

  /** 检测嘴满民愤是否激活，并对进入 `outrageAggroRadius` 内的静止商贩立即拉起仇恨；上墙立刻停吸。 */
  private updateOutrageAggro(): void {
    const active = this.isOutrageActive() && !this.electrocuted;
    if (!active) {
      this.wasOutrageActive = false;
      return;
    }
    if (!this.wasOutrageActive) {
      this.wasOutrageActive = true;
      this.outrageCount += 1;
      this.shake.add(0.18);
      this.spawnBurst(this.catX, 0.25, this.catZ, 'steam', 8, { ring: true });
      const nearestOutrage = this.chasers.find((ch) => ch.mode !== 'settled' && !this.isVendorOffScreen(ch));
      if (nearestOutrage) {
        this.vendorBarks.trigger('outrage_chase', nearestOutrage.x, 0, nearestOutrage.z);
      }
      if (this.outrageAlertSfxCooldown <= 0) {
        this.outrageAlertSfxCooldown = 0.35;
        this.audio.playVendorAlert();
      }
      if (this.outrageToastCooldown <= 0) {
        this.outrageToastCooldown = 4.0;
        this.stealLimitToastCooldown = Math.max(this.stealLimitToastCooldown, 2.5);
        this.emitToast(
          L(
            '嘴里叼满引起 10m 民愤！附近商贩全都在冲过来，快上墙躲避！',
            'Mouth full — 10m outrage! Nearby vendors are charging, climb the wall!',
          ),
          'danger',
        );
      }
      this.hudDirty = true;
    }

    const radius = this.outrageAggroRadius;
    for (const stall of this.stalls) {
      if (stall.vendorState !== 'idle') continue;
      let dist = Math.hypot(stall.vendorX - this.catX, stall.vendorZ - this.catZ);
      if (stall.partner) {
        const pPos = stall.partner.vendorRig.root.position;
        dist = Math.min(dist, Math.hypot(pPos.x - this.catX, pPos.z - this.catZ));
      }
      if (dist <= radius) {
        this.provokeStallByOutrage(stall);
      }
    }
  }

  /** 总管释放任何技能（蓄力前摇 windup + 招式释放 strike）期间全程处于技能霸体状态，不被攻击/控制打断，但完整下墙存鱼仍可扣血 */
  private isBossSkillSuperArmor(): boolean {
    return this.bossActive && isBossSkillSuperArmorState(this.bossState);
  }

  /** 取消总管当前前摇中的技能预警与飞行网 */
  private clearActiveBossTelegraphs(): void {
    for (const net of this.netHazards) {
      if (net.active && net.ownerIsBoss && net.state === 'windup') {
        net.active = false;
        net.rig.root.visible = false;
        net.rig.flyingNet.visible = false;
        for (const d of net.rig.arcDots) d.visible = false;
      }
    }
    this.bossChargeLaneRig.root.visible = false;
    this.bossShockwaveRig.chargeAura.visible = false;
    this.bossShockwaveRig.wallWarnLeft.visible = false;
    this.bossShockwaveRig.wallWarnRight.visible = false;
  }

  /** 自动滚橙炮能力卡：每次偷到鱼立即朝身后最近追兵或总管甩出高能滚橙 */
  private launchAutoOrangeCounter(originX: number, originZ: number): void {
    const visuals = this.chaserVisuals ??= new ChaserVisuals(this.scene, this.mats,
      (geo, kind) => this.buildVendorRig(geo, 0, false, kind));
    const exitSide = -(Math.sign(this.catX) || 1);
    const bossTargetable = this.bossActive && this.bossState === 'pursuit';
    let target: Chaser | undefined;
    let best = Infinity;
    for (const c of this.chasers) {
      if (c.mode === 'settled' || c.z < this.catZ - 1.5) continue;
      const d2 = (c.x - this.catX) ** 2 + (c.z - this.catZ) ** 2;
      if (d2 < best) { best = d2; target = c; }
    }
    if (target) {
      const mesh = visuals.borrowProp('orange');
      mesh.position.set(originX, 1.15, originZ);
      this.scene.add(mesh);
      this.produceThrows.push({
        kind: 'orange',
        target,
        mesh,
        x: originX,
        z: originZ,
        age: 0,
        duration: clamp(Math.sqrt(best) / 30, 0.14, 0.44),
        exitSide,
      });
    } else if (bossTargetable) {
      const mesh = visuals.borrowProp('orange');
      mesh.position.set(originX, 1.15, originZ);
      this.scene.add(mesh);
      this.produceThrows.push({
        kind: 'orange',
        targetBoss: true,
        mesh,
        x: originX,
        z: originZ,
        age: 0,
        duration: clamp(Math.hypot(this.bossX - originX, this.bossZ - originZ) / 30, 0.16, 0.42),
        exitSide,
      });
    }
    const blockingNet = this.netHazards.find((n) => n.active && !n.ownerIsBoss);
    if (blockingNet) {
      blockingNet.active = false;
      blockingNet.triggered = true;
      this.hideNetVisuals(blockingNet);
      this.detachNetOwner(blockingNet);
      this.netCounters += 1;
      this.spawnBurst(blockingNet.x, 0.65, blockingNet.z, 'fruit', 12);
      this.floatScore.show(L('滚橙破网！', 'NET SMASH!'), blockingNet.x, 1.5, blockingNet.z);
      this.hudDirty = true;
    }
  }

  private applyBossProduceHit(leaf: boolean): void {
    if (!this.bossActive || this.bossState === 'inactive' || this.bossState === 'finale_splash') return;
    if (this.isBossSkillSuperArmor()) {
      this.spawnBurst(this.bossX, 1.5, this.bossZ, 'steam', 5, { speedScale: 0.85 });
      if (this.bossInvincibleToastCooldown <= 0) {
        this.bossInvincibleToastCooldown = 1.1;
        this.floatScore.show(L('技能霸体！', 'SUPER ARMOR!'), this.bossX, 2.75, this.bossZ);
      }
      return;
    }
    const isBossLevel = Boolean(this.currentLevelConfig.isBossLevel);
    const powerMul =
      getTalentCounterPowerMul(this.getShopTalents().orange_stun) +
      this.getCardStack('orange_cannon') * 0.25;
    this.bossState = 'staggered';
    this.bossStateTimer =
      (isBossLevel ? STAGE_MECHANIC_TUNING.BOSS_HIT_STAGGER_SEC : STAGE_MECHANIC_TUNING.BOSS_STAGGER_SEC) *
      powerMul;
    this.bossAttack = 'none';
    this.clearActiveBossTelegraphs();
    this.bossZ = isBossLevel
      ? Math.max(this.bossZ + 2.8 * powerMul, this.catZ + 4.4)
      : Math.max(this.bossZ + 4.2 * powerMul, this.catZ + this.getEndlessBossLayout().holdGapZ + 1.2);
    this.vendorBarks.trigger(leaf ? 'hit_leaf' : 'hit_orange', this.bossX, 0, this.bossZ);
    this.bossStaggers++;
    this.fruitHitCount++;
    if (this.fruitHitCount >= 3) {
      this.callbacks.onAchievementUnlock?.('fruit_trickster');
    }
    this.audio.playCounterHit();
    this.spawnBurst(this.bossX, 1.4, this.bossZ, leaf ? 'veggie' : 'fruit', 12);
    this.spawnBurst(this.bossX, 2.2, this.bossZ, 'star', 8);

    if (isBossLevel) {
      this.floatScore.show(L('击退总管！', 'PUSHED BACK!'), this.bossX, 2.75, this.bossZ);
      this.hudDirty = true;
      this.emitToast(
        L(
          '果蔬砸中鱼市总管，将他震退！快趁机偷鱼上墙扣他血！',
          'Produce pushed back the Market Boss! Grab fish & bank on the wall to hurt him!',
        ),
        'score',
      );
      return;
    }

    this.pendingBonusFish += 1;
    this.runBonusFishTotal += 1;
    this.floatScore.show(L('总管晕头 +1', 'BOSS STAGGER! +1'), this.bossX, 2.6, this.bossZ);
    this.emitToast(L('果蔬砸退追击总管！额外赏金 +1 鱼！', 'Produce hit pushed back the Boss! +1 bonus fish!'), 'score');
    this.hudDirty = true;
  }

  private updateProduceThrows(dt: number, visuals: ChaserVisuals): void {
    for (let i = this.produceThrows.length - 1; i >= 0; i--) {
      const s = this.produceThrows[i];
      const t = Math.min(1, (s.age += dt) / s.duration);
      const leaf = s.kind === 'leaf';
      const y = leaf ? 1.15 + 0.55 * t + 0.9 * Math.sin(t * Math.PI) : 0.26 + 0.89 * Math.max(0, 1 - 3.2 * t) ** 2;
      if (s.ballistic && s.vx !== undefined && s.vz !== undefined) {
        s.x += s.vx * dt;
        s.z += s.vz * dt;
        s.mesh.position.set(s.x, 1.15 + Math.sin(t * Math.PI) * 1.25, s.z);
        s.mesh.rotation.set(s.age * (leaf ? 4 : 14), s.age * 3, leaf ? Math.sin(s.age * 8) * 0.6 : 0);
        if (
          s.targetBoss &&
          !s.hitBoss &&
          this.bossActive &&
          Math.hypot(s.x - this.bossX, s.z - this.bossZ) <= 1.55
        ) {
          s.hitBoss = true;
          this.applyBossProduceHit(leaf);
          visuals.releaseProp(s.kind, s.mesh);
          this.produceThrows.splice(i, 1);
          continue;
        }
        if (t < 1) continue;
        if (s.targetBoss && !s.hitBoss) {
          this.floatScore.show(L('砸偏了！', 'MISSED!'), s.x, 1.55, s.z);
        }
        visuals.releaseProp(s.kind, s.mesh);
        this.produceThrows.splice(i, 1);
        continue;
      }
      const destX = s.targetBoss ? this.bossX : (s.target?.x ?? this.catX);
      const destZ = s.targetBoss ? this.bossZ : (s.target?.z ?? this.catZ);
      s.mesh.position.set(THREE.MathUtils.lerp(s.x, destX, t), y, THREE.MathUtils.lerp(s.z, destZ, t));
      s.mesh.rotation.set(t * (leaf ? 2.8 : 13), t * 2, leaf ? Math.sin(t * 8) * 0.6 : 0);
      if (t < 1) continue;
      if (s.targetBoss) {
        this.applyBossProduceHit(leaf);
        visuals.releaseProp(s.kind, s.mesh);
        this.produceThrows.splice(i, 1);
        continue;
      }
      const c = s.target;
      if (c && c.mode !== 'settled') {
        const wasNetWindup = Boolean(c.netWindupTimer && c.netWindupTimer > 0);
        if (wasNetWindup) {
          this.cancelWindupNetForChaser(c);
          this.netCounters++;
          this.pendingBonusFish += 1;
          this.runBonusFishTotal += 1;
          this.audio.playCounterHit();
          this.emitToast(L('精准果蔬打断鱼贩撒网！反制赏金 +1 鱼！', 'Net cast countered! +1 bonus fish!'), 'score');
          this.hudDirty = true;
        }
        c.mode = s.kind; c.modeTime = 0; c.exitSide = s.exitSide;
        if (!leaf) { c.anger = Math.min(3, c.anger + 1); this.refreshChaserHate(); }
        this.fruitHitCount++;
        if (this.fruitHitCount >= 3) {
          this.callbacks.onAchievementUnlock?.('fruit_trickster');
        }
        if (!this.isVendorOffScreen(c)) {
          this.vendorBarks.trigger(leaf ? 'hit_leaf' : 'hit_orange', c.x, 0, c.z);
          this.spawnBurst(c.x, leaf ? 1.7 : 0.34, c.z, leaf ? 'veggie' : 'fruit', 9);
          this.spawnBurst(c.x, 1.85, c.z, 'star', 5, { speedScale: 0.7 });
          this.floatScore.show(
            wasNetWindup ? L('反打 +1', 'COUNTER! +1') : leaf ? L('打滑啦！', 'SLIP!') : L('砸中！', 'BONK!'),
            c.x,
            2.15,
            c.z,
          );
        }
      }
      visuals.releaseProp(s.kind, s.mesh); this.produceThrows.splice(i, 1);
    }
  }

  private dropChaserView(c: Chaser): void {
    if (!c.view || !this.chaserVisuals) return;
    if (c.visualHome) {
      this.chaserVisuals.attach(c.view, undefined);
      c.view.rig.root.visible = false;
    } else this.chaserVisuals.release(c.view);
    c.view = undefined;
  }

  private showChaser(c: Chaser, visuals: ChaserVisuals, dt: number): void {
    // 加载中的摊主可能已在原地升级为 GLB；借用者跟随新的外观而不改追击状态。
    if (c.visualHome && c.view && c.view.rig !== c.visualHome.vendorRig) this.dropChaserView(c);
    const view = c.view ??= c.visualHome ? { kind: c.kind, rig: c.visualHome.vendorRig } : visuals.borrow(c.kind);
    const rig = view.rig;
    rig.root.visible = true;
    if (rig.shadowMeshes) {
      for (const mesh of rig.shadowMeshes) {
        if (!mesh.visible) mesh.visible = true;
      }
    }
    const settled = c.mode === 'settled';
    const striking = c.swatStrike > 0 && c.swatStrike < 1;
    const eating = settled && !striking && c.recoveredItem === 'bread';
    const spin = c.mode === 'orange';
    if (c.windupPulse && c.windupPulse > 0) {
      c.windupPulse = Math.max(0, c.windupPulse - dt);
    }
    rig.root.position.set(c.x, 0, c.z);
    rig.root.rotation.set(0, c.yaw, 0);
    rig.angryBrows.visible = !settled || striking; rig.alertMark.visible = !settled;
    const distToCat = Math.hypot(c.x - this.catX, c.z - this.catZ);
    const strikeIntensity = clamp((6.8 - distToCat) / 4.2, 0.25, 1.0);
    this.animateVendor(rig, c.phase, striking || (!settled && c.mode !== 'alert') ? 'chase' : 'idle', {
      alertPop: Math.min(1, c.age / 0.5),
      reachUp: !settled && !striking && this.onWall && Math.abs(c.z - this.catZ) < 3.2,
      swatPhase: c.swatPhase,
      strikeIntensity,
      swatStrike: c.swatStrike,
    });
    if (rig.alertMark.visible && c.windupPulse && c.windupPulse > 0) {
      const pulseScale = 1 + 0.55 * Math.sin((c.windupPulse / 0.28) * Math.PI);
      rig.alertMark.scale.multiplyScalar(pulseScale);
    }
    visuals.attach(view, settled && !striking ? c.recoveredItem : spin ? 'orange' : c.mode === 'leaf' ? 'leaf' : undefined);
    if (eating) {
      const bite = Math.sin(c.modeTime * 10);
      rig.bodyGroup.rotation.x = 0.12 + bite * 0.09;
      if (rig.bones) rig.bones.leftArm.rotation.x = -1.55 + bite * 0.12;
      else rig.leftArm.rotation.x = -1.65 + bite * 0.12;
      view.attachment!.position.y = 1.47 + bite * 0.055;
      view.attachment!.scale.setScalar(Math.max(0.23, 1 - Math.floor(c.modeTime * 2.1) * 0.13));
    } else if (spin) {
      rig.bodyGroup.rotation.z = 0.36 + Math.sin(c.modeTime * 14) * 0.15;
      rig.bodyGroup.position.y += 0.12;
      if (rig.bones) {
        rig.bones.spine.rotation.x = -0.26;
        rig.bones.head.rotation.x = -0.20;
        rig.bones.leftArm.rotation.z = -0.45;
      }
      view.attachment!.rotation.x = c.modeTime * 15;
    } else if (c.mode === 'leaf') {
      rig.bodyGroup.rotation.x = -0.18;
      if (rig.bones) {
        rig.bones.spine.rotation.x = -0.26;
        rig.bones.head.rotation.x = -0.20;
        rig.bones.leftArm.rotation.z = -0.45;
      }
    }
    if (settled && !eating) return;
    c.steam -= dt;
    if (c.steam <= 0) {
      c.steam = eating ? 0.4 : c.anger ? 0.31 : 0.62;
      this.spawnBurst(c.x, eating ? 1.43 : 2.5, c.z, eating ? 'crumb' : 'steam', 2, { jitter: 0.22 });
    }
  }

  /** 食物挡下一扫把时，轻微震退紧贴身旁的其余追兵并打出冲击尘环，给受击无敌期清晰空间反馈 */
  private repelNearbyChasersOnHit(exclude: Chaser | null): void {
    for (const other of this.chasers) {
      if (other === exclude || other.mode !== 'pursuit') continue;
      const dx = other.x - this.catX;
      const dz = other.z - this.catZ;
      if (Math.hypot(dx, dz) >= 3.8) continue;
      other.z = Math.max(other.z + 1.35, this.catZ + 2.35);
      const pushDirX = Math.abs(dx) > 0.15 ? Math.sign(dx) : (other.x >= 0 ? 1 : -1);
      other.x = clamp(other.x + pushDirX * 0.55, -5.35, 5.35);
      other.windupWarned = false;
      if (other.view) {
        other.view.rig.root.position.set(other.x, 0, other.z);
      }
    }
    this.spawnBurst(this.catX, this.catY + 0.45, this.catZ, 'dust', 7, { ring: true, speedScale: 0.9 });
  }

  private updateChasers(dt: number): void {
    this.chaserHitGrace = Math.max(0, this.chaserHitGrace - dt);
    this.chaserHitFlashTimer = Math.max(0, this.chaserHitFlashTimer - dt);
    const visuals = this.chaserVisuals;
    if (!visuals || !this.chasers.length) { this.chaserMarkers.hide(); return; }
    this.camera.updateMatrixWorld();
    this.chaserClipMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.chaserFrustum.setFromProjectionMatrix(this.chaserClipMatrix, this.camera.coordinateSystem, this.camera.reversedDepth);
    this.updateProduceThrows(dt, visuals);
    this.chaserMarkerTick -= dt;
    const sampleMarkers = this.chaserMarkerTick <= 0;
    if (sampleMarkers) { this.chaserMarkerTick = 0.10; this.chaserMarkers.begin(); }
    const cfg = this.currentLevelConfig, { groundTarget, distanceSpeedBonus } = this.getDynamicSpeedProfile();
    const counterPowerMul =
      getTalentCounterPowerMul(this.getShopTalents().orange_stun) +
      this.getCardStack('orange_cannon') * 0.25;
    const charmPerkSec = getCatDefinition(this.activeCatId).perk.charmDazeSec ?? 0;
    // 上墙准备阶段也按追兵自身速度移动，不固定与猫的距离。
    const targetX = this.onWall ? (this.wallSide === 'left' ? -5.45 : 5.45) : this.catX;
    let closest = Infinity, tail = this.catZ;
    for (const c of this.chasers) if (c.mode !== 'settled' && c.mode !== 'alert') tail = Math.max(tail, c.z);
    // 先到者先碰撞；一个保护窗口内只扣一次货，不会被同帧重叠的人连扣。
    for (let i = 0; i < this.chasers.length; i++) {
      const c = this.chasers[i];
      c.age += dt; c.modeTime += dt;
      if (c.charmDazeTimer && c.charmDazeTimer > 0) {
        c.charmDazeTimer = Math.max(0, c.charmDazeTimer - dt);
      }
      if (c.feverFallTimer && c.feverFallTimer > 0) {
        c.feverFallTimer = Math.max(0, c.feverFallTimer - dt);
        c.phase += dt * 1.4;
        c.z += dt * 1.8;
        if (!this.isVendorOffScreen(c)) {
          this.showChaser(c, visuals, dt);
          if (c.view) {
            c.view.rig.bodyGroup.rotation.x = 0.85;
            c.view.rig.bodyGroup.position.y = -0.32;
          }
        } else {
          this.dropChaserView(c);
        }
        continue;
      }
      if (c.mode === 'settled') c.phase += dt * 2.5;
      else if (c.mode === 'alert' || c.mode === 'orange') c.phase += dt * 6.5;
      if (c.swatStrike > 0 && c.swatStrike < 1) {
        c.swatStrike = Math.min(1, c.swatStrike + dt / 0.36);
      }
      if (c.mode === 'pursuit') {
        const distToCat = Math.hypot(c.x - this.catX, c.z - this.catZ);
        const nearBoost = clamp((6.8 - distToCat) / 4.2, 0, 1);
        c.swatPhase += dt * (1.45 + nearBoost * 0.65 + c.anger * 0.12);
      }
      const dx = (c.flank ? clamp(targetX + c.flank, -5.55, 5.55) : targetX) - c.x, dz = this.catZ - c.z;
      let chaseStep = 0;
      if (c.mode === 'pursuit') {
        if (c.netWindupTimer && c.netWindupTimer > 0) {
          c.netWindupTimer = Math.max(0, c.netWindupTimer - dt);
        } else {
          const pursuitBonus = Math.min(5.6 + c.anger * 1.8, Math.max(0, -dz - (c.anger ? 10 : 22)) * 0.085);
          // 迎面截击的商贩适度控速，留出清晰的 18m 上墙反应窗口；错身落到猫身后恢复全速紧追
          const interceptMul = dz > 0.6 ? 0.56 : 1.0;
          const charmSlowMul = c.charmDazeTimer && c.charmDazeTimer > 0 ? 0.35 : 1.0;
          const speed = (cfg.vendorBaseSpeed + distanceSpeedBonus + c.anger * 1.05 + pursuitBonus + (this.stunned ? 2.8 : 0)) * interceptMul * charmSlowMul;
          chaseStep = Math.min(1, speed * dt / Math.max(0.01, Math.sqrt(dx * dx + dz * dz)));
          if (-dz > 34 && c.z > this.camera.position.z + 7) {
            // 远后方仅做二维标量追踪，不投影、不算朝向、不做骨骼/粒子/碰撞。
            const stepDx = dx * chaseStep;
            const stepDz = dz * chaseStep;
            c.x += stepDx; c.z += stepDz;
            c.phase += Math.hypot(stepDx, stepDz) * 1.48;
            if (c.view) this.dropChaserView(c);
            closest = Math.min(closest, c.z - this.catZ);
            if (sampleMarkers) this.chaserMarkers.add(Math.hypot(c.z - this.catZ, c.x - this.catX, this.catY));
            continue;
          }
        }
      }
      const bearing = Math.atan2(dx, dz);
      if (c.mode === 'alert') {
        const delayed = !c.outrage && (c.kind === 'fruit' || c.kind === 'veggie');
        c.yaw = bearing;
        const alertDur = (c.outrage ? 0.28 : 0.46 + (delayed ? 0.30 : 0)) + (c.charmDazeTimer ? c.charmDazeTimer : 0);
        if (c.modeTime + 1e-7 >= alertDur) {
          if (delayed) {
            c.z = Math.max(c.z, tail + 1.9, this.catZ + 4.1);
            if (!c.countedActive) {
              c.countedActive = true;
              this.activeChaserCount++;
            }
          }
          tail = Math.max(tail, c.z); c.mode = 'pursuit'; c.modeTime = 0;
        }
      } else if (c.mode === 'orange') {
        // 脚踩滚橙，一整圈后仍持续旋转后滑；结合果蔬反制增幅放大击退与后滑时间
        c.yaw += dt * Math.PI * 3.8; c.z += dt * 5.5 * counterPowerMul;
        if (c.modeTime >= (2 / 3.8) * counterPowerMul && this.isVendorOffScreen(c)) { c.mode = 'pursuit'; c.modeTime = 0; }
      } else if (c.mode === 'leaf') {
        // 被菜叶蒙住脸，先横穿到猫的反侧，再沿那侧街边反跑出画，结合果蔬反制增幅延长蒙蔽时间
        const prevX = c.x;
        const prevZ = c.z;
        const sideDelta = c.exitSide * 5.4 - c.x;
        const sx = Math.sign(sideDelta) * Math.min(Math.abs(sideDelta), 12.5 * dt);
        const sz = (Math.abs(sideDelta) > 0.24 ? -Math.max(0, this.speed - 2.8) : 8.5 * counterPowerMul) * dt;
        c.x += sx; c.z += sz; c.yaw = Math.atan2(sx, sz);
        c.phase += Math.hypot(c.x - prevX, c.z - prevZ) * 1.48;
        if (Math.abs(sideDelta) < 0.25 && c.modeTime >= 0.42 * counterPowerMul && this.isVendorOffScreen(c)) { c.mode = 'pursuit'; c.modeTime = 0; }
      } else if (c.mode === 'pursuit') {
        if (charmPerkSec > 0 && !this.onWall && c.charmDazeTimer === undefined && Math.hypot(dx, dz) <= 4.8) {
          c.charmDazeTimer = charmPerkSec;
          this.spawnBurst(c.x, 2.2, c.z, 'star', 5, { speedScale: 0.65 });
          this.vendorBarks.trigger('charmer_daze', c.x, 0, c.z);
        }
        const prevX = c.x;
        const prevZ = c.z;
        c.x += dx * chaseStep; c.z += dz * chaseStep; c.yaw = bearing;
        if (this.onWall && prevZ >= this.catZ - 0.5) {
          c.z = Math.max(c.z, this.catZ + 0.9);
        }
        const tutorialSafe = cfg.isTutorial && this.guideState.active;
        const safe = tutorialSafe || (!c.outrage && c.age < (cfg.isTutorial ? 3.8 : 1.65));
        if (safe && !c.outrage) c.z = Math.max(c.z, this.catZ + 3.8);
        c.phase += Math.hypot(c.x - prevX, c.z - prevZ) * 1.48;
        const zGap = Math.abs(c.z - this.catZ), xGap = Math.abs(c.x - this.catX);
        const distToCat = Math.hypot(xGap, zGap);
        const radius = this.config.vendorCatchRadius;
        const wallImmune = this.isWallImmune();
        // 近身挥扫把前 0.28s 破风蓄力预警 + 醒目脉冲，给地面极限侧闪窗口
        if (!wallImmune && !safe && this.catY < 0.85 && distToCat <= radius + 2.35 && distToCat > radius) {
          if (!c.windupWarned) {
            c.windupWarned = true;
            c.windupPulse = 0.28;
            this.audio.playBroomWindup(this.panFromWorldX(c.x), this.distanceFromCat(c.x, c.z));
            if (!this.onWall) {
              const warnDir: DamageDirection =
                c.x < this.catX - 0.85 ? 'left' : c.x > this.catX + 0.85 ? 'right' : 'bottom';
              this.callbacks.onDamageFeedback?.(warnDir, false);
            }
            if (!this.isVendorOffScreen(c)) {
              this.spawnBurst(c.x, 2.35, c.z, 'steam', 3, { speedScale: 0.8 });
            }
          }
        } else if (distToCat > radius + 4.2 || wallImmune) {
          c.windupWarned = false;
        }
        if (!wallImmune && this.catnipState.frenzyTimer > 0 && !this.onWall && distToCat <= STAGE_MECHANIC_TUNING.CATNIP_SMASH_RADIUS) {
          this.knockChaserInFrenzy(c);
          continue;
        }
        const hit = !wallImmune && this.catY < 0.85 && xGap * xGap + zGap * zGap < radius * radius;
        if (hit && this.catnipState.frenzyTimer > 0 && !this.onWall) {
          this.knockChaserInFrenzy(c);
          continue;
        }
        if (hit && !safe && this.chaserHitGrace <= 0 && (!this.transitionActive || this.stunned)) {
          const hitDx = c.x - this.catX;
          const hitDz = c.z - this.catZ;
          const hitDir: DamageDirection = Math.abs(hitDx) > 0.65 ? (hitDx < 0 ? 'left' : 'right') : (hitDz < 0 ? 'top' : 'bottom');
          const item = this.takeChaserHit(false, c.x);
          this.callbacks.onDamageFeedback?.(hitDir, !item);
          if (!item) {
            c.swatStrike = 0.001;
            c.anger = Math.min(3, c.anger + 1);
            if (c.view) {
              this.animateVendor(c.view.rig, c.phase, 'chase', {
                alertPop: 1,
                swatPhase: c.swatPhase,
                strikeIntensity: 1.25,
                swatStrike: c.swatStrike,
              });
            }
            this.chaserMarkers.hide();
            return;
          }
          this.chaserHitGrace = 0.55;
          this.chaserHitFlashTimer = 0.55;
          this.repelNearbyChasersOnHit(c);
          c.mode = 'settled';
          c.recoveredItem = item;
          c.swatStrike = 0.001;
          c.anger = c.modeTime = 0;
          if (c.countedActive) {
            c.countedActive = false;
            this.activeChaserCount = Math.max(0, this.activeChaserCount - 1);
          }
          this.refreshChaserHate();
          this.chaserMarkerTick = 0;
          this.hudDirty = true;
        } else if (this.onWall && zGap < 4 && this.wallChaseWarnCooldown <= 0 && !cfg.isTutorial) {
          this.wallChaseWarnCooldown = 3;
          this.emitToast(
            L('墙头安全！追兵在墙下够不到你，踩准节拍存鱼拉开距离！', 'Safe on the wall! Vendors cannot reach you—hit the beat to bank and pull ahead!'),
            'boost',
          );
        }
      }
      const outside = this.isVendorOffScreen(c);
      if (outside) this.dropChaserView(c);
      if (outside && c.mode === 'settled' && c.modeTime > 0.6) {
        if (c.visualHome) this.chaserAtStall.delete(c.visualHome);
        this.chasers.splice(i--, 1); continue;
      }
      if (!outside) this.showChaser(c, visuals, dt);
      if (c.mode !== 'settled') {
        const gap = Math.hypot(c.z - this.catZ, c.x - this.catX, this.catY);
        closest = Math.min(closest, gap);
        if (outside && sampleMarkers) this.chaserMarkers.add(gap);
      }
    }
    this.escapeProgress = this.activeChaserCount ? clamp(closest / Math.max(16, groundTarget + 4), 0, 1) : 0;
    if (!this.activeChaserCount) this.chaserMarkers.hide();
    else if (sampleMarkers) this.chaserMarkers.draw();
  }

  private updateStallsAndChasers(dt: number): void {
    let frontStallZ = Infinity;
    for (const s of this.stalls) {
      if (s.z < frontStallZ) frontStallZ = s.z;
    }

    const cfg = this.currentLevelConfig;
    const canGroundInteract =
      !this.onWall &&
      !this.stunned &&
      !this.electrocuted &&
      !this.pendingElectrocuteSide &&
      !this.transitionActive &&
      this.tableLeapStage === 'none';
    const isCatnipFrenzy = this.catnipState.frenzyTimer > 0;
    const catPerk = getCatDefinition(this.activeCatId).perk;
    const hasAutoSnatchCard = this.getCardStack('auto_snatch') > 0;
    const magnetRadius = catPerk.autoFishMagnetRadius ?? 0;
    const autoFishEnabled = !cfg.isTutorial && (this.easyParkourMode || hasAutoSnatchCard || magnetRadius > 0);
    let nextNearHopStall: StallEntity | null = null;
    let autoSnatchTarget: StallEntity | null = null;
    this.expiredStallsBuf.length = 0;
    for (const stall of this.stalls) {
      stall.animPhase += dt * 2.6;
      this.updateStallSpill(stall, dt);
      this.updateStallFishFlop(stall, dt);

      // 不在鱼摊前面显示地面圆圈，保持简洁清爽的街巷视角
      stall.stallRig.baitRing.visible = false;

      if (stall.intact && canGroundInteract) {
        if (isCatnipFrenzy) {
          const sx = stall.stallRig.root.position.x;
          if (Math.hypot(sx - this.catX, stall.z - this.catZ) <= STAGE_MECHANIC_TUNING.CATNIP_SMASH_RADIUS + 0.7) {
            this.smashStallInFrenzy(stall);
          }
        } else {
          // 05 云朵全街萌神：靠近地面静止摊贩 4.8m 触发 0.8s 萌化愣神
          if (
            catPerk.charmDazeSec &&
            catPerk.charmDazeSec > 0 &&
            stall.vendorState === 'idle' &&
            !(stall.charmedCooldown && stall.charmedCooldown > 0) &&
            Math.hypot(stall.vendorX - this.catX, stall.vendorZ - this.catZ) <= 4.8
          ) {
            stall.charmedCooldown = 999;
            this.spawnBurst(stall.vendorX, 2.25, stall.vendorZ, 'star', 5, { speedScale: 0.6 });
            this.vendorBarks.trigger('charmer_daze', stall.vendorX, 0, stall.vendorZ);
          }
          const inZ = this.catZ <= stall.z + 2.95 && this.catZ >= stall.z - 1.15;
          const inSide = stall.side === 'left' ? this.catX < -2.35 : this.catX > 2.35;
          if (inZ && inSide) {
            nextNearHopStall = stall;
          }
          // 轻松跑酷 / 顺手牵鱼卡 / 云朵吸鱼光环：贴近鱼摊且嘴未满直接顺手入嘴（不自动踩错果蔬摊）
          if (
            autoFishEnabled &&
            stall.kind === 'fish' &&
            !this.stealLimitReached &&
            this.autoSnatchCooldown <= 0 &&
            this.lastAutoSnatchStall !== stall
          ) {
            const reach = Math.max(magnetRadius, hasAutoSnatchCard ? 3.0 : 0);
            const sx = stall.stallRig.root.position.x;
            const dToStall = Math.hypot(sx - this.catX, stall.z - this.catZ);
            if ((inZ && inSide) || (reach > 0 && dToStall <= reach)) {
              autoSnatchTarget = stall;
            }
          }
        }
      }

      if (stall.vendorState === 'idle' && stall.vendorRig.bodyGroup.visible) this.animateStallOwners(stall);
      if (stall.z - this.cameraAnchorZ > 28) {
        this.expiredStallsBuf.push(stall);
      }
    }
    if (this.expiredStallsBuf.length > 0) {
      if (this.expiredStallsBuf.length > 1) {
        this.expiredStallsBuf.sort((a, b) => b.z - a.z);
      }
      const stallSpec = this.buildStallPlanSpec(cfg);
      for (const expiredStall of this.expiredStallsBuf) {
        frontStallZ -= cfg.stallSpacing;
        const nextPlan = this.stallPlanQueue.consume(stallSpec);
        this.applyStallPlan(expiredStall, nextPlan);
        this.placeStall(expiredStall, frontStallZ, true);
        this.stallReplenishedCount += 1;
      }
    }
    if (nextNearHopStall !== this.nearHopStall) {
      this.nearHopStall = nextNearHopStall;
      this.syncControlsForState();
    }
    if (nextNearHopStall && !isCatnipFrenzy && !this.stealLimitReached && nextNearHopStall.kind === 'fish' && nextNearHopStall.intact) {
      const ring = nextNearHopStall.stallRig.baitRing;
      ring.visible = true;
      ring.scale.setScalar(1.08 + 0.08 * Math.sin(this.mechGlowPulse * 12));
    }
    if (autoSnatchTarget && !this.stealLimitReached) {
      this.lastAutoSnatchStall = autoSnatchTarget;
      this.autoSnatchCooldown = 0.25;
      this.performQuickAutoFishSnatch(autoSnatchTarget, hasAutoSnatchCard, magnetRadius > 0);
    } else if (nextNearHopStall && this.hopTableBufferTimer > 0) {
      this.hopTableBufferTimer = 0;
      const isFoodStall = nextNearHopStall.kind === 'fish' || nextNearHopStall.kind === 'bakery';
      // 嘴里叼满食物后不能再跳鱼摊或面包摊；水果摊/蔬菜摊不占食物槽位，仍可正常上桌。
      if (isFoodStall && this.stealLimitReached) {
        if (this.stealLimitToastCooldown <= 0) {
          this.stealLimitToastCooldown = 2.5;
          this.emitToast(
            this.loot.fishValue > 0
              ? L(
                  `嘴里叼满 ${this.stealCapacity} 件食物啦！先上墙送鱼。`,
                  `Mouth full (${this.stealCapacity} items)! Climb the wall to bank.`,
                )
              : L(
                  `嘴里叼满 ${this.stealCapacity} 件食物啦！`,
                  `Mouth full (${this.stealCapacity} items)!`,
                ),
            'warn',
          );
        }
      } else {
        this.startTableSteal(nextNearHopStall);
      }
    }
    this.updateOutrageAggro();
    this.updateChasers(dt);
  }

  private updatePatrolPassersby(dt: number): PatrolEntity | null {
    const cfg = this.currentLevelConfig;
    if (cfg.patrolCount <= 0) return null;

    let frontPatrolZ = Infinity;
    for (const p of this.patrols) {
      if (p.active && p.z < frontPatrolZ) frontPatrolZ = p.z;
    }
    const endlessWarmup = this.isEndlessMode() && this.elapsedMs < 20_000;
    const patrolStep = endlessWarmup ? 56 : cfg.doublePatrolLane ? 42 : 54;

    const endlessPatrolBoost = this.isEndlessMode()
      ? 1 + Math.min(0.8, (this.speedMultiplier - 1) * 0.35)
      : 1;
    const effectivePatrolScale = cfg.patrolSpeedScale * (endlessWarmup ? 0.85 : endlessPatrolBoost);
    const frenzyActive = !this.onWall && this.catnipState.frenzyTimer > 0;
    let blocker: PatrolEntity | null = null;
    for (const p of this.patrols) {
      if (!p.active) continue;
      if (p.frenzyFlyTimer > 0) {
        p.frenzyFlyTimer += dt;
        const u = clamp(p.frenzyFlyTimer / 0.62, 0, 1);
        const ease = 1 - (1 - u) * (1 - u);
        p.rig.root.position.set(
          p.frenzyFlyStartX + p.frenzyFlyDir * ease * 5.2,
          Math.sin(u * Math.PI) * 3.4,
          p.frenzyFlyStartZ + ease * 4.5,
        );
        p.rig.root.rotation.set(u * 6.5, p.frenzyFlyDir * u * 5.2, p.frenzyFlyDir * u * 7.8);
        if (u >= 1) {
          p.frenzyFlyTimer = 0;
          frontPatrolZ = Math.min(
            frontPatrolZ - patrolStep,
            this.cameraAnchorZ - SHADOW_AND_CULLING_POLICY.patrolRespawnHorizonDz,
          );
          p.z = frontPatrolZ;
          p.baseX = ((Math.abs(Math.floor(p.z)) % 3) - 1) * 1.1;
          p.x = p.baseX;
          p.patrolAmp = endlessWarmup ? 0.72 : cfg.doublePatrolLane ? 0.85 : 1.15;
          p.cueWarned = false;
          p.rig.alertMark.visible = false;
          p.rig.root.position.set(p.x, 0, p.z);
          p.rig.root.rotation.set(0, 0, 0);
          p.rig.bodyGroup.rotation.set(0, 0, 0);
        }
        continue;
      }

      const prevX = p.x;
      const prevZ = p.z;
      p.patrolPhase += dt * 1.6 * effectivePatrolScale;
      p.z += 2.0 * effectivePatrolScale * dt;
      p.x = clamp(p.baseX + Math.sin(p.patrolPhase) * p.patrolAmp, -2.0, 2.0);
      p.walkPhase += Math.hypot(p.x - prevX, p.z - prevZ) * 1.55;
      p.rig.root.position.set(p.x, 0, p.z);
      p.rig.root.rotation.set(0, 0, 0);
      if (p.bump > 0) {
        p.bump += dt / 0.38;
        if (p.bump >= 1) p.bump = 0;
      }
      if (p.cueWarned && p.z > this.catZ + 3.5) {
        p.cueWarned = false;
        p.rig.alertMark.visible = false;
      }
      p.rig.alertMark.visible = Boolean(p.cueWarned);
      this.animateVendor(p.rig, p.walkPhase, 'walk', { bump: p.bump });

      if (frenzyActive && Math.hypot(this.catX - p.x, this.catZ - p.z) <= STAGE_MECHANIC_TUNING.CATNIP_SMASH_RADIUS) {
        this.knockPatrolInFrenzy(p);
        continue;
      }

      if (!this.isWallImmune() && !this.transitionActive && this.catY < 0.85) {
        const dx = Math.abs(this.catX - p.x);
        const inFront = this.catZ >= p.z - 0.35 && this.catZ <= p.z + 1.28;
        if (dx < 0.92 && inFront) {
          if (!blocker || p.z > blocker.z) {
            blocker = p;
          }
        }
      }

      if (p.z - this.cameraAnchorZ > 24) {
        frontPatrolZ = Math.min(
          frontPatrolZ - patrolStep,
          this.cameraAnchorZ - SHADOW_AND_CULLING_POLICY.patrolRespawnHorizonDz,
        );
        p.z = frontPatrolZ;
        p.baseX = ((Math.abs(Math.floor(p.z)) % 3) - 1) * 1.1;
        p.x = p.baseX;
        p.patrolAmp = endlessWarmup ? 0.72 : cfg.doublePatrolLane ? 0.85 : 1.15;
        p.cueWarned = false;
        p.rig.alertMark.visible = false;
      }
    }
    return blocker;
  }

  /**
   * 人物动作：idle 站摊轻晃 / walk 路人挑担走路 / chase 前倾狂追挥扫帚。
   * alertPop < 1 时叠加「发现被偷」的惊跳后仰与「!」弹性弹出；bump 为被猫撞到时的压扁后仰。
   */
  private animateVendor(
    rig: VendorRig,
    phase: number,
    mode: 'idle' | 'walk' | 'chase',
    extra: {
      alertPop?: number;
      bump?: number;
      reachUp?: boolean;
      swatPhase?: number;
      strikeIntensity?: number;
      swatStrike?: number;
    } = {},
  ): void {
    if (!rig.root.visible) return;
    if (mode === 'idle' && !this.coverShowcase) {
      const depth = this.camera.position.z - rig.root.position.z;
      if (rig.isGlbBacked && (depth < -10 || depth > 90)) return;
    }
    const chasing = mode === 'chase';
    const walking = mode === 'walk';
    const glb = Boolean(rig.isGlbBacked);
    const bones = rig.bones;
    const swing = chasing ? 0.78 : walking ? 0.36 : 0.14;
    const isSwatting = chasing || (extra.swatStrike ?? 0) > 0;
    const swatPose = isSwatting && !extra.reachUp
      ? evalBroomSwat(
          (extra.swatStrike ?? 0) > 0
            ? 0.36 + 0.34 * Math.min(1, extra.swatStrike!)
            : extra.swatPhase ?? phase * 0.11,
          (extra.swatStrike ?? 0) > 0 ? 1.2 : extra.strikeIntensity ?? 0.45,
        )
      : null;

    if (bones) {
      // ── 13 骨真实 GPU 硬件蒙皮动画：大腿迈步、膝关节自然向后屈伸、左臂摆动、右臂连扫把大幅蓄力劈击打猫、扭肩转头 ──
      const legAmp = chasing ? 0.54 : walking ? 0.34 : 0;
      const stride = Math.sin(phase);
      bones.leftLeg.rotation.x = -stride * legAmp;
      bones.rightLeg.rotation.x = stride * legAmp;
      if (chasing || walking) {
        const kneeAmp = chasing ? 0.66 : 0.36;
        bones.leftShin.rotation.x = Math.max(0, Math.sin(phase + 0.65)) * kneeAmp;
        bones.rightShin.rotation.x = Math.max(0, -Math.sin(phase + 0.65)) * kneeAmp;
      } else {
        bones.leftShin.rotation.x = 0;
        bones.rightShin.rotation.x = 0;
      }

      // 双臂：巡街挑担阿姨一手屈肘扶住肩前扁担、另一手自然下垂随步前后摆；持扫把摊贩左臂甩动、右臂连扫把蓄力下劈打猫
      if (rig.carry) {
        if (rig.carryArmPose) {
          bones.leftArm.quaternion.copy(rig.carryArmPose.upper);
          bones.leftElbow.quaternion.copy(rig.carryArmPose.elbow);
          bones.leftElbow.position.copy(rig.carryArmPose.elbowPos);
          bones.leftElbow.scale.copy(rig.carryArmPose.elbowScale);
          bones.leftForearm.quaternion.copy(rig.carryArmPose.fore);
        }
        const rightBend = -0.22 - Math.max(0, -stride) * 0.2;
        bones.rightArm.rotation.set(-0.12 - stride * 0.28, 0, 0.1);
        bones.rightElbow.rotation.set(rightBend * 0.5, 0, 0);
        bones.rightForearm.rotation.set(rightBend, 0, 0);
      } else {
        if (chasing) {
          bones.leftArm.rotation.set(-0.42 + stride * 0.62, 0, -0.16);
        } else if (walking) {
          bones.leftArm.rotation.set(-0.18 + stride * 0.24, 0, -0.12);
        } else {
          bones.leftArm.rotation.set(
            -0.14 + Math.sin(phase * 0.75) * 0.11,
            0,
            -0.09 - Math.cos(phase * 0.5) * 0.04,
          );
        }

        if (extra.reachUp) {
          const jabP = (((extra.swatPhase ?? phase * 0.13) % 1) + 1) % 1;
          const jab = jabP < 0.35 ? Math.pow(jabP / 0.35, 1.6) : 1 - (jabP - 0.35) / 0.65;
          bones.rightArm.rotation.set(-1.15 - jab * 1.25, -0.1 * jab, 0.20);
          bones.rightElbow.rotation.set(-0.35 * (1 - jab) * 0.5, 0, 0);
          bones.rightForearm.rotation.set(-0.35 * (1 - jab), 0, 0);
        } else if (swatPose) {
          bones.rightArm.rotation.set(swatPose.armX, swatPose.armY, swatPose.armZ);
          bones.rightElbow.rotation.set(swatPose.elbowX * 0.5, 0, 0);
          bones.rightForearm.rotation.set(swatPose.elbowX, 0, 0);
        } else {
          // 站摊守鱼时稳稳竖持扫把微前倾，避免横戳进摊位桌子，同时复位弯肘
          bones.rightArm.rotation.set(-1.18 + Math.sin(phase * 0.8) * 0.08, 0, 0.14);
          bones.rightElbow.rotation.set(0, 0, 0);
          bones.rightForearm.rotation.set(0, 0, 0);
        }
      }

      // 上半身脊柱前倾与随挥拍拧肩
      bones.spine.rotation.x = swatPose
        ? 0.14 + swatPose.spineX
        : chasing
          ? 0.16
          : walking
            ? 0.04
            : Math.sin(phase * 0.7) * 0.025;
      bones.spine.rotation.y = swatPose
        ? stride * 0.10 + swatPose.spineY
        : chasing
          ? stride * 0.15
          : walking
            ? stride * 0.09
            : Math.sin(phase * 0.42) * 0.09;
      bones.spine.rotation.z = chasing ? Math.cos(phase) * 0.065 : walking ? Math.cos(phase) * 0.035 : 0;

      // 头部独立张望 / 怒视 / 封面抬头瞪墙上白猫
      if (extra.reachUp) {
        bones.head.rotation.x = -0.26;
        bones.head.rotation.y = 0.12;
        bones.head.rotation.z = -0.05;
      } else if (chasing) {
        bones.head.rotation.x = -0.10;
        bones.head.rotation.y = -stride * 0.10;
        bones.head.rotation.z = Math.sin(phase * 1.9) * 0.055;
      } else if (walking) {
        bones.head.rotation.x = 0.02;
        bones.head.rotation.y = Math.sin(phase * 0.48) * 0.10;
        bones.head.rotation.z = 0;
      } else {
        bones.head.rotation.x = Math.sin(phase * 0.68) * 0.05;
        bones.head.rotation.y = Math.sin(phase * 0.42 + 0.5) * 0.22;
        bones.head.rotation.z = Math.sin(phase * 0.4) * 0.04;
      }
    } else if (!glb) {
      rig.leftLeg.rotation.x = Math.sin(phase) * swing;
      rig.rightLeg.rotation.x = -Math.sin(phase) * swing;
      rig.leftArm.rotation.x = -Math.sin(phase) * swing * (walking ? 0.55 : 1);
      if (extra.reachUp) {
        const jabP = (((extra.swatPhase ?? phase * 0.13) % 1) + 1) % 1;
        const jab = jabP < 0.35 ? Math.pow(jabP / 0.35, 1.6) : 1 - (jabP - 0.35) / 0.65;
        rig.rightArm.rotation.set(-1.75 - jab * 0.85, 0, 0.12);
      } else if (swatPose) {
        rig.rightArm.rotation.set(swatPose.armX, swatPose.armY, swatPose.armZ);
      } else {
        rig.rightArm.rotation.set(Math.sin(phase) * (walking ? 0.2 : 0.18), 0, 0);
      }
    }

    let bodyY = chasing
      ? Math.abs(Math.sin(phase)) * (bones ? 0.15 : glb ? 0.21 : 0.12)
      : walking
        ? Math.abs(Math.sin(phase)) * (bones ? 0.075 : glb ? 0.1 : 0.06)
        : Math.sin(phase * 0.5) * (glb ? 0.015 : 0.025);
    let lean = chasing ? (bones ? 0.08 : glb ? 0.22 : 0.2) : walking ? (bones ? 0.02 : glb ? 0.06 : 0.04) : 0;
    let sy = glb
      ? chasing
        ? 1 - Math.abs(Math.cos(phase)) * (bones ? 0.025 : 0.045)
        : walking
          ? 1 - Math.abs(Math.cos(phase)) * (bones ? 0.015 : 0.022)
          : 1 + Math.sin(phase * 0.7) * 0.016
      : 1;

    const pop = extra.alertPop ?? 1;
    if (pop < 1) {
      const k = Math.min(1, pop / 0.55);
      const hop = Math.sin(k * Math.PI);
      bodyY += hop * 0.42;
      sy = 1 + Math.sin(k * Math.PI * 2) * 0.12;
      lean = lean * k - 0.14 * hop;
    }
    const bump = extra.bump ?? 0;
    if (bump > 0) {
      const b = Math.sin(bump * Math.PI);
      sy *= 1 - b * 0.14;
      lean -= b * 0.18;
    }

    rig.bodyGroup.position.y = bodyY;
    rig.bodyGroup.rotation.x = lean;
    if (glb && !bones) {
      rig.bodyGroup.rotation.z = chasing
        ? Math.sin(phase) * 0.135
        : walking
          ? Math.sin(phase) * 0.075
          : Math.sin(phase * 0.5) * 0.025;
      rig.bodyGroup.rotation.y = chasing
        ? Math.cos(phase) * 0.15
        : walking
          ? Math.cos(phase) * 0.085
          : Math.sin(phase * 0.35) * 0.045;
    } else {
      rig.bodyGroup.rotation.z = 0;
      rig.bodyGroup.rotation.y = 0;
    }

    const sxz = 1 / Math.sqrt(sy);
    rig.bodyGroup.scale.set(sxz, sy, sxz);
    if (rig.alertMark.visible) {
      const s = pop < 1 ? elasticOut(pop / 0.7) : 1;
      rig.alertMark.scale.setScalar(Math.max(0.01, s));
      rig.alertMark.position.y = (rig.alertBaseY ?? 2.58) + Math.sin(this.idleTime * 11) * 0.12;
      rig.alertMark.rotation.y = this.idleTime * 2.5;
    }
    if (rig.carry) {
      // 扁担随步伐轻颠轻晃（幅度与双臂 poleTilt 同步，双掌始终压在杆上）
      rig.carry.rotation.z = Math.sin(phase) * (rig.carryArmPose ? 0.012 : 0.03);
      rig.carry.position.y = (rig.carryBaseY ?? 1.24) + Math.abs(Math.cos(phase)) * 0.012;
    }
  }

  /** 鱼摊上的鲜鱼每隔几秒扑腾一下（水果 / 蔬菜 / 面包不扑腾） */
  private updateStallFishFlop(stall: StallEntity, dt: number): void {
    if (stall.kind !== 'fish' || !stall.intact) return;
    stall.fishFlop += dt;
    const cycle = stall.fishFlop % 3.4;
    const flop = cycle < 0.45 ? Math.sin((cycle / 0.45) * Math.PI * 3) * 0.32 * (1 - cycle / 0.45) : 0;
    stall.stallRig.stolenFish.rotation.z = 0.36 + flop;
    stall.stallRig.stolenFish.position.y = (stall.isGoldenFish ? 1.48 : 1.38) + Math.abs(flop) * 0.14;
  }

  /**
   * 驱动猫咪的精准绕杆连续蛇身、速度变白毛色与 3D 闪电电弧。
   */
  private applyCatMorphAndLightning(morph: number, lightning: number): void {
    const m = clamp(morph, 0, 1);
    const lt = clamp(lightning, 0, 1);

    // 绕杆 S 波振幅：统一由 getSnakeWeaveAmp 计算，在栏杆高度内保持 ±0.38m 穿柱不碰铁柱
    const weaveAmp = this.getSnakeWeaveAmp(m, lt);
    const { pose } = this.cat;

    // 1. 地面一体化躯干（或脊柱体节）在变形为蛇形时平滑缩进连续蛇身并彻底隐藏（绝不露珠子感）
    const bodyKeep = 1 - THREE.MathUtils.smoothstep(m, 0.14, 0.54);
    for (let i = 0; i < this.cat.spineSegments.length; i++) {
      const seg = this.cat.spineSegments[i];
      const snakeTargetZ = this.cat.spineSegments.length === 1 ? SPINE_SNAKE_Z[2] : SPINE_SNAKE_Z[i];
      const z = THREE.MathUtils.lerp(pose.spineRestZ[i], snakeTargetZ, m);
      const y = THREE.MathUtils.lerp(pose.spineRestY[i], 0.37, m);
      const x = snakeWeaveX(this.catZ + z, weaveAmp);
      seg.position.set(x, y, z);
      seg.rotation.y = Math.atan(snakeWeaveDxDz(this.catZ + z, weaveAmp)) * m;
      seg.visible = bodyKeep > 0.02;
      if (seg.visible) {
        seg.scale.set(
          THREE.MathUtils.lerp(1, 0.64, m) * bodyKeep,
          THREE.MathUtils.lerp(1, 0.7, m) * bodyKeep,
          THREE.MathUtils.lerp(1, 1.38, m) * bodyKeep,
        );
      }
    }

    // 头部与连续蛇身前端共用同一条绕杆曲线，严丝合缝衔接
    const headZ = THREE.MathUtils.lerp(pose.headRestZ, -0.92, m);
    const headX = snakeWeaveX(this.catZ + headZ, weaveAmp);
    const headY = THREE.MathUtils.lerp(pose.headRestY, 0.46, m);
    this.cat.headGroup.position.set(headX, headY, headZ);
    this.cat.headGroup.scale.set(
      THREE.MathUtils.lerp(1, 0.84, m),
      THREE.MathUtils.lerp(1, 0.9, m),
      THREE.MathUtils.lerp(1, 1.04, m),
    );
    // 头顶眩晕金星环始终跟着猫头位置（地面/墙上翻车都贴合头顶）
    this.cat.stunGroup.position.set(headX, headY + pose.stunOffsetY, headZ);
    const earBack = m * (0.48 + lt * 0.3);
    for (const ear of this.cat.ears) {
      ear.rotation.x = earBack + this.earFlop;
    }

    // 蛇形时分节尾巴彻底收起，由连续蛇身后端渐细尾尖接替
    const tailZ = THREE.MathUtils.lerp(pose.tailRestZ, 1.04, m);
    const tailKeep = 1 - THREE.MathUtils.smoothstep(m, 0.14, 0.52);
    this.cat.tailRoot.position.set(
      snakeWeaveX(this.catZ + tailZ, weaveAmp),
      THREE.MathUtils.lerp(pose.tailRestY, 0.43, m),
      tailZ,
    );
    this.cat.tailRoot.visible = tailKeep > 0.02;
    if (this.cat.tailRoot.visible) {
      this.cat.tailRoot.scale.setScalar(tailKeep);
    }

    // 蛇形时四肢平滑收进身体并彻底隐藏，杜绝小碎块残留
    const legKeep = 1 - THREE.MathUtils.smoothstep(m, 0.12, 0.52);
    const frontLegZ = THREE.MathUtils.lerp(pose.frontLegZ, -0.46, m);
    const backLegZ = THREE.MathUtils.lerp(pose.backLegZ, 0.68, m);
    const legX = THREE.MathUtils.lerp(pose.legX, 0.14, m);
    const backLegX = THREE.MathUtils.lerp(pose.legX * 1.04, 0.14, m);
    const legY = THREE.MathUtils.lerp(pose.legY, 0.25, m);
    const legsVisible = legKeep > 0.02;
    this.cat.legs.fl.visible = legsVisible;
    this.cat.legs.fr.visible = legsVisible;
    this.cat.legs.bl.visible = legsVisible;
    this.cat.legs.br.visible = legsVisible;
    if (legsVisible) {
      this.cat.legs.fl.position.set(-legX, legY, frontLegZ);
      this.cat.legs.fr.position.set(legX, legY, frontLegZ);
      this.cat.legs.bl.position.set(-backLegX, legY, backLegZ);
      this.cat.legs.br.position.set(backLegX, legY, backLegZ);
      this.cat.legs.fl.scale.setScalar(legKeep);
      this.cat.legs.fr.scale.setScalar(legKeep);
      this.cat.legs.bl.scale.setScalar(legKeep);
      this.cat.legs.br.scale.setScalar(legKeep);
    }

    if (this.electrocuted) {
      this.cat.bodyGroup.visible = true;
      this.cat.boostTrail.visible = false;
      this.cat.lightningGroup.visible = false;
      this.catLightningArcs.root.visible = false;
      this.cat.snakeBody.update(0, this.catZ, 0, 0, this.cat.applyLightning(0));
      this.cat.setElectrocute?.(1, this.electrocuteShockPhase, this.reduceFlashing);
      return;
    }

    // 2. 速度越快猫的颜色越白，并点亮电光自发光（五只猫共用统一变白闪电材质接口）
    this.cat.setElectrocute?.(0, 0, this.reduceFlashing);
    const hitFlashActive = this.phase === 'playing' && this.chaserHitFlashTimer > 0;
    if (hitFlashActive) {
      if (this.reduceFlashing) {
        this.cat.bodyGroup.visible = true;
      } else {
        // 经典 3D 动作受击无敌闪烁：140ms 周期（亮白 95ms / 隐闪 45ms），脚下阴影与眩晕星环保持常显
        this.cat.bodyGroup.visible = (this.chaserHitFlashTimer % 0.14) < 0.095;
      }
    } else {
      this.cat.bodyGroup.visible = true;
    }
    const visualLt = hitFlashActive ? Math.max(lt, this.reduceFlashing ? 0.42 : 0.5) : lt;
    const snakeCoat = this.cat.applyLightning(visualLt);

    // 3. 闪电光轨尾迹与贴身动态电弧（无尽进化满 3 张秘籍后升级为金色霸主电弧）
    // 黑色闪电使用普通混合，否则加色混合会让黑色电弧消失。
    const lightningColor = this.evolutionTier >= 1 ? '#ffd23f' : getCatLightningColor(this.activeCatId);
    this.mats.lightningCore.color.set(lightningColor);
    this.mats.lightningGlow.color.set(lightningColor);
    const darkLightning = this.activeCatId === 'fantuan' && this.evolutionTier === 0;
    this.mats.lightningGlow.blending = darkLightning ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.cat.boostTrailMat.blending = darkLightning ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.cat.boostTrailMat.color.copy(TRAIL_WARM_BASE).lerp(this.mats.lightningCore.color, lt);
    this.cat.boostTrailMat.opacity = 0.42 + lt * 0.46;
    this.cat.boostTrail.visible =
      this.phase === 'playing' &&
      ((this.onWall && this.wallBoost) || (!this.onWall && this.catnipState.frenzyTimer > 0 && !this.stunned));
    if (this.cat.boostTrail.visible) {
      this.cat.boostTrail.scale.set(
        0.9 + lt * 0.4,
        1,
        0.85 + lt * 1.35 + Math.sin(this.idleTime * 28) * 0.18,
      );
    }

    this.cat.lightningGroup.visible = false;
    const showArcs =
      (this.phase === 'playing' && this.onWall && this.wallBoost && lt > 0.22) ||
      (this.phase === 'playing' && !this.onWall && this.catnipState.frenzyTimer > 0 && !this.stunned && lt > 0.22) ||
      this.inspectMode === 'wall' ||
      this.coverShowcase;
    this.catLightningArcs.update({
      active: showArcs,
      catId: this.activeCatId,
      intensity:
        this.inspectMode === 'wall'
          ? Math.max(lt, 0.85)
          : this.coverShowcase
            ? Math.max(lt, 0.92)
            : lt,
      snakeMorph: m,
      catZ: this.catZ,
      weaveAmp,
      onWall: this.onWall,
      time: this.idleTime,
      reducedMotion: this.reducedMotion || this.reduceFlashing,
      cameraPos: this.camera.position,
    });

    // 4. 连续蛇身：沿世界坐标防盗网绕杆曲线实时弯曲，颜色跟随当前猫的（变白）毛色
    const snakeGrow = THREE.MathUtils.smoothstep(m, 0.08, 0.52);
    this.cat.snakeBody.update(m, this.catZ, weaveAmp, snakeGrow, snakeCoat);
  }

  private poseRunningPaws(): void {
    const weight = 1 - THREE.MathUtils.smoothstep(this.snakeMorph, 0.02, 0.36);
    if (weight > 0.001) this.cat.paws.pose(this.gait, weight);
    else this.cat.paws.reset();
  }

  private animateCatRunning(dt: number): void {
    const remaining = this.transitionActive ? this.transitionDuration - this.transitionTimer
      : this.wallRun ? Math.max(0, this.wallRun.jumpApexAt + this.wallRun.jumpFallDuration - this.wallRun.time) : 0;
    const airborne = remaining > 0;
    const scale = this.cat.root.scale.x;
    this.gait.advance((this.catX - this.cat.root.position.x) / scale, (this.catZ - this.cat.root.position.z) / scale,
      dt, this.catYaw + this.cat.root.rotation.y, remaining);
    const runCycle = this.gait.phase;
    this.updateSquashSpring(dt);
    this.updateBlink(dt);
    const chompNod = this.updateChomp(dt);

    // 前两拍保留四足踩拍，进入高连击 / 尾段冲刺后迅速展开连续闪电蛇身绕杆穿梭
    const charged = this.isWallFinalAccelActive();
    const targetMorph = charged ? 1.0 : 0;
    this.snakeMorph = THREE.MathUtils.damp(
      this.snakeMorph,
      targetMorph,
      targetMorph > this.snakeMorph ? 18 : 14,
      dt,
    );
    if (this.snakeMorph > 0.01) {
      this.snakeWavePhase += dt * (8.5 + this.speed * 0.55 + this.wallTapRate * 1.45);
    }

    const snakeTuck = this.snakeMorph;

    this.cat.bodyGroup.position.y =
      this.stunned || this.cat.isGlbBacked
        ? 0
        : (1 - Math.cos(2 * runCycle)) * 0.012 * (1 - this.gait.air) * (1 - snakeTuck * 0.75);
    // 蛇形穿防盗网时让 bodyGroup 保持正对街道（yaw→0），使世界坐标绕杆曲线严丝合缝
    this.cat.bodyGroup.rotation.y = this.catYaw * (1 - snakeTuck);
    this.cat.bodyGroup.rotation.z = this.catRoll * (1 - snakeTuck * 0.5);
    // 跳跃俯仰：上升抬头、下落低头；地面奔跑带一点前后起伏
    const vy = dt > 0 ? (this.catY - this.prevCatY) / dt : 0;
    this.prevCatY = this.catY;
    const pitchTarget = airborne
      ? clamp(vy * 0.05, -0.42, 0.42)
      : this.stunned
        ? 0
        : Math.sin(runCycle * 2) * 0.018 * (1 - snakeTuck);
    this.bodyPitch = THREE.MathUtils.damp(this.bodyPitch, pitchTarget, 14, dt);
    this.cat.bodyGroup.rotation.x = this.bodyPitch;
    this.cat.headGroup.rotation.x = chompNod - this.bodyPitch * 0.35;
    this.cat.headGroup.rotation.z = this.stunned ? Math.sin(this.idleTime * 18) * 0.35 : -this.catRoll * 0.5;
    const headZ = THREE.MathUtils.lerp(this.cat.pose.headRestZ, -0.92, snakeTuck);
    const headWeaveAmp = this.getSnakeWeaveAmp(snakeTuck, this.lightningLevel);
    const snakeHeadYaw = Math.atan(snakeWeaveDxDz(this.catZ + headZ, headWeaveAmp)) * 0.62;
    this.cat.headGroup.rotation.y = THREE.MathUtils.lerp(this.catYaw * 0.35, snakeHeadYaw, snakeTuck);

    // 嘴里叼着鱼：弹性弹出后持续微晃；吃鱼时保留到三口吃完
    this.updateMouthFish(dt);

    for (let i = 0; i < this.cat.tailSegments.length; i++) {
      const seg = this.cat.tailSegments[i];
      const swingAmp = this.wallBoost ? 0.62 + this.lightningLevel * 0.2 : 0.34;
      seg.rotation.y = Math.sin(runCycle * 0.65 - i * 0.7) * swingAmp;
      // 尾巴二级动作：随步伐上下甩，起跳 / 落地时跟着身体弹簧滞后摆动
      seg.rotation.x =
        this.cat.tailRestRotX[i] +
        Math.sin(runCycle * 2 - i * 0.8) * 0.12 * (1 - snakeTuck) -
        this.squashVel * 0.02 * (i + 1);
    }

    this.cat.stunGroup.visible = this.stunned;
    if (this.stunned) {
      this.cat.stunGroup.rotation.y += dt * 7.5;
    }

    this.earFlop = this.stunned
      ? Math.sin(this.idleTime * 9) * 0.25
      : Math.sin(runCycle * 2 + 1) * 0.07 * (1 - snakeTuck);
    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.updateGlbAnimation?.({
      dt,
      mode: this.stunned || this.electrocuted ? 'stunned' : 'run',
      gait: this.gait,
      speed: this.speed,
      airborne,
      reducedMotion: this.reducedMotion,
      headYaw: this.cat.headGroup.rotation.y,
      headPitch: this.cat.headGroup.rotation.x,
      headRoll: this.cat.headGroup.rotation.z,
      earBack: this.snakeMorph * (0.48 + this.lightningLevel * 0.3),
      earFlop: this.earFlop,
      snakeMorph: this.snakeMorph,
      lightningLevel: this.lightningLevel,
      catZ: this.catZ,
      weaveAmp: headWeaveAmp,
    });

    this.poseRunningPaws();

    // 柔焦接触阴影圆盘与定位微光圈紧贴当前支撑面（电墙与高速飞檐在下方人行道投出伴随亮金地面锚定圈）
    const supportY = this.onWall && !this.transitionActive ? WORLD_METRICS.WALL_TOP_Y : 0;
    const heightAbove = Math.max(0, this.catY - supportY);
    if (this.onWall && (this.electricWallDashActive || snakeTuck > 0.25)) {
      const sign = this.wallSide === 'right' ? 1 : -1;
      this.catFootHalo.position.set(sign * (WORLD_METRICS.SIDEWALK_OUTER_X - 0.52) - this.catX, 0.036 - this.catY, 0);
      this.catFootHalo.scale.setScalar(1.32);
    } else {
      this.catFootHalo.position.set(0, supportY - this.catY + 0.014, 0);
      this.catFootHalo.scale.setScalar(1);
    }
    this.cat.shadowDisc.position.y = supportY - this.catY + 0.025;
    this.cat.shadowDisc.scale.set(
      clamp(1 - heightAbove * 0.24, 0.42, 1) * THREE.MathUtils.lerp(1, 0.78, snakeTuck),
      clamp(1 - heightAbove * 0.24, 0.42, 1) * THREE.MathUtils.lerp(1, 1.38, snakeTuck),
      1,
    );

    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    if (this.electrocuted) {
      this.cat.root.rotation.y =
        (this.electrocuteSide === 'left' ? 1 : -1) * 0.56 + Math.sin(this.electrocuteShockPhase * 92) * 0.12;
    } else if (this.titleYawBlend > 0) {
      this.titleYawBlend = Math.max(0, this.titleYawBlend - dt / 0.28);
      this.cat.root.rotation.y = -2.42 * (this.titleYawBlend * this.titleYawBlend);
    } else if (this.cat.root.rotation.y !== 0) {
      this.cat.root.rotation.y = 0;
    }
  }

  private animateCatIdle(dt: number): void {
    this.cat.paws.reset();
    this.updateSquashSpring(dt);
    this.updateBlink(dt);
    this.updateChomp(dt);
    const breath = Math.sin(this.idleTime * 3.2);
    this.cat.bodyGroup.position.y = this.caught || this.cat.isGlbBacked ? 0 : Math.max(0, breath * 0.035);
    this.bodyPitch = THREE.MathUtils.lerp(this.bodyPitch, 0, Math.min(1, dt * 8));
    this.cat.bodyGroup.rotation.x = this.bodyPitch;
    if (this.inspectMode) {
      this.cat.bodyGroup.position.y = 0;
      this.cat.bodyGroup.rotation.set(0, 0, 0);
      this.cat.headGroup.rotation.set(0, 0, 0);
      if (this.inspectMode !== 'wall') {
        this.cat.root.rotation.y = 0;
      }
      this.cat.updateGlbAnimation?.({
        dt: 0,
        mode: this.inspectMode === 'wall' ? 'run' : 'inspect',
        speed: this.inspectMode === 'wall' ? 18 : 0,
        airborne: false,
        reducedMotion: true,
        headYaw:
          this.inspectMode === 'wall'
            ? Math.atan(snakeWeaveDxDz(this.catZ - 0.92, this.getSnakeWeaveAmp(1, this.lightningLevel))) * 0.62
            : 0,
        headPitch: 0,
        headRoll: 0,
        earBack: this.inspectMode === 'wall' ? 0.48 + this.lightningLevel * 0.3 : 0,
        earFlop: 0,
        snakeMorph: this.inspectMode === 'wall' ? 1 : 0,
        lightningLevel: this.lightningLevel,
        catZ: this.catZ,
        weaveAmp: this.inspectMode === 'wall' ? this.getSnakeWeaveAmp(1, this.lightningLevel) : 0,
      });
      if (this.inspectMode === 'wall') {
        this.applyCatMorphAndLightning(1, this.lightningLevel);
      }
      return;
    }

    let idleKneadL = 0;
    let idleKneadR = 0;
    let idleBodyRoll = 0;
    let idleTailFlick = 0;
    this.cat.headGroup.rotation.z = 0;
    const calmIdle = this.reducedMotion && !this.forceFullIdleMotion;

    if (this.phase === 'title' && !this.caught) {
      this.syncTitleCatPosition();
      if (this.shopShowcase) {
        // 猫舍 3D 展示台：先正脸偏 3/4 亮相，再柔和旋转让玩家细看每只猫的正/侧/背三视图（无水平晃头）
        const autoSpin = calmIdle ? 0 : this.idleTime * 0.55;
        this.cat.root.rotation.y = -2.85 + this.shopSpinOffset + autoSpin;
        this.cat.headGroup.rotation.x = -0.04;
        this.cat.headGroup.rotation.y = 0;
        this.earFlop = Math.sin(this.idleTime * 2.4) * 0.04;
      } else {
        // 活封面：全猫通用 12.6s 融合循环（4 安静呼吸摇尾 + 2 仰鼻轻嗅与好奇歪头 + 4 留白 + 3 开心踩奶小踏步 + 4 收尾），全程零水平摇头
        this.cat.root.rotation.y = -2.36;
        if (calmIdle) {
          this.cat.headGroup.rotation.set(-0.03, 0.05, 0);
          this.earFlop = 0;
        } else {
          const cycle = this.idleTime % 12.6;
          // 阶段 B（1.60..5.25s）：方案 2 仰鼻嗅香 + 好奇歪头
          let lift = 0;
          if (cycle >= 1.6 && cycle < 1.95) {
            lift = easeOutCubic((cycle - 1.6) / 0.35);
          } else if (cycle >= 1.95 && cycle < 2.95) {
            lift = 1;
          } else if (cycle >= 2.95 && cycle < 3.35) {
            lift = 1 - smooth01((cycle - 2.95) / 0.4);
          }
          const sniffTwitch =
            cycle >= 1.95 && cycle < 2.95
              ? Math.sin((cycle - 1.95) * Math.PI * 6) * 0.036
              : 0;
          let tilt = 0;
          if (cycle >= 3.3 && cycle < 3.68) {
            tilt = easeOutCubic((cycle - 3.3) / 0.38);
          } else if (cycle >= 3.68 && cycle < 4.72) {
            tilt = 1;
          } else if (cycle >= 4.72 && cycle < 5.25) {
            tilt = 1 - smooth01((cycle - 4.72) / 0.53);
          }

          // 阶段 D（7.35..10.15s）：方案 3 开心踩奶小踏步
          if (cycle >= 7.35 && cycle < 10.15) {
            const rel = cycle - 7.35;
            const beat = Math.floor(rel / 0.7);
            const u = (rel - beat * 0.7) / 0.7;
            const pulse = Math.sin(u * Math.PI) ** 1.6;
            if (beat % 2 === 0) {
              idleKneadL = pulse;
            } else {
              idleKneadR = pulse;
            }
          }
          idleBodyRoll = (idleKneadR - idleKneadL) * 0.028;

          const sniffTailFlick =
            cycle >= 1.9 && cycle < 2.85
              ? Math.sin(((cycle - 1.9) / 0.95) * Math.PI) * 0.55
              : 0;
          idleTailFlick = sniffTailFlick + (idleKneadR - idleKneadL) * 0.25;

          this.cat.headGroup.rotation.set(
            -0.03 - lift * 0.155 + sniffTwitch - 0.035 * (idleKneadL + idleKneadR),
            0.05,
            tilt * 0.22,
          );
          this.earFlop =
            Math.sin(this.idleTime * 2.0) * 0.03 +
            lift * 0.05 +
            tilt * 0.04 +
            (idleKneadL + idleKneadR) * 0.035;
        }
      }
    } else {
      this.cat.headGroup.rotation.x = 0;
      this.cat.headGroup.rotation.y = this.caught
        ? Math.sin(this.idleTime * 2.2) * 0.12
        : 0;
    }
    for (let i = 0; i < this.cat.tailSegments.length; i++) {
      const seg = this.cat.tailSegments[i];
      seg.rotation.y = Math.sin(this.idleTime * (this.caught ? 1.6 : 2.8) - i * 0.7) * (this.caught ? 0.12 : 0.28);
      seg.rotation.x = this.cat.tailRestRotX[i] - this.squashVel * 0.02 * (i + 1) + (this.caught ? 0.3 : 0);
    }
    // 翻车后柔褪闪电白光，眩晕金星环始终贴合当前猫头位置（墙上被抓也能自然对准头顶）
    if (this.caught && (this.lightningLevel > 0.005 || this.snakeMorph > 0.01)) {
      this.lightningLevel = Math.max(0, this.lightningLevel - dt * 3.5);
      this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    }
    this.cat.stunGroup.visible = this.caught;
    if (this.cat.stunGroup.visible) {
      this.cat.stunGroup.rotation.y += dt * 5;
    }
    this.cat.boostTrail.visible = false;
    this.cat.lightningGroup.visible = false;
    this.catLightningArcs.root.visible = false;
    this.cat.updateGlbAnimation?.({
      dt,
      mode: this.caught ? 'caught' : 'idle',
      speed: 0,
      airborne: false,
      reducedMotion: calmIdle,
      headYaw: this.cat.headGroup.rotation.y,
      headPitch: this.cat.headGroup.rotation.x,
      headRoll: this.cat.headGroup.rotation.z,
      earBack: this.snakeMorph * 0.48,
      earFlop: this.earFlop,
      snakeMorph: this.snakeMorph,
      lightningLevel: this.lightningLevel,
      catZ: this.catZ,
      weaveAmp: this.getSnakeWeaveAmp(this.snakeMorph, this.lightningLevel),
      idleKneadL,
      idleKneadR,
      idleBodyRoll,
      idleTailFlick,
    });
    this.updateMouthFish(dt);
  }

  /** 身体弹簧（半隐式欧拉，ω≈16 rad/s、阻尼比≈0.45），按体积守恒换算横向缩放 */
  private updateSquashSpring(dt: number): void {
    const stiffness = 260;
    const damping = 14;
    this.squashVel += (-stiffness * this.squash - damping * this.squashVel) * dt;
    this.squash = clamp(this.squash + this.squashVel * dt, -0.35, 0.35);
    const sy = 1 + this.squash;
    const sxz = 1 / Math.sqrt(clamp(sy, 0.6, 1.5));
    this.cat.bodyGroup.scale.set(sxz, sy, sxz);
  }

  /** 每 1.8~5 秒眨一次眼；眩晕眯眼、吃鱼眯眼、翻车闭眼 */
  private updateBlink(dt: number): void {
    if (this.blinkT >= 0) {
      this.blinkT += dt / 0.13;
      if (this.blinkT >= 1) {
        this.blinkT = -1;
        this.blinkTimer = 1.8 + Math.random() * 3.2;
      }
    } else {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) this.blinkT = 0;
    }
    let open = this.blinkT >= 0 ? 1 - Math.sin(this.blinkT * Math.PI) * 0.92 : 1;
    if (this.stunned) open = Math.min(open, 0.32);
    if (this.chompTimer > 0) open = Math.min(open, 0.45);
    if (this.caught) open = 0.12;
    for (const eye of this.cat.eyes) eye.scale.y = open;
  }

  /** 吃鱼三口：头往下点、鱼逐口变小并掉碎屑；返回点头角度 */
  private updateChomp(dt: number): number {
    if (this.chompTimer <= 0) return 0;
    this.chompTimer = Math.max(0, this.chompTimer - dt);
    const progress = 1 - this.chompTimer / 0.62;
    const bites = 3;
    const phase = Math.min(bites - 0.001, progress * bites);
    const bite = Math.floor(phase);
    const local = phase - bite;
    if (bite !== this.chompBite) {
      this.chompBite = bite;
      this.spawnBurst(this.catX, this.catY + 0.7, this.catZ - 0.95, 'crumb', 5, { jitter: 0.2 });
    }
    const remaining = 1 - (bite + Math.min(1, local * 1.6)) / bites;
    this.cat.mouthFish.scale.setScalar(1.26 * Math.max(0.02, remaining));
    if (this.chompTimer <= 0) {
      this.cat.mouthFish.scale.setScalar(1.26);
      this.chompBite = -1;
    }
    return Math.sin(local * Math.PI) * 0.3;
  }

  /** 嘴里当前叼着的物品（鱼/金鱼/面包）：按最后偷取顺序展示并随被抢逐件回退 */
  private updateMouthFish(dt: number): void {
    const chomping = this.chompTimer > 0;
    const item = this.loot.top;
    this.cat.setMouthItem(item ?? (chomping ? 'fish' : null));
    const activeMesh = this.cat.mouthFish.visible
      ? this.cat.mouthFish
      : this.cat.mouthBread.visible
        ? this.cat.mouthBread
        : null;
    if (!activeMesh) return;
    const baseScale = activeMesh === this.cat.mouthBread ? 1.18 : 1.26;
    if (this.mouthFishPop < 1 && !chomping) {
      this.mouthFishPop = Math.min(1, this.mouthFishPop + dt / 0.32);
      activeMesh.scale.setScalar(baseScale * Math.max(0.02, elasticOut(this.mouthFishPop)));
    } else if (!chomping) {
      activeMesh.scale.setScalar(baseScale);
    }
    // 稳定衔在齿间，只让食物两端随脚步轻摆；教学慢动作、跳跃和落地都沿用同一步相。
    const sway = chomping ? Math.sin(this.idleTime * 13) * 0.05
      : Math.sin(this.gait.phase) * 0.026 * (1 - this.gait.air);
    activeMesh.rotation.z = this.reducedMotion ? sway * 0.5 : sway;
  }

  /** 主角橘猫动态嘴部驱动：平时自然闭嘴，喵叫随音频振幅包络张合，啃鱼轻咀嚼，叼鱼微衔 */
  private updateCatMouth(dt: number): void {
    if (this.debugMouthOverride !== null) {
      this.mouthOpen = this.debugMouthOverride;
      this.cat.setMouthOpen?.(this.mouthOpen);
      return;
    }
    let target = this.audio.getMeowMouthOpen();
    if (this.chompTimer > 0) {
      target = Math.max(target, Math.abs(Math.sin(this.chompTimer * 18)) * 0.52);
    } else if (this.loot.top) {
      target = Math.max(target, 0.22);
    }
    const clampedTarget = clamp(target, 0, 1);
    const rate = clampedTarget > this.mouthOpen ? 32 : 18;
    const alpha = dt <= 0 ? 1 : 1 - Math.exp(-dt * rate);
    this.mouthOpen = THREE.MathUtils.lerp(this.mouthOpen, clampedTarget, alpha);
    if (this.mouthOpen < 0.004 && clampedTarget <= 0.001) {
      this.mouthOpen = 0;
    }
    this.cat.setMouthOpen?.(this.mouthOpen);
  }

  private animateStallOwners(stall: StallEntity): void {
    if (stall.vendorRig.bodyGroup.visible) {
      this.animateVendor(stall.vendorRig, stall.animPhase, 'idle');
    }
    if (stall.partner && stall.partner.vendorRig.bodyGroup.visible) {
      this.animateVendor(stall.partner.vendorRig, stall.animPhase + 1.7, 'idle');
    }
  }

  private animateStallsIdle(dt: number): void {
    for (const stall of this.stalls) {
      stall.animPhase += dt * 2.2;
      this.updateStallSpill(stall, dt);
      this.updateStallFishFlop(stall, dt);
      if (stall.vendorState === 'idle') this.animateStallOwners(stall);
      stall.stallRig.baitRing.visible = false;
    }
    for (const p of this.patrols) {
      p.patrolPhase += dt * 1.2;
      if (p.rig.bodyGroup.visible) this.animateVendor(p.rig, p.patrolPhase * 2, 'walk');
    }
  }

  /** 宣传封面 3D 名场面摆拍模式（前斜方回拍：叼鱼闪电哈基米迎面绕杆疾驰 + 鱼盆翻飞 + 商贩正脸举扫帚狂追） */
  setupCoverShowcase(mode: 'wide' | 'square' | 'auntie' | 'auntieTop' = 'wide'): void {
    this.resetWorld('title', false);
    this.coverShowcase = true;
    this.coverShowcaseMode = mode;

    // 沿回拍视线（+Z 远方）多铺数段街道，彻底消除远处马路尽头切口，形成无限纵深暖阳街巷
    for (let i = 0; i < this.segments.length; i++) {
      const z = WORLD_METRICS.SEGMENT_LENGTH * (4.5 - i);
      this.segments[i].z = z;
      this.segments[i].group.position.set(0, 0, z);
    }
    // 远景铺几朵奶油白云点缀暖阳天空
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.z = 16 + i * 26;
      c.y = 14 + (i % 3) * 2.2;
      c.baseX = i % 2 === 0 ? -9 : 11;
      c.mesh.position.set(c.baseX, c.y, c.z);
    }

    // 1. 左侧鱼摊在 z = -11.4：木鱼盆腾空倾覆 + 双蓝鱼飞出，红白棚位于哈基米后方绝不遮挡
    const fishStall = this.stalls[0];
    if (fishStall) {
      this.applyStallPlan(fishStall, { seq: 0, kind: 'fish', side: 'left', variant: 0 });
      this.placeStall(fishStall, -11.4);
      fishStall.intact = false;
      fishStall.stallRig.stolenFish.visible = false;
      fishStall.stallRig.baitRing.visible = true;
      fishStall.spillActive = true;
      fishStall.spillTime = 0.24;
      this.updateStallSpill(fishStall, 0.001);

      // 鱼摊老板正面朝向镜头方向：贴着墙根怒目粗眉、头顶大红「!」完整露出、高举扫帚挥拍
      fishStall.vendorState = 'chasing';
      fishStall.vendorX = -4.55;
      fishStall.vendorZ = -13.65;
      fishStall.vendorRig.root.position.set(fishStall.vendorX, 0, fishStall.vendorZ);
      fishStall.vendorRig.root.rotation.y = Math.atan2(
        -WORLD_METRICS.WALL_CENTER_X - fishStall.vendorX,
        -16.75 - fishStall.vendorZ,
      );
      fishStall.vendorRig.angryBrows.visible = true;
      fishStall.vendorRig.alertMark.visible = true;
      fishStall.vendorRig.alertMark.scale.setScalar(1.48);
      this.animateVendor(fishStall.vendorRig, 1.35, 'chase', { alertPop: 0.72, reachUp: true });
      this.spawnBurst(fishStall.vendorX, 2.55, fishStall.vendorZ, 'steam', 6, { jitter: 0.35 });
    }

    // 2. 右侧水果摊、远方街道上的蔬菜/面包摊与草帽挑担路人共同入画
    const fruitStall = this.stalls[1];
    if (fruitStall) {
      this.applyStallPlan(fruitStall, { seq: 1, kind: 'fruit', side: 'right', variant: 0 });
      this.placeStall(fruitStall, -14.8);
      this.animateVendor(fruitStall.vendorRig, 0.45, 'idle');
    }
    if (this.stalls[2]) this.placeStall(this.stalls[2], 6.5);
    if (this.stalls[3]) this.placeStall(this.stalls[3], 14.5);
    if (this.stalls[4]) this.placeStall(this.stalls[4], 29.5);
    const patrol0 = this.patrols[0];
    if (patrol0) {
      patrol0.x = 0.95;
      patrol0.z = -9.6;
      patrol0.rig.root.position.set(patrol0.x, 0, patrol0.z);
      patrol0.rig.root.rotation.y =
        this.coverShowcaseMode === 'auntie' || this.coverShowcaseMode === 'auntieTop'
          ? Math.PI
          : Math.PI - 0.18;
      this.animateVendor(patrol0.rig, 0.9, 'walk');
    }

    // 3. 哈基米叼着超大金鱼在左侧白墙防盗网化作电光连续蛇形迎面疾驰（保留奶橘脸蛋辨识度 + 亮白电光）
    this.onWall = true;
    this.wallSide = 'left';
    this.wallBoost = true;
    this.loot.push('gold');
    this.snakeMorph = 1;
    this.lightningLevel = 0.42;
    this.catX = -WORLD_METRICS.WALL_CENTER_X;
    this.catY = WORLD_METRICS.WALL_TOP_Y;
    this.catZ = -16.75;
    this.cameraAnchorZ = -13.5;
    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    this.cat.root.rotation.set(0, 0, 0);
    this.cat.setMouthItem('gold');
    this.cat.mouthFish.scale.setScalar(1.62);
    this.cat.mouthFish.rotation.z = 0.14;
    this.applyCatMorphAndLightning(1, this.lightningLevel);
    this.cat.boostTrail.visible = true;
    this.cat.boostTrail.scale.set(1.22, 1, 1.55);
    this.cat.lightningGroup.visible = true;
    this.cat.shadowDisc.position.y = 0.025;
    this.spawnBurst(this.catX, this.catY + 0.62, this.catZ + 0.55, 'lightning', 24, {
      jitter: 0.72,
      sizeScale: 0.75,
    });
    this.spawnBurst(-3.3, 1.35, -11.4, 'ice', 14, { jitter: 0.55 });
    this.fx.update(0.05);

    this.updateCamera(1);
    this.updateQuantizedSunShadow();
  }

  /** 高角度 3D 俯视追尾视角；标题态切换为低角度 3/4 暖阳街角活封面并支持一镜到底推升 */
  private updateCamera(dt: number, anchorStepZ = 0): void {
    const aspect = Math.max(0.4, this.camera.aspect);
    const portraitFactor = clamp((1.15 - aspect) / 0.65, 0, 1);

    if (this.inspectMode) {
      if (this.inspectMode === 'front') {
        this.cameraBasePos.set(0, 0.92, -2.95);
        this.cameraTarget.set(0, 0.66, -0.15);
        this.camera.fov = 36;
      } else if (this.inspectMode === 'side') {
        this.cameraBasePos.set(-3.15, 0.9, 0.05);
        this.cameraTarget.set(0, 0.62, 0.05);
        this.camera.fov = 36;
      } else if (this.inspectMode === 'back') {
        this.cameraBasePos.set(0, 0.95, 2.95);
        this.cameraTarget.set(0, 0.64, 0.05);
        this.camera.fov = 36;
      } else {
        this.cameraBasePos.set(-2.9, WORLD_METRICS.WALL_TOP_Y + 1.5, -15.4);
        this.cameraTarget.set(-WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y + 0.35, -11.6);
        this.camera.fov = 40;
      }
      this.camera.position.copy(this.cameraBasePos);
      this.camera.lookAt(this.cameraTarget);
      this.camera.updateProjectionMatrix();
      this.cameraInitialized = true;
      return;
    }

    if (this.coverShowcase) {
      if (this.coverShowcaseMode === 'square') {
        this.cameraBasePos.set(0.9, 4.9, -23.1);
        this.cameraTarget.set(-3.75, 2.25, -13.6);
        this.camera.fov = 45;
      } else if (this.coverShowcaseMode === 'auntie') {
        // QA 专用：挑担阿姨正面平视特写（?coverShot=auntie）
        const p = this.patrols[0];
        const px = p ? p.x : 0.95;
        const pz = p ? p.z : -9.6;
        this.cameraBasePos.set(px, 1.3, pz - 4.6);
        this.cameraTarget.set(px, 1.1, pz);
        this.camera.fov = 34;
      } else if (this.coverShowcaseMode === 'auntieTop') {
        // QA 专用：挑担阿姨顶部俯视特写（?coverShot=auntieTop）
        const p = this.patrols[0];
        const px = p ? p.x : 0.95;
        const pz = p ? p.z : -9.6;
        this.cameraBasePos.set(px, 5.1, pz - 1.1);
        this.cameraTarget.set(px, 1.25, pz);
        this.camera.fov = 36;
      } else {
        this.cameraBasePos.set(2.05, 4.7, -23.8);
        this.cameraTarget.set(-3.2, 2.1, -13.4);
        this.camera.fov = 43;
      }
      this.camera.position.copy(this.cameraBasePos);
      this.camera.lookAt(this.cameraTarget);
      this.camera.updateProjectionMatrix();
      this.cameraInitialized = true;
      return;
    }

    let desiredFov: number;
    if (this.phase === 'title') {
      if (this.shopShowcase) {
        // 猫舍 3D 展示台特写视角：猫咪位于画面上半区 C 位，为底部猫舍抽屉留足呼吸空间
        const sway = this.reducedMotion ? 0 : Math.sin(this.idleTime * 0.5) * 0.14;
        this.desiredCamPos.set(
          THREE.MathUtils.lerp(0.32, 0.18, portraitFactor) + sway,
          THREE.MathUtils.lerp(1.48, 1.62, portraitFactor),
          THREE.MathUtils.lerp(3.65, 4.45, portraitFactor),
        );
        this.desiredCamTarget.set(
          0,
          THREE.MathUtils.lerp(0.24, 0.08, portraitFactor),
          -0.05,
        );
        desiredFov = THREE.MathUtils.lerp(38, 44, portraitFactor);
      } else {
        // 活封面低角度 3/4 暖阳街角轻缓晃镜：顶部留天空红瓦放手绘 Logo，中下 C 位给回眸哈基米
        const sway = this.reducedMotion || this.freezeTitleCameraSway ? 0 : Math.sin(this.idleTime * 0.45) * 0.46;
        const bob = this.reducedMotion || this.freezeTitleCameraSway ? 0 : Math.cos(this.idleTime * 0.65) * 0.1;
        this.desiredCamPos.set(
          THREE.MathUtils.lerp(2.2, 1.22, portraitFactor) + sway * (1 - portraitFactor * 0.72),
          THREE.MathUtils.lerp(4.45, 4.85, portraitFactor) + bob,
          THREE.MathUtils.lerp(7.35, 7.75, portraitFactor),
        );
        this.desiredCamTarget.set(
          THREE.MathUtils.lerp(-0.2, -0.1, portraitFactor),
          THREE.MathUtils.lerp(0.18, 0.85, portraitFactor),
          THREE.MathUtils.lerp(-3.2, -5.2, portraitFactor),
        );
        desiredFov = THREE.MathUtils.lerp(44, 57, portraitFactor);
      }
    } else if (this.finaleCutsceneActive) {
      // 第 10 关终章电影级运镜：从高位俯拍压低至贴近视频首帧的石洞低机位，目送橘猫钻入老石洞
      const p = clamp(this.finaleCutsceneTime / 3.4, 0, 1);
      const easeP = 1 - Math.pow(1 - p, 2.4);
      const camY = THREE.MathUtils.lerp(4.4 + portraitFactor * 1.3, 1.06 + portraitFactor * 0.24, easeP);
      const camDist = THREE.MathUtils.lerp(7.6 + portraitFactor * 2.2, 3.15 + portraitFactor * 1.15, easeP);
      this.desiredCamPos.set(
        this.catX * 0.25,
        camY,
        Math.max(this.finalePortalZ + 1.45, this.catZ + camDist),
      );
      this.desiredCamTarget.set(
        0,
        THREE.MathUtils.lerp(0.88, 0.78, easeP),
        this.finalePortalZ - 0.35,
      );
      desiredFov = THREE.MathUtils.lerp(46 + portraitFactor * 12, 38 + portraitFactor * 8, easeP);
    } else if (this.bossIntroActive) {
      // 第 10 关开场镜头：前 1.75s 在猫前方回看正后方总管单腿跺脚特写，1.75~2.85s 镜头向右螺旋上升至标准游戏俯视角
      const closePosX = -portraitFactor * 0.35;
      const closePosY = 2.12 + portraitFactor * 0.38;
      const closePosZ = this.catZ + 2.45;
      const closeTargetY = 1.88;
      const closeTargetZ = this.catZ + 8.6;
      const closeFov = THREE.MathUtils.lerp(50, 60, portraitFactor);

      const streetPosX = this.catX * (0.34 - portraitFactor * 0.08);
      const streetPosY = 16.2 + portraitFactor * 4.2;
      const streetPosZ = this.cameraAnchorZ + 12.2 + portraitFactor * 3.6;
      const streetTargetX = this.catX * (0.26 - portraitFactor * 0.06);
      const streetTargetY = 1.1;
      const streetTargetZ = this.cameraAnchorZ - 3.8 - portraitFactor * 1.4;
      const streetFov = 46 + portraitFactor * 20;

      const u = smooth01((this.bossIntroTime - 1.75) / 1.1);
      const angle = u * Math.PI;
      const swingX = Math.sin(angle) * (6.8 + portraitFactor * 1.4);
      const swingZ = Math.sin(angle) * 1.8;

      this.desiredCamPos.set(
        THREE.MathUtils.lerp(closePosX, streetPosX, u) + swingX,
        THREE.MathUtils.lerp(closePosY, streetPosY, Math.pow(u, 0.86)),
        THREE.MathUtils.lerp(closePosZ, streetPosZ, u) + swingZ,
      );
      this.desiredCamTarget.set(
        THREE.MathUtils.lerp(0, streetTargetX, u) + Math.sin(angle) * 3.6,
        THREE.MathUtils.lerp(closeTargetY, streetTargetY, u),
        THREE.MathUtils.lerp(closeTargetZ, streetTargetZ, u),
      );
      desiredFov = THREE.MathUtils.lerp(closeFov, streetFov, u);
    } else {
      // 上墙后镜头柔和偏向上墙一侧并略微拉近聚焦：既让白墙穿防盗网与闪电猫更居中醒目，又保留完整街道与摊位预判视野
      const onWall = this.onWall;
      const ropeCrossing = Boolean(this.wallRun?.ropeCrossing);
      const calmCam = this.reducedMotion || this.reduceFlashing || !this.cameraShakeEnabled;
      const catnipGround = !onWall && this.catnipState.frenzyTimer > 0 && !this.stunned;
      const frenzyBoostFov = catnipGround ? (calmCam ? 2.4 : 7.0) : 0;
      const boostPull = catnipGround
        ? 1.0 + this.lightningLevel * 0.9
        : this.wallBoost
          ? (onWall ? 0.45 + this.lightningLevel * 0.75 : 1.1 + this.lightningLevel * 1.1)
          : 0;
      const wallExtraY = WORLD_METRICS.WALL_TOP_Y - 2.15;
      const wallLift = onWall ? (ropeCrossing ? -1.1 : -2.1) + wallExtraY + portraitFactor * 0.35 : 0;
      const wallPullZ = onWall ? -1.7 + portraitFactor * 0.35 : 0;
      const posTrackX = onWall ? (ropeCrossing ? 0.36 : 0.58) - portraitFactor * 0.1 : 0.34 - portraitFactor * 0.08;
      const targetTrackX = onWall ? (ropeCrossing ? 0.38 : 0.62) - portraitFactor * 0.08 : 0.26 - portraitFactor * 0.06;
      this.desiredCamPos.set(
        this.catX * posTrackX,
        16.2 + wallLift + portraitFactor * 4.2,
        this.cameraAnchorZ + 12.2 + wallPullZ + boostPull + portraitFactor * 3.6,
      );
      this.desiredCamTarget.set(
        this.catX * targetTrackX,
        onWall ? WORLD_METRICS.WALL_TOP_Y + 0.1 : 1.1,
        this.cameraAnchorZ - (onWall ? 3.9 : 3.8) - portraitFactor * 1.4,
      );
      // 被抓或 Outrage Fever 爆发微距聚焦：镜头柔和朝猫咪推近
      const feverZoom = this.outrageFeverFreezeTimer > 0 && !this.reducedMotion ? (this.outrageFeverFreezeTimer / 0.42) * 0.18 : 0;
      const zoom = Math.max(this.reducedMotion ? 0 : easeOutCubic(this.catchZoom) * 0.24, feverZoom);
      if (zoom > 0) {
        this.focusVec.set(this.catX, this.catY + 0.6, this.catZ);
        this.desiredCamPos.lerp(this.focusVec, zoom);
        this.desiredCamTarget.lerp(this.focusVec, zoom * 1.5);
      }
      const baseFov = 46 + portraitFactor * 20;
      const endlessSpeedFov = this.isEndlessMode()
        ? clamp((this.speedMultiplier - 1) * 4.5, 0, 7)
        : 0;
      const wallFocusFov = onWall ? (ropeCrossing ? 0.5 : -3.5) : 0;
      const wallComboFov = onWall ? Math.min(4, this.wallCombo * 0.8) * (calmCam ? 0.38 : 1) : 0;
      const perfectDashFov = !onWall && this.perfectDashTimer > 0 ? (calmCam ? 1.2 : 3.2) : 0;
      desiredFov =
        baseFov +
        wallFocusFov +
        wallComboFov +
        perfectDashFov +
        frenzyBoostFov +
        endlessSpeedFov +
        (this.wallBoost ? (onWall ? (calmCam ? 1.2 : 2.0) + this.lightningLevel * (calmCam ? 1.4 : 3.0) : 3.5 + this.lightningLevel * 4.5) : 0) -
        (this.reducedMotion ? 0 : easeOutCubic(this.catchZoom) * 4);
    }

    if (this.titleIntroTimer > 0) {
      this.titleIntroTimer = Math.max(0, this.titleIntroTimer - dt);
    }
    const followRate = this.finaleCutsceneActive ? 3.4 : this.bossIntroActive ? 26 : this.titleIntroTimer > 0 ? 4.8 : 8.5;
    const decay = dt * followRate;
    const alpha = dt >= 1 ? 1 : -Math.expm1(-decay);
    if (!this.cameraInitialized || dt >= 1) {
      this.cameraBasePos.copy(this.desiredCamPos);
      this.cameraTarget.copy(this.desiredCamTarget);
      this.cameraInitialized = true;
    } else {
      this.cameraBasePos.lerp(this.desiredCamPos, alpha);
      this.cameraTarget.lerp(this.desiredCamTarget, alpha);
      if (decay > 0 && anchorStepZ !== 0 && this.phase === 'playing' && !this.finaleCutsceneActive && !this.bossIntroActive) {
        // 街道在一帧内持续前进。对这段匀速位移积分，长短帧交替也能保持相同跟随距离。
        const correction = anchorStepZ * (1 - alpha - alpha / decay);
        this.cameraBasePos.z += correction;
        this.cameraTarget.z += correction;
      }
    }
    // 震动与二阶弹簧物理地震只叠加在显示位置上，不污染跟随状态
    const quakeMul = this.cameraShakeEnabled && !this.reducedMotion ? 1 : 0;
    const quakeY = this.quakeState.y * quakeMul;
    const quakePitch = this.quakeState.pitch * quakeMul;
    this.camera.position.copy(this.cameraBasePos).add(this.shake.offset);
    this.camera.position.y += quakeY;
    this.camera.lookAt(this.cameraTarget.x, this.cameraTarget.y + quakeY * 0.45, this.cameraTarget.z);
    if (quakePitch !== 0) this.camera.rotateX(quakePitch);
    if (this.shake.roll !== 0) this.camera.rotateZ(this.shake.roll);

    if (Math.abs(this.camera.fov - desiredFov) > 0.05) {
      const fovRate = this.finaleCutsceneActive ? 3.2 : this.titleIntroTimer > 0 ? 4.8 : 6;
      const fovAlpha = dt >= 1 ? 1 : -Math.expm1(-dt * fovRate);
      this.camera.fov = THREE.MathUtils.lerp(
        this.camera.fov,
        desiredFov,
        fovAlpha,
      );
      this.camera.updateProjectionMatrix();
    }
    const fogFar = this.scene.fog instanceof THREE.Fog ? this.scene.fog.far : 132;
    const horizonDist = Math.max(108, fogFar + 8);
    const horizonScale = horizonDist / 94;
    this.horizonBackdrop.group.scale.set(horizonScale, Math.min(1.55, horizonScale * 0.94), 1);
    if (this.bossIntroActive && this.cameraTarget.z > this.cameraBasePos.z) {
      this.horizonBackdrop.group.position.set(0, 0, this.cameraAnchorZ + horizonDist);
      this.horizonBackdrop.group.rotation.y = Math.PI;
      this.horizonBackdrop.setFacingReversed(true);
    } else {
      this.horizonBackdrop.group.position.set(0, 0, this.cameraAnchorZ - horizonDist);
      this.horizonBackdrop.group.rotation.y = 0;
      this.horizonBackdrop.setFacingReversed(false);
    }
    this.syncDynamicFillLight();
  }

  private attachCatAccessories(): void {
    this.cat.root.add(this.catLightningArcs.root);
    this.cat.root.add(this.catFootHalo);
  }

  /**
   * 复用场景常驻第三盏平行补光与主角微光定位圈（恒定三灯不触发着色器重编）：
   * - Lv10 Boss 开场特写期间反打暖金面光（配合背后冷月主光勾勒轮廓光），消除逆光黑脸；
   * - 标题页紫夜/夕照预览沿街轴轻提亮左下角待机橘猫，同时避免侧向洗亮前景白墙；
   * - 游玩态启用脚下柔光定位环，增强默认橘猫在昼夜赛道中的前景分离度。
   */
  private syncDynamicFillLight(): void {
    const baseZ = this.cameraAnchorZ - 2;
    this.fillTargetPos.set(0, 0, baseZ);
    this.fillSourcePos.set(12, 13, baseZ + 16);
    const baseIntensity =
      this.baseFillIntensity * (1 - 0.30 * this.titleNightDimFactor) +
      (this.finaleCutsceneActive ? this.finaleFillBoost : 0);

    if (this.bossIntroActive) {
      const introW = 1 - smooth01((this.bossIntroTime - 1.65) / 1.05);
      if (introW > 0.001) {
        this.fillTargetGoal.set(this.bossX, 1.55, this.bossZ);
        this.fillSourceGoal.set(this.bossX - 4.0, 4.8, this.bossZ - 10.5);
        this.fillTargetPos.lerp(this.fillTargetGoal, introW);
        this.fillSourcePos.lerp(this.fillSourceGoal, introW);
        this.fillLight.color.copy(this.baseFillColor).lerp(this.introKeyColor, introW);
        this.fillLight.intensity = THREE.MathUtils.lerp(baseIntensity, 1.85, introW);
      } else {
        this.fillLight.color.copy(this.baseFillColor);
        this.fillLight.intensity = baseIntensity;
      }
    } else if (
      this.phase === 'title' &&
      !this.shopShowcase &&
      !this.coverShowcase &&
      !this.inspectMode &&
      this.lastNightFactor > 0.05
    ) {
      const w = this.lastNightFactor;
      const cx = this.cat.root.position.x;
      const cz = this.cat.root.position.z;
      this.fillTargetGoal.set(cx, 0.72, cz);
      this.fillSourceGoal.set(cx + 1.8, 5.4, cz + 9.8);
      this.fillTargetPos.lerp(this.fillTargetGoal, w * 0.88);
      this.fillSourcePos.lerp(this.fillSourceGoal, w * 0.88);
      this.fillLight.color.copy(this.baseFillColor).lerp(this.titleDuskCatColor, w * 0.65);
      this.fillLight.intensity = THREE.MathUtils.lerp(baseIntensity, Math.max(baseIntensity, 0.82), w);
    } else {
      this.fillLight.color.copy(this.baseFillColor);
      this.fillLight.intensity = baseIntensity;
    }

    this.fillTarget.position.copy(this.fillTargetPos);
    this.fillLight.position.copy(this.fillSourcePos);
    this.fillTarget.updateMatrixWorld();

    // 同步夜间街灯近距暖光强度（白昼严密归零，零光源增删重编译）
    const rimStrength =
      this.lastNightFactor > 0.05
        ? (this.bossIntroActive ? 0.42 : 0.94) * this.lastNightFactor
        : 0;
    NIGHT_RIM_UNIFORM.value = rimStrength;

    const showHalo =
      this.phase === 'playing' &&
      !this.coverShowcase &&
      !this.inspectMode &&
      !this.bossIntroActive &&
      !this.finaleCutsceneActive;
    if (this.catFootHalo.visible !== showHalo) {
      this.catFootHalo.visible = showHalo;
    }
    if (showHalo) {
      this.catFootHaloMat.opacity = THREE.MathUtils.lerp(
        this.onWall ? 0.20 : 0.26,
        this.onWall ? 0.42 : 0.62,
        this.lastNightFactor,
      );
      if (!this.onWall && !this.transitionActive) {
        this.catFootHalo.position.y = -this.catY + 0.014;
      }
    }
  }

  private updateQuantizedSunShadow(): void {
    this.syncDynamicFillLight();
    const isHorizonView =
      this.phase === 'title' ||
      this.coverShowcase ||
      this.finaleCutsceneActive ||
      this.titleIntroTimer > 0.01;
    const windows = computeViewCullingWindows(this.camera.aspect, isHorizonView, WORLD_METRICS.SEGMENT_LENGTH);
    // 将 96m 阴影视锥盒中心前移至镜头前上方，使投影覆盖屏幕最底端至屏幕最顶边之外（并拉远平行光源 2.5x 防高屋顶被 near 裁影）
    const forwardLead = windows.forwardLead;
    const center = this.shadowCenter.set(0, 0, this.cameraAnchorZ - forwardLead);
    const texelSize = this.shadowSpan / this.shadowMapSize;
    const x = center.dot(this.lightRight);
    const y = center.dot(this.lightUp);
    const z0 = center.dot(this.lightForward);
    const qx = Math.round(x / texelSize) * texelSize;
    const qy = Math.round(y / texelSize) * texelSize;

    const snapped = this.shadowSnapped
      .set(0, 0, 0)
      .addScaledVector(this.lightRight, qx)
      .addScaledVector(this.lightUp, qy)
      .addScaledVector(this.lightForward, z0);

    this.sunTarget.position.copy(snapped);
    this.sunLight.position
      .copy(snapped)
      .addScaledVector(this.sunBaseOffset, SHADOW_AND_CULLING_POLICY.sunDistanceScale);
    this.sunTarget.updateMatrixWorld();
    this.syncVendorShadowDetail(windows);
  }

  /**
   * 统一管理全视距街段、摊位与角色的远雾剔除与实时太阳阴影投射（castShadow）：
   * - 将可见性与阴影激活阈值统一推至屏幕顶边视锥之外（与 96m 阴影视锥盒对齐），消除任何画面内阴影截断或元素后刷；
   * - 取消对近景商贩/追兵的实时阴影人数限额，确保同框角色与路人进入画面瞬间即携带完整太阳斜影。
   */
  private syncVendorShadowDetail(
    windows = computeViewCullingWindows(
      this.camera.aspect,
      this.phase === 'title' || this.coverShowcase || this.finaleCutsceneActive || this.titleIntroTimer > 0.01,
      WORLD_METRICS.SEGMENT_LENGTH,
    ),
  ): void {
    const camZ = this.camera.position.z;
    const reverseBossCam = this.bossIntroActive && this.cameraTarget.z > this.cameraBasePos.z;
    const {
      maxStallDz,
      maxVendorDz,
      maxShadowDz,
      limitSegDz: limitDz,
      minBehindSegDz: minBehindDz,
      segShadowDz,
      buntingFarDz,
    } = windows;
    let proxySlotCount = 0;
    let totalProxyCandidates = 0;
    const applyDetail = (rig: VendorRig, forceActive: boolean, allowShadow = true, isBoss = false): void => {
      const dz = reverseBossCam ? rig.root.position.z - camZ : camZ - rig.root.position.z;
      const inDrawRange = forceActive || (dz >= -10 && dz <= maxVendorDz);
      if (rig.bodyGroup.visible !== inDrawRange) {
        rig.bodyGroup.visible = inDrawRange;
      }
      if (rig.contactShadow && rig.contactShadow.visible !== inDrawRange) {
        rig.contactShadow.visible = inDrawRange;
      }
      const shouldCast =
        allowShadow && rig.root.visible && inDrawRange && (forceActive || (dz >= -10 && dz <= maxShadowDz));
      if (rig.isGlbBacked) {
        // 高面 SkinnedMesh 改由单一实例化人形阴影代理池投射太阳斜影，关闭高面蒙皮 Shadow Pass（砍 6.7 万蒙皮面）
        if (rig.bodyGroup.userData.shadowEnabled !== false) {
          rig.bodyGroup.userData.shadowEnabled = false;
          if (rig.shadowMeshes && rig.shadowMeshes.length > 0) {
            for (const mesh of rig.shadowMeshes) {
              mesh.castShadow = false;
            }
          } else {
            rig.bodyGroup.traverse((node) => {
              const mesh = node as THREE.Mesh;
              if (mesh.isMesh) mesh.castShadow = false;
            });
          }
        }
        rig.bodyGroup.userData.shadowProxyActive = shouldCast;
        if (shouldCast) {
          totalProxyCandidates++;
          if (proxySlotCount < this.vendorShadowProxySlots.length) {
            const slot = this.vendorShadowProxySlots[proxySlotCount++];
            const sx = Math.abs(rig.root.scale.x || 1);
            const sy = Math.abs(rig.root.scale.y || 1);
            const bx = Math.abs(rig.bodyGroup.scale.x || 1);
            const by = Math.abs(rig.bodyGroup.scale.y || 1);
            slot.x = rig.root.position.x + rig.bodyGroup.position.x * sx;
            slot.y = Math.max(0, rig.root.position.y + rig.bodyGroup.position.y * sy);
            slot.z = rig.root.position.z + rig.bodyGroup.position.z * sx;
            slot.yaw = rig.root.rotation.y + rig.bodyGroup.rotation.y;
            slot.scaleXZ = sx * bx * (isBoss ? 1.18 : 1.0);
            slot.scaleY = sy * by * (isBoss ? 1.12 : 1.0);
          }
        }
        return;
      }
      rig.bodyGroup.userData.shadowProxyActive = false;
      if (rig.bodyGroup.userData.shadowEnabled !== shouldCast) {
        rig.bodyGroup.userData.shadowEnabled = shouldCast;
        if (rig.shadowMeshes && rig.shadowMeshes.length > 0) {
          for (const mesh of rig.shadowMeshes) {
            mesh.castShadow = shouldCast;
          }
        } else {
          rig.bodyGroup.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (mesh.isMesh && !mesh.userData?.noCastShadow) {
              mesh.castShadow = shouldCast;
            }
          });
        }
      }
    };
    for (let i = 0; i < this.stalls.length; i++) {
      const s = this.stalls[i];
      const stallDz = reverseBossCam ? s.z - camZ : camZ - s.z;
      const stallVis =
        this.coverShowcase || (stallDz >= -10 && stallDz <= maxStallDz);
      if (s.stallRig.root.visible !== stallVis) {
        s.stallRig.root.visible = stallVis;
      }
      if (stallVis) {
        const shouldCastStall =
          this.coverShowcase || (stallDz >= -10 && stallDz <= maxShadowDz);
        if (s.stallRig.root.userData.shadowEnabled !== shouldCastStall) {
          s.stallRig.root.userData.shadowEnabled = shouldCastStall;
          const cachedCasters = s.stallRig.root.userData.shadowCasters as THREE.Mesh[] | undefined;
          if (cachedCasters) {
            for (const mesh of cachedCasters) mesh.castShadow = shouldCastStall;
          } else {
            s.stallRig.root.traverse((node) => {
              const mesh = node as THREE.Mesh;
              if (
                mesh.isMesh &&
                mesh !== s.stallRig.baitRing &&
                mesh.material !== this.mats.contactShadow &&
                !mesh.name.startsWith('stall-sign-') &&
                !mesh.userData?.noCastShadow
              ) {
                mesh.castShadow = shouldCastStall;
              }
            });
          }
        }
        const showProps = true;
        const isSpilled = Boolean(s.spillActive || s.frenzyFlipped);
        if (s.stallRig.root.userData.propsVisible !== showProps || s.stallRig.root.userData.spilledVisualMode !== isSpilled) {
          s.stallRig.root.userData.propsVisible = showProps;
          s.stallRig.root.userData.spilledVisualMode = isSpilled;
          s.stallRig.setSpilledVisualMode(isSpilled);
        }
      }
      const borrowed = this.chaserAtStall.has(s);
      const canStallCast =
        this.coverShowcase || (!borrowed && stallDz >= -10 && stallDz <= maxShadowDz);
      applyDetail(s.vendorRig, borrowed || s.vendorState !== 'idle' || this.coverShowcase, canStallCast);
      if (s.partner) {
        const partnerBorrowed = this.chaserAtStall.has(s.partner);
        const canPartnerCast =
          this.coverShowcase || (!partnerBorrowed && stallDz >= -10 && stallDz <= maxShadowDz);
        applyDetail(s.partner.vendorRig, partnerBorrowed || this.coverShowcase, canPartnerCast);
      }
    }
    for (let i = 0; i < this.patrols.length; i++) {
      const p = this.patrols[i];
      const dz = reverseBossCam ? p.z - camZ : camZ - p.z;
      applyDetail(p.rig, this.coverShowcase, this.coverShowcase || (dz >= -10 && dz <= maxShadowDz));
    }
    if ((this.bossActive || this.bossIntroActive) && this.bossRig) {
      applyDetail(this.bossRig, true, true, true);
    }
    for (let i = 0; i < this.chasers.length; i++) {
      const c = this.chasers[i];
      if (!c.view || !c.view.rig.root.visible) continue;
      const dz = reverseBossCam ? c.view.rig.root.position.z - camZ : camZ - c.view.rig.root.position.z;
      applyDetail(c.view.rig, true, dz >= -10 && dz <= maxShadowDz);
    }
    this.vendorShadowProxyPool.updateFromSlots(this.vendorShadowProxySlots, totalProxyCandidates);
    const segLen = WORLD_METRICS.SEGMENT_LENGTH;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const segDz = reverseBossCam ? seg.z - camZ : camZ - seg.z;
      const segVis = this.coverShowcase || (segDz >= minBehindDz && segDz <= limitDz);
      if (seg.group.visible !== segVis) {
        seg.group.visible = segVis;
      }
      if (segVis) {
        const segCast =
          this.coverShowcase ||
          (segDz >= -segLen && segDz <= segShadowDz);
        if (seg.group.userData.shadowEnabled !== segCast) {
          seg.group.userData.shadowEnabled = segCast;
          const casters = seg.group.userData.shadowCasters as THREE.Object3D[] | undefined;
          if (casters) {
            for (const m of casters) m.castShadow = segCast;
          }
        }
        const showFences = true;
        if (seg.group.userData.fencesVisible !== showFences) {
          seg.group.userData.fencesVisible = showFences;
          const fences = seg.group.userData.fenceInsts as THREE.Object3D[] | undefined;
          if (fences) {
            for (const f of fences) f.visible = showFences;
          }
        }
        // 全场景 9 段仅 36 张无阴影墙画，只要街段可见则全程保持可见，彻底消除画面内“空墙后刷出画”
        const showMurals = true;
        if (seg.group.userData.muralsVisible !== showMurals) {
          seg.group.userData.muralsVisible = showMurals;
          const decals = seg.group.userData.muralDecals as THREE.Object3D[] | undefined;
          if (decals) {
            for (const m of decals) m.visible = showMurals;
          }
        }
        const bunting = seg.group.userData.buntingGroup as THREE.Object3D | undefined;
        if (bunting) {
          const hideForTitle = this.phase === 'title' && !this.shopShowcase && segDz < 27 && segDz > -18;
          const hideForFar = !this.coverShowcase && segDz > buntingFarDz;
          const showBunting = !(hideForTitle || hideForFar);
          if (bunting.visible !== showBunting) {
            bunting.visible = showBunting;
          }
        }
      }
    }
  }

  markFrameRendered(): void {
    this.frameCount += 1;
    if (!this.ready && this.frameCount >= 1) {
      this.ready = true;
    }
  }

  getProbeSnapshot(viewportW: number, viewportH: number, dpr: number): GameProbeSnapshot {
    const chasingCount = this.activeChaserCount;
    const cfg = this.currentLevelConfig;
    const startCountdown = this.currentStartCountdownValue();
    const inFinalTenSeconds =
      this.phase === 'playing' &&
      !this.levelClearPending &&
      cfg.timeLimitSec > 0 &&
      startCountdown <= 0 &&
      this.timeRemaining > 0 &&
      this.timeRemaining <= 10;

    const visualStats = {
      totalChasers: this.chasers.length,
      visibleViews: 0,
      glbViews: 0,
      nonGlbViews: 0,
      hiddenMeshViews: 0,
    };
    for (const c of this.chasers) {
      if (!c.view || !c.view.rig.root.visible) continue;
      visualStats.visibleViews++;
      if (c.view.rig.isGlbBacked) visualStats.glbViews++;
      else visualStats.nonGlbViews++;
      if (c.view.rig.shadowMeshes?.some((m) => !m.visible)) {
        visualStats.hiddenMeshViews++;
      }
    }

    const mouthMeshVisible: 'fish' | 'gold' | 'bread' | 'none' = this.cat.mouthBread.visible
      ? 'bread'
      : this.cat.mouthFish.visible
        ? (this.loot.top === 'gold' ? 'gold' : 'fish')
        : 'none';

    return {
      engine: 'js3d',
      ready: this.ready,
      frameCount: this.frameCount,
      viewport: { width: viewportW, height: viewportH, dpr },
      camera: {
        position: [
          Number(this.camera.position.x.toFixed(2)),
          Number(this.camera.position.y.toFixed(2)),
          Number(this.camera.position.z.toFixed(2)),
        ],
        target: [
          Number(this.cameraTarget.x.toFixed(2)),
          Number(this.cameraTarget.y.toFixed(2)),
          Number(this.cameraTarget.z.toFixed(2)),
        ],
        fov: Number(this.camera.fov.toFixed(1)),
        aspect: Number(this.camera.aspect.toFixed(3)),
      },
      game: {
        phase: this.phase,
        mode: this.gameMode,
        level: cfg.level,
        levelName: this.isEndlessMode() ? L('无限模式', 'Endless') : cfg.name,
        targetFish: cfg.targetFish,
        levelFishEaten: this.levelFishEaten,
        pendingBonusFish: this.pendingBonusFish,
        bankedFish: this.loot.bankedFish,
        carriedFish: this.loot.fishValue,
        timeLimitSec: cfg.timeLimitSec,
        timeRemaining: Number(Math.max(0, this.timeRemaining).toFixed(2)),
        elapsedMs: Math.round(this.elapsedMs),
        speedMultiplier: Number(this.speedMultiplier.toFixed(2)),
        peakSpeedMultiplier: Number(this.peakSpeedMultiplier.toFixed(2)),
        startCountdown,
        inFinalTenSeconds,
        waitingClearHate: this.waitingClearHate,
        isTutorialLevel: cfg.isTutorial,
        distance: Math.floor(this.distance),
        fishStolen: this.fishStolen,
        carryingFish: this.carryingFish,
        carryingGoldenFish: this.carryingGoldenFish,
        mouthItem: this.loot.top,
        mouthMeshVisible,
        breadCount: this.loot.breadCount,
        lootCount: this.loot.count,
        stealCapacity: this.stealCapacity,
        mouthFull: this.stealLimitReached,
        outrageActive: this.isOutrageActive(),
        outrageRadius: this.outrageAggroRadius,
        wallImmune: this.isWallImmune(),
        outrageChaserCount: this.getOutrageChaserCount(),
        chaserVisualStats: visualStats,
        tableLeaping: this.tableLeapStage !== 'none',
        tableHopCount: this.tableHopCount,
        spilledStalls: this.spilledStalls,
        wrongStallsHit: this.wrongStallsHit,
        hate: Math.round(this.hate),
        chasingCount,
        escapedCount: this.escapedCount,
        onWall: this.onWall,
        wallSide: this.wallSide,
        electrifiedWallSide: this.electrifiedWallSide,
        electrocuted: this.electrocuted,
        wallBoost: this.wallBoost,
        wallCombo: this.wallCombo,
        wallTapRate: Number(this.wallTapRate.toFixed(2)),
        snakeMorph: Number(this.snakeMorph.toFixed(2)),
        lightningLevel: Number(this.lightningLevel.toFixed(2)),
        stunned: this.stunned,
        caught: this.caught,
        speed: Number(this.speed.toFixed(1)),
        catX: Number(this.catX.toFixed(2)),
        catY: Number(this.catY.toFixed(2)),
        catZ: Number(this.catZ.toFixed(2)),
        catnipRemaining: Number(this.catnipState.frenzyTimer.toFixed(2)),
        catnipGroggyRemaining: Number(this.catnipState.groggyTimer.toFixed(2)),
        catnipPickups: this.catnipPickups,
        catnipKnocks: this.catnipKnocks,
        ropeCrossing: Boolean(this.wallRun?.ropeCrossing),
        activeCards: [...this.activeCardOrder],
        evolutionTier: this.evolutionTier,
        armorShieldCount: this.armorShieldCount,
        fishImmunityCharges: this.fishImmunityCharges,
        electricWallCharges: this.electricWallCharges,
        electricWallDashActive: this.electricWallDashActive,
        electricWallDashRemainingSec: Number(Math.max(0, this.electricWallDashTimer).toFixed(2)),
        wallGraceShieldCount: this.wallGraceShieldCount,
        isDailySpecial: Boolean(this.dailySpecial),
        dailyDateKey: this.dailySpecial?.dateKey,
        outrageFeverActive: this.outrageFeverTimer > 0,
        easyParkourActive: this.easyParkourMode,
        ropeCrossCount: this.ropeCrossCount,
        hasClotheslineThisWall: Boolean(this.wallRun?.hasClothesline),
        wallQueueSize: this.wallPlanQueue.size,
        stallQueueSize: this.stallPlanQueue.size,
        activeStallCount: this.stalls.length,
        stallReplenishedCount: this.stallReplenishedCount,
        upcomingStallKinds: [...this.stalls]
          .filter((s) => s.z <= this.catZ + 3)
          .sort((a, b) => b.z - a.z)
          .slice(0, 10)
          .map((s) => s.kind),
        upcomingStalls: [...this.stalls]
          .filter((s) => s.z <= this.catZ + 3)
          .sort((a, b) => b.z - a.z)
          .slice(0, 10)
          .map((s) => ({
            kind: s.kind,
            side: s.side,
            z: Number(s.z.toFixed(2)),
            intact: s.intact,
            isGoldenFish: s.isGoldenFish,
          })),
        upcomingPatrols: this.patrols
          .filter((p) => p.active && p.frenzyFlyTimer <= 0 && p.z <= this.catZ + 3)
          .sort((a, b) => b.z - a.z)
          .slice(0, 6)
          .map((p) => ({
            x: Number(p.x.toFixed(2)),
            z: Number(p.z.toFixed(2)),
          })),
        wallCruiseSpeed: Number((this.wallRun?.wallCruiseSpeed ?? this.computePlannedWallCruiseSpeed()).toFixed(3)),
        wallObstacles: this.wallObstacles
          .filter((o) => o.active)
          .map((o) => ({
            tick: o.noteTick,
            z: Number(o.mesh.position.z.toFixed(4)),
            locked: o.locked,
            cleared: o.cleared,
            hit: o.hit,
          })),
        activeNetWarnings: this.netHazards.filter((n) => n.active && n.state === 'windup').length,
        activeLandedNets: this.netHazards.filter((n) => n.active && n.state === 'landed').length,
        activePursuers: this.chasers
          .filter((c) => c.mode !== 'settled' && (c.feverFallTimer ?? 0) <= 0 && (c.charmDazeTimer ?? 0) <= 0)
          .sort((a, b) => a.z - b.z)
          .slice(0, 6)
          .map((c) => ({
            x: Number(c.x.toFixed(2)),
            z: Number(c.z.toFixed(2)),
            mode: c.mode,
          })),
        upcomingNets: this.netHazards
          .filter((n) => n.active && (n.state === 'windup' || n.state === 'landed') && n.z <= this.catZ + 3)
          .slice(0, 4)
          .map((n) => ({
            x: Number(n.x.toFixed(2)),
            z: Number(n.z.toFixed(2)),
            rx: Number(n.radiusX.toFixed(2)),
            rz: Number(n.radiusZ.toFixed(2)),
            state: n.state as 'windup' | 'landed',
          })),
        upcomingCatnips: this.catnipPots
          .filter((p) => p.active && p.z <= this.catZ + 1.5 && p.z >= this.catZ - 26)
          .sort((a, b) => b.z - a.z)
          .slice(0, 3)
          .map((p) => ({
            x: Number(p.x.toFixed(2)),
            z: Number(p.z.toFixed(2)),
          })),
        bossChargeLaneX:
          this.bossActive && this.bossAttack === 'charge' && (this.bossState === 'windup' || this.bossState === 'strike')
            ? Number(this.bossChargeLaneX.toFixed(2))
            : undefined,
        netCounters: this.netCounters,
        netHits: this.netHits,
        isBossLevel: Boolean(cfg.isBossLevel),
        bossActive: this.bossActive,
        bossState: this.bossState,
        bossAttack: this.bossAttack,
        bossHp: this.bossHp,
        bossMaxHp: this.bossMaxHp,
        bossHits: this.bossHits,
        bossStaggers: this.bossStaggers,
        bossSplashPlayed: this.bossSplashPlayed,
        bossIntroActive: this.bossIntroActive,
        bossDistToCat: this.bossActive
          ? Number(Math.hypot(this.bossX - this.catX, this.bossZ - this.catZ).toFixed(3))
          : undefined,
        bossRightArmX:
          this.bossActive && this.bossRig?.bones
            ? Number(this.bossRig.bones.rightArm.rotation.x.toFixed(4))
            : undefined,
        bossX: this.bossActive ? Number(this.bossX.toFixed(3)) : undefined,
        bossZ: this.bossActive ? Number(this.bossZ.toFixed(3)) : undefined,
        quakeY: Number(this.quakeState.y.toFixed(4)),
        quakePitch: Number(this.quakeState.pitch.toFixed(4)),
        endlessBossQuakeActive: this.endlessBossQuakeActive,
        endlessBossQuakeStomps: this.endlessBossQuakeStomps,
        endlessEventStage: this.getActiveMechanics().endlessStage,
      },
      guide: { ...this.guideState },
      audio: this.audio.getDebugState(),
      motion: {
        squash: Number(this.squash.toFixed(3)),
        bodyPitch: Number(this.bodyPitch.toFixed(3)),
        trauma: Number(this.shake.level.toFixed(3)),
        blinking: this.blinkT >= 0,
        chomping: this.chompTimer > 0,
        catchZoom: Number(this.catchZoom.toFixed(2)),
        particles: this.fx.activeCount,
        floatingScore: this.floatScore.active,
        dangerLevel: Number(this.computeDangerLevel(chasingCount, inFinalTenSeconds).toFixed(2)),
        reducedMotion: this.reducedMotion,
      },
    };
  }

  private getActiveMechanics(): ActiveStageMechanics {
    const mech = resolveStageMechanics(this.gameMode, this.currentLevelConfig.level, this.elapsedMs * 0.001);
    if (!mech.catnip && (this.getCardStack('catnip_spawn') > 0 || this.getCardStack('catnip_duration') > 0)) {
      return { ...mech, catnip: true };
    }
    return mech;
  }

  private resetStageMechanicsWorld(nextPhase: GamePhase): void {
    this.catnipState.frenzyTimer = 0;
    this.catnipState.groggyTimer = 0;
    this.catnipCooldownTimer = 0;
    this.catnipPickups = 0;
    this.catnipKnocks = 0;
    this.ropeCrossCount = 0;
    this.netGlobalCooldown = 3.2;
    this.fruitHitCount = 0;
    this.netCounters = 0;
    this.netHits = 0;
    const bossMax = this.currentLevelConfig.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP;
    this.bossActive = false;
    this.bossState = 'inactive';
    this.bossAttack = 'none';
    this.bossStateTimer = 0;
    this.bossAttackCooldown = 1.8;
    this.bossCycleIndex = 0;
    this.bossChargeLaneX = 0;
    this.bossWaveActive = false;
    this.bossWaveOriginX = 0;
    this.bossWaveOriginZ = 0;
    this.bossWaveRadius = 0;
    this.bossWaveHit = false;
    this.bossX = 0;
    this.bossZ = 14;
    this.bossYaw = Math.PI;
    this.bossPhase = 0;
    this.bossMaxHp = bossMax;
    this.bossHp = bossMax;
    this.bossHits = 0;
    this.bossSpawnGrace = 0;
    this.bossEntryTimer = 0;
    this.endlessBossPursuitSec = 0;
    this.bossStaggers = 0;
    this.bossInvincibleToastCooldown = 0;
    this.bossSplashPlayed = false;
    this.bossWindowWasOpen = false;
    this.endlessBossQuakeActive = false;
    this.endlessBossQuakeTimer = 0;
    this.endlessBossQuakeStomps = 0;
    this.bossSwatPhase = 0;
    this.bossSwatStrike = 0;
    this.bossNearWarned = false;
    this.bossPursuitRamp = 0;
    this.lastEndlessStage = 0;
    this.mechGlowPulse = 0;

    if (this.bossRig) {
      this.bossRig.root.visible = false;
      this.bossRig.alertMark.visible = false;
      this.bossRig.angryBrows.visible = false;
      this.bossRig.root.rotation.set(0, 0, 0);
      this.resetBossIntroBonePose(this.bossRig);
    }
    if (this.finaleBossBasin) this.finaleBossBasin.root.visible = false;
    if (this.bossChargeLaneRig) this.bossChargeLaneRig.root.visible = false;
    if (this.bossShockwaveRig) {
      this.bossShockwaveRig.torus.visible = false;
      this.bossShockwaveRig.innerRing.visible = false;
      this.bossShockwaveRig.waveWall.visible = false;
      this.bossShockwaveRig.chargeAura.visible = false;
      this.bossShockwaveRig.wallWarnLeft.visible = false;
      this.bossShockwaveRig.wallWarnRight.visible = false;
    }
    for (const net of this.netHazards) {
      net.active = false;
      net.triggered = false;
      net.ownerChaser = undefined;
      this.hideNetVisuals(net);
    }
    for (const line of this.clotheslines) {
      line.active = false;
      line.rig.root.visible = false;
    }
    for (const pot of this.catnipPots) {
      pot.active = false;
      pot.rig.root.visible = false;
    }

    if (nextPhase === 'playing' && this.getActiveMechanics().catnip) {
      this.layoutCatnipPots();
    }
  }

  private layoutCatnipPots(firstZOverride?: number): void {
    const mech = this.getActiveMechanics();
    const xs = [0, -2.25, 2.25];
    const perkRate = getCatDefinition(this.activeCatId).perk.catnipSpawnRateMul ?? 1;
    const totalRate = Math.max(1, perkRate) * (1 + this.getCardStack('catnip_spawn'));
    const dailyMul = this.dailySpecial?.theme.catnipSpacingMul ?? 1;
    const effectiveSpacing = (STAGE_MECHANIC_TUNING.CATNIP_SPAWN_SPACING * dailyMul) / totalRate;
    const startZ =
      firstZOverride !== undefined
        ? firstZOverride
        : mech.catnipBeforeTwinPatrol && this.patrols[0]
          ? this.patrols[0].z + STAGE_MECHANIC_TUNING.CATNIP_TWIN_PATROL_LEAD
          : this.currentLevelConfig.level === 3
            ? STAGE_MECHANIC_TUNING.CATNIP_FIRST_Z_LV3
            : -48;
    for (let i = 0; i < this.catnipPots.length; i++) {
      const pot = this.catnipPots[i];
      pot.active = true;
      pot.x = xs[i % xs.length];
      pot.z = startZ - i * effectiveSpacing;
      pot.rig.root.position.set(pot.x, 0, pot.z);
      pot.rig.root.visible = true;
    }
  }

  private smashStallInFrenzy(stall: StallEntity): void {
    const sign = stall.side === 'left' ? -1 : 1;
    stall.intact = false;
    stall.stallRig.stolenFish.visible = false;
    stall.stallRig.baitRing.visible = false;
    stall.spillActive = true;
    stall.spillTime = 0;
    stall.frenzyFlipped = true;
    stall.stallRig.setSpilledVisualMode(true);
    stall.frenzyFlipTime = 0;
    stall.frenzyFlipDir = sign;
    this.spilledStalls += 1;

    const canTakeFish = stall.kind === 'fish' && !this.stealLimitReached;
    this.provokeStall(stall);
    for (const c of this.chasers) {
      if (c.mode !== 'settled' && (c.visualHome === stall || (stall.partner && c.visualHome === stall.partner))) {
        this.knockChaserInFrenzy(c);
      }
    }

    const x = stall.stallRig.root.position.x;
    this.catnipKnocks += 1;
    this.audio.playCatnipKnock();
    this.shake.add(0.24);
    this.kickSquash(-0.1, 4.5);
    this.spawnBurst(x, 1.35, stall.z, 'star', 12);
    this.vendorBarks.trigger('catnip_smash', stall.vendorX, 0, stall.vendorZ);

    const catnipPerk = getCatDefinition(this.activeCatId).perk;
    const hasFrenzyCard = this.getCardStack('catnip_duration') > 0;
    const dropChance = hasFrenzyCard ? 1.0 : (catnipPerk.catnipBashFishChance ?? 0);
    if (dropChance > 0 && Math.random() < dropChance) {
      this.pendingBonusFish += 1;
      this.runBonusFishTotal += 1;
      this.spawnBurst(x, 1.5, stall.z, 'fish', 8);
      this.floatScore.show(L('撞摊爆鱼 +1！', 'BASH FISH +1!'), x, 2.15, stall.z);
    }

    if (canTakeFish) {
      this.loot.push(stall.isGoldenFish ? 'gold' : 'fish');
      this.fishStolen++;
      this.audio.playFishSteal(this.panFromWorldX(x));
      this.spawnBurst(x, 1.45, stall.z, 'fish', stall.isGoldenFish ? 14 : 9);
      this.floatScore.show(
        stall.isGoldenFish ? L('掀翻顺鱼 +2', 'SMASH +2!') : L('掀翻顺鱼 +1', 'SMASH +1!'),
        x,
        1.85,
        stall.z,
      );
      this.mouthFishPop = 0;
      this.cat.setMouthItem(this.loot.top);
      this.applyBuyOneGetOneFishBonus(x, stall.z, stall.isGoldenFish ? 2 : 1);
      if (this.isOutrageActive()) {
        this.outrageAlertSfxCooldown = Math.max(this.outrageAlertSfxCooldown, 0.2);
        this.updateOutrageAggro();
      }
    } else {
      this.floatScore.show(L('掀翻摊位！', 'SMASH!'), x, 1.85, stall.z);
    }
    this.hudDirty = true;
    this.emitHud();
  }

  private damageBossByBankedFish(fishCount: number, elapsedOnPress: number): boolean {
    if (!this.currentLevelConfig.isBossLevel || fishCount <= 0) return false;
    if (!this.bossActive) {
      this.spawnStageBoss();
    }
    const outcome = resolveBossDamageOutcome({
      bossHp: this.bossHp,
      damage: fishCount,
      bossState: this.bossState,
    });
    const dmg = outcome.actualDamage;
    this.bossHits = Math.min(this.bossMaxHp, this.bossHits + dmg);
    this.bossHp = outcome.nextHp;
    this.audio.playCounterHit();
    this.shake.add(0.28);
    this.spawnBurst(this.bossX, 1.5, this.bossZ, 'fish', 10);
    this.spawnBurst(this.bossX, 2.2, this.bossZ, 'star', 10);
    if (outcome.defeated) {
      this.bossState = 'staggered';
      this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_HIT_STAGGER_SEC;
      this.bossAttack = 'none';
      this.clearActiveBossTelegraphs();
      this.elapsedMs = elapsedOnPress;
      this.timeRemaining = Math.max(
        0,
        this.currentLevelConfig.timeLimitSec > 0
          ? this.currentLevelConfig.timeLimitSec + this.bonusTimeLimitSec - elapsedOnPress / 1000
          : 0,
      );
      this.floatScore.show(L(`绝杀破防 -${dmg}！`, `FINISHER -${dmg}!`), this.bossX, 2.75, this.bossZ);
      this.emitToast(
        L('鱼市总管血条清零！看他扑空摔进大鱼盆啦！', 'Market Boss HP depleted! Watch him crash!'),
        'score',
      );
    } else if (outcome.superArmorHit) {
      // 技能霸体期间：照常扣血但不打断其正在释放的冲锋 / 巨网 / 跺地施法！
      this.floatScore.show(L(`霸体破防 -${dmg}！`, `ARMOR HIT -${dmg}!`), this.bossX, 2.75, this.bossZ);
      this.emitToast(
        L(
          `命中技能霸体态总管！扣血 -${dmg}（剩余 ${this.bossHp} 血 · 技能未被打断，注意走位！）`,
          `Hit Super-Armor Boss for -${dmg} HP (${this.bossHp} left · his skill continues!)`,
        ),
        'score',
      );
    } else {
      this.bossState = 'staggered';
      this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_HIT_STAGGER_SEC;
      this.bossAttack = 'none';
      this.clearActiveBossTelegraphs();
      this.bossZ = Math.max(this.bossZ + 3.2, this.catZ + 5.2);
      this.floatScore.show(L(`偷鱼破防 -${dmg}！`, `HEIST HIT -${dmg}!`), this.bossX, 2.75, this.bossZ);
      this.vendorBarks.trigger('boss_hit', this.bossX, 0, this.bossZ, { force: true });
    }
    this.hudDirty = true;
    return true;
  }

  private hideNetVisuals(net: NetPoolItem): void {
    net.rig.root.visible = false;
    net.rig.flyingNet.visible = false;
    for (const dot of net.rig.arcDots) {
      dot.visible = false;
    }
  }

  private detachNetOwner(net: NetPoolItem): void {
    const owner = net.ownerChaser;
    if (owner) {
      if (owner.netHazard === net) {
        owner.netHazard = undefined;
        owner.netWindupTimer = 0;
      }
      net.ownerChaser = undefined;
    }
  }

  private cancelWindupNetForChaser(c: Chaser): void {
    c.netWindupTimer = 0;
    const net = c.netHazard;
    c.netHazard = undefined;
    if (net && net.state === 'windup') {
      net.active = false;
      net.ownerChaser = undefined;
      this.hideNetVisuals(net);
    }
  }

  private knockChaserInFrenzy(c: Chaser): void {
    this.cancelWindupNetForChaser(c);
    c.mode = 'orange';
    c.modeTime = 0;
    c.exitSide = this.catX >= c.x ? -1 : 1;
    c.z += 5.2;
    this.catnipKnocks++;
    this.audio.playCatnipKnock();
    this.shake.add(0.24);
    this.kickSquash(-0.1, 4.2);
    this.spawnBurst(c.x, 1.3, c.z, 'star', 10);
    this.floatScore.show(L('撞飞！', 'YEET!'), c.x, 2.2, c.z);
    this.vendorBarks.trigger('catnip_smash', c.x, 0, c.z);
    const bashChance = this.getCardStack('catnip_duration') > 0 ? 1.0 : (getCatDefinition(this.activeCatId).perk.catnipBashFishChance ?? 0);
    if (bashChance > 0 && Math.random() < bashChance) {
      this.pendingBonusFish += 1;
      this.runBonusFishTotal += 1;
      this.spawnBurst(c.x, 1.45, c.z, 'fish', 7);
    }
    this.hudDirty = true;
  }

  private knockPatrolInFrenzy(patrol: PatrolEntity): void {
    if (patrol.frenzyFlyTimer > 0) return;
    patrol.bump = 0.001;
    patrol.frenzyFlyTimer = 0.001;
    patrol.frenzyFlyDir = patrol.x >= this.catX ? 1 : -1;
    patrol.frenzyFlyStartX = patrol.x;
    patrol.frenzyFlyStartZ = patrol.z;
    patrol.cueWarned = false;
    patrol.rig.alertMark.visible = false;
    this.catnipKnocks++;
    this.audio.playCatnipKnock();
    this.shake.add(0.24);
    this.kickSquash(-0.08, 4.0);
    this.spawnBurst(patrol.x, 1.15, patrol.z, 'star', 12);
    this.floatScore.show(L('掀翻挑担！', 'SENT FLYING!'), patrol.x, 2.05, patrol.z);
    this.hudDirty = true;
  }

  private updateStageMechanicsFrame(dt: number, realDt: number): void {
    this.mechGlowPulse += realDt;
    const mech = this.getActiveMechanics();

    const st = mech.endlessStage;
    if (this.isEndlessMode() && st > this.lastEndlessStage && st !== 0) {
      this.lastEndlessStage = st;
      if (st !== 2) {
        const notices: Record<1 | 3 | 4, string> = {
          1: L('事件解锁：街头刷出「猫薄荷盆」狂奔加速！', 'Event Unlocked: Catnip Frenzy Pots!'),
          3: L('事件解锁：墙头开启「跨街晾衣绳」甩开追兵！', 'Event Unlocked: Cross-Street Clotheslines!'),
          4: L('事件解锁：鱼贩会「提前红圈撒网」，快用果蔬反制打断！', 'Event Unlocked: Vendor Nets! Counter with Fruit/Veggie!'),
        };
        this.emitToast(notices[st as 1 | 3 | 4], st === 4 ? 'danger' : 'boost');
      }
      this.hudDirty = true;
    }

    const orangeStacks = this.getCardStack('orange_cannon');
    if (orangeStacks > 0 && !this.onWall && !this.stunned && !this.electrocuted) {
      this.autoOrangeCooldown = Math.max(0, this.autoOrangeCooldown - dt);
      if (this.autoOrangeCooldown <= 0) {
        const hasTarget =
          this.chasers.some((c) => c.mode !== 'settled' && c.z >= this.catZ - 1.5) ||
          (this.bossActive && this.bossState === 'pursuit') ||
          this.netHazards.some((n) => n.active && !n.ownerIsBoss);
        if (hasTarget) {
          this.autoOrangeCooldown = 2.8 / Math.max(1, 0.7 + orangeStacks * 0.45);
          this.launchAutoOrangeCounter(this.catX, this.catZ);
        }
      }
    }

    this.updateCatnipPots(dt, mech);
    this.updateNetHazards(dt, mech);
    this.updateBossShockwave(dt);
    this.updateStageBoss(dt, mech);
  }

  private updateCatnipPots(dt: number, mech: ActiveStageMechanics): void {
    this.catnipCooldownTimer = Math.max(0, this.catnipCooldownTimer - dt);
    const stepRes = stepCatnipState(this.catnipState, dt, this.onWall);
    if (stepRes.enteredGroggy) {
      this.audio.playCatnipGroggy();
      this.floatScore.show(L('晃晃脑袋…', 'SHAKE IT OFF!'), this.catX, this.catY + 1.15, this.catZ);
      this.emitToast(L('猫薄荷余韵摇摇摆摆，保持全速继续冲刺！', 'Catnip wore off — shaky grin, still full speed ahead!'), 'boost');
      this.hudDirty = true;
    }
    if (this.catnipState.frenzyTimer > 0 && !this.onWall && Math.random() < dt * 16) {
      this.spawnBurst(this.catX, 0.35, this.catZ + 0.3, 'boost', 1, { speedScale: 0.65, sizeScale: 0.85 });
    }
    if (!mech.catnip) return;

    const perkRate = getCatDefinition(this.activeCatId).perk.catnipSpawnRateMul ?? 1;
    const totalRate = Math.max(1, perkRate) * (1 + this.getCardStack('catnip_spawn'));
    const dailyMul = this.dailySpecial?.theme.catnipSpacingMul ?? 1;
    const effectiveSpacing = (STAGE_MECHANIC_TUNING.CATNIP_SPAWN_SPACING * dailyMul) / totalRate;
    const effectiveCooldown = STAGE_MECHANIC_TUNING.CATNIP_PICKUP_COOLDOWN_SEC / totalRate;
    const talents = this.getShopTalents();
    const effectiveDuration =
      STAGE_MECHANIC_TUNING.CATNIP_DURATION_SEC +
      getTalentCatnipExtraSec(talents.catnip_duration) +
      this.getCardStack('catnip_duration') * 3.5;

    if (this.catnipPots.every((p) => !p.active)) {
      this.layoutCatnipPots(this.catZ - STAGE_MECHANIC_TUNING.CATNIP_VISION_HORIZON_M);
    }

    let frontZ = Infinity;
    for (const p of this.catnipPots) {
      if (p.active && p.z < frontZ) frontZ = p.z;
    }

    const xs = [0, -2.25, 2.25];
    const curRunSpeed = Math.max(this.speed, this.currentLevelConfig.baseSpeed);
    const cooldownRemainDist = this.catnipCooldownTimer * curRunSpeed;
    const visionHorizonZ = this.catZ - STAGE_MECHANIC_TUNING.CATNIP_VISION_HORIZON_M;

    for (let i = 0; i < this.catnipPots.length; i++) {
      const pot = this.catnipPots[i];
      if (!pot.active) continue;
      pot.phase += dt * 2.8;
      pot.rig.leavesGroup.rotation.y = pot.phase * 0.65;
      const auraScale = 1 + Math.sin(pot.phase * 2.4) * 0.12;
      pot.rig.auraRing.scale.set(auraScale, auraScale, 1);

      const picked =
        !this.onWall &&
        !this.stunned &&
        !this.electrocuted &&
        !this.transitionActive &&
        this.catY < 0.85 &&
        Math.hypot(this.catX - pot.x, this.catZ - pot.z) <= STAGE_MECHANIC_TUNING.CATNIP_PICKUP_RADIUS;

      if (picked) {
        this.catnipState.frenzyTimer = effectiveDuration;
        this.catnipState.groggyTimer = 0;
        this.catnipCooldownTimer = effectiveCooldown;
        this.catnipPickups++;
        this.audio.playCatnipPickup();
        this.spawnBurst(pot.x, 0.7, pot.z, 'boost', 12);
        this.spawnBurst(pot.x, 0.9, pot.z, 'star', 8);
        this.floatScore.show(L('猫薄荷狂奔！', 'CATNIP FRENZY!'), pot.x, 1.75, pot.z);
        this.emitToast(
          L(`吸到猫薄荷！${effectiveDuration.toFixed(1)} 秒狂奔无敌、撞飞追兵且可直接掠走鲜鱼！`, `Catnip Frenzy! ${effectiveDuration.toFixed(1)}s burst—bash chasers and snatch fish on the run!`),
          'boost',
        );
        this.hudDirty = true;

        const minSafeDist = Math.max(effectiveSpacing, curRunSpeed * effectiveCooldown);
        frontZ = Math.min(frontZ, this.catZ - minSafeDist) - effectiveSpacing;
        pot.z = frontZ;
        pot.x = xs[(this.catnipPickups + i) % xs.length];
        pot.rig.root.position.set(pot.x, 0, pot.z);

        // 推远其余处于前方视野外的猫薄荷盆，确保冷却期内绝不连吃无敌
        for (let j = 0; j < this.catnipPots.length; j++) {
          if (j === i) continue;
          const other = this.catnipPots[j];
          if (!other.active) continue;
          if (other.z < visionHorizonZ && other.z > this.catZ - minSafeDist) {
            frontZ = Math.min(frontZ, this.catZ - minSafeDist) - effectiveSpacing;
            other.z = frontZ;
            other.x = xs[(this.catnipPickups + j) % xs.length];
            other.rig.root.position.set(other.x, 0, other.z);
          }
        }
        continue;
      }

      // 高速加速兜底：处于冷却期内且尚未入镜的前方盆子自动顺延至安全里程外，杜绝跳变
      if (this.catnipCooldownTimer > 0 && pot.z < visionHorizonZ) {
        const safeGuardZ =
          this.catZ - Math.max(STAGE_MECHANIC_TUNING.CATNIP_VISION_HORIZON_M + 4, cooldownRemainDist);
        if (pot.z > safeGuardZ) {
          pot.z = safeGuardZ;
          pot.rig.root.position.set(pot.x, 0, pot.z);
          frontZ = Math.min(frontZ, pot.z);
        }
      }

      if (pot.z - this.cameraAnchorZ > 22) {
        const minNextDist = Math.max(effectiveSpacing, cooldownRemainDist);
        frontZ = Math.min(frontZ, this.catZ - minNextDist) - effectiveSpacing;
        pot.z = frontZ;
        pot.x = xs[i % xs.length];
        pot.rig.root.position.set(pot.x, 0, pot.z);
      }
    }
  }

  private tryCastVendorNet(
    chaser: Chaser | undefined,
    radiusX: number,
    ownerIsBoss: boolean,
    radiusZ = radiusX,
  ): boolean {
    const net = this.netHazards.find((n) => !n.active);
    if (!net) return false;
    const windupSec = ownerIsBoss
      ? this.bossHp <= Math.ceil(this.bossMaxHp * 0.5)
        ? Math.max(0.95, STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC - 0.2)
        : STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC
      : STAGE_MECHANIC_TUNING.NET_WINDUP_SEC;
    net.active = true;
    net.state = 'windup';
    net.timer = windupSec;
    net.maxTimer = windupSec;
    net.radius = Math.max(radiusX, radiusZ);
    net.radiusX = radiusX;
    net.radiusZ = radiusZ;
    if (ownerIsBoss) {
      // 总管巨网精确覆盖整条中央主路面 [-3.62, +3.62]，不含两侧摊位本体
      net.x = 0;
      net.z = this.catZ - clamp(this.speed * (windupSec + 0.16), 12, 24);
      net.startX = this.bossX - 0.65;
      net.startY = 2.85;
      net.startZ = this.bossZ;
      net.arcHeight = 6.8;
    } else {
      const maxCenterX = Math.max(0.8, 4.9 - radiusX);
      net.x = clamp(this.catX, -maxCenterX, maxCenterX);
      net.z = this.catZ - clamp(this.speed * (windupSec + 0.14), 10, 26);
      net.startX = chaser ? chaser.x + 0.35 : this.catX;
      net.startY = 1.85;
      net.startZ = chaser ? chaser.z : this.catZ + 8.5;
      net.arcHeight = 4.6;
    }
    net.trailTimer = 0;
    net.ownerIsBoss = ownerIsBoss;
    net.ownerChaser = chaser;
    net.triggered = false;

    net.rig.root.position.set(net.x, 0, net.z);
    net.rig.root.scale.set(1, 1, 1);
    net.rig.groundGroup.scale.set(radiusX, 1, radiusZ);
    net.rig.root.visible = true;
    net.rig.outerRing.visible = true;
    net.rig.innerRing.visible = true;
    net.rig.innerRing.scale.set(0.65, 0.65, 1);
    net.rig.fillDisc.visible = true;
    net.rig.netMesh.visible = false;
    net.rig.flyingNet.visible = true;
    net.rig.flyingNet.position.set(net.startX - net.x, net.startY, net.startZ - net.z);
    net.rig.flyingNet.scale.setScalar(0.32);
    for (let i = 0; i < net.rig.arcDots.length; i++) {
      const p = (i + 1) / (net.rig.arcDots.length + 1);
      const wx = THREE.MathUtils.lerp(net.startX, net.x, p);
      const wz = THREE.MathUtils.lerp(net.startZ, net.z, p);
      const wy = THREE.MathUtils.lerp(net.startY, 0.12, p) + 4 * net.arcHeight * p * (1 - p);
      net.rig.arcDots[i].position.set(wx - net.x, wy, wz - net.z);
      net.rig.arcDots[i].visible = true;
    }

    if (chaser) {
      chaser.netWindupTimer = windupSec;
      chaser.netHazard = net;
      chaser.windupPulse = 0.28;
    }
    this.audio.playNetTelegraph();
    if (!this.currentLevelConfig.isTutorial) {
      this.callbacks.onAudioVisualCue?.('net', this.resolveAudioCueSide(net.startX, net.startZ));
    }
    this.hudDirty = true;
    return true;
  }

  private updateNetHazards(dt: number, mech: ActiveStageMechanics): void {
    if (mech.vendorNet && !this.onWall && !this.stunned && (!this.bossActive || (this.isEndlessMode() && this.bossState !== 'windup'))) {
      this.netGlobalCooldown -= dt;
      if (this.netGlobalCooldown <= 0) {
        const caster = this.chasers.find(
          (c) =>
            c.kind === 'fish' &&
            c.mode === 'pursuit' &&
            !c.netWindupTimer &&
            Math.abs(c.z - this.catZ) <= 24,
        );
        if (caster && this.tryCastVendorNet(caster, STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL, false)) {
          this.netGlobalCooldown = STAGE_MECHANIC_TUNING.NET_GLOBAL_COOLDOWN_SEC;
        } else {
          this.netGlobalCooldown = 1.2;
        }
      }
    }

    for (const net of this.netHazards) {
      if (!net.active) continue;
      if (net.z - this.cameraAnchorZ > 18) {
        this.detachNetOwner(net);
        net.active = false;
        this.hideNetVisuals(net);
        continue;
      }

      net.timer -= dt;
      if (net.state === 'windup') {
        const progress = 1 - clamp(net.timer / Math.max(0.01, net.maxTimer), 0, 1);
        const ringScale = THREE.MathUtils.lerp(0.65, 3.25, progress);
        net.rig.innerRing.scale.set(ringScale, ringScale, 1);

        // 更新高空 3D 抛投飞网实体与抛物线光点动画
        const wx = THREE.MathUtils.lerp(net.startX, net.x, progress);
        const wz = THREE.MathUtils.lerp(net.startZ, net.z, progress);
        const wy = THREE.MathUtils.lerp(net.startY, 0.12, progress) + 4 * net.arcHeight * progress * (1 - progress);
        net.rig.flyingNet.position.set(wx - net.x, wy, wz - net.z);
        const spread = THREE.MathUtils.lerp(0.32, 0.96, progress);
        net.rig.flyingNet.scale.set(net.radiusX * spread, 0.45 + 0.55 * spread, net.radiusZ * spread);
        net.rig.flyingNet.rotation.y += dt * 12;
        net.rig.flyingNet.rotation.x = Math.sin(progress * Math.PI * 2) * 0.24;
        for (let i = 0; i < net.rig.arcDots.length; i++) {
          const dot = net.rig.arcDots[i];
          const p = (i + 1) / (net.rig.arcDots.length + 1);
          dot.visible = p >= progress - 0.08;
          const pulse = 0.85 + 0.35 * Math.sin(this.mechGlowPulse * 14 - i * 0.7);
          dot.scale.setScalar(pulse);
        }
        net.trailTimer -= dt;
        if (net.trailTimer <= 0) {
          net.trailTimer = 0.075;
          this.spawnBurst(wx, wy, wz, 'star', 1, { speedScale: 0.45, sizeScale: 0.65 });
        }

        if (net.timer <= 0) {
          net.state = 'landed';
          net.timer = STAGE_MECHANIC_TUNING.NET_LANDED_SEC;
          net.maxTimer = STAGE_MECHANIC_TUNING.NET_LANDED_SEC;
          net.rig.outerRing.visible = false;
          net.rig.innerRing.visible = false;
          net.rig.fillDisc.visible = false;
          net.rig.flyingNet.visible = false;
          for (const dot of net.rig.arcDots) dot.visible = false;
          net.rig.netMesh.visible = true;
          this.detachNetOwner(net);
          this.audio.playNetLand();
          this.spawnBurst(net.x, 0.25, net.z, 'dust', net.ownerIsBoss ? 14 : 7, { ring: net.ownerIsBoss });
        }
      } else {
        const dxN = (this.catX - net.x) / Math.max(0.1, net.radiusX);
        const dzN = (this.catZ - net.z) / Math.max(0.1, net.radiusZ);
        const insideNet = dxN * dxN + dzN * dzN <= 1;
        const climbedOrHigh = this.onWall || (this.transitionActive && this.catY >= 1.25);

        if (net.ownerIsBoss) {
          // 总管封路巨网：未上墙且未从摊位窄道贴墙绕开，无视猫薄荷与身上存货 100% 罩住死亡！
          if (!net.triggered && !climbedOrHigh && insideNet) {
            net.triggered = true;
            this.audio.playStun();
            this.shake.add(0.48);
            this.spawnBurst(this.catX, 0.75, this.catZ, 'star', 14);
            this.triggerCaught(
              L(
                '没上墙也没贴墙绕开，被鱼市总管的封路巨网死死罩住啦！',
                'Caught in the Boss’s road-wide mega net! Climb or hug the wall to survive!',
              ),
              'vendor',
            );
            return;
          }
        } else {
          const hitNet =
            !net.triggered &&
            !this.onWall &&
            !this.stunned &&
            !this.electrocuted &&
            !this.transitionActive &&
            this.catY < 0.85 &&
            insideNet;
          if (hitNet) {
            net.triggered = true;
            net.active = false;
            this.detachNetOwner(net);
            this.hideNetVisuals(net);
            if (this.catnipState.frenzyTimer > 0) {
              this.audio.playCatnipKnock();
              this.spawnBurst(net.x, 0.5, net.z, 'boost', 8);
              this.floatScore.show(L('撕破渔网！', 'SHRED!'), net.x, 1.5, net.z);
            } else if (this.armorShieldCount > 0) {
              this.armorShieldCount -= 1;
              this.audio.playVendorHit(true, 0);
              this.spawnBurst(this.catX, 0.65, this.catZ, 'crumb', 10);
              this.floatScore.show(L('护盾破网！', 'SHIELD SHRED!'), this.catX, 1.6, this.catZ);
              this.emitToast(L('护盾直接扯破了鱼贩渔网！', 'Armor shield shredded the thrown fishnet!'), 'boost');
              this.hudDirty = true;
            } else if (this.loot.fishCount > 0 && this.tryConsumeFishImmunity(net.x)) {
              /* 护鱼金牌生效（仅嘴中携鱼时触发），撕破渔网免掉鱼免眩晕 */
            } else {
              this.netHits++;
              const lost = this.loot.dropTopItem();
              this.recordDroppedItem(lost);
              if (lost) {
                this.mouthFishPop = 1;
                this.cat.setMouthItem(this.loot.top);
              }
              const stunDur = STAGE_MECHANIC_TUNING.NET_STUN_SEC * getCatDefinition(this.activeCatId).perk.stunDurationMul;
              this.stunned = true;
              this.runStunCount++;
              this.runHitCount++;
              this.stunRemaining = stunDur;
              this.speed = 1.6;
              this.audio.playStun();
              this.audio.musicStun(stunDur);
              this.shake.add(0.36);
              this.spawnBurst(this.catX, 0.65, this.catZ, 'star', 11);
              this.floatScore.show(lost ? L('中网啦！', 'NETTED!') : L('晕倒啦！', 'STUNNED!'), this.catX, 1.6, this.catZ);
              this.emitToast(L('踩中鱼贩抛网被困住眩晕！', 'Trapped in a thrown fishnet! Stunned!'), 'danger');
              this.syncControlsForState();
              this.hudDirty = true;
            }
            continue;
          }
        }
        if (net.timer <= 0) {
          net.active = false;
          this.detachNetOwner(net);
          this.hideNetVisuals(net);
        }
      }
    }
  }

  /** 复位总管 7 骨与占位骨骼（确保单腿跺脚偏移过的骨盆/双腿在进入追击或重开后完全归位） */
  private resetBossIntroBonePose(rig: VendorRig): void {
    rig.bodyGroup.position.set(0, 0, 0);
    rig.bodyGroup.rotation.set(0, 0, 0);
    rig.leftLeg.rotation.set(0, 0, 0);
    rig.rightLeg.rotation.set(0, 0, 0);
    rig.leftArm.rotation.set(0, 0, 0);
    rig.rightArm.rotation.set(0, 0, 0);
    if (rig.bones) {
      rig.bones.pelvis.rotation.set(0, 0, 0);
      rig.bones.spine.rotation.set(0, 0, 0);
      rig.bones.head.rotation.set(0, 0, 0);
      rig.bones.leftArm.rotation.set(0, 0, 0);
      rig.bones.rightArm.rotation.set(0, 0, 0);
      rig.bones.leftElbow.rotation.set(0, 0, 0);
      rig.bones.rightElbow.rotation.set(0, 0, 0);
      rig.bones.leftForearm.rotation.set(0, 0, 0);
      rig.bones.rightForearm.rotation.set(0, 0, 0);
      rig.bones.leftLeg.rotation.set(0, 0, 0);
      rig.bones.rightLeg.rotation.set(0, 0, 0);
      rig.bones.leftShin.rotation.set(0, 0, 0);
      rig.bones.rightShin.rotation.set(0, 0, 0);
      if (rig.boneRest) {
        rig.bones.pelvis.position.copy(rig.boneRest.pelvisPos);
        rig.bones.leftLeg.position.copy(rig.boneRest.leftLegPos);
        rig.bones.rightLeg.position.copy(rig.boneRest.rightLegPos);
      }
    }
  }

  private startBossIntroCloseup(): void {
    const cfg = this.currentLevelConfig;
    const maxHp = cfg.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP;
    const bossIntroZ = this.catZ + 8.6;
    this.bossIntroActive = true;
    this.bossIntroTime = 0;
    this.bossIntroStompCount = 0;
    this.bossIntroSmokeTimer = 0;
    this.bossActive = false;
    this.bossMaxHp = maxHp;
    this.bossHp = maxHp;
    this.bossHits = 0;
    this.bossX = 0;
    this.bossZ = bossIntroZ;
    this.bossYaw = Math.PI;
    if (this.bossRig) {
      this.resetBossIntroBonePose(this.bossRig);
      this.bossRig.root.position.set(0, 0, bossIntroZ);
      this.bossRig.root.rotation.set(0, Math.PI, 0);
      this.bossRig.angryBrows.visible = true;
      this.bossRig.alertMark.visible = false;
      this.bossRig.root.visible = true;
    }
  }

  private updateBossIntroCloseup(realDt: number): void {
    this.bossIntroTime += realDt;
    const t = this.bossIntroTime;
    const bossIntroZ = this.catZ + 8.6;
    this.bossX = 0;
    this.bossZ = bossIntroZ;
    this.animateCatStartReady(realDt);
    this.animateStallsIdle(realDt * 0.4);

    // 头顶双耳持续生闷气冒白烟（总管站在猫身后且 rotation.y = Math.PI 朝向 -Z，白烟位于双耳后外侧避免挡脸）
    this.bossIntroSmokeTimer -= realDt;
    if (this.bossIntroSmokeTimer <= 0 && t < 1.85) {
      this.bossIntroSmokeTimer = 0.085;
      this.spawnBurst(-0.66, 2.66, bossIntroZ + 0.14, 'steam', 2, { speedScale: 0.72, sizeScale: 0.95 });
      this.spawnBurst(0.66, 2.66, bossIntroZ + 0.14, 'steam', 2, { speedScale: 0.72, sizeScale: 0.95 });
    }

    // 两次精细化单腿高抬猛跺地面：第 1 跺右脚落地 (t=0.56s)，第 2 跺左脚落地 (t=1.38s)
    if (this.bossIntroStompCount === 0 && t >= 0.56) {
      this.bossIntroStompCount = 1;
      this.audio.playBossStomp();
      this.audio.playBossHorn();
      impulseSpringQuake(this.quakeState, -12.5, -0.42);
      this.shake.add(0.22);
      this.spawnBurst(-0.46, 0.10, bossIntroZ - 0.35, 'dust', 14, { ring: true, speedScale: 1.1 });
    } else if (this.bossIntroStompCount === 1 && t >= 1.38) {
      this.bossIntroStompCount = 2;
      this.audio.playBossStomp();
      impulseSpringQuake(this.quakeState, -15.5, -0.52);
      this.shake.add(0.28);
      this.spawnBurst(0.46, 0.10, bossIntroZ - 0.35, 'dust', 18, { ring: true, speedScale: 1.25 });
    }

    if (this.bossRig) {
      this.bossRig.root.rotation.set(0, Math.PI, 0);

      if (t >= 1.94) {
        // 镜头右转上升完成转向后，总管完全切入蓄势挥扫把起跑姿态并恢复常态地面阴影比例
        this.bossRig.root.position.set(0, 0, bossIntroZ);
        if (this.bossRig.contactShadow) {
          this.bossRig.contactShadow.position.y = 0.025;
          this.bossRig.contactShadow.scale.setScalar(1.0);
        }
        this.resetBossIntroBonePose(this.bossRig);
        this.bossRig.alertMark.visible = true;
        this.bossRig.alertMark.scale.setScalar(1.08 + 0.14 * Math.sin(t * 14));
        this.animateVendor(this.bossRig, t * 5.5, 'chase', { strikeIntensity: 0.75 });
      } else {
        const evalStompPhase = (startT: number, peakT: number, landT: number, settleT: number) => {
          if (t >= startT && t < peakT) {
            const u = clamp((t - startT) / (peakT - startT), 0, 1);
            return { lift: 1 - Math.pow(1 - u, 3), impact: 0 };
          }
          if (t >= peakT && t < landT) {
            const u = clamp((t - peakT) / (landT - peakT), 0, 1);
            return { lift: 1 - Math.pow(u, 2.4), impact: 0 };
          }
          if (t >= landT && t <= settleT) {
            const dtImp = t - landT;
            return { lift: 0, impact: Math.exp(-9 * dtImp) * Math.sin(dtImp * 22) };
          }
          return { lift: 0, impact: 0 };
        };

        const s1 = evalStompPhase(0.18, 0.46, 0.56, 0.86);
        const s2 = evalStompPhase(0.96, 1.27, 1.38, 1.70);
        const useSecond = s2.lift > 0 || Math.abs(s2.impact) > 1e-4;
        const side = useSecond ? -1 : 1;
        const lift = useSecond ? s2.lift : s1.lift;
        const impact = useSecond ? s2.impact : s1.impact;
        // 特写期间微沉根节点令支撑脚稳实踩地，同时将接触阴影随支撑脚侧横向锚定并放大中心暗核，消除单脚蓄力微浮错觉
        const blendOut = t < 1.66 ? 1 : 1 - smooth01((t - 1.66) / 0.28);
        const sinkY = (-0.045 - 0.028 * Math.max(0, impact)) * blendOut;
        this.bossRig.root.position.set(0, sinkY, bossIntroZ);
        if (this.bossRig.contactShadow) {
          this.bossRig.contactShadow.position.set(-side * 0.26 * lift * blendOut, 0.025 - sinkY, 0);
          this.bossRig.contactShadow.scale.setScalar(1.0 + (0.28 - 0.12 * lift) * blendOut);
        }

        const bones = this.bossRig.bones;
        const rest = this.bossRig.boneRest;
        if (bones && rest) {
          const activeLeg = side > 0 ? bones.rightLeg : bones.leftLeg;
          const supportLeg = side > 0 ? bones.leftLeg : bones.rightLeg;
          const activeShin = side > 0 ? bones.rightShin : bones.leftShin;
          const supportShin = side > 0 ? bones.leftShin : bones.rightShin;
          const restActive = side > 0 ? rest.rightLegPos : rest.leftLegPos;
          const restSupport = side > 0 ? rest.leftLegPos : rest.rightLegPos;

          const sActRx = -0.48 * lift + 0.08 * Math.max(0, impact);
          const sActRz = side * 0.08 * lift;
          const sActPy = restActive.y + 0.045 * lift;
          const sActPz = restActive.z + 0.05 * lift;
          const sActShinRx = 0.36 * lift;
          const sSupRx = 0.04 * lift;
          const sSupRz = -side * 0.05 * lift;
          const sPelPx = rest.pelvisPos.x - side * 0.055 * lift;
          const sPelPy = rest.pelvisPos.y - 0.07 * Math.max(0, impact);
          const sPelRy = -side * 0.08 * lift;
          const sPelRz = side * 0.085 * lift;
          const sSpRx = -0.10 * lift + 0.20 * Math.max(0, impact);
          const sSpRy = side * 0.06 * lift;
          const sSpRz = Math.sin(t * 20) * 0.02;
          const sLaRx = -0.55 - 0.55 * lift + 0.35 * Math.max(0, impact);
          const sLaRz = -0.26 - 0.12 * lift;
          const sLeRx = -0.22 * lift;
          const sLfRx = -0.44 * lift;
          const sRaRx = -1.42 - 0.55 * lift + 0.45 * Math.max(0, impact);
          const sHeadRx = -0.06 * lift + 0.08 * Math.max(0, impact);
          const sHeadRy = Math.sin(t * 28) * 0.04;
          const sHeadRz = Math.sin(t * 36) * 0.07 * Math.abs(impact);

          if (t < 1.66) {
            activeLeg.rotation.set(sActRx, 0, sActRz);
            activeLeg.position.set(restActive.x, sActPy, sActPz);
            activeShin.rotation.set(sActShinRx, 0, 0);
            supportLeg.position.copy(restSupport);
            supportLeg.rotation.set(sSupRx, 0, sSupRz);
            supportShin.rotation.set(0, 0, 0);
            bones.pelvis.position.set(sPelPx, sPelPy, rest.pelvisPos.z);
            bones.pelvis.rotation.set(0, sPelRy, sPelRz);
            bones.spine.rotation.set(sSpRx, sSpRy, sSpRz);
            bones.leftArm.rotation.set(sLaRx, 0, sLaRz);
            bones.leftElbow.rotation.set(sLeRx, 0, 0);
            bones.leftForearm.rotation.set(sLfRx, 0, 0);
            bones.rightArm.rotation.set(sRaRx, 0.12, 0.22);
            bones.rightElbow.rotation.set(0, 0, 0);
            bones.rightForearm.rotation.set(0, 0, 0);
            bones.head.rotation.set(sHeadRx, sHeadRy, sHeadRz);
            this.bossRig.bodyGroup.rotation.set(0, 0, 0);
          } else {
            // 1.66s ~ 1.94s 经 0.28s 平滑融合从跺脚余波自然过渡到挥扫把起跑姿态，杜绝硬切跳变
            const stompW = 1 - smooth01((t - 1.66) / 0.28);
            this.resetBossIntroBonePose(this.bossRig);
            if (t >= 1.75) {
              this.bossRig.alertMark.visible = true;
              this.bossRig.alertMark.scale.setScalar(1.08 + 0.14 * Math.sin(t * 14));
            }
            this.animateVendor(this.bossRig, t * 5.5, 'chase', { strikeIntensity: 0.75 });
            activeLeg.rotation.set(
              THREE.MathUtils.lerp(activeLeg.rotation.x, sActRx, stompW),
              activeLeg.rotation.y * (1 - stompW),
              THREE.MathUtils.lerp(activeLeg.rotation.z, sActRz, stompW),
            );
            activeLeg.position.set(
              THREE.MathUtils.lerp(activeLeg.position.x, restActive.x, stompW),
              THREE.MathUtils.lerp(activeLeg.position.y, sActPy, stompW),
              THREE.MathUtils.lerp(activeLeg.position.z, sActPz, stompW),
            );
            activeShin.rotation.set(
              THREE.MathUtils.lerp(activeShin.rotation.x, sActShinRx, stompW),
              activeShin.rotation.y * (1 - stompW),
              activeShin.rotation.z * (1 - stompW),
            );
            supportLeg.rotation.set(
              THREE.MathUtils.lerp(supportLeg.rotation.x, sSupRx, stompW),
              supportLeg.rotation.y * (1 - stompW),
              THREE.MathUtils.lerp(supportLeg.rotation.z, sSupRz, stompW),
            );
            supportShin.rotation.set(
              supportShin.rotation.x * (1 - stompW),
              supportShin.rotation.y * (1 - stompW),
              supportShin.rotation.z * (1 - stompW),
            );
            bones.pelvis.position.set(
              THREE.MathUtils.lerp(bones.pelvis.position.x, sPelPx, stompW),
              THREE.MathUtils.lerp(bones.pelvis.position.y, sPelPy, stompW),
              THREE.MathUtils.lerp(bones.pelvis.position.z, rest.pelvisPos.z, stompW),
            );
            bones.pelvis.rotation.set(
              bones.pelvis.rotation.x * (1 - stompW),
              THREE.MathUtils.lerp(bones.pelvis.rotation.y, sPelRy, stompW),
              THREE.MathUtils.lerp(bones.pelvis.rotation.z, sPelRz, stompW),
            );
            bones.spine.rotation.set(
              THREE.MathUtils.lerp(bones.spine.rotation.x, sSpRx, stompW),
              THREE.MathUtils.lerp(bones.spine.rotation.y, sSpRy, stompW),
              THREE.MathUtils.lerp(bones.spine.rotation.z, sSpRz, stompW),
            );
            bones.leftArm.rotation.set(
              THREE.MathUtils.lerp(bones.leftArm.rotation.x, sLaRx, stompW),
              bones.leftArm.rotation.y * (1 - stompW),
              THREE.MathUtils.lerp(bones.leftArm.rotation.z, sLaRz, stompW),
            );
            bones.leftElbow.rotation.x = THREE.MathUtils.lerp(bones.leftElbow.rotation.x, sLeRx, stompW);
            bones.leftForearm.rotation.x = THREE.MathUtils.lerp(bones.leftForearm.rotation.x, sLfRx, stompW);
            bones.rightArm.rotation.set(
              THREE.MathUtils.lerp(bones.rightArm.rotation.x, sRaRx, stompW),
              THREE.MathUtils.lerp(bones.rightArm.rotation.y, 0.12, stompW),
              THREE.MathUtils.lerp(bones.rightArm.rotation.z, 0.22, stompW),
            );
            bones.rightElbow.rotation.x *= 1 - stompW;
            bones.rightForearm.rotation.x *= 1 - stompW;
            bones.head.rotation.set(
              THREE.MathUtils.lerp(bones.head.rotation.x, sHeadRx, stompW),
              THREE.MathUtils.lerp(bones.head.rotation.y, sHeadRy, stompW),
              THREE.MathUtils.lerp(bones.head.rotation.z, sHeadRz, stompW),
            );
          }
        } else {
          const activeLeg = side > 0 ? this.bossRig.rightLeg : this.bossRig.leftLeg;
          const supportLeg = side > 0 ? this.bossRig.leftLeg : this.bossRig.rightLeg;
          activeLeg.rotation.set(-0.85 * lift, 0, side * 0.10 * lift);
          supportLeg.rotation.set(0, 0, 0);
          this.bossRig.bodyGroup.rotation.set(-0.08 * lift + 0.14 * Math.max(0, impact), 0, side * 0.06 * lift);
        }
      }
    }

    if (t >= 2.85) {
      this.bossIntroActive = false;
      this.activateBossInPlace(bossIntroZ);
      if (this.startCountdownTimer > 0.35) {
        this.audio.playCountdownTick(false);
      }
      this.syncControlsForState();
      this.emitHud();
    }
  }

  /** 特写运镜转正后就地激活总管（站在猫身后同一位置直接追击，零凭空消失与瞬移） */
  private activateBossInPlace(startZ: number): void {
    const maxHp = this.currentLevelConfig.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP;
    this.bossActive = true;
    this.bossState = 'pursuit';
    this.bossAttack = 'none';
    this.bossStateTimer = 0;
    this.bossAttackCooldown = 1.8;
    this.bossSpawnGrace = 1.4;
    this.bossEntryTimer = 0;
    this.endlessBossPursuitSec = 0;
    this.bossMaxHp = maxHp;
    this.bossHp = maxHp;
    this.bossHits = 0;
    this.bossSmokeTimer = 0;
    this.bossSwatPhase = 0;
    this.bossSwatStrike = 0;
    this.bossNearWarned = false;
    this.bossPursuitRamp = 0;
    this.bossX = 0;
    this.bossZ = startZ;
    this.bossYaw = Math.PI;
    if (this.bossRig) {
      this.resetBossIntroBonePose(this.bossRig);
      this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
      this.bossRig.root.rotation.set(0, this.bossYaw, 0);
      this.bossRig.angryBrows.visible = true;
      this.bossRig.alertMark.visible = true;
      this.bossRig.alertMark.scale.setScalar(1);
      this.bossRig.root.visible = true;
    }
    this.emitToast(
      L(
        `鱼市总管追杀开始！偷鱼上墙扣空 ${maxHp} 血，果蔬砸退他并留神三大绝招！`,
        `Boss Chase! Bank fish to chip ${maxHp} HP — dodge his Mega Net, Charge & Shockwave!`,
      ),
      'danger',
    );
  }

  private getEndlessBossLayout() {
    const aspect = Math.max(0.4, this.camera.aspect);
    const portraitFactor = clamp((1.15 - aspect) / 0.65, 0, 1);
    return computeEndlessBossSpawnLayout(portraitFactor);
  }

  /** 无限模式 40s 总管登场前的三连重踏物理震动（力度递增、节奏清晰分离、带地震余波） */
  private triggerEndlessBossQuakeStomp(step: 1 | 2 | 3): void {
    // 收敛上一记余波速度后再注能，确保三记晃动彼此清晰分明而不互相抵消
    this.quakeState.y *= 0.22;
    this.quakeState.vy = 0;
    this.quakeState.pitch *= 0.22;
    this.quakeState.vpitch = 0;
    const { dustOffsetZ } = this.getEndlessBossLayout();

    if (step === 1) {
      impulseSpringQuake(this.quakeState, -16.5, -1.3);
      this.shake.add(0.28);
      this.audio.playBossStomp();
      this.audio.playBossHorn();
      this.callbacks.onDamageFeedback?.('bottom', false);
      this.emitToast(
        L('大地剧震！鱼市总管从后方杀来了！', 'GROUND QUAKE! The Market Boss is charging in from behind!'),
        'danger',
      );
    } else if (step === 2) {
      impulseSpringQuake(this.quakeState, -20.5, -1.65);
      this.shake.add(0.36);
      this.audio.playBossStomp();
      this.callbacks.onDamageFeedback?.('bottom', false);
      this.spawnBurst(clamp(this.catX * 0.4, -2.2, 2.2), 0.14, this.catZ + dustOffsetZ + 0.35, 'dust', 14, {
        ring: true,
        speedScale: 1.15,
      });
    } else {
      impulseSpringQuake(this.quakeState, -24.5, -2.02);
      this.shake.add(0.46);
      this.audio.playBossStomp();
      this.callbacks.onDamageFeedback?.('bottom', false);
      this.spawnBurst(clamp(this.catX * 0.45, -2.0, 2.0), 0.14, this.catZ + dustOffsetZ, 'dust', 18, {
        ring: true,
        speedScale: 1.3,
      });
    }
    this.hudDirty = true;
  }

  private spawnStageBoss(opts?: { fromBottomEdge?: boolean }): void {
    const isBossLevel = Boolean(this.currentLevelConfig.isBossLevel);
    const fromBottomEdge = Boolean(opts?.fromBottomEdge);
    const maxHp = this.currentLevelConfig.bossMaxHp ?? STAGE_MECHANIC_TUNING.BOSS_MAX_HP;
    this.bossActive = true;
    this.bossState = 'pursuit';
    this.bossAttack = 'none';
    this.bossStateTimer = 0;
    if (fromBottomEdge) {
      const layout = this.getEndlessBossLayout();
      let tailZ = -Infinity;
      for (const c of this.chasers) {
        if (c.mode !== 'settled') {
          tailZ = Math.max(tailZ, c.z);
        }
      }
      let spawnZ = this.catZ + layout.spawnOffsetZ;
      if (Number.isFinite(tailZ) && tailZ > spawnZ - 1.2) {
        spawnZ = Math.min(this.catZ + layout.spawnOffsetZ + 3.0, Math.max(spawnZ, tailZ + 1.8));
      }
      this.bossZ = spawnZ;
      this.bossX = clamp(this.catX * 0.35, -1.6, 1.6);
      this.bossEntryTimer = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_ENTRY_DURATION_SEC;
      this.endlessBossPursuitSec = 0;
      this.bossSpawnGrace = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_SPAWN_GRACE_SEC;
      this.bossAttackCooldown = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_FIRST_ATTACK_COOLDOWN_SEC;
      this.bossPursuitRamp = 0;
    } else {
      this.bossEntryTimer = 0;
      this.endlessBossPursuitSec = 0;
      this.bossAttackCooldown = 1.8;
      this.bossSpawnGrace = 1.35;
      this.bossPursuitRamp = 0;
      this.bossX = this.catX >= 0 ? -1.45 : 1.45;
      this.bossZ = this.catZ + 6.8;
    }
    this.bossMaxHp = maxHp;
    this.bossHp = maxHp;
    this.bossHits = 0;
    this.bossSmokeTimer = 0;
    this.bossSwatPhase = 0;
    this.bossSwatStrike = 0;
    this.bossNearWarned = false;
    this.bossYaw = Math.PI;
    this.resetBossIntroBonePose(this.bossRig);
    this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
    this.bossRig.root.rotation.set(0, this.bossYaw, 0);
    this.bossRig.bodyGroup.position.set(0, 0, 0);
    this.bossRig.bodyGroup.rotation.set(0, 0, 0);
    this.bossRig.angryBrows.visible = true;
    this.bossRig.alertMark.visible = true;
    this.bossRig.root.visible = true;
    this.vendorBarks.trigger('boss_entry', this.bossX, 0, this.bossZ, { force: true, durationSec: 2.3 });
    if (fromBottomEdge) {
      this.audio.playBroomWindup(
        this.panFromWorldX(this.bossX),
        this.distanceFromCat(this.bossX, this.bossZ),
      );
      this.shake.add(0.22);
    } else {
      this.audio.playBossHorn();
      this.shake.add(0.28);
    }
    this.emitToast(
      isBossLevel
        ? L(
            `鱼市总管亲自追杀！他会放冲锋、封路巨网与跺地冲击波，偷鱼上墙扣空 ${maxHp} 血！`,
            `Market Boss incoming! Watch his Charge, Mega Net & Shockwave — bank fish to drain ${maxHp} HP!`,
          )
        : fromBottomEdge
          ? L('鱼市总管杀到！注意后方扫把与三大绝招，上墙或踩果蔬反制！', 'The Market Boss is here! Climb walls or hit produce to push him back!')
          : L('警告！鱼市总管亲自出马追捕！躲避冲锋、巨网与震地波并反击他！', 'BOSS ALERT: Market Boss incoming! Dodge Charge, Net & Shockwave!'),
      'danger',
    );
    this.hudDirty = true;
  }

  /** 将赖在同侧墙头且未避开总管震地冲击波的猫安全震落同侧地面 */
  private slamCatOffWallByShockwave(): void {
    if (!this.onWall || !this.wallRun) return;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.stopWallRhythm();
    this.onWall = false;
    this.wallSide = 'none';
    this.electricWallDashActive = false;
    this.electricWallDashTimer = 0;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;
    this.stunned = true;
    this.runStunCount++;
    this.runHitCount++;
    this.stunRemaining = 0.72;
    this.speed = 2.0;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.28;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * 4.2;
    this.transEndY = 0;
    this.transArcHeight = 0.45;

    this.chaserHitGrace = Math.max(this.chaserHitGrace, 0.85);
    this.audio.playStun();
    this.audio.musicStun(0.72);
    this.shake.add(0.45);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.35, this.catZ, 'star', 12);
    this.floatScore.show(L('震下墙头！', 'SLAMMED OFF!'), this.catX, WORLD_METRICS.WALL_TOP_Y + 1.2, this.catZ);
    this.emitToast(
      L('总管一脚把你从墙头震下来了！跨晾衣绳或抓准时机起跳！', 'Boss shockwave slammed you off the wall!'),
      'danger',
      true,
    );
    this.syncControlsForState();
    this.hudDirty = true;
  }

  /** 独立推进技能 3「霸王跺地冲击波」圆环扩张及跨地/跨墙双重判定 */
  private updateBossShockwave(dt: number): void {
    if (!this.bossWaveActive) return;
    const prevR = this.bossWaveRadius;
    this.bossWaveRadius += this.bossWaveSpeed * dt;
    const waveR = this.bossWaveRadius;

    const waveProgress = clamp(waveR / Math.max(0.1, this.bossWaveMaxRadius), 0, 1);

    this.bossShockwaveRig.torus.visible = true;
    this.bossShockwaveRig.torus.position.set(this.bossWaveOriginX, 0.16, this.bossWaveOriginZ);
    this.bossShockwaveRig.torus.scale.set(waveR, waveR, 1.25);

    this.bossShockwaveRig.innerRing.visible = true;
    this.bossShockwaveRig.innerRing.position.set(this.bossWaveOriginX, 0.06, this.bossWaveOriginZ);
    this.bossShockwaveRig.innerRing.scale.set(waveR, waveR, 1);

    this.bossShockwaveRig.waveWall.visible = true;
    const wallScaleY = Math.max(0.35, 1.18 - waveProgress * 0.62);
    this.bossShockwaveRig.waveWall.position.set(this.bossWaveOriginX, 0.39 * wallScaleY, this.bossWaveOriginZ);
    this.bossShockwaveRig.waveWall.scale.set(waveR, wallScaleY, waveR);

    if (Math.floor(waveR / 2.2) > Math.floor(prevR / 2.2)) {
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + waveR * 0.35;
        const px = this.bossWaveOriginX + Math.cos(ang) * waveR;
        const pz = this.bossWaveOriginZ + Math.sin(ang) * waveR;
        if (Math.abs(px) > 5.0) continue;
        this.spawnBurst(px, 0.14, pz, i % 2 === 0 ? 'crumb' : 'star', 1, {
          speedScale: 0.58,
          sizeScale: 0.78,
          color: i % 2 === 0 ? '#ffad45' : '#ffe07a',
        });
      }
    }

    const fade = clamp(1 - waveProgress, 0.1, 1);
    this.mechMats.bossWaveCore.opacity = 0.92 * fade;
    this.mechMats.bossWaveGlow.opacity = 0.85 * fade;
    this.mechMats.bossWaveWall.opacity = 0.9 * fade;

    if (!this.bossWaveHit && !this.levelClearPending && this.phase === 'playing') {
      const dist = Math.hypot(this.catX - this.bossWaveOriginX, this.catZ - this.bossWaveOriginZ);
      if (dist >= prevR - 0.6 && dist <= waveR + 0.6) {
        this.bossWaveHit = true;
        if (this.catnipState.frenzyTimer > 0) {
          this.floatScore.show(L('霸体震破！', 'SHATTER!'), this.catX, this.catY + 1.4, this.catZ);
        } else if (this.onWall) {
          const safeOnWall =
            this.electricWallDashActive || this.wallRun?.ropeCrossing || this.catY > WORLD_METRICS.WALL_TOP_Y + 0.42;
          if (!safeOnWall) {
            this.slamCatOffWallByShockwave();
          } else {
            this.floatScore.show(L('凌空避震！', 'DODGED!'), this.catX, this.catY + 1.4, this.catZ);
          }
        } else {
          if (this.catY >= 0.62) {
            this.floatScore.show(L('跃过震波！', 'JUMPED WAVE!'), this.catX, this.catY + 1.3, this.catZ);
          } else if (!this.stunned && !this.electrocuted && this.chaserHitGrace <= 0) {
            if (this.loot.fishCount > 0 && this.tryConsumeFishImmunity(this.bossWaveOriginX)) {
              /* 护鱼金牌免掉鱼免眩晕 */
            } else {
              const lost = this.loot.dropTopItem();
              this.recordDroppedItem(lost);
              if (lost) {
                this.mouthFishPop = 1;
                this.cat.setMouthItem(this.loot.top);
              }
              this.stunned = true;
              this.runStunCount++;
              this.runHitCount++;
              this.stunRemaining = 0.72;
              this.speed = 2.0;
              this.chaserHitGrace = 0.75;
              this.audio.playStun();
              this.audio.musicStun(0.72);
              this.shake.add(0.4);
              this.spawnBurst(this.catX, 0.7, this.catZ, 'star', 10);
              this.floatScore.show(lost ? L('震翻啦！', 'SHOCKED!') : L('震晕啦！', 'STUNNED!'), this.catX, 1.5, this.catZ);
              this.emitToast(
                L('被总管跺地冲击波震翻！看准波环跳摊或上墙躲避！', 'Knocked down by Boss Shockwave! Jump or climb to dodge!'),
                'danger',
                true,
              );
              this.syncControlsForState();
              this.hudDirty = true;
            }
          }
        }
      }
    }

    if (waveR >= this.bossWaveMaxRadius) {
      this.bossWaveActive = false;
      this.bossShockwaveRig.torus.visible = false;
      this.bossShockwaveRig.innerRing.visible = false;
      this.bossShockwaveRig.waveWall.visible = false;
    }
  }

  private updateStageBoss(dt: number, mech: ActiveStageMechanics): void {
    if (this.isEndlessMode()) {
      if (mech.bossAvailable && !this.bossWindowWasOpen) {
        this.bossWindowWasOpen = true;
        this.endlessBossQuakeActive = true;
        this.endlessBossQuakeTimer = 0;
        this.endlessBossQuakeStomps = 1;
        this.triggerEndlessBossQuakeStomp(1);
      }
      if (this.endlessBossQuakeActive) {
        this.endlessBossQuakeTimer += dt;
        if (
          this.endlessBossQuakeStomps === 1 &&
          this.endlessBossQuakeTimer >= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_QUAKE_INTERVAL_SEC
        ) {
          this.endlessBossQuakeStomps = 2;
          this.triggerEndlessBossQuakeStomp(2);
        }
        if (
          this.endlessBossQuakeStomps === 2 &&
          this.endlessBossQuakeTimer >= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_QUAKE_INTERVAL_SEC * 2
        ) {
          this.endlessBossQuakeStomps = 3;
          this.triggerEndlessBossQuakeStomp(3);
        }
        if (this.endlessBossQuakeTimer >= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_SPAWN_DELAY_SEC) {
          this.endlessBossQuakeActive = false;
          if (!this.bossActive) {
            this.spawnStageBoss({ fromBottomEdge: true });
            return;
          }
        }
      }
    } else if (!this.bossActive && mech.bossAvailable) {
      if (
        shouldSpawnStage10Boss(
          this.currentLevelConfig.level,
          this.elapsedMs * 0.001,
          this.timeRemaining,
          this.loot.bankedFish,
          this.currentLevelConfig.targetFish,
        )
      ) {
        this.spawnStageBoss();
      }
    }

    if (!this.bossActive) return;

    const isEndless = this.isEndlessMode();
    const endlessLayout = isEndless ? this.getEndlessBossLayout() : null;
    this.bossPhase += dt * 7.8;
    this.bossSpawnGrace = Math.max(0, this.bossSpawnGrace - dt);
    this.bossInvincibleToastCooldown = Math.max(0, this.bossInvincibleToastCooldown - dt);
    if (isEndless) {
      if (this.bossEntryTimer > 0) {
        this.bossEntryTimer = Math.max(0, this.bossEntryTimer - dt);
      } else {
        this.endlessBossPursuitSec += dt;
      }
    }

    // 总管头顶持续气冒白烟（生闷气特征）
    this.bossSmokeTimer -= dt;
    if (this.bossSmokeTimer <= 0 && this.bossState !== 'finale_splash') {
      this.bossSmokeTimer = 0.13;
      this.spawnBurst(this.bossX, 2.86, this.bossZ, 'steam', 2, { speedScale: 0.72, sizeScale: 1.15 });
    }

    if (this.bossState === 'staggered') {
      this.bossStateTimer -= dt;
      this.bossChargeLaneRig.root.visible = false;
      this.bossShockwaveRig.chargeAura.visible = false;
      this.bossShockwaveRig.wallWarnLeft.visible = false;
      this.bossShockwaveRig.wallWarnRight.visible = false;
      this.resetBossIntroBonePose(this.bossRig);
      this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
      this.bossRig.alertMark.visible = false;
      this.bossRig.bodyGroup.rotation.set(-0.22, 0, Math.sin(this.idleTime * 20) * 0.25);
      if (this.bossRig.bones) {
        this.bossRig.bones.spine.rotation.x = -0.24;
        this.bossRig.bones.head.rotation.x = -0.18;
      }
      if (this.bossStateTimer <= 0) {
        this.bossState = 'pursuit';
        this.bossAttackCooldown = Math.min(this.bossAttackCooldown, 1.6);
        this.bossPursuitRamp = 0.35;
        this.bossNearWarned = false;
        this.bossRig.bodyGroup.rotation.set(0, 0, 0);
        this.bossRig.alertMark.visible = true;
        this.hudDirty = true;
      }
      return;
    }

    // 地面猫薄荷狂奔撞飞鱼市总管令其暂时硬直退后；释放技能期技能霸体绝不打断
    if (
      this.catnipState.frenzyTimer > 0 &&
      !this.onWall &&
      Math.hypot(this.catX - this.bossX, this.catZ - this.bossZ) <= STAGE_MECHANIC_TUNING.CATNIP_SMASH_RADIUS + 0.35
    ) {
      if (this.isBossSkillSuperArmor()) {
        if (this.bossInvincibleToastCooldown <= 0) {
          this.bossInvincibleToastCooldown = 1.1;
          this.spawnBurst(this.bossX, 1.5, this.bossZ, 'steam', 6, { speedScale: 0.9 });
          this.floatScore.show(L('技能霸体！', 'SUPER ARMOR!'), this.bossX, 2.75, this.bossZ);
        }
      } else {
        this.bossState = 'staggered';
        this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_STAGGER_SEC;
        this.bossAttack = 'none';
        this.bossChargeLaneRig.root.visible = false;
        this.bossShockwaveRig.chargeAura.visible = false;
        this.bossZ =
          isEndless && endlessLayout
            ? Math.max(this.bossZ + 5.0, this.catZ + endlessLayout.holdGapZ + 1.6)
            : Math.max(this.bossZ + 4.5, this.catZ + 5.6);
        this.bossStaggers++;
        this.catnipKnocks++;
        this.audio.playCatnipKnock();
        this.spawnBurst(this.bossX, 1.5, this.bossZ, 'star', 10);
        this.floatScore.show(L('撞飞总管！', 'BOSS YEET!'), this.bossX, 2.5, this.bossZ);
        this.hudDirty = true;
        return;
      }
    }

    this.bossPursuitRamp = Math.min(1, this.bossPursuitRamp + dt / (isEndless ? 1.4 : 0.6));
    if (this.bossSwatStrike > 0) {
      this.bossSwatStrike += dt / 0.34;
      if (this.bossSwatStrike >= 1) this.bossSwatStrike = 0;
    }

    // 贴身强力追击 + 平滑提速：无限模式从底端先平稳走入再渐进加压；第 10 关维持贴背压迫
    const cfg = this.currentLevelConfig;
    const { distanceSpeedBonus } = this.getDynamicSpeedProfile();
    const isChargeWindup = this.bossState === 'windup' && this.bossAttack === 'charge';
    const isChargeStrike = this.bossState === 'strike' && this.bossAttack === 'charge';
    const isSlamWindup = this.bossState === 'windup' && this.bossAttack === 'wall_slam';
    const gapZ = this.bossZ - this.catZ;
    const rubberBand =
      isEndless && endlessLayout
        ? Math.min(2.8, Math.max(0, gapZ - endlessLayout.rubberBandThresholdZ) * 0.45)
        : Math.max(0, gapZ - 5.0) * 1.45;
    const timeRampBonus = cfg.isBossLevel
      ? Math.min(
          STAGE_MECHANIC_TUNING.BOSS_SPEED_RAMP_MAX,
          Math.max(0, this.elapsedMs * 0.001) * STAGE_MECHANIC_TUNING.BOSS_SPEED_RAMP_PER_SEC,
        )
      : 0;
    let bossSpeed =
      isEndless && endlessLayout
        ? computeEndlessBossPursuitSpeed({
            catGroundBaseSpeed: cfg.baseSpeed + distanceSpeedBonus,
            catCurrentSpeed: this.speed,
            gapZ,
            holdGapZ: endlessLayout.holdGapZ,
            rubberBandThresholdZ: endlessLayout.rubberBandThresholdZ,
            entryRemainingSec: this.bossEntryTimer,
            pursuitElapsedSec: this.endlessBossPursuitSec,
            pursuitRamp: this.bossPursuitRamp,
            stunned: this.stunned,
          })
        : cfg.vendorBaseSpeed +
          distanceSpeedBonus +
          STAGE_MECHANIC_TUNING.BOSS_BASE_SPEED_BONUS +
          timeRampBonus +
          rubberBand +
          (this.stunned ? 2.6 : 0);

    if (this.bossState === 'pursuit') {
      if (!isEndless) {
        bossSpeed = THREE.MathUtils.lerp(this.speed * 0.85, bossSpeed, this.bossPursuitRamp);
      }
    } else if (this.bossState === 'windup') {
      bossSpeed = isChargeWindup
        ? Math.max(10, this.speed * 0.92 + rubberBand)
        : isSlamWindup
          ? Math.max(11, this.speed * 0.98 + rubberBand)
          : Math.max(11, this.speed * 1.0 + rubberBand);
    } else if (isChargeStrike) {
      bossSpeed = Math.max(bossSpeed + STAGE_MECHANIC_TUNING.BOSS_CHARGE_SPEED_BONUS, this.speed + 9.2);
    }

    const flankSide = this.catX >= 0 ? -1 : 1;
    const targetX = this.onWall
      ? this.wallSide === 'left'
        ? -4.65
        : 4.65
      : this.transitionActive && !this.stunned
        ? clamp(this.catX, -3.9, 3.9)
        : isChargeWindup || isChargeStrike
          ? this.bossChargeLaneX
          : isSlamWindup
            ? clamp(this.catX, -3.5, 3.5)
            : gapZ > 3.4
              ? clamp(this.catX * 0.9 + flankSide * 0.32, -3.9, 3.9)
              : clamp(this.catX, -4.1, 4.1);
    const targetZ =
      isEndless && endlessLayout && this.bossEntryTimer > 0
        ? this.catZ + endlessLayout.holdGapZ
        : this.onWall
          ? this.catZ + (isEndless ? 4.2 : 2.2)
          : this.transitionActive && !this.stunned
            ? isEndless
              ? Math.max(this.catZ + 4.2, Math.min(this.bossZ, this.catZ + 5.2))
              : Math.max(this.catZ + 2.8, Math.min(this.bossZ, this.catZ + 3.6))
            : isChargeStrike
              ? this.catZ - 1.8
              : isChargeWindup || isSlamWindup
                ? Math.min(this.bossZ, this.catZ + 4.4)
                : this.catZ;

    const prevBossZ = this.bossZ;
    const dx = targetX - this.bossX;
    const dz = targetZ - this.bossZ;
    const distToDest = Math.hypot(dx, dz);
    if (distToDest > 0.001) {
      const step = Math.min(distToDest, bossSpeed * dt);
      this.bossX += (dx / distToDest) * step;
      this.bossZ += (dz / distToDest) * step;
    }
    if (this.onWall && prevBossZ >= this.catZ - 0.5) {
      this.bossZ = Math.max(this.bossZ, this.catZ + 1.2);
    }

    this.bossYaw =
      isChargeStrike || isChargeWindup ? Math.PI : Math.atan2(this.catX - this.bossX, this.catZ - this.bossZ);
    this.bossRig.root.position.set(this.bossX, 0, this.bossZ);
    this.bossRig.root.rotation.set(0, this.bossYaw, 0);

    // 地面近身连续挥舞扫把节奏 + 蓄力破风警示 + 扫把抓捕判定
    const wallImmune = this.isWallImmune();
    const distToCat = Math.hypot(this.bossX - this.catX, this.bossZ - this.catZ);
    const nearBoost = !wallImmune ? clamp((5.8 - distToCat) / 3.4, 0, 1) : 0;
    this.bossSwatPhase += dt * (1.48 + nearBoost * 1.28);

    if (
      !wallImmune &&
      this.catY < 0.85 &&
      distToCat <= STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS + 2.35 &&
      distToCat > STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS
    ) {
      if (!this.bossNearWarned) {
        this.bossNearWarned = true;
        this.audio.playBroomWindup(this.panFromWorldX(this.bossX), this.distanceFromCat(this.bossX, this.bossZ));
        if (!this.onWall) {
          const warnDir: DamageDirection =
            this.bossX < this.catX - 0.85 ? 'left' : this.bossX > this.catX + 0.85 ? 'right' : 'bottom';
          this.callbacks.onDamageFeedback?.(warnDir, false);
        }
        this.spawnBurst(this.bossX, 2.55, this.bossZ, 'steam', 3, { speedScale: 0.8 });
      }
    } else if (distToCat > STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS + 3.8 || wallImmune) {
      this.bossNearWarned = false;
    }

    const hitDuringCharge =
      isChargeStrike &&
      !wallImmune &&
      this.catY < 0.9 &&
      Math.abs(this.catX - this.bossX) <= 1.48 &&
      Math.abs(this.catZ - this.bossZ) <= 1.55;
    const canCatch =
      (this.bossState === 'pursuit' || isChargeStrike) &&
      !wallImmune &&
      this.catnipState.frenzyTimer <= 0 &&
      this.catY < 0.85 &&
      this.bossSpawnGrace <= 0 &&
      this.bossEntryTimer <= 0 &&
      this.chaserHitGrace <= 0 &&
      (!this.transitionActive || this.stunned);
    if (canCatch && (distToCat <= STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS || hitDuringCharge)) {
      const hitDx = this.bossX - this.catX;
      const hitDz = this.bossZ - this.catZ;
      const hitDir: DamageDirection =
        Math.abs(hitDx) > 0.65 ? (hitDx < 0 ? 'left' : 'right') : hitDz < 0 ? 'top' : 'bottom';
      const item = this.takeChaserHit(true, this.bossX);
      this.callbacks.onDamageFeedback?.(hitDir, !item);
      this.bossSwatStrike = 0.001;
      this.animateVendor(this.bossRig, this.bossPhase, 'chase', {
        alertPop: 1,
        swatPhase: this.bossSwatPhase,
        strikeIntensity: 1.25,
        swatStrike: this.bossSwatStrike,
      });
      if (!item) return;
      this.chaserHitGrace = 0.65;
      this.chaserHitFlashTimer = 0.65;
      this.repelNearbyChasersOnHit(null);
      this.bossZ =
        isEndless && endlessLayout
          ? Math.max(this.bossZ + 4.5, this.catZ + endlessLayout.holdGapZ + 1.4)
          : Math.max(this.bossZ, this.catZ + 5.0);
      this.bossPursuitRamp = 0.45;
      if (isChargeStrike) {
        this.bossState = 'pursuit';
        this.bossAttack = 'none';
        this.bossChargeLaneRig.root.visible = false;
        this.bossAttackCooldown =
          this.currentLevelConfig.isBossLevel && this.bossHp <= Math.ceil(this.bossMaxHp * 0.5)
            ? 2.4
            : STAGE_MECHANIC_TUNING.BOSS_ATTACK_INTERVAL_SEC;
        this.bossRig.alertMark.scale.setScalar(1);
        this.hudDirty = true;
      }
      return;
    }

    if (this.bossState === 'pursuit') {
      this.bossChargeLaneRig.root.visible = false;
      this.bossShockwaveRig.chargeAura.visible = false;
      this.bossShockwaveRig.wallWarnLeft.visible = false;
      this.bossShockwaveRig.wallWarnRight.visible = false;
      this.animateVendor(this.bossRig, this.bossPhase, 'chase', {
        alertPop: 1,
        swatPhase: this.bossSwatPhase,
        strikeIntensity: 0.82 + nearBoost * 0.43,
        swatStrike: this.bossSwatStrike,
      });
      if (isEndless && this.bossEntryTimer > 0) {
        // 入场亮相阶段仅稳步跟进展示压迫，不提前起手释放绝招
      } else if (!wallImmune && !this.onWall && distToCat <= STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS + 1.85) {
        this.bossAttackCooldown = Math.max(this.bossAttackCooldown, 0.45);
      } else {
        this.bossAttackCooldown -= dt;
      }
      if (this.bossAttackCooldown <= 0) {
        const kind: BossAttackKind = resolveBossAttackKind(this.bossCycleIndex++, this.onWall);
        this.bossAttack = kind;
        this.bossState = 'windup';
        if (kind === 'charge') {
          this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_CHARGE_WINDUP_SEC;
          this.bossChargeLaneX = clamp(this.catX, -2.5, 2.5);
          this.bossChargeLaneRig.root.position.set(this.bossChargeLaneX, 0, this.catZ);
          this.bossChargeLaneRig.root.visible = true;
          this.audio.playBroomWindup(
            this.panFromWorldX(this.bossX),
            this.distanceFromCat(this.bossX, this.bossZ),
          );
          this.spawnBurst(this.bossX, 2.5, this.bossZ, 'steam', 6, { speedScale: 0.9 });
        } else if (kind === 'net') {
          const castOk = this.tryCastVendorNet(
            undefined,
            STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS,
            true,
            STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS_Z,
          );
          if (castOk) {
            this.vendorBarks.trigger('boss_net', this.bossX, 0, this.bossZ, { force: true });
          }
          this.bossStateTimer =
            this.bossHp <= Math.ceil(this.bossMaxHp * 0.5)
              ? Math.max(0.95, STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC - 0.2)
              : STAGE_MECHANIC_TUNING.BOSS_NET_WINDUP_SEC;
          if (!castOk) this.bossStateTimer = 0.25;
        } else {
          this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_WALL_SLAM_WINDUP_SEC;
          this.audio.playNetTelegraph();
          this.spawnBurst(this.bossX, 2.4, this.bossZ, 'steam', 5, { speedScale: 0.85 });
        }
        this.hudDirty = true;
      }
    } else if (this.bossState === 'windup') {
      this.bossStateTimer -= dt;
      const pulse = 1 + 0.45 * Math.sin(this.mechGlowPulse * 18);
      this.bossRig.alertMark.scale.setScalar(pulse);

      if (this.bossAttack === 'charge') {
        this.bossChargeLaneRig.root.position.set(this.bossChargeLaneX, 0, this.catZ);
        this.bossChargeLaneRig.root.visible = true;
        this.mechMats.bossLaneFill.opacity = 0.26 + 0.2 * Math.abs(Math.sin(this.mechGlowPulse * 18));
        for (let i = 0; i < this.bossChargeLaneRig.chevrons.length; i++) {
          const ch = this.bossChargeLaneRig.chevrons[i];
          ch.position.z = ((this.mechGlowPulse * 16 + i * 5.2) % 26) * -1 + 1.8;
        }
        this.animateVendor(this.bossRig, this.bossPhase, 'chase', {
          alertPop: 1,
          swatPhase: this.bossSwatPhase,
          strikeIntensity: 1.2,
          swatStrike: this.bossSwatStrike,
        });
      } else if (this.bossAttack === 'wall_slam') {
        const u = clamp(
          1 - this.bossStateTimer / Math.max(0.01, STAGE_MECHANIC_TUNING.BOSS_WALL_SLAM_WINDUP_SEC),
          0,
          1,
        );
        const lift = 1 - Math.pow(1 - u, 2.5);
        const bones = this.bossRig.bones;
        const rest = this.bossRig.boneRest;
        if (bones && rest) {
          this.resetBossIntroBonePose(this.bossRig);
          bones.rightLeg.rotation.set(-0.92 * lift, 0, 0.10 * lift);
          bones.rightLeg.position.set(rest.rightLegPos.x, rest.rightLegPos.y + 0.17 * lift, rest.rightLegPos.z + 0.07 * lift);
          bones.pelvis.position.set(rest.pelvisPos.x - 0.055 * lift, rest.pelvisPos.y, rest.pelvisPos.z);
          bones.pelvis.rotation.set(0, -0.08 * lift, 0.085 * lift);
          bones.spine.rotation.set(-0.12 * lift, 0.08 * lift, 0);
          bones.rightArm.rotation.set(-1.55 - 0.55 * lift, 0.12, 0.24);
          bones.leftArm.rotation.set(-0.6 - 0.5 * lift, 0, -0.28);
        }
        this.bossShockwaveRig.chargeAura.visible = true;
        this.bossShockwaveRig.chargeAura.position.set(this.bossX, 0.05, this.bossZ);
        const auraS = 0.65 + 0.75 * Math.sin(u * Math.PI);
        this.bossShockwaveRig.chargeAura.scale.set(auraS, auraS, 1);
        const flashWall = Math.sin(this.mechGlowPulse * 24) > 0;
        this.bossShockwaveRig.wallWarnLeft.visible = this.onWall && this.wallSide === 'left' && flashWall;
        this.bossShockwaveRig.wallWarnLeft.position.z = this.catZ - 10;
        this.bossShockwaveRig.wallWarnRight.visible = this.onWall && this.wallSide === 'right' && flashWall;
        this.bossShockwaveRig.wallWarnRight.position.z = this.catZ - 10;
      } else {
        this.animateVendor(this.bossRig, this.bossPhase, 'chase', {
          alertPop: 1,
          swatPhase: this.bossSwatPhase,
          strikeIntensity: 1.2,
          swatStrike: this.bossSwatStrike,
        });
      }

      if (this.bossStateTimer <= 0) {
        this.bossState = 'strike';
        this.bossShockwaveRig.chargeAura.visible = false;
        this.bossShockwaveRig.wallWarnLeft.visible = false;
        this.bossShockwaveRig.wallWarnRight.visible = false;
        if (this.bossAttack === 'charge') {
          this.bossStateTimer = STAGE_MECHANIC_TUNING.BOSS_CHARGE_DURATION_SEC;
          this.audio.playBossHorn();
          this.shake.add(0.24);
        } else if (this.bossAttack === 'wall_slam') {
          this.resetBossIntroBonePose(this.bossRig);
          this.bossStateTimer = 0.38;
          this.bossWaveActive = true;
          this.bossWaveOriginX = this.bossX;
          this.bossWaveOriginZ = this.bossZ;
          this.bossWaveRadius = 1.0;
          this.bossWaveMaxRadius = 24;
          this.bossWaveHit = false;
          this.audio.playBossStomp();
          this.audio.playBossSweep();
          impulseSpringQuake(this.quakeState, -11.5, -0.36);
          this.shake.add(0.45);
          this.spawnBurst(this.bossX, 0.14, this.bossZ - 0.35, 'dust', 8, { ring: true, speedScale: 1.05, sizeScale: 0.56 });
          this.spawnBurst(this.bossX, 0.18, this.bossZ - 0.35, 'star', 10, { speedScale: 1.35, sizeScale: 0.72, color: '#ffbd4a' });
          this.spawnBurst(this.bossX, 0.12, this.bossZ - 0.45, 'crumb', 10, { ring: true, speedScale: 1.45, sizeScale: 0.72, color: '#8f6b47' });
        } else {
          this.bossStateTimer = 0.25;
        }
        this.hudDirty = true;
      }
    } else if (this.bossState === 'strike') {
      this.bossStateTimer -= dt;
      if (this.bossAttack === 'charge') {
        this.bossSwatPhase += dt * 1.35;
      }
      this.animateVendor(this.bossRig, this.bossPhase * (this.bossAttack === 'charge' ? 1.25 : 1), 'chase', {
        alertPop: 1,
        swatPhase: this.bossSwatPhase,
        strikeIntensity: 1.25,
        swatStrike: this.bossSwatStrike,
      });
      if (this.bossAttack === 'charge') {
        this.bossChargeLaneRig.root.position.set(this.bossChargeLaneX, 0, this.catZ);
        this.bossChargeLaneRig.root.visible = true;
        this.bossRig.alertMark.scale.setScalar(1.25 + 0.25 * Math.sin(this.mechGlowPulse * 22));
        if (Math.random() < dt * 28) {
          this.spawnBurst(this.bossX, 0.22, this.bossZ + 0.6, 'dust', 2, { speedScale: 0.9 });
        }
      }
      if (this.bossStateTimer <= 0) {
        this.bossChargeLaneRig.root.visible = false;
        this.bossState = 'pursuit';
        this.bossAttack = 'none';
        this.bossAttackCooldown =
          this.currentLevelConfig.isBossLevel && this.bossHp <= Math.ceil(this.bossMaxHp * 0.5)
            ? 2.4
            : STAGE_MECHANIC_TUNING.BOSS_ATTACK_INTERVAL_SEC;
        this.bossRig.alertMark.scale.setScalar(1);
        this.hudDirty = true;
      }
    }
  }

  private updateFinaleBossCutscene(t: number, dt: number): void {
    if (!this.bossActive) return;
    const basinX = 2.55;
    const basinZ = this.finalePortalZ + 4.45;
    if (t < 0.95) {
      const u = smooth01(t / 0.95);
      this.bossX = THREE.MathUtils.lerp(2.25, basinX, u);
      this.bossZ = THREE.MathUtils.lerp(this.finalePortalZ + 11.2, basinZ, u);
      const jumpY = Math.sin(u * Math.PI) * 1.45;
      this.bossRig.root.position.set(this.bossX, jumpY, this.bossZ);
      this.bossRig.root.rotation.set(0, Math.PI, 0);
      this.bossRig.bodyGroup.rotation.set(-0.35 - u * 0.5, 0, 0);
      this.animateVendor(this.bossRig, this.bossPhase + t * 14, 'chase', {
        alertPop: 1,
        swatPhase: t * 8,
        strikeIntensity: 1.4,
        swatStrike: u,
      });
    } else {
      const splashT = t - 0.95;
      this.bossRig.root.position.set(basinX, 0, basinZ);
      this.bossRig.root.rotation.set(0, Math.PI, 0);
      this.bossRig.alertMark.visible = false;
      this.bossRig.bodyGroup.position.set(0, 0.85, 0);
      this.bossRig.bodyGroup.rotation.set(Math.PI * 0.88, 0, 0.14 + Math.sin(splashT * 18) * 0.08);
      if (!this.bossSplashPlayed) {
        this.bossSplashPlayed = true;
        this.audio.playBossSplash();
        this.shake.add(0.32);
        this.spawnBurst(basinX, 0.9, basinZ, 'ice', 16);
        this.spawnBurst(basinX, 1.2, basinZ, 'fish', 8);
        this.floatScore.show(L('水花飞溅！', 'SPLASH!'), basinX, 2.3, basinZ);
        this.hudDirty = true;
      }
      const flyU = clamp(splashT / 1.45, 0, 1);
      for (let i = 0; i < this.finaleBossBasin.fishes.length; i++) {
        const f = this.finaleBossBasin.fishes[i];
        const dir = i === 0 ? -1 : 1;
        f.position.set(
          dir * (0.42 + flyU * 0.68),
          0.8 + Math.sin(flyU * Math.PI) * 2.1,
          0.1 + dir * flyU * 0.45,
        );
        f.rotation.set(flyU * 6.2, 0, dir * (0.4 + flyU * 2.2));
      }
    }
    this.bossPhase += dt * 4;
  }

  sampleAudioBusTelemetry(): ReturnType<GameAudio['sampleBusTelemetry']> {
    return this.audio.sampleBusTelemetry();
  }

  playAuditSfxBurst(): void {
    this.audio.unlock();
    this.audio.startRunMusic(0.5);
    this.audio.setChaseLevel(0.75);
    this.audio.playMeow('steal');
    this.audio.playFishSteal(0);
    this.audio.playTableHop();
    this.audio.playJumpWall();
    this.audio.playWallTap('up', 2);
    this.audio.playStarLost();
  }

  /** 预编译隐藏战斗特效、总管与机关着色器，避免游玩首次触发时爆发同步编译长尾刺 */
  async warmAllCombatShaders(renderer: THREE.WebGLRenderer): Promise<void> {
    if (this.disposed) return;
    this.floatScore.prewarm(['+1', '+2', 'SENT FLYING!', '掀翻摊位!', 'PERFECT!', '合拍!', 'BOSS -1!', 'STAGGER!']);
    const roots: Array<THREE.Object3D | undefined> = [
      this.bossRig?.root,
      this.bossChargeLaneRig?.root,
      this.bossShockwaveRig?.root,
      this.bossShockwaveRig?.torus,
      this.bossShockwaveRig?.innerRing,
      this.bossShockwaveRig?.waveWall,
      this.bossShockwaveRig?.chargeAura,
      this.bossShockwaveRig?.wallWarnLeft,
      this.bossShockwaveRig?.wallWarnRight,
      this.catLightningArcs.root,
      this.wallElectricArcs.root,
      this.outrageRing.root,
      this.netHazards[0]?.rig.root,
      this.catnipPots[0]?.rig.root,
      this.clotheslines[0]?.rig.root,
      this.wallObstacles[0]?.mesh,
      this.finaleCatDoor?.root,
      this.fx.mesh,
      this.fx.softMesh,
      this.floatScore.sprite,
      this.catFootHalo,
      this.segments[0]?.group.userData.nightGlowMesh as THREE.Object3D | undefined,
    ];
    const savedVis = new Map<THREE.Object3D, boolean>();
    const savedCull = new Map<THREE.Object3D, boolean>();
    for (const root of roots) {
      if (!root) continue;
      let cur: THREE.Object3D | null = root;
      while (cur && cur !== this.scene) {
        if (!savedVis.has(cur)) savedVis.set(cur, cur.visible);
        cur.visible = true;
        cur = cur.parent;
      }
      root.traverse((obj) => {
        if (!savedVis.has(obj)) savedVis.set(obj, obj.visible);
        if (!savedCull.has(obj)) savedCull.set(obj, obj.frustumCulled);
        obj.visible = true;
        obj.frustumCulled = false;
      });
    }
    let compilePromise: Promise<unknown>;
    try {
      // compileAsync 第一步会同步收集全材质并启动后台并行编译；同步还原 visible 避免渲染循环截获显形穿帮帧。
      compilePromise = renderer.compileAsync(this.scene, this.camera).catch(() => {});
    } finally {
      for (const [obj, vis] of savedVis) obj.visible = vis;
      for (const [obj, culled] of savedCull) obj.frustumCulled = culled;
    }
    await compilePromise;
  }

  dispose(): void {
    this.stopWallRhythm();
    this.disposed = true;
    NIGHT_RIM_UNIFORM.value = 0;
    this.resetChasers();
    this.vendorBarks.dispose();
    this.audio.dispose();
    this.cat.disposeCoat();
    this.textures.dispose();
    this.mats.dispose();
    this.fx.dispose();
    this.floatScore.dispose();
    this.finaleCatDoor.dispose();
    this.horizonBackdrop.dispose();
    this.wallElectricArcs.dispose();
    this.catLightningArcs.dispose();
    this.outrageRing.dispose();
    this.vendorShadowProxyPool.dispose();
    this.catFootHaloMat.dispose();
    this.catFootHaloTex.dispose();
    this.mechMats.dispose();
    this.clearStallModels();
    this.geo.dispose();
  }
}
