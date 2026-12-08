import * as THREE from 'three';
import type {
  CaughtKind,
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
import { getLocalizedLevelCopy, L } from './i18n';
import { ChaserMarkers, ChaserVisuals, releaseVendorRig, type ChaserView } from './chaser-visuals';
import { GameAudio } from './audio';
import { CatGait } from './cat-gait';
import { RunLoot, type MouthItem } from './run-loot';
import {
  CameraShake,
  FloatingScore,
  ParticlePool,
  easeOutCubic,
  elasticOut,
  type BurstOptions,
  type ParticleKind,
} from './fx';
import type { GameInput } from './input/input-layer';
import { WALL_CUE_GO_AT, WALL_WINDOW, wallChartPhrase, wallTickSeconds, type WallKey, type WallNote } from './sfx';
import { WallRhythmHud } from './ui/wall-rhythm';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { DEFAULT_CAT_ID, getCatDefinition, getCatLightningColor, type CatId } from './cats';
import type { AchievementId } from './achievements';
import type { AccessibilityAndAudioSettings } from './settings';
import { createDetailedCatModel } from './cat-models';
import { isCatGlbReady } from './yuzi-glb';
import {
  createGlbVendorRig,
  isBroomGlbReady,
  isVendorGlbReady,
  resolveVendorGlbId,
} from './vendor-glb';
import { ENDLESS_LEVEL_CONFIG, getLevelConfig, TOTAL_LEVELS, type LevelConfig } from './levels';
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
  OutrageAggroRing,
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
function wallJumpHeight(time: number, jumpAt: number): number {
  const t = (time - jumpAt) / WALL_JUMP_SECONDS;
  return t > 0 && t < 1 ? 2.65 * Math.sin(Math.PI * t) : 0;
}

function wallKeyToAction(key: WallKey): 'wallLeft' | 'wallRight' | 'wallUp' | 'dropWall' {
  return key === 'left' ? 'wallLeft' : key === 'right' ? 'wallRight' : key === 'up' ? 'wallUp' : 'dropWall';
}

interface BroomSwatPose {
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
function evalBroomSwat(u: number, intensity = 0.6): BroomSwatPose {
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
    armX: -0.08 + 0.16 * k,
    armY: 0.08,
    armZ: 0.20,
    elbowX: -0.04,
    spineX: 0.24 + 0.10 * k,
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
};

interface VendorPost { vendorRig: VendorRig }

interface StallEntity extends VendorPost {
  kind: StallKind;
  side: 'left' | 'right';
  z: number;
  /** 摊位是否尚未被跳上 / 掀翻 */
  intact: boolean;
  /** 甩开该追击商贩时是否算偷到鱼（仅鱼摊为 true） */
  rewardsFish: boolean;
  /** 是否为第 5~10 关刷出的「双倍大金鱼」鱼摊（吃掉 +2 条鱼） */
  isGoldenFish: boolean;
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
  animPhase: number;
  /** 0..1 发现被偷的惊跳与「!」弹出进度（1 = 已结束） */
  alertPop: number;
  /** 追击时头顶冒气计时 */
  steamTimer: number;
  /** 摊上鲜鱼偶尔扑腾的相位 */
  fishFlop: number;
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
  view?: ChaserView;
  /** 只借用还没循环的原摊位模型，逻辑坐标始终独立。 */
  visualHome?: VendorPost;
}
interface ProduceThrow {
  kind: 'leaf' | 'orange'; target: Chaser; mesh: THREE.Group;
  x: number; z: number; age: number; duration: number; exitSide: number;
}

interface PatrolEntity {
  rig: VendorRig;
  active: boolean;
  x: number;
  baseX: number;
  z: number;
  patrolAmp: number;
  patrolPhase: number;
  /** 0 = 无；(0,1) 被猫撞到时压扁后仰的进度 */
  bump: number;
}

interface WallObstacleEntity {
  mesh: THREE.Group;
  side: 'left' | 'right';
  contactTime: number;
  z: number;
  active: boolean;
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
  isBankDeliveryInFlight?: () => boolean;
  prepareFinaleDoor?: (door: THREE.Group) => void;
  onFishEarned?: (delta: number, runFishEaten: number, mode: GameMode, level: number) => void;
  onBonusWalletFish?: (bonus: number) => void;
  onAchievementUnlock?: (id: AchievementId) => void;
  onLevelCleared?: (level: number, runFishEaten: number, clearTimeMs: number) => LevelClearRecord | void;
  onEndlessFinished?: (runFishEaten: number, elapsedMs: number) => EndlessRunRecord | void;
  onRunFinished?: (runFishEaten: number) => void;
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
  };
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
    sky: '#eef4ef',
    fogNear: 66,
    fogFar: 160,
    hemiSky: '#fffef8',
    hemiGround: '#b2bf9d',
    hemiIntensity: 1.56,
    sunColor: '#fff5dc',
    sunIntensity: 2.35,
    sunOffset: [-17, 21, 14],
    fillColor: '#dff2ff',
    fillIntensity: 0.48,
    windowEmissive: '#5e4618',
    windowIntensity: 0.1,
    lanternColor: '#fff7de',
    lanternEmissive: '#ffe49e',
    lanternIntensity: 0.18,
  },
  noon: {
    sky: '#f7eed8',
    fogNear: 64,
    fogFar: 158,
    hemiSky: '#fffdf5',
    hemiGround: '#b9ad84',
    hemiIntensity: 1.48,
    sunColor: '#fff6e5',
    sunIntensity: 2.45,
    sunOffset: [-13, 24, 15],
    fillColor: '#f4f7e8',
    fillIntensity: 0.55,
    windowEmissive: '#664a1a',
    windowIntensity: 0.16,
    lanternColor: '#fff5d6',
    lanternEmissive: '#ffd573',
    lanternIntensity: 0.25,
  },
  sunset: {
    sky: '#f3caa1',
    fogNear: 58,
    fogFar: 148,
    hemiSky: '#ffe3bc',
    hemiGround: '#9f785c',
    hemiIntensity: 1.44,
    sunColor: '#ffbe7b',
    sunIntensity: 2.55,
    sunOffset: [-20, 16, 13],
    fillColor: '#ffd4e2',
    fillIntensity: 0.52,
    windowEmissive: '#ffbd52',
    windowIntensity: 0.9,
    lanternColor: '#ffe79c',
    lanternEmissive: '#ffb638',
    lanternIntensity: 1.25,
  },
  dusk: {
    sky: '#9ba6cf',
    fogNear: 60,
    fogFar: 150,
    hemiSky: '#d5deff',
    hemiGround: '#847d9c',
    hemiIntensity: 1.66,
    sunColor: '#ffe2b8',
    sunIntensity: 1.98,
    sunOffset: [-14, 22, 16],
    fillColor: '#ffe0a8',
    fillIntensity: 0.64,
    windowEmissive: '#ffd068',
    windowIntensity: 1.65,
    lanternColor: '#fff3ba',
    lanternEmissive: '#ffbe44',
    lanternIntensity: 2.1,
  },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class CatGoingOutGame {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly config: GameConfig;
  private readonly input: GameInput;
  private readonly callbacks: GameCallbacks;
  private readonly audio = new GameAudio();
  private readonly textures: ProceduralTextureSet;
  private readonly mats: MaterialLibrary;
  private readonly geo = new GeometryTracker();
  private stallGeo = new GeometryTracker();
  private builtStallPattern: readonly StallKind[] | null = null;

  private readonly hemi: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight = new THREE.DirectionalLight('#f4f7e8', 0.55);
  private baseFillIntensity = 0.55;
  private currentTimeOfDayKey: TimeOfDayKey | '' = '';
  private readonly sunTarget: THREE.Object3D;
  private readonly sunBaseOffset = new THREE.Vector3(-13, 24, 15);
  private readonly shadowSpan = 42;
  private readonly shadowMapSize = 2048;
  private readonly lightForward = new THREE.Vector3();
  private readonly lightRight = new THREE.Vector3();
  private readonly lightUp = new THREE.Vector3();
  private readonly projVec = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();

  private readonly segments: Array<{ group: THREE.Group; z: number }> = [];
  private readonly stalls: StallEntity[] = [];
  private readonly chasers: Chaser[] = [];
  private readonly chaserAtStall = new Map<VendorPost, Chaser>();
  private readonly freeGoldPosts: VendorPost[] = [];
  private readonly produceThrows: ProduceThrow[] = [];
  private activeChaserCount = 0;
  private chaserHitGrace = 0;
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
  private readonly clouds: CloudEntity[] = [];
  private readonly finaleCatDoor: FinaleCatDoorRig;
  private readonly wallElectricArcs: WallElectricArcSystem;
  private readonly outrageRing: OutrageAggroRing;
  /** 全部粒子共用一个实例化网格（一次绘制调用），对象池复用 */
  private readonly fx: ParticlePool;
  private readonly floatScore: FloatingScore;
  private readonly shake: CameraShake;
  private readonly reducedMotion: boolean;
  private reduceFlashing = false;
  private cameraShakeEnabled = true;

  private cat: CatRig;
  private activeCatId: CatId = DEFAULT_CAT_ID;
  private shopShowcase = false;
  private shopSpinOffset = 0;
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
  private pendingBonusFish = 0;
  private get carryingFish(): boolean { return this.loot.fishValue > 0; }
  private get carryingGoldenFish(): boolean { return this.loot.top === 'gold'; }
  /** 当前角色嘴里最多同时叼几件食物（普通鱼、双倍金鱼、面包各计 1 件；水果和蔬菜不占槽位）。 */
  private get stealCapacity(): number {
    return Math.max(1, getCatDefinition(this.activeCatId).stealCapacity);
  }
  /** 嘴里食物槽已满：不能再上鱼摊或面包摊，但可经过水果/蔬菜摊，或被抢回/送鱼腾出槽位后继续上桌。 */
  private get stealLimitReached(): boolean {
    return this.loot.count >= this.stealCapacity;
  }
  /** 跳上墙全过程（含扑向安全墙和飞向电墙）以及墙头奔跑期间对地面/墙根攻击完全免疫。 */
  private isWallImmune(): boolean {
    return this.onWall || this.pendingElectrocuteSide !== null;
  }
  /** 嘴满且处于非免疫地面阶段：立即引起附近商贩民愤并持续吸引范围内静止商贩。 */
  private isOutrageActive(): boolean {
    return this.phase === 'playing' && !this.levelClearPending && this.stealLimitReached && !this.isWallImmune();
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
  private onWall = false;
  private wallSide: WallSide = 'none';
  private electrifiedWallSide: WallSide = 'none';
  private pendingElectrifyWallSide: WallSide = 'none';
  private pendingElectrifyDelay = -1;
  private wallVisits = 0;
  private wallRun: {
    hud: WallRhythmHud;
    notes: WallNote[];
    tickSeconds: number;
    cursor: number;
    time: number;
    jumpAt: number;
    goAt: number;
    cueStage: number;
    tutorialMode: boolean;
    waitingForKey: boolean;
    missCount: number;
    lastHitKey: WallKey | null;
  } | null = null;
  private perfectDashTimer = 0;
  private shockedThisRun = false;
  private fruitHitCount = 0;
  private wallCombo = 0;
  private wallBoost = false;
  private wallBoostTimer = 0;
  private wallTapRate = 0;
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
  private guideTimeScale = 1;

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
    options: { maxAnisotropy?: number; initialCatId?: CatId; catShopEnabled?: boolean } = {},
  ) {
    this.scene = scene;
    this.camera = camera;
    this.config = config;
    this.input = input;
    this.callbacks = callbacks;
    this.catShopEnabled = options.catShopEnabled ?? true;

    this.bestFish = callbacks.getProgress?.().bestFish ?? 0;
    this.currentLevelConfig = getLevelConfig(callbacks.getProgress?.().currentLevel ?? 1);
    this.activeCatId = options.initialCatId ?? this.getEffectiveSelectedCatId();

    // 暖奶油日光天幕与柔和远景雾（呼应绘本微缩风）
    this.scene.background = new THREE.Color(config.background);
    this.scene.fog = new THREE.Fog(config.background, 64, 158);
    this.camera.far = Math.min(this.camera.far, this.scene.fog.far);
    this.camera.updateProjectionMatrix();

    // 柔和奶油日光三点布光
    this.hemi = new THREE.HemisphereLight('#fffdf5', '#b9ad84', 1.48);
    this.scene.add(this.hemi);

    this.fillLight.position.set(12, 13, 16);
    this.scene.add(this.fillLight);

    this.sunLight = new THREE.DirectionalLight('#fff6e5', 2.45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    const halfSpan = this.shadowSpan / 2;
    this.sunLight.shadow.camera.left = -halfSpan;
    this.sunLight.shadow.camera.right = halfSpan;
    this.sunLight.shadow.camera.top = halfSpan;
    this.sunLight.shadow.camera.bottom = -halfSpan;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 80;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.02;
    this.sunLight.shadow.radius = 2.8;

    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunLight);

    // 光空间正交基（用于阴影纹素量化，避免跑酷前进时投影闪烁）
    this.lightForward.copy(this.sunBaseOffset).negate().normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    this.lightRight.crossVectors(this.lightForward, worldUp).normalize();
    this.lightUp.crossVectors(this.lightRight, this.lightForward).normalize();

    this.textures = createProceduralTextures({ anisotropy: options.maxAnisotropy ?? 1 });
    this.mats = createMaterialLibrary(this.textures);

    this.reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    this.reduceFlashing = this.reducedMotion;
    this.cameraShakeEnabled = !this.reducedMotion;
    this.fx = new ParticlePool(280);
    this.scene.add(this.fx.mesh);
    this.floatScore = new FloatingScore();
    this.scene.add(this.floatScore.sprite);
    this.shake = new CameraShake(this.reducedMotion ? 0 : 1);

    // 六种街景轮换，额外的远景段共享已合批的几何体和材质。
    const streetVariants = 6;
    for (let i = 0; i < WORLD_METRICS.SEGMENT_COUNT; i++) {
      const seg = i < streetVariants
        ? createStreetSegment(this.mats, this.geo, i)
        : this.segments[i % streetVariants].group.clone();
      this.scene.add(seg);
      this.segments.push({ group: seg, z: 0 });
    }

    // 构建主角小猫（支持五只精细建模猫咪热切换）
    this.cat = createDetailedCatModel(this.activeCatId, this.mats);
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
        bump: 0,
      });
    }

    // 同时预告当前谱面的上箭头，并保留刚跨过的横栏直至出镜。
    for (let i = 0; i < 4; i++) {
      const mesh = createWallObstacleModel(this.mats, this.geo);
      mesh.visible = false;
      this.scene.add(mesh);
      this.wallObstacles.push({
        mesh,
        side: i % 2 === 0 ? 'left' : 'right',
        z: -50 - i * 48,
        contactTime: 0,
        active: false,
        hit: false,
      });
    }

    // 构建飘浮天际的柔和粘土白云
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const mesh = createCloudMesh(this.mats, this.geo, 0.9 + (i % 3) * 0.24);
      const baseX = side * (14.5 + (i % 3) * 2.6);
      const y = 9.8 + (i % 2) * 1.4;
      const z = -12 - i * 28;
      mesh.position.set(baseX, y, z);
      this.scene.add(mesh);
      this.clouds.push({ mesh, baseX, y, z, driftPhase: i * 1.3 });
    }

    // 第 10 关终章死胡同白光猫洞（平时隐藏，通关第 10 关时现身在道路尽头）
    this.finaleCatDoor = createFinaleCatDoorModel(this.mats, this.geo);
    this.scene.add(this.finaleCatDoor.root);

    // 围墙栏杆头蓝色高压电流系统与满嘴民愤贴地范围圈
    this.wallElectricArcs = new WallElectricArcSystem();
    this.scene.add(this.wallElectricArcs.root);
    this.outrageRing = new OutrageAggroRing();
    this.scene.add(this.outrageRing.root);

    this.resetWorld('title');
  }

  private clearStallModels(): void {
    for (const s of this.stalls) {
      s.stallRig.root.removeFromParent();
      releaseVendorRig(s.vendorRig);
      if (s.partner) releaseVendorRig(s.partner.vendorRig);
    }
    for (const post of this.freeGoldPosts) releaseVendorRig(post.vendorRig);
    this.stalls.length = this.freeGoldPosts.length = 0;
    this.stallGeo.dispose();
  }

  /** 按当前关卡的摊位编排构建/刷新 14 个摊位与摊主（切关时安全释放旧摊位几何体，零内存泄漏） */
  private rebuildStallsForLevel(levelCfg: LevelConfig): void {
    if (this.builtStallPattern === levelCfg.stallPattern && this.stalls.length === levelCfg.stallPattern.length) {
      return;
    }
    this.clearStallModels();
    this.stallGeo = new GeometryTracker();

    const pattern = levelCfg.stallPattern;
    for (let i = 0; i < pattern.length; i++) {
      const side: 'left' | 'right' = i % 2 === 0 ? 'left' : 'right';
      const variant: 0 | 1 = i % 4 < 2 ? 0 : 1;
      const kind = pattern[i];
      const stallRig = createFishStallModel(this.mats, this.stallGeo, side, variant, kind);
      const vendorRig = this.buildVendorRig(this.stallGeo, variant, false, kind);
      this.scene.add(stallRig.root, vendorRig.root);
      this.stalls.push({
        kind,
        side,
        z: 0,
        intact: true,
        rewardsFish: false,
        isGoldenFish: false,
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
        animPhase: i * 1.1,
        alertPop: 1,
        steamTimer: 0,
        fishFlop: i * 0.73,
      });
    }
    this.builtStallPattern = pattern;
  }

  /** 将全部 14 个摊位与摊主摆放到两侧人行道正确 Z 轴位置，防止重建后堆叠在马路正中央 (0,0,0) */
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
    const wideFactor = clamp((aspect - 1.7) / 0.5, 0, 1);
    // 落在平坦马路内侧（道路左缘 -3.10 以右留出充足余量），杜绝前爪卡穿人行道台阶并避开居中卡片
    const landX = THREE.MathUtils.lerp(-2.34, -2.50, wideFactor);
    const tx = THREE.MathUtils.lerp(landX, -0.58, portraitFactor);
    const tz = THREE.MathUtils.lerp(2.05, 2.35, portraitFactor);
    this.cat.root.position.set(tx, 0, tz);
  }

  pauseAudioForVideo(): void {
    this.audio.pauseForEndingVideo();
  }

  resumeAudioAfterVideo(): void {
    this.audio.resumeAfterEndingVideo();
  }

  setSelectedLevel(level: number): void {
    if (this.phase !== 'title') return;
    const nextCfg = getLevelConfig(level);
    if (this.currentLevelConfig.level === nextCfg.level) return;
    this.currentLevelConfig = nextCfg;
    this.applyTimeOfDayLighting(true);
    this.rebuildStallsForLevel(nextCfg);
    this.layoutStallsForLevel(nextCfg, false);
    this.emitHud();
  }

  applySettings(settings: AccessibilityAndAudioSettings): void {
    this.audio.setBgmVolume(settings.bgmVolume);
    this.audio.setSfxVolume(settings.sfxVolume);
    this.reduceFlashing = settings.reduceFlashing;
    this.cameraShakeEnabled = settings.cameraShake;
    this.shake.setIntensity(settings.cameraShake && !this.reducedMotion ? 1 : 0);
  }

  playAchievementSound(): void {
    this.audio.playAchievement();
  }

  private resolveTimeOfDayKey(): TimeOfDayKey {
    if (this.isEndlessMode() && this.phase === 'playing') {
      const sec = this.elapsedMs * 0.001;
      if (sec < 18) return 'morning';
      if (sec < 36) return 'noon';
      if (sec < 56) return 'sunset';
      return 'dusk';
    }
    const lv = this.currentLevelConfig.level;
    if (lv <= 3) return 'morning';
    if (lv <= 6) return 'noon';
    if (lv <= 9) return 'sunset';
    return 'dusk';
  }

  private applyTimeOfDayLighting(force = false): void {
    const key = this.resolveTimeOfDayKey();
    if (!force && key === this.currentTimeOfDayKey) return;
    this.currentTimeOfDayKey = key;
    const preset = TIME_OF_DAY_PRESETS[key];
    const skyHex = key === 'noon' ? this.config.background : preset.sky;
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.set(skyHex);
    } else {
      this.scene.background = new THREE.Color(skyHex);
    }
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.set(skyHex);
      this.scene.fog.near = preset.fogNear;
      this.scene.fog.far = preset.fogFar;
    }
    this.hemi.color.set(preset.hemiSky);
    this.hemi.groundColor.set(preset.hemiGround);
    this.hemi.intensity = preset.hemiIntensity;

    this.sunLight.color.set(preset.sunColor);
    this.sunLight.intensity = preset.sunIntensity;
    this.sunBaseOffset.set(...preset.sunOffset);
    this.lightForward.copy(this.sunBaseOffset).negate().normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    this.lightRight.crossVectors(this.lightForward, worldUp).normalize();
    this.lightUp.crossVectors(this.lightRight, this.lightForward).normalize();

    this.fillLight.color.set(preset.fillColor);
    this.baseFillIntensity = preset.fillIntensity;
    this.fillLight.intensity = preset.fillIntensity;

    this.mats.windowPane.emissive.set(preset.windowEmissive);
    this.mats.windowPane.emissiveIntensity = preset.windowIntensity;
    this.mats.lanternGlow.color.set(preset.lanternColor);
    this.mats.lanternGlow.emissive.set(preset.lanternEmissive);
    this.mats.lanternGlow.emissiveIntensity = preset.lanternIntensity;
  }

  unlockAudio(): void {
    this.audio.unlock();
  }

  preloadMarketProps(anisotropy: number): Promise<void> {
    return this.mats.marketProps.preload(anisotropy);
  }

  startTitleMusic(): void {
    this.audio.startTitleMusic();
  }

  toggleMuted(): boolean {
    return this.audio.toggleMuted();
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
    this.cat.root.position.copy(prevPos);
    this.cat.root.rotation.copy(prevRot);
    this.scene.add(this.cat.root);

    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.setMouthItem(this.loot.top);
    this.cat.setMouthOpen?.(this.mouthOpen);
    if (this.phase === 'playing' && this.startCountdownTimer <= 0.35) this.poseRunningPaws();
    if (celebrate) {
      this.kickSquash(-0.16, 5.8);
      this.spawnBurst(this.catX, this.catY + 0.78, this.catZ, 'star', 14, { jitter: 0.55 });
    }
    this.emitHud();
  }

  /** 猫咪 GLB 异步加载就绪后保持当前状态并替换临时模型。 */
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
    this.cat.root.position.copy(prevPos);
    this.cat.root.rotation.copy(prevRot);
    this.cat.setMouthItem(prevMouthVisible || this.loot.top ? this.loot.top ?? 'fish' : null);
    this.cat.lightningGroup.visible = prevLightningVisible;
    this.cat.boostTrail.visible = prevBoostVisible;
    this.cat.stunGroup.visible = prevStunVisible;
    this.scene.add(this.cat.root);

    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.setMouthOpen?.(this.mouthOpen);
    const weaveAmp = THREE.MathUtils.smoothstep(this.snakeMorph, 0.1, 0.7) * (0.38 + this.lightningLevel * 0.02);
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
  ): VendorRig {
    const glbRig = createGlbVendorRig(this.mats, geo, stallKind, patrol);
    if (glbRig) {
      if (!patrol && !glbRig.hasGlbBroom) this.fallbackVendorPending = true;
      return glbRig;
    }
    this.fallbackVendorPending = true;
    return createVendorModel(this.mats, geo, variant, patrol, stallKind);
  }

  /**
   * 商贩与扫把 3D GLB 模型异步解码完成后无感热升级：
   * - 原地保持每个商贩与巡街行人的坐标、朝向、可见性、惊觉感叹号与追击姿态，零闪烁零跳变；
   * - 返回本次实际升级的角色数量。
   */
  upgradeVendorsToGlb(maxRigs = Infinity): number {
    let upgraded = 0;

    const upgrade = (old: VendorRig, kind: StallKind, geo: GeometryTracker) => {
      if (old.isGlbBacked ? (old.hasGlbBroom || !isBroomGlbReady()) : !isVendorGlbReady(resolveVendorGlbId(kind, false))) return;
      const next = createGlbVendorRig(this.mats, geo, kind, false);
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
    if (this.chaserVisuals && upgraded < maxRigs) upgraded += this.chaserVisuals.upgradeRigs(upgrade, maxRigs - upgraded);

    for (let i = 0; i < this.patrols.length && upgraded < maxRigs; i++) {
      const patrol = this.patrols[i];
      const oldRig = patrol.rig;
      const targetId = resolveVendorGlbId('fish', true);
      if (oldRig.isGlbBacked || !isVendorGlbReady(targetId)) continue;

      const nextRig = createGlbVendorRig(this.mats, this.geo, 'fish', true);
      if (!nextRig) continue;

      nextRig.root.position.copy(oldRig.root.position);
      nextRig.root.rotation.copy(oldRig.root.rotation);
      nextRig.root.visible = oldRig.root.visible;

      this.scene.remove(oldRig.root);
      this.scene.add(nextRig.root);
      patrol.rig = nextRig;
      this.animateVendor(nextRig, patrol.patrolPhase * 2, 'walk', { bump: patrol.bump });
      upgraded++;
    }

    if (upgraded > 0) {
      this.syncVendorShadowDetail();
    }
    let stillPending = Boolean(this.chaserVisuals?.hasPendingUpgrade());
    if (!stillPending) {
      for (const s of this.stalls) {
        if (!s.vendorRig.isGlbBacked || !s.vendorRig.hasGlbBroom) { stillPending = true; break; }
        if (s.partner && (!s.partner.vendorRig.isGlbBacked || !s.partner.vendorRig.hasGlbBroom)) {
          stillPending = true; break;
        }
      }
    }
    if (!stillPending) {
      for (const post of this.freeGoldPosts) {
        if (!post.vendorRig.isGlbBacked || !post.vendorRig.hasGlbBroom) { stillPending = true; break; }
      }
    }
    if (!stillPending) {
      for (const p of this.patrols) {
        if (!p.rig.isGlbBacked) { stillPending = true; break; }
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

  /** 验收辅助：快速进入指定关卡并触发达标过关（用于验证防跳关与第 10 关白光猫洞过场） */
  debugTriggerLevelClear(level?: number): void {
    const targetLevel = level ?? this.currentLevelConfig.level;
    this.gameMode = 'stage';
    this.currentLevelConfig = getLevelConfig(targetLevel);
    if (this.phase !== 'playing') {
      this.resetWorld('playing', false);
    }
    this.startCountdownTimer = 0;
    this.lastCountdownStep = -1;
    this.loot.reset();
    for (let i = 0; i < this.currentLevelConfig.targetFish; i++) this.loot.push('fish');
    this.loot.bankFish();
    this.stopWallRhythm();
    this.onWall = false;
    this.wallSide = 'none';
    this.transitionActive = false;
    this.tableLeapStage = 'none';
    this.catY = 0;
    this.elapsedMs = Math.max(this.elapsedMs, 12340);
    for (const s of this.stalls) {
      s.vendorState = 'idle';
      s.rewardsFish = false;
    }
    this.hate = 0;
    this.beginLevelClear();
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
      const weaveAmp = 0.38 + this.lightningLevel * 0.02;
      const snakeHeadYaw = Math.atan(snakeWeaveDxDz(this.catZ + headZ, weaveAmp)) * 0.72;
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
    const inStartLock = this.startCountdownTimer > 0.35;
    if (this.phase !== 'playing' || !this.onWall || this.levelClearPending || inStartLock) this.stopWallRhythm();
    if (this.phase !== 'playing' || this.levelClearPending || inStartLock) {
      this.input.setControlsVisible(false);
      this.input.setActionHighlighted('wallLeft', false);
      this.input.setActionHighlighted('wallRight', false);
      this.input.setActionHighlighted('wallUp', false);
      this.input.setActionHighlighted('dropWall', false);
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
    const canUseGround = !this.onWall && !controlLocked;
    const canUseWall = this.onWall && !controlLocked;
    const canJumpNow = canUseGround && (!this.transitionActive || this.tableLeapStage === 'down');
    this.input.setAxisControlVisible('move', canUseGround);
    this.input.setActionButtonVisible('jumpWall', canJumpNow);
    const expected = this.wallRun?.notes[this.wallRun.cursor]?.key;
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

  private getDynamicSpeedProfile(): {
    groundTarget: number;
    maxWallCap: number;
    distanceSpeedBonus: number;
    endlessBonus: number;
  } {
    const cfg = this.currentLevelConfig;
    const wallCapMul = getCatDefinition(this.activeCatId).perk.wallSpeedCapMul;
    const dashBoost = this.perfectDashTimer > 0 ? 3.2 : 0;
    if (this.isEndlessMode()) {
      const endlessBonus = this.computeEndlessSpeedBonus();
      const groundTarget = cfg.baseSpeed + endlessBonus + dashBoost;
      const maxWallCap = Math.min(54, Math.max(this.config.maxWallBoostSpeed, groundTarget + 16.5) * wallCapMul);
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
        groundTarget,
        maxWallCap,
        distanceSpeedBonus: endlessBonus,
        endlessBonus,
      };
    }
    const distanceSpeedBonus = Math.min(2.2, this.distance * 0.0035);
    const groundTarget = cfg.baseSpeed + distanceSpeedBonus + dashBoost;
    const maxWallCap = (this.config.maxWallBoostSpeed + distanceSpeedBonus * 0.6) * wallCapMul;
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

  startRun(levelOverride?: number): void {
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

    const fromTitle = this.phase === 'title';
    this.resetWorld('playing', fromTitle && !this.reducedMotion);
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
          '第 1 关：偷鱼上墙，踩中末拍 ↓，送回 1 条就过关！',
          'Stage 1: Steal a fish, climb the wall and hit the final ↓ to bank it!',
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

  startEndlessRun(): void {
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
    this.currentLevelConfig = ENDLESS_LEVEL_CONFIG;

    const fromTitle = this.phase === 'title';
    this.resetWorld('playing', fromTitle && !this.reducedMotion);
    if (fromTitle && !this.reducedMotion) {
      this.titleIntroTimer = 0.78;
      this.titleYawBlend = 1;
      this.kickSquash(-0.14, -4.4);
      this.spawnBurst(this.catX, 0.08, this.catZ, 'lightning', 10, { ring: true, speedScale: 0.95 });
    }
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    this.emitToast(
      L(
        '⚡ 无限模式开启！速度会越来越快，尽可能多偷鲜鱼冲上排行榜！',
        '⚡ Endless Rush! Speed keeps rising—snatch as many fish as you can!',
      ),
      'boost',
    );
    this.emitHud();
  }

  restartRun(): void {
    this.audio.unlock();
    this.shopShowcase = false;
    this.inspectMode = null;
    const selected = this.getEffectiveSelectedCatId();
    if (selected !== this.activeCatId) {
      this.setCat(selected, false);
    }
    if (this.isEndlessMode()) {
      this.currentLevelConfig = ENDLESS_LEVEL_CONFIG;
    }
    this.resetWorld('playing', false);
    this.audio.startRunMusic(wallTickSeconds(this.currentLevelConfig.level));
    this.audio.playMeow('start', 0.08);
    const cfg = this.currentLevelConfig;
    this.emitToast(
      this.isEndlessMode()
        ? L(
            '⚡ 再冲无限模式！越跑越快，挑战更高的偷鱼纪录！',
            '⚡ Endless Rush again! Beat your fish record as speed climbs!',
          )
        : cfg.isTutorial
          ? L('重练第 1 关：上墙，踩中末拍 ↓ 送回 1 条鱼！', 'Retry Stage 1: Bank a fish on the final ↓!')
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

  startNextLevel(): void {
    this.gameMode = 'stage';
    const nextLv = Math.min(TOTAL_LEVELS, this.currentLevelConfig.level + 1);
    this.startRun(nextLv);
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
        const rec = this.callbacks.onEndlessFinished?.(this.levelFishEaten, this.elapsedMs);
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
      this.handleWallKey('down', this.audio.wallTime());
    } else if (!this.transitionActive || this.tableLeapStage === 'down') {
      this.tableLeapStage = 'none';
      this.tableLeapStall = null;
      this.jumpToWall();
    }
  }

  triggerWallKey(dir: WallKey): void {
    this.audio.unlock();
    if (this.phase !== 'playing' || this.stunned || this.electrocuted || this.pendingElectrocuteSide !== null || !this.onWall || this.levelClearPending) return;
    this.handleWallKey(dir, this.audio.wallTime());
  }

  private resetWorld(nextPhase: GamePhase, preserveCamera = false): void {
    const cfg = this.currentLevelConfig;
    this.resetChasers();
    this.wallVisits = 0;
    this.rebuildStallsForLevel(cfg);

    this.phase = nextPhase;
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

    this.loot.reset();
    this.creditedRun = false;
    this.pendingBonusFish = 0;
    this.fishStallSpawnCounter = 0;
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;
    this.spilledStalls = 0;
    this.wrongStallsHit = 0;

    this.transitionActive = false;
    this.transitionTimer = 0;

    this.onWall = false;
    this.wallSide = 'none';
    this.electrifiedWallSide = 'none';
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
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
    this.cat.setElectrocute?.(0, 0, this.reduceFlashing);
    this.wallElectricArcs.update('none', 0, 0, this.reducedMotion || this.reduceFlashing);
    this.outrageRing.update(false, 0, 0, this.outrageAggroRadius, 0, 1, this.reducedMotion || this.reduceFlashing);
    this.perfectDashTimer = 0;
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
    this.timeRemaining = cfg.timeLimitSec;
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
    this.fillLight.intensity = this.baseFillIntensity;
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

    // 从身后一段开始，向前铺满街景池。
    for (let i = 0; i < this.segments.length; i++) {
      const z = WORLD_METRICS.SEGMENT_LENGTH * (0.5 - i);
      this.segments[i].z = z;
      this.segments[i].group.position.set(0, 0, z);
    }

    // 重置摊位与摊贩（第 1 关首摊贴近开局左侧方便第一眼就看清实操目标）
    this.layoutStallsForLevel(cfg, nextPhase === 'playing');

    // 重置路中漫步行人（按当前关卡配置启用；第 1 关隐藏无路人干扰）
    const patrolSpacing = cfg.doublePatrolLane ? 42 : 54;
    for (let i = 0; i < this.patrols.length; i++) {
      const patrol = this.patrols[i];
      const active = i < cfg.patrolCount;
      patrol.active = active;
      patrol.rig.root.visible = active;
      if (cfg.doublePatrolLane && i === 1) {
        // 第 4 关起：第 2 位行人贴近第 1 位做错位窄道阻挡
        patrol.z = -58;
        patrol.baseX = 1.45;
        patrol.patrolAmp = 0.72;
      } else {
        patrol.z = -54 - i * patrolSpacing;
        patrol.baseX = cfg.doublePatrolLane && i === 0 ? -1.35 : i === 0 ? 0 : i % 2 === 1 ? -1.15 : 1.15;
        patrol.patrolAmp = cfg.doublePatrolLane && i === 0 ? 0.65 : i === 0 ? 0.25 : 1.15;
      }
      patrol.x = patrol.baseX;
      patrol.patrolPhase = i * 1.6;
      patrol.rig.root.position.set(patrol.x, 0, patrol.z);
      patrol.rig.root.rotation.y = 0;
      patrol.bump = 0;
    }

    // 横栏只随本次墙上谱面的上箭头出现；地面和新一局不残留旧障碍。
    for (const obs of this.wallObstacles) obs.active = obs.mesh.visible = false;

    // 重置飘浮白云
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.z = -12 - i * 28;
      c.mesh.position.set(c.baseX, c.y, c.z);
    }

    this.cat.setMouthItem(null);
    this.cat.stunGroup.visible = false;
    this.cat.boostTrail.visible = false;
    this.cat.lightningGroup.visible = false;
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

    if (willCountdown) {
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

    if (stall.kind === 'fish' && allowGolden && this.currentLevelConfig.hasGoldenFish) {
      this.fishStallSpawnCounter += 1;
      // 第 5~10 关每第 3 个鱼摊刷一条闪耀「双倍大金鱼」（吃掉 +2 条）
      if (this.fishStallSpawnCounter % 3 === 0) {
        stall.isGoldenFish = true;
      }
    }

    const rig = stall.stallRig;
    rig.root.visible = true;
    rig.root.position.set(sign * WORLD_METRICS.STALL_CENTER_X, 0, z);
    rig.basinGroup.position.set(rig.basinOriginX, rig.basinOriginY, 0);
    rig.basinGroup.rotation.set(0, 0, 0);
    rig.stolenFish.visible = stall.kind === 'fish';
    rig.setGoldenFish(stall.isGoldenFish);
    rig.stolenFish.scale.setScalar(stall.isGoldenFish ? 1.88 : 1.38);
    for (const slot of rig.spilledFish) {
      slot.mesh.position.copy(slot.restPos);
      slot.mesh.rotation.set(0, slot.restRotY, slot.restRotZ);
    }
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
    rig.root.visible = true; rig.root.position.set(x, 0, z); rig.root.rotation.set(0, yaw, 0);
    rig.angryBrows.visible = rig.alertMark.visible = false;
    rig.alertMark.scale.setScalar(1);
    rig.bodyGroup.position.set(0, 0, 0); rig.bodyGroup.scale.setScalar(1); rig.bodyGroup.rotation.set(0, 0, 0);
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

    // 跳上桌面都会把货盘踩翻滚落满地
    stall.spillActive = true;
    stall.spillTime = 0;
    this.spilledStalls += 1;

    this.provokeStall(stall);
    this.shake.add(0.15);
    this.audio.playVendorAlert();
    const x = stall.stallRig.root.position.x;
    if (stall.kind === 'fish') {
      this.loot.push(stall.isGoldenFish ? 'gold' : 'fish');
      this.fishStolen++;
      if (this.fishStolen === 1 && this.currentLevelConfig.isTutorial) this.choiceRemaining = 5;
      this.audio.playFishSteal();
      this.spawnBurst(x, 1.35, stall.z, 'fish', stall.isGoldenFish ? 14 : 8);
      this.floatScore.show(stall.isGoldenFish ? '+2' : '+1', x, 1.65, stall.z);
    } else {
      if (stall.kind === 'bakery') {
        this.loot.push('bread');
        this.emitToast(L('叼到面包！下次被抓时，摊主拿走面包就不追了。', 'Bread on top! The next vendor to catch you stops for a snack.'), 'boost');
      } else {
        this.wrongStallsHit++;
      }
      this.audio.playBumpPasserby();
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

    // 跳向已通电的围墙时：扑到带电栏杆处立即触电变身卡通猫骨并摔落眩晕
    if (side === this.electrifiedWallSide) {
      this.pendingElectrocuteSide = side;
      this.transitionActive = true;
      this.transitionTimer = 0;
      this.transitionDuration = 0.2;
      this.transStartX = this.catX;
      this.transStartY = this.catY;
      this.transEndX = sign * (WORLD_METRICS.WALL_CENTER_X - 0.36);
      this.transEndY = WORLD_METRICS.WALL_TOP_Y + 0.38;
      this.transArcHeight = 0.85;
      this.audio.playJumpWall();
      this.kickSquash(-0.15, 5.8);
      this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 6);
      this.syncControlsForState();
      this.emitHud();
      return;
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
      this.emitToast(L('⚡ 对侧围墙已断电！', '⚡ Opposite wall discharged!'), 'boost');
    }

    this.onWall = true;
    this.wallSide = side;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.lastWallTapTime = -10;
    this.snakeOffset = this.snakeTargetOffset = 0.45;
    this.speed = this.getDynamicSpeedProfile().groundTarget * 0.72;
    const tickSeconds = wallTickSeconds(this.currentLevelConfig.level);
    const visit = this.wallVisits++;
    const tutorialMode = this.currentLevelConfig.isTutorial;
    const notes = wallChartPhrase(visit, tickSeconds);
    const hud = new WallRhythmHud(
      this.input.platform === 'mobile',
      tickSeconds,
      tutorialMode,
      (key, stamp) => this.input.queuePress(wallKeyToAction(key), stamp),
    );
    const goAt = WALL_CUE_GO_AT;
    this.wallRun = {
      hud,
      notes,
      tickSeconds,
      cursor: 0,
      time: 0,
      jumpAt: -10,
      goAt,
      cueStage: 0,
      tutorialMode,
      waitingForKey: false,
      missCount: 0,
      lastHitKey: null,
    };
    hud.batch(notes);
    hud.draw(notes, 0, 0, 0, { tutorial: tutorialMode, waiting: false });
    this.audio.startWallDj(tickSeconds, visit, tutorialMode);
    this.audio.updateWallDj(notes, tutorialMode ? 0 : this.audio.wallTime());
    this.queueWallObstacles(notes);

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.24;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * WORLD_METRICS.WALL_CENTER_X + this.snakeOffset;
    this.transEndY = WORLD_METRICS.WALL_TOP_Y;
    this.transArcHeight = 1.15;

    this.audio.playJumpWall();
    this.kickSquash(-0.16, 6.2);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 7);
    this.spawnBurst(this.catX, this.catY + 0.06, this.catZ, 'dust', 6, { ring: true, sizeScale: 0.85 });
    this.syncControlsForState();
    this.emitHud();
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
      sign * WORLD_METRICS.WALL_CENTER_X,
      WORLD_METRICS.WALL_TOP_Y + WORLD_METRICS.WALL_BAR_HEIGHT + 0.04,
      this.catZ - 1.2,
      'lightning',
      10,
    );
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
    this.electrifiedWallSide = side;

    this.electrocuted = true;
    this.shockedThisRun = true;
    this.electrocuteTimer = 0.58;
    this.electrocuteSide = side;
    this.electrocuteShockPhase = 0;
    this.electrocuteSparkTimer = 0;
    this.speed = 1.8;

    const lost = this.loot.dropTopItem();
    if (lost) {
      this.mouthFishPop = 1;
      this.cat.setMouthItem(this.loot.top);
      this.floatScore.show(
        lost === 'gold' ? '−2' : lost === 'bread' ? '−🥖' : '−1',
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
    this.shake.add(0.55);
    this.spawnBurst(this.catX, this.catY + 0.48, this.catZ, 'lightning', 16);
    this.emitToast(
      lost === 'bread'
        ? L('⚡ 被电晕，面包掉了！去另一边上墙才能断电！', '⚡ Electrocuted & dropped bread! Climb the other wall to discharge!')
        : lost
          ? L('⚡ 被电晕，鱼掉了！去另一边上墙才能断电！', '⚡ Electrocuted & dropped a fish! Climb the other wall to discharge!')
          : L('⚡ 这边围墙通电了！去另一边上墙才能断电！', '⚡ Wall electrified! Climb the other wall to discharge it!'),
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
    this.transitionDuration = 0.25;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * 2.15;
    this.transEndY = 0;
    this.transArcHeight = 0.65;

    this.audio.playDropWall();
    this.kickSquash(0.06, 2.4);
    this.scheduleWallElectrifyOnDepart(departedSide);
    // 正常存鱼下墙给予短促落地衔接缓冲，避免刚送完鱼就被墙根保留的追兵瞬间拦截
    this.chaserHitGrace = Math.max(this.chaserHitGrace, 0.85);
    this.syncControlsForState();
    this.emitHud(delivery);
  }

  private stopWallRhythm(holdAudio = 0): void {
    if (!this.wallRun) return;
    this.wallRun.hud.dispose();
    this.wallRun = null;
    this.audio.stopWallDj(holdAudio);
    for (const obs of this.wallObstacles) obs.active = obs.mesh.visible = false;
  }

  /** 长帧跨过横栏和末拍时，先判定猫是否已经撞栏。 */
  private finishWallPhrase(time: number, result: 'hit' | 'miss', elapsedOnPress = this.elapsedMs): void {
    if (!this.wallRun) return;
    this.wallRun.time = time;
    this.updateWallObstacles();
    if (!this.onWall) return;
    if (result === 'hit') {
      // 最早可在拍前 160ms 按中，给录音的末拍重音留出发声时间。
      const notes = this.wallRun.notes;
      const wasPerfectWall = this.wallRun.missCount === 0 && notes.length >= 3;
      this.stopWallRhythm(Math.max(0, notes[notes.length - 1].time - time) + 0.18);
      this.audio.playWallFinish();
      // 闯关与无限模式都存鱼：闯关用存鱼数过关，无限模式只累计条数，并连同面包一起清空嘴部。
      const clearedBread = this.loot.breadCount;
      const count = this.loot.bankFish();
      this.cat.setMouthItem(this.loot.top);
      if (count > 0 || clearedBread > 0) this.hudDirty = true;
      let delivery: HudSnapshot['bankDelivery'] = null;
      if (count > 0) {
        this.cat.mouthFish.getWorldPosition(this.projVec).project(this.camera);
        delivery = {
          total: this.loot.bankedFish, count,
          originX: (this.projVec.x + 1) / 2, originY: (1 - this.projVec.y) / 2,
        };
        this.mouthOpen = Math.max(this.mouthOpen, 0.7);
        this.cat.setMouthOpen?.(this.mouthOpen);

        // 单趟连送 ≥2 条鱼额外赠送猫舍鲜鱼赏金（随终局统一结算入账；闯关中途退出随本局鲜鱼一并丢失）
        if (count >= 2) {
          const bonus = count >= 4 ? 3 : count - 1;
          this.pendingBonusFish += bonus;
          this.hudDirty = true;
          this.audio.playBigHaul();
          this.floatScore.show(`BIG HAUL +${bonus}`, this.catX, this.catY + 1.55, this.catZ - 0.5);
          this.spawnBurst(this.catX, this.catY + 0.9, this.catZ, 'star', 10, { jitter: 0.45 });
          this.emitToast(
            this.isEndlessMode()
              ? L(
                  `一趟连送 ${count} 条！本局结算额外赏金 +${bonus} 条鱼！`,
                  `Big Haul (${count} fish)! +${bonus} bonus fish on run settle!`,
                )
              : L(
                  `一趟连送 ${count} 条！过关后额外赏金 +${bonus} 条鱼！`,
                  `Big Haul (${count} fish)! +${bonus} bonus fish on stage clear!`,
                ),
            'score',
          );
          if (count >= 3) {
            this.callbacks.onAchievementUnlock?.('big_haul');
          }
        }
      } else if (clearedBread > 0) {
        this.emitToast(
          L('下墙清空了嘴里的面包，空出嘴继续偷鱼吧！', 'Bread cleared on drop — mouth is free to steal fish!'),
          'boost',
        );
      }
      // 只有闯关模式按存鱼数过关；无限模式没有目标，只累计条数。
      const won = !this.isEndlessMode() && count > 0 && this.loot.bankedFish >= this.currentLevelConfig.targetFish;
      if (won) {
        this.elapsedMs = elapsedOnPress;
        this.timeRemaining = Math.max(0, this.currentLevelConfig.timeLimitSec - elapsedOnPress / 1000);
      }
      this.dropFromWall(delivery);
      if (wasPerfectWall && !won) {
        const perk = getCatDefinition(this.activeCatId).perk;
        this.perfectDashTimer = 1.5 + perk.perfectDashBonusSec;
        this.audio.playPerfectWall();
        this.floatScore.show('PERFECT WALL!', this.catX, 1.8, this.catZ - 1.0);
        this.spawnBurst(this.catX, 0.65, this.catZ, 'lightning', 12);
        this.emitToast(
          L('✨ 完美墙头零失误！获得余电疾跑冲刺！', '✨ Purrfect Wall Run! Post-drop sprint boost!'),
          'boost',
        );
      }
      if (wasPerfectWall) {
        this.callbacks.onAchievementUnlock?.('perfect_wall');
      }
      if (won) this.beginLevelClear();
    } else this.triggerWallStun('missedDrop');
  }

  private effectiveWallWindow(): number {
    return WALL_WINDOW + getCatDefinition(this.activeCatId).perk.wallWindowBonusMs * 0.001;
  }

  private advanceWallChart(time: number): void {
    const run = this.wallRun;
    if (!run) return;
    const win = this.effectiveWallWindow();
    const previousCursor = run.cursor;
    while (run.cursor < run.notes.length && run.notes[run.cursor].time + win < time) {
      run.cursor++;
      run.missCount++;
    }
    if (run.cursor === previousCursor) return;
    if (run.cursor === run.notes.length) {
      this.finishWallPhrase(time, 'miss');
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
      if (dir === 'down') {
        this.finishWallPhrase(note.time, 'hit', elapsedOnPress);
        return;
      }
      if (dir === 'up') {
        run.time = time;
        this.updateWallObstacles();
        if (!this.onWall) return;
        run.jumpAt = time;
        const targetContact = note.time + WALL_JUMP_SECONDS / 2;
        for (const obs of this.wallObstacles) {
          if (obs.active && !obs.hit && Math.abs(obs.contactTime - targetContact) < 0.06) {
            obs.contactTime = time + WALL_JUMP_SECONDS / 2;
            break;
          }
        }
      } else {
        this.snakeTargetOffset = dir === 'left' ? -0.45 : 0.45;
      }
      run.cursor++;
      this.wallCombo++;
      this.wallBoost = true;
      this.wallBoostTimer = 0.69;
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
    if (dir !== 'down' && time < run.notes[0].time - win) return; // 入场口令时允许试键，入场的 W 不会判成错拍。
    this.advanceWallChart(time);
    if (!this.onWall) return;
    const note = run.notes[run.cursor];
    // 同一方向短时连按防抖，避免玩家快速双击误判眩晕
    if (
      dir !== 'down' &&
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
      dir !== 'down' &&
      time < note.time - win &&
      time >= note.time - win - 0.22
    ) {
      run.hud.nudge(performance.now() * 0.001, L('稍等一下，到黄线再按', 'A bit early — wait for the line'));
      return;
    }
    // advanceWallChart 已跳过晚于窗口的拍点；这里检查窗口的起点，包含两个端点。
    if (!note || note.key !== dir || time < note.time - win) {
      this.triggerWallStun(dir === 'down' ? 'earlyDrop' : 'wrongBeat');
      return;
    }
    run.lastHitKey = dir;
    if (dir === 'down') {
      this.finishWallPhrase(time, 'hit', elapsedOnPress);
      return;
    }
    if (dir === 'up') {
      // 同一帧可收到两次起跳。先按上一次起跳判完已经经过的横栏，再记录新起跳。
      run.time = time;
      this.updateWallObstacles();
      if (!this.onWall) return;
      run.jumpAt = time;
    } else {
      this.snakeTargetOffset = dir === 'left' ? -0.45 : 0.45;
    }
    run.cursor++;
    this.wallCombo++;
    this.wallBoost = true;
    this.wallBoostTimer = 0.69;
    this.lastWallTapTime = time;
    this.wallTapRate = Math.min(8.4, 2.8 + this.wallCombo * 1.0);
    this.kickSquash(0, dir === 'up' ? 4.0 : 2.0);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ + 0.35, this.wallCombo >= 4 ? 'lightning' : 'boost', 4);
    run.hud.hit(time, Math.abs(time - note.time) <= 0.085);
    this.syncControlsForState();
    this.hudDirty = true;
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
      if ((this.timeRemaining > 0 || this.isEndlessMode()) && (!this.transitionActive || this.tableLeapStage === 'down') && this.input.wasPressed('jumpWall')) {
        this.audio.unlock();
        this.tableLeapStage = 'none';
        this.tableLeapStall = null;
        this.jumpToWall();
      }
      return;
    }
    const run = this.wallRun;
    if (!run) return;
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
      });
      return;
    }
    for (const press of this.input.presses()) {
      const key = press.action === 'dropWall' ? 'down' : press.action === 'wallLeft' ? 'left' : press.action === 'wallRight' ? 'right' : press.action === 'wallUp' ? 'up' : null;
      if (key && press.time <= deadlineMs) {
        const elapsedOnPress = clamp(elapsedAtStart + press.time - frameStartMs, elapsedAtStart, this.elapsedMs);
        this.handleWallKey(key, this.audio.wallTime(press.time), elapsedOnPress);
      }
      if (!this.onWall) return;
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
    this.audio.updateWallDj(run.notes, run.time);
    this.advanceWallChart(run.time);
    if (!this.onWall) return;
    run.hud.draw(run.notes, run.cursor, run.time, this.wallCombo);
  }

  /** 上墙口令阶段：从上墙到第一箭的判定窗口结束（Ready → GO）。只有这段时间追兵保持距离、猫保持慢速。 */
  private isWallPrep(): boolean {
    const run = this.wallRun;
    return this.onWall && run !== null && run.time < WALL_CUE_GO_AT;
  }

  private updateWallSpeed(dt: number, groundTarget: number, maxWallCap: number): void {
    const time = this.wallRun?.time ?? 1;
    this.wallBoostTimer = Math.max(0, 0.69 - (time - this.lastWallTapTime));
    this.wallBoost = this.wallCombo > 0 && this.wallBoostTimer > 0;
    if (!this.wallBoost) this.wallTapRate = 0;
    // 口令阶段（Ready → GO）先保持慢速；第一箭之后靠连击提速，节奏由按拍驱动。
    const prepping = this.isWallPrep();
    const target = prepping ? groundTarget * 0.72 : this.wallBoost
      ? THREE.MathUtils.lerp(groundTarget, maxWallCap, Math.min(1, 0.34 + this.wallCombo * 0.13))
      : groundTarget;
    this.speed = THREE.MathUtils.lerp(this.speed, target, 1 - Math.exp(-dt * 12));
  }

  /** 撞到墙头横栏时弹落路面并短暂眩晕 */
  private triggerWallObstacleHit(): void {
    const departedSide = this.wallSide;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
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
    this.emitToast(
      L(
        '撞上横栏！等 ↑ 到线时跳过去。',
        'Hit the barrier! Jump when ↑ reaches the line.',
      ),
      'danger',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private triggerWallStun(reason: 'earlyDrop' | 'missedDrop' | 'wrongBeat'): void {
    const departedSide = this.wallSide;
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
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
    this.stunRemaining = stunDur;
    this.speed = 1.6;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.34;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * 3.85;
    this.transEndY = 0;
    this.transArcHeight = 0.55;

    this.audio.playStun();
    this.audio.musicStun(stunDur);
    this.shake.add(0.45);
    this.kickSquash(0.1, 4);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.5, this.catZ, 'star', 12);
    this.scheduleWallElectrifyOnDepart(departedSide);

    const messages = {
      earlyDrop: L('下墙太早！等最后的 ↓ 到线。', 'Too early! Wait for the final ↓.'),
      missedDrop: L('漏按末拍 ↓，落地眩晕！', 'Missed the final ↓! Stunned on landing.'),
      wrongBeat: L('按错或错拍，猫咪落地眩晕！', 'Wrong beat! Stunned off the wall!'),
    };
    this.emitToast(messages[reason], 'danger');
    this.syncControlsForState();
    this.emitHud();
  }

  /** 按关卡处理一次与挑担阿姨的接触。 */
  private triggerPatrolBump(patrol: PatrolEntity): void {
    patrol.bump = 0.001;
    if (this.isEndlessMode() || this.currentLevelConfig.level >= 10) {
      this.triggerCaught(L('撞到挑担阿姨，本次挑战结束！', 'The peddler ended the run!'), 'patrol');
      return;
    }
    const perk = getCatDefinition(this.activeCatId).perk;
    const stun = this.currentLevelConfig.level >= 7;
    const lost = this.loot.dropTopItem();
    const stunDur = this.config.stunDuration * perk.stunDurationMul;
    if (stun) {
      this.stunned = true;
      this.stunRemaining = stunDur;
      this.speed = 1.6;
    }
    this.catZ = Math.max(this.catZ, patrol.z + 1.5 * perk.peddlerPushMul);

    if (lost) {
      this.mouthFishPop = 1;
      this.cat.setMouthItem(this.loot.top);
      this.floatScore.show(lost === 'gold' ? '−2' : lost === 'bread' ? '−🥖' : '−1', this.catX, 1.5, this.catZ);
      this.hudDirty = true;
    }
    this.audio.playBumpPasserby();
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

  /** 一次接触只处理最后取得的一件货物；不退出墙上模式，也不叠加眩晕。 */
  private takeChaserHit(): MouthItem | null {
    const item = this.loot.pop();
    if (!item) {
      this.triggerCaught(L('嘴里没有鱼或面包，被摊主逮住了！', 'Caught with no fish or bread left!'), this.onWall ? 'wall_caught' : 'vendor');
      return null;
    }
    this.cat.setMouthItem(this.loot.top);
    this.mouthFishPop = this.loot.top ? 0.35 : 1;
    this.hudDirty = true;
    if (item === 'bread') {
      this.spawnBurst(this.catX, this.catY + 0.8, this.catZ, 'crumb', 6);
      this.emitToast(L('面包挡了一次！这位摊主停下来吃面包了。', 'Bread saved you! This vendor stopped to eat.'), 'boost');
      return 'bread';
    }
    this.floatScore.show(item === 'gold' ? '−2' : '−1', this.catX, this.catY + 1.5, this.catZ);
    this.audio.playBumpPasserby();
    this.emitToast(item === 'gold' ? L('摊主拿回金鱼（−2），不追了！', 'The vendor took the golden fish (−2) and stopped chasing!') : L('摊主拿回一条鱼，不追了！', 'The vendor took a fish back and stopped chasing!'), 'warn');
    return item;
  }

  /** 仅在终局记账。此前 HUD 变动不触碰钱包、历史纪录或排行榜。 */
  private creditRemainingFish(): void {
    if (this.creditedRun) return;
    this.creditedRun = true;
    const net = this.levelFishEaten;
    if (net > 0) this.callbacks.onFishEarned?.(net, net, this.gameMode, this.currentLevelConfig.level);
    if (this.pendingBonusFish > 0) {
      const bonus = this.pendingBonusFish;
      this.pendingBonusFish = 0;
      this.callbacks.onBonusWalletFish?.(bonus);
    }
    if (this.isEndlessMode() && net > this.endlessRunStartBestFish) this.isNewEndlessRecord = true;
  }

  private triggerCaught(reason: string, kind: CaughtKind): void {
    if (this.phase !== 'playing' || this.levelClearPending) return;
    this.creditRemainingFish();
    this.caught = true;
    this.caughtKind = kind;
    this.caughtReason = reason;
    this.phase = 'gameover';
    this.speed = 0;
    this.wallBoost = false;
    this.wallTapRate = 0;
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
      const rec = this.callbacks.onEndlessFinished?.(this.levelFishEaten, this.elapsedMs);
      if (rec) {
        this.isNewEndlessRecord = rec.isNewFishRecord || this.isNewEndlessRecord;
        this.endlessBestFishCache = Math.max(this.endlessBestFishCache, rec.bestFish);
      } else if (this.levelFishEaten > this.endlessBestFishCache && this.levelFishEaten > 0) {
        this.isNewEndlessRecord = true;
        this.endlessBestFishCache = this.levelFishEaten;
      }
    } else {
      this.callbacks.onRunFinished?.(this.levelFishEaten);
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
              `🏆 无限模式新纪录！本局偷吃 ${this.levelFishEaten} 条鲜鱼！`,
              `🏆 New Endless Record! ${this.levelFishEaten} fish snatched!`,
            )
          : L(
              `⚡ 无限狂飙结算！本局偷吃 ${this.levelFishEaten} 条鲜鱼！`,
              `⚡ Endless Run Complete! ${this.levelFishEaten} fish snatched!`,
            )
        : kind === 'timeout'
          ? L('时间到啦！再冲一次！', "Time's up! Give it another dash!")
          : L('偷鱼翻车啦！', 'Busted! Fish heist foiled!'),
      this.isEndlessMode() && this.isNewEndlessRecord ? 'score' : 'danger',
    );
    this.emitHud();
  }

  /** 安全下墙已送达目标。锁定本次成功，演出期间不再计时、偷鱼或受击。 */
  private beginLevelClear(): void {
    if (this.levelClearPending || this.phase !== 'playing' || this.isEndlessMode() || this.loot.bankedFish < this.currentLevelConfig.targetFish) return;
    const cfg = this.currentLevelConfig;
    this.levelClearPending = true;
    this.pendingElectrifyWallSide = 'none';
    this.pendingElectrifyDelay = -1;
    this.creditRemainingFish();
    if (this.shockedThisRun) {
      this.callbacks.onAchievementUnlock?.('shock_survivor');
    }
    this.clearTimeMs = Math.max(500, Math.round(this.elapsedMs));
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

    // 在道路前方安置死胡同白墙与发着柔和白色亮光的圆拱猫洞，并隐藏墙后及紧邻处的障碍物
    this.finalePortalZ = this.catZ - 10.6;
    this.finaleCatDoor.root.position.set(0, 0, this.finalePortalZ);
    this.finaleCatDoor.root.visible = true;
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
    this.emitHud();
  }

  private finalizeLevelClear(): void {
    if (this.phase !== 'playing') return;
    const clearedCfg = this.currentLevelConfig;
    this.levelClearPending = false;
    this.finaleCutsceneActive = false;
    this.finaleWhiteFade = 0;
    this.phase = 'levelclear';
    this.speed = 0;
    this.wallBoost = false;
    this.wallTapRate = 0;
    this.guideState = { ...EMPTY_GUIDE };
    this.guideTimeScale = 1;
    if (this.levelFishEaten > this.bestFish) {
      this.bestFish = this.levelFishEaten;
    }
    const rec = this.callbacks.onLevelCleared?.(
      clearedCfg.level,
      this.levelFishEaten,
      this.clearTimeMs,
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

  private emitToast(text: string, tone: ToastNotice['tone']): void {
    this.toastSeq += 1;
    this.callbacks.onToast({ id: this.toastSeq, text, tone });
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

    this.callbacks.onHudUpdate({
      phase: this.phase,
      mode: this.gameMode,
      level: cfg.level,
      levelName: this.isEndlessMode() ? L('无限模式', 'Endless') : cfg.name,
      targetFish: cfg.targetFish,
      levelFishEaten: this.levelFishEaten,
      pendingBonusFish: this.pendingBonusFish,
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
    });
  }

  /** 危险程度：墙上与跳墙全程免疫不触发红屏，仅地面追兵逼近或末 10 秒倒计时升高 */
  private computeDangerLevel(chasingCount: number, inFinalTenSeconds = false): number {
    if (this.phase !== 'playing' || this.levelClearPending) return 0;
    let danger = 0;
    if (chasingCount > 0 && !this.isWallImmune()) {
      danger = this.stunned ? 1 : clamp(1 - this.escapeProgress, 0, 1);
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
      this.mats.windTime.value = this.idleTime;
      this.updateCamera(1);
      this.updateQuantizedSunShadow();
      return;
    }

    // 若之前因 GLB 尚未加载完成而降级生成了程序化商贩/扫把，待模型解码后按节流自动无缝热替换
    if (this.fallbackVendorPending) {
      this.fallbackUpgradeTimer -= realDt;
      if (this.fallbackUpgradeTimer <= 0) {
        this.fallbackUpgradeTimer = 0.18;
        this.upgradeVendorsToGlb(2);
      }
    }

    if (this.phase === 'playing') {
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

          // 缓步稳稳走向并穿入圆拱白光猫洞
          const walkRamp = THREE.MathUtils.smoothstep(t, 0.15, 0.72);
          const walkSpeed = THREE.MathUtils.lerp(2.2, 3.25, walkRamp);
          this.speed = walkSpeed;
          const stopZ = this.finalePortalZ - 1.15;
          if (this.catZ > stopZ) {
            this.catZ = Math.max(stopZ, this.catZ - walkSpeed * realDt);
          }
          this.cameraAnchorZ = Math.min(this.cameraAnchorZ, this.catZ);
          this.animateCatRunning(realDt);
          this.animateStallsIdle(realDt * 0.35);

          // 随靠近猫洞柔白光芒逐渐放大并点亮地面光晕，最后 1.15s 白光铺满全屏
          const distToDoor = Math.max(0, this.catZ - this.finalePortalZ);
          const proximity = clamp(1 - distToDoor / 10.6, 0, 1);
          const pulse = 0.05 * Math.sin(t * 5.2);
          this.finaleCatDoor.haloMat.opacity = clamp(0.42 + proximity * 0.46 + pulse, 0, 0.96);
          this.finaleCatDoor.glowHalo.scale.setScalar(1 + proximity * 0.34 + pulse * 0.2);
          this.finaleCatDoor.floorGlowMat.opacity = clamp(0.42 + proximity * 0.36, 0, 0.88);
          // 洞口与地面光晕用原有发光材质；借用场景补光照亮靠近洞口的猫，灯数不变。
          this.fillLight.intensity = this.baseFillIntensity + 0.75 * proximity * proximity;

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
          this.onWall && this.wallRun?.tutorialMode && this.wallRun.waitingForKey,
        );

        // 第一关实操引导状态机：动态追踪实操步骤与慢动作等待
        this.updateTutorialGuide(realDt);
        const simDt = dt * this.guideTimeScale;
        this.playTime += simDt;
        const clockDt = tutorialWallFrozen ? 0 : Math.max(0, rawDt);
        const frameStartMs = frameEndMs - clockDt * 1000;
        const elapsedAtStart = this.elapsedMs;
        const runDt = this.isEndlessMode() ? clockDt : Math.min(this.timeRemaining, clockDt);
        this.elapsedMs += runDt * 1000;

        // 所有闯关的限时倒计时及最后 10 秒紧迫提醒
        if (this.currentLevelConfig.timeLimitSec > 0 && clockDt > 0) {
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
        const expired = !this.isEndlessMode() && this.timeRemaining === 0;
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
    this.updateCamera(dt, this.cameraAnchorZ - previousAnchorZ);
    this.updateQuantizedSunShadow();
    this.mats.windTime.value = this.idleTime;
    this.audio.setChaseLevel(this.musicChaseLevel());
    // 白色闪电持续电流嗡鸣：只在墙头加速且未眩晕时随闪电程度响起
    this.audio.setLightningHum(
      this.phase === 'playing' && this.onWall && this.wallBoost && !this.stunned
        ? clamp((this.lightningLevel - 0.25) / 0.75, 0, 1)
        : 0,
    );

    this.hudTimer += dt;
    if (this.hudDirty || (this.phase === 'playing' && this.hudTimer >= 0.08)) {
      this.hudTimer = 0;
      this.hudDirty = false;
      this.emitHud();
    }
  }

  private updateClouds(dt: number): void {
    let frontCloudZ = Infinity;
    for (const c of this.clouds) {
      if (c.z < frontCloudZ) frontCloudZ = c.z;
    }
    for (const c of this.clouds) {
      c.driftPhase += dt * 0.45;
      c.mesh.position.x = c.baseX + Math.sin(c.driftPhase) * 0.9;
      c.mesh.position.y = c.y + Math.cos(c.driftPhase * 0.8) * 0.25;
      if (c.z - this.cameraAnchorZ > 24) {
        frontCloudZ -= 28;
        c.z = frontCloudZ;
      }
      c.mesh.position.z = c.z;
    }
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

  /** 第一摊教靠边；到手后示范上墙或连偷；上墙后进入慢动作与到线定格教学，直到玩家按对每个键。 */
  private updateTutorialGuide(realDt: number): void {
    let step: GuideStep = 'none';
    let dir: DirectionKey | null = null;
    let wallKey: WallKey | null = null;
    let waitingForInput = false;
    let highlightTarget: GuidePromptState['highlightTarget'] = null;
    let scale = 1;
    let message = '';
    if (this.currentLevelConfig.isTutorial && !this.stunned && !this.electrocuted && !this.pendingElectrocuteSide) {
      if (this.onWall && this.wallRun) {
        this.choiceRemaining = 0;
        const note = this.wallRun.notes[this.wallRun.cursor] ?? null;
        if (note) {
          step = 'wall_beat';
          wallKey = note.key;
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
        for (const stall of this.stalls) {
          const gap = this.catZ - stall.z;
          if (stall.kind !== 'fish' || !stall.intact || gap < -1 || gap > 18 || gap >= nearest) continue;
          nearest = gap;
          dir = stall.side;
        }
        if (dir) {
          step = 'steer_to_fish';
          highlightTarget = 'move';
          scale = Math.abs(this.catX) > 2.35 ? 0.86 : nearest < 7 ? 0.30 : 0.7;
          message = dir === 'left' ? L('靠左，去菱形鱼牌下偷鱼', 'Steer left to the diamond fish sign') : L('靠右，去菱形鱼牌下偷鱼', 'Steer right to the diamond fish sign');
        }
      } else if (this.fishStolen === 1 && this.choiceRemaining > 0 && this.tableLeapStage === 'none') {
        this.choiceRemaining = Math.max(0, this.choiceRemaining - realDt);
        step = 'chain_choice';
        highlightTarget = 'jumpWall';
        let nearest = Infinity;
        for (const stall of this.stalls) {
          const gap = this.catZ - stall.z;
          if (stall.kind === 'fish' && stall.intact && gap >= 0 && gap < nearest) { nearest = gap; dir = stall.side; }
        }
        scale = 0.45;
        message = L('上墙送鱼，或靠向下一摊多偷一条', 'Climb to bank your fish, or steal one more');
      }
    } else if (this.onWall) this.choiceRemaining = 0;
    this.guideTimeScale = scale;
    const stepIndex =
      step === 'steer_to_fish' ? 1 : step === 'chain_choice' ? 2 : step === 'wall_beat' ? 3 : 0;
    const slowMo = scale < 0.8;
    if (
      this.guideState.step === step &&
      this.guideState.steerDir === dir &&
      this.guideState.wallKey === wallKey &&
      this.guideState.waitingForInput === waitingForInput &&
      this.guideState.slowMo === slowMo &&
      this.guideState.highlightTarget === highlightTarget &&
      this.guideState.message === message
    ) {
      return;
    }
    const stepChanged = this.guideState.step !== step;
    this.guideState = {
      active: step !== 'none',
      step,
      stepIndex,
      totalSteps: 3,
      steerDir: dir,
      wallKey,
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
            `⚡ 无限提速至 ${multLabel}x！稳住节奏继续偷鱼！`,
            `⚡ Speed ramped to ${multLabel}x! Keep snatching fish!`,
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
      const sign = this.wallSide === 'left' ? -1 : 1;
      const baseWallX = sign * WORLD_METRICS.WALL_CENTER_X;
      const snakeFollow = 12 + this.lightningLevel * 12;
      this.snakeOffset = THREE.MathUtils.lerp(
        this.snakeOffset,
        this.snakeTargetOffset,
        Math.min(1, dt * snakeFollow),
      );
      const desiredX = baseWallX + this.snakeOffset;
      const vx = (desiredX - this.catX) / Math.max(dt, 0.008);
      this.catX = desiredX;
      const height = this.wallRun ? wallJumpHeight(this.wallRun.time, this.wallRun.jumpAt) : 0;
      this.catY = WORLD_METRICS.WALL_TOP_Y + height;
      this.catYaw = THREE.MathUtils.lerp(this.catYaw, clamp(-vx * 0.055, -0.48, 0.48), Math.min(1, dt * 15));
      this.catRoll = THREE.MathUtils.lerp(this.catRoll, clamp(-vx * 0.04, -0.34, 0.34), Math.min(1, dt * 15));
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

    // 低关卡保留持续推挡；其他关卡每次接触只触发一次。
    const blockingPatrol = this.updatePatrolPassersby(dt);
    const pushOnly = !this.isEndlessMode() && this.currentLevelConfig.level <= 3;
    const previousContact = this.patrolContact;
    this.patrolContact = blockingPatrol;
    this.pushedByPasserby = Boolean(blockingPatrol && pushOnly);
    if (blockingPatrol && pushOnly) {
      const pushScale = getCatDefinition(this.activeCatId).perk.peddlerPushMul;
      this.catZ = Math.max(this.catZ, blockingPatrol.z + 1.04);
      this.cameraAnchorZ -= 3.9 * pushScale * dt;
      if (previousContact !== blockingPatrol) {
        blockingPatrol.bump = 0.001;
        this.audio.playBumpPasserby();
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

    // 4. 沿 -Z 推进猫咪位置与镜头滚动基准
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
    this.pushBackOffset = Math.max(0, this.catZ - this.cameraAnchorZ);
    if (this.pushedByPasserby && this.pushBackOffset >= 11.2) {
      this.triggerCaught(L('被挑担阿姨推出了画面！', 'The peddler pushed you off screen!'), 'pushed');
      return;
    }

    // 5. 更新猫咪蛇形变形、变白闪电光效与奔跑动画
    const targetLightning =
      this.onWall && this.wallBoost && !this.stunned
        ? clamp(
            Math.max(
              (this.speed - (groundTarget + 2.2)) / Math.max(7, maxWallCap - (groundTarget + 2.2)),
              clamp((this.wallTapRate - 2.0) / 5.5, 0, 1) * 0.94,
            ),
            0,
            1,
          )
        : 0;
    this.lightningLevel = THREE.MathUtils.lerp(
      this.lightningLevel,
      targetLightning,
      Math.min(1, dt * (targetLightning > this.lightningLevel ? 8.5 : 12.5)),
    );
    if (targetLightning === 0 && this.lightningLevel < 0.02) {
      this.lightningLevel = 0;
    }
    this.updateLightningTier(dt);
    this.animateCatRunning(dt);

    // 高速闪电冲刺时持续迸发白蓝电火花；地面奔跑时脚下轻扬暖沙尘点
    if (this.onWall && this.lightningLevel > 0.35 && !this.stunned) {
      this.lightningSparkTimer -= dt;
      if (this.lightningSparkTimer <= 0) {
        this.lightningSparkTimer = THREE.MathUtils.lerp(0.11, 0.035, this.lightningLevel);
        this.spawnBurst(
          this.catX + (Math.random() - 0.5) * 0.35,
          this.catY + 0.45,
          this.catZ + 0.55,
          'lightning',
          2,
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
          eSign * WORLD_METRICS.WALL_CENTER_X,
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
  }

  private queueWallObstacles(notes: readonly WallNote[]): void {
    const run = this.wallRun;
    if (!run || this.wallSide === 'none') return;
    for (const note of notes) {
      if (note.key !== 'up') continue;
      const obs = this.wallObstacles.find(o => !o.active) ?? this.wallObstacles.find(o => o.hit);
      if (!obs) continue;
      obs.side = this.wallSide;
      obs.contactTime = note.time + WALL_JUMP_SECONDS / 2;
      obs.z = this.catZ - (obs.contactTime - run.time) * this.getDynamicSpeedProfile().groundTarget;
      obs.mesh.position.set((obs.side === 'left' ? -1 : 1) * WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y, obs.z);
      obs.active = obs.mesh.visible = true;
      obs.hit = false;
    }
  }

  private updateWallObstacles(): void {
    const run = this.wallRun;
    if (!run) return;
    const ground = this.getDynamicSpeedProfile().groundTarget;
    for (const obs of this.wallObstacles) {
      if (!obs.active) continue;
      if (obs.hit) {
        if (obs.z - this.catZ > 12) obs.active = obs.mesh.visible = false;
        continue;
      }
      const remaining = obs.contactTime - run.time;
      if (remaining > 0) {
        // 远处按常速布景；最后半秒按真实速度收敛，变速后仍在起跳顶点越过横栏。
        const approach = THREE.MathUtils.lerp(ground, this.speed, Math.max(0, 1 - remaining * 2));
        obs.z = this.catZ - remaining * approach;
        obs.mesh.position.z = obs.z;
      } else {
        // 在实际穿越的时刻取跳跃高度，掉帧也不会把已经成功跨过的横栏算成撞击。
        obs.z = obs.mesh.position.z = this.catZ - remaining * this.speed;
        obs.hit = true;
        if (wallJumpHeight(obs.contactTime, run.jumpAt) < 1.55) { this.triggerWallObstacleHit(); return; }
      }
    }
  }

  private updateStallSpill(stall: StallEntity, dt: number): void {
    if (!stall.spillActive) return;
    stall.spillTime += dt;
    const dur = 0.44;
    const p = clamp(stall.spillTime / dur, 0, 1);
    const ease = 1 - (1 - p) * (1 - p);
    const inward = stall.side === 'left' ? 1 : -1;
    const rig = stall.stallRig;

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
    for (const c of this.chasers) this.dropChaserView(c);
    this.chaserAtStall.clear();
    this.produceThrows.length = this.chasers.length = 0;
    this.activeChaserCount = this.chaserHitGrace = this.chaserMarkerTick = 0;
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
      let target: Chaser | undefined, best = Infinity;
      for (const c of this.chasers) {
        if (c.mode === 'settled' || (c.mode === 'alert' && (c.kind === 'fruit' || c.kind === 'veggie')) || c.z < this.catZ) continue;
        const d2 = (c.x - this.catX) ** 2 + (c.z - this.catZ) ** 2;
        if (d2 < best) { best = d2; target = c; }
      }
      if (target) {
        const kind = stall.kind === 'fruit' ? 'orange' : 'leaf';
        const mesh = visuals.borrowProp(kind);
        mesh.position.set(stall.stallRig.root.position.x, 1.15, stall.z);
        this.scene.add(mesh);
        this.produceThrows.push({ kind, target, mesh, x: mesh.position.x, z: stall.z, age: 0,
          duration: clamp(Math.sqrt(best) / 28, 0.18, 0.52), exitSide: -(Math.sign(this.catX) || (stall.side === 'left' ? -1 : 1)) });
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

  private alertVendor(
    post: VendorPost,
    kind: StallKind,
    phase: number,
    immediate: boolean,
    flank: number,
    outrage = false,
  ): void {
    const rig = post.vendorRig, { x, z } = rig.root.position;
    const c: Chaser = { kind, mode: 'alert', outrage, x, z, yaw: rig.root.rotation.y, age: 0, modeTime: 0,
      phase, swatPhase: Math.random() * 0.35, swatStrike: 0, flank, steam: 0.45, anger: 0, exitSide: 0, visualHome: post, view: { kind, rig } };
    this.chaserAtStall.set(post, c); this.chasers.push(c);
    if (immediate) this.activeChaserCount++;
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
      this.audio.playVendorAlert();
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
      this.shake.add(0.18);
      this.spawnBurst(this.catX, 0.25, this.catZ, 'steam', 8, { ring: true });
      if (this.outrageAlertSfxCooldown <= 0) {
        this.outrageAlertSfxCooldown = 0.35;
        this.audio.playVendorAlert();
      }
      if (this.outrageToastCooldown <= 0) {
        this.outrageToastCooldown = 4.0;
        this.stealLimitToastCooldown = Math.max(this.stealLimitToastCooldown, 2.5);
        this.emitToast(
          L(
            '🔥 嘴里叼满引起民愤！附近商贩都在冲过来，快上墙躲避！',
            '🔥 Mouth full — public outrage! Nearby vendors are attacking, climb the wall!',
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

  private updateProduceThrows(dt: number, visuals: ChaserVisuals): void {
    for (let i = this.produceThrows.length - 1; i >= 0; i--) {
      const s = this.produceThrows[i], c = s.target;
      const t = Math.min(1, (s.age += dt) / s.duration);
      const leaf = s.kind === 'leaf';
      const y = leaf ? 1.15 + 0.55 * t + 0.9 * Math.sin(t * Math.PI) : 0.26 + 0.89 * Math.max(0, 1 - 3.2 * t) ** 2;
      s.mesh.position.set(THREE.MathUtils.lerp(s.x, c.x, t), y, THREE.MathUtils.lerp(s.z, c.z, t));
      s.mesh.rotation.set(t * (leaf ? 2.8 : 13), t * 2, leaf ? Math.sin(t * 8) * 0.6 : 0);
      if (t < 1) continue;
      if (c.mode !== 'settled') {
        c.mode = s.kind; c.modeTime = 0; c.exitSide = s.exitSide;
        if (!leaf) { c.anger = Math.min(3, c.anger + 1); this.refreshChaserHate(); }
        this.fruitHitCount++;
        if (this.fruitHitCount >= 3) {
          this.callbacks.onAchievementUnlock?.('fruit_trickster');
        }
        if (!this.isVendorOffScreen(c)) {
          this.spawnBurst(c.x, leaf ? 1.7 : 0.34, c.z, leaf ? 'veggie' : 'fruit', 9);
          this.spawnBurst(c.x, 1.85, c.z, 'star', 5, { speedScale: 0.7 });
          this.floatScore.show(leaf ? 'SLIP!' : 'BONK!', c.x, 2.15, c.z);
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
      view.attachment!.rotation.x = c.modeTime * 15;
    }
    if (settled && !eating) return;
    c.steam -= dt;
    if (c.steam <= 0) {
      c.steam = eating ? 0.4 : c.anger ? 0.31 : 0.62;
      this.spawnBurst(c.x, eating ? 1.43 : 2.5, c.z, eating ? 'crumb' : 'steam', 2, { jitter: 0.22 });
    }
  }

  private updateChasers(dt: number): void {
    const visuals = this.chaserVisuals;
    if (!visuals || !this.chasers.length) { this.chaserMarkers.hide(); return; }
    this.camera.updateMatrixWorld();
    this.chaserClipMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.chaserFrustum.setFromProjectionMatrix(this.chaserClipMatrix, this.camera.coordinateSystem, this.camera.reversedDepth);
    this.updateProduceThrows(dt, visuals);
    this.chaserHitGrace = Math.max(0, this.chaserHitGrace - dt);
    this.chaserMarkerTick -= dt;
    const sampleMarkers = this.chaserMarkerTick <= 0;
    if (sampleMarkers) { this.chaserMarkerTick = 0.10; this.chaserMarkers.begin(); }
    const cfg = this.currentLevelConfig, { groundTarget, distanceSpeedBonus } = this.getDynamicSpeedProfile();
    // 上墙准备阶段也按追兵自身速度移动，不固定与猫的距离。
    const targetX = this.onWall ? (this.wallSide === 'left' ? -5.45 : 5.45) : this.catX;
    let closest = Infinity, tail = this.catZ;
    for (const c of this.chasers) if (c.mode !== 'settled' && c.mode !== 'alert') tail = Math.max(tail, c.z);
    // 先到者先碰撞；一个保护窗口内只扣一次货，不会被同帧重叠的人连扣。
    for (let i = 0; i < this.chasers.length; i++) {
      const c = this.chasers[i];
      c.age += dt; c.modeTime += dt; c.phase += dt * (c.mode === 'settled' ? 2.6 : 13.5);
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
        const pursuitBonus = Math.min(5.6 + c.anger * 1.8, Math.max(0, -dz - (c.anger ? 10 : 22)) * 0.085);
        // 迎面截击的商贩适度控速，留出清晰的 18m 上墙反应窗口；错身落到猫身后恢复全速紧追
        const interceptMul = dz > 0.6 ? 0.56 : 1.0;
        const speed = (cfg.vendorBaseSpeed + distanceSpeedBonus + c.anger * 1.05 + pursuitBonus + (this.stunned ? 2.8 : 0)) * interceptMul;
        chaseStep = Math.min(1, speed * dt / Math.max(0.01, Math.sqrt(dx * dx + dz * dz)));
        if (-dz > 34 && c.z > this.camera.position.z + 7) {
          // 远后方仅做二维标量追踪，不投影、不算朝向、不做骨骼/粒子/碰撞。
          c.x += dx * chaseStep; c.z += dz * chaseStep;
          if (c.view) this.dropChaserView(c);
          closest = Math.min(closest, c.z - this.catZ);
          if (sampleMarkers) this.chaserMarkers.add(Math.hypot(c.z - this.catZ, c.x - this.catX, this.catY));
          continue;
        }
      }
      const bearing = Math.atan2(dx, dz);
      if (c.mode === 'alert') {
        const delayed = !c.outrage && (c.kind === 'fruit' || c.kind === 'veggie');
        c.yaw = bearing;
        const alertDur = c.outrage ? 0.28 : 0.46 + (delayed ? 0.30 : 0);
        if (c.modeTime + 1e-7 >= alertDur) {
          if (delayed) { c.z = Math.max(c.z, tail + 1.9, this.catZ + 4.1); this.activeChaserCount++; }
          tail = Math.max(tail, c.z); c.mode = 'pursuit'; c.modeTime = 0;
        }
      } else if (c.mode === 'orange') {
        // 脚踩滚橙，一整圈后仍持续旋转后滑；真正离开当前相机后才恢复追击。
        c.yaw += dt * Math.PI * 3.8; c.z += dt * 5.5;
        if (c.modeTime >= 2 / 3.8 && this.isVendorOffScreen(c)) { c.mode = 'pursuit'; c.modeTime = 0; }
      } else if (c.mode === 'leaf') {
        // 被菜叶蒙住脸，先横穿到猫的反侧，再沿那侧街边反跑出画，不穿墙。
        const sideDelta = c.exitSide * 5.4 - c.x;
        const sx = Math.sign(sideDelta) * Math.min(Math.abs(sideDelta), 12.5 * dt);
        const sz = (Math.abs(sideDelta) > 0.24 ? -Math.max(0, this.speed - 2.8) : 8.5) * dt;
        c.x += sx; c.z += sz; c.yaw = Math.atan2(sx, sz);
        if (Math.abs(sideDelta) < 0.25 && c.modeTime >= 0.42 && this.isVendorOffScreen(c)) { c.mode = 'pursuit'; c.modeTime = 0; }
      } else if (c.mode === 'pursuit') {
        const prevZ = c.z;
        c.x += dx * chaseStep; c.z += dz * chaseStep; c.yaw = bearing;
        if (this.onWall && prevZ >= this.catZ - 0.5) {
          c.z = Math.max(c.z, this.catZ + 0.9);
        }
        const tutorialSafe = cfg.isTutorial && this.guideState.active;
        const safe = tutorialSafe || (!c.outrage && c.age < (cfg.isTutorial ? 3.8 : 1.65));
        if (safe && !c.outrage) c.z = Math.max(c.z, this.catZ + 3.8);
        const zGap = Math.abs(c.z - this.catZ), xGap = Math.abs(c.x - this.catX);
        const radius = this.config.vendorCatchRadius;
        const wallImmune = this.isWallImmune();
        const hit = !wallImmune && this.catY < 0.85 && xGap * xGap + zGap * zGap < radius * radius;
        if (hit && !safe && this.chaserHitGrace <= 0 && (!this.transitionActive || this.stunned)) {
          const item = this.takeChaserHit();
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
          this.chaserHitGrace = 1.05;
          c.mode = 'settled';
          c.recoveredItem = item;
          c.swatStrike = 0.001;
          c.anger = c.modeTime = 0;
          this.activeChaserCount--;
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
    for (const stall of this.stalls) {
      stall.animPhase += dt * 2.6;
      this.updateStallSpill(stall, dt);
      this.updateStallFishFlop(stall, dt);

      // 不在鱼摊前面显示地面圆圈，保持简洁清爽的街巷视角
      stall.stallRig.baitRing.visible = false;

      // 物品可堆叠，四种摊位均可连续跳。
      if (
        stall.intact &&
        !this.onWall &&
        !this.stunned &&
        !this.electrocuted &&
        !this.pendingElectrocuteSide &&
        !this.transitionActive &&
        this.tableLeapStage === 'none'
      ) {
        const inZ = this.catZ <= stall.z + 2.95 && this.catZ >= stall.z - 1.15;
        const inSide = stall.side === 'left' ? this.catX < -2.35 : this.catX > 2.35;
        if (inZ && inSide) {
          const isFoodStall = stall.kind === 'fish' || stall.kind === 'bakery';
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
            this.startTableSteal(stall);
          }
        }
      }

      if (stall.vendorState === 'idle') this.animateStallOwners(stall);
      if (stall.z - this.cameraAnchorZ > 28) {
        frontStallZ -= cfg.stallSpacing;
        this.placeStall(stall, frontStallZ, true);
      }
    }
    this.updateOutrageAggro();
    this.updateChasers(dt);
  }

  /**
   * 道路中央路人：撞上不会死，只会正面挡住猫咪并将其随行人往后推；
   * 左右绕开或跳上白墙即可脱困，只有被推出画面下边缘之外才出局。
   */
  private updatePatrolPassersby(dt: number): PatrolEntity | null {
    const cfg = this.currentLevelConfig;
    if (cfg.patrolCount <= 0) return null;

    let frontPatrolZ = Infinity;
    for (const p of this.patrols) {
      if (p.active && p.z < frontPatrolZ) frontPatrolZ = p.z;
    }
    const patrolStep = cfg.doublePatrolLane ? 42 : 54;

    const endlessPatrolBoost = this.isEndlessMode()
      ? 1 + Math.min(0.8, (this.speedMultiplier - 1) * 0.35)
      : 1;
    const effectivePatrolScale = cfg.patrolSpeedScale * endlessPatrolBoost;
    let blocker: PatrolEntity | null = null;
    for (const p of this.patrols) {
      if (!p.active) continue;
      p.patrolPhase += dt * 1.6 * effectivePatrolScale;
      p.z += 2.0 * effectivePatrolScale * dt;
      p.x = clamp(p.baseX + Math.sin(p.patrolPhase) * p.patrolAmp, -2.0, 2.0);
      p.rig.root.position.set(p.x, 0, p.z);
      if (p.bump > 0) {
        p.bump += dt / 0.38;
        if (p.bump >= 1) p.bump = 0;
      }
      this.animateVendor(p.rig, p.patrolPhase * 3.0, 'walk', { bump: p.bump });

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
        frontPatrolZ -= patrolStep;
        p.z = frontPatrolZ;
        p.baseX = ((Math.abs(Math.floor(p.z)) % 3) - 1) * 1.1;
        p.x = p.baseX;
        p.patrolAmp = cfg.doublePatrolLane ? 0.85 : 1.15;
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
      // ── 7 骨真实 GPU 硬件蒙皮动画：双腿迈步、左臂摆动、右臂连扫把大幅蓄力劈击打猫、扭肩转头 ──
      const legAmp = chasing ? 0.54 : walking ? 0.34 : 0;
      const stride = Math.sin(phase);
      bones.leftLeg.rotation.x = -stride * legAmp;
      bones.rightLeg.rotation.x = stride * legAmp;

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
          bones.leftArm.rotation.set(-0.10 + Math.sin(phase * 0.7) * 0.06, 0, -0.07);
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
            : Math.sin(phase * 0.42) * 0.045;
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
        bones.head.rotation.x = Math.sin(phase * 0.65) * 0.035;
        bones.head.rotation.y = Math.sin(phase * 0.4) * 0.20;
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

    // 绕杆 S 波振幅：上墙后达到 0.38m，猫头顺势微收流线化，连猫耳也不碰铁柱
    const weaveAmp = THREE.MathUtils.smoothstep(m, 0.1, 0.7) * (0.38 + lt * 0.02);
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
      this.cat.boostTrail.visible = false;
      this.cat.lightningGroup.visible = false;
      this.cat.snakeBody.update(0, this.catZ, 0, 0, this.cat.applyLightning(0));
      this.cat.setElectrocute?.(1, this.electrocuteShockPhase, this.reduceFlashing);
      return;
    }

    // 2. 速度越快猫的颜色越白，并点亮电光自发光（五只猫共用统一变白闪电材质接口）
    this.cat.setElectrocute?.(0, 0, this.reduceFlashing);
    const snakeCoat = this.cat.applyLightning(lt);

    // 3. 闪电光轨尾迹与 3D 锯齿电弧
    // 黑色闪电使用普通混合，否则加色混合会让黑色电弧消失。
    const lightningColor = getCatLightningColor(this.activeCatId);
    this.mats.lightningCore.color.set(lightningColor);
    this.mats.lightningGlow.color.set(lightningColor);
    const darkLightning = this.activeCatId === 'fantuan';
    this.mats.lightningGlow.blending = darkLightning ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.cat.boostTrailMat.blending = darkLightning ? THREE.NormalBlending : THREE.AdditiveBlending;
    this.cat.boostTrailMat.color.copy(TRAIL_WARM_BASE).lerp(this.mats.lightningCore.color, lt);
    this.cat.boostTrailMat.opacity = 0.42 + lt * 0.46;
    this.cat.boostTrail.visible = this.phase === 'playing' && this.onWall && this.wallBoost;
    if (this.cat.boostTrail.visible) {
      this.cat.boostTrail.scale.set(
        0.9 + lt * 0.4,
        1,
        0.85 + lt * 1.35 + Math.sin(this.idleTime * 28) * 0.18,
      );
    }

    const showBolts = this.phase === 'playing' && this.onWall && this.wallBoost && lt > 0.22;
    this.cat.lightningGroup.visible = showBolts;
    if (showBolts) {
      const activeCount = lt > 0.82 ? 4 : lt > 0.58 ? 3 : lt > 0.36 ? 2 : 1;
      const reduceFlash = this.reducedMotion || this.reduceFlashing;
      const flicker = reduceFlash ? 0 : Math.floor(this.idleTime * 34);
      for (let i = 0; i < this.cat.lightningBolts.length; i++) {
        const bolt = this.cat.lightningBolts[i];
        const visibleNow = i < activeCount && (reduceFlash || (flicker + i) % 3 !== 0 || lt > 0.72);
        bolt.visible = visibleNow;
        if (visibleNow) {
          const sx = (reduceFlash ? 1 : (flicker + i) % 2 === 0 ? 1 : -1) * (0.88 + lt * 0.36);
          const sy = reduceFlash ? 0.96 : 0.88 + ((flicker * 7 + i * 3) % 5) * 0.08;
          const sz = 0.92 + lt * 0.32;
          bolt.scale.set(sx, sy, sz);
        }
      }
    }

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
      : this.wallRun ? Math.max(0, WALL_JUMP_SECONDS - (this.wallRun.time - this.wallRun.jumpAt)) : 0;
    const airborne = remaining > 0;
    this.gait.advance(this.catX - this.cat.root.position.x, this.catZ - this.cat.root.position.z,
      dt, this.catYaw + this.cat.root.rotation.y, remaining);
    const runCycle = this.gait.phase;
    this.updateSquashSpring(dt);
    this.updateBlink(dt);
    const chompNod = this.updateChomp(dt);

    // 普通踩拍保留四足。连击蓄到白色闪电档后再平滑变身。
    const charged = this.wallCombo >= 4 && (this.lightningTier === 2 || this.snakeMorph > 0.02);
    const targetMorph = this.onWall && !this.transitionActive && !this.stunned && charged ? 0.92 : 0;
    this.snakeMorph = THREE.MathUtils.damp(this.snakeMorph, targetMorph, 8, dt);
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
    const headWeaveAmp = THREE.MathUtils.smoothstep(snakeTuck, 0.1, 0.7) * (0.38 + this.lightningLevel * 0.02);
    const snakeHeadYaw = Math.atan(snakeWeaveDxDz(this.catZ + headZ, headWeaveAmp)) * 0.72;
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

    // 柔焦接触阴影圆盘紧贴当前支撑面
    const supportY = this.onWall && !this.transitionActive ? WORLD_METRICS.WALL_TOP_Y : 0;
    const heightAbove = Math.max(0, this.catY - supportY);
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
            ? Math.atan(snakeWeaveDxDz(this.catZ - 0.92, 0.38 + this.lightningLevel * 0.02)) * 0.72
            : 0,
        headPitch: 0,
        headRoll: 0,
        earBack: this.inspectMode === 'wall' ? 0.48 + this.lightningLevel * 0.3 : 0,
        earFlop: 0,
        snakeMorph: this.inspectMode === 'wall' ? 1 : 0,
        lightningLevel: this.lightningLevel,
        catZ: this.catZ,
        weaveAmp: this.inspectMode === 'wall' ? 0.38 + this.lightningLevel * 0.02 : 0,
      });
      return;
    }

    if (this.phase === 'title' && !this.caught) {
      this.syncTitleCatPosition();
      if (this.shopShowcase) {
        // 猫舍 3D 展示台：先正脸偏 3/4 亮相，再柔和旋转让玩家细看每只猫的正/侧/背三视图
        const autoSpin = this.reducedMotion ? 0 : this.idleTime * 0.55;
        this.cat.root.rotation.y = -2.85 + this.shopSpinOffset + autoSpin;
        this.cat.headGroup.rotation.x = -0.04;
        this.cat.headGroup.rotation.y = Math.sin(this.idleTime * 1.6) * 0.14;
        this.earFlop = Math.sin(this.idleTime * 2.4) * 0.04;
      } else {
        // 活封面：哈基米在左前方暖阳街角 3/4 回眸迎客，并每隔几秒悄悄瞄一眼前方鱼摊
        this.cat.root.rotation.y = -2.36 + (this.reducedMotion ? 0 : Math.sin(this.idleTime * 0.72) * 0.07);
        const cycle = this.idleTime % 4.6;
        const peek =
          !this.reducedMotion && cycle > 2.4 && cycle < 3.7
            ? Math.sin(((cycle - 2.4) / 1.3) * Math.PI)
            : 0;
        this.cat.headGroup.rotation.x = -0.05 + peek * 0.06;
        this.cat.headGroup.rotation.y = 0.24 - peek * 0.68 + Math.sin(this.idleTime * 1.4) * 0.06;
        this.earFlop = Math.sin(this.idleTime * 2.2) * 0.05 + peek * 0.08;
      }
    } else {
      this.cat.headGroup.rotation.x = 0;
      this.cat.headGroup.rotation.y = this.caught
        ? Math.sin(this.idleTime * 2.2) * 0.12
        : Math.sin(this.idleTime * 1.4) * 0.18;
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
    this.cat.updateGlbAnimation?.({
      dt,
      mode: this.caught ? 'caught' : 'idle',
      speed: 0,
      airborne: false,
      reducedMotion: this.reducedMotion,
      headYaw: this.cat.headGroup.rotation.y,
      headPitch: this.cat.headGroup.rotation.x,
      headRoll: this.cat.headGroup.rotation.z,
      earBack: this.snakeMorph * 0.48,
      earFlop: this.earFlop,
      snakeMorph: this.snakeMorph,
      lightningLevel: this.lightningLevel,
      catZ: this.catZ,
      weaveAmp: THREE.MathUtils.smoothstep(this.snakeMorph, 0.1, 0.7) * 0.38,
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
    this.animateVendor(stall.vendorRig, stall.animPhase, 'idle');
    if (stall.partner) this.animateVendor(stall.partner.vendorRig, stall.animPhase + 1.7, 'idle');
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
      this.animateVendor(p.rig, p.patrolPhase * 2, 'walk');
    }
  }

  /** 宣传封面 3D 名场面摆拍模式（前斜方回拍：叼鱼闪电哈基米迎面绕杆疾驰 + 鱼盆翻飞 + 商贩正脸举扫帚狂追） */
  setupCoverShowcase(mode: 'wide' | 'square' | 'auntie' | 'auntieTop' = 'wide'): void {
    this.resetWorld('title', false);
    this.coverShowcase = true;
    this.coverShowcaseMode = mode;

    // 沿回拍视线（+Z 远方）多铺 4 段街道，彻底消除远处马路尽头切口，形成无限纵深暖阳街巷
    for (let i = 0; i < this.segments.length; i++) {
      const z = WORLD_METRICS.SEGMENT_LENGTH * (3.5 - i);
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
    this.spawnBurst(this.catX, this.catY + 0.62, this.catZ + 0.55, 'lightning', 24, { jitter: 0.72 });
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
        this.cameraBasePos.set(-2.9, 3.65, -15.4);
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
        const sway = this.reducedMotion ? 0 : Math.sin(this.idleTime * 0.45) * 0.46;
        const bob = this.reducedMotion ? 0 : Math.cos(this.idleTime * 0.65) * 0.1;
        this.desiredCamPos.set(
          THREE.MathUtils.lerp(2.2, 1.55, portraitFactor) + sway * (1 - portraitFactor * 0.35),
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
      // 第 10 关终章电影级运镜：从高位俯拍缓缓压低至猫咪正后方低角度，伴随推进走进白色发光猫洞
      const p = clamp(this.finaleCutsceneTime / 3.4, 0, 1);
      const easeP = 1 - Math.pow(1 - p, 2.4);
      const camY = THREE.MathUtils.lerp(4.6 + portraitFactor * 1.4, 1.38 + portraitFactor * 0.28, easeP);
      const camDist = THREE.MathUtils.lerp(7.6 + portraitFactor * 2.2, 2.55 + portraitFactor * 0.85, easeP);
      this.desiredCamPos.set(
        this.catX * 0.25,
        camY,
        Math.max(this.finalePortalZ + 1.35, this.catZ + camDist),
      );
      this.desiredCamTarget.set(
        0,
        THREE.MathUtils.lerp(0.95, 1.05, easeP),
        this.finalePortalZ - 0.35,
      );
      desiredFov = THREE.MathUtils.lerp(46 + portraitFactor * 12, 37 + portraitFactor * 8, easeP);
    } else {
      // 上墙后镜头柔和偏向上墙一侧并略微拉近聚焦：既让白墙穿防盗网与闪电猫更居中醒目，又保留完整街道与摊位预判视野
      const onWall = this.onWall;
      const boostPull = this.wallBoost ? (onWall ? 0.45 + this.lightningLevel * 0.75 : 1.1 + this.lightningLevel * 1.1) : 0;
      const wallLift = onWall ? -2.1 + portraitFactor * 0.35 : 0;
      const wallPullZ = onWall ? -1.7 + portraitFactor * 0.35 : 0;
      const posTrackX = onWall ? 0.58 - portraitFactor * 0.1 : 0.34 - portraitFactor * 0.08;
      const targetTrackX = onWall ? 0.62 - portraitFactor * 0.08 : 0.26 - portraitFactor * 0.06;
      this.desiredCamPos.set(
        this.catX * posTrackX,
        16.2 + wallLift + portraitFactor * 4.2,
        this.cameraAnchorZ + 12.2 + wallPullZ + boostPull + portraitFactor * 3.6,
      );
      this.desiredCamTarget.set(
        this.catX * targetTrackX,
        1.1 + (onWall ? 1.15 : 0),
        this.cameraAnchorZ - (onWall ? 3.9 : 3.8) - portraitFactor * 1.4,
      );
      // 被抓：镜头朝翻车的猫咪推近
      const zoom = this.reducedMotion ? 0 : easeOutCubic(this.catchZoom) * 0.24;
      if (zoom > 0) {
        this.focusVec.set(this.catX, this.catY + 0.6, this.catZ);
        this.desiredCamPos.lerp(this.focusVec, zoom);
        this.desiredCamTarget.lerp(this.focusVec, zoom * 1.5);
      }
      const baseFov = 46 + portraitFactor * 20;
      const endlessSpeedFov = this.isEndlessMode()
        ? clamp((this.speedMultiplier - 1) * 4.5, 0, 7)
        : 0;
      const calmCam = this.reducedMotion || this.reduceFlashing || !this.cameraShakeEnabled;
      const wallFocusFov = onWall ? -3.5 : 0;
      const wallComboFov = onWall ? Math.min(4, this.wallCombo * 0.8) * (calmCam ? 0.38 : 1) : 0;
      const perfectDashFov = !onWall && this.perfectDashTimer > 0 ? (calmCam ? 1.2 : 3.2) : 0;
      desiredFov =
        baseFov +
        wallFocusFov +
        wallComboFov +
        perfectDashFov +
        endlessSpeedFov +
        (this.wallBoost ? (onWall ? (calmCam ? 1.2 : 2.0) + this.lightningLevel * (calmCam ? 1.4 : 3.0) : 3.5 + this.lightningLevel * 4.5) : 0) -
        (this.reducedMotion ? 0 : easeOutCubic(this.catchZoom) * 4);
    }

    if (this.titleIntroTimer > 0) {
      this.titleIntroTimer = Math.max(0, this.titleIntroTimer - dt);
    }
    const followRate = this.finaleCutsceneActive ? 3.4 : this.titleIntroTimer > 0 ? 4.8 : 8.5;
    const decay = dt * followRate;
    const alpha = dt >= 1 ? 1 : -Math.expm1(-decay);
    if (!this.cameraInitialized || dt >= 1) {
      this.cameraBasePos.copy(this.desiredCamPos);
      this.cameraTarget.copy(this.desiredCamTarget);
      this.cameraInitialized = true;
    } else {
      this.cameraBasePos.lerp(this.desiredCamPos, alpha);
      this.cameraTarget.lerp(this.desiredCamTarget, alpha);
      if (decay > 0 && anchorStepZ !== 0 && this.phase === 'playing' && !this.finaleCutsceneActive) {
        // 街道在一帧内持续前进。对这段匀速位移积分，长短帧交替也能保持相同跟随距离。
        const correction = anchorStepZ * (1 - alpha - alpha / decay);
        this.cameraBasePos.z += correction;
        this.cameraTarget.z += correction;
      }
    }
    // 震动只叠加在显示位置上，不污染跟随状态
    this.camera.position.copy(this.cameraBasePos).add(this.shake.offset);
    this.camera.lookAt(this.cameraTarget);
    if (this.shake.roll !== 0) this.camera.rotateZ(this.shake.roll);

    if (Math.abs(this.camera.fov - desiredFov) > 0.05) {
      const fovRate = this.finaleCutsceneActive ? 3.2 : this.titleIntroTimer > 0 ? 4.8 : 6;
      this.camera.fov = THREE.MathUtils.lerp(
        this.camera.fov,
        desiredFov,
        dt >= 1 ? 1 : Math.min(1, dt * fovRate),
      );
      this.camera.updateProjectionMatrix();
    }
  }

  private updateQuantizedSunShadow(): void {
    const center = this.shadowCenter.set(0, 0, this.cameraAnchorZ - 6);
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
    this.sunLight.position.copy(snapped).add(this.sunBaseOffset);
    this.sunTarget.updateMatrixWorld();
    this.syncVendorShadowDetail();
  }

  /**
   * 按与相机距离动态管理高面数 GLB 商贩的远雾剔除与实时太阳阴影投射（castShadow）：
   * - 相机前方 88m 以外已完全融入远方暖阳雾气，临时隐藏非追击高模网格以大幅削减 GPU 顶点开销；
   * - 所有仍在追击或画面内显现的追兵强制保持可见，近景前 8 名投射太阳长影，其余保留脚下接触影。
   */
  private syncVendorShadowDetail(): void {
    const camZ = this.camera.position.z;
    const applyDetail = (rig: VendorRig, forceActive: boolean, allowShadow = true): void => {
      if (!rig.shadowMeshes || rig.shadowMeshes.length === 0) return;
      const dz = camZ - rig.root.position.z;
      const inDrawRange = forceActive || (dz >= -8 && dz <= 88);
      const shouldCast = allowShadow && rig.root.visible && (forceActive || (dz >= -5 && dz <= 34));
      for (const mesh of rig.shadowMeshes) {
        if (mesh.visible !== inDrawRange) {
          mesh.visible = inDrawRange;
        }
        if (mesh.castShadow !== shouldCast) {
          mesh.castShadow = shouldCast;
        }
      }
    };
    for (let i = 0; i < this.stalls.length; i++) {
      const s = this.stalls[i];
      const borrowed = this.chaserAtStall.has(s);
      applyDetail(s.vendorRig, borrowed || s.vendorState !== 'idle' || this.coverShowcase, !borrowed);
      if (s.partner) {
        const partnerBorrowed = this.chaserAtStall.has(s.partner);
        applyDetail(s.partner.vendorRig, partnerBorrowed || this.coverShowcase, !partnerBorrowed);
      }
    }
    for (let i = 0; i < this.patrols.length; i++) {
      const p = this.patrols[i];
      applyDetail(p.rig, this.coverShowcase);
    }
    let activeShadowCount = 0;
    for (let i = 0; i < this.chasers.length; i++) {
      const c = this.chasers[i];
      if (!c.view || !c.view.rig.root.visible) continue;
      const dz = camZ - c.view.rig.root.position.z;
      const nearCam = dz >= -5 && dz <= 34 && activeShadowCount < 8;
      if (nearCam) activeShadowCount++;
      applyDetail(c.view.rig, true, nearCam);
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

  dispose(): void {
    this.stopWallRhythm();
    this.disposed = true;
    this.resetChasers();
    this.audio.dispose();
    this.cat.disposeCoat();
    this.textures.dispose();
    this.mats.dispose();
    this.fx.dispose();
    this.floatScore.dispose();
    this.finaleCatDoor.dispose();
    this.wallElectricArcs.dispose();
    this.outrageRing.dispose();
    this.clearStallModels();
    this.geo.dispose();
  }
}
