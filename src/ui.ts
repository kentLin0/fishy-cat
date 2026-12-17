import endingVideoUrl from './assets/video/ending-family.mp4?url';
import type { UiStageHandle } from './display/ui-stage';
import {
  clientPointToContainerCss,
  logicalRectToCss,
  rectsIntersect,
  type ExclusionRect,
  type SafeAreaManager,
} from './display/safe-area';
import type { ActiveInputDevice, GameInput } from './input/input-layer';
import type { InputPlatform } from './input/input-platform';
import { normalizeKeyboardCode } from './input/input-primitives';
import { getCatDefinition, DEFAULT_CAT_ID, isCatId, SHOP_CAT_LIST, type CatId } from './cats';
import { formatDurationMs, getLocale, L, toggleLocale } from './i18n';
import { getLevelConfig, TOTAL_LEVELS } from './levels';
import { resolveDailySpecialConfig, type DailySpecialConfig } from './daily-special';
import type { RunLaunchOptions } from './game';
import type { GameLeaderboardService, LeaderboardTab } from './leaderboard-service';
import type { AuthState, PlatformLoginCopy } from './platform-bridge/contracts';
import type { PlayerProgressState, RedeemResult, UpgradeTalentResult } from './progression';
import {
  getRoguelikeCardSpec,
  ROGUELIKE_CARDS,
  type CardPoolContext,
  type RoguelikeCardId,
  type RoguelikeCardSpec,
} from './roguelike-cards';
import { resolveStageMechanics } from './stage-mechanics';
import { createDefaultTalentLevels, type ShopTalentId } from './shop-talents';
import { ACHIEVEMENTS, getAchievementMeta, type AchievementId } from './achievements';
import {
  assignKeyBindingWithSwap,
  DEFAULT_KEY_BINDINGS,
  formatKeyCodeLabel,
  loadGameSettings,
  resolveEasyParkourMode,
  saveGameSettings,
  type AccessibilityAndAudioSettings,
  type KeyBindingMap,
  type RemappableAction,
  type TouchControlsMode,
} from './settings';
import type {
  AudioVisualCueKind,
  AudioVisualCueSide,
  DamageDirection,
  GameMode,
  GamePhase,
  HudSnapshot,
  ToastNotice,
} from './types';
import { GuideOverlay } from './ui/guide-overlay';
import { HomeLevelCarousel } from './ui/level-select';
import { HomeModeSelector } from './ui/mode-select';
import type { CatShopOverlay } from './ui/cat-shop';
import type { LeaderboardOverlay } from './ui/leaderboard-panel';
import type { AchievementsOverlay } from './ui/achievements-panel';
import type { WantedPosterOverlay, WantedPosterInput } from './ui/wanted-poster';
import { FamilyNestController } from './ui/family-nest-widget';
import type { PregameBlindboxOverlay } from './ui/pregame-blindbox';
import type { RoguelikeDraftOverlay } from './ui/roguelike-draft-modal';
import type { DailySpecialOverlay } from './ui/daily-special-modal';
import { retryBrokenImages } from './ui/asset-preloader';
import { ACHIEVEMENT_COIN_ART, CAT_AVATAR_ART, HOME_UI_ART, RANK_UI_ART, VIRAL_UI_ART } from './ui/home-art';
import {
  globeIconSvg,
  guideSwapSvg,
  HUD_ICONS,
  hudArrowHtml,
  hudCueArrowSvg,
  hudIconHtml,
  timerUrgentRaysSvg,
  uiGlyphSvg,
} from './ui/hud-art';
import {
  celebrationStarSvg,
  STALL_ART,
  stallAwningSvg,
  stallCircleIconSvg,
  stallIconCircleButtonHtml,
  subtitleSproutSvg,
  woodGreenImageButtonHtml,
} from './ui/stall-modal';

type GamepadNavAction = 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back';

type BlindboxCancelFallback =
  | 'none'
  | 'reopen_daily'
  | 'restore_clear'
  | 'restore_over'
  | 'restore_ending'
  | 'reopen_pause'
  | 'resume_playing';

function isElementVisibleForFocus(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.closest('.hidden')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** 生成右上角破框 3D 软黏土分享通缉令动态徽章按钮 */
function renderWantedShareBadgeHtml(qa: string, labelRole: string, labelText: string): string {
  const aria = L('分享菜市场通缉令海报', 'Share Market Wanted Poster');
  return `
    <button type="button" class="btn-wanted-trigger" data-qa="${qa}" aria-label="${aria}" title="${aria}">
      <span class="wanted-share-pulse" aria-hidden="true"></span>
      <span class="wanted-share-core" aria-hidden="true">
        <img class="wanted-share-icon-img" data-src="${VIRAL_UI_ART.btnShareWanted}" alt="" draggable="false" decoding="async" />
        <span class="wanted-share-sheen-clip">
          <span class="wanted-share-sheen"></span>
        </span>
      </span>
      <svg class="wanted-share-sparkles" viewBox="0 0 100 100" aria-hidden="true">
        <path class="ws-spark ws-spark-a" d="M82 8 L85 17 L94 20 L85 23 L82 32 L79 23 L70 20 L79 17 Z" fill="#ffe77a" stroke="#b95a12" stroke-width="2.2" stroke-linejoin="round"/>
        <path class="ws-spark ws-spark-b" d="M16 14 L18 20 L24 22 L18 24 L16 30 L14 24 L8 22 L14 20 Z" fill="#fff3b0" stroke="#b95a12" stroke-width="2" stroke-linejoin="round"/>
      </svg>
      <span class="wanted-share-pill" data-role="${labelRole}">${labelText}</span>
    </button>
  `;
}

function collectFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = container.querySelectorAll<HTMLElement>(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  const out: HTMLElement[] = [];
  nodes.forEach((node) => {
    if (isElementVisibleForFocus(node)) out.push(node);
  });
  return out;
}

export interface UiHandlers {
  onStart: (level?: number, opts?: RunLaunchOptions) => void;
  onStartEndless: (opts?: RunLaunchOptions) => void;
  onUpgradeTalent?: (talentId: ShopTalentId) => UpgradeTalentResult;
  onSpendFish?: (amount: number) => boolean;
  onWatchBlindboxAd?: () => Promise<boolean>;
  onPickRoguelikeCard?: (cardId: RoguelikeCardId) => void;
  onPreviewLevel?: (level: number) => void;
  onSetBackdropDaylight?: (forceDaylight: boolean) => void;
  onRestart: (opts?: RunLaunchOptions) => void;
  onNextLevel: (opts?: RunLaunchOptions) => void;
  onReturnTitle: () => void;
  onReload?: () => void;
  /** 切换静音，返回切换后的静音状态 */
  onToggleSound?: () => boolean;
  /** 显式设置全局静音状态 */
  onSetSoundMuted?: (muted: boolean) => void;
  /** 预加载指定猫咪 3D 模型 */
  onPreloadCat?: (catId: CatId) => void;
  /** 确保指定猫咪 3D 模型加载就绪（或安全超时返回） */
  onEnsureCatReady?: (catId: CatId) => Promise<boolean>;
  onSelectCat?: (catId: CatId) => boolean;
  onRedeemCat?: (catId: CatId) => RedeemResult;
  onEndingVideoState?: (playing: boolean) => void;
  /** 局内点击右上角「退出」或恢复游玩时切换用户暂停态 */
  onUserPauseChange?: (paused: boolean) => void;
  /** 局内点击右上角「?」问号按钮手动回看当前关卡规则演示 */
  onOpenRuleDemo?: () => void;
  /** 局内点击「确认退出」时触发（先结算当前局鱼数/无限纪录，再返回封面） */
  onConfirmExitRun?: () => void;
  /** 音量或无障碍设置变化时实时应用 */
  onSettingsChange?: (settings: AccessibilityAndAudioSettings) => void;
  /** 结算逐颗弹星音效回调 */
  onPlayStarPop?: (starIndex: 1 | 2 | 3) => void;
  /** 局内失星轻提示音效回调 */
  onPlayStarLost?: () => void;
  /** 结算奖励滚动计数音效回调 */
  onPlayRewardTick?: (progress01: number) => void;
  /** 界面交互轻敲音效回调 */
  onUiTap?: () => void;
  /** 优先拉起平台原生榜单（233DS / TapTap）；返回 false 时回退自绘木榜 */
  onOpenNativeLeaderboard?: (tab: LeaderboardTab, level: number) => Promise<boolean>;
  /** 233 端外点击登录按钮拉起平台登录 */
  onRequestPlatformLogin?: () => Promise<void>;
  /** 结算观看激励视频双倍领鲜鱼 */
  onWatchDoubleFishAd?: (runId: number, baseFish: number) => Promise<boolean>;
  /** 翻车观看激励视频原地复活 */
  onWatchReviveAd?: (runId: number) => Promise<boolean>;
  /** 猫舍观看激励视频领 +10 鲜鱼 */
  onWatchShopFishAd?: () => Promise<boolean>;
  /** 打开盲盒或切态前清理局内残留 3D 飘字 */
  onClearTransientPopups?: () => void;
}

/** 开放猫舍兑换与切换角色。 */
export const CAT_SHOP_ENABLED = true;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

const SEEN_AFFORDABLE_SHOP_CATS_KEY = 'fishy_hajimi_seen_shop_cats_v1';

function loadSeenAffordableShopCats(): Set<CatId> {
  const seen = new Set<CatId>();
  try {
    const raw = window.localStorage.getItem(SEEN_AFFORDABLE_SHOP_CATS_KEY);
    if (!raw) return seen;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (isCatId(item)) seen.add(item);
      }
    }
  } catch {
    /* 无痕或受限环境忽略本地读取错误 */
  }
  return seen;
}

function saveSeenAffordableShopCats(seen: ReadonlySet<CatId>): void {
  try {
    window.localStorage.setItem(SEEN_AFFORDABLE_SHOP_CATS_KEY, JSON.stringify([...seen]));
  } catch {
    /* 无痕或受限环境忽略本地写入错误 */
  }
}

function formatClockSeconds(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export class GameUiController {
  private readonly container: HTMLElement;
  private readonly uiStage: UiStageHandle;
  private readonly safeArea: SafeAreaManager;
  private readonly platform: InputPlatform;
  private readonly input: GameInput;
  private readonly unsubInputDevice: () => void;
  private readonly hudLayer: HTMLDivElement;
  private readonly panelLayer: HTMLDivElement;
  private readonly modalLayer: HTMLDivElement;
  private readonly toastLayer: HTMLDivElement;
  private readonly handlers: UiHandlers;

  // ── 顶部 HUD（关卡/无限模式 + 鱼数进度 + 限时/倍速胶囊 + 右上角退出按钮 + 商贩仇恨） ──
  private readonly hudBar: HTMLDivElement;
  private readonly hudStatsCard: HTMLDivElement;
  private readonly hudTimerPill: HTMLDivElement;
  private readonly hudTimerIcon: HTMLSpanElement;
  private readonly hudTimerVal: HTMLSpanElement;
  private readonly hudBossBar: HTMLDivElement;
  private readonly hudBossLabel: HTMLSpanElement;
  private readonly hudBossFill: HTMLDivElement;
  private readonly hudBossVal: HTMLSpanElement;
  private readonly hudStarTrack: HTMLDivElement;
  private readonly hudStarChips: [HTMLSpanElement, HTMLSpanElement, HTMLSpanElement];
  private readonly hudMechanicPill: HTMLDivElement;
  private lastBossHpDisplayed = -1;
  private bossHitFlashTimer: number | null = null;
  private readonly hudTopActions: HTMLDivElement;
  private readonly hudHelpBtn: HTMLButtonElement;
  private readonly hudExitBtn: HTMLButtonElement;
  private readonly hudAggroCard: HTMLDivElement;
  private readonly hudLevelBadge: HTMLSpanElement;
  private readonly hudFishLabel: HTMLSpanElement;
  private readonly fishProgressVal: HTMLSpanElement;
  private readonly bankNotice: HTMLSpanElement;
  private readonly fishGoalDots: HTMLDivElement;
  private readonly hudBuffStrip: HTMLDivElement;

  private readonly hateVal: HTMLSpanElement;
  private readonly hateFill: HTMLDivElement;
  private readonly carryPill: HTMLDivElement;
  private readonly chaseBox: HTMLDivElement;
  private readonly chaseText: HTMLSpanElement;
  private readonly escapeFill: HTMLDivElement;

  private readonly controlsHint: HTMLDivElement;
  private readonly electricWallDropBar: HTMLDivElement;
  private readonly electricWallDropBtn: HTMLButtonElement;
  private readonly electricWallDropLabel: HTMLSpanElement;
  private readonly electricWallDropKeycap: HTMLSpanElement;
  private readonly electricWallDropTimerEl: HTMLSpanElement;
  private lastElectricWallDropPressMs = -1000;
  private readonly startCountdownLayer: HTMLDivElement;
  private readonly startCountdownNum: HTMLDivElement;
  private readonly startCountdownGoal: HTMLDivElement;
  private readonly finalTenLayer: HTMLDivElement;
  private readonly finalTenNum: HTMLSpanElement;

  private readonly guideOverlay: GuideOverlay;

  // ── 活封面 & 弹窗子模块 ──
  private readonly titleModal: HTMLDivElement;
  private readonly homeFishBadge: HTMLDivElement;
  private readonly homePlayerPill: HTMLDivElement;
  private readonly homePlayerAvatarEl: HTMLImageElement;
  private readonly homePlayerNameEl: HTMLSpanElement;
  private readonly homeLoginBtn: HTMLButtonElement;
  private readonly homeLoginLabelEl: HTMLSpanElement;
  private readonly homeCornerActions: HTMLDivElement;
  private readonly homeMuteBadge: HTMLSpanElement;
  private readonly homeShopBtn: HTMLButtonElement;
  private readonly titleLogoSvg: SVGSVGElement;
  private readonly titleStartBtn: HTMLButtonElement;
  private readonly titleStartBg: HTMLImageElement;
  private readonly titleStartSpinner: HTMLSpanElement;
  private readonly titleStartLabel: HTMLSpanElement;
  private readonly titleWalletLabel: HTMLSpanElement;
  private readonly homeStageLoadingOverlay: HTMLDivElement;
  private readonly homeStageLoadingText: HTMLSpanElement;
  private homeCatLaunchPending = false;

  private readonly modeSelector: HomeModeSelector;
  private readonly stageWrap: HTMLDivElement;
  private readonly backToModesBtn: HTMLButtonElement;
  private readonly levelCarousel: HomeLevelCarousel;
  private readonly leaderboardService: GameLeaderboardService;
  private catShop: CatShopOverlay | null = null;
  private leaderboard: LeaderboardOverlay | null = null;
  private achievementsPanel: AchievementsOverlay | null = null;
  private wantedPoster: WantedPosterOverlay | null = null;
  private readonly familyNest: FamilyNestController;
  private pregameBlindbox: PregameBlindboxOverlay | null = null;
  private roguelikeDraft: RoguelikeDraftOverlay | null = null;
  private dailySpecialModal: DailySpecialOverlay | null = null;
  private catShopPromise: Promise<CatShopOverlay | null> | null = null;
  private leaderboardPromise: Promise<LeaderboardOverlay | null> | null = null;
  private achievementsPromise: Promise<AchievementsOverlay | null> | null = null;
  private wantedPosterPromise: Promise<WantedPosterOverlay | null> | null = null;
  private pregameBlindboxPromise: Promise<PregameBlindboxOverlay | null> | null = null;
  private roguelikeDraftPromise: Promise<RoguelikeDraftOverlay | null> | null = null;
  private dailySpecialPromise: Promise<DailySpecialOverlay | null> | null = null;
  private unlockedAchievementIds: string[] = [];
  private modalOpenSeq = 0;
  private disposed = false;
  private pendingBlindboxTarget:
    | {
        kind: 'stage';
        level?: number;
        viaNextLevel?: boolean;
        viaRestart?: boolean;
        cancelFallback?: BlindboxCancelFallback;
      }
    | {
        kind: 'endless';
        daily?: DailySpecialConfig;
        viaRestart?: boolean;
        cancelFallback?: BlindboxCancelFallback;
      }
    | {
        kind: 'daily';
        daily: DailySpecialConfig;
        viaRestart?: boolean;
        cancelFallback?: BlindboxCancelFallback;
      }
    | null = null;
  private activeDailySpecial: DailySpecialConfig | null = null;
  private pendingDailyCancelFallback: 'none' | 'restore_ending' = 'none';
  private lastPlayingRunId = -1;
  private homeView: 'mode' | 'stage' = 'mode';
  private homeViewRequest = 0;

  // ── 普通关卡过关弹窗（第 1~9 关，四幕舞台表演 + 唯一重点主按钮「下一关」） ──
  private readonly clearModal: HTMLDivElement;
  private readonly clearCard: HTMLDivElement;
  private readonly clearTitle: HTMLHeadingElement;
  private readonly clearSubtitle: HTMLSpanElement;
  private readonly clearStarEls: HTMLElement[];
  private readonly clearCriteriaBox: HTMLDivElement;
  private readonly clearRewardStage: HTMLDivElement;
  private readonly clearRewardVal: HTMLElement;
  private readonly clearRewardBonusTag: HTMLSpanElement;
  private readonly clearTimeLine: HTMLDivElement;
  private readonly clearTimeVal: HTMLElement;
  private readonly clearRecordTag: HTMLSpanElement;
  private readonly clearActionsRow: HTMLDivElement;
  private readonly clearNextBtn: HTMLButtonElement;
  private readonly clearNextBtnText: HTMLSpanElement;
  private readonly clearAdDoubleBtn: HTMLButtonElement;
  private readonly clearWantedBtn: HTMLButtonElement;
  private readonly clearReplayBtn: HTMLButtonElement;
  private readonly clearBackBtn: HTMLButtonElement;
  private clearAnimDone = false;
  private clearAnimTimers: number[] = [];
  private clearRewardRaf = 0;
  private clearTargetRewardFish = 0;
  private clearTargetStars = 1;
  private clearStarCriteria: [boolean, boolean, boolean] = [true, false, false];
  private clearCanAdvanceNext = true;

  // ── 第 10 关终章全屏纯净结局视频 + 暖白转场幕布 + 播完/跳过单焦点结算框 ──
  private readonly endingModal: HTMLDivElement;
  private readonly endingCard: HTMLDivElement;
  private readonly endingVideo: HTMLVideoElement;
  private readonly endingPlayOverlay: HTMLButtonElement;
  private readonly endingSkipBtn: HTMLButtonElement;
  private readonly endingChoiceBackdrop: HTMLDivElement;
  private readonly endingStarEls: HTMLElement[];
  private readonly endingCriteriaBox: HTMLDivElement;
  private readonly endingStatsRow: HTMLDivElement;
  private readonly endingEndlessBtn: HTMLButtonElement;
  private readonly endingAdDoubleBtn: HTMLButtonElement;
  private readonly endingWantedBtn: HTMLButtonElement;
  private readonly finaleWhiteVeil: HTMLDivElement;
  private endingAnimTimers: number[] = [];
  private endingStarCriteria: [boolean, boolean, boolean] = [true, false, false];

  // ── 翻车 / 超时 / 无限模式结算弹窗（极简单重点主按钮） ──
  private readonly overModal: HTMLDivElement;
  private readonly overCard: HTMLDivElement;
  private readonly overTitle: HTMLHeadingElement;
  private readonly overReason: HTMLDivElement;
  private readonly overRecordTag: HTMLSpanElement;
  private readonly overProgressBox: HTMLDivElement;
  private readonly overProgressText: HTMLSpanElement;
  private readonly overProgressFill: HTMLDivElement;
  private readonly overEndlessBox: HTMLDivElement;
  private readonly overEndlessVal: HTMLElement;
  private readonly overEndlessMeta: HTMLSpanElement;
  private readonly overBackBtn: HTMLButtonElement;
  private readonly overRestartBtn: HTMLButtonElement;
  private readonly overRestartBtnText: HTMLSpanElement;
  private readonly overAdReviveBtn: HTMLButtonElement;
  private readonly overAdDoubleBtn: HTMLButtonElement;
  private readonly overWantedBtn: HTMLButtonElement;
  private overEndlessRaf = 0;

  private readonly contextLostModal: HTMLDivElement;
  private readonly contextLostCard: HTMLDivElement;
  private readonly pauseExitModal: HTMLDivElement;
  private readonly pauseExitCard: HTMLDivElement;
  private readonly pauseExitTitle: HTMLHeadingElement;
  private readonly pauseExitSubtitle: HTMLSpanElement;
  private readonly pauseExitFishLabel: HTMLSpanElement;
  private readonly pauseExitFishVal: HTMLElement;
  private readonly pauseExitFishSub: HTMLSpanElement;
  private readonly pauseExitNotice: HTMLDivElement;
  private readonly pauseExitNoticeIcon: HTMLSpanElement;
  private readonly pauseExitTip: HTMLParagraphElement;
  private readonly pauseExitCancelBtn: HTMLButtonElement;
  private readonly pauseExitCancelLabel: HTMLSpanElement;
  private readonly pauseRestartBtn: HTMLButtonElement;
  private readonly pauseRestartLabel: HTMLSpanElement;
  private readonly pauseExitConfirmBtn: HTMLButtonElement;
  private readonly pauseExitConfirmLabel: HTMLSpanElement;
  private readonly pauseSettingsBtn: HTMLButtonElement;
  private readonly pauseSettingsLabel: HTMLSpanElement;
  private pauseConfirmArmed = false;
  private readonly settingsModal: HTMLDivElement;
  private readonly settingsLangBtn: HTMLButtonElement;
  private readonly settingsLangVal: HTMLSpanElement;
  private readonly settingsTouchModeBtn: HTMLButtonElement;
  private readonly settingsTouchModeVal: HTMLSpanElement;
  private readonly settingsMasterSoundToggle: HTMLInputElement;
  private readonly settingsBgmRange: HTMLInputElement;
  private readonly settingsSfxRange: HTMLInputElement;
  private readonly settingsBgmVal: HTMLSpanElement;
  private readonly settingsSfxVal: HTMLSpanElement;
  private readonly settingsFlashToggle: HTMLInputElement;
  private readonly settingsShakeToggle: HTMLInputElement;
  private readonly settingsOffsetRange: HTMLInputElement;
  private readonly settingsOffsetVal: HTMLSpanElement;
  private readonly settingsRelaxedWallToggle: HTMLInputElement;
  private readonly settingsEasyParkourToggle: HTMLInputElement;
  private readonly settingsZeroHudToggle: HTMLInputElement;
  private readonly settingsDeadzoneRow: HTMLLabelElement;
  private readonly settingsDeadzoneRange: HTMLInputElement;
  private readonly settingsDeadzoneVal: HTMLSpanElement;
  private readonly settingsBindsCard: HTMLDivElement;
  private readonly settingsBindBtns: Record<RemappableAction, HTMLButtonElement>;
  private readonly settingsBindResetBtn: HTMLButtonElement;
  private readonly settingsCloseXBtn: HTMLButtonElement;
  private readonly settingsCloseBtn: HTMLButtonElement;
  private listeningBindAction: RemappableAction | null = null;
  private bindCaptureListener: ((e: KeyboardEvent) => void) | null = null;
  private readonly hitEdgeArcEl: HTMLDivElement;
  private hitEdgeArcTimer: number | null = null;
  private readonly audioCueEl: HTMLDivElement;
  private audioCueTimer: number | null = null;
  private readonly toastEl: HTMLDivElement;
  private readonly achievementToastEl: HTMLDivElement;
  private readonly achievementQueue: AchievementId[] = [];
  private achievementActive = false;
  private achievementTimer: number | null = null;
  private achievementOutTimer: number | null = null;
  private settingsState: AccessibilityAndAudioSettings = loadGameSettings();
  private settingsVisible = false;
  private pauseExitVisible = false;

  private readonly seenAffordableShopCats: Set<CatId> = loadSeenAffordableShopCats();
  private progressState: PlayerProgressState = {
    fishBalance: 0,
    totalFishEarned: 0,
    fishSpent: 0,
    bestFish: 0,
    highestLevelCleared: 0,
    currentLevel: 1,
    levelBestFish: {},
    levelBestTimesMs: {},
    levelBestStars: {},
    bestTotalClearMs: 0,
    endlessBestFish: 0,
    endlessBestTimeMs: 0,
    unlockedCats: [DEFAULT_CAT_ID],
    selectedCat: DEFAULT_CAT_ID,
    talents: createDefaultTalentLevels(),
    familyMemoriesCount: 0,
    dailyBestFish: {},
    lastSyncSource: 'none',
  };

  private toastHideTimer: number | null = null;
  private toastOutTimer: number | null = null;
  private initMuteToastTimer: number | null = null;
  private initialMuteHintDone = false;
  private overRevealTimer: number | null = null;
  private titleLeaveTimer: number | null = null;
  private overReady = false;
  private rewardedAdAvailable = false;
  private adActionBusy = false;
  private authState: AuthState = {
    status: 'anonymous',
    platformMode: 'standalone',
    playable: true,
    playerId: '',
    playerName: '',
  };
  private loginCopy: PlatformLoginCopy = {
    buttonZh: '登录账号',
    buttonEn: 'Sign In',
    requiredZh: '请先登录账号后再开始游戏',
    requiredEn: 'Please sign in first to start playing',
  };
  private readonly doubleClaimedRunIds = new Set<number>();
  private endingVisible = false;
  private endingManualPreview = false;
  private endingChoiceVisible = false;
  private finaleVeilFadeTimer: number | null = null;
  private lastFinaleWhiteFade = -1;
  private soundMuted = false;
  private lastFishEaten = 0;
  private lastDeliveryTotal = 0;
  private readonly fishFlights = new Set<Animation>();
  private lastStartCountdown = -1;
  private lastFinalTenSec = -1;
  private lastDanger = -1;
  private lastSpeedFx = -1;
  private lastHudLevel = 1;
  private lastHudMode: GameMode = 'stage';
  private lastHud: HudSnapshot | null = null;
  private lastFishDotsKey = '';
  private lastHudLevelText = '';
  private lastHudFishLabelText = '';
  private lastFishProgressText = '';
  private lastTimerText = '';
  private lastHateText = '';
  private lastHateWidth = '';
  private lastEscapeWidth = '';
  private lastMechKey = '';
  private lastBossLabelText = '';
  private lastBossFillWidth = '';
  private lastBuffStripKey = '';
  private lastHudStarsKey = '';
  private settingsBgmRow?: HTMLLabelElement;
  private settingsSfxRow?: HTMLLabelElement;
  private hudStar2Lost = false;
  private hudStar3Lost = false;
  private readonly dangerFx: HTMLDivElement;
  private readonly speedFx: HTMLDivElement;
  private currentPhase: GamePhase = 'title';
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastLayoutKey = '';

  constructor(
    container: HTMLElement,
    uiStage: UiStageHandle,
    safeArea: SafeAreaManager,
    platform: InputPlatform,
    input: GameInput,
    leaderboardService: GameLeaderboardService,
    handlers: UiHandlers,
  ) {
    this.container = container;
    this.uiStage = uiStage;
    this.safeArea = safeArea;
    this.platform = platform;
    this.input = input;
    this.settingsState = {
      ...this.settingsState,
      easyParkourMode: resolveEasyParkourMode(this.settingsState, this.platform),
    };
    this.input.setWallSwipeEnabled?.(this.settingsState.easyParkourMode);
    this.hudLayer = uiStage.layer('hud');
    this.panelLayer = uiStage.layer('panel');
    this.modalLayer = uiStage.layer('modal');
    this.toastLayer = uiStage.layer('toast');
    this.leaderboardService = leaderboardService;
    this.handlers = handlers;

    // ── 顶部 HUD（1:1 复刻「柚子集市-HUD卡片设计与切图」01 行程统计 / 02 商贩追击 / 03 速度倍率 / 09 关卡倒计时） ──
    this.hudBar = document.createElement('div');
    this.hudBar.className = 'cat-hud hidden';
    this.hudBar.innerHTML = `
      <div class="hud-card hud-stats" data-role="hud-stats">
        <div class="hud-stats-top">
          <span class="hud-level-pill" data-role="hud-level">Lv.1</span>
          <div class="hud-stat-col hud-stat-fish">
            <div class="hud-col-head">
              ${hudIconHtml('fish', 'hud-ico-sm')}
              <span class="hud-col-title" data-role="hud-fish-title">已送回</span>
            </div>
            <span class="hud-stat-number fish-stat-value" data-role="fish-progress">0/1</span>
          </div>
        </div>
        <div class="hud-stats-bottom">
          <div class="carry-pill hidden" data-role="carry-pill"></div>
          <span class="sr-only" data-role="bank-notice" role="status" aria-live="polite"></span>
          <div class="fish-goal-dots" data-role="fish-goal-dots" aria-hidden="true"></div>
          <div class="hud-buff-strip hidden" data-role="hud-buff-strip" aria-live="off"></div>
        </div>
      </div>

      <div class="hud-timer-pill hidden" data-role="hud-timer" aria-live="off">
        <span class="hud-timer-icon-wrap" aria-hidden="true">
          ${timerUrgentRaysSvg()}
          <span class="hud-timer-icon" data-role="hud-timer-icon">${hudIconHtml('clock', 'hud-ico-timer')}</span>
        </span>
        <span class="hud-timer-val" data-role="hud-timer-val">${formatClockSeconds(getLevelConfig(1).timeLimitSec)}</span>
      </div>
      <div class="hud-boss-bar hidden" data-role="hud-boss-bar" aria-live="polite">
        <div class="hud-boss-head">
          <span class="hud-boss-icon" aria-hidden="true">${hudIconHtml('anger', 'hud-ico-sm')}</span>
          <span class="hud-boss-title" data-role="hud-boss-title">鱼市总管</span>
          <span class="hud-boss-hp-num" data-role="hud-boss-hp">20/20</span>
        </div>
        <div class="hud-boss-track"><div class="hud-boss-fill" data-role="hud-boss-fill"></div></div>
      </div>
      <div class="hud-star-track hidden" data-role="hud-star-track" aria-live="off">
        <span class="hud-star-chip is-pending" data-star-chip="1"></span>
        <span class="hud-star-chip is-alive" data-star-chip="2"></span>
        <span class="hud-star-chip is-alive" data-star-chip="3"></span>
      </div>
      <div class="hud-mechanic-pill hidden" data-role="hud-mechanic-pill" aria-live="polite"></div>

      <div class="hud-top-actions" data-role="hud-top-actions">
        <button type="button" class="hud-help-btn" data-qa="hud-rule-help" aria-label="查看本关规则演示" title="查看本关规则演示">
          <svg class="hud-help-ico" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M10.3 10.4a3.85 3.85 0 0 1 7.5 1.1c0 2.2-3.8 2.6-3.8 5v.6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="14" cy="21.5" r="1.85" fill="currentColor"/>
          </svg>
        </button>
        <button type="button" class="hud-exit-btn" data-qa="hud-exit" aria-label="暂停游戏" title="暂停（Esc）">
          <svg class="hud-exit-ico" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="7.5" y="6" width="4.4" height="16" rx="2.2" fill="currentColor"/>
            <rect x="16.1" y="6" width="4.4" height="16" rx="2.2" fill="currentColor"/>
          </svg>
        </button>
      </div>

      <div class="hud-card hud-aggro" data-role="hud-aggro">
        <div class="aggro-row">
          <span class="aggro-head-left">
            <span class="mini-label mini-icon" aria-hidden="true">${hudIconHtml('anger', 'hud-ico-md')}</span>
            <span class="hud-aggro-title" data-i18n="hud-hate">商贩怒气</span>
          </span>
          <span class="aggro-num" data-role="hate">0%</span>
        </div>
        <div class="bar-track"><div class="bar-fill hate-fill" data-role="hate-fill"></div></div>
        <div class="chase-box hidden" data-role="chase-box">
          <div class="hud-dashed-divider" aria-hidden="true"></div>
          <div class="aggro-row chase-row">
            <span class="hud-escape-title" data-i18n="hud-escape">追兵距离</span>
            <span class="chase-tag" data-role="chase-text"></span>
          </div>
          <div class="bar-track escape-track"><div class="bar-fill escape-fill" data-role="escape-fill"></div></div>
        </div>
      </div>
    `;
    this.hudLayer.append(this.hudBar);

    this.hudStatsCard = this.hudBar.querySelector('[data-role="hud-stats"]')!;
    this.hudTimerPill = this.hudBar.querySelector('[data-role="hud-timer"]')!;
    this.hudTimerIcon = this.hudBar.querySelector('[data-role="hud-timer-icon"]')!;
    this.hudTimerVal = this.hudBar.querySelector('[data-role="hud-timer-val"]')!;
    this.hudBossBar = this.hudBar.querySelector('[data-role="hud-boss-bar"]')!;
    this.hudBossLabel = this.hudBar.querySelector('[data-role="hud-boss-title"]')!;
    this.hudBossFill = this.hudBar.querySelector('[data-role="hud-boss-fill"]')!;
    this.hudBossVal = this.hudBar.querySelector('[data-role="hud-boss-hp"]')!;
    this.hudStarTrack = this.hudBar.querySelector('[data-role="hud-star-track"]')!;
    this.hudStarChips = [
      this.hudStarTrack.querySelector<HTMLSpanElement>('[data-star-chip="1"]')!,
      this.hudStarTrack.querySelector<HTMLSpanElement>('[data-star-chip="2"]')!,
      this.hudStarTrack.querySelector<HTMLSpanElement>('[data-star-chip="3"]')!,
    ];
    this.hudMechanicPill = this.hudBar.querySelector('[data-role="hud-mechanic-pill"]')!;
    this.hudTopActions = this.hudBar.querySelector<HTMLDivElement>('[data-role="hud-top-actions"]')!;
    this.hudHelpBtn = this.hudBar.querySelector<HTMLButtonElement>('[data-qa="hud-rule-help"]')!;
    this.hudExitBtn = this.hudBar.querySelector<HTMLButtonElement>('[data-qa="hud-exit"]')!;
    this.hudAggroCard = this.hudBar.querySelector('[data-role="hud-aggro"]')!;
    this.hudHelpBtn.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
    this.hudHelpBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.hudHelpBtn.blur();
      if (this.currentPhase !== 'playing' || this.lastHud?.inFinaleCutscene || this.pauseExitVisible) return;
      this.handlers.onOpenRuleDemo?.();
    });
    this.hudExitBtn.addEventListener('pointerdown', (event) => {
      event.stopPropagation();
    });
    this.hudExitBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      this.hudExitBtn.blur();
      this.openPauseExitModal();
    });
    this.hudLevelBadge = this.hudBar.querySelector('[data-role="hud-level"]')!;
    this.hudFishLabel = this.hudBar.querySelector('[data-role="hud-fish-title"]')!;
    this.bankNotice = this.hudBar.querySelector('[data-role="bank-notice"]')!;
    this.fishProgressVal = this.hudBar.querySelector('[data-role="fish-progress"]')!;
    this.fishGoalDots = this.hudBar.querySelector('[data-role="fish-goal-dots"]')!;
    this.hudBuffStrip = this.hudBar.querySelector('[data-role="hud-buff-strip"]')!;
    this.hateVal = this.hudBar.querySelector('[data-role="hate"]')!;
    this.hateFill = this.hudBar.querySelector('[data-role="hate-fill"]')!;
    this.carryPill = this.hudBar.querySelector('[data-role="carry-pill"]')!;
    this.chaseBox = this.hudBar.querySelector('[data-role="chase-box"]')!;
    this.chaseText = this.hudBar.querySelector('[data-role="chase-text"]')!;
    this.escapeFill = this.hudBar.querySelector('[data-role="escape-fill"]')!;

    // ── 开局 3-2-1-开偷 倒计时大字（第 2~10 关，不拦截输入） ──
    this.startCountdownLayer = document.createElement('div');
    this.startCountdownLayer.className = 'start-countdown-layer hidden';
    this.startCountdownLayer.innerHTML = `
      <div class="start-countdown-num" data-role="start-cd-num">3</div>
      <div class="start-countdown-goal" data-role="start-cd-goal"></div>
    `;
    this.hudLayer.append(this.startCountdownLayer);
    this.startCountdownNum = this.startCountdownLayer.querySelector('[data-role="start-cd-num"]')!;
    this.startCountdownGoal = this.startCountdownLayer.querySelector('[data-role="start-cd-goal"]')!;

    // ── 最后 10 秒冲刺倒数大字（采用最新立体秒表 + 闪电图标） ──
    this.finalTenLayer = document.createElement('div');
    this.finalTenLayer.className = 'final-ten-layer hidden';
    this.finalTenLayer.innerHTML = `
      <span class="final-ten-label" aria-hidden="true">${hudIconHtml('clock', 'ft-ico')}${hudIconHtml('bolt', 'ft-ico')}</span>
      <span class="final-ten-num" data-role="final-ten-num">10</span>
    `;
    this.hudLayer.append(this.finalTenLayer);
    this.finalTenNum = this.finalTenLayer.querySelector('[data-role="final-ten-num"]')!;

    this.controlsHint = document.createElement('div');
    this.controlsHint.className = 'controls-hint only-pc hidden';
    this.controlsHint.innerHTML = `
      <span class="hint-key-group" data-hint="move"><kbd>← A</kbd><kbd>D →</kbd></span>
      <span class="hint-key-group" data-hint="hop"><kbd>Space</kbd><em>跳摊</em></span>
      <span class="hint-key-group" data-hint="jump"><kbd>W / ↑</kbd><em>上墙</em></span>
    `;
    this.hudLayer.append(this.controlsHint);

    // ── 上墙期间全局唯一固定常驻下墙存鱼按钮（带电冲刺与普通墙头均支持随时点按或按 ↓ / S 安全下墙不眩晕） ──
    this.electricWallDropBar = document.createElement('div');
    this.electricWallDropBar.className = 'electric-wall-drop-bar hidden';
    this.electricWallDropBar.setAttribute('data-role', 'electric-wall-drop-bar');
    this.electricWallDropBar.innerHTML = `
      <button type="button" class="electric-wall-drop-btn" data-qa="electric-wall-drop-btn">
        <span class="ewd-arrow" aria-hidden="true">${hudArrowHtml('down', 'ewd-arrow-svg')}</span>
        <span class="ewd-label" data-role="ewd-label">随时下墙存鱼</span>
        <span class="ewd-keycap" data-role="ewd-keycap">↓ / S</span>
        <span class="ewd-timer" data-role="ewd-timer">3.0s</span>
      </button>
    `;
    this.hudLayer.append(this.electricWallDropBar);
    this.electricWallDropBtn = this.electricWallDropBar.querySelector('[data-qa="electric-wall-drop-btn"]')!;
    this.electricWallDropLabel = this.electricWallDropBar.querySelector('[data-role="ewd-label"]')!;
    this.electricWallDropKeycap = this.electricWallDropBar.querySelector('[data-role="ewd-keycap"]')!;
    this.electricWallDropTimerEl = this.electricWallDropBar.querySelector('[data-role="ewd-timer"]')!;
    this.syncWallDropKeycap();
    const queueElectricDrop = (stamp: number): void => {
      const now = performance.now();
      if (now - this.lastElectricWallDropPressMs < 80) return;
      this.lastElectricWallDropPressMs = now;
      this.input.queuePress('dropWall', stamp);
    };
    this.electricWallDropBtn.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      queueElectricDrop(event.timeStamp || performance.now());
    });
    this.electricWallDropBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      queueElectricDrop(event.timeStamp || performance.now());
    });

    // ── 第一关手把手交互式实操引导层（挂在 hudLayer 顶部，不拦任何点击与按键） ──
    this.guideOverlay = new GuideOverlay(this.hudLayer, platform, input);

    // ── 实时飘字吐司 & 成就勋章吐司 & 受击方向边缘红弧 & 视野外声音方位角标 ──
    this.hitEdgeArcEl = document.createElement('div');
    this.hitEdgeArcEl.className = 'hit-edge-arc hidden';
    this.hitEdgeArcEl.setAttribute('aria-hidden', 'true');
    this.audioCueEl = document.createElement('div');
    this.audioCueEl.className = 'audio-visual-cue hidden';
    this.audioCueEl.setAttribute('aria-hidden', 'true');
    this.hudLayer.append(this.hitEdgeArcEl, this.audioCueEl);
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'cat-toast hidden';
    this.achievementToastEl = document.createElement('div');
    this.achievementToastEl.className = 'achievement-toast hidden';
    this.achievementToastEl.setAttribute('role', 'status');
    this.achievementToastEl.setAttribute('aria-live', 'polite');
    this.toastLayer.append(this.toastEl, this.achievementToastEl);

    // ── 全屏 3D 活封面 + 裸眼 3D 关卡卡片直选 ──
    this.titleModal = document.createElement('div');
    this.titleModal.className = 'title-stage';
    this.titleModal.innerHTML = `
      <div class="home-corner-bar" data-role="home-corner-bar">
        <div class="home-left-meta">
          <div class="home-fish-badge" data-role="title-wallet-badge" aria-label="鲜鱼库存">
            <img class="home-fish-badge-bg" src="${HOME_UI_ART.fishBadge}" alt="" draggable="false" />
            <span class="home-fish-badge-val" data-role="title-wallet">0</span>
          </div>
          <div class="home-player-pill hidden" data-role="home-player-pill">
            <span class="home-player-avatar-wrap" aria-hidden="true">
              <img class="home-player-avatar" data-role="home-player-avatar" src="${CAT_AVATAR_ART.yuzi}" alt="" draggable="false" />
            </span>
            <span class="home-player-name" data-role="home-player-name"></span>
          </div>
          <button type="button" class="home-login-pill hidden" data-qa="platform-login">
            <span class="home-login-pill-dot" aria-hidden="true"></span>
            <span data-role="home-login-label">登录账号</span>
          </button>
        </div>

        <div class="home-corner-actions" data-role="title-meta-bar" aria-label="快捷入口">
          <button type="button" class="home-wood-icon-btn home-shop-icon-btn" data-qa="home-open-shop" aria-label="猫舍换猫" title="猫舍换猫">
            <img src="${HOME_UI_ART.btnShopWood}" alt="" draggable="false" />
            <span class="home-icon-tag" data-i18n="home-shop-tag">猫舍</span>
          </button>
          <button type="button" class="home-wood-icon-btn" data-qa="open-leaderboard" aria-label="排行榜" title="排行榜">
            <img src="${HOME_UI_ART.btnRankWood}" alt="" draggable="false" />
            <span class="home-icon-tag" data-i18n="home-rank-tag">排行</span>
          </button>
          <button type="button" class="home-wood-icon-btn home-ach-icon-btn" data-qa="open-achievements" aria-label="成就徽章" title="成就徽章">
            <img src="${HOME_UI_ART.btnAchWood}" alt="" draggable="false" />
            <span class="home-icon-tag" data-i18n="home-ach-tag">成就</span>
          </button>
          <button type="button" class="home-wood-icon-btn home-settings-icon-btn" data-qa="open-settings" aria-label="游戏设置" title="游戏设置">
            <img src="${HOME_UI_ART.btnSettingsWood}" alt="" draggable="false" />
            <span class="home-mute-badge hidden" data-role="home-mute-badge" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none"/>
                <line x1="21" y1="8" x2="15" y2="16"/>
                <line x1="15" y1="8" x2="21" y2="16"/>
              </svg>
            </span>
            <span class="home-icon-tag" data-i18n="home-settings-tag">设置</span>
          </button>
        </div>
      </div>

      <div class="title-hero" data-role="title-hero">
        <div class="title-logo-wrap" role="heading" aria-level="1" aria-label="爱吃鱼的猫 Fishy Cat">
          <svg class="title-logo-svg" viewBox="-16 -6 752 202" aria-hidden="true">
            <defs>
              <linearGradient id="hajimiFillGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ffc964"/>
                <stop offset="52%" stop-color="#f29234"/>
                <stop offset="100%" stop-color="#cd5f18"/>
              </linearGradient>
              <linearGradient id="hajimiBoltGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stop-color="#7ce0ff" stop-opacity="0"/>
                <stop offset="32%" stop-color="#b9f1ff" stop-opacity=".95"/>
                <stop offset="72%" stop-color="#ffffff" stop-opacity="1"/>
                <stop offset="100%" stop-color="#7ce0ff" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <g class="title-bolt-fx">
              <path d="M88 134 L212 100 L196 115 L364 80 L346 96 L526 60 L512 74 L626 50"
                    fill="none" stroke="url(#hajimiBoltGrad)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>
              <path d="M104 130 L214 101 L201 113 L364 81 L350 94 L524 62 L513 73 L614 52"
                    fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/>
            </g>
            <g class="title-ears" data-role="title-ears" transform="translate(450 -6)">
              <image href="${HOME_UI_ART.titleEars}" x="64.5" y="13" width="96" height="53" preserveAspectRatio="xMidYMid meet" />
            </g>
            <g data-role="title-fish-anchor" transform="translate(93 39)">
              <g class="title-fish-badge">
                <image href="${HOME_UI_ART.titleFish}" x="-40" y="-26" width="78" height="49" preserveAspectRatio="xMidYMid meet" />
              </g>
            </g>
            <g>
              <text data-role="title-logo-text" x="356" y="138" text-anchor="middle" font-size="96" font-weight="400" letter-spacing="5"
                    fill="#633818" stroke="#633818" stroke-width="28" stroke-linejoin="round" paint-order="stroke"
                    text-rendering="geometricPrecision"
                    font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold','PingFang SC','Microsoft YaHei',sans-serif">爱吃鱼的猫</text>
              <text data-role="title-logo-text" x="356" y="135" text-anchor="middle" font-size="96" font-weight="400" letter-spacing="5"
                    fill="url(#hajimiFillGrad)" stroke="#fffdf6" stroke-width="14" stroke-linejoin="round" paint-order="stroke fill"
                    text-rendering="geometricPrecision"
                    font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold','PingFang SC','Microsoft YaHei',sans-serif">爱吃鱼的猫</text>
            </g>
            <g data-role="title-paw" opacity=".98" transform="translate(580 171) rotate(16)">
              <image href="${HOME_UI_ART.titlePaw}" x="-18" y="-16" width="36" height="32" preserveAspectRatio="xMidYMid meet" />
            </g>
          </svg>
        </div>
      </div>

      <div class="home-carousel-mount" data-role="home-carousel-mount"></div>

      <div class="home-stage-loading-overlay hidden" data-role="home-stage-loading" role="status" aria-live="polite">
        <div class="home-stage-loading-card">
          <div class="home-stage-loading-ring">
            <span class="ui-warm-spinner is-lg" aria-hidden="true"></span>
            <span class="home-stage-loading-paw" aria-hidden="true">${uiGlyphSvg('paw', 'home-loading-paw-svg')}</span>
          </div>
          <span class="home-stage-loading-text" data-role="home-stage-loading-text">正在准备关卡…</span>
        </div>
      </div>

      <div class="title-dock home-action-dock" data-role="title-dock">
        <button type="button" class="home-wood-start-btn" data-qa="start">
          <img class="home-wood-start-bg" data-role="home-start-bg" src="${HOME_UI_ART.btnGreenWood}" alt="" draggable="false" />
          <span class="home-wood-start-label">
            <span class="home-btn-spinner" data-role="home-start-spinner" aria-hidden="true"></span>
            <span class="home-wood-start-text" data-role="home-start-label">开始新手课</span>
          </span>
        </button>
      </div>
    `;
    this.panelLayer.append(this.titleModal);

    this.homeFishBadge = this.titleModal.querySelector<HTMLDivElement>('[data-role="title-wallet-badge"]')!;
    this.homePlayerPill = this.titleModal.querySelector<HTMLDivElement>('[data-role="home-player-pill"]')!;
    this.homePlayerAvatarEl = this.titleModal.querySelector<HTMLImageElement>('[data-role="home-player-avatar"]')!;
    this.homePlayerNameEl = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-player-name"]')!;
    this.homeLoginBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="platform-login"]')!;
    this.homeLoginLabelEl = this.homeLoginBtn.querySelector<HTMLSpanElement>('[data-role="home-login-label"]')!;
    this.homeLoginBtn.addEventListener('click', () => {
      this.homeLoginBtn.blur();
      void this.handlers.onRequestPlatformLogin?.();
    });
    this.homeCornerActions = this.titleModal.querySelector<HTMLDivElement>('[data-role="title-meta-bar"]')!;
    this.homeMuteBadge = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-mute-badge"]')!;
    this.titleLogoSvg = this.titleModal.querySelector<SVGSVGElement>('.title-logo-svg')!;
    this.titleStartBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="start"]')!;
    this.titleStartBg = this.titleModal.querySelector<HTMLImageElement>('[data-role="home-start-bg"]')!;
    this.titleStartSpinner = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-start-spinner"]')!;
    this.titleStartLabel = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-start-label"]')!;
    this.titleWalletLabel = this.titleModal.querySelector<HTMLSpanElement>('[data-role="title-wallet"]')!;
    this.homeStageLoadingOverlay = this.titleModal.querySelector<HTMLDivElement>('[data-role="home-stage-loading"]')!;
    this.homeStageLoadingText = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-stage-loading-text"]')!;

    const carouselMount = this.titleModal.querySelector<HTMLDivElement>('[data-role="home-carousel-mount"]')!;
    this.modeSelector = new HomeModeSelector(carouselMount, {
      onEnterMode: (mode) => {
        if (mode === 'endless') {
          this.openEndlessDailyBriefing('none');
        } else {
          this.setHomeView('stage');
        }
      },
      onFocusModeChange: (mode) => {
        if (mode === 'endless' && this.modeSelector.root.hasAttribute('aria-busy')) {
          this.homeViewRequest++;
          this.modeSelector.root.removeAttribute('aria-busy');
          this.setHomeLoadingState(false);
        }
        this.syncHomeStartButtonForCurrentView();
      },
      canHandleKeyboard: () =>
        this.currentPhase === 'title' &&
        this.homeView === 'mode' &&
        !(this.catShop?.isVisible() ?? false) &&
        !(this.leaderboard?.isVisible() ?? false) &&
        !(this.achievementsPanel?.isVisible() ?? false) &&
        !(this.wantedPoster?.isVisible() ?? false) &&
        !this.familyNest.isVisible() &&
        !(this.pregameBlindbox?.isVisible() ?? false) &&
        !(this.dailySpecialModal?.isVisible() ?? false) &&
        !this.settingsVisible &&
        !this.endingVisible,
    });

    this.stageWrap = document.createElement('div');
    this.stageWrap.className = 'home-stage-wrap hidden';
    this.stageWrap.dataset.role = 'home-stage-wrap';
    carouselMount.append(this.stageWrap);

    this.levelCarousel = new HomeLevelCarousel(this.stageWrap, {
      onSelectAndPlay: (level) => {
        this.openBlindboxForStart({ kind: 'stage', level });
      },
      onWatchEnding: () => {
        this.openEndingVideoModal(true);
      },
      onLockedTap: (prevLv, targetLv) => {
        this.showToast({
          id: Date.now(),
          text:
            targetLv >= TOTAL_LEVELS
              ? L(
                  '需先通关第 9 关才能解锁终章；也可先玩「肉鸽无限」40 秒迎战总管！',
                  'Clear Stage 9 to unlock Finale — or meet Boss at 40s in Endless!',
                )
              : L(
                  `需先通关第 ${prevLv} 关，才能解锁第 ${targetLv} 关！`,
                  `Clear Level ${prevLv} first to unlock Level ${targetLv}!`,
                ),
          tone: 'warn',
        });
      },
      onActiveLevelChange: (level, unlocked, cleared) => {
        if (this.homeView === 'stage') {
          this.syncHomeStartButton(level, unlocked, cleared);
          if (level === TOTAL_LEVELS && cleared) {
            this.warmEndingVideoIfNeeded();
          }
        }
        if (this.currentPhase === 'title') {
          this.syncTitlePreviewTod(level);
          this.handlers.onPreviewLevel?.(level);
        }
      },
      canHandleKeyboard: () =>
        this.currentPhase === 'title' &&
        this.homeView === 'stage' &&
        !(this.catShop?.isVisible() ?? false) &&
        !(this.leaderboard?.isVisible() ?? false) &&
        !(this.achievementsPanel?.isVisible() ?? false) &&
        !(this.wantedPoster?.isVisible() ?? false) &&
        !this.familyNest.isVisible() &&
        !(this.pregameBlindbox?.isVisible() ?? false) &&
        !(this.dailySpecialModal?.isVisible() ?? false) &&
        !this.settingsVisible &&
        !this.endingVisible,
    });

    // 闯关模式选关视图的「返回模式选择」带短文案圆润木胶囊
    this.backToModesBtn = document.createElement('button');
    this.backToModesBtn.type = 'button';
    this.backToModesBtn.className = 'stall-icon-circle-btn kind-back home-mode-back-circle is-pill';
    this.backToModesBtn.dataset.qa = 'back-to-modes';
    this.syncBackToModesButtonLabel();
    this.homeLoginLabelEl.textContent = L(this.loginCopy.buttonZh, this.loginCopy.buttonEn);
    this.backToModesBtn.addEventListener('click', () => {
      this.backToModesBtn.blur();
      this.setHomeView('mode');
    });
    const footerLeftSlot = this.levelCarousel.root.querySelector<HTMLElement>('[data-role="lv3d-footer-left"]');
    if (footerLeftSlot) {
      footerLeftSlot.append(this.backToModesBtn);
    } else {
      this.stageWrap.prepend(this.backToModesBtn);
    }

    this.titleStartBtn.addEventListener('click', () => {
      this.titleStartBtn.blur();
      if (this.homeView === 'mode') {
        if (this.modeSelector.getSelectedMode() === 'endless') {
          this.openEndlessDailyBriefing('none');
        } else {
          this.openBlindboxForStart({ kind: 'stage', level: this.progressState.currentLevel });
        }
      } else {
        this.levelCarousel.startSelectedLevel();
      }
    });
    const titleRankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]')!;
    titleRankBtn.addEventListener('click', () => {
      titleRankBtn.blur();
      const useEndless = this.homeView === 'mode' && this.modeSelector.getSelectedMode() === 'endless';
      const tab: LeaderboardTab = useEndless ? 'endless' : 'level';
      const level = this.levelCarousel.getActiveLevel();
      const reqId = ++this.modalOpenSeq;
      void this.ensureLeaderboard().then((panel) => {
        if (!panel || this.disposed || reqId !== this.modalOpenSeq) return;
        panel.open(tab, useEndless ? undefined : level);
      });
    });
    this.titleModal.dataset.homeView = this.homeView;
    this.syncTitlePreviewTod(this.progressState.currentLevel);

    // ── 猫舍入口改为按需动态加载（悬浮微预热模块与核心立绘） ──
    this.homeShopBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="home-open-shop"]')!;
    const warmShopOnIntent = (): void => {
      void this.ensureCatShop().then((shop) => shop?.warmCoreAssets());
    };
    this.homeShopBtn.addEventListener('pointerenter', warmShopOnIntent, { passive: true });
    this.homeShopBtn.addEventListener('focus', warmShopOnIntent, { passive: true });
    this.homeShopBtn.addEventListener('click', () => {
      this.openCatShop();
    });
    const titleAchBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-achievements"]')!;
    titleAchBtn.addEventListener('click', () => {
      titleAchBtn.blur();
      const reqId = ++this.modalOpenSeq;
      void this.ensureAchievements().then((panel) => {
        if (!panel || this.disposed || reqId !== this.modalOpenSeq) return;
        panel.open();
      });
    });
    this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-settings"]')!.addEventListener('click', () => {
      this.openSettingsModal();
    });

    // ── 普通关卡过关结算界面（方案 A：瘦身暖木奶油板 + 破框大绿木牌「下一关」+ 框外双迷你辅钮） ──
    this.clearModal = document.createElement('div');
    this.clearModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.clearModal.innerHTML = `
      <div class="modal-card result-stage-card is-clear" data-role="clear-card" role="dialog" aria-modal="true" aria-labelledby="clear-stage-title">
        <div class="result-stage-board">
          <div class="result-stage-awning" aria-hidden="true">${stallAwningSvg('clear')}</div>
          ${renderWantedShareBadgeHtml('open-wanted-clear', 'wanted-btn-clear', '晒战绩')}
          <div class="result-stage-head">
            <div class="result-title-row">
              ${subtitleSproutSvg('left')}
              <h2 class="result-stage-title" id="clear-stage-title" data-role="clear-title" data-text="本关过关啦！">本关过关啦！</h2>
              ${subtitleSproutSvg('right')}
            </div>
            <span class="result-stage-subtitle" data-role="clear-subtitle">第 1 关 · 鲜鱼已送回</span>
          </div>

          <div class="clear-stars-stage" data-role="clear-stars-stage" aria-label="通关星级评价">
            <div class="clear-star-slot" data-star-index="1">
              <span class="clear-star-burst" aria-hidden="true"></span>
              ${celebrationStarSvg('clear-star-svg')}
            </div>
            <div class="clear-star-slot is-center" data-star-index="2">
              <span class="clear-star-burst" aria-hidden="true"></span>
              ${celebrationStarSvg('clear-star-svg')}
            </div>
            <div class="clear-star-slot" data-star-index="3">
              <span class="clear-star-burst" aria-hidden="true"></span>
              ${celebrationStarSvg('clear-star-svg')}
            </div>
          </div>

          <div class="clear-star-criteria" data-role="clear-star-criteria"></div>

          <div class="clear-reward-stage" data-role="clear-reward-stage">
            <div class="clear-reward-pill">
              <span class="clear-reward-main">
                ${hudIconHtml('fish', 'clear-reward-fish-ico')}
                <strong class="clear-reward-val" data-role="clear-reward-val">+0</strong>
              </span>
              <span class="clear-time-line" data-role="clear-time-line">
                ${hudIconHtml('clock', 'chip-ico')}
                <strong class="clear-time-val" data-role="clear-time-val">0.00s</strong>
              </span>
              <span class="clear-record-tag hidden" data-role="clear-record-tag">${hudIconHtml('bolt', 'rec-ico')}<span data-i18n="clear-record-text">新纪录</span></span>
            </div>
            <span class="clear-bonus-tag hidden" data-role="clear-reward-bonus"></span>
          </div>
        </div>

        <div class="clear-actions-row" data-role="clear-actions-row">
          <div class="result-primary-anchor">
            ${woodGreenImageButtonHtml('next-level', 'clear-next-label', '下一关')}
          </div>
          <button type="button" class="ad-reward-cta-btn hidden" data-qa="ad-double-clear">
            <span class="ad-play-badge" aria-hidden="true">▶</span>
            <span data-role="ad-double-clear-label">观看激励视频 · 再领鲜鱼</span>
          </button>
          <div class="result-aux-dock">
            ${stallIconCircleButtonHtml('clear-back', 'back', '返回选关')}
            ${stallIconCircleButtonHtml('clear-replay', 'replay', '重玩本关')}
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.clearModal);
    this.clearCard = this.clearModal.querySelector('[data-role="clear-card"]')!;
    this.clearTitle = this.clearModal.querySelector('[data-role="clear-title"]')!;
    this.clearSubtitle = this.clearModal.querySelector('[data-role="clear-subtitle"]')!;
    this.clearStarEls = Array.from(this.clearModal.querySelectorAll<HTMLElement>('.clear-star-slot'));
    this.clearCriteriaBox = this.clearModal.querySelector('[data-role="clear-star-criteria"]')!;
    this.clearRewardStage = this.clearModal.querySelector('[data-role="clear-reward-stage"]')!;
    this.clearRewardVal = this.clearModal.querySelector('[data-role="clear-reward-val"]')!;
    this.clearRewardBonusTag = this.clearModal.querySelector('[data-role="clear-reward-bonus"]')!;
    this.clearTimeLine = this.clearModal.querySelector('[data-role="clear-time-line"]')!;
    this.clearTimeVal = this.clearModal.querySelector('[data-role="clear-time-val"]')!;
    this.clearRecordTag = this.clearModal.querySelector('[data-role="clear-record-tag"]')!;
    this.clearActionsRow = this.clearModal.querySelector('[data-role="clear-actions-row"]')!;
    this.clearNextBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="next-level"]')!;
    this.clearNextBtnText = this.clearModal.querySelector<HTMLSpanElement>('[data-role="clear-next-label"]')!;
    this.clearAdDoubleBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="ad-double-clear"]')!;
    this.clearWantedBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="open-wanted-clear"]')!;
    this.clearReplayBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-replay"]')!;
    this.clearBackBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-back"]')!;

    this.clearWantedBtn.addEventListener('click', () => {
      this.clearWantedBtn.blur();
      this.openWantedPosterFromLastHud(true);
    });

    this.clearCard.addEventListener('click', (e) => {
      if ((e.target as HTMLElement | null)?.closest('button')) return;
      if (!this.clearAnimDone) {
        this.finishClearCelebrationImmediately();
      }
    });
    this.clearNextBtn.addEventListener('click', () => {
      if (!this.clearAnimDone) {
        this.finishClearCelebrationImmediately();
        return;
      }
      this.clearNextBtn.blur();
      if (this.clearCanAdvanceNext) {
        this.triggerAdvanceToNextLevel();
      } else {
        this.triggerRestartWithBlindbox('clear');
      }
    });
    this.clearReplayBtn.addEventListener('click', () => {
      this.clearReplayBtn.blur();
      this.triggerRestartWithBlindbox('clear');
    });
    this.clearBackBtn.addEventListener('click', () => {
      this.clearBackBtn.blur();
      this.clearClearCelebrationTimers();
      this.returnToHomeLevelCard(Math.min(TOTAL_LEVELS, this.lastHudLevel + 1));
    });
    this.clearAdDoubleBtn.addEventListener('click', () => {
      this.clearAdDoubleBtn.blur();
      void this.handleDoubleFishAdClick(this.lastHud?.runId ?? 0, this.clearTargetRewardFish);
    });

    // ── 第 10 关终章全屏纯净结局视频（隐藏一切视频原生控件 + 右上角跳过 + 播完/跳过弹出双模式选择框） ──
    this.endingModal = document.createElement('div');
    this.endingModal.className = 'ending-cinema-wrap hidden';
    this.endingModal.innerHTML = `
      <div class="ending-cinema-stage">
        <video
          class="ending-cinema-video"
          data-role="ending-video"
          preload="none"
          playsinline
          webkit-playsinline="true"
          disablePictureInPicture
          controlsList="nodownload noplaybackrate noremoteplayback"
        ></video>
      </div>
      <button type="button" class="ending-skip-btn" data-qa="ending-skip" aria-label="跳过结局视频">
        <span data-i18n="ending-skip">跳过</span>
        <span class="ending-skip-ico" aria-hidden="true"><svg viewBox="0 0 18 18" width="15" height="15" fill="currentColor"><path d="M2.5 3.6v10.8L10 9 2.5 3.6Zm7.8 0v10.8L17 9 10.3 3.6Z"/><rect x="14.6" y="3.8" width="2" height="10.4" rx="1"/></svg></span>
      </button>
      <button type="button" class="ending-play-overlay hidden" data-qa="ending-play-btn" aria-label="播放结局视频">
        <span class="ending-play-icon" aria-hidden="true">▶</span>
      </button>
      <div class="ending-choice-backdrop hidden" data-role="ending-choice-backdrop">
        <div class="modal-card stall-modal-card stall-theme-finale ending-choice-card" data-role="ending-card" role="dialog" aria-modal="true" aria-labelledby="ending-choice-title">
          <div class="stall-awning">${stallAwningSvg('finale')}</div>
          <div class="stall-board stall-board-finale ending-choice-board">
            ${renderWantedShareBadgeHtml('open-wanted-ending', 'wanted-btn-ending', '晒战绩')}
            <div class="finale-head-block">
              <div class="badge-pill finale-pill">${hudIconHtml('trophy', 'chip-ico')}<span data-i18n="ending-badge-text">第 10 关 · 终章通关</span></div>
              <h2 class="ending-title" id="ending-choice-title" data-i18n="ending-title">回家开饭啦！</h2>
            </div>
            <div class="clear-stars-stage ending-stars-stage" data-role="ending-stars-stage" aria-label="终章星级评价">
              <div class="clear-star-slot" data-star-index="1">
                <span class="clear-star-burst" aria-hidden="true"></span>
                ${celebrationStarSvg('clear-star-svg')}
              </div>
              <div class="clear-star-slot is-center" data-star-index="2">
                <span class="clear-star-burst" aria-hidden="true"></span>
                ${celebrationStarSvg('clear-star-svg')}
              </div>
              <div class="clear-star-slot" data-star-index="3">
                <span class="clear-star-burst" aria-hidden="true"></span>
                ${celebrationStarSvg('clear-star-svg')}
              </div>
            </div>
            <div class="clear-star-criteria ending-star-criteria" data-role="ending-star-criteria"></div>
            <div class="ending-stats-row" data-role="ending-stats-row"></div>
            <div class="ending-choice-actions">
              ${woodGreenImageButtonHtml('ending-start-endless', 'ending-endless-label', '开启无限模式')}
              <button type="button" class="ad-reward-cta-btn hidden" data-qa="ad-double-ending">
                <span class="ad-play-badge" aria-hidden="true">▶</span>
                <span data-role="ad-double-ending-label">观看激励视频 · 再领鲜鱼</span>
              </button>
            </div>
          </div>
          <div class="stall-feet" aria-hidden="true">
            <div class="stall-foot"></div>
            <div class="stall-foot"></div>
          </div>
          <div class="stall-external-dock">
            <div class="stall-icon-dock">
              ${stallIconCircleButtonHtml('ending-replay-video', 'video', '重播结局')}
              ${stallIconCircleButtonHtml('ending-home', 'home', '返回首页')}
            </div>
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.endingModal);
    this.endingCard = this.endingModal.querySelector('[data-role="ending-card"]')!;
    this.endingVideo = this.endingModal.querySelector<HTMLVideoElement>('[data-role="ending-video"]')!;
    this.endingPlayOverlay = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-play-btn"]')!;
    this.endingSkipBtn = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-skip"]')!;
    this.endingChoiceBackdrop = this.endingModal.querySelector<HTMLDivElement>('[data-role="ending-choice-backdrop"]')!;
    this.endingStarEls = Array.from(this.endingModal.querySelectorAll<HTMLElement>('.ending-stars-stage .clear-star-slot'));
    this.endingCriteriaBox = this.endingModal.querySelector<HTMLDivElement>('[data-role="ending-star-criteria"]')!;
    this.endingStatsRow = this.endingModal.querySelector<HTMLDivElement>('[data-role="ending-stats-row"]')!;
    this.endingEndlessBtn = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-start-endless"]')!;
    this.endingAdDoubleBtn = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ad-double-ending"]')!;
    this.endingWantedBtn = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="open-wanted-ending"]')!;

    this.endingWantedBtn.addEventListener('click', () => {
      this.endingWantedBtn.blur();
      this.openWantedPosterFromLastHud(true);
    });

    // 暖白全屏转场幕布（挂在最顶层 toastLayer，无缝衔接第 10 关发光猫洞与全屏结局视频）
    this.finaleWhiteVeil = document.createElement('div');
    this.finaleWhiteVeil.className = 'finale-white-veil hidden';
    this.toastLayer.append(this.finaleWhiteVeil);

    this.endingPlayOverlay.addEventListener('click', () => {
      this.endingPlayOverlay.blur();
      this.playEndingVideoFromUserGesture();
    });
    this.endingSkipBtn.addEventListener('click', () => {
      this.endingSkipBtn.blur();
      this.endingVideo.pause();
      this.showEndingChoiceDialog();
    });
    this.endingVideo.addEventListener('play', () => {
      this.endingPlayOverlay.classList.add('hidden');
    });
    this.endingVideo.addEventListener('ended', () => {
      if (this.endingVisible) {
        this.showEndingChoiceDialog();
      }
    });
    this.endingVideo.addEventListener('error', () => {
      if (this.endingVisible) {
        this.showEndingChoiceDialog();
      }
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-replay-video"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.hideEndingChoiceDialog();
      this.endingVideo.currentTime = 0;
      this.playEndingVideoFromUserGesture();
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-home"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.setHomeView('mode');
      this.handlers.onReturnTitle();
    });
    this.endingEndlessBtn.addEventListener('click', () => {
      this.endingEndlessBtn.blur();
      this.openEndlessDailyBriefing('restore_ending');
    });
    this.endingAdDoubleBtn.addEventListener('click', () => {
      this.endingAdDoubleBtn.blur();
      const baseFish = Math.max(0, (this.lastHud?.bankedFish ?? 0) + (this.lastHud?.runBonusFish ?? 0));
      void this.handleDoubleFishAdClick(this.lastHud?.runId ?? 0, baseFish);
    });

    // ── 翻车 / 超时 / 无限模式结算界面（同步采用方案 A：瘦身方卡 + 破框绿木牌 + 框外迷你返回圆钮） ──
    this.overModal = document.createElement('div');
    this.overModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.overModal.innerHTML = `
      <div class="modal-card result-stage-card is-over" data-role="over-card" role="dialog" aria-modal="true" aria-labelledby="over-stage-title">
        <div class="result-stage-board">
          <div class="result-stage-awning" aria-hidden="true">${stallAwningSvg('gameover')}</div>
          ${renderWantedShareBadgeHtml('open-wanted-over', 'wanted-btn-over', '晒战绩')}
          <div class="result-stage-head">
            <div class="result-title-row">
              ${subtitleSproutSvg('left')}
              <h2 class="result-stage-title" id="over-stage-title" data-role="over-title" data-text="偷鱼翻车啦！">偷鱼翻车啦！</h2>
              ${subtitleSproutSvg('right')}
            </div>
            <div class="result-subtitle-wrap">
              <span class="result-stage-subtitle" data-role="reason">被商贩拦住啦！</span>
              <span class="clear-record-tag hidden" data-role="over-record-tag">${hudIconHtml('bolt', 'rec-ico')}<span data-i18n="clear-record-text">新纪录</span></span>
            </div>
          </div>

          <div class="over-progress-box" data-role="over-progress-box">
            <div class="over-progress-meta">
              <span class="over-progress-ico" aria-hidden="true">${hudIconHtml('fish', 'chip-ico')}</span>
              <strong class="over-progress-text" data-role="over-progress-text">0/1</strong>
            </div>
            <div class="over-progress-track">
              <div class="over-progress-fill" data-role="over-progress-fill"></div>
            </div>
          </div>

          <div class="over-endless-box hidden" data-role="over-endless-box">
            <div class="clear-reward-pill is-endless-summary">
              <span class="clear-reward-main">
                ${hudIconHtml('fish', 'clear-reward-fish-ico')}
                <strong class="clear-reward-val" data-role="over-endless-val">0</strong>
              </span>
              <span class="over-endless-meta" data-role="over-endless-meta">最高 0 · 00:00</span>
            </div>
          </div>
        </div>

        <div class="clear-actions-row over-actions-row">
          <div class="result-primary-anchor">
            ${woodGreenImageButtonHtml('restart', 'over-restart-label', '再试一次')}
          </div>
          <button type="button" class="ad-reward-cta-btn is-revive hidden" data-qa="ad-revive">
            <span class="ad-play-badge" aria-hidden="true">▶</span>
            <span data-role="ad-revive-label">观看激励视频 · 复活续关</span>
          </button>
          <button type="button" class="ad-reward-cta-btn hidden" data-qa="ad-double-endless">
            <span class="ad-play-badge" aria-hidden="true">▶</span>
            <span data-role="ad-double-endless-label">观看激励视频 · 再领鲜鱼</span>
          </button>
          <div class="result-aux-dock">
            ${stallIconCircleButtonHtml('over-back', 'back', '返回选关')}
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.overModal);
    this.overCard = this.overModal.querySelector('[data-role="over-card"]')!;
    this.overTitle = this.overModal.querySelector('[data-role="over-title"]')!;
    this.overReason = this.overModal.querySelector('[data-role="reason"]')!;
    this.overRecordTag = this.overModal.querySelector('[data-role="over-record-tag"]')!;
    this.overProgressBox = this.overModal.querySelector('[data-role="over-progress-box"]')!;
    this.overProgressText = this.overModal.querySelector('[data-role="over-progress-text"]')!;
    this.overProgressFill = this.overModal.querySelector('[data-role="over-progress-fill"]')!;
    this.overEndlessBox = this.overModal.querySelector('[data-role="over-endless-box"]')!;
    this.overEndlessVal = this.overModal.querySelector('[data-role="over-endless-val"]')!;
    this.overEndlessMeta = this.overModal.querySelector('[data-role="over-endless-meta"]')!;
    this.overBackBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-back"]')!;
    this.overRestartBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="restart"]')!;
    this.overRestartBtnText = this.overModal.querySelector<HTMLSpanElement>('[data-role="over-restart-label"]')!;
    this.overAdReviveBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="ad-revive"]')!;
    this.overAdDoubleBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="ad-double-endless"]')!;
    this.overWantedBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="open-wanted-over"]')!;

    this.overWantedBtn.addEventListener('click', () => {
      this.overWantedBtn.blur();
      if (!this.overReady) return;
      this.openWantedPosterFromLastHud(false);
    });

    this.overRestartBtn.addEventListener('click', () => {
      this.overRestartBtn.blur();
      if (!this.overReady) return;
      this.triggerRestartWithBlindbox('over');
    });
    this.overAdReviveBtn.addEventListener('click', () => {
      this.overAdReviveBtn.blur();
      if (!this.overReady) return;
      void this.handleReviveAdClick(this.lastHud?.runId ?? 0);
    });
    this.overAdDoubleBtn.addEventListener('click', () => {
      this.overAdDoubleBtn.blur();
      if (!this.overReady) return;
      const baseFish = Math.max(0, this.lastHud?.levelFishEaten ?? 0);
      void this.handleDoubleFishAdClick(this.lastHud?.runId ?? 0, baseFish);
    });
    this.overBackBtn.addEventListener('click', () => {
      this.overBackBtn.blur();
      if (!this.overReady) return;
      if (this.lastHudMode === 'endless') {
        this.setHomeView('mode');
        this.handlers.onReturnTitle();
      } else {
        this.returnToHomeLevelCard(this.lastHudLevel);
      }
    });

    this.syncAdButtons(this.lastHud ?? undefined);
    this.syncEndingAdButton(this.lastHud ?? undefined);

    // ── 暖光猫窝常驻交互，其余七个二级弹窗（猫舍/排行/成就/通缉令/特供/盲盒/三选一）按需动态 import() 懒加载 ──
    this.familyNest = new FamilyNestController(
      this.modalLayer,
      this.titleModal,
      this.toastLayer,
      { onVisibilityChange: () => this.onSubOverlayVisibilityChange() },
    );

    // 音画音量统一收归设置弹窗，PC 仍保留 M 键静音快捷键

    // 氛围层：危险暗角与闪电速度线
    const fxLayer = uiStage.layer('background');
    this.dangerFx = document.createElement('div');
    this.dangerFx.className = 'fx-danger';
    this.speedFx = document.createElement('div');
    this.speedFx.className = 'fx-speed';
    fxLayer.append(this.dangerFx, this.speedFx);

    // ── 局内暂停弹窗（市井小木摊 + 唯一重点绿钮「继续游玩」+ 轻量三小项） ──
    this.pauseExitModal = document.createElement('div');
    this.pauseExitModal.className = 'modal-wrap pause-exit-wrap hidden';
    this.pauseExitModal.innerHTML = `
      <div class="modal-card pause-stall-card" data-role="pause-exit-card" role="dialog" aria-modal="true" aria-labelledby="pause-exit-title">
        <div class="pause-stall-stage">
          <img class="pause-stall-frame-img" data-src="${STALL_ART.pauseFrame}" alt="" draggable="false" />
          <div class="pause-stall-content">
            <div class="pause-stall-head">
              ${subtitleSproutSvg('left')}
              <h2 class="pause-stall-title" id="pause-exit-title" data-role="pause-exit-title" data-text="游戏暂停">游戏暂停</h2>
              ${subtitleSproutSvg('right')}
            </div>
            <div class="pause-stall-sub">
              <span data-role="pause-exit-subtitle">第 1 关 · 已暂停</span>
            </div>
            <div class="pause-stall-fish-card">
              <div class="pause-stall-fish-main">
                ${hudIconHtml('fish', 'pause-stall-fish-ico')}
                <div class="pause-stall-fish-meta">
                  <span class="pause-stall-fish-label" data-role="pause-fish-label">本局鲜鱼</span>
                  <div class="pause-stall-fish-numrow">
                    <strong class="pause-stall-fish-val" data-role="pause-fish-val">0 条</strong>
                    <span class="pause-stall-fish-sub hidden" data-role="pause-fish-sub"></span>
                  </div>
                </div>
              </div>
              <div class="pause-stall-notice is-loss" data-role="pause-notice">
                <span class="pause-stall-notice-ico" data-role="pause-notice-ico" aria-hidden="true"></span>
                <p class="pause-stall-tip" data-role="pause-exit-tip"></p>
              </div>
            </div>
            <div class="pause-stall-actions">
              <button type="button" class="pause-wood-btn is-resume" data-qa="pause-exit-cancel">
                <span class="pause-wood-plate">
                  <img class="stall-btn-img" data-src="${STALL_ART.btnGreenWood}" alt="" draggable="false" />
                  <span class="pause-wood-btn-label" data-role="pause-cancel-label">继续游玩</span>
                </span>
              </button>
              <div class="pause-secondary-row">
                <button type="button" class="pause-mini-action" data-qa="pause-restart">
                  <span data-role="pause-restart-label">重开本关</span>
                </button>
                <span class="pause-mini-dot" aria-hidden="true">·</span>
                <button type="button" class="pause-mini-action" data-qa="pause-open-settings">
                  <span data-role="pause-settings-label">设置</span>
                </button>
                <span class="pause-mini-dot" aria-hidden="true">·</span>
                <button type="button" class="pause-mini-action is-quit-link" data-qa="pause-exit-confirm">
                  <span data-role="pause-confirm-label">退出</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    this.modalLayer.append(this.pauseExitModal);
    this.pauseExitCard = this.pauseExitModal.querySelector('[data-role="pause-exit-card"]')!;
    this.pauseExitTitle = this.pauseExitModal.querySelector('[data-role="pause-exit-title"]')!;
    this.pauseExitSubtitle = this.pauseExitModal.querySelector('[data-role="pause-exit-subtitle"]')!;
    this.pauseExitFishLabel = this.pauseExitModal.querySelector('[data-role="pause-fish-label"]')!;
    this.pauseExitFishVal = this.pauseExitModal.querySelector('[data-role="pause-fish-val"]')!;
    this.pauseExitFishSub = this.pauseExitModal.querySelector('[data-role="pause-fish-sub"]')!;
    this.pauseExitNotice = this.pauseExitModal.querySelector('[data-role="pause-notice"]')!;
    this.pauseExitNoticeIcon = this.pauseExitModal.querySelector('[data-role="pause-notice-ico"]')!;
    this.pauseExitTip = this.pauseExitModal.querySelector('[data-role="pause-exit-tip"]')!;
    this.pauseExitCancelBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-exit-cancel"]')!;
    this.pauseExitCancelLabel = this.pauseExitModal.querySelector('[data-role="pause-cancel-label"]')!;
    this.pauseRestartBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-restart"]')!;
    this.pauseRestartLabel = this.pauseExitModal.querySelector('[data-role="pause-restart-label"]')!;
    this.pauseExitConfirmBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-exit-confirm"]')!;
    this.pauseExitConfirmLabel = this.pauseExitModal.querySelector('[data-role="pause-confirm-label"]')!;
    this.pauseSettingsBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-open-settings"]')!;
    this.pauseSettingsLabel = this.pauseExitModal.querySelector('[data-role="pause-settings-label"]')!;

    this.pauseSettingsBtn.addEventListener('click', () => {
      this.pauseSettingsBtn.blur();
      this.openSettingsModal();
    });
    this.pauseRestartBtn.addEventListener('click', () => {
      this.pauseRestartBtn.blur();
      this.triggerRestartWithBlindbox('pause');
    });
    this.pauseExitCancelBtn.addEventListener('click', () => {
      this.pauseExitCancelBtn.blur();
      this.closePauseExitModal(true);
    });
    this.pauseExitConfirmBtn.addEventListener('click', () => {
      this.pauseExitConfirmBtn.blur();
      const stageHasUnsavedRun =
        this.lastHudMode === 'stage' &&
        ((this.lastHud?.bankedFish ?? 0) + (this.lastHud?.carriedFish ?? 0) > 0 ||
          (this.lastHud?.bossHits ?? 0) > 0);
      if (stageHasUnsavedRun && !this.pauseConfirmArmed) {
        this.pauseConfirmArmed = true;
        this.refreshPauseExitContent();
        return;
      }
      this.confirmExitRun();
    });

    // ── 音画与无障碍设置弹窗（暖木奶油卡片） ──
    this.settingsModal = document.createElement('div');
    this.settingsModal.className = 'modal-wrap settings-modal-wrap hidden';
    this.settingsModal.innerHTML = `
      <div class="modal-card settings-card" data-role="settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="modal-inline-awning" aria-hidden="true">${stallAwningSvg('finale')}</div>
        <button type="button" class="lv-round-wood-btn settings-close-wood-btn" data-qa="settings-close-x" aria-label="关闭设置" title="关闭（Esc）">
          <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
        </button>
        <div class="pause-exit-head">
          ${subtitleSproutSvg('left')}
          <h2 class="pause-exit-title" id="settings-title" data-role="settings-title">游戏设置</h2>
          ${subtitleSproutSvg('right')}
        </div>
        <div class="settings-list">
          <div class="settings-row is-lang-row">
            <span class="settings-label" data-role="settings-lang-label">界面语言 / Language</span>
            <button type="button" class="settings-lang-pill" data-qa="settings-lang-toggle">
              <span data-role="settings-lang-val">简体中文</span>
            </button>
          </div>
          <label class="settings-row is-toggle is-priority">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-master-sound-label">音乐与音效总开关 (M)</span>
              <span class="settings-desc" data-role="settings-master-sound-desc">关闭后全局静音，也可按键盘 M 键快速切换</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-master-sound" checked />
          </label>
          <label class="settings-row" data-role="settings-bgm-row">
            <span class="settings-label" data-role="settings-bgm-label">背景音乐音量</span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="0" max="100" step="5" data-qa="settings-bgm" />
              <span class="settings-pct" data-role="settings-bgm-val">100%</span>
            </div>
          </label>
          <label class="settings-row" data-role="settings-sfx-row">
            <span class="settings-label" data-role="settings-sfx-label">游戏音效音量</span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="0" max="100" step="5" data-qa="settings-sfx" />
              <span class="settings-pct" data-role="settings-sfx-val">100%</span>
            </div>
          </label>
          <label class="settings-row">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-offset-label">节拍延迟校准</span>
              <span class="settings-desc" data-role="settings-offset-desc">蓝牙耳机声音偏慢时往右调 (+ms)</span>
            </span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="-150" max="150" step="10" data-qa="settings-audio-offset" />
              <span class="settings-pct" data-role="settings-offset-val">0 ms</span>
            </div>
          </label>
          <label class="settings-row is-toggle is-priority">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-zerohud-label">纯净无 HUD 模式 (H)</span>
              <span class="settings-desc" data-role="settings-zerohud-desc">隐藏全部屏幕 HUD 享受纯净街景（H 键切换）</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-zero-hud" />
          </label>
          <label class="settings-row is-toggle">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-flash-label">减少闪烁</span>
              <span class="settings-desc" data-role="settings-flash-desc">降低触电电弧与强光频闪强度</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-reduce-flash" />
          </label>
          <label class="settings-row is-toggle">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-shake-label">镜头震动</span>
              <span class="settings-desc" data-role="settings-shake-desc">碰撞、冲刺与触电时的画面震感</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-camera-shake" />
          </label>
          <label class="settings-row is-toggle">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-relaxedwall-label">宽松墙头节拍</span>
              <span class="settings-desc" data-role="settings-relaxedwall-desc">适当放宽上墙按键判定容错</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-relaxed-wall" />
          </label>
          <label class="settings-row is-toggle is-priority">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-easyparkour-label">轻松跑酷模式</span>
              <span class="settings-desc" data-role="settings-easyparkour-desc">贴近鱼摊自动顺鱼 + 墙上全屏四向滑屏（移动端默认开启）</span>
            </span>
            <input class="settings-switch" type="checkbox" data-qa="settings-easy-parkour" />
          </label>
          <div class="settings-row">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-touch-mode-label">屏幕触控按键</span>
              <span class="settings-desc" data-role="settings-touch-mode-desc">自动模式下将在触屏设备或窄竖屏视口展示虚拟按键</span>
            </span>
            <button type="button" class="settings-lang-pill" data-qa="settings-touch-mode-toggle">
              <span data-role="settings-touch-mode-val">自动</span>
            </button>
          </div>
          <label class="settings-row" data-role="settings-deadzone-row">
            <span class="settings-label-wrap">
              <span class="settings-label" data-role="settings-deadzone-label">手柄摇杆死区</span>
              <span class="settings-desc" data-role="settings-deadzone-desc">摇杆漂移时可适度调高防止误触</span>
            </span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="10" max="35" step="5" data-qa="settings-pad-deadzone" />
              <span class="settings-pct" data-role="settings-pad-deadzone-val">20%</span>
            </div>
          </label>
          <div class="settings-binds-card" data-role="settings-binds-card">
            <div class="settings-binds-head">
              <span class="settings-label" data-role="settings-binds-label">键盘键位自定义</span>
              <button type="button" class="settings-bind-reset" data-qa="settings-bind-reset">恢复默认</button>
            </div>
            <div class="settings-binds-grid">
              <button type="button" class="settings-bind-btn" data-qa="settings-bind-moveLeft">
                <span class="settings-bind-name" data-role="settings-bind-moveLeft-label">向左跑</span>
                <kbd class="settings-bind-key" data-role="settings-bind-moveLeft-val">A</kbd>
              </button>
              <button type="button" class="settings-bind-btn" data-qa="settings-bind-moveRight">
                <span class="settings-bind-name" data-role="settings-bind-moveRight-label">向右跑</span>
                <kbd class="settings-bind-key" data-role="settings-bind-moveRight-val">D</kbd>
              </button>
              <button type="button" class="settings-bind-btn" data-qa="settings-bind-hopTable">
                <span class="settings-bind-name" data-role="settings-bind-hopTable-label">跳上鱼摊</span>
                <kbd class="settings-bind-key" data-role="settings-bind-hopTable-val">Space</kbd>
              </button>
              <button type="button" class="settings-bind-btn" data-qa="settings-bind-jumpWall">
                <span class="settings-bind-name" data-role="settings-bind-jumpWall-label">上墙</span>
                <kbd class="settings-bind-key" data-role="settings-bind-jumpWall-val">W</kbd>
              </button>
              <button type="button" class="settings-bind-btn" data-qa="settings-bind-dropWall">
                <span class="settings-bind-name" data-role="settings-bind-dropWall-label">下墙</span>
                <kbd class="settings-bind-key" data-role="settings-bind-dropWall-val">S</kbd>
              </button>
            </div>
          </div>
        </div>
        <div class="settings-actions">
          <button type="button" class="pause-exit-btn is-cancel" data-qa="settings-close">完成</button>
        </div>
      </div>
    `;
    this.modalLayer.append(this.settingsModal);
    this.settingsLangBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-lang-toggle"]')!;
    this.settingsLangVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-lang-val"]')!;
    this.settingsTouchModeBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-touch-mode-toggle"]')!;
    this.settingsTouchModeVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-touch-mode-val"]')!;
    this.settingsMasterSoundToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-master-sound"]')!;
    this.settingsBgmRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-bgm"]')!;
    this.settingsSfxRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-sfx"]')!;
    this.settingsBgmVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-bgm-val"]')!;
    this.settingsSfxVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-sfx-val"]')!;
    this.settingsFlashToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-reduce-flash"]')!;
    this.settingsShakeToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-camera-shake"]')!;
    this.settingsOffsetRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-audio-offset"]')!;
    this.settingsOffsetVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-offset-val"]')!;
    this.settingsRelaxedWallToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-relaxed-wall"]')!;
    this.settingsEasyParkourToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-easy-parkour"]')!;
    this.settingsZeroHudToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-zero-hud"]')!;
    this.settingsDeadzoneRow = this.settingsModal.querySelector<HTMLLabelElement>('[data-role="settings-deadzone-row"]')!;
    this.settingsDeadzoneRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-pad-deadzone"]')!;
    this.settingsDeadzoneVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-pad-deadzone-val"]')!;
    this.settingsBindsCard = this.settingsModal.querySelector<HTMLDivElement>('[data-role="settings-binds-card"]')!;
    this.settingsBindBtns = {
      moveLeft: this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-moveLeft"]')!,
      moveRight: this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-moveRight"]')!,
      hopTable: this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-hopTable"]')!,
      jumpWall: this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-jumpWall"]')!,
      dropWall: this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-dropWall"]')!,
    };
    this.settingsBindResetBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-bind-reset"]')!;
    this.settingsCloseXBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-close-x"]')!;
    this.settingsCloseBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-close"]')!;
    this.settingsBgmRow = this.settingsModal.querySelector<HTMLLabelElement>('[data-role="settings-bgm-row"]') ?? undefined;
    this.settingsSfxRow = this.settingsModal.querySelector<HTMLLabelElement>('[data-role="settings-sfx-row"]') ?? undefined;
    const syncExternalControllerRows = (device: string): void => {
      if (this.platform !== 'mobile') return;
      const showExternal = device !== 'touch';
      this.settingsDeadzoneRow.classList.toggle('hidden', !showExternal);
      this.settingsBindsCard.classList.toggle('hidden', !showExternal);
      this.applySettingsModalLocale();
    };
    this.input.onActiveDeviceChange(syncExternalControllerRows);
    this.settingsLangBtn.addEventListener('click', () => {
      const next = toggleLocale();
      this.applySettingsModalLocale();
      this.showToast({
        id: -2,
        text: next === 'en' ? 'Switched to English' : '已切换为简体中文',
        tone: 'boost',
        system: true,
      });
    });

    this.settingsMasterSoundToggle.addEventListener('change', () => {
      this.initialMuteHintDone = true;
      const nextMuted = !this.settingsMasterSoundToggle.checked;
      this.handlers.onSetSoundMuted?.(nextMuted);
      this.setSoundMuted(nextMuted);
    });

    const emitSettingsUpdate = (unlockIfMuted = false): void => {
      this.settingsState = {
        bgmVolume: Math.max(0, Math.min(1, Number(this.settingsBgmRange.value) / 100)),
        sfxVolume: Math.max(0, Math.min(1, Number(this.settingsSfxRange.value) / 100)),
        reduceFlashing: this.settingsFlashToggle.checked,
        cameraShake: this.settingsShakeToggle.checked,
        audioOffsetMs: Math.max(-150, Math.min(150, Math.round(Number(this.settingsOffsetRange.value) || 0))),
        relaxedWallBeat: this.settingsRelaxedWallToggle.checked,
        zeroHud: this.settingsZeroHudToggle.checked,
        easyParkourMode: this.settingsEasyParkourToggle.checked,
        easyParkourUserSet: true,
        touchControlsMode: this.settingsState.touchControlsMode ?? 'auto',
        gamepadDeadzone: Math.max(0.1, Math.min(0.35, Number(this.settingsDeadzoneRange.value) / 100 || 0.2)),
        keyBindings: { ...this.settingsState.keyBindings },
      };
      if (unlockIfMuted && this.soundMuted && (this.settingsState.bgmVolume > 0 || this.settingsState.sfxVolume > 0)) {
        this.handlers.onSetSoundMuted?.(false);
        this.setSoundMuted(false);
      }
      this.input.setGamepadDeadzone(this.settingsState.gamepadDeadzone);
      this.input.setKeyBindings(this.settingsState.keyBindings);
      this.input.setWallSwipeEnabled?.(this.settingsState.easyParkourMode);
      this.input.setTouchControlsMode?.(this.settingsState.touchControlsMode);
      this.guideOverlay.refreshLayout();
      this.syncSettingsDisplayValues();
      saveGameSettings(this.settingsState);
      this.handlers.onSettingsChange?.(this.settingsState);
      this.applyZeroHudState();
      this.refreshControlsHint();
    };
    this.settingsTouchModeBtn.addEventListener('click', () => {
      const order: TouchControlsMode[] = ['auto', 'on', 'off'];
      const cur = this.settingsState.touchControlsMode ?? 'auto';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      this.settingsState = { ...this.settingsState, touchControlsMode: next };
      emitSettingsUpdate(false);
    });
    this.settingsBgmRange.addEventListener('input', () => emitSettingsUpdate(true));
    this.settingsSfxRange.addEventListener('input', () => emitSettingsUpdate(true));
    this.settingsFlashToggle.addEventListener('change', () => emitSettingsUpdate(false));
    this.settingsShakeToggle.addEventListener('change', () => emitSettingsUpdate(false));
    this.settingsOffsetRange.addEventListener('input', () => emitSettingsUpdate(false));
    this.settingsRelaxedWallToggle.addEventListener('change', () => emitSettingsUpdate(false));
    this.settingsEasyParkourToggle.addEventListener('change', () => emitSettingsUpdate(false));
    this.settingsZeroHudToggle.addEventListener('change', () => emitSettingsUpdate(false));
    this.settingsDeadzoneRange.addEventListener('input', () => emitSettingsUpdate(false));
    for (const action of ['moveLeft', 'moveRight', 'hopTable', 'jumpWall', 'dropWall'] as RemappableAction[]) {
      this.settingsBindBtns[action].addEventListener('click', () => {
        this.startListeningKeyBind(action);
      });
    }
    this.settingsBindResetBtn.addEventListener('click', () => {
      this.stopListeningKeyBind();
      this.settingsState = {
        ...this.settingsState,
        keyBindings: { ...DEFAULT_KEY_BINDINGS },
      };
      this.syncSettingsControls();
      this.input.setKeyBindings(this.settingsState.keyBindings);
      saveGameSettings(this.settingsState);
      this.handlers.onSettingsChange?.(this.settingsState);
      this.refreshControlsHint();
      this.showToast({
        id: -2,
        text: L('已恢复默认按键', 'Key bindings reset'),
        tone: 'boost',
        system: true,
      });
    });
    this.settingsCloseXBtn.addEventListener('click', () => {
      this.settingsCloseXBtn.blur();
      this.closeSettingsModal();
    });
    this.settingsCloseBtn.addEventListener('click', () => {
      this.settingsCloseBtn.blur();
      this.closeSettingsModal();
    });
    this.input.setGamepadDeadzone(this.settingsState.gamepadDeadzone);
    this.input.setKeyBindings(this.settingsState.keyBindings);
    this.input.setTouchControlsMode?.(this.settingsState.touchControlsMode ?? 'auto');
    this.syncSettingsControls();

    // ── WebGL 上下文丢失恢复弹窗 ──
    this.contextLostModal = document.createElement('div');
    this.contextLostModal.className = 'modal-wrap hidden';
    this.contextLostModal.innerHTML = `
      <div class="modal-card context-lost-card" data-role="context-lost-card">
        <div class="badge-pill danger-pill" data-i18n="ctx-lost-badge">画面渲染中断</div>
        <h2 class="over-title" data-i18n="ctx-lost-title">正在尝试恢复画面</h2>
        <p class="over-reason" data-i18n="ctx-lost-reason">设备图形上下文暂时断开，若未自动恢复可点击下方按钮重新加载。</p>
        <button type="button" class="primary-btn" data-qa="reload-webgl" data-i18n="ctx-lost-btn">重新加载</button>
      </div>
    `;
    this.modalLayer.append(this.contextLostModal);
    this.contextLostCard = this.contextLostModal.querySelector('[data-role="context-lost-card"]')!;
    const reloadBtn = this.contextLostModal.querySelector<HTMLButtonElement>('[data-qa="reload-webgl"]')!;
    reloadBtn.addEventListener('click', () => {
      if (this.handlers.onReload) {
        this.handlers.onReload();
      } else {
        window.location.reload();
      }
    });

    window.addEventListener('keydown', this.onMenuKeyDown);
    window.addEventListener('fishycat-gamepad-pause', this.onGamepadPause);
    window.addEventListener('fishycat-gamepad-disconnect', this.onGamepadDisconnect);
    window.addEventListener('fishycat-gamepad-nav', this.onGamepadNav as EventListener);
    this.uiStage.root.addEventListener('click', this.onUiClickTap);
    this.unsubInputDevice = this.input.onActiveDeviceChange(() => {
      this.refreshControlsHint();
      if (
        this.isGamepadConnectedOrActive() &&
        document.activeElement === document.body
      ) {
        if (this.catShop?.isVisible()) {
          this.focusActiveCatShopControl();
        } else {
          this.focusDefaultTitleTargetIfGamepad();
        }
      }
    });
    this.applyLocale();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => this.syncTitleLogoDecorations());
    }
  }

  private clearEndingCelebrationTimers(): void {
    for (const tid of this.endingAnimTimers) {
      window.clearTimeout(tid);
    }
    this.endingAnimTimers = [];
  }

  private renderEndingStats(hud?: HudSnapshot): void {
    const finaleCfg = getLevelConfig(TOTAL_LEVELS);
    const clearMs = hud?.clearTimeMs ?? this.progressState.levelBestTimesMs[TOTAL_LEVELS] ?? 0;
    const totalMs = this.progressState.bestTotalClearMs;
    const fishBal = Math.max(hud?.fishBalance ?? 0, this.progressState.fishBalance);
    const stars = Math.max(
      1,
      Math.min(3, hud?.clearStars ?? this.progressState.levelBestStars[TOTAL_LEVELS] ?? 1),
    );
    const crit = hud?.clearStarCriteria ?? [true, stars >= 2, stars >= 3];
    this.endingStarCriteria = [Boolean(crit[0]), Boolean(crit[1]), Boolean(crit[2])];

    const syntheticHud: HudSnapshot = hud ?? ({
      isBossLevel: true,
      bossMaxHp: finaleCfg.bossMaxHp ?? 10,
      bossHits: finaleCfg.bossMaxHp ?? 10,
      targetFish: finaleCfg.targetFish,
      bankedFish: finaleCfg.targetFish,
      fishLostCount: stars >= 2 ? 0 : (finaleCfg.starRules.maxFishLost + 1),
      starMaxFishLost: finaleCfg.starRules.maxFishLost,
      starMaxClearTimeSec: finaleCfg.starRules.maxClearTimeSec,
      clearTimeMs: clearMs > 0 ? clearMs : Math.max(1000, (finaleCfg.starRules.maxClearTimeSec - 1) * 1000),
    } as HudSnapshot);
    this.endingCriteriaBox.innerHTML = this.buildClearCriteriaHtml(syntheticHud, this.endingStarCriteria);

    const pieces: string[] = [];
    if (clearMs > 0) {
      pieces.push(`<span>${hudIconHtml('clock', 'chip-ico')} <b>${formatDurationMs(clearMs)}</b></span>`);
    }
    if (totalMs > 0) {
      pieces.push(`<span>${hudIconHtml('trophy', 'chip-ico')} <b>${formatDurationMs(totalMs)}</b></span>`);
    }
    if (hud?.phase === 'levelclear' && hud.hasEndingVideo) {
      if (hud.isBossLevel) {
        const maxHp = hud.bossMaxHp ?? 10;
        const hits = hud.bossHits ?? maxHp;
        const lost = Math.max(0, hud.fishLostCount ?? 0);
        const maxLost = Math.max(0, hud.starMaxFishLost ?? 0);
        pieces.push(`<span>${hudIconHtml('fish', 'chip-ico')} ${L('击倒总管', 'Boss KO')} <b>${hits}/${maxHp}</b></span>`);
        pieces.push(`<span>${hudIconHtml('anger', 'chip-ico')} ${L('丢鱼', 'Drops')} <b>${lost}/${maxLost}</b></span>`);
      } else {
        pieces.push(`<span>${hudIconHtml('fish', 'chip-ico')} ${L('已送回', 'Banked')} <b>${hud.bankedFish}/${hud.targetFish}</b></span>`);
      }
    } else {
      pieces.push(`<span>${hudIconHtml('fish', 'chip-ico')} <b>${fishBal}</b></span>`);
    }
    this.endingStatsRow.innerHTML = pieces.join('<span class="dot">·</span>');
  }

  private startEndingStarCelebration(): void {
    this.clearEndingCelebrationTimers();
    this.endingCard.classList.remove('is-settled');
    for (const slot of this.endingStarEls) {
      slot.classList.remove('is-lit', 'is-popped');
    }
    this.endingCriteriaBox
      .querySelectorAll<HTMLElement>('.clear-criteria-row')
      .forEach((row) => row.classList.remove('is-revealed'));

    const reduceMotion =
      this.settingsState.reduceFlashing ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const litIndices = [0, 1, 2].filter((idx) => this.endingStarCriteria[idx]);
    if (litIndices.length === 0) litIndices.push(0);

    if (reduceMotion) {
      for (const idx of litIndices) {
        this.endingStarEls[idx]?.classList.add('is-lit', 'is-popped');
      }
      this.endingCriteriaBox
        .querySelectorAll<HTMLElement>('.clear-criteria-row')
        .forEach((row) => row.classList.add('is-revealed'));
      this.endingCard.classList.add('is-settled');
      return;
    }

    const starDelays = [180, 390, 600];
    litIndices.forEach((slotIdx, step) => {
      const popPitch = Math.min(3, step + 1) as 1 | 2 | 3;
      const rowNum = slotIdx + 1;
      const t = window.setTimeout(() => {
        const slot = this.endingStarEls[slotIdx];
        if (slot) slot.classList.add('is-lit', 'is-popped');
        this.endingCriteriaBox
          .querySelector<HTMLElement>(`[data-star-row="${rowNum}"]`)
          ?.classList.add('is-revealed');
        this.handlers.onPlayStarPop?.(popPitch);
      }, starDelays[step]);
      this.endingAnimTimers.push(t);
    });

    const settleDelay = starDelays[litIndices.length - 1] + 220;
    const settleTimer = window.setTimeout(() => {
      this.endingCriteriaBox
        .querySelectorAll<HTMLElement>('.clear-criteria-row')
        .forEach((row) => row.classList.add('is-revealed'));
      this.endingCard.classList.add('is-settled');
    }, settleDelay);
    this.endingAnimTimers.push(settleTimer);
  }

  private showEndingChoiceDialog(): void {
    if (!this.endingVisible) return;
    this.endingChoiceVisible = true;
    this.endingSkipBtn.classList.add('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.endingChoiceBackdrop.classList.remove('hidden');
    this.startEndingStarCelebration();
    this.syncEndingAdButton(this.lastHud ?? undefined);
    this.syncModalInertState();
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
    if (isElementVisibleForFocus(this.endingEndlessBtn)) {
      this.endingEndlessBtn.focus();
    }
  }

  private hideEndingChoiceDialog(): void {
    this.clearEndingCelebrationTimers();
    this.endingChoiceVisible = false;
    this.endingChoiceBackdrop.classList.add('hidden');
    this.endingSkipBtn.classList.remove('hidden');
  }

  private clearFinaleVeilFadeTimer(): void {
    if (this.finaleVeilFadeTimer !== null) {
      window.clearTimeout(this.finaleVeilFadeTimer);
      this.finaleVeilFadeTimer = null;
    }
  }

  private warmEndingVideoIfNeeded(): void {
    if (!this.endingVideo.src || this.endingVideo.error) {
      this.endingVideo.preload = 'auto';
      this.endingVideo.src = endingVideoUrl;
    }
  }

  private openEndingVideoModal(fromManualReplay: boolean, hud?: HudSnapshot): void {
    retryBrokenImages(this.endingModal, 2);
    this.endingManualPreview = fromManualReplay;
    this.endingVisible = true;
    this.endingChoiceVisible = false;
    this.endingChoiceBackdrop.classList.add('hidden');
    this.endingSkipBtn.classList.remove('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.endingModal.classList.remove('hidden');
    this.handlers.onEndingVideoState?.(true);

    // 仅在第 10 关回看或总管半血时触发本地高清视频预缓冲；点击播放时确保就绪并重新从零播放
    if (!this.endingVideo.src || this.endingVideo.error) {
      this.warmEndingVideoIfNeeded();
    }
    this.endingVideo.muted = this.soundMuted;
    this.endingVideo.currentTime = 0;

    // 填充终章成果图标条
    this.renderEndingStats(hud);

    this.syncTitleVisibility();
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }

    // 若刚经历第 10 关发光猫洞白光转场，让暖白幕布在视频首帧之上柔和淡出，形成电影级无缝衔接
    if (!fromManualReplay) {
      this.clearFinaleVeilFadeTimer();
      this.finaleWhiteVeil.classList.remove('hidden', 'is-fading-out');
      this.finaleWhiteVeil.style.opacity = '1';
      this.lastFinaleWhiteFade = 1;
      window.requestAnimationFrame(() => {
        if (!this.endingVisible) return;
        this.finaleWhiteVeil.classList.add('is-fading-out');
        this.finaleWhiteVeil.style.opacity = '0';
        this.lastFinaleWhiteFade = 0;
        this.finaleVeilFadeTimer = window.setTimeout(() => {
          this.finaleVeilFadeTimer = null;
          this.finaleWhiteVeil.classList.add('hidden');
          this.finaleWhiteVeil.classList.remove('is-fading-out');
        }, 820);
      });
    }

    // 尝试有声自动播放；若浏览器策略拦截，则露出纯图标中央播放按钮一点即播
    const playPromise = this.endingVideo.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (this.endingVisible && !this.endingChoiceVisible) {
          this.endingPlayOverlay.classList.remove('hidden');
        }
      });
    }
  }

  private playEndingVideoFromUserGesture(): void {
    if (!this.endingVideo.src || this.endingVideo.error) {
      this.endingVideo.src = endingVideoUrl;
    }
    this.endingVideo.muted = this.soundMuted;
    const p = this.endingVideo.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        this.endingPlayOverlay.classList.add('hidden');
      }).catch(() => {
        if (!this.endingChoiceVisible) {
          this.endingPlayOverlay.classList.remove('hidden');
        }
      });
    }
  }

  private closeEndingVideoModal(): void {
    if (!this.endingVisible) return;
    this.clearEndingCelebrationTimers();
    this.endingVisible = false;
    this.endingManualPreview = false;
    this.endingChoiceVisible = false;
    this.clearFinaleVeilFadeTimer();
    this.finaleWhiteVeil.classList.add('hidden');
    this.finaleWhiteVeil.classList.remove('is-fading-out');
    this.finaleWhiteVeil.style.opacity = '0';
    this.lastFinaleWhiteFade = 0;
    this.endingVideo.pause();
    this.endingChoiceBackdrop.classList.add('hidden');
    this.endingChoiceBackdrop.classList.remove('is-submodal-covered');
    this.endingModal.classList.add('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.handlers.onEndingVideoState?.(false);
    this.syncTitleVisibility();
  }

  private setHomeLoadingState(loading: boolean, btnText?: string, overlayText?: string): void {
    this.titleStartBtn.classList.toggle('is-loading', loading);
    this.titleStartSpinner.classList.toggle('is-active', loading);
    this.homeStageLoadingOverlay.classList.toggle('hidden', !loading);
    if (loading) {
      if (btnText) this.titleStartLabel.textContent = btnText;
      if (overlayText) this.homeStageLoadingText.textContent = overlayText;
    }
  }

  setRunPrepareOverlay(active: boolean, btnText?: string, overlayText?: string): void {
    if (this.currentPhase !== 'title') {
      if (!active) this.setHomeLoadingState(false);
      return;
    }
    this.setHomeLoadingState(active, btnText, overlayText);
    if (!active) {
      this.syncHomeStartButtonForCurrentView();
    }
  }

  private async launchWithSelectedCat(runner: () => void): Promise<void> {
    if (this.homeCatLaunchPending) return;
    if (this.authState.status === 'login_required') {
      this.showToast({
        id: -1,
        text: L(this.loginCopy.requiredZh, this.loginCopy.requiredEn),
        tone: 'warn',
        system: true,
      });
      void this.handlers.onRequestPlatformLogin?.();
      return;
    }
    if (!this.authState.playable || this.authState.status === 'blocked') {
      this.showToast({
        id: -1,
        text: L(
          '当前账号暂不可游玩，请先完成实名或等待可玩时段恢复',
          'Account play status currently restricts starting gameplay',
        ),
        tone: 'danger',
        system: true,
      });
      return;
    }
    const ensure = this.handlers.onEnsureCatReady;
    if (!ensure) {
      runner();
      return;
    }
    this.homeCatLaunchPending = true;
    const catId = CAT_SHOP_ENABLED ? this.progressState.selectedCat : DEFAULT_CAT_ID;
    let showedOverlay = false;
    const overlayTimer = window.setTimeout(() => {
      showedOverlay = true;
      this.setHomeLoadingState(
        true,
        L('正在准备小猫…', 'Loading cat…'),
        L('正在唤醒出战小猫…', 'Waking up your cat…'),
      );
    }, 60);
    try {
      await ensure(catId);
    } finally {
      window.clearTimeout(overlayTimer);
      this.homeCatLaunchPending = false;
      if (showedOverlay) {
        this.setHomeLoadingState(false);
        this.syncHomeStartButtonForCurrentView();
      }
    }
    runner();
  }

  private setHomeView(view: 'mode' | 'stage'): void {
    const request = ++this.homeViewRequest;
    if (view === 'stage') {
      void this.ensurePregameBlindbox();
    }
    if (view === 'stage' && !this.levelCarousel.isArtReady()) {
      // 保留可交互的模式封面并展示明显 Loading 动画，直到当前存档关卡和邻卡解码完成。
      this.modeSelector.root.setAttribute('aria-busy', 'true');
      this.setHomeLoadingState(
        true,
        L('正在加载关卡…', 'Loading stages…'),
        L('正在布置街巷关卡…', 'Preparing alley stages…'),
      );
      void this.levelCarousel.prepareForDisplay().then(() => {
        if (request !== this.homeViewRequest) return;
        this.modeSelector.root.removeAttribute('aria-busy');
        this.setHomeLoadingState(false);
        if (this.currentPhase === 'title' && !this.titleModal.classList.contains('hidden')) {
          this.setHomeView('stage');
        } else {
          this.syncHomeStartButtonForCurrentView();
        }
      });
      return;
    }
    this.modeSelector.root.removeAttribute('aria-busy');
    this.setHomeLoadingState(false);
    this.homeView = view;
    this.titleModal.dataset.homeView = view;
    this.modeSelector.setVisible(view === 'mode');
    this.stageWrap.classList.toggle('hidden', view !== 'stage');
    this.syncHomeStartButtonForCurrentView();
    this.syncTitleBackdropLighting(true);
    this.focusDefaultTitleTargetIfGamepad(true);
  }

  private returnToHomeLevelCard(level: number): void {
    this.handlers.onReturnTitle();
    this.levelCarousel.focusLevel(level);
    this.setHomeView('stage');
  }

  private syncHomeStartButtonForCurrentView(): void {
    if (this.homeView === 'mode') {
      const mode = this.modeSelector.getSelectedMode();
      if (mode === 'endless') {
        this.titleStartBtn.classList.remove('is-locked');
        this.titleStartBtn.classList.add('is-finale', 'is-endless');
        this.titleStartBg.src = HOME_UI_ART.btnOrangeWood;
        const text = L('开启无限模式', 'Start Endless');
        this.titleStartLabel.textContent = text;
        this.titleStartBtn.setAttribute('aria-label', text);
        return;
      }
      this.titleStartBtn.classList.remove('is-endless');
      const lv = this.progressState.currentLevel;
      this.syncHomeStartButton(
        lv,
        this.levelCarousel.isLevelUnlocked(lv),
        this.levelCarousel.isLevelCleared(lv),
      );
      return;
    }

    this.titleStartBtn.classList.remove('is-endless');
    const activeLv = this.levelCarousel.getActiveLevel();
    this.syncHomeStartButton(
      activeLv,
      this.levelCarousel.isLevelUnlocked(activeLv),
      this.levelCarousel.isLevelCleared(activeLv),
    );
  }

  private syncTitlePreviewTod(level: number): void {
    this.titleModal.dataset.previewTod = level >= 10 ? 'dusk' : level >= 7 ? 'sunset' : 'day';
  }

  private syncHomeStartButton(level: number, unlocked: boolean, cleared: boolean): void {
    const isFinale = level >= TOTAL_LEVELS;
    this.titleStartBtn.classList.toggle('is-locked', !unlocked);
    this.titleStartBtn.classList.toggle('is-finale', unlocked && isFinale);
    if (!unlocked) {
      this.titleStartBg.src = HOME_UI_ART.btnOrangeWood;
      this.titleStartLabel.textContent = L('暂未解锁', 'Locked');
      this.titleStartBtn.setAttribute('aria-label', L(`第 ${level} 关暂未解锁`, `Level ${level} locked`));
    } else if (isFinale) {
      this.titleStartBg.src = HOME_UI_ART.btnOrangeWood;
      const text = cleared ? L(`再刷第 ${level} 关`, 'Replay Finale') : L(`冲刺第 ${level} 关`, 'Play Finale');
      this.titleStartLabel.textContent = text;
      this.titleStartBtn.setAttribute('aria-label', text);
    } else {
      this.titleStartBg.src = HOME_UI_ART.btnGreenWood;
      const text = cleared
        ? L(`再玩第 ${level} 关`, `Replay Lv.${level}`)
        : L(`开始第 ${level} 关`, `Play Stage ${level}`);
      this.titleStartLabel.textContent = text;
      this.titleStartBtn.setAttribute('aria-label', text);
    }
  }

  private isGamepadConnectedOrActive(): boolean {
    const dev = this.input.getActiveDevice();
    if (dev === 'xbox' || dev === 'playstation') return true;
    try {
      const pads = navigator.getGamepads?.();
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i]?.connected) return true;
        }
      }
    } catch {
      /* 忽略环境禁用 Gamepad API 异常 */
    }
    return false;
  }

  private focusDefaultTitleTargetIfGamepad(force = false): void {
    if (!this.isGamepadConnectedOrActive()) return;
    if (
      this.currentPhase !== 'title' ||
      this.titleModal.classList.contains('hidden') ||
      (this.catShop?.isVisible() ?? false) ||
      (this.leaderboard?.isVisible() ?? false) ||
      (this.achievementsPanel?.isVisible() ?? false) ||
      this.settingsVisible ||
      this.endingVisible
    ) {
      return;
    }
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (
      !force &&
      active &&
      active !== document.body &&
      this.titleModal.contains(active) &&
      isElementVisibleForFocus(active)
    ) {
      return;
    }
    if (this.homeView === 'mode') {
      const cardBtn = this.modeSelector.root.querySelector<HTMLElement>(
        `[data-qa="mode-card-${this.modeSelector.getSelectedMode()}"]`,
      );
      if (cardBtn && isElementVisibleForFocus(cardBtn)) {
        cardBtn.focus();
      }
    } else if (isElementVisibleForFocus(this.titleStartBtn)) {
      this.titleStartBtn.focus();
    }
  }

  private syncTitleVisibility(): void {
    const shouldShow =
      this.currentPhase === 'title' &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !(this.wantedPoster?.isVisible() ?? false) &&
      !this.familyNest.isVisible() &&
      !(this.pregameBlindbox?.isVisible() ?? false) &&
      !(this.dailySpecialModal?.isVisible() ?? false) &&
      !(this.roguelikeDraft?.isVisible() ?? false) &&
      !this.settingsVisible &&
      !this.endingVisible;
    this.familyNest.setCornerVisible(shouldShow);
    if (!shouldShow && this.modeSelector.root.hasAttribute('aria-busy')) {
      this.homeViewRequest++;
      this.modeSelector.root.removeAttribute('aria-busy');
      this.setHomeLoadingState(false);
      this.syncHomeStartButtonForCurrentView();
    }
    if (shouldShow) {
      if (this.titleLeaveTimer !== null) {
        window.clearTimeout(this.titleLeaveTimer);
        this.titleLeaveTimer = null;
      }
      this.titleModal.classList.remove('is-leaving', 'hidden');
      this.syncTitleLogoDecorations();
      this.focusDefaultTitleTargetIfGamepad();
    } else if (this.currentPhase === 'playing' && !this.titleModal.classList.contains('hidden')) {
      if (!this.titleModal.classList.contains('is-leaving')) {
        this.titleModal.classList.add('is-leaving');
        if (this.titleLeaveTimer !== null) window.clearTimeout(this.titleLeaveTimer);
        this.titleLeaveTimer = window.setTimeout(() => {
          this.titleLeaveTimer = null;
          this.titleModal.classList.add('hidden');
          this.titleModal.classList.remove('is-leaving');
        }, 120);
      }
    } else {
      if (this.titleLeaveTimer !== null) {
        window.clearTimeout(this.titleLeaveTimer);
        this.titleLeaveTimer = null;
      }
      this.titleModal.classList.remove('is-leaving');
      this.titleModal.classList.add('hidden');
    }
    this.syncTitleBackdropLighting(shouldShow);
    this.syncModalInertState();
  }

  private syncTitleBackdropLighting(titleVisibleNow: boolean): void {
    const forceDaylight =
      this.currentPhase === 'title' && (!titleVisibleNow || this.homeView !== 'stage');
    this.handlers.onSetBackdropDaylight?.(forceDaylight);
  }

  getRosterUiState(): {
    shopVisible: boolean;
    shopListedCats: CatId[];
    leaderboardVisible: boolean;
  } {
    return {
      shopVisible: CAT_SHOP_ENABLED ? (this.catShop?.isVisible() ?? false) : false,
      shopListedCats: CAT_SHOP_ENABLED ? (this.catShop?.getListedCatIds() ?? []) : [],
      leaderboardVisible: this.leaderboard?.isVisible() ?? false,
    };
  }

  applyLocale(): void {
    const en = getLocale() === 'en';
    const fishLabel = CAT_SHOP_ENABLED
      ? L('可用鲜鱼', 'Fish Available')
      : L('鲜鱼库存', 'Fish Stash');

    const kb = this.settingsState.keyBindings;
    const tMode = this.settingsState.touchControlsMode ?? 'auto';
    this.settingsTouchModeVal.textContent =
      tMode === 'on'
        ? L('开启', 'On')
        : tMode === 'off'
          ? L('关闭', 'Off')
          : L('自动', 'Auto');
    this.settingsTouchModeBtn.setAttribute(
      'aria-label',
      L(
        `切换屏幕触控按键（当前：${this.settingsTouchModeVal.textContent}）`,
        `Toggle Touch Controls (Current: ${this.settingsTouchModeVal.textContent})`,
      ),
    );
    const dict: Record<string, string> = {
      'hud-hate': L('商贩怒气', 'Vendor Heat'),
      'hud-escape': L('追兵距离', 'Chase gap'),
      'final-ten': L('最后冲刺', 'FINAL SPRINT'),
      'wall-left-pc': `← ${formatKeyCodeLabel(kb.moveLeft)}`,
      'wall-right-pc': `${formatKeyCodeLabel(kb.moveRight)} →`,
      'wall-drop-pc': L(`${formatKeyCodeLabel(kb.dropWall)} 下墙`, `${formatKeyCodeLabel(kb.dropWall)} Drop`),
      'home-rank-tag': L('排行', 'Ranks'),
      'home-ach-tag': L('成就', 'Badges'),
      'home-shop-tag': L('猫舍', 'Cats'),
      'home-settings-tag': L('设置', 'Settings'),
      'clear-record-text': L('新纪录', 'NEW BEST'),
      'ending-skip': L('跳过', 'Skip'),
      'ending-badge-text': L('第 10 关 · 终章通关', 'STAGE 10 · FINALE'),
      'ending-title': L('回家开饭啦！', 'Home for Dinner!'),
      'ctx-lost-badge': L('画面渲染中断', 'Graphics Context Lost'),
      'ctx-lost-title': L('正在尝试恢复画面', 'Trying to restore display'),
      'ctx-lost-reason': L(
        '设备图形上下文暂时断开，若未自动恢复可点击下方按钮重新加载。',
        'WebGL context disconnected. Reload below if it does not recover automatically.',
      ),
      'ctx-lost-btn': L('重新加载', 'Reload Game'),
    };

    const roots = [
      this.hudBar,
      this.finalTenLayer,
      this.titleModal,
      this.clearModal,
      this.endingModal,
      this.overModal,
      this.contextLostModal,
    ];
    for (const root of roots) {
      root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key && key in dict) {
          el.textContent = dict[key];
        }
      });
    }

    // 活封面大字 SVG Logo（Q 版艺术字，中英无缝排版）
    const logoWrap = this.titleModal.querySelector<HTMLElement>('.title-logo-wrap');
    if (logoWrap) {
      logoWrap.setAttribute('aria-label', en ? 'Fishy Cat' : '爱吃鱼的猫 Fishy Cat');
    }
    this.titleModal.querySelectorAll<SVGTextElement>('[data-role="title-logo-text"]').forEach((t) => {
      t.textContent = en ? 'FISHY CAT' : '爱吃鱼的猫';
      t.setAttribute('font-size', en ? '94' : '96');
      t.setAttribute('font-weight', en ? '700' : '400');
      t.setAttribute('letter-spacing', en ? '4' : '5');
    });
    this.syncTitleLogoDecorations();

    // 活封面角标与辅助按钮无障碍提示
    const walletBadge = this.titleModal.querySelector<HTMLElement>('[data-role="title-wallet-badge"]');
    if (walletBadge) {
      walletBadge.setAttribute('aria-label', fishLabel);
      walletBadge.setAttribute('title', fishLabel);
    }
    const shopTip = L('猫舍换猫', 'Cat Shelter');
    this.homeShopBtn.setAttribute('aria-label', shopTip);
    this.homeShopBtn.setAttribute('title', shopTip);
    const rankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]');
    if (rankBtn) {
      const rankTip = L('排行榜', 'Leaderboard');
      rankBtn.setAttribute('aria-label', rankTip);
      rankBtn.setAttribute('title', rankTip);
    }
    const achBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-achievements"]');
    if (achBtn) {
      const achTip = L('成就徽章', 'Achievements');
      achBtn.setAttribute('aria-label', achTip);
      achBtn.setAttribute('title', achTip);
    }
    const metaBar = this.titleModal.querySelector<HTMLElement>('[data-role="title-meta-bar"]');
    if (metaBar) {
      metaBar.setAttribute('aria-label', L('快捷入口', 'Quick Menu'));
    }

    const settingsIconBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-settings"]');
    if (settingsIconBtn) {
      const tip = L('设置与语言', 'Settings & Language');
      settingsIconBtn.setAttribute('aria-label', tip);
      settingsIconBtn.setAttribute('title', tip);
    }
    this.applySettingsModalLocale();
    this.refreshControlsHint();

    // 更新全部大号纯图标圆钮的无障碍提示（绝不覆盖按钮内 SVG 图标）
    const setIconBtnTip = (root: HTMLElement, qa: string, tip: string): void => {
      const btn = root.querySelector<HTMLButtonElement>(`[data-qa="${qa}"]`);
      if (btn) {
        btn.setAttribute('aria-label', tip);
        btn.setAttribute('title', tip);
      }
    };
    setIconBtnTip(this.clearModal, 'clear-back', L('返回选关', 'Levels'));
    setIconBtnTip(this.clearModal, 'clear-replay', L('重玩本关', 'Replay Stage'));
    this.clearModal
      .querySelector<HTMLElement>('[data-role="clear-stars-stage"]')
      ?.setAttribute('aria-label', L('通关星级评价', 'Stage Star Rating'));
    this.endingModal
      .querySelector<HTMLElement>('[data-role="ending-stars-stage"]')
      ?.setAttribute('aria-label', L('终章星级评价', 'Finale Star Rating'));
    this.clearNextBtnText.textContent = L('下一关', 'Next Level');
    const wantedShortLabel = L('晒战绩', 'Share');
    const wantedAriaTip = L('分享菜市场通缉令海报', 'Share Market Wanted Poster');
    const syncWantedShareBtn = (btn: HTMLButtonElement, role: string): void => {
      const span = btn.querySelector<HTMLElement>(`[data-role="${role}"]`);
      if (span) span.textContent = wantedShortLabel;
      btn.setAttribute('aria-label', wantedAriaTip);
      btn.setAttribute('title', wantedAriaTip);
    };
    syncWantedShareBtn(this.clearWantedBtn, 'wanted-btn-clear');
    syncWantedShareBtn(this.endingWantedBtn, 'wanted-btn-ending');
    syncWantedShareBtn(this.overWantedBtn, 'wanted-btn-over');
    setIconBtnTip(
      this.overModal,
      'over-back',
      this.lastHudMode === 'endless' ? L('返回首页', 'Home') : L('返回选关', 'Levels'),
    );
    setIconBtnTip(this.endingModal, 'ending-replay-video', L('重播结局', 'Replay Ending'));
    setIconBtnTip(this.endingModal, 'ending-home', L('返回首页', 'Home'));

    // 结局模式选择主按钮、跳过按钮与播放按钮标签
    this.endingPlayOverlay.setAttribute('aria-label', L('播放结局视频', 'Play ending video'));
    this.endingSkipBtn.setAttribute('aria-label', L('跳过结局视频', 'Skip ending video'));
    const endingEndlessLabel = this.endingModal.querySelector<HTMLElement>('[data-role="ending-endless-label"]');
    if (endingEndlessLabel) {
      endingEndlessLabel.textContent = L('开启无限模式', 'Start Endless');
    }
    this.syncBackToModesButtonLabel();
    this.homeLoginLabelEl.textContent = L(this.loginCopy.buttonZh, this.loginCopy.buttonEn);
    this.syncAdButtons(this.lastHud ?? undefined);
    this.syncEndingAdButton(this.lastHud ?? undefined);

    const helpTip = L('查看本关规则演示', 'Watch Stage Rule Demo');
    this.hudHelpBtn.setAttribute('aria-label', helpTip);
    this.hudHelpBtn.setAttribute('title', helpTip);

    this.hudExitBtn.setAttribute('aria-label', L('暂停游戏', 'Pause Game'));
    this.hudExitBtn.setAttribute('title', L('暂停（Esc / P）', 'Pause (Esc / P)'));
    const pauseTitleText = L('游戏暂停', 'Paused');
    this.pauseExitTitle.textContent = pauseTitleText;
    this.pauseExitTitle.setAttribute('data-text', pauseTitleText);
    this.pauseExitCancelLabel.textContent = L('继续游玩', 'Resume');
    this.pauseRestartLabel.textContent = L('重开本关', 'Restart');
    this.pauseSettingsLabel.textContent = L('设置', 'Settings');
    this.refreshPauseExitContent();

    this.syncSoundMutedUi(this.soundMuted);

    // 级联刷新各子模块
    this.modeSelector.applyLocale();
    this.levelCarousel.applyLocale();
    this.catShop?.applyLocale();
    this.leaderboard?.applyLocale();
    this.achievementsPanel?.applyLocale();
    this.wantedPoster?.applyLocale();
    this.familyNest.applyLocale();
    this.pregameBlindbox?.applyLocale();
    this.roguelikeDraft?.applyLocale();
    this.dailySpecialModal?.applyLocale();
    this.guideOverlay.applyLocale();

    this.setProgressState(this.progressState);
    if (this.endingVisible) {
      this.renderEndingStats(this.lastHud ?? undefined);
    }
    if (this.lastHud) {
      this.lastStartCountdown = -1;
      this.update(this.lastHud);
    }
  }

  private syncBackToModesButtonLabel(): void {
    const backTip = L('返回模式选择', 'Back to Modes');
    this.backToModesBtn.setAttribute('aria-label', backTip);
    this.backToModesBtn.setAttribute('title', backTip);
    this.backToModesBtn.innerHTML = `${stallCircleIconSvg('back')}<span class="home-mode-back-label">${L('模式', 'Modes')}</span>`;
  }

  private getAffordableLockedCatIds(state: PlayerProgressState): CatId[] {
    if (!CAT_SHOP_ENABLED) return [];
    const out: CatId[] = [];
    for (const c of SHOP_CAT_LIST) {
      if (!state.unlockedCats.includes(c.id) && c.price > 0 && state.fishBalance >= c.price) {
        out.push(c.id);
      }
    }
    return out;
  }

  private syncShopRedDot(): void {
    const showDot = this.getAffordableLockedCatIds(this.progressState).some(
      (id) => !this.seenAffordableShopCats.has(id),
    );
    this.homeShopBtn.classList.toggle('is-affordable', showDot);
  }

  private syncAfterPanelLayout(): void {
    this.syncTitleVisibility();
    this.syncModalInertState();
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  private onSubOverlayVisibilityChange(): void {
    const subCovered =
      (this.pregameBlindbox?.isVisible() ?? false) ||
      (this.wantedPoster?.isVisible() ?? false) ||
      (this.roguelikeDraft?.isVisible() ?? false) ||
      (this.dailySpecialModal?.isVisible() ?? false);
    this.clearModal.classList.toggle('is-submodal-covered', subCovered);
    this.overModal.classList.toggle('is-submodal-covered', subCovered);
    this.endingChoiceBackdrop.classList.toggle('is-submodal-covered', subCovered);
    this.syncGameplayOverlayMaskState();
    this.syncAfterPanelLayout();
  }

  private ensureCatShop(): Promise<CatShopOverlay | null> {
    if (this.catShop) return Promise.resolve(this.catShop);
    if (this.disposed) return Promise.resolve(null);
    if (!this.catShopPromise) {
      this.catShopPromise = import('./ui/cat-shop')
        .then(({ CatShopOverlay }) => {
          if (this.disposed) return null;
          const shop = new CatShopOverlay(this.panelLayer, {
            onPreloadCat: (catId) => this.handlers.onPreloadCat?.(catId),
            onEnsureCatReady: (catId) => this.handlers.onEnsureCatReady?.(catId) ?? Promise.resolve(true),
            onSelectCat: (catId) => this.handlers.onSelectCat?.(catId) ?? false,
            onRedeemCat: (catId) =>
              this.handlers.onRedeemCat?.(catId) ?? { ok: false, reason: 'not_for_sale', catId },
            onUpgradeTalent: (talentId) =>
              this.handlers.onUpgradeTalent?.(talentId) ?? { ok: false, reason: 'max_level', talentId, level: 0 },
            onWatchFishPackAd: () => this.handlers.onWatchShopFishAd?.() ?? Promise.resolve(false),
            onVisibilityChange: () => this.syncAfterPanelLayout(),
            onNotice: (text, tone) => {
              this.showToast({ id: Date.now(), text, tone });
            },
            onOpenAchievements: () => {
              this.catShop?.close();
              const reqId = ++this.modalOpenSeq;
              void this.ensureAchievements().then((ach) => {
                if (!ach || this.disposed || reqId !== this.modalOpenSeq) return;
                ach.open();
              });
            },
          });
          shop.setProgress(this.progressState);
          shop.setRewardedAdAvailable(this.rewardedAdAvailable);
          shop.setUnlockedAchievementsCount(this.unlockedAchievementIds.length, ACHIEVEMENTS.length);
          shop.applyLocale();
          this.catShop = shop;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return shop;
        })
        .catch(() => {
          this.catShopPromise = null;
          return null;
        });
    }
    return this.catShopPromise;
  }

  private ensureLeaderboard(): Promise<LeaderboardOverlay | null> {
    if (this.leaderboard) return Promise.resolve(this.leaderboard);
    if (this.disposed) return Promise.resolve(null);
    if (!this.leaderboardPromise) {
      this.leaderboardPromise = import('./ui/leaderboard-panel')
        .then(({ LeaderboardOverlay }) => {
          if (this.disposed) return null;
          const panel = new LeaderboardOverlay(this.modalLayer, this.leaderboardService, {
            onReload: () => {
              if (this.handlers.onReload) {
                this.handlers.onReload();
              } else {
                window.location.reload();
              }
            },
            onVisibilityChange: () => this.syncAfterPanelLayout(),
          });
          panel.setProgress(this.progressState);
          panel.applyLocale();
          this.leaderboard = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.leaderboardPromise = null;
          return null;
        });
    }
    return this.leaderboardPromise;
  }

  private ensureAchievements(): Promise<AchievementsOverlay | null> {
    if (this.achievementsPanel) return Promise.resolve(this.achievementsPanel);
    if (this.disposed) return Promise.resolve(null);
    if (!this.achievementsPromise) {
      this.achievementsPromise = import('./ui/achievements-panel')
        .then(({ AchievementsOverlay }) => {
          if (this.disposed) return null;
          const panel = new AchievementsOverlay(this.modalLayer, {
            onVisibilityChange: () => this.syncAfterPanelLayout(),
          });
          panel.setUnlockedIds(this.unlockedAchievementIds);
          panel.applyLocale();
          this.achievementsPanel = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.achievementsPromise = null;
          return null;
        });
    }
    return this.achievementsPromise;
  }

  private ensureWantedPoster(): Promise<WantedPosterOverlay | null> {
    if (this.wantedPoster) return Promise.resolve(this.wantedPoster);
    if (this.disposed) return Promise.resolve(null);
    if (!this.wantedPosterPromise) {
      this.wantedPosterPromise = import('./ui/wanted-poster')
        .then(({ WantedPosterOverlay }) => {
          if (this.disposed) return null;
          const panel = new WantedPosterOverlay(this.modalLayer, this.leaderboardService, {
            onVisibilityChange: () => this.onSubOverlayVisibilityChange(),
            onNotice: (text, tone) => this.showToast({ id: Date.now(), text, tone }),
          });
          panel.applyLocale();
          this.wantedPoster = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.wantedPosterPromise = null;
          return null;
        });
    }
    return this.wantedPosterPromise;
  }

  private ensureDailySpecial(): Promise<DailySpecialOverlay | null> {
    if (this.dailySpecialModal) return Promise.resolve(this.dailySpecialModal);
    if (this.disposed) return Promise.resolve(null);
    if (!this.dailySpecialPromise) {
      this.dailySpecialPromise = import('./ui/daily-special-modal')
        .then(({ DailySpecialOverlay }) => {
          if (this.disposed) return null;
          const panel = new DailySpecialOverlay(this.modalLayer, {
            onStartDaily: (daily) =>
              this.openBlindboxForStart({ kind: 'endless', daily, cancelFallback: 'reopen_daily' }),
            onCancel: () => {
              const fb = this.pendingDailyCancelFallback;
              this.pendingDailyCancelFallback = 'none';
              if (fb === 'restore_ending') {
                if (isElementVisibleForFocus(this.endingEndlessBtn)) {
                  this.endingEndlessBtn.focus({ preventScroll: true });
                }
              } else {
                this.focusDefaultTitleTargetIfGamepad();
              }
            },
            onVisibilityChange: () => this.onSubOverlayVisibilityChange(),
          });
          panel.syncDailyBest(this.progressState.dailyBestFish ?? {}, this.progressState.endlessBestFish ?? 0);
          panel.applyLocale();
          this.dailySpecialModal = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.dailySpecialPromise = null;
          return null;
        });
    }
    return this.dailySpecialPromise;
  }

  private ensurePregameBlindbox(): Promise<PregameBlindboxOverlay | null> {
    if (this.pregameBlindbox) return Promise.resolve(this.pregameBlindbox);
    if (this.disposed) return Promise.resolve(null);
    if (!this.pregameBlindboxPromise) {
      this.pregameBlindboxPromise = import('./ui/pregame-blindbox')
        .then(({ PregameBlindboxOverlay }) => {
          if (this.disposed) return null;
          const panel = new PregameBlindboxOverlay(this.modalLayer, {
            onSpendFish: (amount) => this.handlers.onSpendFish?.(amount) ?? false,
            onWatchAd: () => this.handlers.onWatchBlindboxAd?.() ?? Promise.resolve(false),
            onConfirmRun: (cards) => this.launchFromBlindbox(cards),
            onCancel: () => {
              const pending = this.pendingBlindboxTarget;
              this.pendingBlindboxTarget = null;
              const fallback = pending?.cancelFallback ?? 'none';
              if (fallback === 'reopen_pause') {
                this.openPauseExitModal();
              } else if (fallback === 'resume_playing') {
                this.handlers.onUserPauseChange?.(false);
                this.syncGameplayOverlayMaskState();
              } else if (fallback === 'reopen_daily') {
                this.dailySpecialModal?.open(
                  this.progressState.dailyBestFish,
                  this.progressState.endlessBestFish,
                );
              } else if (fallback === 'restore_clear') {
                if (isElementVisibleForFocus(this.clearNextBtn)) {
                  this.clearNextBtn.focus({ preventScroll: true });
                }
              } else if (fallback === 'restore_over') {
                if (isElementVisibleForFocus(this.overRestartBtn)) {
                  this.overRestartBtn.focus({ preventScroll: true });
                }
              } else if (fallback === 'restore_ending') {
                if (isElementVisibleForFocus(this.endingEndlessBtn)) {
                  this.endingEndlessBtn.focus({ preventScroll: true });
                }
              } else {
                this.focusDefaultTitleTargetIfGamepad();
              }
            },
            onNotice: (text, tone) => this.showToast({ id: -Date.now(), text, tone, system: true }),
            onVisibilityChange: () => this.onSubOverlayVisibilityChange(),
          });
          panel.setFishBalance(this.progressState.fishBalance);
          panel.setAdSupported(this.rewardedAdAvailable);
          panel.applyLocale();
          this.pregameBlindbox = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.pregameBlindboxPromise = null;
          return null;
        });
    }
    return this.pregameBlindboxPromise;
  }

  private ensureRoguelikeDraft(): Promise<RoguelikeDraftOverlay | null> {
    if (this.roguelikeDraft) return Promise.resolve(this.roguelikeDraft);
    if (this.disposed) return Promise.resolve(null);
    if (!this.roguelikeDraftPromise) {
      this.roguelikeDraftPromise = import('./ui/roguelike-draft-modal')
        .then(({ RoguelikeDraftOverlay }) => {
          if (this.disposed) return null;
          const panel = new RoguelikeDraftOverlay(this.modalLayer, {
            onPickCard: (cardId) => {
              this.handlers.onPickRoguelikeCard?.(cardId);
            },
            onVisibilityChange: () => this.onSubOverlayVisibilityChange(),
          });
          panel.applyLocale();
          this.roguelikeDraft = panel;
          if (this.lastViewportW > 0 && this.lastViewportH > 0) {
            this.updateLayout(this.lastViewportW, this.lastViewportH);
          }
          return panel;
        })
        .catch(() => {
          this.roguelikeDraftPromise = null;
          return null;
        });
    }
    return this.roguelikeDraftPromise;
  }

  async preloadSecondaryPanels(): Promise<void> {
    if (this.disposed) return;
    await Promise.all([
      this.ensurePregameBlindbox(),
      this.ensureDailySpecial(),
      this.ensureRoguelikeDraft(),
      this.ensureLeaderboard(),
      this.ensureAchievements(),
      this.ensureWantedPoster(),
      CAT_SHOP_ENABLED ? this.ensureCatShop() : Promise.resolve(null),
    ]);
  }

  private focusActiveCatShopControl(): void {
    const shop = this.catShop;
    if (!shop || !shop.isVisible()) return;
    const shopAction = shop.root.querySelector<HTMLButtonElement>('[data-qa="shop-action"]');
    if (shopAction && !shopAction.disabled && isElementVisibleForFocus(shopAction)) {
      shopAction.focus();
      return;
    }
    const card =
      shop.root.querySelector<HTMLElement>('.shop-cat-card.is-focused') ??
      shop.root.querySelector<HTMLElement>('.shop-cat-card');
    if (card && isElementVisibleForFocus(card)) {
      card.focus();
      return;
    }
    const closeBtn = shop.root.querySelector<HTMLElement>('[data-qa="shop-close"]');
    if (closeBtn && isElementVisibleForFocus(closeBtn)) {
      closeBtn.focus();
    }
  }

  private openCatShop(): void {
    if (!CAT_SHOP_ENABLED) return;
    const reqId = ++this.modalOpenSeq;
    void this.ensureCatShop().then((shop) => {
      if (!shop || this.disposed || reqId !== this.modalOpenSeq) return;
      const affordable = this.getAffordableLockedCatIds(this.progressState);
      if (affordable.length > 0) {
        let changed = false;
        for (const id of affordable) {
          if (!this.seenAffordableShopCats.has(id)) {
            this.seenAffordableShopCats.add(id);
            changed = true;
          }
        }
        if (changed) saveSeenAffordableShopCats(this.seenAffordableShopCats);
      }
      this.syncShopRedDot();
      shop.open();
      if (this.isGamepadConnectedOrActive()) {
        this.focusActiveCatShopControl();
        window.requestAnimationFrame(() => {
          if (!this.catShop?.isVisible() || !this.isGamepadConnectedOrActive()) return;
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          if (!active || !this.catShop.root.contains(active) || !isElementVisibleForFocus(active)) {
            this.focusActiveCatShopControl();
          }
        });
      }
    });
  }

  setUnlockedAchievements(ids: readonly string[]): void {
    this.unlockedAchievementIds = [...ids];
    this.achievementsPanel?.setUnlockedIds(ids);
    this.catShop?.setUnlockedAchievementsCount(ids.length, ACHIEVEMENTS.length);
  }

  private syncWallDropKeycap(): void {
    if (!this.electricWallDropKeycap) return;
    const device = this.input.getActiveDevice();
    const hideKeycap = device === 'touch' || Boolean(this.input.isTouchUiVisible?.());
    this.electricWallDropKeycap.classList.toggle('hidden', hideKeycap);
    if (!hideKeycap) {
      const next = this.input.getWallDropPromptKey();
      if (this.electricWallDropKeycap.textContent !== next) {
        this.electricWallDropKeycap.textContent = next;
      }
    }
  }

  private refreshControlsHint(): void {
    this.syncWallDropKeycap();
    if (!this.controlsHint) return;
    const device: ActiveInputDevice = this.input.getActiveDevice();
    if (device === 'xbox' || device === 'playstation') {
      const hopKey = device === 'playstation' ? '□' : 'X';
      const confirmKey = device === 'playstation' ? '✕' : 'A';
      this.controlsHint.innerHTML = `
        <span class="hint-key-group" data-hint="move"><kbd>L-Stick / D-Pad</kbd></span>
        <span class="hint-key-group" data-hint="hop"><kbd>${hopKey}</kbd><em class="hint-ico-pair" aria-hidden="true">${hudIconHtml('fish', 'hint-ico')}</em><em>${L('跳摊', 'Hop')}</em></span>
        <span class="hint-key-group" data-hint="jump"><kbd>${confirmKey}</kbd><em class="hint-ico-pair" aria-hidden="true">${hudArrowHtml('up', 'hint-arrow')}${hudIconHtml('wall', 'hint-ico')}</em><em>${L('跳墙', 'Wall')}</em></span>
      `;
      return;
    }
    const kb = this.settingsState.keyBindings;
    const leftLbl = formatKeyCodeLabel(kb.moveLeft);
    const rightLbl = formatKeyCodeLabel(kb.moveRight);
    const hopLbl = formatKeyCodeLabel(kb.hopTable);
    const jumpLbl = formatKeyCodeLabel(kb.jumpWall);
    const jumpDisplay = jumpLbl === 'ArrowUp' ? '↑' : `${jumpLbl} / ↑`;
    this.controlsHint.innerHTML = `
      <span class="hint-key-group" data-hint="move"><kbd>${leftLbl} / ←</kbd><kbd>${rightLbl} / →</kbd></span>
      <span class="hint-key-group" data-hint="hop"><kbd>${hopLbl}</kbd><em class="hint-ico-pair" aria-hidden="true">${hudIconHtml('fish', 'hint-ico')}</em><em>${L('跳摊', 'Hop')}</em></span>
      <span class="hint-key-group" data-hint="jump"><kbd>${jumpDisplay}</kbd><em class="hint-ico-pair" aria-hidden="true">${hudArrowHtml('up', 'hint-arrow')}${hudIconHtml('wall', 'hint-ico')}</em><em>${L('跳墙', 'Wall')}</em></span>
    `;
  }

  setProgressState(state: PlayerProgressState): void {
    this.progressState = state;
    this.modeSelector.setProgress(state);
    this.levelCarousel.setProgress(state);
    this.catShop?.setProgress(state);
    this.leaderboard?.setProgress(state);
    this.familyNest.syncCount(Math.max(state.familyMemoriesCount ?? 0, state.highestLevelCleared));
    this.dailySpecialModal?.syncDailyBest(state.dailyBestFish ?? {}, state.endlessBestFish ?? 0);
    this.pregameBlindbox?.setFishBalance(state.fishBalance);

    this.titleWalletLabel.textContent = String(state.fishBalance);
    if (!this.authState.playerAvatar) {
      const avatarCat = state.selectedCat as keyof typeof CAT_AVATAR_ART;
      const avatarSrc = CAT_AVATAR_ART[avatarCat] ?? CAT_AVATAR_ART.yuzi;
      if (this.homePlayerAvatarEl.getAttribute('src') !== avatarSrc) {
        this.homePlayerAvatarEl.src = avatarSrc;
      }
    }

    this.syncHomeStartButtonForCurrentView();
    this.syncShopRedDot();
  }

  setAuthState(next: AuthState): void {
    this.authState = next;
    const needLogin = next.status === 'login_required';
    this.homeLoginBtn.classList.toggle('hidden', !needLogin);
    if (next.playerName) {
      this.setPlayerName(next.playerName);
    } else if (next.playerId) {
      this.setPlayerName(next.playerId);
    } else {
      this.setPlayerName('');
    }
    if (next.playerAvatar) {
      if (this.homePlayerAvatarEl.getAttribute('src') !== next.playerAvatar) {
        this.homePlayerAvatarEl.src = next.playerAvatar;
      }
    } else {
      const avatarCat = this.progressState.selectedCat as keyof typeof CAT_AVATAR_ART;
      const avatarSrc = CAT_AVATAR_ART[avatarCat] ?? CAT_AVATAR_ART.yuzi;
      if (this.homePlayerAvatarEl.getAttribute('src') !== avatarSrc) {
        this.homePlayerAvatarEl.src = avatarSrc;
      }
    }
  }

  setRewardedAdAvailable(available: boolean): void {
    this.rewardedAdAvailable = Boolean(available);
    this.catShop?.setRewardedAdAvailable(this.rewardedAdAvailable);
    this.pregameBlindbox?.setAdSupported(this.rewardedAdAvailable);
    this.syncAdButtons(this.lastHud ?? undefined);
    this.syncEndingAdButton(this.lastHud ?? undefined);
  }

  /** 供 main.ts 触发局内 1.6 秒暖光猫窝喂鱼温情反馈 */
  notifyFamilyMemoryStep(step: number): void {
    this.familyNest.showDeliveryMemoryToast(step);
  }

  private closeSubOverlays(except?: 'wanted' | 'draft' | 'blindbox' | 'daily' | 'nest'): void {
    if (except !== 'wanted') this.wantedPoster?.close();
    if (except !== 'draft') this.roguelikeDraft?.close();
    if (except !== 'blindbox') this.pregameBlindbox?.close();
    if (except !== 'daily') this.dailySpecialModal?.close();
    if (except !== 'nest') this.familyNest.close();
  }

  /** 供 main.ts 在无尽/每日模式存满 5 鱼落地时打开《街头猫王秘籍》三选一 */
  openRoguelikeDraft(
    choices: RoguelikeCardSpec[],
    state: { totalPicked: number; bankedFish: number },
  ): void {
    if (this.pauseExitVisible) {
      this.closePauseExitModal(false);
    }
    this.closeSubOverlays('draft');
    const reqId = ++this.modalOpenSeq;
    void this.ensureRoguelikeDraft().then((draft) => {
      if (!draft || this.disposed || reqId !== this.modalOpenSeq) return;
      draft.open(choices, {
        totalPicked: state.totalPicked,
        bankedFish: state.bankedFish,
        activeStacks: this.lastHud?.cardStacks,
      });
    });
  }

  /** DEV 调试辅助：直接弹出指定 3 张《街头猫王秘籍》用于实机与等尺寸悬浮验证 */
  openDebugRoguelikeDraft(cardIds?: RoguelikeCardId[]): void {
    const ids =
      cardIds && cardIds.length > 0
        ? cardIds.slice(0, 3)
        : (['fish_immunity', 'catnip_spawn', 'high_voltage'] as RoguelikeCardId[]);
    const specs: RoguelikeCardSpec[] = ids.map(
      (id, idx) => getRoguelikeCardSpec(id) ?? ROGUELIKE_CARDS[idx],
    );
    this.openRoguelikeDraft(specs, { totalPicked: 1, bankedFish: 5 });
  }

  private dismissTransientToast(): void {
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    if (this.toastOutTimer !== null) {
      window.clearTimeout(this.toastOutTimer);
      this.toastOutTimer = null;
    }
    this.toastEl.classList.add('hidden');
    this.toastEl.classList.remove('is-in', 'is-in-alt', 'is-out');
  }

  private isGameplayOverlayBlockingHud(): boolean {
    return (this.pregameBlindbox?.isVisible() ?? false) || (this.roguelikeDraft?.isVisible() ?? false);
  }

  private syncGameplayOverlayMaskState(): void {
    const blocked = this.isGameplayOverlayBlockingHud();
    const hud = this.lastHud;
    const cinematicCut = Boolean(hud?.inFinaleCutscene || hud?.bossIntroActive);
    const isPlaying = this.currentPhase === 'playing' && !cinematicCut && !blocked;
    this.hudLayer.classList.toggle('is-overlay-masked', blocked);
    this.hudBar.classList.toggle('hidden', this.currentPhase !== 'playing' || Boolean(hud?.bossIntroActive) || blocked);
    this.controlsHint.classList.toggle(
      'hidden',
      !isPlaying || Boolean(hud?.guide.active) || Boolean(hud?.onWall),
    );
    const showWallDrop = isPlaying && Boolean(hud?.onWall);
    this.electricWallDropBar.classList.toggle('hidden', !showWallDrop);
    if (blocked) {
      this.startCountdownLayer.classList.add('hidden');
      this.finalTenLayer.classList.add('hidden');
      this.electricWallDropBar.classList.add('hidden');
    } else if (isPlaying && hud) {
      this.startCountdownLayer.classList.toggle('hidden', hud.startCountdown < 0);
      this.finalTenLayer.classList.toggle('hidden', !hud.inFinalTenSeconds);
    }
    this.applyZeroHudState();
  }

  private triggerAdvanceToNextLevel(): void {
    this.clearClearCelebrationTimers();
    const curLv = this.lastHud?.level ?? this.lastHudLevel ?? 1;
    const nextLevel = Math.min(TOTAL_LEVELS, Math.max(1, curLv) + 1);
    if (nextLevel <= curLv) {
      this.triggerRestartWithBlindbox('clear');
      return;
    }
    this.openBlindboxForStart({
      kind: 'stage',
      level: nextLevel,
      viaNextLevel: true,
      cancelFallback: 'restore_clear',
    });
  }

  private triggerRestartWithBlindbox(
    origin: 'over' | 'clear' | 'pause' | 'playing_hotkey',
  ): void {
    if (this.pregameBlindbox?.isVisible()) return;
    const hud = this.lastHud;
    const isEndless = (hud?.mode ?? this.lastHudMode) === 'endless';
    const lv = Math.max(1, hud?.level ?? this.lastHudLevel ?? this.progressState.currentLevel);

    // 第 1 关新手教学重开保持零打扰直进
    if (!isEndless && lv <= 1) {
      if (origin === 'pause') this.closePauseExitModal(false);
      if (origin === 'clear') this.clearClearCelebrationTimers();
      this.handlers.onRestart();
      return;
    }

    let cancelFallback: BlindboxCancelFallback = 'none';
    if (origin === 'pause') {
      this.closePauseExitModal(false);
      cancelFallback = 'reopen_pause';
    } else if (origin === 'playing_hotkey') {
      this.handlers.onUserPauseChange?.(true);
      cancelFallback = 'resume_playing';
    } else if (origin === 'clear') {
      this.clearClearCelebrationTimers();
      cancelFallback = 'restore_clear';
    } else if (origin === 'over') {
      cancelFallback = 'restore_over';
    }

    if (isEndless) {
      const daily = this.activeDailySpecial ?? resolveDailySpecialConfig();
      this.openBlindboxForStart({
        kind: 'endless',
        daily,
        viaRestart: true,
        cancelFallback,
      });
      return;
    }

    this.openBlindboxForStart({
      kind: 'stage',
      level: lv,
      viaRestart: true,
      cancelFallback,
    });
  }

  private openEndlessDailyBriefing(cancelFallback: 'none' | 'restore_ending' = 'none'): void {
    this.dismissTransientToast();
    this.closeSubOverlays('daily');
    this.pendingDailyCancelFallback = cancelFallback;
    const reqId = ++this.modalOpenSeq;
    void this.ensureDailySpecial().then((modal) => {
      if (!modal || this.disposed || reqId !== this.modalOpenSeq) return;
      modal.open(
        this.progressState.dailyBestFish,
        this.progressState.endlessBestFish,
      );
    });
  }

  private openBlindboxForStart(
    target:
      | {
          kind: 'stage';
          level?: number;
          viaNextLevel?: boolean;
          viaRestart?: boolean;
          cancelFallback?: BlindboxCancelFallback;
        }
      | {
          kind: 'endless';
          daily?: DailySpecialConfig;
          viaRestart?: boolean;
          cancelFallback?: BlindboxCancelFallback;
        }
      | {
          kind: 'daily';
          daily: DailySpecialConfig;
          viaRestart?: boolean;
          cancelFallback?: BlindboxCancelFallback;
        },
  ): void {
    this.dismissTransientToast();
    this.handlers.onClearTransientPopups?.();
    if (this.pauseExitVisible) {
      this.closePauseExitModal(false);
    }
    this.closeSubOverlays('blindbox');
    this.pendingBlindboxTarget = target;
    // 第 1 关新手教学直接进局，不弹「开局大吉盲盒」；第 2 关起正常开放
    if (target.kind === 'stage' && (target.level ?? this.progressState.currentLevel) <= 1) {
      this.launchFromBlindbox([]);
      return;
    }
    const selectedCat = getCatDefinition(this.progressState.selectedCat);
    let contextZh = '';
    let contextEn = '';
    let cardContext: CardPoolContext;
    if (target.kind === 'endless' || target.kind === 'daily') {
      const daily = target.daily ?? resolveDailySpecialConfig();
      contextZh = `肉鸽无限 · ${daily.theme.nameZh}`;
      contextEn = `Endless · ${daily.theme.nameEn}`;
      cardContext = {
        mode: 'endless',
        hasCatnip: true,
        hasGoldenFish: true,
        catStealCapacity: selectedCat.stealCapacity,
      };
    } else {
      const lv = target.level ?? this.progressState.currentLevel;
      const cfg = getLevelConfig(lv);
      const mech = resolveStageMechanics('stage', lv, 0);
      contextZh = `第 ${cfg.level} 关 · ${cfg.name}`;
      contextEn = `Stage ${cfg.level}`;
      cardContext = {
        mode: 'stage',
        level: lv,
        hasTimer: cfg.timeLimitSec > 0,
        hasCatnip: mech.catnip,
        hasGoldenFish: cfg.hasGoldenFish,
        catStealCapacity: selectedCat.stealCapacity,
      };
    }
    const fishBalance = this.progressState.fishBalance;
    const adSupported = this.rewardedAdAvailable;
    const isRestart = Boolean(target.viaRestart);
    const reqId = ++this.modalOpenSeq;
    void this.ensurePregameBlindbox().then((blindbox) => {
      if (!blindbox || this.disposed || reqId !== this.modalOpenSeq || this.pendingBlindboxTarget !== target) return;
      blindbox.open({
        contextZh,
        contextEn,
        fishBalance,
        adSupported,
        cardContext,
        isRestart,
      });
    });
  }

  private launchFromBlindbox(cards: RoguelikeCardSpec[]): void {
    const target = this.pendingBlindboxTarget;
    this.pendingBlindboxTarget = null;
    if (!target) return;
    if (this.pauseExitVisible) {
      this.closePauseExitModal(false);
    }
    if (document.activeElement instanceof HTMLElement && this.uiStage.root.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    const isEndlessRun = target.kind === 'endless' || target.kind === 'daily';
    const endlessDaily = isEndlessRun ? (target.daily ?? resolveDailySpecialConfig()) : null;
    this.activeDailySpecial = endlessDaily;
    if (this.endingVisible) {
      this.closeEndingVideoModal();
    }
    const launchOpts: RunLaunchOptions = {
      blindboxCards: cards.slice(0, 1).map((c) => c.id),
      dailySpecial: endlessDaily,
    };
    if (target.viaRestart) {
      this.handlers.onRestart(launchOpts);
      return;
    }
    if (target.kind === 'daily' || target.kind === 'endless') {
      void this.launchWithSelectedCat(() => this.handlers.onStartEndless(launchOpts));
    } else if (target.viaNextLevel) {
      this.handlers.onNextLevel(launchOpts);
    } else {
      void this.launchWithSelectedCat(() => this.handlers.onStart(target.level, launchOpts));
    }
  }

  private openWantedPosterFromLastHud(clearedOverride?: boolean): void {
    this.closeSubOverlays('wanted');
    const hud = this.lastHud;
    const catId = (hud?.catId ?? this.progressState.selectedCat ?? DEFAULT_CAT_ID) as CatId;
    const input: WantedPosterInput = {
      mode: hud?.mode ?? 'stage',
      level: hud?.level ?? this.lastHudLevel ?? 1,
      levelName: hud?.levelName ?? getLevelConfig(this.lastHudLevel ?? 1).name,
      catId,
      fishEaten: hud?.levelFishEaten ?? 0,
      goldenFishStolen: hud?.goldenFishStolen ?? 0,
      fishLostCount: hud?.fishLostCount ?? 0,
      netCounters: hud?.netCounters ?? 0,
      produceHits: hud?.produceHits ?? 0,
      catnipKnocks: hud?.catnipKnocks ?? 0,
      outrageCount: hud?.outrageCount ?? 0,
      shockedThisRun: Boolean(hud?.shockedThisRun),
      bestSingleHaul: hud?.bestSingleHaul ?? 0,
      elapsedMs: hud?.clearTimeMs && hud.clearTimeMs > 0 ? hud.clearTimeMs : (hud?.elapsedMs ?? 0),
      cleared: clearedOverride ?? hud?.phase === 'levelclear',
      isDailySpecial: Boolean(hud?.isDailySpecial),
      dailyThemeName: hud?.dailyThemeName,
    };
    const reqId = ++this.modalOpenSeq;
    void this.ensureWantedPoster().then((poster) => {
      if (!poster || this.disposed || reqId !== this.modalOpenSeq) return;
      poster.open(input);
    });
  }

  private async handleDoubleFishAdClick(runId: number, baseFish: number): Promise<void> {
    if (!this.rewardedAdAvailable || this.adActionBusy || !this.handlers.onWatchDoubleFishAd) return;
    if (runId <= 0 || baseFish <= 0 || this.doubleClaimedRunIds.has(runId)) return;
    this.adActionBusy = true;
    this.syncAdButtons(this.lastHud ?? undefined);
    this.syncEndingAdButton(this.lastHud ?? undefined);
    try {
      const ok = await this.handlers.onWatchDoubleFishAd(runId, baseFish);
      if (ok) {
        this.doubleClaimedRunIds.add(runId);
      }
    } finally {
      this.adActionBusy = false;
      this.syncAdButtons(this.lastHud ?? undefined);
      this.syncEndingAdButton(this.lastHud ?? undefined);
    }
  }

  private async handleReviveAdClick(runId: number): Promise<void> {
    if (!this.rewardedAdAvailable || this.adActionBusy || !this.handlers.onWatchReviveAd) return;
    if (runId <= 0) return;
    this.adActionBusy = true;
    this.syncAdButtons(this.lastHud ?? undefined);
    try {
      await this.handlers.onWatchReviveAd(runId);
    } finally {
      this.adActionBusy = false;
      this.syncAdButtons(this.lastHud ?? undefined);
    }
  }

  private syncAdButtons(hud?: HudSnapshot): void {
    if (!this.clearAdDoubleBtn || !this.overAdReviveBtn || !this.overAdDoubleBtn) return;
    const runId = hud?.runId ?? 0;
    const isClear = hud?.phase === 'levelclear' && !hud.hasEndingVideo;
    const clearClaimed = runId > 0 && this.doubleClaimedRunIds.has(runId);
    const clearBaseFish = Math.max(0, this.clearTargetRewardFish);
    const showClearAd = this.rewardedAdAvailable && Boolean(this.handlers.onWatchDoubleFishAd) && isClear && runId > 0 && clearBaseFish > 0;
    this.clearAdDoubleBtn.classList.toggle('hidden', !showClearAd);
    this.clearAdDoubleBtn.disabled = !showClearAd || clearClaimed || this.adActionBusy;
    this.clearAdDoubleBtn.classList.toggle('is-claimed', clearClaimed);
    const clearLabelEl = this.clearAdDoubleBtn.querySelector<HTMLSpanElement>('[data-role="ad-double-clear-label"]');
    if (clearLabelEl) {
      clearLabelEl.textContent = clearClaimed
        ? L(`已额外领取 +${clearBaseFish} 鲜鱼`, `Claimed +${clearBaseFish} Bonus Fish`)
        : this.adActionBusy
          ? L('激励视频播放中…', 'Watching Ad…')
          : L(`观看激励视频 · 再领 +${clearBaseFish} 条鲜鱼（双倍）`, `Watch Ad · +${clearBaseFish} Fish (2x)`);
    }

    const isOver = hud?.phase === 'gameover';
    const isEndless = hud?.mode === 'endless';
    const canRevive = this.rewardedAdAvailable && Boolean(this.handlers.onWatchReviveAd) && isOver && runId > 0 && Boolean(hud?.canRevive);
    this.overAdReviveBtn.classList.toggle('hidden', !canRevive);
    this.overAdReviveBtn.disabled = !canRevive || this.adActionBusy;
    const reviveLabelEl = this.overAdReviveBtn.querySelector<HTMLSpanElement>('[data-role="ad-revive-label"]');
    if (reviveLabelEl) {
      reviveLabelEl.textContent = this.adActionBusy
        ? L('激励视频播放中…', 'Watching Ad…')
        : isEndless
          ? L('观看激励视频 · 清除追兵复活', 'Watch Ad · Revive & Clear Chasers')
          : L('观看激励视频 · 复活续关 (+20秒)', 'Watch Ad · Revive (+20s)');
    }

    const endlessBaseFish = Math.max(0, hud?.levelFishEaten ?? 0);
    const endlessClaimed = runId > 0 && this.doubleClaimedRunIds.has(runId);
    const showEndlessDouble =
      this.rewardedAdAvailable &&
      Boolean(this.handlers.onWatchDoubleFishAd) &&
      isOver &&
      Boolean(isEndless) &&
      runId > 0 &&
      endlessBaseFish > 0;
    this.overAdDoubleBtn.classList.toggle('hidden', !showEndlessDouble);
    this.overAdDoubleBtn.disabled = !showEndlessDouble || endlessClaimed || this.adActionBusy;
    this.overAdDoubleBtn.classList.toggle('is-claimed', endlessClaimed);
    const overDoubleLabelEl = this.overAdDoubleBtn.querySelector<HTMLSpanElement>('[data-role="ad-double-endless-label"]');
    if (overDoubleLabelEl) {
      overDoubleLabelEl.textContent = endlessClaimed
        ? L(`已额外领取 +${endlessBaseFish} 鲜鱼`, `Claimed +${endlessBaseFish} Bonus Fish`)
        : this.adActionBusy
          ? L('激励视频播放中…', 'Watching Ad…')
          : L(`观看激励视频 · 再领 +${endlessBaseFish} 条鲜鱼（双倍）`, `Watch Ad · +${endlessBaseFish} Fish (2x)`);
    }
  }

  private syncEndingAdButton(hud?: HudSnapshot): void {
    if (!this.endingAdDoubleBtn) return;
    const runId = hud?.runId ?? 0;
    const baseFish = Math.max(0, (hud?.bankedFish ?? 0) + (hud?.runBonusFish ?? 0));
    const claimed = runId > 0 && this.doubleClaimedRunIds.has(runId);
    const show =
      this.rewardedAdAvailable &&
      Boolean(this.handlers.onWatchDoubleFishAd) &&
      !this.endingManualPreview &&
      hud?.phase === 'levelclear' &&
      Boolean(hud.hasEndingVideo) &&
      runId > 0 &&
      baseFish > 0;
    this.endingAdDoubleBtn.classList.toggle('hidden', !show);
    this.endingAdDoubleBtn.disabled = !show || claimed || this.adActionBusy;
    this.endingAdDoubleBtn.classList.toggle('is-claimed', claimed);
    const labelEl = this.endingAdDoubleBtn.querySelector<HTMLSpanElement>('[data-role="ad-double-ending-label"]');
    if (labelEl) {
      labelEl.textContent = claimed
        ? L(`已额外领取 +${baseFish} 鲜鱼`, `Claimed +${baseFish} Bonus Fish`)
        : this.adActionBusy
          ? L('激励视频播放中…', 'Watching Ad…')
          : L(`观看激励视频 · 再领 +${baseFish} 条鲜鱼（双倍）`, `Watch Ad · +${baseFish} Fish (2x)`);
    }
  }

  setLoginCopy(copy: PlatformLoginCopy): void {
    this.loginCopy = copy;
    this.homeLoginLabelEl.textContent = L(copy.buttonZh, copy.buttonEn);
  }

  setPlayerName(name: string): void {
    const clean = (name || '').trim();
    const isGuest = !clean || clean === '游客' || /^guest$/i.test(clean);
    this.homePlayerPill.classList.toggle('hidden', isGuest);
    if (!isGuest) {
      this.homePlayerNameEl.textContent = clean.startsWith('@') ? clean : `@${clean}`;
    }
  }

  getSettings(): AccessibilityAndAudioSettings {
    return { ...this.settingsState };
  }

  private syncSettingsDisplayValues(): void {
    this.settingsBgmVal.textContent = `${Math.round(this.settingsState.bgmVolume * 100)}%`;
    this.settingsSfxVal.textContent = `${Math.round(this.settingsState.sfxVolume * 100)}%`;
    this.settingsBgmRow?.classList.toggle('is-muted', this.soundMuted);
    this.settingsSfxRow?.classList.toggle('is-muted', this.soundMuted);
    this.settingsBgmRange.disabled = this.soundMuted;
    this.settingsSfxRange.disabled = this.soundMuted;
    const offset = Math.round(this.settingsState.audioOffsetMs || 0);
    this.settingsOffsetVal.textContent = offset > 0 ? `+${offset} ms` : `${offset} ms`;
    this.settingsDeadzoneVal.textContent = `${Math.round((this.settingsState.gamepadDeadzone ?? 0.2) * 100)}%`;
    const kb = this.settingsState.keyBindings;
    const tMode = this.settingsState.touchControlsMode ?? 'auto';
    this.settingsTouchModeVal.textContent =
      tMode === 'on'
        ? L('开启', 'On')
        : tMode === 'off'
          ? L('关闭', 'Off')
          : L('自动', 'Auto');
    this.settingsTouchModeBtn.setAttribute(
      'aria-label',
      L(
        `切换屏幕触控按键（当前：${this.settingsTouchModeVal.textContent}）`,
        `Toggle Touch Controls (Current: ${this.settingsTouchModeVal.textContent})`,
      ),
    );
    for (const action of ['moveLeft', 'moveRight', 'hopTable', 'jumpWall', 'dropWall'] as RemappableAction[]) {
      const btn = this.settingsBindBtns[action];
      const keyEl = btn.querySelector<HTMLElement>(`[data-role="settings-bind-${action}-val"]`);
      const listening = this.listeningBindAction === action;
      btn.classList.toggle('is-listening', listening);
      if (keyEl) {
        keyEl.textContent = listening ? L('请按键…', 'Press Key…') : formatKeyCodeLabel(kb[action]);
      }
    }
  }

  private stopListeningKeyBind(): void {
    if (this.bindCaptureListener) {
      window.removeEventListener('keydown', this.bindCaptureListener, true);
      this.bindCaptureListener = null;
    }
    if (this.listeningBindAction) {
      this.listeningBindAction = null;
      this.syncSettingsDisplayValues();
    }
  }

  private startListeningKeyBind(action: RemappableAction): void {
    if (this.listeningBindAction === action) {
      this.stopListeningKeyBind();
      return;
    }
    this.stopListeningKeyBind();
    this.listeningBindAction = action;
    this.syncSettingsDisplayValues();

    const listener = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const code = normalizeKeyboardCode(event);
      if (code === 'Escape') {
        this.stopListeningKeyBind();
        return;
      }
      const swapped = assignKeyBindingWithSwap(this.settingsState.keyBindings, action, code);
      if (!swapped) {
        this.showToast({
          id: -2,
          text: L('该键为系统保留键，请换一个按键', 'Reserved key — choose another'),
          tone: 'warn',
          system: true,
        });
        return;
      }
      this.settingsState = {
        ...this.settingsState,
        keyBindings: swapped,
      };
      this.stopListeningKeyBind();
      this.syncSettingsControls();
      this.input.setKeyBindings(this.settingsState.keyBindings);
      saveGameSettings(this.settingsState);
      this.handlers.onSettingsChange?.(this.settingsState);
      this.refreshControlsHint();
      this.applyLocale();
    };
    this.bindCaptureListener = listener;
    window.addEventListener('keydown', listener, true);
  }

  private applyZeroHudState(): void {
    const active =
      this.settingsState.zeroHud &&
      this.currentPhase === 'playing' &&
      !this.lastHud?.inFinaleCutscene &&
      !this.lastHud?.guide.active &&
      !this.pauseExitVisible &&
      !this.settingsVisible &&
      !(this.roguelikeDraft?.isVisible() ?? false);
    this.hudLayer.classList.toggle('is-zero-hud', active);
    this.toastLayer.classList.toggle('is-zero-hud', active);
    this.uiStage.root.dataset.cleanView = active ? '1' : '0';
    this.familyNest.setZeroHud(this.settingsState.zeroHud);
  }

  private syncSettingsControls(): void {
    this.settingsBgmRange.value = String(Math.round(this.settingsState.bgmVolume * 100));
    this.settingsSfxRange.value = String(Math.round(this.settingsState.sfxVolume * 100));
    this.settingsFlashToggle.checked = this.settingsState.reduceFlashing;
    this.settingsShakeToggle.checked = this.settingsState.cameraShake;
    this.settingsOffsetRange.value = String(Math.round(this.settingsState.audioOffsetMs || 0));
    this.settingsRelaxedWallToggle.checked = Boolean(this.settingsState.relaxedWallBeat);
    this.settingsEasyParkourToggle.checked = Boolean(this.settingsState.easyParkourMode);
    this.settingsZeroHudToggle.checked = Boolean(this.settingsState.zeroHud);
    this.settingsDeadzoneRange.value = String(Math.round((this.settingsState.gamepadDeadzone ?? 0.2) * 100));
    this.syncSettingsDisplayValues();
    this.applyZeroHudState();
  }

  /** 按当前中/英标题真实字框与目标字（「猫」/「C」）精确对齐猫耳、首字左上小鱼角标与末字右下小猫爪印，避免字数或字体变化后飘移。 */
  private syncTitleLogoDecorations(): void {
    const texts = this.titleLogoSvg?.querySelectorAll<SVGTextElement>('[data-role="title-logo-text"]');
    const topText = texts && texts.length > 0 ? texts[texts.length - 1] : null;
    if (!topText) return;
    try {
      const bb = topText.getBBox();
      if (!Number.isFinite(bb.width) || bb.width <= 120) return;
      const en = getLocale() === 'en';
      const raw = topText.textContent ?? '';
      const earsEl = this.titleLogoSvg.querySelector<SVGGElement>('[data-role="title-ears"]');
      const fishAnchorEl = this.titleLogoSvg.querySelector<SVGGElement>('[data-role="title-fish-anchor"]');
      const pawEl = this.titleLogoSvg.querySelector<SVGGElement>('[data-role="title-paw"]');

      let earCenterX = en ? bb.x + bb.width * 0.705 : bb.x + bb.width - 48;
      try {
        const targetIdx = en
          ? (() => {
              const idx = raw.toUpperCase().lastIndexOf('CAT');
              return idx >= 0 ? idx : Math.min(6, Math.max(0, raw.length - 1));
            })()
          : (() => {
              const idx = raw.lastIndexOf('猫');
              return idx >= 0 ? idx : Math.max(0, raw.length - 1);
            })();
        const cb = topText.getExtentOfChar(targetIdx);
        if (cb && Number.isFinite(cb.width) && cb.width > 8) {
          earCenterX = cb.x + cb.width * 0.5 + (en ? 7 : 0);
        }
      } catch {
        /* 兜底使用字框估算位置 */
      }

      const earTx = Math.round(earCenterX - 112.5);
      const earTy = Math.round(bb.y - (en ? 39 : 46));
      earsEl?.setAttribute('transform', `translate(${earTx} ${earTy})`);

      const fishX = Math.round(bb.x - (en ? 28 : 30));
      const fishY = Math.round(bb.y + (en ? 1 : -1));
      fishAnchorEl?.setAttribute('transform', `translate(${fishX} ${fishY})`);

      const pawX = Math.round(bb.x + bb.width - (en ? 10 : 8));
      const pawY = Math.round(bb.y + bb.height + (en ? 9 : 13));
      pawEl?.setAttribute('transform', `translate(${pawX} ${pawY}) rotate(16)`);
    } catch {
      /* SVG 隐藏或未挂载时保持静态默认位置 */
    }
  }

  private applySettingsModalLocale(): void {
    const title = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-title"]');
    if (title) title.textContent = L('游戏设置', 'Settings');
    const langLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-lang-label"]');
    if (langLabel) langLabel.textContent = L('界面语言', 'Language');
    this.settingsLangVal.innerHTML = `${globeIconSvg('lang-globe-ico')}<span>${getLocale() === 'en' ? 'English' : '简体中文'}</span>${guideSwapSvg('#6b4118')}`;
    this.settingsLangBtn.setAttribute(
      'aria-label',
      getLocale() === 'en' ? 'Switch to Chinese' : '切换为英文',
    );
    const showKeyboardHints = this.platform !== 'mobile' || this.input.getActiveDevice() === 'keyboard';
    const masterSoundLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-master-sound-label"]');
    if (masterSoundLabel) {
      masterSoundLabel.textContent = showKeyboardHints
        ? L('音乐与音效总开关 (M)', 'Master Audio (M)')
        : L('音乐与音效总开关', 'Master Audio');
    }
    const masterSoundDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-master-sound-desc"]');
    if (masterSoundDesc) {
      masterSoundDesc.textContent = showKeyboardHints
        ? L('开启全局音乐与音效（随时按 M 切换静音）', 'Enable all music & SFX (press M anytime to mute)')
        : L('开启全局音乐与音效', 'Enable all music & SFX');
    }
    const bgmLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-bgm-label"]');
    if (bgmLabel) bgmLabel.textContent = L('背景音乐音量', 'Music Volume');
    const sfxLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-sfx-label"]');
    if (sfxLabel) sfxLabel.textContent = L('游戏音效音量', 'SFX Volume');
    const flashLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-flash-label"]');
    if (flashLabel) flashLabel.textContent = L('减少闪烁', 'Reduce Flashing');
    const flashDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-flash-desc"]');
    if (flashDesc) flashDesc.textContent = L('降低触电电弧与强光频闪强度', 'Soften electric arcs & bright flashes');
    const shakeLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-shake-label"]');
    if (shakeLabel) shakeLabel.textContent = L('镜头震动', 'Screen Shake');
    const shakeDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-shake-desc"]');
    if (shakeDesc) shakeDesc.textContent = L('碰撞、冲刺与触电时的画面震感', 'Camera shake on hits & sprints');
    const offsetLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-offset-label"]');
    if (offsetLabel) offsetLabel.textContent = L('节拍延迟校准', 'Rhythm Audio Offset');
    const offsetDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-offset-desc"]');
    if (offsetDesc) offsetDesc.textContent = L('蓝牙耳机声音偏慢时往右调 (+ms)', 'Add +ms for Bluetooth lag');
    const relaxedLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-relaxedwall-label"]');
    if (relaxedLabel) relaxedLabel.textContent = L('宽松墙头节拍', 'Relaxed Wall Beats');
    const relaxedDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-relaxedwall-desc"]');
    if (relaxedDesc) relaxedDesc.textContent = L('适当放宽上墙按键判定容错', 'Wider timing window for wall-top rhythm taps');
    const parkourLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-easyparkour-label"]');
    if (parkourLabel) parkourLabel.textContent = L('轻松跑酷模式', 'Easy Parkour Mode');
    const parkourDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-easyparkour-desc"]');
    if (parkourDesc) {
      parkourDesc.textContent = L(
        '贴近鱼摊自动顺鱼 + 墙上全屏滑屏（移动端默认）',
        'Auto-snatch nearby fish + full-screen wall swipe (default on mobile)',
      );
    }
    const touchModeLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-touch-mode-label"]');
    if (touchModeLabel) touchModeLabel.textContent = L('屏幕触控按键', 'Touch Controls');
    const touchModeDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-touch-mode-desc"]');
    if (touchModeDesc) {
      touchModeDesc.textContent = L(
        '自动模式下将在触屏设备或窄竖屏视口展示虚拟按键',
        'Show soft-clay virtual buttons automatically on touch or narrow portrait screens',
      );
    }
    const zeroLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-zerohud-label"]');
    if (zeroLabel) {
      zeroLabel.textContent = showKeyboardHints
        ? L('纯净无 HUD 模式 (H)', 'Clean View (H)')
        : L('纯净无 HUD 模式', 'Clean View');
    }
    const zeroDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-zerohud-desc"]');
    if (zeroDesc) {
      zeroDesc.textContent = showKeyboardHints
        ? L('隐藏全部屏幕 HUD 享受纯净街景（H 键切换）', 'Hide all screen HUD elements (toggle with H)')
        : L('隐藏全部屏幕 HUD 享受纯净街景', 'Hide all screen HUD elements');
    }
    const dzLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-deadzone-label"]');
    if (dzLabel) dzLabel.textContent = L('手柄摇杆死区', 'Gamepad Stick Deadzone');
    const dzDesc = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-deadzone-desc"]');
    if (dzDesc) dzDesc.textContent = L('摇杆轻微漂移时可适当调高防止误触', 'Raise slightly if stick drift triggers accidental turns');
    const bindsLabel = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-binds-label"]');
    if (bindsLabel) bindsLabel.textContent = L('键盘键位自定义', 'Key Bindings');
    this.settingsBindResetBtn.textContent = L('恢复默认', 'Reset');
    const bindMap: Record<RemappableAction, string> = {
      moveLeft: L('向左跑', 'Move Left'),
      moveRight: L('向右跑', 'Move Right'),
      hopTable: L('跳上鱼摊', 'Hop Stall'),
      jumpWall: L('上墙', 'Climb Wall'),
      dropWall: L('下墙', 'Drop Wall'),
    };
    for (const action of ['moveLeft', 'moveRight', 'hopTable', 'jumpWall', 'dropWall'] as RemappableAction[]) {
      const el = this.settingsModal.querySelector<HTMLElement>(`[data-role="settings-bind-${action}-label"]`);
      if (el) el.textContent = bindMap[action];
    }
    this.syncSettingsDisplayValues();
    this.settingsCloseBtn.textContent = L('完成', 'Done');
    this.settingsCloseXBtn.setAttribute('aria-label', L('关闭设置', 'Close settings'));
    this.settingsCloseXBtn.setAttribute('title', L('关闭（Esc）', 'Close (Esc)'));
  }

  private openSettingsModal(): void {
    if (this.settingsVisible) return;
    this.settingsVisible = true;
    this.syncSettingsControls();
    this.applySettingsModalLocale();
    this.settingsModal.classList.remove('hidden');
    retryBrokenImages(this.settingsModal);
    this.syncTitleVisibility();
    this.applyZeroHudState();
    this.syncModalInertState();
    this.settingsCloseBtn.focus();
  }

  private closeSettingsModal(): void {
    if (!this.settingsVisible) return;
    this.stopListeningKeyBind();
    this.settingsVisible = false;
    this.settingsModal.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement && this.settingsModal.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.syncTitleVisibility();
    this.applyZeroHudState();
    this.syncModalInertState();
    if (this.pauseExitVisible) {
      this.pauseSettingsBtn.focus();
    } else {
      this.focusDefaultTitleTargetIfGamepad();
    }
  }

  private syncModalInertState(): void {
    const scope = this.getTopInteractiveScope();
    const activeRoot = scope?.root ?? null;
    const layers: Array<HTMLElement | null> = [
      this.hudBar,
      this.controlsHint,
      this.titleModal,
      this.clearModal,
      this.overModal,
      this.endingModal,
      this.catShop?.root ?? null,
      this.leaderboard?.root ?? null,
      this.achievementsPanel?.root ?? null,
      this.wantedPoster?.root ?? null,
      this.familyNest.modalRoot,
      this.pregameBlindbox?.root ?? null,
      this.roguelikeDraft?.root ?? null,
      this.dailySpecialModal?.root ?? null,
      this.pauseExitModal,
      this.settingsModal,
      this.contextLostModal,
    ];
    for (const node of layers) {
      if (!node) continue;
      const shouldInert = Boolean(
        activeRoot &&
          node !== activeRoot &&
          !node.contains(activeRoot) &&
          !activeRoot.contains(node),
      );
      if ('inert' in node) {
        node.inert = shouldInert;
      }
      if (shouldInert) {
        node.setAttribute('aria-hidden', 'true');
      } else {
        node.removeAttribute('aria-hidden');
      }
    }
  }

  showAchievementToast(id: AchievementId): void {
    this.achievementQueue.push(id);
    if (!this.achievementActive) {
      this.pumpAchievementToast();
    }
  }

  private pumpAchievementToast(): void {
    const nextId = this.achievementQueue.shift();
    if (!nextId) {
      this.achievementActive = false;
      return;
    }
    const meta = getAchievementMeta(nextId);
    if (!meta) {
      this.pumpAchievementToast();
      return;
    }
    this.achievementActive = true;
    if (this.achievementTimer !== null) window.clearTimeout(this.achievementTimer);
    if (this.achievementOutTimer !== null) window.clearTimeout(this.achievementOutTimer);
    this.achievementToastEl.innerHTML = `
      <span class="ach-ico is-coin" aria-hidden="true"><img class="ach-toast-coin" src="${ACHIEVEMENT_COIN_ART[nextId]}" alt="" draggable="false" /></span>
      <span class="ach-body">
        <span class="ach-kicker">${L('成就解锁', 'ACHIEVEMENT UNLOCKED')}</span>
        <strong class="ach-title">${L(meta.titleZh, meta.titleEn)}</strong>
      </span>
    `;
    this.achievementToastEl.classList.remove('hidden', 'is-leaving');
    this.achievementTimer = window.setTimeout(() => {
      this.achievementToastEl.classList.add('is-leaving');
      this.achievementOutTimer = window.setTimeout(() => {
        this.achievementToastEl.classList.add('hidden');
        this.achievementToastEl.classList.remove('is-leaving');
        this.pumpAchievementToast();
      }, 280);
    }, 3100);
  }

  private readonly onGamepadPause = (): void => {
    if (!this.contextLostModal.classList.contains('hidden')) return;
    if (this.wantedPoster?.isVisible()) {
      this.wantedPoster.close();
      return;
    }
    if (this.familyNest.isVisible()) {
      this.familyNest.close();
      return;
    }
    if (this.pregameBlindbox?.isVisible()) {
      this.pregameBlindbox.cancel();
      return;
    }
    if (this.dailySpecialModal?.isVisible()) {
      this.dailySpecialModal.close();
      return;
    }
    if (this.roguelikeDraft?.isVisible()) return;
    if (this.settingsVisible) {
      this.closeSettingsModal();
      return;
    }
    if (this.pauseExitVisible) {
      this.closePauseExitModal(true);
      return;
    }
    if (
      this.currentPhase === 'playing' &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !this.endingVisible
    ) {
      this.openPauseExitModal();
    }
  };

  private readonly onGamepadDisconnect = (): void => {
    if (
      this.currentPhase === 'playing' &&
      !this.pauseExitVisible &&
      !this.settingsVisible &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !(this.roguelikeDraft?.isVisible() ?? false) &&
      !this.endingVisible &&
      this.contextLostModal.classList.contains('hidden')
    ) {
      this.openPauseExitModal();
      this.showToast({
        id: -1,
        text: L('手柄已断开，游戏已自动暂停', 'Controller disconnected — Game paused'),
        tone: 'warn',
        system: true,
      });
    }
  };

  private getTopInteractiveScope(): {
    kind:
      | 'contextlost'
      | 'wanted'
      | 'draft'
      | 'blindbox'
      | 'family'
      | 'daily'
      | 'settings'
      | 'pause'
      | 'leaderboard'
      | 'achievements'
      | 'shop'
      | 'ending'
      | 'clear'
      | 'over'
      | 'title';
    root: HTMLElement;
    primaryBtn: HTMLElement | null;
  } | null {
    if (!this.contextLostModal.classList.contains('hidden')) {
      return {
        kind: 'contextlost',
        root: this.contextLostModal,
        primaryBtn: this.contextLostModal.querySelector<HTMLElement>('[data-qa="reload-webgl"]'),
      };
    }
    if (this.wantedPoster?.isVisible()) {
      return {
        kind: 'wanted',
        root: this.wantedPoster.root,
        primaryBtn: this.wantedPoster.root.querySelector<HTMLElement>('[data-qa="wanted-save"]'),
      };
    }
    if (this.roguelikeDraft?.isVisible()) {
      return {
        kind: 'draft',
        root: this.roguelikeDraft.root,
        primaryBtn: this.roguelikeDraft.root.querySelector<HTMLElement>('[data-qa="draft-pick-0"]'),
      };
    }
    if (this.pregameBlindbox?.isVisible()) {
      return {
        kind: 'blindbox',
        root: this.pregameBlindbox.root,
        primaryBtn: this.pregameBlindbox.root.querySelector<HTMLElement>('[data-qa="blindbox-skip"]'),
      };
    }
    if (this.familyNest.isVisible()) {
      return {
        kind: 'family',
        root: this.familyNest.modalRoot,
        primaryBtn: this.familyNest.modalRoot.querySelector<HTMLElement>('[data-qa="family-close"]'),
      };
    }
    if (this.dailySpecialModal?.isVisible()) {
      return {
        kind: 'daily',
        root: this.dailySpecialModal.root,
        primaryBtn: this.dailySpecialModal.root.querySelector<HTMLElement>('[data-qa="daily-start-run"]'),
      };
    }
    if (this.settingsVisible) {
      return { kind: 'settings', root: this.settingsModal, primaryBtn: this.settingsCloseBtn };
    }
    if (this.pauseExitVisible) {
      return { kind: 'pause', root: this.pauseExitModal, primaryBtn: this.pauseExitCancelBtn };
    }
    if (this.leaderboard?.isVisible()) {
      return {
        kind: 'leaderboard',
        root: this.leaderboard.root,
        primaryBtn: this.leaderboard.root.querySelector<HTMLElement>('[data-qa="rank-close"]'),
      };
    }
    if (this.achievementsPanel?.isVisible()) {
      return {
        kind: 'achievements',
        root: this.achievementsPanel.root,
        primaryBtn: this.achievementsPanel.root.querySelector<HTMLElement>('[data-qa="ach-close"]'),
      };
    }
    if (this.catShop?.isVisible()) {
      return {
        kind: 'shop',
        root: this.catShop.root,
        primaryBtn: this.catShop.root.querySelector<HTMLElement>('[data-qa="shop-action"]'),
      };
    }
    if (this.endingVisible) {
      const targetBtn = this.endingChoiceVisible ? this.endingEndlessBtn : this.endingSkipBtn;
      return { kind: 'ending', root: this.endingModal, primaryBtn: targetBtn };
    }
    if (this.currentPhase === 'levelclear' && !this.clearModal.classList.contains('hidden')) {
      return { kind: 'clear', root: this.clearModal, primaryBtn: this.clearNextBtn };
    }
    if (this.currentPhase === 'gameover' && !this.overModal.classList.contains('hidden')) {
      return { kind: 'over', root: this.overModal, primaryBtn: this.overRestartBtn };
    }
    if (this.currentPhase === 'title' && !this.titleModal.classList.contains('hidden')) {
      return { kind: 'title', root: this.titleModal, primaryBtn: this.titleStartBtn };
    }
    return null;
  }

  private moveFocusWithinScope(root: HTMLElement, step: 1 | -1): void {
    const items = collectFocusableElements(root);
    if (items.length === 0) return;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const idx = active ? items.indexOf(active) : -1;
    const nextIdx = idx < 0 ? (step > 0 ? 0 : items.length - 1) : (idx + step + items.length) % items.length;
    const target = items[nextIdx];
    target.focus();
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  private readonly onGamepadNav = (event: CustomEvent<{ action: GamepadNavAction }>): void => {
    const action = event.detail?.action;
    if (!action) return;
    if (
      this.currentPhase === 'playing' &&
      !this.pauseExitVisible &&
      !this.settingsVisible &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !(this.wantedPoster?.isVisible() ?? false) &&
      !this.familyNest.isVisible() &&
      !(this.pregameBlindbox?.isVisible() ?? false) &&
      !(this.roguelikeDraft?.isVisible() ?? false) &&
      !(this.dailySpecialModal?.isVisible() ?? false) &&
      !this.endingVisible
    ) {
      return;
    }
    const scope = this.getTopInteractiveScope();
    if (!scope) return;

    if (scope.kind === 'draft') {
      this.roguelikeDraft?.handleGamepadAction(action);
      return;
    }
    if (scope.kind === 'wanted') {
      this.wantedPoster?.handleGamepadAction(action);
      return;
    }
    if (scope.kind === 'family') {
      this.familyNest.handleGamepadAction(action);
      return;
    }
    if (scope.kind === 'blindbox') {
      if ((this.pregameBlindbox?.hasRevealedCards() ?? false) || action === 'back' || action === 'confirm') {
        this.pregameBlindbox?.handleGamepadAction(action);
        return;
      }
    }
    if (scope.kind === 'daily') {
      if (action === 'back' || action === 'confirm') {
        this.dailySpecialModal?.handleGamepadAction(action);
        return;
      }
    }

    if (action === 'back') {
      if (scope.kind === 'settings') {
        this.closeSettingsModal();
      } else if (scope.kind === 'pause') {
        this.closePauseExitModal(true);
      } else if (scope.kind === 'leaderboard') {
        this.leaderboard?.close();
      } else if (scope.kind === 'achievements') {
        this.achievementsPanel?.close();
      } else if (scope.kind === 'shop') {
        this.catShop?.close();
      } else if (scope.kind === 'ending') {
        if (!this.endingChoiceVisible) {
          this.endingVideo.pause();
          this.showEndingChoiceDialog();
        } else if (this.endingManualPreview) {
          this.closeEndingVideoModal();
        }
      } else if (scope.kind === 'title' && this.homeView === 'stage') {
        this.setHomeView('mode');
      }
      return;
    }

    if (action === 'confirm') {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (
        scope.kind === 'shop' &&
        active?.dataset?.qa !== 'shop-close' &&
        (this.catShop?.isPreviewingActiveCat() ?? false)
      ) {
        this.catShop?.close();
        return;
      }
      if (active && scope.root.contains(active) && isElementVisibleForFocus(active)) {
        if (active instanceof HTMLInputElement && active.type === 'range') {
          this.moveFocusWithinScope(scope.root, 1);
          return;
        }
        active.click();
        return;
      }
      if (scope.primaryBtn && isElementVisibleForFocus(scope.primaryBtn)) {
        scope.primaryBtn.focus();
        scope.primaryBtn.click();
      }
      return;
    }

    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (
      active instanceof HTMLInputElement &&
      active.type === 'range' &&
      (action === 'left' || action === 'right')
    ) {
      const step = Math.max(1, Number(active.step) || 5);
      const min = Number(active.min) || 0;
      const max = Number(active.max) || 100;
      const next = Math.max(min, Math.min(max, Number(active.value) + (action === 'right' ? step : -step)));
      active.value = String(next);
      active.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    this.navigateMenuDirection(scope, action, active);
  };

  private navigateMenuDirection(
    scope: {
      kind:
        | 'contextlost'
        | 'wanted'
        | 'draft'
        | 'blindbox'
        | 'family'
        | 'daily'
        | 'settings'
        | 'pause'
        | 'leaderboard'
        | 'achievements'
        | 'shop'
        | 'ending'
        | 'clear'
        | 'over'
        | 'title';
      root: HTMLElement;
    },
    action: 'up' | 'down' | 'left' | 'right',
    active: HTMLElement | null,
  ): void {
    if (scope.kind === 'shop') {
      const shopClose = this.catShop?.root.querySelector<HTMLElement>('[data-qa="shop-close"]') ?? null;
      if (action === 'up') {
        if (shopClose && isElementVisibleForFocus(shopClose)) {
          shopClose.focus();
        }
        return;
      }
      if (action === 'down') {
        this.focusActiveCatShopControl();
        return;
      }
      if (action === 'left' || action === 'right') {
        if (active !== shopClose) {
          this.catShop?.stepPreviewBy(action === 'right' ? 1 : -1);
          this.focusActiveCatShopControl();
          return;
        }
      }
    }

    if (scope.kind === 'title') {
      const topItems = collectFocusableElements(this.homeCornerActions);
      const dockEl = this.titleModal.querySelector<HTMLElement>('[data-role="title-dock"]');
      const botItems = dockEl ? collectFocusableElements(dockEl) : [];
      const inTop = Boolean(active && this.homeCornerActions.contains(active));
      const inBot = Boolean(active && dockEl?.contains(active));

      if (this.homeView === 'mode') {
        const focusSelectedCard = (): void => {
          const sel = this.modeSelector.getSelectedMode();
          const cardBtn = this.modeSelector.root.querySelector<HTMLElement>(`[data-qa="mode-card-${sel}"]`);
          cardBtn?.focus();
        };
        if (inTop) {
          if (action === 'down') {
            focusSelectedCard();
            return;
          }
          if (action === 'left' || action === 'right') {
            const idx = active ? topItems.indexOf(active) : 0;
            if (topItems.length > 0) {
              topItems[(idx + (action === 'right' ? 1 : -1) + topItems.length) % topItems.length].focus();
            }
            return;
          }
        } else if (inBot) {
          if (action === 'up') {
            focusSelectedCard();
            return;
          }
          if (action === 'left' || action === 'right') {
            const idx = active ? botItems.indexOf(active) : 0;
            if (botItems.length > 0) {
              botItems[(idx + (action === 'right' ? 1 : -1) + botItems.length) % botItems.length].focus();
            }
            return;
          }
        } else {
          if (action === 'left' || action === 'right') {
            const nextMode = action === 'right' ? 'endless' : 'stage';
            this.modeSelector.setSelectedMode(nextMode);
            const cardBtn = this.modeSelector.root.querySelector<HTMLElement>(`[data-qa="mode-card-${nextMode}"]`);
            cardBtn?.focus();
            return;
          }
          if (action === 'up' && topItems.length > 0) {
            topItems[0].focus();
            return;
          }
          if (action === 'down') {
            if (isElementVisibleForFocus(this.titleStartBtn)) {
              this.titleStartBtn.focus();
            } else if (botItems.length > 0) {
              botItems[0].focus();
            }
            return;
          }
        }
      } else {
        const inStageFooter = active === this.backToModesBtn;
        if (inTop) {
          if (action === 'down') {
            active?.blur();
            return;
          }
          if (action === 'left' || action === 'right') {
            const idx = active ? topItems.indexOf(active) : 0;
            if (topItems.length > 0) {
              topItems[(idx + (action === 'right' ? 1 : -1) + topItems.length) % topItems.length].focus();
            }
            return;
          }
        } else if (inBot || inStageFooter) {
          if (action === 'up') {
            if (inBot && isElementVisibleForFocus(this.backToModesBtn)) {
              this.backToModesBtn.focus();
            } else {
              active?.blur();
            }
            return;
          }
          if (inStageFooter && action === 'down' && isElementVisibleForFocus(this.titleStartBtn)) {
            this.titleStartBtn.focus();
            return;
          }
        } else {
          if (action === 'left' || action === 'right') {
            this.levelCarousel.stepBy(action === 'right' ? 1 : -1);
            return;
          }
          if (action === 'up' && topItems.length > 0) {
            topItems[0].focus();
            return;
          }
          if (action === 'down') {
            if (isElementVisibleForFocus(this.titleStartBtn)) {
              this.titleStartBtn.focus();
            } else if (botItems.length > 0) {
              botItems[0].focus();
            }
            return;
          }
        }
      }
    }

    this.moveFocusWithinScope(scope.root, action === 'right' || action === 'down' ? 1 : -1);
  };

  private readonly onUiClickTap = (ev: MouseEvent): void => {
    const target = ev.target instanceof HTMLElement ? ev.target : null;
    if (!target) return;
    const ctrl = target.closest<HTMLElement>(
      'button, [role="tab"], [role="button"], .mode3d-slot, .lv3d-slot, .shop-cat-card, input[type="checkbox"]',
    );
    if (!ctrl || ctrl.hasAttribute('disabled') || ctrl.classList.contains('is-locked')) return;
    const qa = ctrl.dataset.qa || '';
    if (
      qa === 'title-start' ||
      qa === 'btn-sound' ||
      qa === 'clear-next' ||
      qa === 'clear-restart' ||
      qa === 'over-restart' ||
      qa === 'shop-action'
    ) {
      return;
    }
    this.handlers.onUiTap?.();
  };

  private hasKeyBindingCode(code: string): boolean {
    return Object.values(this.settingsState.keyBindings).includes(code);
  }

  private readonly onMenuKeyDown = (event: KeyboardEvent): void => {
    const code = normalizeKeyboardCode(event);
    if (code === 'Tab') {
      const scope = this.getTopInteractiveScope();
      if (scope) {
        const items = collectFocusableElements(scope.root);
        if (items.length > 0) {
          event.preventDefault();
          const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          const idx = active ? items.indexOf(active) : -1;
          const dir = event.shiftKey ? -1 : 1;
          let targetEl: HTMLElement;
          if (idx < 0 && dir > 0 && scope.kind === 'title') {
            const preferred =
              (scope.primaryBtn && items.includes(scope.primaryBtn) ? scope.primaryBtn : null) ??
              scope.root.querySelector<HTMLElement>('.lv3d-slot.is-active, .mode3d-slot.is-selected');
            targetEl = preferred && items.includes(preferred) ? preferred : items[0];
          } else {
            const nextIdx =
              idx < 0 ? (dir > 0 ? 0 : items.length - 1) : (idx + dir + items.length) % items.length;
            targetEl = items[nextIdx];
          }
          targetEl.focus();
          this.handlers.onUiTap?.();
          return;
        }
      }
      if (this.currentPhase === 'playing') {
        event.preventDefault();
      }
      return;
    }
    if (event.repeat) return;
    if (!this.contextLostModal.classList.contains('hidden')) return;
    const target = event.target as HTMLElement | null;
    const isTextInput =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox');
    if (isTextInput) return;

    if (code === 'KeyP') {
      if (this.settingsVisible) {
        event.preventDefault();
        this.closeSettingsModal();
        return;
      }
      if (this.pauseExitVisible) {
        event.preventDefault();
        this.closePauseExitModal(true);
        return;
      }
      if (
        this.currentPhase === 'playing' &&
        !(this.catShop?.isVisible() ?? false) &&
        !(this.leaderboard?.isVisible() ?? false) &&
        !(this.achievementsPanel?.isVisible() ?? false) &&
        !(this.roguelikeDraft?.isVisible() ?? false) &&
        !(this.wantedPoster?.isVisible() ?? false) &&
        !this.familyNest.isVisible() &&
        !(this.pregameBlindbox?.isVisible() ?? false) &&
        !(this.dailySpecialModal?.isVisible() ?? false) &&
        !this.endingVisible
      ) {
        event.preventDefault();
        this.openPauseExitModal();
        return;
      }
    }

    if (code === 'Escape') {
      if (this.wantedPoster?.isVisible()) {
        event.preventDefault();
        this.wantedPoster.close();
        return;
      }
      if (this.familyNest.isVisible()) {
        event.preventDefault();
        this.familyNest.close();
        return;
      }
      if (this.pregameBlindbox?.isVisible()) {
        event.preventDefault();
        this.pregameBlindbox.cancel();
        return;
      }
      if (this.dailySpecialModal?.isVisible()) {
        event.preventDefault();
        this.dailySpecialModal.cancel();
        return;
      }
      if (this.roguelikeDraft?.isVisible()) {
        event.preventDefault();
        return;
      }
      if (this.settingsVisible) {
        event.preventDefault();
        this.closeSettingsModal();
        return;
      }
      if (this.pauseExitVisible) {
        event.preventDefault();
        this.closePauseExitModal(true);
        return;
      }
      if (this.leaderboard?.isVisible()) {
        event.preventDefault();
        this.leaderboard.close();
        return;
      }
      if (this.achievementsPanel?.isVisible()) {
        event.preventDefault();
        this.achievementsPanel.close();
        return;
      }
      if (this.catShop?.isVisible()) {
        event.preventDefault();
        this.catShop.close();
        return;
      }
      if (this.endingVisible) {
        event.preventDefault();
        if (!this.endingChoiceVisible) {
          this.endingVideo.pause();
          this.showEndingChoiceDialog();
        } else if (this.endingManualPreview) {
          this.closeEndingVideoModal();
        }
        return;
      }
      if (this.currentPhase === 'playing') {
        event.preventDefault();
        this.openPauseExitModal();
        return;
      }
      if (this.currentPhase === 'title' && this.homeView === 'stage') {
        event.preventDefault();
        this.setHomeView('mode');
        return;
      }
    }

    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      const scope = this.getTopInteractiveScope();
      if (scope) {
        const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const isHoriz = code === 'ArrowLeft' || code === 'ArrowRight';
        const isRangeHoriz =
          target instanceof HTMLInputElement && target.type === 'range' && isHoriz;
        if (!isRangeHoriz) {
          const dockEl =
            scope.kind === 'title' ? this.titleModal.querySelector<HTMLElement>('[data-role="title-dock"]') : null;
          const inTitleAuxBar =
            scope.kind === 'title' &&
            Boolean(activeEl && (this.homeCornerActions.contains(activeEl) || dockEl?.contains(activeEl)));
          // shop 与 title 中部卡片/轮播已自带左右切换监听，仅在顶/底栏或其余弹窗由统一方向导航接管，避免连跳
          const deferToWidgetSelf =
            scope.kind === 'shop' || (scope.kind === 'title' && isHoriz && !inTitleAuxBar);
          if (!deferToWidgetSelf) {
            event.preventDefault();
            if (scope.kind === 'title' && isHoriz && inTitleAuxBar) {
              event.stopImmediatePropagation();
            }
            const navDir =
              code === 'ArrowUp'
                ? 'up'
                : code === 'ArrowDown'
                  ? 'down'
                  : code === 'ArrowLeft'
                    ? 'left'
                    : 'right';
            this.navigateMenuDirection(scope, navDir, activeEl);
            this.handlers.onUiTap?.();
            return;
          }
          this.handlers.onUiTap?.();
        }
      }
    }

    if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON|VIDEO)$/.test(target.tagName)) {
      return;
    }

    if (code === 'KeyM') {
      this.toggleSound(true);
      return;
    }
    if (
      code === 'KeyR' &&
      !event.repeat &&
      this.currentPhase === 'playing' &&
      !this.lastHud?.guide.active &&
      !this.settingsVisible &&
      !this.pauseExitVisible &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !(this.wantedPoster?.isVisible() ?? false) &&
      !this.familyNest.isVisible() &&
      !(this.pregameBlindbox?.isVisible() ?? false) &&
      !(this.roguelikeDraft?.isVisible() ?? false) &&
      !(this.dailySpecialModal?.isVisible() ?? false) &&
      !this.endingVisible &&
      !this.hasKeyBindingCode('KeyR')
    ) {
      event.preventDefault();
      this.handlers.onUiTap?.();
      this.triggerRestartWithBlindbox('playing_hotkey');
      return;
    }
    if (
      code === 'KeyH' &&
      this.currentPhase === 'playing' &&
      !this.lastHud?.guide.active &&
      !this.settingsVisible &&
      !this.pauseExitVisible &&
      !(this.catShop?.isVisible() ?? false) &&
      !(this.leaderboard?.isVisible() ?? false) &&
      !(this.achievementsPanel?.isVisible() ?? false) &&
      !this.endingVisible
    ) {
      event.preventDefault();
      this.settingsState = { ...this.settingsState, zeroHud: !this.settingsState.zeroHud };
      this.syncSettingsControls();
      saveGameSettings(this.settingsState);
      this.handlers.onSettingsChange?.(this.settingsState);
      if (!this.settingsState.zeroHud) {
        this.showToast({
          id: -3,
          text: L('已恢复显示 HUD', 'HUD Restored'),
          tone: 'boost',
          system: true,
        });
      }
      return;
    }
    if (
      this.settingsVisible ||
      this.pauseExitVisible ||
      (this.catShop?.isVisible() ?? false) ||
      (this.leaderboard?.isVisible() ?? false) ||
      (this.achievementsPanel?.isVisible() ?? false) ||
      (this.wantedPoster?.isVisible() ?? false) ||
      this.familyNest.isVisible() ||
      (this.pregameBlindbox?.isVisible() ?? false) ||
      (this.roguelikeDraft?.isVisible() ?? false) ||
      (this.dailySpecialModal?.isVisible() ?? false) ||
      this.endingVisible
    ) {
      return;
    }
    if (this.currentPhase === 'title' && (code === 'Space' || code === 'Enter')) {
      event.preventDefault();
      if (this.homeView === 'mode') {
        if (this.modeSelector.getSelectedMode() === 'endless') {
          this.openEndlessDailyBriefing('none');
        } else {
          this.openBlindboxForStart({ kind: 'stage', level: this.progressState.currentLevel });
        }
      } else {
        this.levelCarousel.startSelectedLevel();
      }
      return;
    }
    if (this.currentPhase === 'levelclear' && !event.repeat && (code === 'Space' || code === 'Enter' || code === 'KeyR')) {
      if (code === 'KeyR') {
        if (this.clearAnimDone) {
          event.preventDefault();
          this.triggerRestartWithBlindbox('clear');
        }
        return;
      }
      event.preventDefault();
      if (!this.clearAnimDone) {
        this.finishClearCelebrationImmediately();
      } else if (this.clearCanAdvanceNext) {
        this.triggerAdvanceToNextLevel();
      } else {
        this.triggerRestartWithBlindbox('clear');
      }
      return;
    }
    if (
      this.currentPhase === 'gameover' &&
      this.overReady &&
      !event.repeat &&
      (code === 'Space' || code === 'Enter' || code === 'KeyR')
    ) {
      event.preventDefault();
      this.triggerRestartWithBlindbox('over');
    }
  };

  isPauseExitVisible(): boolean {
    return this.pauseExitVisible;
  }

  openPauseExitModal(): void {
    if (this.pauseExitVisible || this.currentPhase !== 'playing' || this.lastHud?.inFinaleCutscene) return;
    retryBrokenImages(this.pauseExitModal, 2);
    this.pauseConfirmArmed = false;
    this.pauseExitVisible = true;
    this.refreshPauseExitContent();
    this.pauseExitModal.classList.remove('hidden');
    this.applyZeroHudState();
    this.syncModalInertState();
    this.handlers.onUserPauseChange?.(true);
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
    this.pauseExitCancelBtn.focus();
  }

  closePauseExitModal(resumeGame = true): void {
    if (!this.pauseExitVisible) return;
    this.pauseExitVisible = false;
    this.pauseConfirmArmed = false;
    this.pauseExitModal.classList.add('hidden');
    this.applyZeroHudState();
    this.syncModalInertState();
    if (document.activeElement instanceof HTMLElement && this.pauseExitModal.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    if (resumeGame) {
      this.handlers.onUserPauseChange?.(false);
    }
  }

  private confirmExitRun(): void {
    if (!this.pauseExitVisible) return;
    this.pauseExitVisible = false;
    this.pauseConfirmArmed = false;
    this.pauseExitModal.classList.add('hidden');
    this.syncModalInertState();
    this.handlers.onUserPauseChange?.(false);
    if (this.handlers.onConfirmExitRun) {
      this.handlers.onConfirmExitRun();
    } else {
      this.handlers.onReturnTitle();
    }
  }

  private refreshPauseExitContent(): void {
    const hud = this.lastHud;
    const isEndless = (hud?.mode ?? this.lastHudMode) === 'endless';
    const level = hud?.level ?? this.lastHudLevel;
    const runFish = hud?.levelFishEaten ?? 0;
    const bankedFish = hud?.bankedFish ?? 0;
    const targetFish = hud?.targetFish ?? 1;
    const bonusFish = hud?.pendingBonusFish ?? 0;
    const totalFish = runFish + bonusFish;

    this.pauseExitCard.dataset.mode = isEndless ? 'endless' : 'stage';
    this.pauseExitSubtitle.textContent = isEndless
      ? L('无限模式 · 已暂停', 'Endless · Paused')
      : L(`第 ${level} 关 · 已暂停`, `Stage ${level} · Paused`);

    this.pauseExitConfirmBtn.classList.toggle('is-armed', this.pauseConfirmArmed);
    if (isEndless) {
      this.pauseExitFishLabel.textContent = L('本次可存鲜鱼', 'Fish to Bank');
      this.pauseExitFishVal.textContent = totalFish > 0 ? L(`+${totalFish} 条`, `+${totalFish} fish`) : L('0 条', '0 fish');
      this.pauseExitFishVal.classList.remove('is-loss');
      this.pauseExitFishVal.classList.add('is-save');
      if (bonusFish > 0) {
        this.pauseExitFishSub.textContent = L(`含连送赏金 +${bonusFish}`, `Includes +${bonusFish} bonus`);
        this.pauseExitFishSub.classList.remove('hidden');
      } else {
        this.pauseExitFishSub.textContent = '';
        this.pauseExitFishSub.classList.add('hidden');
      }
      this.pauseExitNotice.classList.remove('is-loss');
      this.pauseExitNotice.classList.add('is-save');
      this.pauseExitNoticeIcon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#2d946e"/><path d="M7.6 12.2l3 3.1 6-6.2" fill="none" stroke="#fffaf0" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      this.pauseExitTip.textContent = totalFish > 0
        ? L(`退出将保留并存入本次 ${totalFish} 条鲜鱼`, `Exit now to bank all ${totalFish} fish`)
        : L('本局暂未获得鲜鱼，可直接返回首页', 'No fish yet — safe to exit');
      this.pauseExitConfirmLabel.textContent = totalFish > 0 ? L('存鱼退出', 'Save & Exit') : L('退出', 'Quit');
    } else if (hud?.isBossLevel) {
      const maxHp = hud.bossMaxHp ?? 10;
      const hits = hud.bossHits ?? 0;
      const bossHp = hud.bossHp ?? maxHp;
      this.pauseExitFishLabel.textContent = L('总管削血进度', 'Boss HP');
      this.pauseExitFishVal.textContent = `${hits}/${maxHp}`;
      this.pauseExitFishVal.classList.remove('is-save');
      this.pauseExitFishVal.classList.add('is-loss');
      this.pauseExitFishSub.textContent = L(`鱼市总管剩余血量 ${bossHp}/${maxHp}`, `Boss HP left: ${bossHp}/${maxHp}`);
      this.pauseExitFishSub.classList.remove('hidden');
      this.pauseExitNotice.classList.remove('is-save');
      this.pauseExitNotice.classList.add('is-loss');
      this.pauseExitNoticeIcon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.4c.7 0 1.4.4 1.8 1.05l8.3 14.3A2.1 2.1 0 0 1 20.3 21H3.7a2.1 2.1 0 0 1-1.8-3.25l8.3-14.3C10.6 2.8 11.3 2.4 12 2.4Z" fill="#e25238"/><rect x="10.8" y="8.2" width="2.4" height="6.2" rx="1.2" fill="#fffaf0"/><circle cx="12" cy="17.1" r="1.4" fill="#fffaf0"/></svg>`;
      this.pauseExitTip.textContent = this.pauseConfirmArmed
        ? L('再次点击确认退出，将清空本关进度！', 'Click once more to forfeit Boss progress!')
        : L('中途退出将重置本关 Boss 血条与战果', 'Quitting mid-stage resets Boss HP and run progress');
      this.pauseExitConfirmLabel.textContent = this.pauseConfirmArmed
        ? L('确认放弃？', 'Forfeit?')
        : L('退出', 'Quit');
    } else {
      this.pauseExitFishLabel.textContent = L('本局鲜鱼', 'Stage Fish');
      this.pauseExitFishVal.textContent = L(`${totalFish} 条`, `${totalFish} fish`);
      this.pauseExitFishVal.classList.remove('is-save');
      this.pauseExitFishVal.classList.add('is-loss');
      if (targetFish > 0) {
        const subText = bonusFish > 0
          ? L(`已送回 ${bankedFish}/${targetFish} · 赏金 +${bonusFish}`, `Banked ${bankedFish}/${targetFish} · +${bonusFish} bonus`)
          : L(`已送回 ${bankedFish}/${targetFish} 条`, `Banked ${bankedFish}/${targetFish}`);
        this.pauseExitFishSub.textContent = subText;
        this.pauseExitFishSub.classList.remove('hidden');
      } else {
        this.pauseExitFishSub.textContent = '';
        this.pauseExitFishSub.classList.add('hidden');
      }
      this.pauseExitNotice.classList.remove('is-save');
      this.pauseExitNotice.classList.add('is-loss');
      this.pauseExitNoticeIcon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 2.4c.7 0 1.4.4 1.8 1.05l8.3 14.3A2.1 2.1 0 0 1 20.3 21H3.7a2.1 2.1 0 0 1-1.8-3.25l8.3-14.3C10.6 2.8 11.3 2.4 12 2.4Z" fill="#e25238"/><rect x="10.8" y="8.2" width="2.4" height="6.2" rx="1.2" fill="#fffaf0"/><circle cx="12" cy="17.1" r="1.4" fill="#fffaf0"/></svg>`;
      this.pauseExitTip.textContent = this.pauseConfirmArmed
        ? L(`再点一次确认放弃这 ${totalFish} 条鲜鱼！`, `Click again to lose these ${totalFish} fish!`)
        : totalFish > 0
          ? L(`中途退出将丢失本局全部 ${totalFish} 条鲜鱼！`, `Quitting mid-stage loses all ${totalFish} fish!`)
          : L('关卡中途退出不会保留任何鲜鱼', 'Mid-stage quit keeps 0 fish');
      this.pauseExitConfirmLabel.textContent = this.pauseConfirmArmed
        ? L('确认放弃？', 'Forfeit?')
        : L('退出', 'Quit');
    }
  }

  setContextLost(lost: boolean): void {
    this.contextLostModal.classList.toggle('hidden', !lost);
    if (lost && this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  private resetRunTransientVisuals(): void {
    this.resetDelivery();
    this.lastFishEaten = 0;
    this.hudStar2Lost = false;
    this.hudStar3Lost = false;
    this.lastHudStarsKey = '';
    if (this.hitEdgeArcTimer !== null) {
      window.clearTimeout(this.hitEdgeArcTimer);
      this.hitEdgeArcTimer = null;
    }
    this.hitEdgeArcEl.classList.add('hidden');
    this.hitEdgeArcEl.classList.remove('is-active', 'is-active-alt');
    if (this.audioCueTimer !== null) {
      window.clearTimeout(this.audioCueTimer);
      this.audioCueTimer = null;
    }
    this.audioCueEl.classList.add('hidden');
    this.audioCueEl.classList.remove('is-active', 'is-active-alt');
    this.familyNest.hideDeliveryMemoryToast();
  }

  update(hud: HudSnapshot): void {
    this.lastHud = hud;
    const prevPhase = this.currentPhase;
    const prevLevel = this.lastHudLevel;
    this.currentPhase = hud.phase;
    this.lastHudLevel = hud.level;
    this.lastHudMode = hud.mode;
    if (hud.mode === 'stage' && this.activeDailySpecial !== null) {
      this.activeDailySpecial = null;
    }
    if (hud.phase === 'title') {
      this.lastPlayingRunId = -1;
      this.familyNest.hideDeliveryMemoryToast();
      this.syncTitlePreviewTod(hud.level);
    } else if (hud.phase === 'playing') {
      const runId = hud.runId ?? -1;
      if (runId >= 0 && runId !== this.lastPlayingRunId) {
        this.lastPlayingRunId = runId;
        this.resetRunTransientVisuals();
        this.dismissTransientToast();
      }
    }

    const overlayBlocked = this.isGameplayOverlayBlockingHud();
    this.hudLayer.classList.toggle('is-overlay-masked', overlayBlocked);
    const cinematicCut = hud.inFinaleCutscene || Boolean(hud.bossIntroActive);
    const isPlaying = hud.phase === 'playing' && !cinematicCut && !overlayBlocked;
    const isEndless = hud.mode === 'endless';
    const chasing = hud.chasingCount > 0;
    const hideCalmBossAggro = Boolean(hud.isBossLevel) && hud.hate <= 0 && !chasing;
    if (prevLevel !== hud.level || hud.bossIntroActive || cinematicCut || hud.phase !== 'playing') {
      if (prevLevel !== hud.level || hud.bossIntroActive || (prevPhase === 'playing' && hud.phase !== 'playing')) {
        this.dismissTransientToast();
      }
      if (this.audioCueTimer !== null) {
        window.clearTimeout(this.audioCueTimer);
        this.audioCueTimer = null;
      }
      this.audioCueEl.classList.add('hidden');
      this.audioCueEl.classList.remove('is-active', 'is-active-alt');
      if (this.hitEdgeArcTimer !== null) {
        window.clearTimeout(this.hitEdgeArcTimer);
        this.hitEdgeArcTimer = null;
      }
      this.hitEdgeArcEl.classList.add('hidden');
      this.hitEdgeArcEl.classList.remove('is-active', 'is-active-alt');
    }
    this.hudBar.classList.toggle('hidden', hud.phase !== 'playing' || Boolean(hud.bossIntroActive) || overlayBlocked);
    this.hudBar.classList.toggle('is-finale', hud.inFinaleCutscene);
    this.hudAggroCard.classList.toggle('hidden', cinematicCut || hideCalmBossAggro);
    this.controlsHint.classList.toggle('hidden', !isPlaying || hud.guide.active || hud.onWall);
    this.applyZeroHudState();

    // ── 第 10 关白光猫洞全屏暖白转场幕布（过场最后 1.15s 平滑淡白至 1，无缝接全屏结局视频） ──
    if (hud.inFinaleCutscene) {
      this.clearFinaleVeilFadeTimer();
      const fade = Math.max(0, Math.min(1, hud.finaleWhiteFade));
      if (fade > 0.004) {
        this.finaleWhiteVeil.classList.remove('hidden', 'is-fading-out');
        if (fade !== this.lastFinaleWhiteFade) {
          this.lastFinaleWhiteFade = fade;
          this.finaleWhiteVeil.style.opacity = String(fade);
        }
      } else if (this.lastFinaleWhiteFade !== 0) {
        this.lastFinaleWhiteFade = 0;
        this.finaleWhiteVeil.style.opacity = '0';
        this.finaleWhiteVeil.classList.add('hidden');
      }
    } else if (!this.endingVisible && this.finaleVeilFadeTimer === null && this.lastFinaleWhiteFade !== 0) {
      this.lastFinaleWhiteFade = 0;
      this.finaleWhiteVeil.style.opacity = '0';
      this.finaleWhiteVeil.classList.add('hidden');
    }

    if (hud.phase !== prevPhase) {
      this.onPhaseChanged(prevPhase, hud.phase, hud);
      // 阶段切换时兜底将舞台滚动归零（避免高频每帧读取 scrollTop 引发同步布局）
      const stage = this.hudLayer.parentElement;
      if (stage && (stage.scrollTop !== 0 || stage.scrollLeft !== 0)) {
        stage.scrollTop = 0;
        stage.scrollLeft = 0;
      }
    }
    this.syncTitleVisibility();

    // ── 顶部鱼数与关卡 / 无限模式进度（1:1 复刻 01 行程统计设计稿，严格脏检查） ──
    this.hudLevelBadge.classList.toggle('is-endless', isEndless);
    const levelKey = isEndless ? 'endless' : `lv-${hud.level}`;
    if (levelKey !== this.lastHudLevelText) {
      this.lastHudLevelText = levelKey;
      this.hudLevelBadge.innerHTML = isEndless
        ? `${hudIconHtml('bolt', 'pill-ico')}<span>∞</span>`
        : `<span>Lv.${hud.level}</span>`;
    }
    const isBossLevel = Boolean(hud.isBossLevel) && !isEndless;
    const fishTitle = isBossLevel ? L('偷鱼扣血', 'Boss Hits') : L('已送回', 'Banked');
    if (fishTitle !== this.lastHudFishLabelText) {
      this.lastHudFishLabelText = fishTitle;
      this.hudFishLabel.textContent = fishTitle;
    }
    if (isEndless && hud.bankedFish > this.lastFishEaten) this.replayAnimation(this.fishProgressVal, 'bump');
    this.lastFishEaten = hud.bankedFish;
    if (isEndless) {
      const fishText = String(hud.bankedFish);
      if (fishText !== this.lastFishProgressText) {
        this.lastFishProgressText = fishText;
        this.fishProgressVal.textContent = fishText;
      }
      const bestFish = Math.max(hud.endlessBestFish, this.progressState.endlessBestFish, hud.bankedFish);
      const dotsKey = `endless|${bestFish}|${hud.isNewEndlessRecord ? 1 : 0}`;
      if (dotsKey !== this.lastFishDotsKey) {
        this.lastFishDotsKey = dotsKey;
        const bestBadge = hud.isNewEndlessRecord
          ? `<span class="endless-hud-chip is-gold is-new">${hudIconHtml('trophy', 'pill-ico')}<span>NEW</span></span>`
          : `<span class="endless-hud-chip is-gold is-best">${hudIconHtml('trophy', 'pill-ico')}<span>${bestFish}</span></span>`;
        this.fishGoalDots.className = 'fish-goal-dots is-endless-meta';
        this.fishGoalDots.innerHTML = bestBadge;
      }
    } else if (isBossLevel) {
      const maxHp = Math.max(1, hud.bossMaxHp ?? 10);
      const hits = Math.min(maxHp, hud.bossHits ?? 0);
      this.showBankedFish(hits, maxHp);
    } else {
      if (hud.bankedFish < this.lastDeliveryTotal) this.resetDelivery();
      const delivery = hud.bankDelivery;
      if (isPlaying && delivery && delivery.total > this.lastDeliveryTotal) {
        this.lastDeliveryTotal = delivery.total;
        this.animateFishDelivery(delivery, hud.targetFish);
      } else if (!this.fishFlights.size) {
        this.showBankedFish(hud.bankedFish, hud.targetFish);
      }
    }

    // ── 顶部中央木框胶囊：09 关卡倒计时（含末十秒砖红闪烁射线）/ 03 无限速度倍率 ──
    const showTimer = isPlaying && (isEndless || hud.timeLimitSec > 0);
    this.hudTimerPill.classList.toggle('hidden', !showTimer);
    if (showTimer) {
      if (isEndless) {
        if (this.hudTimerIcon.dataset.iconKind !== 'bolt') {
          this.hudTimerIcon.dataset.iconKind = 'bolt';
          this.hudTimerIcon.innerHTML = hudIconHtml('bolt', 'hud-ico-timer');
        }
        const multVal = hud.speedMultiplier.toFixed(2);
        const timerKey = `x|${multVal}`;
        if (timerKey !== this.lastTimerText) {
          this.lastTimerText = timerKey;
          this.hudTimerVal.innerHTML = `${multVal}<small class="hud-timer-unit">x</small>`;
        }
        this.hudTimerPill.classList.remove('is-urgent');
        this.hudTimerPill.classList.add('is-endless-speed');
        this.hudTimerPill.classList.toggle('is-fast', hud.speedMultiplier >= 1.75);
      } else {
        if (this.hudTimerIcon.dataset.iconKind !== 'clock') {
          this.hudTimerIcon.dataset.iconKind = 'clock';
          this.hudTimerIcon.innerHTML = hudIconHtml('clock', 'hud-ico-timer');
        }
        const timerText = formatClockSeconds(hud.timeRemaining);
        if (timerText !== this.lastTimerText) {
          this.lastTimerText = timerText;
          this.hudTimerVal.textContent = timerText;
        }
        this.hudTimerPill.classList.remove('is-endless-speed', 'is-fast');
        this.hudTimerPill.classList.toggle('is-urgent', hud.inFinalTenSeconds);
      }
    }

    // ── 第 10 关顶部中央「鱼市总管血条（10 血偷鱼送回削血入彩蛋）」 ──
    const showBossBar = isPlaying && isBossLevel && !hud.inFinaleCutscene;
    this.hudBossBar.classList.toggle('hidden', !showBossBar);
    if (showBossBar) {
      const maxHp = Math.max(1, hud.bossMaxHp ?? 10);
      const hp = Math.max(0, Math.min(maxHp, hud.bossHp ?? maxHp));
      if (hp <= Math.ceil(maxHp * 0.5)) {
        this.warmEndingVideoIfNeeded();
      }
      const isStaggered = Boolean(hud.bossActive && hud.bossState === 'staggered');
      const isSkillInvincible = Boolean(
        hud.bossActive && (hud.bossState === 'windup' || hud.bossState === 'strike'),
      );
      this.hudBossBar.classList.toggle('is-staggered', isStaggered);
      this.hudBossBar.classList.toggle('is-invincible', isSkillInvincible);
      const nextBossLabel = isSkillInvincible
        ? L('鱼市总管 · 技能霸体', 'Market Boss · Super Armor')
        : isStaggered
          ? L('鱼市总管 · 击退硬直', 'Market Boss · Staggered')
          : L('鱼市总管', 'Market Boss');
      if (this.lastBossLabelText !== nextBossLabel) {
        this.lastBossLabelText = nextBossLabel;
        this.hudBossLabel.textContent = nextBossLabel;
      }
      const hpText = `${hp}/${maxHp}`;
      if (this.hudBossVal.textContent !== hpText) this.hudBossVal.textContent = hpText;
      const nextBossFillWidth = `${((hp / maxHp) * 100).toFixed(1)}%`;
      if (this.lastBossFillWidth !== nextBossFillWidth) {
        this.lastBossFillWidth = nextBossFillWidth;
        this.hudBossFill.style.width = nextBossFillWidth;
      }
      if (this.lastBossHpDisplayed > hp && this.lastBossHpDisplayed <= maxHp) {
        this.hudBossBar.classList.add('is-hit');
        if (this.bossHitFlashTimer !== null) window.clearTimeout(this.bossHitFlashTimer);
        this.bossHitFlashTimer = window.setTimeout(() => {
          this.bossHitFlashTimer = null;
          this.hudBossBar.classList.remove('is-hit');
        }, 240);
      }
      this.lastBossHpDisplayed = hp;
    } else {
      this.lastBossHpDisplayed = -1;
      this.hudBossBar.classList.remove('is-hit', 'is-staggered', 'is-invincible');
    }

    // ── 局内极简实时三星进度胶囊（第 2~10 关游玩时位于顶部中央计时器/血条正下方） ──
    const langKey = getLocale();
    const showStarTrack = isPlaying && !isEndless && !hud.isTutorialLevel && !hud.inFinaleCutscene;
    this.hudStarTrack.classList.toggle('hidden', !showStarTrack);
    if (showStarTrack) {
      const lost = Math.max(0, hud.fishLostCount ?? 0);
      const maxLost = Math.max(0, hud.starMaxFishLost ?? 0);
      const minRem = Math.max(0, hud.starMinRemainingSec ?? 0);
      const maxSec = Math.max(0, hud.starMaxClearTimeSec ?? 35);
      const goalTarget = Math.max(1, isBossLevel ? hud.bossMaxHp ?? 10 : hud.targetFish);
      const goalCur = Math.min(goalTarget, isBossLevel ? hud.bossHits ?? 0 : hud.bankedFish);
      const star1Met = goalCur >= goalTarget;
      const star2Lost = lost > maxLost;
      const star3Lost = isBossLevel
        ? hud.elapsedMs >= maxSec * 1000
        : minRem > 0 && hud.timeRemaining < minRem;

      if (hud.elapsedMs < 220) {
        if (!star2Lost) this.hudStar2Lost = false;
        if (!star3Lost) this.hudStar3Lost = false;
      } else {
        if (!this.hudStar2Lost && star2Lost) {
          this.hudStar2Lost = true;
          this.replayAnimation(this.hudStarChips[1], 'just-lost');
          this.handlers.onPlayStarLost?.();
        }
        if (!this.hudStar3Lost && star3Lost) {
          this.hudStar3Lost = true;
          this.replayAnimation(this.hudStarChips[2], 'just-lost');
          this.handlers.onPlayStarLost?.();
        }
      }

      const starsKey = `${langKey}|${hud.level}|${goalCur}/${goalTarget}|${lost}/${maxLost}|${minRem}|${maxSec}|${star1Met ? 1 : 0}|${star2Lost ? 1 : 0}|${star3Lost ? 1 : 0}`;
      if (starsKey !== this.lastHudStarsKey) {
        this.lastHudStarsKey = starsKey;
        const [c1, c2, c3] = this.hudStarChips;
        c1.classList.toggle('is-met', star1Met);
        c1.classList.toggle('is-pending', !star1Met);
        c1.innerHTML = `${celebrationStarSvg('hud-track-star')}<span>${goalCur}/${goalTarget}</span>`;

        c2.classList.toggle('is-alive', !star2Lost);
        c2.classList.toggle('is-lost', star2Lost);
        c2.innerHTML = `${celebrationStarSvg('hud-track-star')}<span>${L(`丢${lost}/${maxLost}`, `Drop ${lost}/${maxLost}`)}</span>`;

        c3.classList.toggle('is-alive', !star3Lost);
        c3.classList.toggle('is-lost', star3Lost);
        c3.innerHTML = `${celebrationStarSvg('hud-track-star')}<span>${isBossLevel ? `<${maxSec}s` : `≥${minRem}s`}</span>`;
      }
    } else if (this.lastHudStarsKey !== '') {
      this.lastHudStarsKey = '';
      this.hudStar2Lost = false;
      this.hudStar3Lost = false;
    }

    // ── 四大关卡事件与猫薄荷狂奔 / 总管预警胶囊（统一软黏土图标，零原生 emoji） ──
    let mechHtml = '';
    let mechKey = '';
    let mechTone = '';
    if (isPlaying && !hud.inFinaleCutscene && hud.startCountdown < 0) {
      if (hud.endlessBossQuakeActive) {
        mechKey = `endless-boss-quake|${langKey}`;
        mechHtml = `${hudIconHtml('bolt', 'mech-ico')}<span>${L('大地晃动！鱼市总管来袭', 'Quake! Market Boss Incoming')}</span>`;
        mechTone = 'boss';
      } else if (hud.bossActive && hud.bossState === 'windup') {
        if (hud.bossAttack === 'charge') {
          mechKey = `boss-windup-charge|${langKey}`;
          mechHtml = `${hudIconHtml('bolt', 'mech-ico')}<span>${L('总管霸体蓄力！快变道或上墙躲冲锋', 'Boss Super Armor Charge! Sidestep or climb!')}</span>`;
        } else if (hud.bossAttack === 'net') {
          mechKey = `boss-windup-net|${langKey}`;
          mechHtml = `${uiGlyphSvg('net', 'mech-ico')}<span>${L('总管霸体撒重网！快上墙或贴墙绕开', 'Boss Super Armor Net! Climb or hug wall!')}</span>`;
        } else {
          mechKey = `boss-windup-wall|${langKey}`;
          mechHtml = `${hudIconHtml('wall', 'mech-ico')}<span>${L('总管霸体跺地！准备跳跃或跨晾衣绳', 'Boss Super Armor Slam! Jump or cross rope!')}</span>`;
        }
        mechTone = 'boss';
      } else if (hud.bossActive && hud.bossState === 'strike' && hud.bossAttack === 'charge') {
        mechKey = `boss-strike-charge|${langKey}`;
        mechHtml = `${hudIconHtml('bolt', 'mech-ico')}<span>${L('总管霸体冲锋中！快避开红毯或上墙', 'Boss Super Armor Sprint! Dodge lane or climb!')}</span>`;
        mechTone = 'boss';
      } else if (hud.bossActive && hud.bossState === 'staggered') {
        const hp = hud.bossHp ?? 0;
        const maxHp = hud.bossMaxHp ?? 10;
        mechKey = `boss-stagger|${isBossLevel ? hp : 'x'}|${langKey}`;
        mechHtml = `${celebrationStarSvg('mech-ico')}<span>${
          isBossLevel
            ? L(`击退总管！趁机偷鱼上墙（${hp}/${maxHp} 血）`, `Boss pushed back! Bank fish (${hp}/${maxHp} HP)`)
            : L('总管踉跄硬直！快抢大鱼', 'Boss Staggered! Go grab fish!')
        }</span>`;
        mechTone = 'frenzy';
      } else if ((hud.catnipRemaining ?? 0) > 0) {
        const sec = (hud.catnipRemaining ?? 0).toFixed(1);
        mechKey = `catnip|${sec}|${langKey}`;
        mechHtml = `${uiGlyphSvg('leaf', 'mech-ico')}<span>${L(`猫薄荷狂奔 ${sec}s`, `Catnip Frenzy ${sec}s`)}</span>`;
        mechTone = 'frenzy';
      } else if ((hud.catnipGroggyRemaining ?? 0) > 0) {
        const sec = (hud.catnipGroggyRemaining ?? 0).toFixed(1);
        mechKey = `groggy|${sec}|${langKey}`;
        mechHtml = `${hudIconHtml('clock', 'mech-ico')}<span>${L(`薄荷晃头 ${sec}s`, `Catnip Wobble ${sec}s`)}</span>`;
        mechTone = 'groggy';
      } else if ((hud.activeNetWarnings ?? 0) > 0) {
        mechKey = `net-warn|${langKey}`;
        mechHtml = `${uiGlyphSvg('net', 'mech-ico')}<span>${L('鱼贩红圈撒网预警！可踩果蔬打断', 'Net Warning! Dodge or counter!')}</span>`;
        mechTone = 'warn';
      } else if (
        hud.bossActive &&
        (hud.elapsedMs < 4600 || (isEndless && hud.elapsedMs >= 40000 && hud.elapsedMs < 45500))
      ) {
        mechKey = `boss-active|${isBossLevel ? 'boss' : 'chase'}|${langKey}`;
        mechHtml = `${hudIconHtml('fish', 'mech-ico')}<span>${
          isBossLevel
            ? L('偷鱼上墙送回扣总管血！果蔬可击退他', 'Bank fish to hurt Boss · Produce pushes back')
            : L('鱼市总管追击中', 'Market Boss Chasing')
        }</span>`;
        mechTone = 'boss';
      } else if (isEndless && (hud.endlessEventStage ?? 0) > 0) {
        const roman = ['', 'I', 'II', 'III', 'IV'][hud.endlessEventStage ?? 0] ?? '';
        mechKey = `endless-stage|${roman}|${langKey}`;
        mechHtml = `${uiGlyphSvg('fire', 'mech-ico')}<span>${L(`街头事件阶段 ${roman}`, `Event Phase ${roman}`)}</span>`;
        mechTone = 'stage';
      }
    }
    this.hudMechanicPill.classList.toggle('hidden', !mechHtml);
    this.toastLayer.classList.toggle('has-mech-pill', Boolean(mechHtml));
    if (mechHtml) {
      if (this.lastMechKey !== mechKey) {
        this.lastMechKey = mechKey;
        this.hudMechanicPill.innerHTML = mechHtml;
        this.lastLayoutKey = '';
      }
      if (this.hudMechanicPill.dataset.tone !== mechTone) this.hudMechanicPill.dataset.tone = mechTone;
    } else if (this.lastMechKey !== '') {
      this.lastMechKey = '';
      this.lastLayoutKey = '';
    }

    // ── 局内左上角增益状态条（护盾 / 免丢鱼 / 带电次数 / 飞檐护身 / 秘籍数 / 进化阶数 / 每日特供 / 轻松跑酷 / Outrage Fever） ──
    const cardTotal = hud.activeCards?.length ?? 0;
    const armorN = hud.armorShieldCount ?? 0;
    const fishImmN = hud.fishImmunityCharges ?? 0;
    const voltN = hud.electricWallCharges ?? 0;
    const wallGraceN = hud.wallGraceShieldCount ?? 0;
    const evoTier = hud.evolutionTier ?? 0;
    const isDaily = Boolean(hud.isDailySpecial);
    const fever = Boolean(hud.outrageFeverActive);
    const easyP = Boolean(hud.easyParkourActive);
    const buffKey = `${langKey}|${isPlaying ? 1 : 0}|${armorN}|${fishImmN}|${voltN}|${wallGraceN}|${cardTotal}|${evoTier}|${isDaily ? 1 : 0}|${fever ? 1 : 0}|${easyP ? 1 : 0}`;
    if (buffKey !== this.lastBuffStripKey) {
      this.lastBuffStripKey = buffKey;
      const chips: string[] = [];
      if (isPlaying) {
        if (armorN > 0) {
          chips.push(`<span class="hud-buff-chip is-armor">${uiGlyphSvg('shield', 'hud-buff-ico')}<span>${armorN}</span></span>`);
        }
        if (fishImmN > 0) {
          chips.push(`<span class="hud-buff-chip is-armor">${uiGlyphSvg('shield', 'hud-buff-ico')}<span>${L(`免丢×${fishImmN}`, `Save×${fishImmN}`)}</span></span>`);
        }
        if (voltN > 0) {
          chips.push(`<span class="hud-buff-chip is-evo">${uiGlyphSvg('bolt', 'hud-buff-ico')}<span>${L(`带电×${voltN}`, `Volt×${voltN}`)}</span></span>`);
        }
        if (wallGraceN > 0) {
          chips.push(`<span class="hud-buff-chip is-wall">${uiGlyphSvg('paw', 'hud-buff-ico')}<span>${wallGraceN}</span></span>`);
        }
        if (cardTotal > 0) {
          chips.push(`<span class="hud-buff-chip is-cards">${uiGlyphSvg('scroll', 'hud-buff-ico')}<span>${L(`${cardTotal}卡`, `${cardTotal}`)}</span></span>`);
        }
        if (evoTier > 0) {
          chips.push(`<span class="hud-buff-chip is-evo">${uiGlyphSvg('bolt', 'hud-buff-ico')}<span>${L(`进化${evoTier}阶`, `Evo.${evoTier}`)}</span></span>`);
        }
        if (isDaily) {
          chips.push(`<span class="hud-buff-chip is-daily">${uiGlyphSvg('calendar', 'hud-buff-ico')}<span>${L('特供', 'Daily')}</span></span>`);
        }
        if (easyP) {
          chips.push(`<span class="hud-buff-chip is-easy">${uiGlyphSvg('magnet', 'hud-buff-ico')}<span>${L('轻松', 'Easy')}</span></span>`);
        }
        if (fever) {
          chips.push(`<span class="hud-buff-chip is-fever">${uiGlyphSvg('fire', 'hud-buff-ico')}<span>${L('暴走×2', 'FEVER×2')}</span></span>`);
        }
      }
      this.hudBuffStrip.classList.toggle('hidden', chips.length === 0);
      this.hudBuffStrip.innerHTML = chips.join('');
    }

    const showWallDropBtn = isPlaying && Boolean(hud.onWall);
    const isElectricDashWall = showWallDropBtn && Boolean(hud.electricWallDashActive);
    const isBankReady = showWallDropBtn && !isElectricDashWall && Boolean(hud.wallReadyToBank);
    const hasMissedWallNotes = showWallDropBtn && !isElectricDashWall && !isBankReady && Boolean(hud.wallMissedNotes);
    this.electricWallDropBar.classList.toggle('hidden', !showWallDropBtn);
    if (showWallDropBtn) {
      this.syncWallDropKeycap();
      this.electricWallDropBar.classList.toggle('is-standard-wall', !isElectricDashWall);
      this.electricWallDropBar.classList.toggle('is-electric-wall', isElectricDashWall);
      this.electricWallDropBar.classList.toggle('is-bank-ready', isBankReady);
      this.electricWallDropLabel.textContent = isElectricDashWall
        ? L('下墙存鱼', 'Drop & Bank')
        : isBankReady
          ? L('末拍存鱼！', 'Bank Now!')
          : hasMissedWallNotes
            ? L('下墙保鱼', 'Drop Safely')
            : L('提前下墙', 'Drop Early');
      this.electricWallDropTimerEl.textContent = isElectricDashWall
        ? `${Math.max(0, hud.electricWallDashRemainingSec ?? 0).toFixed(1)}s`
        : isBankReady
          ? (isBossLevel ? L('存鱼扣血', 'Hit Boss') : L('立即存鱼', 'Bank Fish'))
          : hasMissedWallNotes
            ? L('漏拍仅保鱼', 'Missed·Keep')
            : L('保鱼不晕', 'Keep Fish');
      this.electricWallDropBtn.setAttribute(
        'aria-label',
        isElectricDashWall
          ? L('下墙存鱼', 'Drop & Bank Fish')
          : isBankReady
            ? L('末拍下墙存鱼', 'Final Beat Drop & Bank Fish')
            : hasMissedWallNotes
              ? L('前面有漏拍，安全下墙保留口内鲜鱼', 'Missed earlier beat — drop safely to keep fish')
              : L('随时提前下墙保鱼不眩晕', 'Drop Early Keep Fish No Stun'),
      );
    } else {
      this.electricWallDropBar.classList.remove('is-bank-ready');
    }

    // ── 开局 3-2-1-GO 倒计时大字（最新立体图标目标胶囊，绝不遮挡前方跑道） ──
    const showStartCd = isPlaying && hud.startCountdown >= 0;
    this.startCountdownLayer.classList.toggle('hidden', !showStartCd);
    if (showStartCd) {
      if (hud.startCountdown !== this.lastStartCountdown) {
        this.lastStartCountdown = hud.startCountdown;
        this.startCountdownNum.textContent = hud.startCountdown === 0 ? 'GO!' : String(hud.startCountdown);
        this.startCountdownNum.classList.toggle('is-go', hud.startCountdown === 0);
        const maxLost = Math.max(0, hud.starMaxFishLost ?? 1);
        const minRem = Math.max(0, hud.starMinRemainingSec ?? 0);
        const maxSec = Math.max(0, hud.starMaxClearTimeSec ?? 35);
        this.startCountdownGoal.innerHTML = isEndless
          ? `${hudIconHtml('bolt', 'cd-ico')}<span>∞</span><span class="cd-sep">·</span>${hudIconHtml('fish', 'cd-ico')}${hudArrowHtml('up', 'cd-arrow')}`
          : isBossLevel
            ? `<span>Lv.${hud.level}</span><span class="cd-sep">·</span>${hudIconHtml('fish', 'cd-ico')}<span>${L(`偷鱼扣总管 ${hud.bossMaxHp ?? 10}血`, `Drain ${hud.bossMaxHp ?? 10} Boss HP`)}</span><span class="cd-sep">·</span><span class="cd-star-req">${celebrationStarSvg('cd-star-ico')}<span>${L(`3★：丢鱼≤${maxLost} · <${maxSec}s`, `3★: Drop≤${maxLost} · <${maxSec}s`)}</span></span>`
            : `<span>Lv.${hud.level}</span><span class="cd-sep">·</span>${hudIconHtml('fish', 'cd-ico')}<span>${L(`送回 ${hud.targetFish} 条`, `Bank ${hud.targetFish}`)}</span>${minRem > 0 ? `<span class="cd-sep">·</span><span class="cd-star-req">${celebrationStarSvg('cd-star-ico')}<span>${L(`3★：丢鱼≤${maxLost} · 剩≥${minRem}s`, `3★: Drop≤${maxLost} · ≥${minRem}s`)}</span></span>` : hud.timeLimitSec > 0 ? `<span class="cd-sep">·</span>${hudIconHtml('clock', 'cd-ico')}<span>${hud.timeLimitSec}s</span>` : ''}`;
        this.replayAnimation(this.startCountdownNum, 'pop');
      }
    } else {
      this.lastStartCountdown = -1;
    }

    // ── 最后 10 秒倒数大字 ──
    const showFinalTen = isPlaying && hud.inFinalTenSeconds;
    this.finalTenLayer.classList.toggle('hidden', !showFinalTen);
    if (showFinalTen) {
      const sec = Math.max(1, Math.ceil(hud.timeRemaining));
      if (sec !== this.lastFinalTenSec) {
        this.lastFinalTenSec = sec;
        this.finalTenNum.textContent = String(sec);
        this.replayAnimation(this.finalTenNum, 'tick');
      }
    } else {
      this.lastFinalTenSec = -1;
    }

    // ── 02 商贩追击（怒气进度槽 + 整合进左上角卡的嘴里状态 + 追兵距离进度槽） ──
    const hateText = `${hud.hate}%`;
    if (hateText !== this.lastHateText) {
      this.lastHateText = hateText;
      this.hateVal.innerHTML = `${hud.hate}<small class="hud-pct-unit">%</small>`;
    }
    if (hateText !== this.lastHateWidth) {
      this.lastHateWidth = hateText;
      this.hateFill.style.width = hateText;
    }
    this.hateFill.classList.toggle('high', hud.hate >= 70);
    const showCarry = isPlaying;
    this.carryPill.classList.toggle('hidden', !showCarry);
    if (showCarry) {
      const cap = Math.max(1, hud.stealCapacity ?? 3);
      if (hud.mouthItem) {
        const wallSafe = hud.onWall && hud.mouthFull;
        const key = `${hud.mode}|${hud.mouthItem}|${hud.carriedFish}|${cap}|${hud.breadCount}|${hud.outrageActive ? 1 : 0}|${wallSafe ? 1 : 0}|${langKey}`;
        if (this.carryPill.dataset.carryKey !== key) {
          this.carryPill.dataset.carryKey = key;
          this.carryPill.classList.remove('is-empty');
          if (hud.outrageActive) {
            this.carryPill.innerHTML = `${uiGlyphSvg('fire', 'carry-ico')}<span>${L('叼满！快上墙', 'Full — Climb!')}</span>`;
            this.carryPill.classList.add('is-outrage');
            this.carryPill.classList.remove('is-wall-safe', 'is-golden');
          } else if (wallSafe) {
            this.carryPill.innerHTML = `${uiGlyphSvg('shield', 'carry-ico')}<span>${L('墙上安全', 'Wall Safe')}</span>`;
            this.carryPill.classList.add('is-wall-safe');
            this.carryPill.classList.remove('is-outrage', 'is-golden');
          } else {
            const itemIco = hud.mouthItem === 'bread' ? uiGlyphSvg('bread', 'carry-ico') : hudIconHtml('fish', 'carry-ico');
            const label =
              hud.mouthItem === 'bread'
                ? L('面包护盾', 'Bread')
                : hud.mouthItem === 'gold'
                  ? L('金鱼 ×2', 'Gold ×2')
                  : L('嘴里', 'Mouth');
            const capPart = hud.carriedFish > 0 ? `<span class="carry-cap">${hud.carriedFish}/${cap}</span>` : '';
            const breadPart = hud.breadCount > 0 ? `<span class="carry-bread">${uiGlyphSvg('bread', 'carry-ico')}${hud.breadCount}</span>` : '';
            this.carryPill.innerHTML = `${itemIco}<span>${label}</span>${capPart}${breadPart}`;
            this.carryPill.classList.remove('is-outrage', 'is-wall-safe');
            this.carryPill.classList.toggle('is-golden', hud.mouthItem === 'gold');
          }
        }
      } else {
        const emptyKey = `empty|${hud.mode}|${cap}|${langKey}`;
        if (this.carryPill.dataset.carryKey !== emptyKey) {
          this.carryPill.dataset.carryKey = emptyKey;
          this.carryPill.classList.add('is-empty');
          this.carryPill.classList.remove('is-outrage', 'is-wall-safe', 'is-golden');
          this.carryPill.innerHTML = `${hudIconHtml('paw', 'carry-ico')}<span>${L(`空嘴 0/${cap}`, `Mouth 0/${cap}`)}</span>`;
        }
      }
    }

    this.hudAggroCard.classList.toggle('is-calm', hud.hate <= 0 && !chasing);
    this.chaseBox.classList.toggle('hidden', !chasing);
    if (chasing) {
      const chaseKey = `${hud.chasingCount}|${hud.waitingClearHate ? 1 : 0}|${langKey}`;
      if (this.chaseText.dataset.chaseKey !== chaseKey) {
        this.chaseText.dataset.chaseKey = chaseKey;
        const countHtml = hud.chasingCount > 1 ? `<span class="chase-count">×${hud.chasingCount}</span>` : '';
        this.chaseText.innerHTML = `${countHtml}${hudIconHtml('wall', 'chase-ico')}<span>${L('上墙甩开', 'Climb Wall')}</span>`;
      }
      const escWidth = `${Math.round(hud.escapeProgress * 100)}%`;
      if (escWidth !== this.lastEscapeWidth) {
        this.lastEscapeWidth = escWidth;
        this.escapeFill.style.width = escWidth;
      }
    }

    // ── PC 左下角地面键位轻动态高亮（非引导关） ──
    if (isPlaying && !hud.guide.active && !hud.onWall) {
      this.controlsHint.querySelector('[data-hint="hop"]')?.classList.toggle(
        'is-hot',
        !hud.mouthFull && !chasing,
      );
      this.controlsHint.querySelector('[data-hint="jump"]')?.classList.toggle(
        'is-hot',
        hud.carryingFish || chasing || hud.outrageActive,
      );
    }

    // ── 第一关实操引导指示层（伸出手指点击/滑动 + PC 立体高亮键帽） ──
    this.guideOverlay.update(hud.guide);

    // ── 普通过关表演舞台数据刷新（第 1~9 关，星数/赏金数值待动画落定或快进时展示） ──
    if (hud.phase === 'levelclear' && !hud.hasEndingVideo) {
      const clearAria = L(`第 ${hud.level} 关过关啦！`, `Level ${hud.level} Clear!`);
      const titleText = L('本关过关啦！', 'LEVEL CLEAR!');
      this.clearTitle.setAttribute('aria-label', clearAria);
      this.clearTitle.setAttribute('data-text', titleText);
      this.clearTitle.textContent = titleText;
      this.clearRecordTag.classList.toggle('hidden', !hud.isNewTimeRecord);
      this.clearTimeVal.textContent = formatDurationMs(hud.clearTimeMs);

      const bonusFish = Math.max(0, hud.runBonusFish ?? 0);
      this.clearTargetStars = Math.max(1, Math.min(3, hud.clearStars ?? 1));
      const crit = hud.clearStarCriteria ?? [true, this.clearTargetStars >= 2, this.clearTargetStars >= 3];
      this.clearStarCriteria = [Boolean(crit[0]), Boolean(crit[1]), Boolean(crit[2])];
      const isFinaleClear = hud.level >= TOTAL_LEVELS;
      const canAdvance = !isFinaleClear;
      this.clearCanAdvanceNext = canAdvance;
      this.clearNextBtn.dataset.action = canAdvance ? 'next' : 'retry';
      this.clearSubtitle.textContent = !isFinaleClear
        ? L(
            `第 ${hud.level} 关 · 已解锁第 ${hud.level + 1} 关`,
            `Stage ${hud.level} · Stage ${hud.level + 1} unlocked`,
          )
        : L(`第 ${hud.level} 关 · 鲜鱼已送回`, `Stage ${hud.level} · Catch delivered`);
      this.clearSubtitle.classList.remove('is-lock-notice');
      this.clearNextBtnText.textContent = L('下一关', 'Next Level');
      this.clearCriteriaBox.innerHTML = this.buildClearCriteriaHtml(hud, this.clearStarCriteria);

      this.clearTargetRewardFish = Math.max(0, hud.bankedFish + bonusFish);
      if (this.clearAnimDone) {
        this.clearRewardVal.textContent = `+${this.clearTargetRewardFish}`;
        this.clearCriteriaBox
          .querySelectorAll<HTMLElement>('.clear-criteria-row')
          .forEach((row) => row.classList.add('is-revealed'));
      }
      if (bonusFish > 0) {
        this.clearRewardBonusTag.textContent = L(`含连偷赏金 +${bonusFish}`, `Includes +${bonusFish} bonus`);
        this.clearRewardBonusTag.classList.remove('hidden');
      } else {
        this.clearRewardBonusTag.textContent = '';
        this.clearRewardBonusTag.classList.add('hidden');
      }
    }

    // ── 翻车 / 超时 / 无限模式精简结算刷新 ──
    if (hud.phase === 'gameover') {
      const kind = hud.caughtKind;
      const isTimeout = kind === 'timeout' || (!kind && (hud.caughtReason || '').includes('时间到'));
      let reasonHtml: string;
      if (isEndless) {
        reasonHtml = `${hudIconHtml('bolt', 'reason-ico')}<span>${L(`跑出 ${hud.distance}m · ${Math.max(1, hud.peakSpeedMultiplier).toFixed(2)}x`, `${hud.distance}m · ${Math.max(1, hud.peakSpeedMultiplier).toFixed(2)}x peak`)}</span>`;
      } else if (isTimeout) {
        reasonHtml = `${hudIconHtml('clock', 'reason-ico')}<span>${L(`时间到，还差 ${Math.max(0, hud.targetFish - hud.bankedFish)} 条送回`, `Time’s up · Bank ${Math.max(0, hud.targetFish - hud.bankedFish)} more`)}</span>`;
      } else if (kind === 'patrol' || kind === 'pushed') {
        reasonHtml = `${hudIconHtml('paw', 'reason-ico')}<span>${L('撞到挑担阿姨', 'Peddler collision')}</span>`;
      } else if (kind === 'wrong_stall') {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}<span>${L('踩错摊啦', 'Wrong stall')}</span>`;
      } else if (kind === 'wall_stun') {
        reasonHtml = `${hudIconHtml('bolt', 'reason-ico')}<span>${L('墙头眩晕了', 'Stunned on wall')}</span>`;
      } else if (kind === 'wall_caught') {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}<span>${L('在墙头被拦住', 'Caught on wall')}</span>`;
      } else {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}<span>${L('被商贩拦住啦', 'Caught by vendor')}</span>`;
      }

      const overAria = isEndless
        ? L('无限模式结算', 'Endless Run Over')
        : isTimeout
          ? L('时间到啦！', "Time's Up!")
          : L('偷鱼翻车啦！', 'Busted!');
      this.overTitle.setAttribute('aria-label', overAria);
      this.overTitle.setAttribute('data-text', overAria);
      this.overTitle.textContent = overAria;
      this.overReason.innerHTML = reasonHtml;
      this.overRecordTag.classList.toggle('hidden', !(isEndless && hud.isNewEndlessRecord));

      this.overProgressBox.classList.toggle('hidden', isEndless);
      this.overEndlessBox.classList.toggle('hidden', !isEndless);

      if (isEndless) {
        const bestEndlessFish = Math.max(
          hud.endlessBestFish,
          this.progressState.endlessBestFish,
          hud.levelFishEaten,
        );
        if (this.overEndlessRaf === 0) {
          this.overEndlessVal.textContent = String(hud.levelFishEaten);
        }
        this.overEndlessMeta.textContent = L(
          `历史最高 ${bestEndlessFish} · 坚持 ${formatClockSeconds(hud.elapsedMs / 1000)}`,
          `Best ${bestEndlessFish} · ${formatClockSeconds(hud.elapsedMs / 1000)}`,
        );
        this.overRestartBtnText.textContent = L('再来一局', 'Play Again');
        const backTip = L('返回首页', 'Home');
        this.overBackBtn.setAttribute('aria-label', backTip);
        this.overBackBtn.setAttribute('title', backTip);
      } else {
        const doneCount = isBossLevel ? hud.bossHits ?? 0 : hud.bankedFish;
        const goalCount = Math.max(1, isBossLevel ? hud.bossMaxHp ?? 10 : hud.targetFish);
        const pct = Math.max(0, Math.min(100, Math.round((doneCount / goalCount) * 100)));
        this.overProgressText.textContent = isBossLevel
          ? L(`第 ${hud.level} 关 · 总管已削血 ${doneCount}/${goalCount}`, `Stage ${hud.level} · Boss KO ${doneCount}/${goalCount}`)
          : L(`第 ${hud.level} 关 · 已送回 ${doneCount}/${goalCount}`, `Stage ${hud.level} · Banked ${doneCount}/${goalCount}`);
        this.overProgressFill.style.width = `${pct}%`;
        this.overRestartBtnText.textContent = L('再试一次', 'Retry Level');
        const backTip = L('返回选关', 'Levels');
        this.overBackBtn.setAttribute('aria-label', backTip);
        this.overBackBtn.setAttribute('title', backTip);
      }
    }

    if (hud.phase === 'levelclear' || hud.phase === 'gameover') {
      this.syncAdButtons(hud);
    }
    if (hud.phase === 'levelclear' && hud.hasEndingVideo) {
      this.syncEndingAdButton(hud);
    }

    // ── 氛围层：危险暗角与闪电速度线 ──
    const danger = isPlaying ? clamp01(hud.dangerLevel) : 0;
    if (Math.abs(danger - this.lastDanger) > 0.02) {
      this.lastDanger = danger;
      this.dangerFx.style.opacity = (danger * 0.9).toFixed(2);
      this.dangerFx.classList.toggle('is-pulsing', danger > 0.6 || hud.inFinalTenSeconds);
    }
    const speed = isPlaying
      ? hud.onWall && hud.wallBoost
        ? clamp01((hud.lightningLevel - 0.3) / 0.7)
        : !hud.onWall && (hud.catnipRemaining ?? 0) > 0
          ? 0.85
          : 0
      : 0;
    if (Math.abs(speed - this.lastSpeedFx) > 0.02) {
      this.lastSpeedFx = speed;
      this.speedFx.style.opacity = (speed * 0.75).toFixed(2);
      this.speedFx.classList.toggle('is-active', speed > 0.04);
    }

    const layoutKey = `${hud.phase}|${hud.mode}|${chasing ? 1 : 0}|${hideCalmBossAggro ? 1 : 0}|${hud.mouthItem ? 1 : 0}|${hud.onWall ? 1 : 0}|${showTimer ? 1 : 0}|${showBossBar ? 1 : 0}|${mechHtml ? 1 : 0}|${!this.hudStarTrack.classList.contains('hidden') ? 1 : 0}|${hud.guide.active ? 1 : 0}|${this.catShop?.isVisible() ? 1 : 0}|${this.leaderboard?.isVisible() ? 1 : 0}|${this.achievementsPanel?.isVisible() ? 1 : 0}|${this.pauseExitVisible ? 1 : 0}|${this.endingVisible ? 1 : 0}`;
    if (layoutKey !== this.lastLayoutKey && this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.lastLayoutKey = layoutKey;
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  private showBankedFish(banked: number, target: number): void {
    const text = `${banked}/${target}`;
    if (text !== this.lastFishProgressText) {
      this.lastFishProgressText = text;
      this.fishProgressVal.textContent = text;
    }
    const key = `stage|${text}`;
    if (key !== this.lastFishDotsKey) {
      this.lastFishDotsKey = key;
      this.renderFishGoalDots(banked, target);
    }
  }

  isBankDeliveryInFlight(): boolean {
    return this.fishFlights.size > 0;
  }

  private resetDelivery(): void {
    for (const flight of this.fishFlights) flight.cancel();
    this.fishFlights.clear();
    this.lastDeliveryTotal = 0;
    this.bankNotice.textContent = '';
  }

  private animateFishDelivery(delivery: NonNullable<HudSnapshot['bankDelivery']>, target: number): void {
    const { count, total, originX, originY } = delivery;
    this.bankNotice.textContent = L(`送回 ${count} 条，共 ${total} 条`, `${count} fish delivered, ${total} banked`);
    if (
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !this.fishProgressVal.animate
    ) {
      this.showBankedFish(total, target);
      return;
    }

    // 猫嘴按画布坐标投影，目标直接取自当前 HUD。二者统一换算到带缩放及安全区偏移的界面舞台。
    const viewport = this.container.getBoundingClientRect();
    const stage = this.toastLayer.getBoundingClientRect();
    const goal = this.fishProgressVal.getBoundingClientRect();
    if (!goal.width || !goal.height) {
      this.showBankedFish(total, target);
      return;
    }
    const scale = this.uiStage.scale;
    const x = (viewport.left + originX * viewport.width - stage.left) / scale;
    const y = (viewport.top + originY * viewport.height - stage.top) / scale;
    const dx = (goal.left + goal.width / 2 - stage.left) / scale - x;
    const dy = (goal.top + goal.height / 2 - stage.top) / scale - y;
    let arrived = total - count;
    this.showBankedFish(arrived, target);
    const spreadMs = Math.min(220, 75 * (count - 1));
    for (let i = 0; i < count; i++) {
      const fish = document.createElement('img');
      fish.src = HUD_ICONS.fish;
      fish.alt = '';
      fish.draggable = false;
      fish.className = 'bank-flight-fish';
      fish.style.left = `${x}px`;
      fish.style.top = `${y}px`;
      this.toastLayer.append(fish);
      const arcHeight = 76 + 17 * (i % 3);
      const offset = (i % 3 - 1) * 24;
      const flight = fish.animate([
        { transform: 'translate(0, 0) scale(0.62) rotate(8deg)', opacity: 0 },
        { offset: 0.12, transform: `translate(${dx * 0.06 + offset}px, ${dy * 0.06 - arcHeight * 0.45}px) scale(1.1) rotate(-8deg)`, opacity: 1 },
        { offset: 0.53, transform: `translate(${dx * 0.47 + offset}px, ${dy * 0.47 - arcHeight}px) scale(1) rotate(-16deg)`, opacity: 1 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.4) rotate(0deg)`, opacity: 0.45 },
      ], { duration: 385, delay: count > 1 ? i * spreadMs / (count - 1) : 0, fill: 'both', easing: 'ease-in-out' });
      this.fishFlights.add(flight);
      flight.oncancel = () => {
        this.fishFlights.delete(flight);
        fish.remove();
      };
      flight.onfinish = () => {
        fish.remove();
        if (!this.fishFlights.delete(flight)) return;
        this.showBankedFish(++arrived, target);
        if (arrived === total) this.replayAnimation(this.fishProgressVal, 'bump');
      };
    }
  }

  private renderFishGoalDots(eaten: number, target: number): void {
    const clampedTarget = Math.max(1, target);
    if (clampedTarget <= 6) {
      let html = '';
      for (let i = 0; i < clampedTarget; i++) {
        html += `<span class="fish-dot${i < eaten ? ' is-filled' : ''}">${hudIconHtml('fish', 'fish-dot-ico')}</span>`;
      }
      this.fishGoalDots.className = 'fish-goal-dots is-icons';
      this.fishGoalDots.innerHTML = html;
    } else {
      const pct = Math.min(100, Math.round((eaten / clampedTarget) * 100));
      this.fishGoalDots.className = 'fish-goal-dots is-bar';
      this.fishGoalDots.innerHTML = `<div class="fish-goal-bar"><div class="fish-goal-bar-fill" style="width:${pct}%"></div></div>`;
    }
  }

  updateLayout(viewportW: number, viewportH: number): void {
    if (!(viewportW > 0) || !(viewportH > 0)) return;
    this.lastViewportW = viewportW;
    this.lastViewportH = viewportH;

    const logical = this.uiStage.logical;
    const scale = Math.max(0.05, logical.scale);
    const exclusions = this.safeArea.getExclusions();
    const insets = this.safeArea.getDeviceInsets();
    const isPortrait = logical.orientation === 'portrait';

    const minTouchDesignPx = Math.max(124, Math.ceil(44 / scale));
    this.container.style.setProperty('--touch-min-design-px', `${minTouchDesignPx}px`);

    // 1. 重置首选定位
    this.hudStatsCard.style.top = '';
    this.hudStatsCard.style.left = '';
    this.hudStatsCard.style.right = '';
    this.hudTimerPill.style.top = '';
    this.hudBossBar.style.top = '';
    this.hudTopActions.style.top = '';
    this.hudTopActions.style.right = '';
    this.hudAggroCard.style.top = '';
    this.hudAggroCard.style.left = '';
    this.hudAggroCard.style.right = '';
    this.hudAggroCard.style.minHeight = '';
    this.toastEl.style.top = '';

    // 2. 顶部 HUD 安全区避让
    let hudBottomLogic = 136;
    if (isPortrait) {
      let topBandBottomCss = insets.top;
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.5) {
          topBandBottomCss = Math.max(topBandBottomCss, ex.y + ex.height);
        }
      }
      // 紧贴真实视口安全顶边并留出舒适呼吸边距，确保超长全面屏下 HUD 完整不被顶部裁切
      const topGapLogic = topBandBottomCss > 0 ? 12 : 24;
      const topTargetLogic = Math.ceil((topBandBottomCss - logical.offsetY) / scale) + topGapLogic;
      const minTopLogic = -Math.floor(logical.offsetY / scale) + 24;
      const statsTopLogic = Math.max(minTopLogic, topTargetLogic);

      // 竖屏顶部：左上（得分面板） + 右上（问号规则回看 + 退出按钮置于商贩怒气上方，严格同步左右视口安全边）
      const statsLeftLogic = Math.max(20, Math.ceil((insets.left + 12 - logical.offsetX) / scale));
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      this.hudStatsCard.style.left = `${statsLeftLogic}px`;
      const exitRightLogic = Math.max(20, Math.ceil((insets.right + 12 - logical.offsetX) / scale));
      this.hudTopActions.style.top = `${statsTopLogic}px`;
      this.hudTopActions.style.right = `${exitRightLogic}px`;
      const exitHeightLogic = Math.max(66, this.hudTopActions.offsetHeight || 74);
      const isTouchUi = this.platform === 'mobile' || Boolean(this.input.isTouchUiVisible?.());
      const aggroTopLogic = statsTopLogic + exitHeightLogic + (isTouchUi ? 28 : 18);
      this.hudAggroCard.style.top = `${aggroTopLogic}px`;
      this.hudAggroCard.style.right = `${exitRightLogic}px`;
      const statsHeightLogic = Math.max(92, this.hudStatsCard.offsetHeight || 100);
      const aggroVisible = !this.hudAggroCard.classList.contains('hidden');
      const aggroHeightLogic = aggroVisible ? Math.max(72, this.hudAggroCard.offsetHeight || 84) : 0;
      let maxTopBottom = Math.max(
        statsTopLogic + statsHeightLogic,
        aggroVisible ? aggroTopLogic + aggroHeightLogic : statsTopLogic + exitHeightLogic,
      );

      const centerTopEl = !this.hudBossBar.classList.contains('hidden')
        ? this.hudBossBar
        : !this.hudTimerPill.classList.contains('hidden')
          ? this.hudTimerPill
          : null;
      if (centerTopEl) {
        const timerH = Math.max(50, centerTopEl.offsetHeight || 56);
        const timerW = Math.max(150, centerTopEl.offsetWidth || 180);
        const statsRight = statsLeftLogic + (this.hudStatsCard.offsetWidth || 390);
        const exitLeft = logical.logicW - exitRightLogic - (this.hudTopActions.offsetWidth || 256);
        const aggroLeft = aggroVisible
          ? logical.logicW - exitRightLogic - (this.hudAggroCard.offsetWidth || 380)
          : Infinity;
        const timerLeft = (logical.logicW - timerW) * 0.5;
        const timerRight = timerLeft + timerW;
        const fitsCenterTop =
          timerLeft >= statsRight + 12 &&
          exitLeft >= timerRight + 12 &&
          aggroLeft >= timerRight + 12;
        if (fitsCenterTop) {
          const timerTop = statsTopLogic + Math.max(0, Math.round((Math.min(statsHeightLogic, exitHeightLogic) - timerH) * 0.5));
          centerTopEl.style.top = `${timerTop}px`;
        } else {
          const timerTop = maxTopBottom + 8;
          centerTopEl.style.top = `${timerTop}px`;
          maxTopBottom = timerTop + timerH;
        }
      }

      hudBottomLogic = maxTopBottom;
    } else {
      const topLeftExclusions = exclusions.filter(
        (ex) => ex.y <= 4 && ex.x <= 4 && ex.width < viewportW * 0.6,
      );
      const fullTopExclusions = exclusions.filter(
        (ex) => ex.y <= 4 && ex.width >= viewportW * 0.6,
      );

      let baseTopLogic = 32;
      for (const ex of fullTopExclusions) {
        baseTopLogic = Math.max(baseTopLogic, Math.ceil((ex.y + ex.height + 8 - logical.offsetY) / scale));
      }

      // 横屏中间计时器 / Boss 血条胶囊：贴齐顶部中间安全带
      this.hudTimerPill.style.top = `${baseTopLogic}px`;
      this.hudBossBar.style.top = `${baseTopLogic}px`;

      // 得分面板：PC 保持左上角原位不动；移动端横屏仅在顶部留出中间计时器的高度距离（对齐计时器下沿），不再过度下压
      let statsTopLogic = baseTopLogic;
      let statsLeftLogic = 32;
      if (insets.left > 0) {
        statsLeftLogic = Math.max(statsLeftLogic, Math.ceil((insets.left + 8 - logical.offsetX) / scale));
      }
      if (this.platform === 'mobile') {
        const centerMobileH = !this.hudBossBar.classList.contains('hidden')
          ? this.hudBossBar.offsetHeight || 78
          : this.hudTimerPill.offsetHeight || 86;
        const timerHeightLogic = Math.max(76, centerMobileH);
        statsTopLogic = Math.max(statsTopLogic, baseTopLogic + timerHeightLogic);
        let leftClearBottomCss = insets.top;
        for (const ex of topLeftExclusions) {
          leftClearBottomCss = Math.max(leftClearBottomCss, ex.y + ex.height);
        }
        if (leftClearBottomCss > 0) {
          statsTopLogic = Math.max(
            statsTopLogic,
            Math.ceil((leftClearBottomCss + 12 - logical.offsetY) / scale),
          );
        }
      }
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      this.hudStatsCard.style.left = `${statsLeftLogic}px`;

      // 右上角操作区（问号规则演示 + 退出按钮）：横屏保持置顶（与顶部计时器齐顶），商贩怒气紧凑排在其正下方
      const exitRightLogic =
        insets.right > 0
          ? Math.max(32, Math.ceil((insets.right + 10 - logical.offsetX) / scale))
          : 32;
      const exitTopLogic = baseTopLogic;
      this.hudTopActions.style.top = `${exitTopLogic}px`;
      this.hudTopActions.style.right = `${exitRightLogic}px`;
      const exitHeightLogic = Math.max(56, this.hudTopActions.offsetHeight || 72);
      const isTouchUi = this.platform === 'mobile' || Boolean(this.input.isTouchUiVisible?.());

      const aggroTopLogic = exitTopLogic + exitHeightLogic + (isTouchUi ? 10 : 14);
      const aggroRightLogic = exitRightLogic;
      this.hudAggroCard.style.top = `${aggroTopLogic}px`;
      this.hudAggroCard.style.right = `${aggroRightLogic}px`;

      const statsBottom = statsTopLogic + Math.max(108, this.hudStatsCard.offsetHeight || 118);
      const aggroVisible = !this.hudAggroCard.classList.contains('hidden');
      const aggroBottom = aggroVisible
        ? aggroTopLogic + Math.max(72, this.hudAggroCard.offsetHeight || 84)
        : exitTopLogic + exitHeightLogic;
      const centerLandscapeEl = !this.hudBossBar.classList.contains('hidden')
        ? this.hudBossBar
        : !this.hudTimerPill.classList.contains('hidden')
          ? this.hudTimerPill
          : null;
      const timerBottom = centerLandscapeEl
        ? baseTopLogic + Math.max(58, centerLandscapeEl.offsetHeight || 64)
        : 0;
      hudBottomLogic = Math.max(statsBottom, aggroBottom, timerBottom);
    }

    const activeCenterEl = !this.hudBossBar.classList.contains('hidden')
      ? this.hudBossBar
      : !this.hudTimerPill.classList.contains('hidden')
        ? this.hudTimerPill
        : null;
    const mechVisible = !this.hudMechanicPill.classList.contains('hidden');
    // 竖屏弹出高优先级事件警报时临时折叠居中三星子条件条，避免中轴纵向叠 4 层压视野
    this.hudStarTrack.classList.toggle('is-mech-suppressed', isPortrait && mechVisible);

    const starTrackVisible =
      !this.hudStarTrack.classList.contains('hidden') &&
      !this.hudStarTrack.classList.contains('is-mech-suppressed');
    if (starTrackVisible) {
      if (isPortrait) {
        const centerBottom = activeCenterEl
          ? (parseFloat(activeCenterEl.style.top || '32') || 32) +
            Math.max(52, activeCenterEl.offsetHeight || 58)
          : 32;
        const starTrackTop = Math.max(hudBottomLogic + 4, centerBottom + 4);
        this.hudStarTrack.style.left = '';
        this.hudStarTrack.style.transform = '';
        this.hudStarTrack.style.top = `${starTrackTop}px`;
        const starTrackH = Math.max(28, this.hudStarTrack.offsetHeight || 32);
        hudBottomLogic = Math.max(hudBottomLogic, starTrackTop + starTrackH);
      } else {
        // 桌面/横屏态下将实时三星追踪移至左上得分牌正下方左对齐，解放中轴顶部远景视野
        const statsLeft = parseFloat(this.hudStatsCard.style.left || '32') || 32;
        const statsTop = parseFloat(this.hudStatsCard.style.top || '32') || 32;
        const statsH = Math.max(108, this.hudStatsCard.offsetHeight || 118);
        const starTrackTop = statsTop + statsH + 6;
        this.hudStarTrack.style.left = `${statsLeft}px`;
        this.hudStarTrack.style.transform = 'none';
        this.hudStarTrack.style.top = `${starTrackTop}px`;
        const starTrackH = Math.max(28, this.hudStarTrack.offsetHeight || 32);
        hudBottomLogic = Math.max(hudBottomLogic, starTrackTop + starTrackH);
      }
    } else {
      this.hudStarTrack.style.left = '';
      this.hudStarTrack.style.transform = '';
    }

    let centerBottomLogic = activeCenterEl
      ? (parseFloat(activeCenterEl.style.top || '32') || 32) +
        Math.max(52, activeCenterEl.offsetHeight || 58)
      : 32;
    if (isPortrait && starTrackVisible) {
      const stTop = parseFloat(this.hudStarTrack.style.top || '32') || 32;
      centerBottomLogic = Math.max(centerBottomLogic, stTop + Math.max(28, this.hudStarTrack.offsetHeight || 32));
    }
    if (mechVisible) {
      const mechTop = isPortrait
        ? hudBottomLogic + 4
        : Math.max(centerBottomLogic + 5, 32);
      this.hudMechanicPill.style.top = `${mechTop}px`;
      const mechH = Math.max(28, this.hudMechanicPill.offsetHeight || 32);
      centerBottomLogic = mechTop + mechH;
      hudBottomLogic = Math.max(hudBottomLogic, centerBottomLogic);
    }

    // 3. 第一关引导胶囊、飘字吐司与末 10 秒冲刺大字紧跟顶部 HUD 下沿；若中轴宽度足够则优先贴近中央锚点减少视野下压
    const subHudTop = Math.max(isPortrait ? 252 : 164, hudBottomLogic + 14);
    const fitsCenterRow = (w: number, h: number, candTop: number): boolean => {
      const candLeft = (logical.logicW - w) * 0.5;
      const candRight = candLeft + w;
      const candBottom = candTop + h;
      const overlaps = (el: HTMLElement): boolean => {
        if (!el.offsetWidth || !el.offsetHeight) return false;
        const l = el.offsetLeft, r = l + el.offsetWidth, t = el.offsetTop, b = t + el.offsetHeight;
        return r + 12 > candLeft && l - 12 < candRight && b + 8 > candTop && t - 8 < candBottom;
      };
      return ![this.hudStatsCard, this.hudStarTrack, this.hudAggroCard, this.hudTopActions].some(overlaps);
    };

    let guideTop = subHudTop;
    if (activeCenterEl) {
      const size = this.guideOverlay.getBannerSize();
      const bannerW = size.w > 0 ? size.w : 640;
      const bannerH = size.h > 0 ? size.h : 120;
      const candTop = centerBottomLogic + 10;
      if (fitsCenterRow(bannerW, bannerH, candTop)) {
        guideTop = candTop;
      }
    }
    this.guideOverlay.setBannerTop(guideTop);
    this.guideOverlay.refreshLayout();

    const bottomHintLeftLogic = Math.max(32, Math.ceil((insets.left + 20 - logical.offsetX) / scale));
    const bottomHintBottomLogic = Math.max(36, Math.ceil((insets.bottom + 24 - logical.offsetY) / scale));
    this.controlsHint.style.left = `${bottomHintLeftLogic}px`;
    this.controlsHint.style.bottom = `${bottomHintBottomLogic}px`;

    let toastTop = subHudTop;
    if (!isPortrait && activeCenterEl) {
      const toastW = Math.max(320, this.toastEl.offsetWidth || 540);
      const toastH = Math.max(40, this.toastEl.offsetHeight || 48);
      const candToastTop = centerBottomLogic + (mechVisible ? 16 : 8);
      if (fitsCenterRow(toastW, toastH, candToastTop)) {
        toastTop = candToastTop;
      }
    } else if (mechVisible) {
      toastTop = Math.max(toastTop, centerBottomLogic + 16);
    }
    this.toastEl.style.top = `${toastTop}px`;
    this.finalTenLayer.style.top = `${Math.max(isPortrait ? 380 : 210, subHudTop + 10)}px`;

    // 4. 活封面、猫舍与全部模态弹窗统一 0px 精准居中 + 安全区对称避让
    this.applyTitleStagePadding(viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyShopStagePadding(viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.clearModal, this.clearCard, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(
      this.endingChoiceBackdrop,
      this.endingCard,
      viewportW,
      viewportH,
      exclusions,
      insets,
      isPortrait,
    );
    this.applyModalSafePadding(this.overModal, this.overCard, viewportW, viewportH, exclusions, insets, isPortrait);
    if (this.pregameBlindbox) {
      this.applyModalSafePadding(this.pregameBlindbox.root, this.pregameBlindbox.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    if (this.roguelikeDraft) {
      this.applyModalSafePadding(this.roguelikeDraft.root, this.roguelikeDraft.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    if (this.wantedPoster) {
      this.applyModalSafePadding(this.wantedPoster.root, this.wantedPoster.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    this.applyModalSafePadding(this.familyNest.modalRoot, this.familyNest.modalCard, viewportW, viewportH, exclusions, insets, isPortrait);
    if (this.dailySpecialModal) {
      this.applyModalSafePadding(this.dailySpecialModal.root, this.dailySpecialModal.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    if (this.leaderboard) {
      this.applyModalSafePadding(this.leaderboard.root, this.leaderboard.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    if (this.achievementsPanel) {
      this.applyModalSafePadding(this.achievementsPanel.root, this.achievementsPanel.card, viewportW, viewportH, exclusions, insets, isPortrait);
    }
    this.applyModalSafePadding(this.pauseExitModal, this.pauseExitCard, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(
      this.settingsModal,
      this.settingsModal.querySelector<HTMLDivElement>('[data-role="settings-card"]'),
      viewportW,
      viewportH,
      exclusions,
      insets,
      isPortrait,
    );
    this.applyModalSafePadding(this.contextLostModal, this.contextLostCard, viewportW, viewportH, exclusions, insets, isPortrait);

    // 5. 全屏结局视频右上角「跳过」按钮避让系统刘海与右上胶囊区
    let skipTopCss = insets.top;
    let skipRightCss = insets.right;
    for (const ex of exclusions) {
      if (ex.y < viewportH * 0.25 && ex.x + ex.width > viewportW * 0.5) {
        if (ex.width < viewportW * 0.45) {
          // 宿主右上角胶囊：跳过按钮放到胶囊下方或更安全位置
          skipTopCss = Math.max(skipTopCss, ex.y + ex.height + 6);
        } else {
          skipTopCss = Math.max(skipTopCss, ex.y + ex.height);
        }
      }
    }
    const skipTopLogic = Math.max(isPortrait ? 32 : 24, Math.ceil((skipTopCss + 16 - logical.offsetY) / scale));
    const skipRightLogic = Math.max(isPortrait ? 32 : 28, Math.ceil((skipRightCss + 18 - logical.offsetX) / scale));
    this.endingSkipBtn.style.top = `${skipTopLogic}px`;
    this.endingSkipBtn.style.right = `${skipRightLogic}px`;
  }

  private applyTitleStagePadding(
    viewportW: number,
    viewportH: number,
    exclusions: readonly ExclusionRect[],
    insets: { top: number; right: number; bottom: number; left: number },
    isPortrait: boolean,
  ): void {
    const logical = this.uiStage.logical;
    const scale = Math.max(0.05, logical.scale);
    let topClearCss = insets.top;
    if (isPortrait) {
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.5) {
          topClearCss = Math.max(topClearCss, ex.y + ex.height);
        }
      }
    } else {
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.6) {
          topClearCss = Math.max(topClearCss, ex.y + ex.height);
        }
      }
    }
    const padTop = Math.max(isPortrait ? 34 : 18, Math.ceil((topClearCss + 12 - logical.offsetY) / scale));
    const padBottom = Math.max(isPortrait ? 36 : 18, Math.ceil((insets.bottom + 14 - logical.offsetY) / scale));
    const padLeft = Math.max(28, Math.ceil((insets.left + 12 - logical.offsetX) / scale));
    const padRight = Math.max(28, Math.ceil((insets.right + 12 - logical.offsetX) / scale));
    this.titleModal.style.paddingTop = `${padTop}px`;
    this.titleModal.style.paddingBottom = `${padBottom}px`;
    this.titleModal.style.paddingLeft = `${padLeft}px`;
    this.titleModal.style.paddingRight = `${padRight}px`;
    this.titleModal.style.setProperty('--title-pad-top', `${padTop}px`);
    this.titleModal.style.setProperty('--title-pad-left', `${padLeft}px`);
    this.titleModal.style.setProperty('--title-pad-right', `${padRight}px`);

    // 每次从默认首选锚点重新计算角落挂件局部避让（用布局尺寸换算，不受进场 transform 动画干扰）
    this.homeFishBadge.style.marginLeft = '';
    this.homeFishBadge.style.marginTop = '';
    this.homeCornerActions.style.marginTop = '';
    this.homeCornerActions.classList.remove('is-stacked');

    if (!isPortrait && !this.titleModal.classList.contains('hidden')) {
      const topLeftExclusions = exclusions.filter(
        (ex) => ex.y <= 8 && ex.x <= 8 && ex.width < viewportW * 0.6,
      );
      const topRightExclusions = exclusions.filter(
        (ex) => ex.y <= 8 && ex.x + ex.width >= viewportW - 8 && ex.width < viewportW * 0.6,
      );
      const logoW = this.titleLogoSvg.clientWidth || 560;
      const logoCss = logicalRectToCss(
        {
          x: (logical.logicW - logoW) * 0.5,
          y: padTop,
          width: logoW,
          height: this.titleLogoSvg.clientHeight || 150,
        },
        logical,
      );

      if (topLeftExclusions.length > 0 || this.platform === 'mobile') {
        const fishW = this.homeFishBadge.offsetWidth || 300;
        const fishH = this.homeFishBadge.offsetHeight || 132;
        const origFishCss = logicalRectToCss(
          { x: padLeft, y: padTop, width: fishW, height: fishH },
          logical,
        );
        let maxTopLeftRightCss = 0;
        let maxLeftBottomCss = 0;
        for (const ex of topLeftExclusions) {
          maxTopLeftRightCss = Math.max(maxTopLeftRightCss, ex.x + ex.width);
          if (rectsIntersect(origFishCss, ex)) {
            maxLeftBottomCss = Math.max(maxLeftBottomCss, ex.y + ex.height);
          }
        }
        if (this.platform === 'mobile') {
          // 移动端横屏：让鱼数角标尽量贴近左侧边缘，同时仍为真实宿主按钮留出清爽安全间隙
          const minSafeLeftCss = insets.left + 8;
          const targetLeftCss =
            topLeftExclusions.length > 0
              ? Math.max(minSafeLeftCss, Math.min(maxTopLeftRightCss, insets.left + 96) + 8)
              : insets.left + 12;
          const minShiftLogic = Math.ceil((minSafeLeftCss - origFishCss.x) / scale);
          const shiftLogic = Math.max(
            minShiftLogic,
            Math.round((targetLeftCss - origFishCss.x) / scale),
          );
          const shiftedFishCss = logicalRectToCss(
            { x: padLeft + shiftLogic, y: padTop, width: fishW, height: fishH },
            logical,
          );
          if (
            rectsIntersect(shiftedFishCss, logoCss) ||
            shiftedFishCss.x + shiftedFishCss.width + 10 > logoCss.x
          ) {
            const fallbackBottom = Math.max(maxLeftBottomCss, insets.top + 88);
            const shiftDownLogic = Math.ceil(Math.max(0, fallbackBottom + 12 - origFishCss.y) / scale);
            this.homeFishBadge.style.marginTop = `${shiftDownLogic}px`;
          } else if (shiftLogic !== 0) {
            this.homeFishBadge.style.marginLeft = `${shiftLogic}px`;
          }
        } else {
          let shiftRightCss = 0;
          for (const ex of topLeftExclusions) {
            if (rectsIntersect(origFishCss, ex)) {
              shiftRightCss = Math.max(shiftRightCss, ex.x + ex.width + 12 - origFishCss.x);
            }
          }
          if (shiftRightCss > 0) {
            const shiftRightLogic = Math.ceil(shiftRightCss / scale);
            const shiftedFishCss = logicalRectToCss(
              { x: padLeft + shiftRightLogic, y: padTop, width: fishW, height: fishH },
              logical,
            );
            if (
              rectsIntersect(shiftedFishCss, logoCss) ||
              shiftedFishCss.x + shiftedFishCss.width + 10 > logoCss.x
            ) {
              const shiftDownLogic = Math.ceil(Math.max(0, maxLeftBottomCss + 12 - origFishCss.y) / scale);
              this.homeFishBadge.style.marginTop = `${shiftDownLogic}px`;
            } else {
              this.homeFishBadge.style.marginLeft = `${shiftRightLogic}px`;
            }
          }
        }
      }

      if (topRightExclusions.length > 0) {
        const actionsW = this.homeCornerActions.offsetWidth || 290;
        const actionsH = this.homeCornerActions.offsetHeight || 148;
        const origActionsCss = logicalRectToCss(
          {
            x: logical.logicW - padRight - actionsW,
            y: padTop,
            width: actionsW,
            height: actionsH,
          },
          logical,
        );
        let maxRightBottomCss = 0;
        let intersectsRight = false;
        for (const ex of topRightExclusions) {
          if (rectsIntersect(origActionsCss, ex)) {
            intersectsRight = true;
            maxRightBottomCss = Math.max(maxRightBottomCss, ex.y + ex.height);
          }
        }
        if (intersectsRight) {
          this.homeCornerActions.classList.add('is-stacked');
          const shiftDownLogic = Math.ceil(Math.max(0, maxRightBottomCss + 12 - origActionsCss.y) / scale);
          this.homeCornerActions.style.marginTop = `${shiftDownLogic}px`;
        }
      }
    }
    void viewportH;
  }

  private applyShopStagePadding(
    viewportW: number,
    viewportH: number,
    exclusions: readonly ExclusionRect[],
    insets: { top: number; right: number; bottom: number; left: number },
    isPortrait: boolean,
  ): void {
    const shop = this.catShop;
    if (!shop) return;
    const logical = this.uiStage.logical;
    const scale = Math.max(0.05, logical.scale);
    let topClearCss = insets.top;
    let headingShiftLeftLogic = 0;
    if (isPortrait) {
      for (const ex of exclusions) {
        if (ex.y <= 4) {
          topClearCss = Math.max(topClearCss, ex.y + ex.height);
        }
      }
    } else {
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.6) {
          topClearCss = Math.max(topClearCss, ex.y + ex.height);
        }
      }
      // 移动端横屏：左上角「返回 + 猫舍」横向右移让出宿主返回/全屏按钮，把全部纵向空间留给猫咪立绘
      if (this.platform === 'mobile') {
        let maxLeftRightEdgeCss = 0;
        for (const ex of exclusions) {
          if (ex.y <= 4 && ex.x <= 4 && ex.width < viewportW * 0.5) {
            maxLeftRightEdgeCss = Math.max(maxLeftRightEdgeCss, ex.x + ex.width);
          }
        }
        if (maxLeftRightEdgeCss > 0) {
          const padLeftBase = Math.max(26, Math.ceil((insets.left + 12 - logical.offsetX) / scale));
          const neededLeftLogic = Math.ceil((maxLeftRightEdgeCss + 14 - logical.offsetX) / scale);
          headingShiftLeftLogic = Math.max(0, neededLeftLogic - padLeftBase);
        }
      }
    }
    const padTop = Math.max(isPortrait ? 42 : 20, Math.ceil((topClearCss + 10 - logical.offsetY) / scale));
    const padBottom = Math.max(isPortrait ? 38 : 20, Math.ceil((insets.bottom + 14 - logical.offsetY) / scale));
    const padLeft = Math.max(26, Math.ceil((insets.left + 12 - logical.offsetX) / scale));
    const padRight = Math.max(26, Math.ceil((insets.right + 12 - logical.offsetX) / scale));
    shop.root.style.paddingTop = `${padTop}px`;
    shop.root.style.paddingBottom = `${padBottom}px`;
    shop.root.style.paddingLeft = `${padLeft}px`;
    shop.root.style.paddingRight = `${padRight}px`;
    shop.headingEl.style.marginLeft = headingShiftLeftLogic > 0 ? `${headingShiftLeftLogic}px` : '';
    void viewportW;
    void viewportH;
  }

  private applyModalSafePadding(
    wrap: HTMLDivElement,
    card: HTMLDivElement | null,
    viewportW: number,
    viewportH: number,
    exclusions: readonly ExclusionRect[],
    insets: { top: number; right: number; bottom: number; left: number },
    isPortrait: boolean,
  ): void {
    const logical = this.uiStage.logical;
    const scale = Math.max(0.05, logical.scale);

    const basePadV = 32;
    const basePadH = 28;

    const cardHLogic = card && card.offsetHeight > 0 ? card.offsetHeight : isPortrait ? 860 : 620;
    const cardWLogic = card && card.offsetWidth > 0 ? card.offsetWidth : isPortrait ? 960 : 860;

    let reqTopCss = insets.top;
    const reqBottomCss = insets.bottom;
    const reqLeftCss = insets.left;
    const reqRightCss = insets.right;

    if (isPortrait) {
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.5) {
          reqTopCss = Math.max(reqTopCss, ex.y + ex.height);
        }
      }
    } else {
      // 横屏非全屏下，左右边角的宿主按钮回退框不应把居中的结算大弹窗整块压到底部；仅避让顶部通栏遮挡
      for (const ex of exclusions) {
        if (ex.y <= 4 && ex.width >= viewportW * 0.5) {
          reqTopCss = Math.max(reqTopCss, ex.y + ex.height);
        }
      }
    }

    const toPadV = (clearCss: number): number =>
      clearCss > 0 ? Math.max(basePadV, Math.ceil((clearCss + 12 - logical.offsetY) / scale)) : basePadV;
    const toPadH = (clearCss: number): number =>
      clearCss > 0 ? Math.max(basePadH, Math.ceil((clearCss + 12 - logical.offsetX) / scale)) : basePadH;

    const needTop = toPadV(reqTopCss);
    const needBottom = toPadV(reqBottomCss);
    const needLeft = toPadH(reqLeftCss);
    const needRight = toPadH(reqRightCss);

    const symPadV = Math.max(needTop, needBottom);
    const canKeepSymmetricV = logical.logicH - symPadV * 2 >= cardHLogic;
    const padTop = canKeepSymmetricV ? symPadV : isPortrait ? needTop : basePadV;
    const padBottom = canKeepSymmetricV ? symPadV : isPortrait ? needBottom : basePadV;

    const symPadH = Math.max(needLeft, needRight);
    const canKeepSymmetricH = logical.logicW - symPadH * 2 >= cardWLogic;
    const padLeft = canKeepSymmetricH ? symPadH : needLeft;
    const padRight = canKeepSymmetricH ? symPadH : needRight;

    wrap.style.paddingTop = `${padTop}px`;
    wrap.style.paddingBottom = `${padBottom}px`;
    wrap.style.paddingLeft = `${padLeft}px`;
    wrap.style.paddingRight = `${padRight}px`;
    wrap.style.alignItems = 'center';
    wrap.style.justifyContent = 'center';
    void viewportH;
  }

  private elementToContainerCss(element: HTMLElement): ExclusionRect {
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    const topLeft = clientPointToContainerCss(this.container, rect.left, rect.top);
    const bottomRight = clientPointToContainerCss(this.container, rect.right, rect.bottom);
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: Math.max(0, bottomRight.x - topLeft.x),
      height: Math.max(0, bottomRight.y - topLeft.y),
    };
  }

  showDamageArc(dir: DamageDirection, heavy: boolean): void {
    if (this.currentPhase !== 'playing' || this.lastHud?.bossIntroActive || this.lastHud?.inFinaleCutscene) return;
    if (this.hitEdgeArcTimer !== null) {
      window.clearTimeout(this.hitEdgeArcTimer);
      this.hitEdgeArcTimer = null;
    }
    const prevAnim = this.hitEdgeArcEl.classList.contains('is-active')
      ? ' is-active'
      : this.hitEdgeArcEl.classList.contains('is-active-alt')
        ? ' is-active-alt'
        : '';
    const softCls = this.settingsState.reduceFlashing ? ' is-soft' : '';
    const heavyCls = heavy ? ' is-heavy' : '';
    this.hitEdgeArcEl.className = `hit-edge-arc dir-${dir}${heavyCls}${softCls}${prevAnim}`;
    this.replayAnimation(this.hitEdgeArcEl, 'is-active');
    this.hitEdgeArcTimer = window.setTimeout(() => {
      this.hitEdgeArcTimer = null;
      this.hitEdgeArcEl.classList.add('hidden');
      this.hitEdgeArcEl.classList.remove('is-active', 'is-active-alt');
    }, 340);
  }

  /** 为静音或听障玩家提供视野边缘声源方位视觉角标（哨声追击 / 高抛渔网预警） */
  showAudioVisualCue(kind: AudioVisualCueKind, side: AudioVisualCueSide): void {
    if (
      this.currentPhase !== 'playing' ||
      this.settingsState.zeroHud ||
      this.lastHud?.bossIntroActive ||
      this.lastHud?.inFinaleCutscene
    ) {
      return;
    }
    if (this.audioCueTimer !== null) {
      window.clearTimeout(this.audioCueTimer);
      this.audioCueTimer = null;
    }
    const label =
      kind === 'net'
        ? L('来网', 'Net!')
        : L('吹哨', 'Alert!');
    const arrow = hudCueArrowSvg(side);
    const iconSvg =
      kind === 'net'
        ? uiGlyphSvg('net', 'audio-cue-ico')
        : hudIconHtml('anger', 'audio-cue-ico');
    this.audioCueEl.innerHTML =
      side === 'right'
        ? `${iconSvg}<span>${label}</span><span class="audio-cue-arr">${arrow}</span>`
        : `<span class="audio-cue-arr">${arrow}</span>${iconSvg}<span>${label}</span>`;
    const prevAnim = this.audioCueEl.classList.contains('is-active')
      ? ' is-active'
      : this.audioCueEl.classList.contains('is-active-alt')
        ? ' is-active-alt'
        : '';
    this.audioCueEl.className = `audio-visual-cue is-${kind} is-${side}${prevAnim}`;
    this.replayAnimation(this.audioCueEl, 'is-active');
    this.audioCueTimer = window.setTimeout(() => {
      this.audioCueTimer = null;
      this.audioCueEl.classList.add('hidden');
      this.audioCueEl.classList.remove('is-active', 'is-active-alt');
    }, 1250);
  }

  showToast(toast: ToastNotice): void {
    // 开启 Clean View 游玩期间屏蔽一切屏幕浮窗吐司，保障纯粹观景视野
    if (this.settingsState.zeroHud && this.currentPhase === 'playing') {
      return;
    }
    // 局内游玩阶段屏蔽顶部大横幅吐司，把跑道前方视野 100% 留给玩家（仅保留非游玩态系统提示，如锁关/切语言/静音）
    if (this.currentPhase === 'playing' && toast.id >= 0) {
      return;
    }
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `cat-toast tone-${toast.tone}${toast.system ? ' is-system-toast' : ''}${toast.priority ? ' is-priority-toast' : ''}`;
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.lastLayoutKey = '';
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
    this.replayAnimation(this.toastEl, 'is-in');
    if (this.toastHideTimer !== null) window.clearTimeout(this.toastHideTimer);
    if (this.toastOutTimer !== null) window.clearTimeout(this.toastOutTimer);
    this.toastOutTimer = null;
    this.toastHideTimer = window.setTimeout(() => {
      this.toastHideTimer = null;
      this.toastEl.classList.remove('is-in', 'is-in-alt');
      this.toastEl.classList.add('is-out');
      this.toastOutTimer = window.setTimeout(() => {
        this.toastOutTimer = null;
        this.toastEl.classList.add('hidden');
      }, 220);
    }, 1900);
  }

  private syncSoundMutedUi(muted: boolean): void {
    this.soundMuted = muted;
    this.endingVideo.muted = muted;
    this.settingsMasterSoundToggle.checked = !muted;
    this.homeMuteBadge.classList.toggle('hidden', !muted);
    this.syncSettingsDisplayValues();
  }

  setSoundMuted(muted: boolean): void {
    this.syncSoundMutedUi(muted);
    if (!muted && this.initMuteToastTimer !== null) {
      window.clearTimeout(this.initMuteToastTimer);
      this.initMuteToastTimer = null;
    }
    if (!this.initialMuteHintDone) {
      this.initialMuteHintDone = true;
      if (muted && typeof window !== 'undefined') {
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('mute') !== '1' && !sp.get('coverShot') && !sp.get('catPreview')) {
          const scheduleHint = (delayMs: number): void => {
            if (this.initMuteToastTimer !== null) {
              window.clearTimeout(this.initMuteToastTimer);
            }
            this.initMuteToastTimer = window.setTimeout(() => {
              this.initMuteToastTimer = null;
              if (!this.soundMuted) return;
              const loadingEl = document.getElementById('app-loading');
              if (loadingEl && !loadingEl.classList.contains('is-leaving')) {
                scheduleHint(450);
                return;
              }
              this.showToast({
                id: -1,
                text: L(
                  '当前处于静音模式（按 M 或打开设置可恢复声音）',
                  'Muted — press M or open Settings to enable audio',
                ),
                tone: 'warn',
                system: true,
              });
            }, delayMs);
          };
          scheduleHint(600);
        }
      }
    }
  }

  isSoundMuted(): boolean {
    return this.soundMuted;
  }

  private toggleSound(announce: boolean): void {
    this.initialMuteHintDone = true;
    const muted = this.handlers.onToggleSound?.();
    if (muted === undefined) return;
    this.setSoundMuted(muted);
    if (announce) {
      this.showToast({
        id: -1,
        text: muted
          ? L('已静音（按 M 恢复）', 'Muted (press M to unmute)')
          : L('音乐与音效已开启', 'Audio enabled'),
        tone: 'boost',
        system: true,
      });
    }
  }

  private clearClearCelebrationTimers(): void {
    for (const tid of this.clearAnimTimers) {
      window.clearTimeout(tid);
    }
    this.clearAnimTimers = [];
    if (this.clearRewardRaf) {
      window.cancelAnimationFrame(this.clearRewardRaf);
      this.clearRewardRaf = 0;
    }
  }

  private buildClearCriteriaHtml(
    hud: HudSnapshot,
    criteria: readonly [boolean, boolean, boolean],
  ): string {
    if (hud.starTutorialAutoThree) {
      return `<div class="clear-criteria-row is-met is-tutorial" data-star-row="1">${celebrationStarSvg('crit-star-ico')}<span class="crit-label">${L('新手过关即满 3★ · 已解锁第 2 关', 'Tutorial Clear = 3★ · Stage 2 unlocked')}</span><span class="crit-badge">✓</span></div>`;
    }
    const isBoss = Boolean(hud.isBossLevel);
    const goalTarget = Math.max(1, isBoss ? hud.bossMaxHp ?? 10 : hud.targetFish);
    const goalCur = Math.min(goalTarget, isBoss ? hud.bossHits ?? goalTarget : hud.bankedFish);
    const row1Label = isBoss ? L('偷鱼击倒总管', 'Defeat Boss') : L('通关送鱼', 'Bank Goal');
    const row1Val = `${goalCur}/${goalTarget}`;

    const lost = Math.max(0, hud.fishLostCount ?? 0);
    const maxLost = Math.max(0, hud.starMaxFishLost ?? 0);
    const row2Label = L(`丢鱼 ≤ ${maxLost} 次`, `Drops ≤ ${maxLost}`);
    const row2Val = criteria[1]
      ? L(`本局 ${lost} 次`, `${lost} dropped`)
      : L(`丢 ${lost} 次（超 ${lost - maxLost}）`, `${lost} (+${lost - maxLost})`);

    let row3Label: string;
    let row3Val: string;
    if (isBoss) {
      const maxSec = Math.max(1, hud.starMaxClearTimeSec ?? 35);
      const usedSec = Math.max(0, hud.clearTimeMs / 1000);
      const usedStr = usedSec.toFixed(1);
      const overStr = Math.max(0.1, usedSec - maxSec).toFixed(1);
      row3Label = L(`用时 < ${maxSec}s`, `Time < ${maxSec}s`);
      row3Val = criteria[2]
        ? L(`耗时 ${usedStr}s`, `${usedStr}s`)
        : L(`${usedStr}s（超 ${overStr}s）`, `${usedStr}s (+${overStr}s)`);
    } else {
      const minRem = Math.max(0, hud.starMinRemainingSec ?? 0);
      const remSec = Math.max(0, hud.clearTimeRemainingSec ?? hud.timeRemaining ?? 0);
      const remStr = remSec.toFixed(1);
      const gapStr = Math.max(0.1, minRem - remSec).toFixed(1);
      row3Label = L(`剩余 ≥ ${minRem}s`, `Left ≥ ${minRem}s`);
      row3Val = criteria[2]
        ? L(`剩 ${remStr}s`, `${remStr}s left`)
        : L(`剩 ${remStr}s（差 ${gapStr}s）`, `${remStr}s (-${gapStr}s)`);
    }

    const rows = [
      { idx: 1, ok: criteria[0], label: row1Label, val: row1Val },
      { idx: 2, ok: criteria[1], label: row2Label, val: row2Val },
      { idx: 3, ok: criteria[2], label: row3Label, val: row3Val },
    ];
    let nudgeHtml = '';
    if ((!criteria[1] || !criteria[2]) && hud.level >= 2 && hud.level <= TOTAL_LEVELS) {
      const gaps: string[] = [];
      if (!criteria[1]) {
        const dropExcess = Math.max(1, lost - maxLost);
        gaps.push(L(`少丢 ${dropExcess} 次鱼`, `${dropExcess} fewer drop${dropExcess > 1 ? 's' : ''}`));
      }
      if (!criteria[2]) {
        if (isBoss) {
          const maxSec = Math.max(1, hud.starMaxClearTimeSec ?? 35);
          const usedSec = Math.max(0, hud.clearTimeMs / 1000);
          const needFaster = Math.max(0.1, usedSec - maxSec + 0.1).toFixed(1);
          gaps.push(L(`再快 ${needFaster}s`, `${needFaster}s faster`));
        } else {
          const minRem = Math.max(0, hud.starMinRemainingSec ?? 0);
          const remSec = Math.max(0, hud.clearTimeRemainingSec ?? hud.timeRemaining ?? 0);
          const needFaster = Math.max(0.1, minRem - remSec).toFixed(1);
          gaps.push(L(`再快 ${needFaster}s`, `${needFaster}s faster`));
        }
      }
      if (gaps.length > 0) {
        nudgeHtml = `<div class="clear-unlock-nudge">${celebrationStarSvg('crit-star-ico')}<span>${L(`再${gaps.join('、')}即可拿满 3★！`, `Need ${gaps.join(' & ')} for a perfect 3★!`)}</span></div>`;
      }
    }
    return (
      rows
        .map(
          (r) =>
            `<div class="clear-criteria-row ${r.ok ? 'is-met' : 'is-miss'}" data-star-row="${r.idx}">${celebrationStarSvg('crit-star-ico')}<span class="crit-label">${r.label}</span><span class="crit-val">${r.val}</span><span class="crit-badge">${r.ok ? '✓' : '✗'}</span></div>`,
        )
        .join('') + nudgeHtml
    );
  }

  private startClearCelebration(hud: HudSnapshot): void {
    this.clearClearCelebrationTimers();
    const bonusFish = Math.max(0, hud.runBonusFish ?? 0);
    this.clearTargetStars = Math.max(1, Math.min(3, hud.clearStars ?? 1));
    const crit = hud.clearStarCriteria ?? [true, this.clearTargetStars >= 2, this.clearTargetStars >= 3];
    this.clearStarCriteria = [Boolean(crit[0]), Boolean(crit[1]), Boolean(crit[2])];
    this.clearTargetRewardFish = Math.max(0, hud.bankedFish + bonusFish);
    this.clearAnimDone = false;

    this.clearCard.classList.remove('stage-stars', 'stage-reward', 'stage-actions', 'is-settled');
    for (const slot of this.clearStarEls) {
      slot.classList.remove('is-lit', 'is-popped');
      slot.style.animationDelay = '';
    }
    this.clearCard.classList.add('stage-stars', 'stage-reward', 'stage-actions', 'is-settled');
    this.clearCriteriaBox
      .querySelectorAll<HTMLElement>('.clear-criteria-row')
      .forEach((row) => row.classList.add('is-revealed'));

    const litIndices = [0, 1, 2].filter((idx) => this.clearStarCriteria[idx]);
    if (litIndices.length === 0) litIndices.push(0);

    // 首帧即点亮全部达成星与奖励，绝不呈现「条件全打勾但顶部仍缺两星」的自相矛盾画面
    litIndices.forEach((slotIdx, step) => {
      const slot = this.clearStarEls[slotIdx];
      if (slot) {
        slot.style.animationDelay = '0ms';
        slot.classList.add('is-lit', 'is-popped');
      }
      const popPitch = Math.min(3, step + 1) as 1 | 2 | 3;
      const t = window.setTimeout(() => {
        this.handlers.onPlayStarPop?.(popPitch);
      }, step * 80);
      this.clearAnimTimers.push(t);
    });

    this.clearRewardVal.textContent = `+${this.clearTargetRewardFish}`;
    this.clearAnimDone = true;
    this.syncAdButtons(hud);
    if (isElementVisibleForFocus(this.clearNextBtn)) {
      this.clearNextBtn.focus();
    }
  }

  private finishClearCelebrationImmediately(): void {
    this.clearClearCelebrationTimers();
    for (let i = 0; i < this.clearStarEls.length; i++) {
      const slot = this.clearStarEls[i];
      if (this.clearStarCriteria[i]) {
        slot.classList.add('is-lit', 'is-popped');
      } else {
        slot.classList.remove('is-lit', 'is-popped');
      }
    }
    this.clearCriteriaBox
      .querySelectorAll<HTMLElement>('.clear-criteria-row')
      .forEach((row) => row.classList.add('is-revealed'));
    this.clearRewardVal.textContent = `+${this.clearTargetRewardFish}`;
    this.clearCard.classList.add('stage-stars', 'stage-reward', 'stage-actions', 'is-settled');
    this.clearAnimDone = true;
    if (isElementVisibleForFocus(this.clearNextBtn)) {
      this.clearNextBtn.focus();
    }
  }

  private startEndlessOverCount(targetFish: number): void {
    if (this.overEndlessRaf) {
      window.cancelAnimationFrame(this.overEndlessRaf);
      this.overEndlessRaf = 0;
    }
    const target = Math.max(0, Math.round(targetFish));
    const reduceMotion =
      this.settingsState.reduceFlashing ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduceMotion || target <= 0) {
      this.overEndlessVal.textContent = String(target);
      return;
    }
    this.overEndlessVal.textContent = '0';
    const durationMs = 380;
    const startAt = performance.now();
    let lastShown = -1;
    const step = (now: number): void => {
      const p = Math.min(1, (now - startAt) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const val = Math.round(target * eased);
      if (val !== lastShown) {
        lastShown = val;
        this.overEndlessVal.textContent = String(val);
        this.handlers.onPlayRewardTick?.(p);
      }
      if (p < 1) {
        this.overEndlessRaf = window.requestAnimationFrame(step);
      } else {
        this.overEndlessRaf = 0;
        this.overEndlessVal.textContent = String(target);
      }
    };
    this.overEndlessRaf = window.requestAnimationFrame(step);
  }

  private onPhaseChanged(prev: GamePhase, next: GamePhase, hud: HudSnapshot): void {
    this.resetDelivery();
    this.clearClearCelebrationTimers();
    if (this.overEndlessRaf) {
      window.cancelAnimationFrame(this.overEndlessRaf);
      this.overEndlessRaf = 0;
    }
    if (next === 'title' || next === 'playing') {
      if (this.hitEdgeArcTimer !== null) {
        window.clearTimeout(this.hitEdgeArcTimer);
        this.hitEdgeArcTimer = null;
      }
      this.hitEdgeArcEl.classList.add('hidden');
      this.hitEdgeArcEl.classList.remove('is-active', 'is-active-alt');
      if (this.audioCueTimer !== null) {
        window.clearTimeout(this.audioCueTimer);
        this.audioCueTimer = null;
      }
      this.audioCueEl.classList.add('hidden');
      this.audioCueEl.classList.remove('is-active', 'is-active-alt');
    }
    if (next !== 'playing' && this.pauseExitVisible) {
      this.closePauseExitModal(false);
    }
    this.closeSubOverlays();
    // 原生 lazy 在部分浏览器中仍会预取已隐藏的结算图；首局开始或结算展示时激活并自愈重试失效图。
    const resultPanels = next === 'playing' ? [this.clearModal, this.overModal]
      : next === 'gameover' ? [this.overModal] : next === 'levelclear' ? [this.clearModal] : [];
    for (const panel of resultPanels) {
      retryBrokenImages(panel, 2);
    }
    if (this.overRevealTimer !== null) {
      window.clearTimeout(this.overRevealTimer);
      this.overRevealTimer = null;
    }

    if (next === 'gameover') {
      this.clearModal.classList.add('hidden');
      this.closeEndingVideoModal();
      this.overReady = false;
      this.overModal.classList.remove('hidden');
      this.overModal.classList.add('is-delayed', 'is-locked');
      if (hud.mode === 'endless') {
        this.startEndlessOverCount(hud.levelFishEaten);
      }
      this.overRevealTimer = window.setTimeout(() => {
        this.overRevealTimer = null;
        this.overReady = true;
        this.overModal.classList.remove('is-locked');
        if (isElementVisibleForFocus(this.overRestartBtn)) {
          this.overRestartBtn.focus();
        }
      }, 450);
    } else if (next === 'levelclear') {
      this.overReady = false;
      this.overModal.classList.add('hidden');
      this.overModal.classList.remove('is-delayed', 'is-locked');
      if (hud.hasEndingVideo) {
        this.clearModal.classList.add('hidden');
        this.openEndingVideoModal(false, hud);
      } else {
        this.closeEndingVideoModal();
        this.clearModal.classList.remove('hidden');
        void this.ensurePregameBlindbox();
        this.startClearCelebration(hud);
      }
    } else {
      this.overReady = false;
      this.overModal.classList.add('hidden');
      this.overModal.classList.remove('is-delayed', 'is-locked', 'is-submodal-covered');
      this.clearModal.classList.add('hidden');
      this.clearModal.classList.remove('is-submodal-covered');
      if (next === 'playing') {
        this.closeEndingVideoModal();
        if (this.toastHideTimer !== null) {
          window.clearTimeout(this.toastHideTimer);
          this.toastHideTimer = null;
        }
        if (this.toastOutTimer !== null) {
          window.clearTimeout(this.toastOutTimer);
          this.toastOutTimer = null;
        }
        this.toastEl.classList.add('hidden');
      }
    }

    if (prev === 'gameover' || prev === 'levelclear' || next === 'playing') {
      this.lastFishEaten = 0;
      this.hudStar2Lost = false;
      this.hudStar3Lost = false;
      this.lastHudStarsKey = '';
    }
    this.syncModalInertState();
  }

  /**
   * 零强制同步回流（0 Reflow）的 CSS 动画重播：通过 `cls` 与 `cls-alt` 两个同名 keyframes 交替切换，
   * 彻底消除快按左右时 `void el.offsetWidth` 引发的整页同步重排卡顿。
   */
  private replayAnimation(el: HTMLElement, cls: string): void {
    const alt = `${cls}-alt`;
    if (el.classList.contains(cls)) {
      el.classList.remove(cls);
      el.classList.add(alt);
    } else {
      el.classList.remove(alt);
      el.classList.add(cls);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.modalOpenSeq++;
    this.stopListeningKeyBind();
    this.unsubInputDevice();
    this.resetDelivery();
    this.clearClearCelebrationTimers();
    if (this.overEndlessRaf) {
      window.cancelAnimationFrame(this.overEndlessRaf);
      this.overEndlessRaf = 0;
    }
    this.homeViewRequest++;
    window.removeEventListener('keydown', this.onMenuKeyDown);
    window.removeEventListener('fishycat-gamepad-pause', this.onGamepadPause);
    window.removeEventListener('fishycat-gamepad-disconnect', this.onGamepadDisconnect);
    window.removeEventListener('fishycat-gamepad-nav', this.onGamepadNav as EventListener);
    this.uiStage.root.removeEventListener('click', this.onUiClickTap);
    if (this.achievementTimer !== null) window.clearTimeout(this.achievementTimer);
    if (this.achievementOutTimer !== null) window.clearTimeout(this.achievementOutTimer);
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    if (this.toastOutTimer !== null) window.clearTimeout(this.toastOutTimer);
    if (this.initMuteToastTimer !== null) {
      window.clearTimeout(this.initMuteToastTimer);
      this.initMuteToastTimer = null;
    }
    if (this.overRevealTimer !== null) window.clearTimeout(this.overRevealTimer);
    if (this.titleLeaveTimer !== null) window.clearTimeout(this.titleLeaveTimer);
    if (this.hitEdgeArcTimer !== null) window.clearTimeout(this.hitEdgeArcTimer);
    if (this.audioCueTimer !== null) window.clearTimeout(this.audioCueTimer);
    this.clearFinaleVeilFadeTimer();
    this.endingVideo.pause();
    this.finaleWhiteVeil.remove();
    this.dangerFx.remove();
    this.speedFx.remove();
    this.hudBar.remove();
    this.startCountdownLayer.remove();
    this.finalTenLayer.remove();
    this.controlsHint.remove();
    this.guideOverlay.dispose();
    this.hitEdgeArcEl.remove();
    this.audioCueEl.remove();
    this.toastEl.remove();
    this.achievementToastEl.remove();
    this.titleModal.remove();
    this.modeSelector.dispose();
    this.levelCarousel.dispose();
    this.catShop?.dispose();
    this.leaderboard?.dispose();
    this.achievementsPanel?.dispose();
    this.wantedPoster?.close();
    this.familyNest.close();
    this.pregameBlindbox?.dispose();
    this.roguelikeDraft?.close();
    this.dailySpecialModal?.close();
    this.electricWallDropBar.remove();
    this.clearModal.remove();
    this.endingModal.remove();
    this.overModal.remove();
    this.pauseExitModal.remove();
    this.settingsModal.remove();
    this.contextLostModal.remove();
  }
}
