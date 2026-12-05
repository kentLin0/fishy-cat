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
import { getLocalizedLevelCopy, getStallLabel, L } from './i18n';
import { GameAudio } from './audio';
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
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { DEFAULT_CAT_ID, getCatDefinition, type CatId } from './cats';
import { createDetailedCatModel } from './cat-models';
import { isYuziGlbReady } from './yuzi-glb';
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
  type MaterialLibrary,
  type CatRig,
  type FinaleCatDoorRig,
  type FishStallRig,
  type VendorRig,
} from './geometry';

const TRAIL_WARM_BASE = new THREE.Color('#fffdf2');
const TRAIL_ELECTRIC = new THREE.Color('#dcf7ff');

const SPINE_SNAKE_Z = CAT_SPINE.snakeZ;

const EMPTY_GUIDE: GuidePromptState = {
  active: false,
  step: 'none',
  stepIndex: 0,
  totalSteps: 4,
  steerDir: null,
  slowMo: false,
  message: '',
  highlightTarget: null,
};

interface StallEntity {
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
  vendorRig: VendorRig;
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
  onFishEarned?: (delta: number, runFishEaten: number, mode: GameMode) => void;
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

  private readonly sunLight: THREE.DirectionalLight;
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
  private readonly patrols: PatrolEntity[] = [];
  private readonly wallObstacles: WallObstacleEntity[] = [];
  private readonly clouds: CloudEntity[] = [];
  private readonly finaleCatDoor: FinaleCatDoorRig;
  /** 全部粒子共用一个实例化网格（一次绘制调用），对象池复用 */
  private readonly fx: ParticlePool;
  private readonly floatScore: FloatingScore;
  private readonly shake: CameraShake;
  private readonly reducedMotion: boolean;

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
  private runCycle = 0;
  private idleTime = 0;
  private playTime = 0;
  private pushedByPasserby = false;
  private pushBackOffset = 0;
  private passerbyToastCooldown = 0;
  private wallChaseWarnCooldown = 0;

  // 跳上商贩桌面偷鱼与叼鱼上限（最多叼 1 条，双倍大金鱼价值为 2 条）
  private carryingFish = false;
  private carryingFishValue = 0;
  private carryingGoldenFish = false;
  private fishStallSpawnCounter = 0;
  private carryWarnCooldown = 0;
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
  private onWall = false;
  private wallSide: WallSide = 'none';
  private lastWallKey: DirectionKey | null = null;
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
  private caught = false;
  private caughtKind: CaughtKind | undefined = undefined;
  private caughtReason = '';

  // 关卡、模式、倒计时、鲜鱼进度与第一关实操引导状态
  private gameMode: GameMode = 'stage';
  private currentLevelConfig: LevelConfig = getLevelConfig(1);
  private levelFishEaten = 0;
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
  private finaleCutsceneActive = false;
  private finaleCutsceneTime = 0;
  private finalePortalZ = 0;
  private finaleWhiteFade = 0;

  // 第一关交互式实操引导状态机
  private guideState: GuidePromptState = { ...EMPTY_GUIDE };
  private guideAfterStealDelay = 0;
  private tutorialWallStep = 0; // 0=待左摆 1=待右摆 2=已掌握进入冲刺
  private tutorialWrongTapCooldown = 0;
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

    // 柔和奶油日光三点布光
    const hemi = new THREE.HemisphereLight('#fffdf5', '#b9ad84', 1.48);
    this.scene.add(hemi);

    const fill = new THREE.DirectionalLight('#f4f7e8', 0.55);
    fill.position.set(12, 13, 16);
    this.scene.add(fill);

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
    this.fx = new ParticlePool(280);
    this.scene.add(this.fx.mesh);
    this.floatScore = new FloatingScore();
    this.scene.add(this.floatScore.sprite);
    this.shake = new CameraShake(this.reducedMotion ? 0 : 1);

    // 构建可循环街道段（内含围墙正中一排竖杆防盗网）
    for (let i = 0; i < WORLD_METRICS.SEGMENT_COUNT; i++) {
      const seg = createStreetSegment(this.mats, this.geo, i);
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

    // 构建第 5~10 关白墙防盗网警示障碍池（低关卡自动隐藏）
    for (let i = 0; i < 4; i++) {
      const mesh = createWallObstacleModel(this.mats, this.geo);
      mesh.visible = false;
      this.scene.add(mesh);
      this.wallObstacles.push({
        mesh,
        side: i % 2 === 0 ? 'left' : 'right',
        z: -50 - i * 48,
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

    this.resetWorld('title');
  }

  /** 按当前关卡的摊位编排构建/刷新 14 个摊位与摊主（切关时安全释放旧摊位几何体，零内存泄漏） */
  private rebuildStallsForLevel(levelCfg: LevelConfig): void {
    if (this.builtStallPattern === levelCfg.stallPattern && this.stalls.length === levelCfg.stallPattern.length) {
      return;
    }
    for (const s of this.stalls) {
      this.scene.remove(s.stallRig.root, s.vendorRig.root);
    }
    this.stalls.length = 0;
    this.stallGeo.dispose();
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
    this.rebuildStallsForLevel(nextCfg);
    this.layoutStallsForLevel(nextCfg, false);
    this.emitHud();
  }

  unlockAudio(): void {
    this.audio.unlock();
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
    this.cat.setMouthOpen?.(this.mouthOpen);
    if (celebrate) {
      this.kickSquash(-0.16, 5.8);
      this.spawnBurst(this.catX, this.catY + 0.78, this.catZ, 'star', 14, { jitter: 0.55 });
    }
    this.emitHud();
  }

  /** 主角 01-柚子 GLB 模型异步加载就绪后无感热升级（保持位置、朝向、叼鱼与蛇形状态） */
  upgradeYuziToGlbIfActive(): boolean {
    if (this.activeCatId !== 'yuzi' || this.cat.isGlbBacked || !isYuziGlbReady()) {
      return false;
    }
    const prevPos = this.cat.root.position.clone();
    const prevRot = this.cat.root.rotation.clone();
    const prevMouthVisible = this.cat.mouthFish.visible;
    const prevLightningVisible = this.cat.lightningGroup.visible;
    const prevBoostVisible = this.cat.boostTrail.visible;
    const prevStunVisible = this.cat.stunGroup.visible;

    this.scene.remove(this.cat.root);
    this.cat.disposeCoat();

    this.cat = createDetailedCatModel('yuzi', this.mats);
    this.cat.root.position.copy(prevPos);
    this.cat.root.rotation.copy(prevRot);
    this.cat.mouthFish.visible = prevMouthVisible;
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
      speed: this.speed,
      airborne: this.transitionActive,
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
    if (glbRig) return glbRig;
    return createVendorModel(this.mats, geo, variant, patrol, stallKind);
  }

  /**
   * 商贩与扫把 3D GLB 模型异步解码完成后无感热升级：
   * - 原地保持每个商贩与巡街行人的坐标、朝向、可见性、惊觉感叹号与追击姿态，零闪烁零跳变；
   * - 返回本次实际升级的角色数量。
   */
  upgradeVendorsToGlb(): number {
    let upgraded = 0;

    for (let i = 0; i < this.stalls.length; i++) {
      const stall = this.stalls[i];
      const oldRig = stall.vendorRig;
      const targetId = resolveVendorGlbId(stall.kind, false);
      const needsModel = !oldRig.isGlbBacked && isVendorGlbReady(targetId);
      const needsBroom = oldRig.isGlbBacked && !oldRig.hasGlbBroom && isBroomGlbReady();
      if (!needsModel && !needsBroom) continue;

      const nextRig = createGlbVendorRig(this.mats, this.stallGeo, stall.kind, false);
      if (!nextRig) continue;

      nextRig.root.position.copy(oldRig.root.position);
      nextRig.root.rotation.copy(oldRig.root.rotation);
      nextRig.root.visible = oldRig.root.visible;
      nextRig.angryBrows.visible = oldRig.angryBrows.visible;
      nextRig.alertMark.visible = oldRig.alertMark.visible;
      nextRig.alertMark.scale.copy(oldRig.alertMark.scale);

      this.scene.remove(oldRig.root);
      this.scene.add(nextRig.root);
      stall.vendorRig = nextRig;
      this.animateVendor(
        nextRig,
        stall.animPhase,
        stall.vendorState === 'chasing' ? 'chase' : 'idle',
        { alertPop: stall.alertPop },
      );
      upgraded++;
    }

    for (let i = 0; i < this.patrols.length; i++) {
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
    this.levelFishEaten = this.currentLevelConfig.targetFish;
    this.elapsedMs = Math.max(this.elapsedMs, 12340);
    for (const s of this.stalls) {
      s.vendorState = 'idle';
      s.rewardsFish = false;
    }
    this.hate = 0;
    this.carryingFish = false;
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
      this.carryingFish = true;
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
    if (this.phase !== 'playing' || this.levelClearPending || inStartLock) {
      this.input.setControlsVisible(false);
      this.input.setActionHighlighted('wallLeft', false);
      this.input.setActionHighlighted('wallRight', false);
      this.input.setActionGuideHighlight('jumpWall', false);
      this.input.setActionGuideHighlight('wallLeft', false);
      this.input.setActionGuideHighlight('wallRight', false);
      this.input.setAxisGuideHighlight('move', null);
      return;
    }

    this.input.setControlsVisible(true);
    const canUseGround = !this.onWall && !this.stunned;
    const canUseWall = this.onWall && !this.stunned;
    const canJumpNow = canUseGround && (!this.transitionActive || this.tableLeapStage === 'down');
    // 第一关实操引导在墙头阶段临时隐藏“下墙”，防止新手误点打断教学
    const lockDropInTutorial =
      this.currentLevelConfig.isTutorial &&
      this.guideState.active &&
      (this.guideState.step === 'wall_left' ||
        this.guideState.step === 'wall_right' ||
        this.guideState.step === 'wall_sprint');

    this.input.setAxisControlVisible('move', canUseGround);
    this.input.setActionButtonVisible('jumpWall', canJumpNow);
    this.input.setActionButtonVisible('dropWall', canUseWall && !this.transitionActive && !lockDropInTutorial);
    this.input.setActionButtonVisible('wallLeft', canUseWall);
    this.input.setActionButtonVisible('wallRight', canUseWall);

    const expectLeft = canUseWall && (this.lastWallKey === null || this.lastWallKey === 'right');
    const expectRight = canUseWall && (this.lastWallKey === null || this.lastWallKey === 'left');
    this.input.setActionHighlighted('wallLeft', expectLeft);
    this.input.setActionHighlighted('wallRight', expectRight);

    const gt = this.guideState.active ? this.guideState.highlightTarget : null;
    this.input.setAxisGuideHighlight('move', gt === 'move' ? this.guideState.steerDir : null);
    this.input.setActionGuideHighlight('jumpWall', gt === 'jumpWall');
    this.input.setActionGuideHighlight('wallLeft', gt === 'wallLeft');
    this.input.setActionGuideHighlight('wallRight', gt === 'wallRight');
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
    if (this.isEndlessMode()) {
      const endlessBonus = this.computeEndlessSpeedBonus();
      const groundTarget = cfg.baseSpeed + endlessBonus;
      const maxWallCap = Math.min(50, Math.max(this.config.maxWallBoostSpeed, groundTarget + 16.5));
      return {
        groundTarget,
        maxWallCap,
        distanceSpeedBonus: endlessBonus,
        endlessBonus,
      };
    }
    const distanceSpeedBonus = Math.min(2.2, this.distance * 0.0035);
    const groundTarget = cfg.baseSpeed + distanceSpeedBonus;
    const maxWallCap = this.config.maxWallBoostSpeed + distanceSpeedBonus * 0.6;
    return {
      groundTarget,
      maxWallCap,
      distanceSpeedBonus,
      endlessBonus: 0,
    };
  }

  startRun(levelOverride?: number): void {
    this.audio.unlock();
    if (this.phase === 'playing') return;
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
    this.audio.startRunMusic();
    this.audio.playMeow('start', 0.08);
    const cfg = this.currentLevelConfig;
    const lvCopy = getLocalizedLevelCopy(cfg.level, cfg);
    if (cfg.isTutorial) {
      this.emitToast(
        L(
          '第 1 关 新手偷鱼课：跟着手势指引，偷到 1 条鲜鱼即可过关！',
          'Stage 1 · First Heist: Follow the hand guide & snatch 1 fish to clear!',
        ),
        'boost',
      );
    } else {
      this.emitToast(
        L(
          `第 ${cfg.level} 关 ${lvCopy.name}：${cfg.timeLimitSec} 秒内吃掉 ${cfg.targetFish} 条鱼并甩掉仇恨！`,
          `Stage ${cfg.level} · ${lvCopy.name}: Eat ${cfg.targetFish} fish & lose all chasers in ${cfg.timeLimitSec}s!`,
        ),
        'boost',
      );
    }
    this.emitHud();
  }

  startEndlessRun(): void {
    this.audio.unlock();
    if (this.phase === 'playing') return;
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
    this.audio.startRunMusic();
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
    this.audio.startRunMusic();
    this.audio.playMeow('start', 0.08);
    const cfg = this.currentLevelConfig;
    this.emitToast(
      this.isEndlessMode()
        ? L(
            '⚡ 再冲无限模式！越跑越快，挑战更高的偷鱼纪录！',
            '⚡ Endless Rush again! Beat your fish record as speed climbs!',
          )
        : cfg.isTutorial
          ? L('重练第 1 关：跟着高亮指引吃掉 1 条鱼！', 'Retry Stage 1: Follow the highlighted prompts for 1 fish!')
          : L(
              `再战第 ${cfg.level} 关：${cfg.timeLimitSec} 秒内吃掉 ${cfg.targetFish} 条鱼！`,
              `Retry Stage ${cfg.level}: Eat ${cfg.targetFish} fish within ${cfg.timeLimitSec}s!`,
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
    if (this.phase !== 'playing' || this.stunned) return;
    if (this.onWall) {
      if (!this.transitionActive) this.dropFromWall();
    } else if (!this.transitionActive || this.tableLeapStage === 'down') {
      this.tableLeapStage = 'none';
      this.tableLeapStall = null;
      this.jumpToWall();
    }
  }

  triggerWallKey(dir: DirectionKey): void {
    this.audio.unlock();
    if (this.phase !== 'playing' || this.stunned || !this.onWall) return;
    this.handleWallAlternateKey(dir);
  }

  private resetWorld(nextPhase: GamePhase, preserveCamera = false): void {
    const cfg = this.currentLevelConfig;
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
    this.runCycle = 0;
    this.playTime = 0;
    this.pushedByPasserby = false;
    this.pushBackOffset = 0;
    this.passerbyToastCooldown = 0;
    this.wallChaseWarnCooldown = 0;

    this.carryingFish = false;
    this.carryingFishValue = 0;
    this.carryingGoldenFish = false;
    this.fishStallSpawnCounter = 0;
    this.carryWarnCooldown = 0;
    this.tableLeapStage = 'none';
    this.tableLeapStall = null;
    this.spilledStalls = 0;
    this.wrongStallsHit = 0;

    this.transitionActive = false;
    this.transitionTimer = 0;

    this.onWall = false;
    this.wallSide = 'none';
    this.lastWallKey = null;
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
    this.caught = false;
    this.caughtKind = undefined;
    this.caughtReason = '';

    this.levelFishEaten = 0;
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
    this.mouthOpen = 0;
    this.cat.setMouthOpen?.(0);

    this.guideState = { ...EMPTY_GUIDE };
    this.guideAfterStealDelay = 0;
    this.tutorialWallStep = 0;
    this.tutorialWrongTapCooldown = 0;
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

    // 铺设连续街道段（后方 1 段，前方 5 段）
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

    // 重置白墙防盗网障碍段（仅第 5~10 关启用）
    for (let i = 0; i < this.wallObstacles.length; i++) {
      const obs = this.wallObstacles[i];
      const active = nextPhase === 'playing' && cfg.hasWallObstacles;
      obs.active = active;
      obs.hit = false;
      obs.side = i % 2 === 0 ? 'left' : 'right';
      obs.z = -46 - i * Math.max(36, cfg.wallObstacleSpacing);
      obs.mesh.visible = active;
      if (active) {
        const sign = obs.side === 'left' ? -1 : 1;
        obs.mesh.position.set(sign * WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y, obs.z);
      }
    }

    // 重置飘浮白云
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i];
      c.z = -12 - i * 28;
      c.mesh.position.set(c.baseX, c.y, c.z);
    }

    this.cat.mouthFish.visible = false;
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
  }

  private placeStall(stall: StallEntity, z: number, allowGolden = true): void {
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
    rig.stolenFish.scale.setScalar(stall.isGoldenFish ? 1.88 : 1.38);
    for (const slot of rig.spilledFish) {
      slot.mesh.position.copy(slot.restPos);
      slot.mesh.rotation.set(0, slot.restRotY, slot.restRotZ);
    }
    // 去掉鱼摊前面地面圆圈，保持清爽街巷观感
    rig.baitRing.visible = false;
    if (rig.goldenHalo) {
      rig.goldenHalo.visible = false;
    }

    // 木桌 Z 范围 [-1.47, +1.47]，商贩站至 z + 2.08 且微靠外缘，确保全身/围裙/扫把彻底离开木桌零穿模
    stall.vendorX = sign * (WORLD_METRICS.STALL_CENTER_X - 0.26);
    stall.vendorZ = z + 2.08;
    stall.vendorRig.root.visible = true;
    stall.vendorRig.root.position.set(stall.vendorX, 0, stall.vendorZ);
    stall.vendorRig.root.rotation.set(0, stall.side === 'left' ? Math.PI * 0.45 : -Math.PI * 0.45, 0);
    stall.vendorRig.angryBrows.visible = false;
    stall.vendorRig.alertMark.visible = false;
    stall.vendorRig.alertMark.scale.setScalar(1);
    stall.vendorRig.bodyGroup.position.set(0, 0, 0);
    stall.vendorRig.bodyGroup.scale.set(1, 1, 1);
    stall.vendorRig.bodyGroup.rotation.set(0, 0, 0);
    stall.alertPop = 1;
    stall.steamTimer = 0;
    rig.stolenFish.position.y = stall.isGoldenFish ? 1.48 : 1.38;
    rig.stolenFish.rotation.z = 0.36;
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
    if (stall.stallRig.goldenHalo) {
      stall.stallRig.goldenHalo.visible = false;
    }

    // 跳上桌面都会把货盘踩翻滚落满地
    stall.spillActive = true;
    stall.spillTime = 0;
    this.spilledStalls += 1;

    // 激怒该摊位商贩进入追击：无论从摊位前缘、中段还是较后位置跳上，都给足清晰可感的惊觉停顿，
    // 绝不瞬移贴脸或零停顿秒抓；同时保证追击切实发生，不出现未追即脱战白嫖得分
    stall.vendorState = 'chasing';
    stall.chaseElapsed = 0;
    const behindGap = stall.vendorZ - this.catZ;
    const lateRearSteal = behindGap > 3.8;
    stall.enragedSprint = lateRearSteal;
    // 适当缩短商贩惊觉反应时间，偷鱼后更快弹出「!」拔腿追击，紧张爽快又不瞬移秒抓
    stall.alertTimer = lateRearSteal ? 0.16 : 0.20;
    if (lateRearSteal) {
      // 后缘上摊：保留至少 4.8m 安全距离，绝不瞬移贴脸，仅防止距镜头过远直接出屏白嫖
      stall.vendorZ = Math.min(stall.vendorZ, this.catZ + 4.8);
      stall.vendorRig.root.position.z = stall.vendorZ;
    }
    stall.vendorRig.angryBrows.visible = true;
    stall.vendorRig.alertMark.visible = true;
    stall.alertPop = 0;
    stall.steamTimer = 0.5;
    this.shake.add(0.2);

    if (stall.kind === 'fish') {
      // 鱼摊：叼走鲜鱼（双倍大金鱼价值 +2 条），甩开商贩清仇恨即可吃掉！
      this.carryingFish = true;
      this.carryingGoldenFish = stall.isGoldenFish;
      this.carryingFishValue = stall.isGoldenFish ? 2 : 1;
      this.cat.mouthFish.visible = true;
      this.fishStolen += 1;
      stall.rewardsFish = true;
      this.hate = Math.min(100, this.hate + this.config.hatePerFish);
      this.guideAfterStealDelay = 0.32;
      this.audio.playFishSteal();
      this.audio.playVendorAlert();
      this.spawnBurst(stall.stallRig.root.position.x, 1.35, stall.z, 'fish', stall.isGoldenFish ? 16 : 10);
      this.spawnBurst(stall.stallRig.root.position.x, 1.15, stall.z, 'ice', 10);
      if (stall.isGoldenFish) {
        this.spawnBurst(stall.stallRig.root.position.x, 1.5, stall.z, 'star', 12);
      }
      this.mouthFishPop = 0;
      this.cat.mouthFish.scale.setScalar(0.01);
    } else {
      // 水果 / 蔬菜 / 面包摊：误跳上桌踩翻商品，没有鱼，但一样会被追击！
      this.wrongStallsHit += 1;
      stall.rewardsFish = false;
      this.hate = Math.min(100, this.hate + Math.round(this.config.hatePerFish * 0.65));
      this.audio.playBumpPasserby();
      this.audio.playVendorAlert();
      const burstKind = stall.kind === 'fruit' ? 'fruit' : stall.kind === 'veggie' ? 'veggie' : 'crumb';
      this.spawnBurst(stall.stallRig.root.position.x, 1.28, stall.z, burstKind, 14);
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
    this.onWall = true;
    this.wallSide = side;
    this.pushedByPasserby = false;
    this.lastWallKey = null;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.lastWallTapTime = -10;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    this.transitionActive = true;
    this.transitionTimer = 0;
    this.transitionDuration = 0.24;
    this.transStartX = this.catX;
    this.transStartY = this.catY;
    this.transEndX = sign * WORLD_METRICS.WALL_CENTER_X;
    this.transEndY = WORLD_METRICS.WALL_TOP_Y;
    this.transArcHeight = 1.15;

    this.audio.playJumpWall();
    this.kickSquash(-0.16, 6.2);
    this.spawnBurst(this.catX, this.catY + 0.35, this.catZ, 'boost', 7);
    this.spawnBurst(this.catX, this.catY + 0.06, this.catZ, 'dust', 6, { ring: true, sizeScale: 0.85 });
    this.emitToast(
      L(
        '跃上防盗网白墙！越快交替左右键越像闪电！',
        'Up on the wall! Alternate A / D faster to turn into white lightning!',
      ),
      'boost',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private dropFromWall(): void {
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.lastWallKey = null;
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
    this.syncControlsForState();
    this.emitHud();
  }

  private handleWallAlternateKey(dir: DirectionKey): void {
    const inTutorial = this.currentLevelConfig.isTutorial;

    if (this.lastWallKey !== null && this.lastWallKey === dir) {
      if (inTutorial) {
        // 第 1 关实操引导容错：连按同侧不摔死，而是温柔提醒点亮着的那一边
        if (this.tutorialWrongTapCooldown <= 0) {
          this.tutorialWrongTapCooldown = 0.9;
          this.shake.add(0.12);
          this.audio.playBumpPasserby();
          const needLabel =
            dir === 'left' ? L('右摆（D）', 'Right (D)') : L('左摆（A）', 'Left (A)');
          this.emitToast(
            L(`要左右交替哦！快按亮着的【${needLabel}】`, `Alternate sides! Tap the lit [${needLabel}]!`),
            'warn',
          );
        }
        return;
      }
      this.triggerWallStun();
      return;
    }

    if (inTutorial) {
      if (this.tutorialWallStep === 0) {
        this.tutorialWallStep = 1;
      } else if (this.tutorialWallStep === 1) {
        this.tutorialWallStep = 2;
      }
    }

    const gap = this.playTime - this.lastWallTapTime;
    const instantRate =
      this.wallCombo === 0 || gap > 0.55 ? 3.2 : clamp(1 / Math.max(0.065, gap), 1.4, 13.0);
    this.wallTapRate =
      this.wallCombo === 0
        ? instantRate
        : THREE.MathUtils.lerp(this.wallTapRate, instantRate, 0.65);
    this.lastWallTapTime = this.playTime;

    this.lastWallKey = dir;
    this.wallCombo += 1;
    this.wallBoost = true;
    // 与左右交替强绑定：单次有效窗口收紧至 0.28s，停按后极短时间内立刻回到普通速度，不留长惯性
    this.wallBoostTimer = 0.28;
    // 墙体中心线附近叠加轻微按键弹性摆动（主要 S 形绕杆轨迹由连续蛇身按世界坐标竖杆间距精准完成）
    this.snakeTargetOffset = (dir === 'left' ? -1 : 1) * 0.08;
    // 每次有效快速交替直接给一截瞬间加速推力，按得越快爆发越爽（无限模式自动跟随当前提速上限）
    const paceBoost = clamp((this.wallTapRate - 1.5) / 6.5, 0, 1);
    const { groundTarget, maxWallCap } = this.getDynamicSpeedProfile();
    this.speed = Math.min(
      maxWallCap,
      Math.max(this.speed, groundTarget + 4.5) + 0.9 + paceBoost * 1.5,
    );

    this.audio.playWallStep(this.wallCombo, this.lightningLevel);
    this.kickSquash(0, this.lightningLevel > 0.5 ? 2.4 : 1.5);
    this.spawnBurst(
      this.catX,
      WORLD_METRICS.WALL_TOP_Y + 0.35,
      this.catZ + 0.35,
      this.lightningLevel > 0.35 ? 'lightning' : 'boost',
      this.lightningLevel > 0.55 ? 5 : 3,
    );
    if (!inTutorial) {
      if (this.wallCombo === 1) {
        this.emitToast(
          L(
            '蛇形穿防盗网！越快交替越变白加速！',
            'Wall weave! Alternate faster to glow white & boost!',
          ),
          'boost',
        );
      } else if (this.wallCombo === 6 || (this.wallCombo > 6 && this.wallCombo % 8 === 0)) {
        this.emitToast(
          this.lightningLevel >= 0.65
            ? L(`⚡ 白色闪电冲刺 x${this.wallCombo}！`, `⚡ WHITE LIGHTNING x${this.wallCombo}!`)
            : L(`防盗网蛇行加速 x${this.wallCombo}！`, `Wall Weave Boost x${this.wallCombo}!`),
          'boost',
        );
      }
    }
    this.syncControlsForState();
    this.hudDirty = true;
  }

  /** 第 5~10 关撞到白墙红黄警示障碍：弹落路面并短暂眩晕（拖慢倒计时） */
  private triggerWallObstacleHit(): void {
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.lastWallKey = null;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    this.stunned = true;
    this.stunRemaining = 1.15;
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
    this.audio.musicStun(1.15);
    this.shake.add(0.42);
    this.kickSquash(0.12, 4.2);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.55, this.catZ, 'star', 12);
    this.emitToast(
      L(
        '撞上白墙警示路障跌落地面！下次记得提前下墙避让！',
        'Hit a wall hazard & fell off! Drop down early next time!',
      ),
      'danger',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private triggerWallStun(): void {
    const sign = this.wallSide === 'left' ? -1 : 1;
    this.onWall = false;
    this.wallSide = 'none';
    this.lastWallKey = null;
    this.wallCombo = 0;
    this.wallBoost = false;
    this.wallBoostTimer = 0;
    this.wallTapRate = 0;
    this.snakeOffset = 0;
    this.snakeTargetOffset = 0;

    this.stunned = true;
    this.stunRemaining = this.config.stunDuration;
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
    this.audio.musicStun(this.config.stunDuration);
    this.shake.add(0.45);
    this.kickSquash(0.1, 4);
    this.spawnBurst(this.catX, WORLD_METRICS.WALL_TOP_Y + 0.5, this.catZ, 'star', 12);

    // 仅让已被偷过鱼的追击商贩加速冲刺前来抓捕；绝不拉拢没偷过鱼的商贩
    let hasChaser = false;
    for (const s of this.stalls) {
      if (s.vendorState === 'chasing' && !s.intact) {
        s.enragedSprint = true;
        s.alertTimer = 0;
        hasChaser = true;
      }
    }
    this.emitToast(
      hasChaser
        ? L(
            '按键未交替！眩晕摔下白墙，追击商贩冲上来了！',
            'Missed alternation! Stunned off the wall—chasers closing in!',
          )
        : L(
            '按键未交替！猫咪眩晕摔下防盗网！',
            'Missed alternation! Stunned off the security bars!',
          ),
      'danger',
    );
    this.syncControlsForState();
    this.emitHud();
  }

  private triggerCaught(reason: string, kind: CaughtKind): void {
    if (this.phase !== 'playing' || this.levelClearPending) return;
    this.caught = true;
    this.caughtKind = kind;
    this.caughtReason = reason;
    this.phase = 'gameover';
    this.speed = 0;
    this.wallBoost = false;
    this.wallTapRate = 0;
    this.pushedByPasserby = false;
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
    this.audio.playCaught(kind === 'pushed' ? 'pushed' : 'vendor');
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

  /** 满足「吃够本关目标鱼数 + 甩掉全部商贩仇恨」：普通关短暂欢庆后结算；第 10 关触发死胡同白光猫洞电影级过场 */
  private beginLevelClear(): void {
    if (this.levelClearPending || this.phase !== 'playing') return;
    const cfg = this.currentLevelConfig;
    this.levelClearPending = true;
    this.clearTimeMs = Math.max(500, Math.round(this.elapsedMs));
    this.waitingClearHate = false;
    this.guideState = { ...EMPTY_GUIDE };
    this.guideTimeScale = 1;

    if (cfg.hasEndingVideo) {
      this.finaleCutsceneActive = true;
      this.finaleCutsceneTime = 0;
      this.finaleWhiteFade = 0;
      this.levelClearDelay = 3.85;
      this.onWall = false;
      this.wallSide = 'none';
      this.lastWallKey = null;
      this.wallCombo = 0;
      this.wallBoost = false;
      this.wallBoostTimer = 0;
      this.wallTapRate = 0;
      this.stunned = false;
      this.stunRemaining = 0;
      this.transitionActive = false;
      this.tableLeapStage = 'none';
      this.tableLeapStall = null;
      this.pushedByPasserby = false;
      this.pushBackOffset = 0;

      // 在道路前方安置死胡同白墙与发着柔和白色亮光的圆拱猫洞，并隐藏墙后及紧邻处的障碍物
      this.finalePortalZ = this.catZ - 10.6;
      this.finaleCatDoor.root.position.set(0, 0, this.finalePortalZ);
      this.finaleCatDoor.root.visible = true;
      this.finaleCatDoor.glowHalo.scale.setScalar(1);
      this.finaleCatDoor.haloMat.opacity = 0.46;
      this.finaleCatDoor.floorGlowMat.opacity = 0.44;
      this.finaleCatDoor.portalLight.intensity = 2.0;

      // 清空猫洞前后及镜头通道内的行人、路障与临近摊位，防止路人穿帮挡住终章电影镜头
      for (const s of this.stalls) {
        if (s.z < this.catZ + 12) {
          s.stallRig.root.visible = false;
          s.vendorRig.root.visible = false;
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
    } else {
      this.finaleCutsceneActive = false;
      this.finaleWhiteFade = 0;
      this.levelClearDelay = 0.68;
      this.audio.playLevelClear();
      this.audio.playMeow('steal', 0.08);
    }

    this.syncControlsForState();
    this.spawnBurst(this.catX, this.catY + 1.15, this.catZ, 'star', 20, { jitter: 0.75 });
    this.spawnBurst(this.catX, this.catY + 1.0, this.catZ, 'fish', 16, { jitter: 0.65 });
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
    this.pushedByPasserby = false;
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
    this.fx.burst(kind, x, y, z, count, options);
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

  private emitHud(): void {
    let chasingCount = 0;
    for (const s of this.stalls) {
      if (s.vendorState === 'chasing') chasingCount += 1;
    }
    const expectedWallKey: DirectionKey | 'any' =
      this.lastWallKey === 'left' ? 'right' : this.lastWallKey === 'right' ? 'left' : 'any';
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
      this.isEndlessMode() ? this.levelFishEaten : 0,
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
      hate: Math.round(this.hate),
      chasingCount,
      escapeProgress: this.escapeProgress,
      escapedCount: this.escapedCount,
      onWall: this.onWall,
      wallSide: this.wallSide,
      wallBoost: this.wallBoost,
      wallCombo: this.wallCombo,
      lightningLevel: Number(this.lightningLevel.toFixed(2)),
      expectedWallKey,
      pushedByPasserby: this.pushedByPasserby,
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

  /** 危险程度：追兵越近越高（墙上同样会被追上），被路人推向画面下缘或末 10 秒倒计时也会升高 */
  private computeDangerLevel(chasingCount: number, inFinalTenSeconds = false): number {
    if (this.phase !== 'playing' || this.levelClearPending) return 0;
    let danger = 0;
    if (chasingCount > 0) {
      danger = this.stunned ? 1 : clamp(1 - this.escapeProgress, 0, 1);
    }
    if (this.pushedByPasserby) danger = Math.max(danger, clamp(this.pushBackOffset / 9, 0, 0.85));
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
    for (const s of this.stalls) {
      if (s.vendorState === 'chasing') return 1;
    }
    return this.onWall && this.wallBoost ? this.lightningLevel * 0.55 : 0;
  }

  update(rawDt: number): void {
    if (this.disposed) return;
    const realDt = Math.min(Math.max(rawDt, 0), 0.05);
    // 被抓瞬间定格：世界几乎静止一小会儿，镜头震动照常
    let dt = realDt;
    if (this.hitStop > 0) {
      this.hitStop = Math.max(0, this.hitStop - realDt);
      dt = realDt * 0.06;
    }
    if (this.caught && this.catchZoom < 1) this.catchZoom = Math.min(1, this.catchZoom + realDt / 0.5);
    this.idleTime += dt;
    if (this.carryWarnCooldown > 0) this.carryWarnCooldown = Math.max(0, this.carryWarnCooldown - dt);
    if (this.passerbyToastCooldown > 0) {
      this.passerbyToastCooldown = Math.max(0, this.passerbyToastCooldown - dt);
    }
    if (this.wallChaseWarnCooldown > 0) this.wallChaseWarnCooldown = Math.max(0, this.wallChaseWarnCooldown - dt);

    if (this.coverShowcase) {
      this.mats.windTime.value = this.idleTime;
      this.updateCamera(1);
      this.updateQuantizedSunShadow();
      return;
    }

    if (this.phase === 'playing') {
      if (this.tutorialWrongTapCooldown > 0) {
        this.tutorialWrongTapCooldown = Math.max(0, this.tutorialWrongTapCooldown - realDt);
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

          // 缓步稳稳走向并穿入圆拱白光猫洞
          const walkRamp = THREE.MathUtils.smoothstep(t, 0.15, 0.72);
          const walkSpeed = THREE.MathUtils.lerp(2.2, 3.25, walkRamp);
          this.speed = walkSpeed;
          const stopZ = this.finalePortalZ - 1.15;
          if (this.catZ > stopZ) {
            this.catZ = Math.max(stopZ, this.catZ - walkSpeed * realDt);
          }
          this.cameraAnchorZ = Math.min(this.cameraAnchorZ, this.catZ);
          this.animateCatRunning(realDt * 0.48);
          this.animateStallsIdle(realDt * 0.35);

          // 随靠近猫洞柔白光芒逐渐放大并点亮地面光晕，最后 1.15s 白光铺满全屏
          const distToDoor = Math.max(0, this.catZ - this.finalePortalZ);
          const proximity = clamp(1 - distToDoor / 10.6, 0, 1);
          const pulse = 0.05 * Math.sin(t * 5.2);
          this.finaleCatDoor.haloMat.opacity = clamp(0.42 + proximity * 0.46 + pulse, 0, 0.96);
          this.finaleCatDoor.glowHalo.scale.setScalar(1 + proximity * 0.34 + pulse * 0.2);
          this.finaleCatDoor.floorGlowMat.opacity = clamp(0.42 + proximity * 0.36, 0, 0.88);
          this.finaleCatDoor.portalLight.intensity = 2.0 + proximity * 2.8 + pulse * 1.0;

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
          this.levelClearDelay -= realDt;
          const slowDt = realDt * 0.45;
          this.playTime += slowDt;
          this.catZ -= this.speed * slowDt;
          this.cameraAnchorZ = Math.min(this.cameraAnchorZ, this.catZ);
          this.animateCatRunning(slowDt);
          this.animateStallsIdle(slowDt);
          if (this.levelClearDelay <= 0) {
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

        // 第一关实操引导状态机：动态追踪实操步骤与慢动作等待
        this.updateTutorialGuide(realDt);
        const simDt = dt * this.guideTimeScale;
        this.playTime += simDt;
        this.elapsedMs += realDt * 1000;

        // 关卡限时倒计时（第 2~10 关）及最后 10 秒紧迫提醒
        if (this.currentLevelConfig.timeLimitSec > 0) {
          this.timeRemaining = Math.max(0, this.timeRemaining - realDt);
          if (this.timeRemaining > 0 && this.timeRemaining <= 10) {
            const secCeil = Math.ceil(this.timeRemaining);
            if (secCeil !== this.lastUrgentSec) {
              this.lastUrgentSec = secCeil;
              this.audio.playUrgentTick(secCeil);
              this.emitHud();
            }
          }
          if (this.timeRemaining <= 0 && !this.levelClearPending) {
            const remainFish = Math.max(0, this.currentLevelConfig.targetFish - this.levelFishEaten);
            const reason =
              remainFish > 0
                ? L(
                    `时间到啦！还差 ${remainFish} 条鲜鱼就能通过第 ${this.currentLevelConfig.level} 关！`,
                    `Time's up! Just ${remainFish} more fish needed to clear Stage ${this.currentLevelConfig.level}!`,
                  )
                : L(
                    '时间到啦！目标鱼数已够，但还没来得及甩掉身后的商贩仇恨！',
                    "Time's up! You got enough fish, but couldn't shake the chasers in time!",
                  );
            this.triggerCaught(reason, 'timeout');
          }
        }

        if (this.phase === 'playing' && !this.levelClearPending) {
          this.updatePlaying(simDt, realDt);
        }
      }
    } else {
      this.animateCatIdle(dt);
      this.animateStallsIdle(dt);
    }

    this.updateClouds(dt);
    this.updateCatMouth(realDt);
    this.fx.update(dt);
    this.floatScore.update(realDt);
    this.shake.update(realDt);
    this.updateCamera(dt);
    this.updateQuantizedSunShadow();
    this.mats.windTime.value = this.idleTime;
    this.audio.setChaseLevel(this.musicChaseLevel());
    // 白色闪电持续电流嗡鸣：只在墙头加速且未眩晕时随闪电程度响起
    this.audio.setLightningHum(
      this.phase === 'playing' && this.onWall && this.wallBoost && !this.stunned
        ? clamp((this.lightningLevel - 0.25) / 0.75, 0, 1)
        : 0,
    );

    // 路人阻挡往后推：更新相机后用真实投影检查猫咪是否已被彻底推出屏幕之外
    if (this.phase === 'playing' && this.pushBackOffset > 1.8 && !this.onWall) {
      this.camera.updateMatrixWorld();
      this.projVec.set(this.catX, this.catY + 0.35, this.catZ - 0.55).project(this.camera);
      const offBottom = this.projVec.y < -1.03 || this.projVec.z > 1.0 || this.projVec.z < -1.0;
      if (offBottom || this.pushBackOffset >= 11.2) {
        this.triggerCaught(
          L(
            '被道路中央的行人挡住一路推出了画面之外，出门失败啦！',
            'Blocked by passersby and pushed right off the screen!',
          ),
          'pushed',
        );
      }
    }

    this.hudTimer += dt;
    if (this.hudDirty || this.hudTimer >= 0.08) {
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
    if (this.titleYawBlend > 0) {
      this.titleYawBlend = Math.max(0, this.titleYawBlend - dt / 0.28);
      this.cat.root.rotation.y = -2.42 * (this.titleYawBlend * this.titleYawBlend);
    } else if (this.cat.root.rotation.y !== 0) {
      this.cat.root.rotation.y = 0;
    }
  }

  /**
   * 第一关手把手实操引导状态机：
   * 依据真实游戏状态驱动 4 个交互节点（靠拢鱼摊 → 跳上白墙 → 左摆 → 右摆与交替冲刺），
   * 在关键待操作点自动切换慢动作，并同步通知 UI 显示手指点击/滑动与按钮/PC按键高亮。
   */
  private updateTutorialGuide(realDt: number): void {
    if (
      this.isEndlessMode() ||
      !this.currentLevelConfig.isTutorial ||
      this.phase !== 'playing' ||
      this.levelClearPending
    ) {
      if (this.guideState.active) {
        this.guideState = { ...EMPTY_GUIDE };
        this.guideTimeScale = 1;
        this.syncControlsForState();
      }
      return;
    }

    if (this.guideAfterStealDelay > 0) {
      this.guideAfterStealDelay = Math.max(0, this.guideAfterStealDelay - realDt);
    }

    let chasingCount = 0;
    for (const s of this.stalls) {
      if (s.vendorState === 'chasing') chasingCount += 1;
    }

    let nextStep: GuideStep = 'none';
    let stepIndex = 0;
    let steerDir: DirectionKey | null = null;
    let slowMo = false;
    let message = '';
    let highlightTarget: GuideHighlightTarget | null = null;
    let targetScale = 1;

    if (!this.carryingFish && this.levelFishEaten < this.currentLevelConfig.targetFish) {
      // 步骤 1：寻找前方最近完好鱼摊，引导玩家往对应方向靠拢跳桌偷鱼
      let nearestFish: StallEntity | null = null;
      let nearestDist = Infinity;
      for (const s of this.stalls) {
        if (s.kind === 'fish' && s.intact && s.z <= this.catZ + 1.8) {
          const d = this.catZ - s.z;
          if (d < nearestDist) {
            nearestDist = d;
            nearestFish = s;
          }
        }
      }
      if (nearestFish && nearestDist <= 17.5 && !this.onWall) {
        nextStep = 'steer_to_fish';
        stepIndex = 1;
        steerDir = nearestFish.side;
        highlightTarget = 'move';
        message =
          steerDir === 'left'
            ? L('向左移动靠拢，跳上金圈鱼摊偷鱼！', 'Steer LEFT toward the gold-ring fish stall to steal!')
            : L('向右移动靠拢，跳上金圈鱼摊偷鱼！', 'Steer RIGHT toward the gold-ring fish stall to steal!');
        const alreadyNearSide = steerDir === 'left' ? this.catX < -2.1 : this.catX > 2.1;
        if (alreadyNearSide) {
          targetScale = 0.85;
          slowMo = false;
        } else if (nearestDist <= 6.2) {
          // 临近鱼摊还没靠边：慢动作等待玩家往鱼摊方向挪动，确保第一摊必学会
          targetScale = 0.14;
          slowMo = true;
        } else {
          targetScale = 0.52;
          slowMo = false;
        }
      }
    } else if (this.carryingFish && !this.onWall) {
      // 步骤 2：刚偷到鱼落回地面，商贩冒着「!」追来 → 慢动作引导点击「跳墙」/按 Space
      if (this.tableLeapStage === 'none' && this.guideAfterStealDelay <= 0) {
        nextStep = 'jump_wall';
        stepIndex = 2;
        highlightTarget = 'jumpWall';
        slowMo = true;
        targetScale = 0.08;
        message = L('商贩追来啦！点击【跳墙】跃上白墙防盗网！', 'Vendor chasing! Hop onto the white wall!');
      }
    } else if (this.onWall && !this.transitionActive && chasingCount > 0) {
      if (this.tutorialWallStep === 0) {
        // 步骤 3：刚上白墙，慢动作引导按第一下「左摆」
        nextStep = 'wall_left';
        stepIndex = 3;
        highlightTarget = 'wallLeft';
        slowMo = true;
        targetScale = 0.09;
        message = L('点击【左摆】，开始防盗网蛇行加速！', 'Weave LEFT along the security bars!');
      } else if (this.tutorialWallStep === 1) {
        // 步骤 4a：刚按完左摆，慢动作引导立刻按「右摆」学会交替
        nextStep = 'wall_right';
        stepIndex = 4;
        highlightTarget = 'wallRight';
        slowMo = true;
        targetScale = 0.11;
        message = L('现在点击【右摆】，左右交替冲刺！', 'Now weave RIGHT to build lightning speed!');
      } else {
        // 步骤 4b：学会左右交替，恢复全速，手指实时跟着下一个方向来回提示直到甩掉商贩！
        nextStep = 'wall_sprint';
        stepIndex = 4;
        highlightTarget = this.lastWallKey === 'left' ? 'wallRight' : 'wallLeft';
        slowMo = false;
        targetScale = 1;
        message = L('太棒了！快速左右交替，变闪电甩掉商贩吃鱼！', 'Nice! Alternate rapidly to escape & eat the fish!');
      }
    }

    const prev = this.guideState;
    const stepChanged = prev.step !== nextStep;
    const visualChanged =
      stepChanged ||
      prev.steerDir !== steerDir ||
      prev.highlightTarget !== highlightTarget ||
      prev.slowMo !== slowMo;

    this.guideState = {
      active: nextStep !== 'none',
      step: nextStep,
      stepIndex,
      totalSteps: 4,
      steerDir,
      slowMo,
      message,
      highlightTarget,
    };

    // 平滑但迅速过渡时间缩放（切回全速时瞬间响应无粘滞）
    if (targetScale >= this.guideTimeScale) {
      this.guideTimeScale = Math.min(targetScale, this.guideTimeScale + realDt * 7.5);
    } else {
      this.guideTimeScale = Math.max(targetScale, this.guideTimeScale - realDt * 8.5);
    }

    if (stepChanged && nextStep !== 'none') {
      this.audio.playGuideCue();
    }
    if (visualChanged) {
      this.syncControlsForState();
      this.emitHud();
    }
  }

  private updatePlaying(dt: number, realDt = dt): void {
    // 0. 消费统一输入层语义动作（PC 键鼠与移动端触控共用同一路径）
    const lockDropInTutorial =
      this.currentLevelConfig.isTutorial &&
      this.guideState.active &&
      (this.guideState.step === 'wall_left' ||
        this.guideState.step === 'wall_right' ||
        this.guideState.step === 'wall_sprint');

    if (!this.stunned) {
      const canJumpWall = !this.onWall && (!this.transitionActive || this.tableLeapStage === 'down');
      if (canJumpWall && this.input.wasPressed('jumpWall')) {
        this.audio.unlock();
        this.tableLeapStage = 'none';
        this.tableLeapStall = null;
        this.jumpToWall();
      } else if (this.onWall && !this.transitionActive && !lockDropInTutorial && this.input.wasPressed('dropWall')) {
        this.audio.unlock();
        this.dropFromWall();
      } else if (this.onWall) {
        const pressLeft = this.input.wasPressed('wallLeft');
        const pressRight = this.input.wasPressed('wallRight');
        if (pressLeft && !pressRight) {
          this.audio.unlock();
          this.handleWallAlternateKey('left');
        } else if (pressRight && !pressLeft) {
          this.audio.unlock();
          this.handleWallAlternateKey('right');
        } else if (pressLeft && pressRight) {
          this.audio.unlock();
          const preferred: DirectionKey = this.lastWallKey === 'left' ? 'right' : 'left';
          this.handleWallAlternateKey(preferred);
        }
      }
    }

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

    if (this.stunned) {
      this.stunRemaining -= dt;
      this.wallTapRate = 0;
      this.speed = THREE.MathUtils.lerp(this.speed, 1.4, Math.min(1, dt * 8));
      if (this.stunRemaining <= 0) {
        this.stunned = false;
        this.stunRemaining = 0;
        this.syncControlsForState();
      }
    } else if (this.onWall) {
      const sinceLastTap = this.playTime - this.lastWallTapTime;
      if (sinceLastTap > 0.14) {
        this.wallTapRate = Math.max(0, this.wallTapRate - dt * 22);
      }

      if (this.wallBoostTimer > 0) {
        this.wallBoostTimer -= dt;
        // 按得越快（wallTapRate 越高），目标速度越高，直冲白色闪电极速
        const paceNorm = clamp((this.wallTapRate - 1.2) / 6.6, 0, 1);
        const comboAssist = Math.min(0.18, this.wallCombo * 0.014);
        const speedRatio = clamp(0.14 + paceNorm * 0.86 + comboAssist, 0, 1);
        const minBoost = groundTarget + 4.8;
        const boostTarget = THREE.MathUtils.lerp(minBoost, maxWallCap, speedRatio);
        const accelLerp = 7.5 + paceNorm * 6.0;
        this.speed = THREE.MathUtils.lerp(this.speed, boostTarget, Math.min(1, dt * accelLerp));
        if (this.wallBoostTimer <= 0) {
          this.wallBoostTimer = 0;
          this.wallBoost = false;
          this.wallCombo = 0;
          this.wallTapRate = 0;
          this.syncControlsForState();
          this.hudDirty = true;
        }
      } else {
        // 停止左右交替后极短收尾，立马回到普通速度（无长滑行惯性）
        const normalWallSpeed = groundTarget * 0.92;
        this.speed = THREE.MathUtils.lerp(this.speed, normalWallSpeed, Math.min(1, dt * 22));
        if (Math.abs(this.speed - normalWallSpeed) < 0.25) {
          this.speed = normalWallSpeed;
        }
      }
    } else {
      this.wallTapRate = 0;
      this.speed = THREE.MathUtils.lerp(this.speed, groundTarget, Math.min(1, dt * 14));
    }

    // 2. 更新猫咪横向位置与跳跃/跳桌/围墙姿态
    if (this.transitionActive) {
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
        }
      }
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
      this.catY = WORLD_METRICS.WALL_TOP_Y;
      this.catYaw = THREE.MathUtils.lerp(this.catYaw, clamp(-vx * 0.055, -0.48, 0.48), Math.min(1, dt * 15));
      this.catRoll = THREE.MathUtils.lerp(this.catRoll, clamp(-vx * 0.04, -0.34, 0.34), Math.min(1, dt * 15));
    } else {
      const moveDir = this.stunned ? 0 : this.input.horizontal('move');
      // 慢动作等玩家靠拢鱼摊时仍用 realDt 驱动横向挪动，手感顺滑不粘手；无限模式高速时同步增强横向响应
      const lateralDt = this.guideState.step === 'steer_to_fish' ? realDt : dt;
      const lateralScale = this.isEndlessMode()
        ? 1 + Math.min(0.65, (this.speedMultiplier - 1) * 0.42)
        : 1;
      let nextX = clamp(
        this.catX + moveDir * this.config.lateralSpeed * lateralScale * lateralDt,
        -WORLD_METRICS.GROUND_BOUND_X,
        WORLD_METRICS.GROUND_BOUND_X,
      );

      // 嘴里还叼着鱼时不能再上鱼摊桌面（但误靠水果 / 蔬菜 / 面包摊仍会踩翻惹怒摊主）
      if (this.carryingFish) {
        for (const stall of this.stalls) {
          if (stall.kind === 'fish' && Math.abs(this.catZ - stall.z) < 2.25) {
            if (stall.side === 'left' && nextX < -3.05) {
              nextX = -3.05;
              if (stall.intact && this.carryWarnCooldown <= 0) {
                this.carryWarnCooldown = 2.4;
                this.emitToast(
                  L(
                    '嘴里还叼着鱼呢，先甩开商贩吃完再偷！',
                    'Already holding a fish! Escape & eat it first!',
                  ),
                  'warn',
                );
              }
            } else if (stall.side === 'right' && nextX > 3.05) {
              nextX = 3.05;
              if (stall.intact && this.carryWarnCooldown <= 0) {
                this.carryWarnCooldown = 2.4;
                this.emitToast(
                  L(
                    '嘴里还叼着鱼呢，先甩开商贩吃完再偷！',
                    'Already holding a fish! Escape & eat it first!',
                  ),
                  'warn',
                );
              }
            }
          }
        }
      }

      this.catX = nextX;
      this.catY = 0;
      const targetYaw = this.stunned ? Math.sin(this.idleTime * 16) * 0.45 : -moveDir * 0.24;
      const targetRoll = this.stunned ? Math.cos(this.idleTime * 14) * 0.28 : -moveDir * 0.12;
      this.catYaw = THREE.MathUtils.lerp(this.catYaw, targetYaw, Math.min(1, dt * 12));
      this.catRoll = THREE.MathUtils.lerp(this.catRoll, targetRoll, Math.min(1, dt * 12));
    }

    // 3. 更新道路中央行人移动与阻挡后推判定（不致死，被推出画面之外才出局）
    const prevPushed = this.pushedByPasserby;
    const blockingPatrol = this.updatePatrolPassersby(dt);

    // 4. 沿 -Z 推进猫咪位置与镜头滚动基准
    const dz = this.speed * dt;
    if (blockingPatrol) {
      this.pushedByPasserby = true;
      // 猫咪被路人挡住，随路人一步步往后推；镜头保持温和前推，使猫咪肉眼可见地滑向画面下缘
      this.catZ = Math.max(this.catZ, blockingPatrol.z + 1.04);
      this.cameraAnchorZ -= 3.9 * dt;
      if (!prevPushed) {
        this.audio.playBumpPasserby();
        this.spawnBurst(this.catX, 0.7, this.catZ - 0.3, 'star', 5);
        blockingPatrol.bump = 0.001;
        this.kickSquash(-0.12, -2);
        this.shake.add(0.14);
        if (this.passerbyToastCooldown <= 0) {
          this.passerbyToastCooldown = 2.2;
          this.emitToast(
            L(
              '被路人挡住往后推了！快左右绕开或上白墙！',
              'Pushed back by a passerby! Steer around or hop on the wall!',
            ),
            'warn',
          );
        }
      }
    } else {
      this.pushedByPasserby = false;
      this.catZ -= dz;
      this.distance += dz;
      if (this.catZ < this.cameraAnchorZ) {
        this.cameraAnchorZ = this.catZ;
      } else if (this.catZ > this.cameraAnchorZ) {
        // 摆脱路人阻挡后平滑追回正常镜头站位
        const lag = this.catZ - this.cameraAnchorZ;
        const catchUp = Math.min(lag, (this.onWall ? 13 : 8.5) * dt);
        this.catZ -= catchUp;
        this.distance += catchUp;
        this.cameraAnchorZ -= dz * 0.65;
        if (this.catZ < this.cameraAnchorZ) {
          this.cameraAnchorZ = this.catZ;
        }
      }
    }
    this.pushBackOffset = Math.max(0, this.catZ - this.cameraAnchorZ);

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
    } else if (!this.onWall && !this.transitionActive && !this.stunned && this.speed > 6) {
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

    // 7. 更新第 5~10 关白墙警示障碍检测与循环复用
    this.updateWallObstacles();

    // 8. 更新鱼摊跳桌偷鱼、鱼盆倾覆、商贩追击与吃够鱼+清仇恨过关判定
    this.updateStallsAndChasers(dt);
  }

  private updateWallObstacles(): void {
    if (!this.currentLevelConfig.hasWallObstacles) return;
    let frontObsZ = Infinity;
    for (const obs of this.wallObstacles) {
      if (obs.active && obs.z < frontObsZ) frontObsZ = obs.z;
    }
    const spacing = Math.max(36, this.currentLevelConfig.wallObstacleSpacing);

    for (const obs of this.wallObstacles) {
      if (!obs.active) continue;
      if (obs.z - this.cameraAnchorZ > 22) {
        frontObsZ -= spacing;
        obs.z = frontObsZ;
        obs.hit = false;
        obs.side = obs.side === 'left' ? 'right' : 'left';
        const sign = obs.side === 'left' ? -1 : 1;
        obs.mesh.position.set(sign * WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y, obs.z);
      }

      if (
        !obs.hit &&
        this.onWall &&
        this.wallSide === obs.side &&
        !this.transitionActive &&
        !this.stunned &&
        !this.levelClearPending &&
        Math.abs(this.catZ - obs.z) < 1.25
      ) {
        obs.hit = true;
        this.triggerWallObstacleHit();
        return;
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

  private isVendorOffScreen(stall: StallEntity): boolean {
    if (stall.vendorZ <= this.catZ + 7.5) return false;
    this.projVec.set(stall.vendorX, 2.75, stall.vendorZ).project(this.camera);
    const headOut = this.projVec.y < -1.06 || this.projVec.z > 1.0 || this.projVec.z < -1.0;
    this.projVec.set(stall.vendorX, 0.2, stall.vendorZ).project(this.camera);
    const feetOut = this.projVec.y < -1.06 || this.projVec.z > 1.0 || this.projVec.z < -1.0;
    return headOut && feetOut;
  }

  private updateStallsAndChasers(dt: number): void {
    let frontStallZ = Infinity;
    for (const s of this.stalls) {
      if (s.z < frontStallZ) frontStallZ = s.z;
    }

    const cfg = this.currentLevelConfig;
    let chasingCount = 0;
    let closestGap = Infinity;
    const chasers: StallEntity[] = [];
    const { groundTarget, distanceSpeedBonus } = this.getDynamicSpeedProfile();

    for (const stall of this.stalls) {
      stall.animPhase += dt * (stall.vendorState === 'chasing' ? 14 : 2.6);
      if (stall.alertPop < 1) stall.alertPop = Math.min(1, stall.alertPop + dt / 0.6);
      this.updateStallSpill(stall, dt);
      this.updateStallFishFlop(stall, dt);

      // 不在鱼摊前面显示地面圆圈，保持简洁清爽的街巷视角
      stall.stallRig.baitRing.visible = false;
      if (stall.stallRig.goldenHalo) {
        stall.stallRig.goldenHalo.visible = false;
      }

      // 触发跳上商贩桌面：鱼摊需嘴里没鱼才能偷鱼；水果 / 蔬菜 / 面包摊靠近即会误跳踩翻被追
      if (
        stall.intact &&
        (stall.kind !== 'fish' || !this.carryingFish) &&
        !this.onWall &&
        !this.stunned &&
        !this.transitionActive &&
        this.tableLeapStage === 'none'
      ) {
        const inZ = this.catZ <= stall.z + 2.95 && this.catZ >= stall.z - 1.15;
        const inSide = stall.side === 'left' ? this.catX < -2.35 : this.catX > 2.35;
        if (inZ && inSide) {
          this.startTableSteal(stall);
        }
      }

      // 仅被猫咪跳桌惹怒（偷鱼或误踩翻摊）的商贩会追击并抓捕猫咪；未惹到的摊主撞到无事
      if (stall.vendorState === 'chasing' && !stall.intact) {
        chasingCount += 1;
        stall.chaseElapsed += dt;
        const gapNow = stall.vendorZ - this.catZ;
        // 后缘上摊的追近提速只在惊觉停顿结束后、距离还较远 (>4.2m) 时短暂发力，
        // 追近到安全视野内或满 1.25s 即切回正常追速，既杜绝白嫖又绝不超速秒抓
        if (
          stall.enragedSprint &&
          !this.stunned &&
          (stall.chaseElapsed > 1.25 || (stall.alertTimer <= 0 && gapNow <= 4.2))
        ) {
          stall.enragedSprint = false;
        }
        chasers.push(stall);

        const targetX = this.onWall ? (this.wallSide === 'left' ? -1 : 1) * 5.45 : this.catX;
        const targetZ = this.catZ;
        const dx = targetX - stall.vendorX;
        const dz = targetZ - stall.vendorZ;
        const dist = Math.hypot(dx, dz);

        // 无论从摊位前中后哪个位置上摊，商贩均严格执行原地惊觉停顿（弹出红 ! 惊跳转身），绝不跳过停顿
        const inAlertReact = !this.stunned && stall.alertTimer > 0;
        if (inAlertReact) {
          stall.alertTimer = Math.max(0, stall.alertTimer - dt);
          if (dist > 0.05) {
            stall.vendorRig.root.rotation.y = Math.atan2(dx, dz);
          }
          stall.vendorRig.root.position.set(stall.vendorX, 0, stall.vendorZ);
          this.animateVendor(stall.vendorRig, stall.animPhase, 'chase', { alertPop: stall.alertPop });
        } else {
          // 地面不加速时商贩速度明显高于猫咪地面速度，确保偷鱼后不上墙加速会被追上
          let chaseSpeed = cfg.vendorBaseSpeed + distanceSpeedBonus + (this.hate / 100) * 1.8;
          if (this.stunned) {
            chaseSpeed = Math.max(chaseSpeed + 5.0, groundTarget + 6.5);
          } else if (stall.enragedSprint && !this.onWall) {
            chaseSpeed = Math.max(chaseSpeed + 2.6, groundTarget + 4.8);
          } else if (this.onWall) {
            chaseSpeed = cfg.vendorBaseSpeed + distanceSpeedBonus * 0.75 + (this.hate / 100) * 0.8;
          }

          if (dist > 0.05) {
            const step = Math.min(dist, chaseSpeed * dt);
            stall.vendorX += (dx / dist) * step;
            stall.vendorZ += (dz / dist) * step;
            stall.vendorX = clamp(stall.vendorX, -5.45, 5.45);
            // 第 1 关实操引导保护：在等玩家操作时商贩保持安全间距，不提前把新手拍死
            if (cfg.isTutorial && this.guideState.active) {
              stall.vendorZ = Math.max(stall.vendorZ, this.catZ + 3.4);
            }
            stall.vendorRig.root.rotation.y = Math.atan2(dx, dz);
          }

          stall.vendorRig.root.position.set(stall.vendorX, 0, stall.vendorZ);
          const nearWallCat =
            this.onWall && Math.abs(this.catZ - stall.vendorZ) < 3.6 && Math.abs(this.catX - stall.vendorX) < 3.2;
          this.animateVendor(stall.vendorRig, stall.animPhase, 'chase', {
            alertPop: stall.alertPop,
            reachUp: nearWallCat,
          });
          // 气得头顶冒白气
          stall.steamTimer -= dt;
          if (stall.steamTimer <= 0) {
            stall.steamTimer = 0.42 + Math.random() * 0.22;
            this.spawnBurst(stall.vendorX, 2.5, stall.vendorZ, 'steam', 2, { jitter: 0.3 });
          }

          // 捕获判定：只有被惹怒的追击商贩能抓猫（第 1 关实操引导期保护不抓死新手；
          // 刚偷完鱼的惊觉停顿与起步保护窗口 chaseElapsed < 0.55 内绝不贴脸秒抓）
          const postAlertSafe = !this.stunned && stall.chaseElapsed < 0.55;
          if ((!this.transitionActive || this.stunned) && !postAlertSafe && !(cfg.isTutorial && this.guideState.active)) {
            if (this.onWall) {
              // 墙头上没持续加速甩开：商贩追到墙根身侧，踮脚高举扫帚一拍，同样出局
              const alongZ = Math.abs(this.catZ - stall.vendorZ);
              const besideX = Math.abs(this.catX - stall.vendorX);
              if (alongZ < this.config.vendorCatchRadius * 0.95 && besideX < 2.25) {
                this.triggerCaught(
                  L(
                    '在白墙上没有持续交替加速，被追上来的商贩踮脚一扫帚拍中了！',
                    'Slowed down on the wall—the vendor reached up with a broom!',
                  ),
                  'wall_caught',
                );
                return;
              }
            } else {
              const catchDist = Math.hypot(this.catX - stall.vendorX, this.catZ - stall.vendorZ);
              const catchRadius = this.stunned ? this.config.vendorCatchRadius + 0.3 : this.config.vendorCatchRadius;
              if (catchDist < catchRadius && this.catY < 0.85) {
                if (this.stunned) {
                  this.triggerCaught(
                    L(
                      '墙头未左右交替点按导致眩晕跌落，被追上来的商贩一把抓住了！',
                      'Stunned off the wall and caught by the chasing vendor!',
                    ),
                    'wall_stun',
                  );
                } else if (stall.kind === 'fish') {
                  this.triggerCaught(
                    L(
                      '偷鱼后未上白墙加速甩开，被追上来的鱼摊商贩用扫帚拦住了！',
                      'Caught by the fishmonger—hop on the wall to escape faster!',
                    ),
                    'vendor',
                  );
                } else {
                  const stallName = getStallLabel(stall.kind);
                  this.triggerCaught(
                    L(
                      `误踩了${stallName}没能甩开，被追上来的摊主用扫帚拦住了！`,
                      `Hit a ${stallName} and got swatted by the angry vendor!`,
                    ),
                    'wrong_stall',
                  );
                }
                return;
              }
            }
          }
          // 墙上被追近时提前预警，给玩家加速的机会
          if (this.onWall && this.wallChaseWarnCooldown <= 0 && !cfg.isTutorial) {
            const gapBehind = stall.vendorZ - this.catZ;
            if (gapBehind > 0 && gapBehind < 4.5) {
              this.wallChaseWarnCooldown = 2.6;
              this.emitToast(
                L(
                  '商贩追到墙边了！快左右交替加速甩开！',
                  'Vendor right below the wall! Alternate A / D faster!',
                ),
                'danger',
              );
            }
          }
        }

        const gap = stall.vendorZ - this.catZ;
        if (gap < closestGap) closestGap = gap;
      } else {
        this.animateVendor(stall.vendorRig, stall.animPhase, 'idle');
        if (stall.z - this.cameraAnchorZ > 28) {
          frontStallZ -= cfg.stallSpacing;
          this.placeStall(stall, frontStallZ, true);
        }
      }
    }

    // 当所有追击商贩均已实际追击且彻底消失在画面外（或超过配置安全距离）后：彻底甩掉商户仇恨并吃掉嘴里的鲜鱼！
    if (chasingCount > 0) {
      this.camera.updateMatrixWorld();
      // 上墙加速甩开可更快吃鱼结算；地面未加速时需经过完整停顿+追击时段，防止后缘上摊在停顿期被误判白嫖
      const minChaseTime = this.onWall && this.wallBoost ? 0.65 : 1.25;
      const chasedLongEnough = chasers.every((c) => c.chaseElapsed >= minChaseTime);
      const allOffScreen = chasers.every((c) => this.isVendorOffScreen(c));
      const reachedDist = closestGap >= Math.max(this.config.escapeDistance, 14.5);
      const progressTarget = Math.min(Math.max(this.config.escapeDistance, 14.5), this.camera.aspect < 1 ? 13.8 : 11.2);
      this.escapeProgress = clamp(closestGap / Math.max(7.5, progressTarget), 0, 1);

      if (chasedLongEnough && ((allOffScreen && closestGap >= 10.2) || reachedDist)) {
        const hadFishChaser = chasers.some((c) => c.rewardsFish) || this.carryingFish;
        for (const chaser of chasers) {
          chaser.vendorState = 'exhausted';
          chaser.rewardsFish = false;
          chaser.enragedSprint = false;
          chaser.alertTimer = 0;
          chaser.chaseElapsed = 0;
          chaser.vendorRig.angryBrows.visible = false;
          chaser.vendorRig.alertMark.visible = false;
        }
        // 已将全部追击商贩甩出画面 → 彻底甩掉商户仇恨！
        chasingCount = 0;
        this.hate = 0;
        this.escapeProgress = 0;

        if (hadFishChaser) {
          const ateFish = this.carryingFish;
          const gainedFish = ateFish ? Math.max(1, this.carryingFishValue) : 1;
          const wasGolden = this.carryingGoldenFish;
          this.carryingFish = false;
          this.carryingFishValue = 0;
          this.carryingGoldenFish = false;
          // 吃鱼：嘴里的鱼保留到三口吃完（逐口缩小并掉碎屑）
          if (ateFish) {
            this.chompTimer = 0.62;
            this.chompBite = -1;
          } else {
            this.cat.mouthFish.visible = false;
          }
          this.floatScore.show(
            L(`+${gainedFish}条`, `+${gainedFish} 🐟`),
            this.catX,
            this.catY + 1.5,
            this.catZ,
          );
          this.levelFishEaten += gainedFish;
          this.escapedCount += 1;
          if (this.levelFishEaten > this.bestFish) {
            this.bestFish = this.levelFishEaten;
          }
          if (this.isEndlessMode()) {
            const brokeRecord =
              this.levelFishEaten > this.endlessRunStartBestFish && this.levelFishEaten > 0;
            if (brokeRecord) {
              this.isNewEndlessRecord = true;
            }
            if (this.levelFishEaten > this.endlessBestFishCache) {
              this.endlessBestFishCache = this.levelFishEaten;
            }
            this.callbacks.onFishEarned?.(gainedFish, this.levelFishEaten, 'endless');
            this.audio.playEscapeSuccess();
            if (ateFish) {
              this.audio.playEatFish();
            }
            this.spawnBurst(this.catX, this.catY + 1.1, this.catZ, 'fish', wasGolden ? 20 : 14);
            if (wasGolden) {
              this.spawnBurst(this.catX, this.catY + 1.3, this.catZ, 'star', 14);
            }
            if (brokeRecord && this.endlessRunStartBestFish > 0 && !this.endlessRecordToastShown) {
              this.endlessRecordToastShown = true;
              this.emitToast(
                L(
                  `🏆 刷新个人无限纪录！已偷吃 ${this.levelFishEaten} 条鲜鱼！`,
                  `🏆 New Endless Best! ${this.levelFishEaten} fish snatched!`,
                ),
                'score',
              );
            } else {
              this.emitToast(
                wasGolden
                  ? L(
                      `✨ 双倍大金鱼吃完 +${gainedFish} 条！本局已偷 ${this.levelFishEaten} 条`,
                      `✨ 2x Golden Fish (+${gainedFish})! Total ${this.levelFishEaten} fish`,
                    )
                  : L(
                      `甩掉商贩，鲜鱼吃完 +${gainedFish} 条！本局已偷 ${this.levelFishEaten} 条`,
                      `Escaped & ate +${gainedFish} fish! Total ${this.levelFishEaten} fish`,
                    ),
                'score',
              );
            }
          } else {
            this.callbacks.onFishEarned?.(gainedFish, this.levelFishEaten, 'stage');
            this.audio.playEscapeSuccess();
            if (ateFish) {
              this.audio.playEatFish();
            }
            this.spawnBurst(this.catX, this.catY + 1.1, this.catZ, 'fish', wasGolden ? 20 : 14);
            if (wasGolden) {
              this.spawnBurst(this.catX, this.catY + 1.3, this.catZ, 'star', 14);
            }
            if (this.levelFishEaten < cfg.targetFish) {
              const left = cfg.targetFish - this.levelFishEaten;
              this.emitToast(
                wasGolden
                  ? L(
                      `✨ 双倍大金鱼吃完 +${gainedFish} 条！还差 ${left} 条过关！`,
                      `✨ Ate 2x Golden Fish (+${gainedFish})! ${left} more to clear!`,
                    )
                  : L(
                      `甩掉商贩，鲜鱼吃完 +${gainedFish} 条！还差 ${left} 条过关！`,
                      `Escaped & ate +${gainedFish} fish! ${left} more to clear!`,
                    ),
                'score',
              );
            }
          }
        } else {
          // 仅误踩水果 / 蔬菜 / 面包摊：甩开后脱险清仇恨，但没有鱼
          this.emitToast(
            L(
              '好险甩开了摊主！误踩非鱼摊没有鱼哦，认准带金圈的鱼摊！',
              'Close call! Decoy stalls have no fish—aim for gold-ring fish stalls!',
            ),
            'boost',
          );
        }
        this.emitHud();
      }
    } else {
      this.escapeProgress = 0;
      if (this.hate > 0) {
        this.hate = Math.max(0, this.hate - dt * 14);
      }
    }

    // 过关判定（仅闯关模式生效；无限模式无鱼数上限，持续提速直到翻车结算）
    if (!this.isEndlessMode() && cfg.targetFish > 0) {
      const enoughFish = this.levelFishEaten >= cfg.targetFish;
      const hateCleared = chasingCount === 0 && this.hate <= 0.1 && !this.carryingFish;
      if (enoughFish && hateCleared && !this.levelClearPending) {
        this.hate = 0;
        this.beginLevelClear();
      } else if (enoughFish && !hateCleared) {
        this.waitingClearHate = true;
        if (!this.clearHateWarned) {
          this.clearHateWarned = true;
          this.emitToast(
            L(
              '目标鱼数已够！快甩掉身后的追兵清仇恨即可立刻过关！',
              'Fish goal reached! Shake the remaining chasers to clear the stage!',
            ),
            'boost',
          );
        }
      } else {
        this.waitingClearHate = false;
      }
    } else {
      this.waitingClearHate = false;
    }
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

      if (!this.onWall && !this.transitionActive && this.catY < 0.85) {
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
    extra: { alertPop?: number; bump?: number; reachUp?: boolean } = {},
  ): void {
    const chasing = mode === 'chase';
    const walking = mode === 'walk';
    const glb = Boolean(rig.isGlbBacked);
    const bones = rig.bones;
    const swing = chasing ? 0.78 : walking ? 0.36 : 0.14;

    if (bones) {
      // ── 7 骨真实 GPU 硬件蒙皮动画：双腿迈步、左臂摆动、右臂连扫把高举挥劈、扭肩转头 ──
      const legAmp = chasing ? 0.54 : walking ? 0.34 : 0;
      const stride = Math.sin(phase);
      bones.leftLeg.rotation.x = -stride * legAmp;
      bones.rightLeg.rotation.x = stride * legAmp;

      // 双臂：巡街挑担阿姨一手屈肘扶住肩前扁担、另一手自然下垂随步前后摆；持扫把摊贩左臂甩动、右臂连扫把高举挥劈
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
          bones.rightArm.rotation.set(-1.15 + Math.sin(phase * 2.0) * 0.14, 0, 0.20);
        } else if (chasing) {
          bones.rightArm.rotation.set(-1.26 + Math.sin(phase * 1.9) * 0.62, 0, 0.18 + Math.cos(phase * 1.9) * 0.07);
        } else {
          // 站摊守鱼时稳稳竖持扫把微前倾，避免横戳进摊位桌子
          bones.rightArm.rotation.set(-1.18 + Math.sin(phase * 0.8) * 0.08, 0, 0.14);
        }
      }

      // 上半身脊柱前倾与随步扭肩
      bones.spine.rotation.x = chasing ? 0.16 : walking ? 0.04 : Math.sin(phase * 0.7) * 0.025;
      bones.spine.rotation.y = chasing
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
      rig.rightArm.rotation.x = extra.reachUp
        ? -2.35 + Math.sin(phase * 2.0) * 0.36
        : chasing
          ? -1.15 + Math.sin(phase * 1.6) * 0.45
          : Math.sin(phase) * (walking ? 0.2 : 0.18);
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
    stall.stallRig.stolenFish.position.y = 1.38 + Math.abs(flop) * 0.14;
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

    // 2. 速度越快猫的颜色越白，并点亮电光自发光（五只猫共用统一变白闪电材质接口）
    const snakeCoat = this.cat.applyLightning(lt);

    // 3. 闪电光轨尾迹与 3D 锯齿电弧
    this.cat.boostTrailMat.color.copy(TRAIL_WARM_BASE).lerp(TRAIL_ELECTRIC, lt);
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
      const flicker = Math.floor(this.idleTime * 34);
      for (let i = 0; i < this.cat.lightningBolts.length; i++) {
        const bolt = this.cat.lightningBolts[i];
        const visibleNow = i < activeCount && ((flicker + i) % 3 !== 0 || lt > 0.72);
        bolt.visible = visibleNow;
        if (visibleNow) {
          const sx = ((flicker + i) % 2 === 0 ? 1 : -1) * (0.88 + lt * 0.36);
          const sy = 0.88 + ((flicker * 7 + i * 3) % 5) * 0.08;
          const sz = 0.92 + lt * 0.32;
          bolt.scale.set(sx, sy, sz);
        }
      }
    }

    // 4. 连续蛇身：沿世界坐标防盗网绕杆曲线实时弯曲，颜色跟随当前猫的（变白）毛色
    const snakeGrow = THREE.MathUtils.smoothstep(m, 0.08, 0.52);
    this.cat.snakeBody.update(m, this.catZ, weaveAmp, snakeGrow, snakeCoat);
  }

  private animateCatRunning(dt: number): void {
    const pace = this.stunned ? 5 : this.pushedByPasserby ? 18 : 10 + this.speed * 0.55;
    this.runCycle += dt * pace;
    this.updateSquashSpring(dt);
    this.updateBlink(dt);
    const chompNod = this.updateChomp(dt);

    // 蛇形变形平滑插值（上防盗网即变形为蛇形，加速穿梭拉得最修长）
    const targetMorph =
      this.onWall && !this.transitionActive && !this.stunned ? (this.wallBoost ? 1.0 : 0.72) : 0;
    this.snakeMorph = THREE.MathUtils.lerp(this.snakeMorph, targetMorph, Math.min(1, dt * 10));
    if (this.snakeMorph > 0.01) {
      this.snakeWavePhase += dt * (8.5 + this.speed * 0.55 + this.wallTapRate * 1.45);
    }

    const s = Math.sin(this.runCycle);
    const amp = this.stunned ? 0.25 : 0.68;
    const snakeTuck = this.snakeMorph;
    this.cat.legs.fl.rotation.x = THREE.MathUtils.lerp(s * amp, -0.85 + s * 0.22, snakeTuck);
    this.cat.legs.fr.rotation.x = THREE.MathUtils.lerp(-s * amp, -0.85 - s * 0.22, snakeTuck);
    this.cat.legs.bl.rotation.x = THREE.MathUtils.lerp(-s * amp, 0.95 - s * 0.22, snakeTuck);
    this.cat.legs.br.rotation.x = THREE.MathUtils.lerp(s * amp, 0.95 + s * 0.22, snakeTuck);

    this.cat.bodyGroup.position.y =
      this.stunned || this.cat.isGlbBacked
        ? 0
        : Math.abs(Math.cos(this.runCycle)) * (0.1 * (1 - snakeTuck * 0.75));
    // 蛇形穿防盗网时让 bodyGroup 保持正对街道（yaw→0），使世界坐标绕杆曲线严丝合缝
    this.cat.bodyGroup.rotation.y = this.catYaw * (1 - snakeTuck);
    this.cat.bodyGroup.rotation.z = this.catRoll * (1 - snakeTuck * 0.5);
    // 跳跃俯仰：上升抬头、下落低头；地面奔跑带一点前后起伏
    const vy = dt > 0 ? (this.catY - this.prevCatY) / dt : 0;
    this.prevCatY = this.catY;
    const pitchTarget = this.transitionActive
      ? clamp(vy * 0.05, -0.42, 0.42)
      : this.stunned
        ? 0
        : Math.sin(this.runCycle * 2) * 0.045 * (1 - snakeTuck);
    this.bodyPitch = THREE.MathUtils.lerp(this.bodyPitch, pitchTarget, Math.min(1, dt * 14));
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
      seg.rotation.y = Math.sin(this.runCycle * 0.65 - i * 0.7) * swingAmp;
      // 尾巴二级动作：随步伐上下甩，起跳 / 落地时跟着身体弹簧滞后摆动
      seg.rotation.x =
        this.cat.tailRestRotX[i] +
        Math.sin(this.runCycle * 2 - i * 0.8) * 0.12 * (1 - snakeTuck) -
        this.squashVel * 0.02 * (i + 1);
    }

    this.cat.stunGroup.visible = this.stunned;
    if (this.stunned) {
      this.cat.stunGroup.rotation.y += dt * 7.5;
    }

    this.earFlop = this.stunned
      ? Math.sin(this.idleTime * 9) * 0.25
      : Math.sin(this.runCycle * 2 + 1) * 0.07 * (1 - snakeTuck);
    this.applyCatMorphAndLightning(this.snakeMorph, this.lightningLevel);
    this.cat.updateGlbAnimation?.({
      dt,
      mode: this.stunned ? 'stunned' : 'run',
      speed: this.speed,
      airborne: this.transitionActive,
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
    if (this.titleYawBlend > 0) {
      this.titleYawBlend = Math.max(0, this.titleYawBlend - dt / 0.28);
      this.cat.root.rotation.y = -2.42 * (this.titleYawBlend * this.titleYawBlend);
    } else if (this.cat.root.rotation.y !== 0) {
      this.cat.root.rotation.y = 0;
    }
  }

  private animateCatIdle(dt: number): void {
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

  /** 嘴里的鱼：叼到时弹性弹出，叼着时微晃，吃完后隐藏 */
  private updateMouthFish(dt: number): void {
    const chomping = this.chompTimer > 0;
    this.cat.mouthFish.visible = this.carryingFish || chomping;
    if (!this.cat.mouthFish.visible) return;
    if (this.mouthFishPop < 1 && !chomping) {
      this.mouthFishPop = Math.min(1, this.mouthFishPop + dt / 0.32);
      this.cat.mouthFish.scale.setScalar(1.26 * Math.max(0.02, elasticOut(this.mouthFishPop)));
    }
    this.cat.mouthFish.rotation.z = Math.sin(this.idleTime * 13) * (chomping ? 0.05 : 0.15);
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
    } else if (this.carryingFish) {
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

  private animateStallsIdle(dt: number): void {
    for (const stall of this.stalls) {
      stall.animPhase += dt * 2.2;
      this.updateStallSpill(stall, dt);
      this.updateStallFishFlop(stall, dt);
      this.animateVendor(stall.vendorRig, stall.animPhase, 'idle');
      stall.stallRig.baitRing.visible = false;
      if (stall.stallRig.goldenHalo) {
        stall.stallRig.goldenHalo.visible = false;
      }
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
    this.carryingFish = true;
    this.snakeMorph = 1;
    this.lightningLevel = 0.42;
    this.catX = -WORLD_METRICS.WALL_CENTER_X;
    this.catY = WORLD_METRICS.WALL_TOP_Y;
    this.catZ = -16.75;
    this.cameraAnchorZ = -13.5;
    this.cat.root.position.set(this.catX, this.catY, this.catZ);
    this.cat.root.rotation.set(0, 0, 0);
    this.cat.mouthFish.visible = true;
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
  private updateCamera(dt: number): void {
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
      const wallFocusFov = onWall ? -3.5 : 0;
      desiredFov =
        baseFov +
        wallFocusFov +
        endlessSpeedFov +
        (this.wallBoost ? (onWall ? 2.0 + this.lightningLevel * 3.0 : 3.5 + this.lightningLevel * 4.5) : 0) -
        (this.reducedMotion ? 0 : easeOutCubic(this.catchZoom) * 4);
    }

    if (this.titleIntroTimer > 0) {
      this.titleIntroTimer = Math.max(0, this.titleIntroTimer - dt);
    }
    const followRate = this.finaleCutsceneActive ? 3.4 : this.titleIntroTimer > 0 ? 4.8 : 8.5;
    const alpha = dt >= 1 ? 1 : 1 - Math.exp(-dt * followRate);
    if (!this.cameraInitialized || dt >= 1) {
      this.cameraBasePos.copy(this.desiredCamPos);
      this.cameraTarget.copy(this.desiredCamTarget);
      this.cameraInitialized = true;
    } else {
      this.cameraBasePos.lerp(this.desiredCamPos, alpha);
      this.cameraTarget.lerp(this.desiredCamTarget, alpha);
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
   * - 近中景（相机前方 34m 内）及所有正在追击的商贩开启真实太阳长影，远处保留柔和地面接触影。
   */
  private syncVendorShadowDetail(): void {
    const camZ = this.camera.position.z;
    const applyDetail = (rig: VendorRig, forceActive: boolean): void => {
      if (!rig.shadowMeshes || rig.shadowMeshes.length === 0) return;
      const dz = camZ - rig.root.position.z;
      const inDrawRange = forceActive || (dz >= -8 && dz <= 88);
      const shouldCast = rig.root.visible && (forceActive || (dz >= -5 && dz <= 34));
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
      applyDetail(s.vendorRig, s.vendorState === 'chasing' || this.coverShowcase);
    }
    for (let i = 0; i < this.patrols.length; i++) {
      const p = this.patrols[i];
      applyDetail(p.rig, this.coverShowcase);
    }
  }

  markFrameRendered(): void {
    this.frameCount += 1;
    if (!this.ready && this.frameCount >= 1) {
      this.ready = true;
    }
  }

  getProbeSnapshot(viewportW: number, viewportH: number, dpr: number): GameProbeSnapshot {
    let chasingCount = 0;
    for (const s of this.stalls) {
      if (s.vendorState === 'chasing') chasingCount += 1;
    }
    const cfg = this.currentLevelConfig;
    const startCountdown = this.currentStartCountdownValue();
    const inFinalTenSeconds =
      this.phase === 'playing' &&
      !this.levelClearPending &&
      cfg.timeLimitSec > 0 &&
      startCountdown <= 0 &&
      this.timeRemaining > 0 &&
      this.timeRemaining <= 10;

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
        tableLeaping: this.tableLeapStage !== 'none',
        spilledStalls: this.spilledStalls,
        wrongStallsHit: this.wrongStallsHit,
        hate: Math.round(this.hate),
        chasingCount,
        escapedCount: this.escapedCount,
        onWall: this.onWall,
        wallSide: this.wallSide,
        wallBoost: this.wallBoost,
        wallCombo: this.wallCombo,
        wallTapRate: Number(this.wallTapRate.toFixed(2)),
        snakeMorph: Number(this.snakeMorph.toFixed(2)),
        lightningLevel: Number(this.lightningLevel.toFixed(2)),
        pushedByPasserby: this.pushedByPasserby,
        pushBackOffset: Number(this.pushBackOffset.toFixed(2)),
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
    this.disposed = true;
    this.audio.dispose();
    this.cat.disposeCoat();
    this.textures.dispose();
    this.mats.dispose();
    this.fx.dispose();
    this.floatScore.dispose();
    this.finaleCatDoor.dispose();
    this.stallGeo.dispose();
    this.geo.dispose();
  }
}
