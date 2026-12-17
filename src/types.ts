import type { CatId } from './cats';

export type GamePhase = 'title' | 'playing' | 'levelclear' | 'gameover';

export type GameMode = 'stage' | 'endless';

export type WallSide = 'none' | 'left' | 'right';

export type DirectionKey = 'left' | 'right';

export type StallKind = 'fish' | 'fruit' | 'veggie' | 'bakery';

export type CaughtKind =
  | 'vendor'
  | 'wrong_stall'
  | 'wall_caught'
  | 'wall_stun'
  | 'pushed'
  | 'patrol'
  | 'timeout';

export type BossAttackState = 'none' | 'charge' | 'net' | 'wall_slam';
export type BossPhaseState = 'inactive' | 'pursuit' | 'windup' | 'strike' | 'staggered' | 'finale_splash';

export type GuideStep = 'none' | 'steer_to_fish' | 'chain_choice' | 'wall_beat';

export type GuideHighlightTarget = 'move' | 'hopTable' | 'jumpWall' | 'wallLeft' | 'wallRight' | 'wallUp' | 'dropWall';

export interface GuidePromptState {
  /** 第一关实操引导当前是否激活 */
  active: boolean;
  /** 当前实操步骤 */
  step: GuideStep;
  /** 展示用步序 1..3（0 表示未激活） */
  stepIndex: number;
  totalSteps: number;
  /** 步骤 1 靠近鱼摊时的建议移动方向 */
  steerDir: DirectionKey | null;
  /** 墙头教学当前目标方向键 */
  wallKey: 'left' | 'right' | 'up' | 'down' | null;
  /** 是否处于慢动作等待玩家按下对应操作 */
  slowMo: boolean;
  /** 是否已到线定格等待玩家按下对应操作 */
  waitingForInput: boolean;
  /** 顶部简洁行动口令 */
  message: string;
  /** 当前被要求操作的高亮控件/按键目标 */
  highlightTarget: GuideHighlightTarget | null;
  /** 特殊跨街晾衣绳引导类型（'cross'=长按滑绳，'rope_up'=松手跳床单） */
  wallSpecial?: 'cross' | 'rope_up' | null;
  /** 长按滑绳当前填充进度 (0..1) */
  holdProgress?: number;
}

export interface GameConfig {
  background: string;
  baseSpeed: number;
  maxWallBoostSpeed: number;
  lateralSpeed: number;
  hatePerFish: number;
  escapeScore?: number;
  escapeDistance: number;
  stunDuration: number;
  vendorBaseSpeed: number;
  vendorCatchRadius: number;
  /** 嘴里食物满格引起民愤时，主动冲出攻击的商贩吸引半径（米） */
  outrageAggroRadius?: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  /** 当前游玩模式：stage=十关闯关模式，endless=无限加速偷鱼模式 */
  mode: GameMode;
  /** 当前关卡编号（闯关 1..10；无限模式为 0） */
  level: number;
  /** 当前关卡名称 */
  levelName: string;
  /** 闯关需要送进鱼篮的鱼数。无限模式为 0。 */
  targetFish: number;
  /** 已送回与仍携带的净鱼数，结算时入账。 */
  levelFishEaten: number;
  /** 本局一趟多鱼连送暂存的额外猫舍赏金鱼数（终局结算时入账；闯关中途退出随本局鲜鱼一并丢失）。 */
  pendingBonusFish: number;
  bankedFish: number;
  carriedFish: number;
  /** 仅在成功存鱼的当次通知发送，起点为从左上角起算的视口比例。 */
  bankDelivery: { total: number; count: number; originX: number; originY: number } | null;
  /** 本关限时（秒）；0 表示不限时 */
  timeLimitSec: number;
  /** 本关剩余时间（秒） */
  timeRemaining: number;
  /** 本关已耗时（毫秒，不含开局 3-2-1 倒计时） */
  elapsedMs: number;
  /** 本关过关用时（毫秒，仅 levelclear 时有值） */
  clearTimeMs: number;
  /** 本关历史最快用时（毫秒，0 表示尚无记录） */
  bestLevelTimeMs: number;
  /** 本次过关是否刷新本关最快通关纪录 */
  isNewTimeRecord: boolean;
  /** 无限模式当前地面速度倍率（1.00 起随时间持续攀升；闯关模式为 1） */
  speedMultiplier: number;
  /** 无限模式本局达到的最高地面速度倍率 */
  peakSpeedMultiplier: number;
  /** 无限模式历史单局最多偷鱼条数 */
  endlessBestFish: number;
  /** 无限模式历史单局最长坚持时间（毫秒） */
  endlessBestTimeMs: number;
  /** 本次无限模式结算是否刷新历史最高鱼数纪录 */
  isNewEndlessRecord: boolean;
  /** 开局 3-2-1 倒计时展示值：3 / 2 / 1 / 0('开偷！') / -1(已结束) */
  startCountdown: number;
  /** 是否进入最后 10 秒倒计时预警 */
  inFinalTenSeconds: boolean;
  /** 仅用于展示当前是否鱼数已够、正等待甩掉最后商贩仇恨 */
  waitingClearHate: boolean;
  /** 当前关卡是否为第 10 关终章结局视频关 */
  hasEndingVideo: boolean;
  /** 第 10 关终章「走进白光猫洞」3D 过场动画是否正在演出 */
  inFinaleCutscene: boolean;
  /** 第 10 关走进白光猫洞过渡到全屏视频的纯白柔光透明度 (0..1) */
  finaleWhiteFade: number;
  /** 本关是否为第一关实操引导关 */
  isTutorialLevel: boolean;
  /** 历史最高已通关关数 */
  highestLevelCleared: number;
  /** 历史单关最多偷鱼条数 */
  bestFish: number;
  distance: number;
  /** 本关已叼走鱼的次数（含嘴里正叼着的） */
  fishStolen: number;
  carryingFish: boolean;
  mouthItem: import('./run-loot').MouthItem | null;
  breadCount: number;
  lootCount: number;
  /** 当前嘴里食物槽是否已满 */
  mouthFull: boolean;
  /** 满嘴引发民愤状态是否生效中（未上墙免疫且嘴里已满） */
  outrageActive: boolean;
  /** 民愤商贩吸引仇恨的有效半径（米） */
  outrageRadius: number;
  /** 当前嘴里叼着的是否为双倍大金鱼 */
  carryingGoldenFish: boolean;
  hate: number;
  chasingCount: number;
  escapeProgress: number; // 0..1 when being chased
  escapedCount: number;
  onWall: boolean;
  wallSide: WallSide;
  electrifiedWallSide: WallSide;
  electrocuted: boolean;
  wallBoost: boolean;
  wallCombo: number;
  lightningLevel: number; // 0..1 速度越快越白越像闪电
  expectedWallKey: DirectionKey | 'up' | 'down' | 'any';
  stunned: boolean;
  stunRemaining: number;
  caught: boolean;
  caughtKind?: CaughtKind;
  caughtReason: string;
  speed: number;
  /** 0..1 危险程度（追兵逼近 / 被路人推向画面下缘 / 末10秒），驱动屏幕红色暗角 */
  dangerLevel: number;
  /** 当前展示或出战的猫咪 ID */
  catId: CatId;
  /** 当前可用鲜鱼余额（兑换新猫消耗） */
  fishBalance: number;
  /** 历史累计偷到的鲜鱼总数（只增不减，用于累计偷鱼榜） */
  totalFishEarned: number;
  /** 第一关交互式实操引导状态 */
  guide: GuidePromptState;
  /** 第 3 关起猫薄荷狂奔剩余秒数 */
  catnipRemaining?: number;
  /** 猫薄荷结束后迷糊降速剩余秒数 */
  catnipGroggyRemaining?: number;
  /** 本局处于激活的跨街晾衣绳横穿中 */
  ropeCrossing?: boolean;
  /** 本局在场的预警红圈数量 */
  activeNetWarnings?: number;
  /** 本局当前猫咪嘴里最大偷窃容量 */
  stealCapacity?: number;
  /** 本局累计额外赏金鱼数（结算清零 pendingBonusFish 前锁定保留） */
  runBonusFish?: number;
  /** 本局过关星级（1..3，未过关时为 0） */
  clearStars?: number;
  /** 本局累计丢鱼次数（掉鱼或金鱼各计 1 次，面包挡刀不算） */
  fishLostCount?: number;
  /** 本关 ★2 允许丢鱼上限 */
  starMaxFishLost?: number;
  /** 本关 ★3 限时剩余时间下限（秒） */
  starMinRemainingSec?: number;
  /** 本关 ★3 Boss 用时上限（秒） */
  starMaxClearTimeSec?: number;
  /** 是否第 1 关教学关通关即 3★ */
  starTutorialAutoThree?: boolean;
  /** 结算三条判定明细：[通关, 丢鱼达标, 时间达标] */
  clearStarCriteria?: [boolean, boolean, boolean];
  /** 锁定结算瞬间剩余秒数（供结算对比差距） */
  clearTimeRemainingSec?: number;
  /** 第 10 关/无限事件鱼市总管状态 */
  isBossLevel?: boolean;
  bossActive?: boolean;
  bossState?: BossPhaseState;
  bossAttack?: BossAttackState;
  bossHp?: number;
  bossMaxHp?: number;
  bossHits?: number;
  /** 第 10 关开场生气跺脚特写是否正在播放 */
  bossIntroActive?: boolean;
  /** 无限模式 40s 总管登场三连镜头震动预警是否激活 */
  endlessBossQuakeActive?: boolean;
  /** 无限模式当前事件解锁阶段（0..4） */
  endlessEventStage?: 0 | 1 | 2 | 3 | 4;
  /** 本局唯一递增序号（用于激励视频双倍领鱼/复活幂等键） */
  runId?: number;
  /** 本局是否已使用过激励视频复活 */
  revivedThisRun?: boolean;
  /** 本局翻车后是否允许发起激励视频复活 */
  canRevive?: boolean;
  /** 当前已激活的能力卡 / 猫王秘籍列表及叠层 */
  activeCards?: import('./roguelike-cards').RoguelikeCardId[];
  cardStacks?: Partial<Record<import('./roguelike-cards').RoguelikeCardId, number>>;
  /** 无尽 / 每日肉鸽局内形态进化档位 (0 / 1 / 2) */
  evolutionTier?: 0 | 1 | 2;
  /** 不占嘴容量的永久/卡牌护盾层数（芋圆天生1层 + 双层护身包） */
  armorShieldCount?: number;
  /** 本次上墙拥有的飞檐横栏/电击免伤护身次数 */
  wallGraceShieldCount?: number;
  /** 是否处于每日菜市场特供模式 */
  isDailySpecial?: boolean;
  dailyDateKey?: string;
  dailyThemeName?: string;
  /** Outrage Fever 街巷传说爆发高潮演出激活态 */
  outrageFeverActive?: boolean;
  /** 供《菜市场通缉令》分享卡判定的当局高光埋点 */
  goldenFishStolen?: number;
  netCounters?: number;
  produceHits?: number;
  catnipKnocks?: number;
  outrageCount?: number;
  shockSurvivedCount?: number;
  shockedThisRun?: boolean;
  bestSingleHaul?: number;
  /** 本局基础得分外的猫舍额外赏金（供 UI 展示与奖励翻倍参考） */
  easyParkourActive?: boolean;
  /** 「护鱼金牌」剩余免丢鱼次数 */
  fishImmunityCharges?: number;
  /** 「带电闪电墙」剩余带电冲刺次数 */
  electricWallCharges?: number;
  /** 当前是否正处于「带电闪电墙」3 秒闪电左右加速态 */
  electricWallDashActive?: boolean;
  /** 「带电闪电墙」当前加速剩余秒数（0..3.0） */
  electricWallDashRemainingSec?: number;
  /** 普通/教学墙头是否已按完前序所有拍点、到达末拍准备下墙存鱼/扣血 */
  wallReadyToBank?: boolean;
  /** 普通墙头本趟是否已经漏过前面拍点（此时下墙仅能保鱼，无法存鱼） */
  wallMissedNotes?: boolean;
}

export interface ToastNotice {
  id: number;
  text: string;
  tone: 'score' | 'warn' | 'danger' | 'boost';
  /** 系统级反馈（如静音/语言/Clean View 开关/按键提醒），在机制胶囊激活时不随游戏旁白一同隐藏 */
  system?: boolean;
  /** 局内关键安全/预警吐司（如墙上漏拍保鱼、撞栏、Boss 冲击波提示），即使机制胶囊激活也不应被隐藏 */
  priority?: boolean;
}

export type DamageDirection = 'left' | 'right' | 'top' | 'bottom';

export type AudioVisualCueKind = 'whistle' | 'net';
export type AudioVisualCueSide = 'left' | 'right' | 'rear';

export interface GameProbeSnapshot {
  engine: 'js3d';
  locale?: 'zh' | 'en';
  ready: boolean;
  frameCount: number;
  viewport: {
    width: number;
    height: number;
    dpr: number;
  };
  camera: {
    position: [number, number, number];
    target: [number, number, number];
    fov: number;
    aspect: number;
  };
  game: {
    phase: GamePhase;
    mode: GameMode;
    level: number;
    levelName: string;
    targetFish: number;
    levelFishEaten: number;
    pendingBonusFish: number;
    bankedFish: number;
    carriedFish: number;
    timeLimitSec: number;
    timeRemaining: number;
    elapsedMs: number;
    speedMultiplier: number;
    peakSpeedMultiplier: number;
    startCountdown: number;
    inFinalTenSeconds: boolean;
    waitingClearHate: boolean;
    isTutorialLevel: boolean;
    distance: number;
    fishStolen: number;
    carryingFish: boolean;
    mouthItem: import('./run-loot').MouthItem | null;
    mouthMeshVisible?: 'fish' | 'gold' | 'bread' | 'none';
    breadCount: number;
    lootCount: number;
    stealCapacity: number;
    mouthFull: boolean;
    outrageActive: boolean;
    outrageRadius: number;
    wallImmune: boolean;
    outrageChaserCount: number;
    chaserVisualStats?: {
      totalChasers: number;
      visibleViews: number;
      glbViews: number;
      nonGlbViews: number;
      hiddenMeshViews: number;
    };
    carryingGoldenFish: boolean;
    tableLeaping: boolean;
    /** 第 10 关开场鱼市总管怒吼跺脚特写是否正在播放 */
    bossIntroActive?: boolean;
    /** 物理弹簧地面震动当前垂直位移（m） */
    quakeY?: number;
    /** 本趟已在地面上桌的总次数 */
    tableHopCount?: number;
    spilledStalls: number;
    wrongStallsHit: number;
    hate: number;
    chasingCount: number;
    escapedCount: number;
    onWall: boolean;
    wallSide: WallSide;
    electrifiedWallSide: WallSide;
    electrocuted: boolean;
    wallBoost: boolean;
    wallCombo: number;
    wallTapRate: number;
    snakeMorph: number;
    lightningLevel: number;
    stunned: boolean;
    caught: boolean;
    speed: number;
    catX: number;
    catY: number;
    catZ: number;
    /** 四大关卡新机制调试与 E2E 黑盒探针字段 */
    catnipRemaining?: number;
    catnipGroggyRemaining?: number;
    catnipPickups?: number;
    catnipKnocks?: number;
    ropeCrossing?: boolean;
    activeCards?: import('./roguelike-cards').RoguelikeCardId[];
    evolutionTier?: 0 | 1 | 2;
    armorShieldCount?: number;
    wallGraceShieldCount?: number;
    fishImmunityCharges?: number;
    electricWallCharges?: number;
    electricWallDashActive?: boolean;
    electricWallDashRemainingSec?: number;
    isDailySpecial?: boolean;
    dailyDateKey?: string;
    outrageFeverActive?: boolean;
    easyParkourActive?: boolean;
    ropeCrossCount?: number;
    hasClotheslineThisWall?: boolean;
    wallQueueSize?: number;
    stallQueueSize?: number;
    activeStallCount?: number;
    stallReplenishedCount?: number;
    upcomingStallKinds?: StallKind[];
    upcomingStalls?: Array<{
      kind: StallKind;
      side: 'left' | 'right';
      z: number;
      intact: boolean;
      isGoldenFish?: boolean;
    }>;
    upcomingPatrols?: Array<{
      x: number;
      z: number;
    }>;
    wallCruiseSpeed?: number;
    wallObstacles?: Array<{
      tick: number;
      z: number;
      locked: boolean;
      cleared: boolean;
      hit: boolean;
    }>;
    activeNetWarnings?: number;
    activeLandedNets?: number;
    activePursuers?: Array<{
      x: number;
      z: number;
      mode: string;
    }>;
    upcomingNets?: Array<{
      x: number;
      z: number;
      rx: number;
      rz: number;
      state: 'windup' | 'landed';
    }>;
    upcomingCatnips?: Array<{
      x: number;
      z: number;
    }>;
    bossChargeLaneX?: number;
    netCounters?: number;
    netHits?: number;
    isBossLevel?: boolean;
    bossActive?: boolean;
    bossState?: BossPhaseState;
    bossAttack?: BossAttackState;
    bossHp?: number;
    bossMaxHp?: number;
    bossHits?: number;
    bossStaggers?: number;
    bossSplashPlayed?: boolean;
    bossDistToCat?: number;
    bossRightArmX?: number;
    bossX?: number;
    bossZ?: number;
    quakePitch?: number;
    endlessBossQuakeActive?: boolean;
    endlessBossQuakeStomps?: number;
    endlessEventStage?: 0 | 1 | 2 | 3 | 4;
  };
  guide: GuidePromptState;
  audio: {
    unlocked: boolean;
    contextState: string;
    muted: boolean;
    musicLoaded: boolean;
    chaseLoaded: boolean;
    musicPlaying: boolean;
    musicMood: 'off' | 'title' | 'indoor' | 'outdoor';
    chaseLevel: number;
    musicError: string;
    lightningHum: number;
    sfxCounts: Record<string, number>;
  };
  motion?: {
    squash: number;
    bodyPitch: number;
    trauma: number;
    blinking: boolean;
    chomping: boolean;
    catchZoom: number;
    particles: number;
    floatingScore: boolean;
    dangerLevel: number;
    reducedMotion: boolean;
  };
  render?: {
    calls: number;
    triangles: number;
    geometries: number;
    textures: number;
    programs: number;
    /** 画布实际像素比与绘制缓冲尺寸（高清渲染验收用） */
    pixelRatio: number;
    deviceDpr: number;
    bufferWidth: number;
    bufferHeight: number;
    targetRatio: number;
    floorRatio: number;
    adaptiveScale: number;
    avgFrameMs: number;
    downgradeLocked: boolean;
    maxAnisotropy: number;
  };
  loading?: {
    visible: boolean;
    progress: number;
    stage: string;
    failed: boolean;
  };
  roster?: {
    activeCatId: CatId;
    selectedCatId: CatId;
    fishBalance: number;
    totalFishEarned: number;
    currentLevel: number;
    highestLevelCleared: number;
    endlessBestFish: number;
    endlessBestTimeMs: number;
    unlockedCats: CatId[];
    shopVisible: boolean;
    shopListedCats: CatId[];
    leaderboardVisible: boolean;
    lastSyncSource: string;
  };
}
