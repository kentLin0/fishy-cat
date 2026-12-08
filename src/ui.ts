import endingVideoUrl from './assets/video/ending-family.mp4?url';
import type { UiStageHandle } from './display/ui-stage';
import {
  clientPointToContainerCss,
  logicalRectToCss,
  rectsIntersect,
  type ExclusionRect,
  type SafeAreaManager,
} from './display/safe-area';
import type { GameInput } from './input/input-layer';
import type { InputPlatform } from './input/input-platform';
import { normalizeKeyboardCode } from './input/input-primitives';
import { DEFAULT_CAT_ID, SHOP_CAT_LIST, type CatId } from './cats';
import { formatDurationMs, getLocale, L, toggleLocale } from './i18n';
import { getLevelConfig, TOTAL_LEVELS } from './levels';
import type { GameLeaderboardService } from './leaderboard-service';
import type { PlayerProgressState, RedeemResult } from './progression';
import { getAchievementMeta, type AchievementId } from './achievements';
import { loadGameSettings, saveGameSettings, type AccessibilityAndAudioSettings } from './settings';
import type { GameMode, GamePhase, HudSnapshot, ToastNotice } from './types';
import { GuideOverlay } from './ui/guide-overlay';
import { HomeLevelCarousel } from './ui/level-select';
import { HomeModeSelector } from './ui/mode-select';
import { CatShopOverlay } from './ui/cat-shop';
import { LeaderboardOverlay } from './ui/leaderboard-panel';
import { HOME_UI_ART } from './ui/home-art';
import {
  HUD_ICONS,
  hudArrowHtml,
  hudIconHtml,
  timerUrgentRaysSvg,
  unlockSparkSvg,
} from './ui/hud-art';
import {
  clayTitleEnSvg,
  STALL_ART,
  stallAwningSvg,
  stallCircleIconSvg,
  stallIconCircleButtonHtml,
  subtitleSproutSvg,
  woodGreenImageButtonHtml,
  woodSoundImageButtonHtml,
} from './ui/stall-modal';

export interface UiHandlers {
  onStart: (level?: number) => void;
  onStartEndless: () => void;
  onPreviewLevel?: (level: number) => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onReturnTitle: () => void;
  onReload?: () => void;
  /** 切换静音，返回切换后的静音状态 */
  onToggleSound?: () => boolean;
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
}

/** 开放猫舍兑换与切换角色。 */
export const CAT_SHOP_ENABLED = true;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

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
  private readonly hudTopActions: HTMLDivElement;
  private readonly hudHelpBtn: HTMLButtonElement;
  private readonly hudExitBtn: HTMLButtonElement;
  private readonly hudAggroCard: HTMLDivElement;
  private readonly hudLevelBadge: HTMLSpanElement;
  private readonly hudFishLabel: HTMLSpanElement;
  private readonly fishProgressVal: HTMLSpanElement;
  private readonly carriedFishLabel: HTMLSpanElement;
  private readonly bankNotice: HTMLSpanElement;
  private readonly fishGoalDots: HTMLDivElement;
  private readonly elapsedVal: HTMLSpanElement;
  private readonly distVal: HTMLSpanElement;

  private readonly hateVal: HTMLSpanElement;
  private readonly hateFill: HTMLDivElement;
  private readonly carryPill: HTMLDivElement;
  private readonly chaseBox: HTMLDivElement;
  private readonly chaseText: HTMLSpanElement;
  private readonly escapeFill: HTMLDivElement;

  private readonly controlsHint: HTMLDivElement;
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
  private readonly homePlayerNameEl: HTMLSpanElement;
  private readonly homeCornerActions: HTMLDivElement;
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
  private readonly catShop: CatShopOverlay;
  private readonly leaderboard: LeaderboardOverlay;
  private homeView: 'mode' | 'stage' = 'mode';
  private homeViewRequest = 0;

  // ── 普通关卡过关弹窗（第 1~9 关，市井木鱼摊招牌） ──
  private readonly clearModal: HTMLDivElement;
  private readonly clearCard: HTMLDivElement;
  private readonly clearTitle: HTMLHeadingElement;
  private readonly clearSubtitle: HTMLSpanElement;
  private readonly clearRecordTag: HTMLDivElement;
  private readonly clearFishVal: HTMLElement;
  private readonly clearTimeVal: HTMLElement;
  private readonly clearBestVal: HTMLElement;
  private readonly clearWalletVal: HTMLElement;
  private readonly clearNextBox: HTMLDivElement;
  private readonly clearNextBtn: HTMLButtonElement;
  private readonly clearNextBtnText: HTMLSpanElement;
  private readonly clearShopBtn: HTMLButtonElement;

  // ── 第 10 关终章全屏纯净结局视频 + 暖白转场幕布 + 播完/跳过模式选择对话框 ──
  private readonly endingModal: HTMLDivElement;
  private readonly endingCard: HTMLDivElement;
  private readonly endingVideo: HTMLVideoElement;
  private readonly endingPlayOverlay: HTMLButtonElement;
  private readonly endingSkipBtn: HTMLButtonElement;
  private readonly endingChoiceBackdrop: HTMLDivElement;
  private readonly endingStatsRow: HTMLDivElement;
  private readonly finaleWhiteVeil: HTMLDivElement;

  // ── 翻车 / 超时 / 无限模式结算弹窗（松石绿波浪雨棚鱼摊） ──
  private readonly overModal: HTMLDivElement;
  private readonly overCard: HTMLDivElement;
  private readonly overTitle: HTMLHeadingElement;
  private readonly overReason: HTMLSpanElement;
  private readonly overRecordTag: HTMLSpanElement;
  private readonly overFishLabel: HTMLSpanElement;
  private readonly overBalanceLabel: HTMLSpanElement;
  private readonly overEscapedLabel: HTMLSpanElement;
  private readonly overStageDistLabel: HTMLSpanElement;
  private readonly overFishVal: HTMLElement;
  private readonly overBalanceVal: HTMLElement;
  private readonly overEscapedVal: HTMLElement;
  private readonly overStageDistVal: HTMLElement;
  private readonly overLevelsBtn: HTMLButtonElement;
  private readonly overRankBtn: HTMLButtonElement;
  private readonly overShopBtn: HTMLButtonElement;
  private readonly overRestartBtn: HTMLButtonElement;
  private readonly overRestartBtnText: HTMLSpanElement;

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
  private readonly pauseExitConfirmBtn: HTMLButtonElement;
  private readonly pauseExitConfirmLabel: HTMLSpanElement;
  private readonly pauseSettingsBtn: HTMLButtonElement;
  private readonly settingsModal: HTMLDivElement;
  private readonly settingsBgmRange: HTMLInputElement;
  private readonly settingsSfxRange: HTMLInputElement;
  private readonly settingsBgmVal: HTMLSpanElement;
  private readonly settingsSfxVal: HTMLSpanElement;
  private readonly settingsFlashToggle: HTMLInputElement;
  private readonly settingsShakeToggle: HTMLInputElement;
  private readonly settingsCloseBtn: HTMLButtonElement;
  private readonly toastEl: HTMLDivElement;
  private readonly achievementToastEl: HTMLDivElement;
  private readonly achievementQueue: AchievementId[] = [];
  private achievementActive = false;
  private achievementTimer: number | null = null;
  private achievementOutTimer: number | null = null;
  private settingsState: AccessibilityAndAudioSettings = loadGameSettings();
  private settingsVisible = false;
  private pauseExitVisible = false;

  private progressState: PlayerProgressState = {
    fishBalance: 0,
    totalFishEarned: 0,
    fishSpent: 0,
    bestFish: 0,
    highestLevelCleared: 0,
    currentLevel: 1,
    levelBestFish: {},
    levelBestTimesMs: {},
    bestTotalClearMs: 0,
    endlessBestFish: 0,
    endlessBestTimeMs: 0,
    unlockedCats: [DEFAULT_CAT_ID],
    selectedCat: DEFAULT_CAT_ID,
    lastSyncSource: 'none',
  };

  private toastHideTimer: number | null = null;
  private toastOutTimer: number | null = null;
  private overRevealTimer: number | null = null;
  private titleLeaveTimer: number | null = null;
  private overReady = false;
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
  private lastElapsedText = '';
  private lastDistText = '';
  private lastTimerText = '';
  private lastHateText = '';
  private lastHateWidth = '';
  private lastEscapeWidth = '';
  private readonly soundButtons: HTMLButtonElement[] = [];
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
    this.hudLayer = uiStage.layer('hud');
    this.panelLayer = uiStage.layer('panel');
    this.modalLayer = uiStage.layer('modal');
    this.toastLayer = uiStage.layer('toast');
    this.handlers = handlers;

    // ── 顶部 HUD（1:1 复刻「柚子集市-HUD卡片设计与切图」01 行程统计 / 02 商贩追击 / 03 速度倍率 / 09 关卡倒计时） ──
    this.hudBar = document.createElement('div');
    this.hudBar.className = 'cat-hud hidden';
    this.hudBar.innerHTML = `
      <div class="hud-card hud-stats" data-role="hud-stats">
        <div class="hud-stats-top">
          <div class="hud-stat-col">
            <div class="hud-col-head">
              ${hudIconHtml('fish', 'hud-ico-sm')}
              <span class="hud-col-title" data-role="hud-fish-title">已送回</span>
            </div>
            <span class="hud-stat-number fish-stat-value" data-role="fish-progress">0/1</span>
          </div>
          <div class="hud-stat-col">
            <div class="hud-col-head">
              ${hudIconHtml('clock', 'hud-ico-sm')}
              <span class="hud-col-title" data-i18n="hud-elapsed">用时</span>
            </div>
            <span class="hud-stat-number" data-role="elapsed">0.0s</span>
          </div>
          <div class="hud-stat-col">
            <div class="hud-col-head">
              ${hudIconHtml('paw', 'hud-ico-sm')}
              <span class="hud-col-title" data-i18n="hud-dist">距离</span>
            </div>
            <span class="hud-stat-number" data-role="dist">0m</span>
          </div>
        </div>
        <div class="hud-stats-bottom">
          <span class="hud-level-pill" data-role="hud-level">Lv.1</span>
          <span class="hud-carried-fish" data-role="carried-fish">嘴里 0 条</span>
          <span class="sr-only" data-role="bank-notice" role="status" aria-live="polite"></span>
          <div class="fish-goal-dots" data-role="fish-goal-dots" aria-hidden="true"></div>
        </div>
      </div>

      <div class="hud-timer-pill hidden" data-role="hud-timer" aria-live="off">
        <span class="hud-timer-icon-wrap" aria-hidden="true">
          ${timerUrgentRaysSvg()}
          <span class="hud-timer-icon" data-role="hud-timer-icon">${hudIconHtml('clock', 'hud-ico-timer')}</span>
        </span>
        <span class="hud-timer-val" data-role="hud-timer-val">${formatClockSeconds(getLevelConfig(1).timeLimitSec)}</span>
      </div>

      <div class="hud-top-actions" data-role="hud-top-actions">
        <button type="button" class="hud-help-btn" data-qa="hud-rule-help" aria-label="查看本关规则演示" title="查看本关规则演示">
          <svg class="hud-help-ico" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M10.3 10.4a3.85 3.85 0 0 1 7.5 1.1c0 2.2-3.8 2.6-3.8 5v.6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="14" cy="21.5" r="1.85" fill="currentColor"/>
          </svg>
        </button>
        <button type="button" class="hud-exit-btn" data-qa="hud-exit" aria-label="暂停并退出本局" title="退出（Esc）">
          <svg class="hud-exit-ico" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M12 5H7.5A2.5 2.5 0 0 0 5 7.5v13A2.5 2.5 0 0 0 7.5 23H12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M17.5 9.5L22.5 14l-5 4.5M10.5 14h11.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <span data-role="hud-exit-label">退出</span>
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
        <div class="carry-pill hidden" data-role="carry-pill"></div>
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
    this.carriedFishLabel = this.hudBar.querySelector('[data-role="carried-fish"]')!;
    this.bankNotice = this.hudBar.querySelector('[data-role="bank-notice"]')!;
    this.fishProgressVal = this.hudBar.querySelector('[data-role="fish-progress"]')!;
    this.fishGoalDots = this.hudBar.querySelector('[data-role="fish-goal-dots"]')!;
    this.elapsedVal = this.hudBar.querySelector('[data-role="elapsed"]')!;
    this.distVal = this.hudBar.querySelector('[data-role="dist"]')!;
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
      <span class="hint-key-group" data-hint="jump"><kbd>Space</kbd><em>上墙</em></span>
    `;
    this.hudLayer.append(this.controlsHint);

    // ── 第一关手把手交互式实操引导层（挂在 hudLayer 顶部，不拦任何点击与按键） ──
    this.guideOverlay = new GuideOverlay(this.hudLayer, platform, input);

    // ── 实时飘字吐司 & 成就勋章吐司 ──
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
            <span class="home-player-ico" aria-hidden="true">🐱</span>
            <span class="home-player-name" data-role="home-player-name"></span>
          </div>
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
          <button type="button" class="home-wood-icon-btn home-settings-icon-btn" data-qa="open-settings" aria-label="游戏设置" title="游戏设置">
            <img src="${HOME_UI_ART.btnSettingsWood}" alt="" draggable="false" />
            <span class="home-icon-tag" data-i18n="home-settings-tag">设置</span>
          </button>
          <button type="button" class="home-wood-icon-btn home-lang-icon-btn" data-qa="lang-toggle" aria-label="Switch language">
            <img src="${HOME_UI_ART.btnLangWood}" alt="" draggable="false" />
            <span class="home-icon-tag home-lang-tag" data-role="lang-toggle-label">EN</span>
          </button>
        </div>
      </div>

      <div class="title-hero" data-role="title-hero">
        <div class="title-logo-wrap" role="heading" aria-level="1" aria-label="哈基米偷鱼吃 Fishy Cat">
          <svg class="title-logo-svg" viewBox="0 2 720 192" aria-hidden="true">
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
              <filter id="hajimiLogoShadow" x="-10%" y="-14%" width="120%" height="140%">
                <feDropShadow dx="0" dy="9" stdDeviation="6" flood-color="#5c3b1e" flood-opacity="0.3"/>
              </filter>
            </defs>
            <g class="title-bolt-fx">
              <path d="M52 132 L192 98 L174 114 L366 78 L346 96 L560 56 L544 72 L668 46"
                    fill="none" stroke="url(#hajimiBoltGrad)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" opacity=".55"/>
              <path d="M74 128 L194 99 L179 112 L366 79 L351 93 L558 58 L546 70 L654 48"
                    fill="none" stroke="#ffffff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" opacity=".95"/>
            </g>
            <g class="title-ears" filter="url(#hajimiLogoShadow)">
              <path d="M84 62 L71 22 L108 45 Z" fill="#eb9a4a" stroke="#5b3b24" stroke-width="6.5" stroke-linejoin="round"/>
              <path d="M85 54 L78 32 L100 46 Z" fill="#f5acb2"/>
              <path d="M126 45 L154 20 L147 61 Z" fill="#eb9a4a" stroke="#5b3b24" stroke-width="6.5" stroke-linejoin="round"/>
              <path d="M132 47 L146 31 L143 54 Z" fill="#f5acb2"/>
            </g>
            <g class="title-fish-badge" transform="translate(616 42) rotate(-14)" filter="url(#hajimiLogoShadow)">
              <path d="M24 0 L42 -14 L38 0 L42 14 Z" fill="#e58c2e" stroke="#5b3b24" stroke-width="4" stroke-linejoin="round"/>
              <ellipse cx="0" cy="0" rx="26" ry="17" fill="#f7b94c" stroke="#5b3b24" stroke-width="4.5"/>
              <path d="M-8 -10 Q0 -4 -8 2 M2 -11 Q10 -4 2 3" fill="none" stroke="#fff4d1" stroke-width="3.2" stroke-linecap="round"/>
              <circle cx="-13" cy="-3" r="3.4" fill="#3a302a"/>
              <circle cx="-14.2" cy="-4.3" r="1.2" fill="#ffffff"/>
              <ellipse cx="-10" cy="4" rx="3.4" ry="2" fill="#f4a8a4" opacity=".9"/>
            </g>
            <g filter="url(#hajimiLogoShadow)">
              <text data-role="title-logo-text" x="356" y="138" text-anchor="middle" font-size="96" font-weight="700" letter-spacing="5"
                    fill="#633818" stroke="#633818" stroke-width="28" stroke-linejoin="round" paint-order="stroke"
                    font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold','PingFang SC','Microsoft YaHei',sans-serif">哈基米偷鱼吃</text>
              <text data-role="title-logo-text" x="356" y="135" text-anchor="middle" font-size="96" font-weight="700" letter-spacing="5"
                    fill="#fffdf6" stroke="#fffdf6" stroke-width="16" stroke-linejoin="round" paint-order="stroke"
                    font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold','PingFang SC','Microsoft YaHei',sans-serif">哈基米偷鱼吃</text>
              <text data-role="title-logo-text" x="356" y="135" text-anchor="middle" font-size="96" font-weight="700" letter-spacing="5"
                    fill="url(#hajimiFillGrad)"
                    font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold','PingFang SC','Microsoft YaHei',sans-serif">哈基米偷鱼吃</text>
            </g>
            <g fill="#fffdf6" stroke="#5b3b24" stroke-width="2.5" opacity=".92" transform="translate(92 158) rotate(-14)">
              <ellipse cx="0" cy="6" rx="8" ry="6"/>
              <circle cx="-9" cy="-4" r="3.3"/>
              <circle cx="-3" cy="-8" r="3.5"/>
              <circle cx="4" cy="-8" r="3.5"/>
              <circle cx="10" cy="-4" r="3.3"/>
            </g>
          </svg>
        </div>
      </div>

      <div class="home-carousel-mount" data-role="home-carousel-mount"></div>

      <div class="home-stage-loading-overlay hidden" data-role="home-stage-loading" role="status" aria-live="polite">
        <div class="home-stage-loading-card">
          <div class="home-stage-loading-ring">
            <span class="ui-warm-spinner is-lg" aria-hidden="true"></span>
            <span class="home-stage-loading-paw" aria-hidden="true">🐾</span>
          </div>
          <span class="home-stage-loading-text" data-role="home-stage-loading-text">正在准备关卡…</span>
        </div>
      </div>

      <div class="title-dock home-action-dock" data-role="title-dock">
        <button type="button" class="home-wood-circle-btn" data-qa="replay-level-1" aria-label="重练第 1 关新手实操" title="重练第 1 关新手实操">
          <img src="${HOME_UI_ART.btnReplayWood}" alt="" draggable="false" />
        </button>

        <button type="button" class="home-wood-start-btn" data-qa="start">
          <img class="home-wood-start-bg" data-role="home-start-bg" src="${HOME_UI_ART.btnGreenWood}" alt="" draggable="false" />
          <span class="home-wood-start-label">
            <span class="home-btn-spinner" data-role="home-start-spinner" aria-hidden="true"></span>
            <span class="home-wood-start-text" data-role="home-start-label">开始新手课</span>
          </span>
        </button>

        <button type="button" class="sound-btn home-wood-circle-btn stall-img-sound-btn" data-qa="sound-toggle" aria-pressed="false" aria-label="关闭音乐与音效" title="音乐与音效（M）">
          <img class="stall-btn-img" src="${HOME_UI_ART.btnSoundWood}" alt="" draggable="false" />
          <svg class="stall-sound-mute-slash" viewBox="0 0 100 100" aria-hidden="true">
            <line x1="25" y1="25" x2="75" y2="75" stroke="#fff7e2" stroke-width="14" stroke-linecap="round"/>
            <line x1="25" y1="25" x2="75" y2="75" stroke="#c8432b" stroke-width="8" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
    `;
    this.panelLayer.append(this.titleModal);

    this.homeFishBadge = this.titleModal.querySelector<HTMLDivElement>('[data-role="title-wallet-badge"]')!;
    this.homePlayerPill = this.titleModal.querySelector<HTMLDivElement>('[data-role="home-player-pill"]')!;
    this.homePlayerNameEl = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-player-name"]')!;
    this.homeCornerActions = this.titleModal.querySelector<HTMLDivElement>('[data-role="title-meta-bar"]')!;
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
          void this.launchWithSelectedCat(() => this.handlers.onStartEndless());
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
        !this.catShop.isVisible() &&
        !this.leaderboard.isVisible() &&
        !this.settingsVisible &&
        !this.endingVisible,
    });

    this.stageWrap = document.createElement('div');
    this.stageWrap.className = 'home-stage-wrap hidden';
    this.stageWrap.dataset.role = 'home-stage-wrap';
    carouselMount.append(this.stageWrap);

    this.levelCarousel = new HomeLevelCarousel(this.stageWrap, {
      onSelectAndPlay: (level) => {
        void this.launchWithSelectedCat(() => this.handlers.onStart(level));
      },
      onWatchEnding: () => {
        this.openEndingVideoModal(true);
      },
      onLockedTap: (prevLv, targetLv) => {
        this.showToast({
          id: Date.now(),
          text: L(
            `需先通关第 ${prevLv} 关，才能解锁第 ${targetLv} 关！`,
            `Clear Level ${prevLv} first to unlock Level ${targetLv}!`,
          ),
          tone: 'warn',
        });
      },
      onActiveLevelChange: (level, unlocked, cleared) => {
        if (this.homeView === 'stage') {
          this.syncHomeStartButton(level, unlocked, cleared);
        }
        if (this.currentPhase === 'title') {
          this.handlers.onPreviewLevel?.(level);
        }
      },
      canHandleKeyboard: () =>
        this.currentPhase === 'title' &&
        this.homeView === 'stage' &&
        !this.catShop.isVisible() &&
        !this.leaderboard.isVisible() &&
        !this.settingsVisible &&
        !this.endingVisible,
    });

    // 闯关模式选关视图的「返回模式选择」大号纯图标木圆钮
    this.backToModesBtn = document.createElement('button');
    this.backToModesBtn.type = 'button';
    this.backToModesBtn.className = 'stall-icon-circle-btn kind-back home-mode-back-circle';
    this.backToModesBtn.dataset.qa = 'back-to-modes';
    this.backToModesBtn.setAttribute('aria-label', L('返回模式选择', 'Back to Modes'));
    this.backToModesBtn.setAttribute('title', L('返回模式选择', 'Back to Modes'));
    this.backToModesBtn.innerHTML = stallCircleIconSvg('back');
    this.backToModesBtn.addEventListener('click', () => {
      this.backToModesBtn.blur();
      this.setHomeView('mode');
    });
    const dotsBar = this.levelCarousel.root.querySelector<HTMLElement>('.lv-dots-bar');
    if (dotsBar && dotsBar.parentElement) {
      const footerRow = document.createElement('div');
      footerRow.className = 'lv-stage-footer-row';
      dotsBar.parentElement.insertBefore(footerRow, dotsBar);
      footerRow.append(this.backToModesBtn, dotsBar);
    } else {
      this.stageWrap.prepend(this.backToModesBtn);
    }

    const langToggleBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="lang-toggle"]')!;
    langToggleBtn.addEventListener('click', () => {
      langToggleBtn.blur();
      const next = toggleLocale();
      this.showToast({
        id: -2,
        text: next === 'en' ? 'Switched to English' : '已切换为简体中文',
        tone: 'boost',
      });
    });

    this.titleStartBtn.addEventListener('click', () => {
      this.titleStartBtn.blur();
      if (this.homeView === 'mode') {
        if (this.modeSelector.getSelectedMode() === 'endless') {
          void this.launchWithSelectedCat(() => this.handlers.onStartEndless());
        } else {
          void this.launchWithSelectedCat(() => this.handlers.onStart(this.progressState.currentLevel));
        }
      } else {
        this.levelCarousel.startSelectedLevel();
      }
    });
    const replayLv1Btn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="replay-level-1"]')!;
    replayLv1Btn.addEventListener('click', () => {
      replayLv1Btn.blur();
      void this.launchWithSelectedCat(() => this.handlers.onStart(1));
    });
    const titleRankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]')!;
    titleRankBtn.addEventListener('click', () => {
      titleRankBtn.blur();
      if (this.homeView === 'mode' && this.modeSelector.getSelectedMode() === 'endless') {
        this.leaderboard.open('endless');
      } else {
        this.leaderboard.open('level', this.levelCarousel.getActiveLevel());
      }
    });
    this.titleModal.dataset.homeView = this.homeView;

    // ── 猫舍高清立绘展示与鲜鱼兑换抽屉 ──
    this.catShop = new CatShopOverlay(this.panelLayer, {
      onPreloadCat: (catId) => this.handlers.onPreloadCat?.(catId),
      onEnsureCatReady: (catId) => this.handlers.onEnsureCatReady?.(catId) ?? Promise.resolve(true),
      onSelectCat: (catId) => this.handlers.onSelectCat?.(catId) ?? false,
      onRedeemCat: (catId) =>
        this.handlers.onRedeemCat?.(catId) ?? { ok: false, reason: 'not_for_sale', catId },
      onVisibilityChange: () => {
        this.syncTitleVisibility();
        if (this.lastViewportW > 0 && this.lastViewportH > 0) {
          this.updateLayout(this.lastViewportW, this.lastViewportH);
        }
      },
      onNotice: (text, tone) => {
        this.showToast({ id: Date.now(), text, tone });
      },
    });
    this.titleModal.querySelector<HTMLButtonElement>('[data-qa="home-open-shop"]')!.addEventListener('click', () => {
      if (CAT_SHOP_ENABLED) this.catShop.open();
    });
    this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-settings"]')!.addEventListener('click', () => {
      this.openSettingsModal();
    });

    // ── 普通关卡过关结算界面（第 1~9 关，3D 软黏土透明分片 1:1 拼装 + 招牌外侧悬浮功能条） ──
    this.clearModal = document.createElement('div');
    this.clearModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.clearModal.innerHTML = `
      <div class="modal-card stall-modal-card stall-art-card stall-theme-clear" data-role="clear-card">
        <div class="stall-art-stage">
          <img class="stall-frame-bg" decoding="sync" data-src="${STALL_ART.frame}" alt="" draggable="false" />
          <img class="stall-crate-img" decoding="sync" data-src="${STALL_ART.crateClear}" alt="" draggable="false" />
          <h2 class="stall-title-img-wrap" data-role="clear-title" aria-label="本关过关啦！">
            <span class="sr-only" data-role="title-sr">本关过关啦！</span>
            <img class="stall-title-img art-title-zh" decoding="sync" data-src="${STALL_ART.titleClear}" alt="" draggable="false" />
            <span class="stall-title-img art-title-en">${clayTitleEnSvg('clearTitle', 'LEVEL CLEAR!', 'clear')}</span>
          </h2>
          <div class="stall-art-subtitle">
            ${subtitleSproutSvg('left')}
            <span class="stall-subtitle-text" data-role="clear-subtitle">第 1 关 · 鲜鱼已送回！</span>
            ${subtitleSproutSvg('right')}
            <span class="stall-art-record hidden" data-role="clear-record-tag">${hudIconHtml('bolt', 'rec-ico')}<span data-i18n="clear-record-text">新纪录</span></span>
          </div>

          <div class="over-stat stall-art-plaque plaque-r1-l">
            <span class="plaque-label plaque-icon" aria-hidden="true">${hudIconHtml('fish', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="clear-fish">1/1</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r1-r">
            <span class="plaque-label plaque-icon" aria-hidden="true">${hudIconHtml('clock', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="clear-time">0.00s</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-l">
            <span class="plaque-label plaque-icon" aria-hidden="true">${hudIconHtml('trophy', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="clear-best">0.00s</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-r">
            <span class="plaque-label plaque-icon" aria-hidden="true">${hudIconHtml('fish', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="clear-wallet">0</strong>
          </div>

          ${woodGreenImageButtonHtml('next-level', 'clear-next-label', '进入第 2 关')}
          ${woodSoundImageButtonHtml('sound-toggle-clear')}
        </div>

        <div class="stall-external-dock">
          <div class="stall-next-ribbon" data-role="clear-next-box"></div>
          <div class="stall-icon-dock">
            ${stallIconCircleButtonHtml('clear-replay', 'replay', '重玩本关')}
            ${stallIconCircleButtonHtml('clear-open-levels', 'levels', '关卡卡片')}
            ${stallIconCircleButtonHtml('clear-open-shop', 'shop', '猫舍换猫', 'stall-mini-shop', !CAT_SHOP_ENABLED)}
            ${stallIconCircleButtonHtml('clear-open-leaderboard', 'rank', '单关最快榜')}
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.clearModal);
    this.clearCard = this.clearModal.querySelector('[data-role="clear-card"]')!;
    this.clearTitle = this.clearModal.querySelector('[data-role="clear-title"]')!;
    this.clearSubtitle = this.clearModal.querySelector('[data-role="clear-subtitle"]')!;
    this.clearRecordTag = this.clearModal.querySelector('[data-role="clear-record-tag"]')!;
    this.clearFishVal = this.clearModal.querySelector('[data-role="clear-fish"]')!;
    this.clearTimeVal = this.clearModal.querySelector('[data-role="clear-time"]')!;
    this.clearBestVal = this.clearModal.querySelector('[data-role="clear-best"]')!;
    this.clearWalletVal = this.clearModal.querySelector('[data-role="clear-wallet"]')!;
    this.clearNextBox = this.clearModal.querySelector('[data-role="clear-next-box"]')!;
    this.clearNextBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="next-level"]')!;
    this.clearNextBtnText = this.clearModal.querySelector<HTMLSpanElement>('[data-role="clear-next-label"]')!;
    this.clearShopBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-open-shop"]')!;

    this.clearNextBtn.addEventListener('click', () => {
      this.clearNextBtn.blur();
      this.handlers.onNextLevel();
    });
    const clearReplayBtn = this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-replay"]')!;
    clearReplayBtn.addEventListener('click', () => {
      clearReplayBtn.blur();
      this.handlers.onRestart();
    });
    this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-open-levels"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.returnToHomeLevelCard(Math.min(TOTAL_LEVELS, this.lastHudLevel + 1));
    });
    this.clearShopBtn.addEventListener('click', () => {
      this.clearShopBtn.blur();
      if (!CAT_SHOP_ENABLED) return;
      this.catShop.open();
    });
    this.clearModal.querySelector<HTMLButtonElement>('[data-qa="clear-open-leaderboard"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.leaderboard.open('level', this.lastHudLevel);
    });

    // ── 第 10 关终章全屏纯净结局视频（隐藏一切视频原生控件 + 右上角跳过 + 播完/跳过弹出双模式选择框） ──
    this.endingModal = document.createElement('div');
    this.endingModal.className = 'ending-cinema-wrap hidden';
    this.endingModal.innerHTML = `
      <div class="ending-cinema-stage">
        <video
          class="ending-cinema-video"
          data-role="ending-video"
          preload="metadata"
          playsinline
          webkit-playsinline="true"
          disablePictureInPicture
          controlsList="nodownload noplaybackrate noremoteplayback"
        ></video>
      </div>
      <button type="button" class="ending-skip-btn" data-qa="ending-skip" aria-label="跳过结局视频">
        <span data-i18n="ending-skip">跳过</span>
        <span class="ending-skip-ico" aria-hidden="true">⏭</span>
      </button>
      <button type="button" class="ending-play-overlay hidden" data-qa="ending-play-btn" aria-label="播放结局视频">
        <span class="ending-play-icon" aria-hidden="true">▶</span>
      </button>
      <div class="ending-choice-backdrop hidden" data-role="ending-choice-backdrop">
        <div class="modal-card stall-modal-card stall-theme-finale ending-choice-card" data-role="ending-card">
          <div class="stall-awning">${stallAwningSvg('finale')}</div>
          <div class="stall-board stall-board-finale ending-choice-board">
            <div class="finale-head-block">
              <div class="badge-pill finale-pill">${hudIconHtml('trophy', 'chip-ico')}<span data-i18n="ending-badge-text">第 10 关 · 终章通关</span></div>
              <h2 class="ending-title" data-i18n="ending-title">回家开饭啦！</h2>
            </div>
            <div class="ending-stats-row" data-role="ending-stats-row"></div>
            <div class="ending-choice-actions">
              <button type="button" class="ending-mode-btn is-stage" data-qa="ending-replay-level">
                <span class="ending-mode-ico" aria-hidden="true">${hudIconHtml('fish', 'ending-art-ico')}</span>
                <span class="ending-mode-label" data-role="ending-replay-label">继续玩第 10 关</span>
              </button>
              <button type="button" class="ending-mode-btn is-endless" data-qa="ending-start-endless">
                <span class="ending-mode-ico" aria-hidden="true">${hudIconHtml('bolt', 'ending-art-ico')}∞</span>
                <span class="ending-mode-label" data-role="ending-endless-label">开启无限模式</span>
              </button>
            </div>
          </div>
          <div class="stall-feet" aria-hidden="true">
            <div class="stall-foot"></div>
            <div class="stall-foot"></div>
          </div>
          <div class="stall-external-dock">
            <div class="stall-icon-dock">
              ${woodSoundImageButtonHtml('sound-toggle-ending')}
              ${stallIconCircleButtonHtml('ending-replay-video', 'video', '重播结局')}
              ${stallIconCircleButtonHtml('ending-open-levels', 'levels', '关卡卡片')}
              ${stallIconCircleButtonHtml('ending-open-leaderboard', 'rank', '10关速通榜')}
              ${stallIconCircleButtonHtml('ending-home', 'home', '返回封面')}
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
    this.endingStatsRow = this.endingModal.querySelector<HTMLDivElement>('[data-role="ending-stats-row"]')!;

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
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-open-levels"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.returnToHomeLevelCard(TOTAL_LEVELS);
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-open-leaderboard"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.endingVideo.pause();
      this.leaderboard.open('all');
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-home"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.setHomeView('mode');
      this.handlers.onReturnTitle();
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-replay-level"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.handlers.onStart(TOTAL_LEVELS);
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-start-endless"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.handlers.onStartEndless();
    });

    // ── 翻车 / 超时 / 无限模式结算界面（3D 软黏土透明分片 1:1 拼装 + 招牌外侧悬浮功能条） ──
    this.overModal = document.createElement('div');
    this.overModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.overModal.innerHTML = `
      <div class="modal-card stall-modal-card stall-art-card stall-theme-gameover" data-role="over-card">
        <div class="stall-art-stage">
          <img class="stall-frame-bg" decoding="sync" data-src="${STALL_ART.frame}" alt="" draggable="false" />
          <img class="stall-crate-img" decoding="sync" data-src="${STALL_ART.crateGameover}" alt="" draggable="false" />
          <h2 class="stall-title-img-wrap" data-role="over-title" aria-label="偷鱼翻车啦！">
            <span class="sr-only" data-role="title-sr">偷鱼翻车啦！</span>
            <img class="stall-title-img art-title-zh" decoding="sync" data-src="${STALL_ART.titleGameover}" alt="" draggable="false" />
            <span class="stall-title-img art-title-en">${clayTitleEnSvg('overTitle', 'BUSTED!', 'gameover')}</span>
          </h2>
          <div class="stall-art-subtitle">
            ${subtitleSproutSvg('left')}
            <span class="stall-subtitle-text" data-role="reason">被商贩拦住啦！</span>
            ${subtitleSproutSvg('right')}
            <span class="stall-art-record hidden" data-role="over-record-tag">${hudIconHtml('bolt', 'rec-ico')}<span data-i18n="clear-record-text">新纪录</span></span>
          </div>

          <div class="over-stat stall-art-plaque plaque-r1-l">
            <span class="plaque-label plaque-icon" data-role="over-fish-label" aria-hidden="true">${hudIconHtml('fish', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="over-fish">0/1</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r1-r">
            <span class="plaque-label plaque-icon" data-role="over-balance-label" aria-hidden="true">${hudIconHtml('trophy', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="over-balance">0</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-l">
            <span class="plaque-label plaque-icon" data-role="over-escaped-label" aria-hidden="true">${hudIconHtml('bolt', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="over-escaped">0</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-r">
            <span class="plaque-label plaque-icon" data-role="over-stage-dist-label" aria-hidden="true">${hudIconHtml('paw', 'plaque-art-ico')}</span>
            <strong class="plaque-val" data-role="over-stage-dist">Lv.1 · 0m</strong>
          </div>

          ${woodGreenImageButtonHtml('restart', 'over-restart-label', '重玩第 1 关')}
          ${woodSoundImageButtonHtml('sound-toggle-over')}
        </div>

        <div class="stall-external-dock">
          <div class="stall-icon-dock">
            ${stallIconCircleButtonHtml('over-open-levels', 'levels', '关卡卡片')}
            ${stallIconCircleButtonHtml('over-open-shop', 'shop', '猫舍换猫', 'stall-mini-shop', !CAT_SHOP_ENABLED)}
            ${stallIconCircleButtonHtml('over-open-leaderboard', 'rank', '排行榜')}
            ${stallIconCircleButtonHtml('over-home', 'home', '返回封面')}
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.overModal);
    this.overCard = this.overModal.querySelector('[data-role="over-card"]')!;
    this.overTitle = this.overModal.querySelector('[data-role="over-title"]')!;
    this.overReason = this.overModal.querySelector('[data-role="reason"]')!;
    this.overRecordTag = this.overModal.querySelector('[data-role="over-record-tag"]')!;
    this.overFishLabel = this.overModal.querySelector('[data-role="over-fish-label"]')!;
    this.overBalanceLabel = this.overModal.querySelector('[data-role="over-balance-label"]')!;
    this.overEscapedLabel = this.overModal.querySelector('[data-role="over-escaped-label"]')!;
    this.overStageDistLabel = this.overModal.querySelector('[data-role="over-stage-dist-label"]')!;
    this.overFishVal = this.overModal.querySelector('[data-role="over-fish"]')!;
    this.overBalanceVal = this.overModal.querySelector('[data-role="over-balance"]')!;
    this.overEscapedVal = this.overModal.querySelector('[data-role="over-escaped"]')!;
    this.overStageDistVal = this.overModal.querySelector('[data-role="over-stage-dist"]')!;
    this.overLevelsBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-open-levels"]')!;
    this.overRankBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-open-leaderboard"]')!;
    this.overShopBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-open-shop"]')!;
    this.overRestartBtn = this.overModal.querySelector<HTMLButtonElement>('[data-qa="restart"]')!;
    this.overRestartBtnText = this.overModal.querySelector<HTMLSpanElement>('[data-role="over-restart-label"]')!;

    this.overRestartBtn.addEventListener('click', () => {
      this.overRestartBtn.blur();
      if (!this.overReady) return;
      this.handlers.onRestart();
    });
    this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-home"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      if (!this.overReady) return;
      this.setHomeView('mode');
      this.handlers.onReturnTitle();
    });
    this.overLevelsBtn.addEventListener('click', () => {
      this.overLevelsBtn.blur();
      if (!this.overReady) return;
      const targetLv =
        this.lastHudMode === 'endless' ? this.progressState.currentLevel : this.lastHudLevel;
      this.returnToHomeLevelCard(targetLv);
    });
    this.overShopBtn.addEventListener('click', () => {
      this.overShopBtn.blur();
      if (!this.overReady || !CAT_SHOP_ENABLED) return;
      this.catShop.open();
    });
    this.overRankBtn.addEventListener('click', () => {
      this.overRankBtn.blur();
      if (!this.overReady) return;
      if (this.lastHudMode === 'endless') {
        this.leaderboard.open('endless');
      } else {
        this.leaderboard.open('level', this.lastHudLevel);
      }
    });

    // ── 排行榜弹窗 ──
    this.leaderboard = new LeaderboardOverlay(this.modalLayer, leaderboardService, {
      onReload: () => {
        if (this.handlers.onReload) {
          this.handlers.onReload();
        } else {
          window.location.reload();
        }
      },
      onVisibilityChange: () => {
        this.syncTitleVisibility();
        if (this.lastViewportW > 0 && this.lastViewportH > 0) {
          this.updateLayout(this.lastViewportW, this.lastViewportH);
        }
      },
    });

    // 音乐开关（活封面、过关、终章结局、翻车各一个，状态同步；PC 也可按 M）
    for (const btn of [
      this.titleModal.querySelector<HTMLButtonElement>('[data-qa="sound-toggle"]')!,
      this.clearModal.querySelector<HTMLButtonElement>('[data-qa="sound-toggle-clear"]')!,
      this.endingModal.querySelector<HTMLButtonElement>('[data-qa="sound-toggle-ending"]')!,
      this.overModal.querySelector<HTMLButtonElement>('[data-qa="sound-toggle-over"]')!,
    ]) {
      btn.addEventListener('click', () => {
        btn.blur();
        this.toggleSound(false);
      });
      this.soundButtons.push(btn);
    }

    // 氛围层：危险暗角与闪电速度线
    const fxLayer = uiStage.layer('background');
    this.dangerFx = document.createElement('div');
    this.dangerFx.className = 'fx-danger';
    this.speedFx = document.createElement('div');
    this.speedFx.className = 'fx-speed';
    fxLayer.append(this.dangerFx, this.speedFx);

    // ── 局内暂停退出确认弹窗（市井 3D 软黏土小木摊 + 顶部探头小橘猫，只展示鱼数与模式存留后果） ──
    this.pauseExitModal = document.createElement('div');
    this.pauseExitModal.className = 'modal-wrap pause-exit-wrap hidden';
    this.pauseExitModal.innerHTML = `
      <div class="modal-card pause-stall-card" data-role="pause-exit-card" role="dialog" aria-modal="true" aria-labelledby="pause-exit-title">
        <div class="pause-stall-stage">
          <img class="pause-stall-frame-img" src="${STALL_ART.pauseFrame}" alt="" draggable="false" />
          <div class="pause-stall-content">
            <button type="button" class="pause-stall-settings-btn" data-qa="pause-open-settings" aria-label="游戏设置" title="游戏设置">
              <img src="${HOME_UI_ART.btnSettingsWood}" alt="" draggable="false" />
            </button>
            <div class="pause-stall-head">
              ${subtitleSproutSvg('left')}
              <h2 class="pause-stall-title" id="pause-exit-title" data-role="pause-exit-title" data-text="确认退出？">确认退出？</h2>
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
                  <img class="stall-btn-img" src="${STALL_ART.btnGreenWood}" alt="" draggable="false" />
                  <span class="pause-wood-btn-label" data-role="pause-cancel-label">继续游玩</span>
                </span>
              </button>
              <button type="button" class="pause-wood-btn is-quit" data-qa="pause-exit-confirm">
                <span class="pause-wood-plate">
                  <img class="stall-btn-img" src="${HOME_UI_ART.btnOrangeWood}" alt="" draggable="false" />
                  <span class="pause-wood-btn-label" data-role="pause-confirm-label">确认退出</span>
                </span>
              </button>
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
    this.pauseExitConfirmBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-exit-confirm"]')!;
    this.pauseExitConfirmLabel = this.pauseExitModal.querySelector('[data-role="pause-confirm-label"]')!;
    this.pauseSettingsBtn = this.pauseExitModal.querySelector<HTMLButtonElement>('[data-qa="pause-open-settings"]')!;

    this.pauseSettingsBtn.addEventListener('click', () => {
      this.pauseSettingsBtn.blur();
      this.openSettingsModal();
    });
    this.pauseExitCancelBtn.addEventListener('click', () => {
      this.pauseExitCancelBtn.blur();
      this.closePauseExitModal(true);
    });
    this.pauseExitConfirmBtn.addEventListener('click', () => {
      this.pauseExitConfirmBtn.blur();
      this.confirmExitRun();
    });

    // ── 音画与无障碍设置弹窗（暖木奶油卡片） ──
    this.settingsModal = document.createElement('div');
    this.settingsModal.className = 'modal-wrap settings-modal-wrap hidden';
    this.settingsModal.innerHTML = `
      <div class="modal-card settings-card" data-role="settings-card" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div class="pause-exit-head">
          ${subtitleSproutSvg('left')}
          <h2 class="pause-exit-title" id="settings-title" data-role="settings-title">游戏设置</h2>
          ${subtitleSproutSvg('right')}
        </div>
        <div class="settings-list">
          <label class="settings-row">
            <span class="settings-label" data-role="settings-bgm-label">背景音乐音量</span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="0" max="100" step="5" data-qa="settings-bgm" />
              <span class="settings-pct" data-role="settings-bgm-val">100%</span>
            </div>
          </label>
          <label class="settings-row">
            <span class="settings-label" data-role="settings-sfx-label">游戏音效音量</span>
            <div class="settings-control">
              <input class="settings-slider" type="range" min="0" max="100" step="5" data-qa="settings-sfx" />
              <span class="settings-pct" data-role="settings-sfx-val">100%</span>
            </div>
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
        </div>
        <div class="settings-actions">
          <button type="button" class="pause-exit-btn is-cancel" data-qa="settings-close">完成</button>
        </div>
      </div>
    `;
    this.modalLayer.append(this.settingsModal);
    this.settingsBgmRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-bgm"]')!;
    this.settingsSfxRange = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-sfx"]')!;
    this.settingsBgmVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-bgm-val"]')!;
    this.settingsSfxVal = this.settingsModal.querySelector<HTMLSpanElement>('[data-role="settings-sfx-val"]')!;
    this.settingsFlashToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-reduce-flash"]')!;
    this.settingsShakeToggle = this.settingsModal.querySelector<HTMLInputElement>('[data-qa="settings-camera-shake"]')!;
    this.settingsCloseBtn = this.settingsModal.querySelector<HTMLButtonElement>('[data-qa="settings-close"]')!;

    const emitSettingsUpdate = (): void => {
      this.settingsState = {
        bgmVolume: Math.max(0, Math.min(1, Number(this.settingsBgmRange.value) / 100)),
        sfxVolume: Math.max(0, Math.min(1, Number(this.settingsSfxRange.value) / 100)),
        reduceFlashing: this.settingsFlashToggle.checked,
        cameraShake: this.settingsShakeToggle.checked,
      };
      this.settingsBgmVal.textContent = `${Math.round(this.settingsState.bgmVolume * 100)}%`;
      this.settingsSfxVal.textContent = `${Math.round(this.settingsState.sfxVolume * 100)}%`;
      saveGameSettings(this.settingsState);
      this.handlers.onSettingsChange?.(this.settingsState);
    };
    this.settingsBgmRange.addEventListener('input', emitSettingsUpdate);
    this.settingsSfxRange.addEventListener('input', emitSettingsUpdate);
    this.settingsFlashToggle.addEventListener('change', emitSettingsUpdate);
    this.settingsShakeToggle.addEventListener('change', emitSettingsUpdate);
    this.settingsCloseBtn.addEventListener('click', () => {
      this.settingsCloseBtn.blur();
      this.closeSettingsModal();
    });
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
    this.applyLocale();
  }

  private renderEndingStats(hud?: HudSnapshot): void {
    const clearMs = hud?.clearTimeMs ?? this.progressState.levelBestTimesMs[TOTAL_LEVELS] ?? 0;
    const totalMs = this.progressState.bestTotalClearMs;
    const fishBal = Math.max(hud?.fishBalance ?? 0, this.progressState.fishBalance);
    const pieces: string[] = [];
    if (clearMs > 0) {
      pieces.push(`<span>${hudIconHtml('clock', 'chip-ico')} <b>${formatDurationMs(clearMs)}</b></span>`);
    }
    if (totalMs > 0) {
      pieces.push(`<span>${hudIconHtml('trophy', 'chip-ico')} <b>${formatDurationMs(totalMs)}</b></span>`);
    }
    if (hud?.phase === 'levelclear' && hud.hasEndingVideo) {
      pieces.push(`<span>${hudIconHtml('fish', 'chip-ico')} ${L('已送回', 'Banked')} <b>${hud.bankedFish}/${hud.targetFish}</b></span>`);
    } else {
      pieces.push(`<span>${hudIconHtml('fish', 'chip-ico')} <b>${fishBal}</b></span>`);
    }
    this.endingStatsRow.innerHTML = pieces.join('<span class="dot">·</span>');
  }

  private showEndingChoiceDialog(): void {
    if (!this.endingVisible) return;
    this.endingChoiceVisible = true;
    this.endingSkipBtn.classList.add('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.endingChoiceBackdrop.classList.remove('hidden');
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  private hideEndingChoiceDialog(): void {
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

  private openEndingVideoModal(fromManualReplay: boolean, hud?: HudSnapshot): void {
    this.endingManualPreview = fromManualReplay;
    this.endingVisible = true;
    this.endingChoiceVisible = false;
    this.endingChoiceBackdrop.classList.add('hidden');
    this.endingSkipBtn.classList.remove('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.endingModal.classList.remove('hidden');
    this.handlers.onEndingVideoState?.(true);

    // 懒加载本地打包的第 10 关结局视频，绝不阻塞游戏首帧
    if (!this.endingVideo.src) {
      this.endingVideo.src = endingVideoUrl;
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
    if (!this.endingVideo.src) {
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

  private async launchWithSelectedCat(runner: () => void): Promise<void> {
    if (this.homeCatLaunchPending) return;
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
        : level === 1
          ? L('开始新手课', 'Start Tutorial')
          : L(`开始第 ${level} 关`, `Play Level ${level}`);
      this.titleStartLabel.textContent = text;
      this.titleStartBtn.setAttribute('aria-label', text);
    }
  }

  private syncTitleVisibility(): void {
    const shouldShow =
      this.currentPhase === 'title' &&
      !this.catShop.isVisible() &&
      !this.leaderboard.isVisible() &&
      !this.settingsVisible &&
      !this.endingVisible;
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
    } else if (this.currentPhase === 'playing' && !this.titleModal.classList.contains('hidden')) {
      if (!this.titleModal.classList.contains('is-leaving')) {
        this.titleModal.classList.add('is-leaving');
        if (this.titleLeaveTimer !== null) window.clearTimeout(this.titleLeaveTimer);
        this.titleLeaveTimer = window.setTimeout(() => {
          this.titleLeaveTimer = null;
          this.titleModal.classList.add('hidden');
          this.titleModal.classList.remove('is-leaving');
        }, 360);
      }
    } else {
      if (this.titleLeaveTimer !== null) {
        window.clearTimeout(this.titleLeaveTimer);
        this.titleLeaveTimer = null;
      }
      this.titleModal.classList.remove('is-leaving');
      this.titleModal.classList.add('hidden');
    }
  }

  getRosterUiState(): {
    shopVisible: boolean;
    shopListedCats: CatId[];
    leaderboardVisible: boolean;
  } {
    return {
      shopVisible: CAT_SHOP_ENABLED ? this.catShop.isVisible() : false,
      shopListedCats: CAT_SHOP_ENABLED ? this.catShop.getListedCatIds() : [],
      leaderboardVisible: this.leaderboard.isVisible(),
    };
  }

  applyLocale(): void {
    const en = getLocale() === 'en';
    const fishLabel = CAT_SHOP_ENABLED
      ? L('可用鲜鱼', 'Fish Available')
      : L('鲜鱼库存', 'Fish Stash');

    const dict: Record<string, string> = {
      'hud-elapsed': L('用时', 'Time'),
      'hud-dist': L('距离', 'Dist'),
      'hud-hate': L('商贩怒气', 'Vendor Heat'),
      'hud-escape': L('追兵距离', 'Chase gap'),
      'final-ten': L('最后冲刺', 'FINAL SPRINT'),
      'wall-left-pc': '← A',
      'wall-right-pc': 'D →',
      'wall-drop-pc': L('S 下墙', 'S Drop'),
      'home-rank-tag': L('排行', 'Ranks'),
      'home-shop-tag': L('猫舍', 'Cats'),
      'home-settings-tag': L('设置', 'Set'),
      'clear-record-text': L('新纪录', 'NEW BEST'),
      'clear-fish-label': L('已送回', 'Banked'),
      'clear-time-label': L('本关用时', 'Clear Time'),
      'clear-best-label': L('本关最快', 'Best Time'),
      'clear-wallet-label': fishLabel,
      'clear-replay': L('↻ 重玩本关', '↻ Replay'),
      'clear-levels': L('关卡卡片', 'Levels'),
      'clear-shop': L('猫舍换猫', 'Cat Shelter'),
      'clear-rank': L('单关最快榜', 'Ranks'),
      'ending-skip': L('跳过', 'Skip'),
      'ending-badge-text': L('第 10 关 · 终章通关', 'STAGE 10 · FINALE'),
      'ending-title': L('回家开饭啦！', 'Home for Dinner!'),
      'over-fish-label': L('已送回', 'Banked'),
      'over-balance-label': fishLabel,
      'over-escaped-label': L('成功逃脱', 'Escapes'),
      'over-stage-dist-label': L('关卡 / 距离', 'Level / Dist'),
      'over-levels': L('关卡卡片', 'Levels'),
      'over-shop': L('猫舍换猫', 'Cat Shelter'),
      'over-rank': L('单关最快榜', 'Ranks'),
      'over-home': L('返回封面', 'Title'),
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
      logoWrap.setAttribute('aria-label', en ? 'Fishy Cat' : '哈基米偷鱼吃 Fishy Cat');
    }
    this.titleModal.querySelectorAll<SVGTextElement>('[data-role="title-logo-text"]').forEach((t) => {
      t.textContent = en ? 'FISHY CAT' : '哈基米偷鱼吃';
      t.setAttribute('font-size', en ? '94' : '96');
      t.setAttribute('letter-spacing', en ? '4' : '5');
    });

    // 活封面角标与辅助按钮无障碍提示
    const walletBadge = this.titleModal.querySelector<HTMLElement>('[data-role="title-wallet-badge"]');
    if (walletBadge) {
      walletBadge.setAttribute('aria-label', fishLabel);
      walletBadge.setAttribute('title', fishLabel);
    }
    const rankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]');
    if (rankBtn) {
      const rankTip = L('排行榜', 'Leaderboard');
      rankBtn.setAttribute('aria-label', rankTip);
      rankBtn.setAttribute('title', rankTip);
    }
    const metaBar = this.titleModal.querySelector<HTMLElement>('[data-role="title-meta-bar"]');
    if (metaBar) {
      metaBar.setAttribute('aria-label', L('快捷入口', 'Quick Menu'));
    }

    const replayLv1Btn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="replay-level-1"]');
    if (replayLv1Btn) {
      const tip = L('重练第 1 关新手实操', 'Replay Level 1 Tutorial');
      replayLv1Btn.setAttribute('aria-label', tip);
      replayLv1Btn.setAttribute('title', tip);
    }

    const langBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="lang-toggle"]');
    const langLabel = this.titleModal.querySelector<HTMLElement>('[data-role="lang-toggle-label"]');
    if (langLabel) langLabel.textContent = en ? '中文' : 'EN';
    if (langBtn) {
      const tip = en ? '切换为简体中文' : 'Switch to English';
      langBtn.setAttribute('aria-label', tip);
      langBtn.setAttribute('title', tip);
    }
    const settingsIconBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-settings"]');
    if (settingsIconBtn) {
      const tip = L('音量与无障碍设置', 'Settings');
      settingsIconBtn.setAttribute('aria-label', tip);
      settingsIconBtn.setAttribute('title', tip);
    }
    this.applySettingsModalLocale();

    // PC 左下角极简地面键帽提示（同时标出 WASD 与方向键，零多余汉字）
    this.controlsHint.innerHTML = `
      <span class="hint-key-group" data-hint="move"><kbd>A / ←</kbd><kbd>D / →</kbd></span>
      <span class="hint-key-group" data-hint="jump"><kbd>Space / W / ↑</kbd><em class="hint-ico-pair" aria-hidden="true">${hudArrowHtml('up', 'hint-arrow')}${hudIconHtml('wall', 'hint-ico')}</em></span>
    `;

    // 更新全部大号纯图标圆钮的无障碍提示（绝不覆盖按钮内 SVG 图标）
    const setIconBtnTip = (root: HTMLElement, qa: string, tip: string): void => {
      const btn = root.querySelector<HTMLButtonElement>(`[data-qa="${qa}"]`);
      if (btn) {
        btn.setAttribute('aria-label', tip);
        btn.setAttribute('title', tip);
      }
    };
    setIconBtnTip(this.clearModal, 'clear-replay', L('重玩本关', 'Replay Stage'));
    setIconBtnTip(this.clearModal, 'clear-open-levels', L('关卡卡片', 'Stages'));
    setIconBtnTip(this.clearModal, 'clear-open-leaderboard', L('单关最快榜', 'Stage Best Times'));
    setIconBtnTip(this.overModal, 'over-open-levels', L('关卡卡片', 'Stages'));
    setIconBtnTip(this.overModal, 'over-open-leaderboard', L('排行榜', 'Leaderboard'));
    setIconBtnTip(this.overModal, 'over-home', L('返回封面', 'Home'));
    setIconBtnTip(this.endingModal, 'ending-replay-video', L('重播结局视频', 'Replay Ending Video'));
    setIconBtnTip(this.endingModal, 'ending-open-levels', L('关卡卡片', 'Stages'));
    setIconBtnTip(this.endingModal, 'ending-open-leaderboard', L('10关速通榜', '10-Stage Speedrun'));
    setIconBtnTip(this.endingModal, 'ending-home', L('返回封面', 'Home'));

    // 结局模式选择主按钮、跳过按钮与播放按钮标签
    this.endingPlayOverlay.setAttribute('aria-label', L('播放结局视频', 'Play ending video'));
    this.endingSkipBtn.setAttribute('aria-label', L('跳过结局视频', 'Skip ending video'));
    const endingReplayLabel = this.endingModal.querySelector<HTMLElement>('[data-role="ending-replay-label"]');
    if (endingReplayLabel) {
      endingReplayLabel.textContent = L(`继续玩第 ${TOTAL_LEVELS} 关`, `Play Stage ${TOTAL_LEVELS}`);
    }
    const endingEndlessLabel = this.endingModal.querySelector<HTMLElement>('[data-role="ending-endless-label"]');
    if (endingEndlessLabel) {
      endingEndlessLabel.textContent = L('开启无限模式', 'Endless Mode');
    }
    const backTip = L('返回模式选择', 'Back to Modes');
    this.backToModesBtn.setAttribute('aria-label', backTip);
    this.backToModesBtn.setAttribute('title', backTip);

    const helpTip = L('查看本关规则演示', 'Watch Stage Rule Demo');
    this.hudHelpBtn.setAttribute('aria-label', helpTip);
    this.hudHelpBtn.setAttribute('title', helpTip);

    const hudExitLabel = this.hudExitBtn.querySelector<HTMLElement>('[data-role="hud-exit-label"]');
    if (hudExitLabel) hudExitLabel.textContent = L('退出', 'Exit');
    this.hudExitBtn.setAttribute('aria-label', L('暂停并退出本局', 'Pause & Exit Run'));
    this.hudExitBtn.setAttribute('title', L('退出（Esc / P）', 'Exit (Esc / P)'));
    const settingsTip = L('游戏设置', 'Game Settings');
    this.pauseSettingsBtn.setAttribute('aria-label', settingsTip);
    this.pauseSettingsBtn.setAttribute('title', settingsTip);
    const pauseTitleText = L('确认退出？', 'Exit Run?');
    this.pauseExitTitle.textContent = pauseTitleText;
    this.pauseExitTitle.setAttribute('data-text', pauseTitleText);
    this.pauseExitCancelLabel.textContent = L('继续游玩', 'Resume');
    this.refreshPauseExitContent();

    this.setSoundMuted(this.soundMuted);

    // 级联刷新各子模块
    this.modeSelector.applyLocale();
    this.levelCarousel.applyLocale();
    this.catShop.applyLocale();
    this.leaderboard.applyLocale();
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

  setProgressState(state: PlayerProgressState): void {
    this.progressState = state;
    this.modeSelector.setProgress(state);
    this.levelCarousel.setProgress(state);
    this.catShop.setProgress(state);
    this.leaderboard.setProgress(state);

    const hasAffordable =
      CAT_SHOP_ENABLED &&
      SHOP_CAT_LIST.some(
        (c) => !state.unlockedCats.includes(c.id) && c.price > 0 && state.fishBalance >= c.price,
      );

    this.titleWalletLabel.textContent = String(state.fishBalance);

    this.syncHomeStartButtonForCurrentView();

    if (this.lastHudMode !== 'endless') {
      this.overBalanceVal.textContent = String(state.fishBalance);
    }
    this.clearWalletVal.textContent = String(state.fishBalance);
    this.overShopBtn.classList.toggle('is-affordable', hasAffordable);
    this.clearShopBtn.classList.toggle('is-affordable', hasAffordable);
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

  private syncSettingsControls(): void {
    this.settingsBgmRange.value = String(Math.round(this.settingsState.bgmVolume * 100));
    this.settingsSfxRange.value = String(Math.round(this.settingsState.sfxVolume * 100));
    this.settingsBgmVal.textContent = `${Math.round(this.settingsState.bgmVolume * 100)}%`;
    this.settingsSfxVal.textContent = `${Math.round(this.settingsState.sfxVolume * 100)}%`;
    this.settingsFlashToggle.checked = this.settingsState.reduceFlashing;
    this.settingsShakeToggle.checked = this.settingsState.cameraShake;
  }

  private applySettingsModalLocale(): void {
    const title = this.settingsModal.querySelector<HTMLElement>('[data-role="settings-title"]');
    if (title) title.textContent = L('游戏设置', 'Settings');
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
    this.settingsCloseBtn.textContent = L('完成', 'Done');
  }

  private openSettingsModal(): void {
    if (this.settingsVisible) return;
    this.settingsVisible = true;
    this.syncSettingsControls();
    this.applySettingsModalLocale();
    this.settingsModal.classList.remove('hidden');
    this.syncTitleVisibility();
    this.settingsCloseBtn.focus();
  }

  private closeSettingsModal(): void {
    if (!this.settingsVisible) return;
    this.settingsVisible = false;
    this.settingsModal.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement && this.settingsModal.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.syncTitleVisibility();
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
      <span class="ach-ico" aria-hidden="true">${meta.icon}</span>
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
    if (this.settingsVisible) {
      this.closeSettingsModal();
      return;
    }
    if (this.pauseExitVisible) {
      this.closePauseExitModal(true);
      return;
    }
    if (this.currentPhase === 'playing' && !this.catShop.isVisible() && !this.leaderboard.isVisible() && !this.endingVisible) {
      this.openPauseExitModal();
    }
  };

  private readonly onMenuKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (!this.contextLostModal.classList.contains('hidden')) return;
    const target = event.target as HTMLElement | null;
    const isTextInput =
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement ||
      (target instanceof HTMLInputElement && target.type !== 'range' && target.type !== 'checkbox');
    if (isTextInput) return;

    const code = normalizeKeyboardCode(event);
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
        !this.catShop.isVisible() &&
        !this.leaderboard.isVisible() &&
        !this.endingVisible
      ) {
        event.preventDefault();
        this.openPauseExitModal();
        return;
      }
    }

    if (code === 'Escape') {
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
      if (this.leaderboard.isVisible()) {
        event.preventDefault();
        this.leaderboard.close();
        return;
      }
      if (this.catShop.isVisible()) {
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

    if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON|VIDEO)$/.test(target.tagName)) {
      return;
    }

    if (code === 'KeyM') {
      this.toggleSound(true);
      return;
    }
    if (this.settingsVisible || this.pauseExitVisible || this.catShop.isVisible() || this.leaderboard.isVisible() || this.endingVisible) {
      return;
    }
    if (this.currentPhase === 'title' && (code === 'Space' || code === 'Enter')) {
      event.preventDefault();
      if (this.homeView === 'mode') {
        if (this.modeSelector.getSelectedMode() === 'endless') {
          this.handlers.onStartEndless();
        } else {
          this.handlers.onStart(this.progressState.currentLevel);
        }
      } else {
        this.levelCarousel.startSelectedLevel();
      }
      return;
    }
    if (this.currentPhase === 'levelclear' && (code === 'Space' || code === 'Enter')) {
      event.preventDefault();
      this.handlers.onNextLevel();
      return;
    }
    if (
      this.currentPhase === 'gameover' &&
      this.overReady &&
      (code === 'Space' || code === 'Enter' || code === 'KeyR')
    ) {
      event.preventDefault();
      this.handlers.onRestart();
    }
  };

  isPauseExitVisible(): boolean {
    return this.pauseExitVisible;
  }

  openPauseExitModal(): void {
    if (this.pauseExitVisible || this.currentPhase !== 'playing' || this.lastHud?.inFinaleCutscene) return;
    this.pauseExitVisible = true;
    this.refreshPauseExitContent();
    this.pauseExitModal.classList.remove('hidden');
    this.handlers.onUserPauseChange?.(true);
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
    this.pauseExitCancelBtn.focus();
  }

  closePauseExitModal(resumeGame = true): void {
    if (!this.pauseExitVisible) return;
    this.pauseExitVisible = false;
    this.pauseExitModal.classList.add('hidden');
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
    this.pauseExitModal.classList.add('hidden');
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
      this.pauseExitConfirmLabel.textContent = totalFish > 0 ? L('存鱼退出', 'Save & Exit') : L('确认退出', 'Exit Run');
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
      this.pauseExitTip.textContent = totalFish > 0
        ? L(`中途退出将丢失本局全部 ${totalFish} 条鲜鱼！`, `Quitting mid-stage loses all ${totalFish} fish!`)
        : L('关卡中途退出不会保留任何鲜鱼', 'Mid-stage quit keeps 0 fish');
      this.pauseExitConfirmLabel.textContent = L('确认退出', 'Quit Stage');
    }
  }

  setContextLost(lost: boolean): void {
    this.contextLostModal.classList.toggle('hidden', !lost);
    if (lost && this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  update(hud: HudSnapshot): void {
    this.lastHud = hud;
    const prevPhase = this.currentPhase;
    this.currentPhase = hud.phase;
    this.lastHudLevel = hud.level;
    this.lastHudMode = hud.mode;

    const isPlaying = hud.phase === 'playing' && !hud.inFinaleCutscene;
    const isEndless = hud.mode === 'endless';
    this.hudBar.classList.toggle('hidden', hud.phase !== 'playing');
    this.hudBar.classList.toggle('is-finale', hud.inFinaleCutscene);
    this.hudAggroCard.classList.toggle('hidden', hud.inFinaleCutscene);
    this.controlsHint.classList.toggle('hidden', !isPlaying || hud.guide.active || hud.onWall);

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
    const fishTitle = L('已送回', 'Banked');
    if (fishTitle !== this.lastHudFishLabelText) {
      this.lastHudFishLabelText = fishTitle;
      this.hudFishLabel.textContent = fishTitle;
    }
    this.carriedFishLabel.classList.remove('hidden');
    const carriedText = L(`嘴里 ${hud.carriedFish} 条`, `Carrying ${hud.carriedFish}`);
    if (this.carriedFishLabel.textContent !== carriedText) this.carriedFishLabel.textContent = carriedText;
    if (isEndless && hud.bankedFish > this.lastFishEaten) this.replayAnimation(this.fishProgressVal, 'bump');
    this.lastFishEaten = hud.bankedFish;
    if (isEndless) {
      const fishText = String(hud.bankedFish);
      if (fishText !== this.lastFishProgressText) {
        this.lastFishProgressText = fishText;
        this.fishProgressVal.textContent = fishText;
      }
      const bestFish = Math.max(hud.endlessBestFish, this.progressState.endlessBestFish, hud.bankedFish);
      const multStr = hud.speedMultiplier.toFixed(2);
      const dotsKey = `endless|${multStr}|${bestFish}|${hud.isNewEndlessRecord ? 1 : 0}`;
      if (dotsKey !== this.lastFishDotsKey) {
        this.lastFishDotsKey = dotsKey;
        const bestBadge = hud.isNewEndlessRecord
          ? `<span class="endless-hud-chip is-gold is-new">${hudIconHtml('trophy', 'pill-ico')}<span>NEW</span></span>`
          : `<span class="endless-hud-chip is-gold is-best">${hudIconHtml('trophy', 'pill-ico')}<span>${bestFish}</span></span>`;
        this.fishGoalDots.className = 'fish-goal-dots is-endless-meta';
        this.fishGoalDots.innerHTML = `<span class="endless-hud-chip is-mint">${hudIconHtml('bolt', 'pill-ico')}<span>${multStr}x</span></span>${bestBadge}`;
      }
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
    const elapsedSecStr = (hud.elapsedMs / 1000).toFixed(1);
    if (elapsedSecStr !== this.lastElapsedText) {
      this.lastElapsedText = elapsedSecStr;
      this.elapsedVal.innerHTML = `${elapsedSecStr}<small class="hud-unit">s</small>`;
    }
    const distNumStr = String(hud.distance);
    if (distNumStr !== this.lastDistText) {
      this.lastDistText = distNumStr;
      this.distVal.innerHTML = `${distNumStr}<small class="hud-unit">m</small>`;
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

    // ── 开局 3-2-1-GO 倒计时大字（最新立体图标目标胶囊，绝不遮挡前方跑道） ──
    const showStartCd = isPlaying && hud.startCountdown >= 0;
    this.startCountdownLayer.classList.toggle('hidden', !showStartCd);
    if (showStartCd) {
      if (hud.startCountdown !== this.lastStartCountdown) {
        this.lastStartCountdown = hud.startCountdown;
        this.startCountdownNum.textContent = hud.startCountdown === 0 ? 'GO!' : String(hud.startCountdown);
        this.startCountdownNum.classList.toggle('is-go', hud.startCountdown === 0);
        this.startCountdownGoal.innerHTML = isEndless
          ? `${hudIconHtml('bolt', 'cd-ico')}<span>∞</span><span class="cd-sep">·</span>${hudIconHtml('fish', 'cd-ico')}${hudArrowHtml('up', 'cd-arrow')}`
          : `<span>Lv.${hud.level}</span><span class="cd-sep">·</span>${hudIconHtml('fish', 'cd-ico')}<span>${L(`送回 ${hud.targetFish} 条`, `Bank ${hud.targetFish}`)}</span>${hud.timeLimitSec > 0 ? `<span class="cd-sep">·</span>${hudIconHtml('clock', 'cd-ico')}<span>${hud.timeLimitSec}s</span>` : ''}`;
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

    // ── 02 商贩追击（怒气进度槽 + 叼鱼上墙槽 + 追兵距离进度槽） ──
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
    this.carryPill.classList.toggle('hidden', !hud.mouthItem);
    if (hud.mouthItem) {
      const wallSafe = hud.onWall && hud.mouthFull;
      const key = `${hud.mode}|${hud.mouthItem}|${hud.breadCount}|${hud.outrageActive ? 1 : 0}|${wallSafe ? 1 : 0}|${getLocale()}`;
      if (this.carryPill.dataset.carryKey !== key) {
        this.carryPill.dataset.carryKey = key;
        if (hud.outrageActive) {
          this.carryPill.textContent = L('🔥 叼满起民愤！快上墙', '🔥 Full! Outrage — Climb!');
          this.carryPill.classList.add('is-outrage');
          this.carryPill.classList.remove('is-wall-safe', 'is-golden');
        } else if (wallSafe) {
          this.carryPill.textContent = L('🛡️ 墙上免疫 · 踩拍存鱼', '🛡️ Wall Safe · Bank Fish');
          this.carryPill.classList.add('is-wall-safe');
          this.carryPill.classList.remove('is-outrage', 'is-golden');
        } else {
          const label = hud.mouthItem === 'bread' ? L('面包挡抓', 'Bread shield') : hud.mouthItem === 'gold' ? L('金鱼 ×2', 'Gold ×2') : L('鲜鱼', 'Fish');
          const stackLabel = isEndless ? L('嘴里：', 'On top: ') : L('先被抢：', 'At risk: ');
          this.carryPill.textContent = `${stackLabel}${label} · 🥖${hud.breadCount}`;
          this.carryPill.classList.remove('is-outrage', 'is-wall-safe');
          this.carryPill.classList.toggle('is-golden', hud.mouthItem === 'gold');
        }
      }
    }

    const chasing = hud.chasingCount > 0;
    this.chaseBox.classList.toggle('hidden', !chasing);
    if (chasing) {
      const chaseKey = `${hud.chasingCount}|${hud.waitingClearHate ? 1 : 0}`;
      if (this.chaseText.dataset.chaseKey !== chaseKey) {
        this.chaseText.dataset.chaseKey = chaseKey;
        const countHtml = hud.chasingCount > 1 ? `<span class="chase-count">×${hud.chasingCount}</span>` : '';
        this.chaseText.innerHTML = `${hudIconHtml('broom', 'chase-ico')}${hudIconHtml('anger', 'chase-ico')}${countHtml}${hudArrowHtml('right', 'chase-arrow')}${hudIconHtml('wall', 'chase-ico')}${hudIconHtml('bolt', 'chase-ico')}`;
      }
      const escWidth = `${Math.round(hud.escapeProgress * 100)}%`;
      if (escWidth !== this.lastEscapeWidth) {
        this.lastEscapeWidth = escWidth;
        this.escapeFill.style.width = escWidth;
      }
    }

    // ── PC 左下角地面键位轻动态高亮（非引导关） ──
    if (isPlaying && !hud.guide.active && !hud.onWall) {
      this.controlsHint.querySelector('[data-hint="jump"]')?.classList.toggle(
        'is-hot',
        hud.carryingFish || chasing || hud.outrageActive,
      );
    }

    // ── 第一关实操引导指示层（伸出手指点击/滑动 + PC 立体高亮键帽） ──
    this.guideOverlay.update(hud.guide);

    // ── 普通过关鱼摊招牌数据刷新（第 1~9 关，极简图标 + 数值） ──
    if (hud.phase === 'levelclear' && !hud.hasEndingVideo) {
      const clearAria = L(`第 ${hud.level} 关过关啦！`, `Level ${hud.level} Clear!`);
      this.clearTitle.setAttribute('aria-label', clearAria);
      const clearSr = this.clearTitle.querySelector('[data-role="title-sr"]');
      if (clearSr) clearSr.textContent = clearAria;
      this.clearSubtitle.textContent = L(`第 ${hud.level} 关 · 鲜鱼已送回！`, `Stage ${hud.level} · Catch delivered!`);
      this.clearRecordTag.classList.toggle('hidden', !hud.isNewTimeRecord);
      this.clearFishVal.textContent = `${hud.bankedFish}/${hud.targetFish}`;
      this.clearTimeVal.textContent = formatDurationMs(hud.clearTimeMs);
      this.clearBestVal.textContent = formatDurationMs(hud.bestLevelTimeMs || hud.clearTimeMs);
      const totalFishBal = Math.max(hud.fishBalance, this.progressState.fishBalance);
      this.clearWalletVal.textContent = String(totalFishBal);

      const nextCfg = getLevelConfig(Math.min(TOTAL_LEVELS, hud.level + 1));
      // 1:1 复刻「08 下关解锁」暖木框胶囊设计
      this.clearNextBox.innerHTML = `
        <span class="snr-unlocked-pill">${unlockSparkSvg()}<span>${L('已解锁', 'Unlocked')}</span></span>
        <strong class="snr-lv">Lv.${nextCfg.level}</strong>
        <span class="snr-item">${hudIconHtml('fish', 'snr-ico')}<b>${L(`送回 ${nextCfg.targetFish}`, `Bank ${nextCfg.targetFish}`)}</b></span>
        ${nextCfg.timeLimitSec > 0 ? `<span class="snr-item">${hudIconHtml('clock', 'snr-ico')}<b>${nextCfg.timeLimitSec}s</b></span>` : ''}
      `;
      this.clearNextBtnText.textContent = L(`进入第 ${nextCfg.level} 关`, `Level ${nextCfg.level}`);
    }

    // ── 翻车 / 超时 / 无限模式鱼摊招牌数据刷新（全套最新 3D 立体图标 + 数值） ──
    if (hud.phase === 'gameover') {
      const kind = hud.caughtKind;
      const isTimeout = kind === 'timeout' || (!kind && (hud.caughtReason || '').includes('时间到'));
      let reasonHtml: string;
      if (isTimeout) {
        reasonHtml = `${hudIconHtml('clock', 'reason-ico')}${hudIconHtml('anger', 'reason-ico')}<span>${L(`时间到，还差 ${Math.max(0, hud.targetFish - hud.bankedFish)} 条送回`, `Time’s up · Bank ${Math.max(0, hud.targetFish - hud.bankedFish)} more`)}</span>`;
      } else if (kind === 'patrol' || kind === 'pushed') {
        reasonHtml = `${hudIconHtml('paw', 'reason-ico')}<span>${L('撞到挑担阿姨', 'Peddler collision')}</span>`;
      } else if (kind === 'wrong_stall') {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}${hudIconHtml('anger', 'reason-ico')}<span>${L('踩错摊', 'Wrong stall')}</span>`;
      } else if (kind === 'wall_stun') {
        reasonHtml = `${hudIconHtml('bolt', 'reason-ico')}${hudIconHtml('wall', 'reason-ico')}<span>${L('墙头眩晕', 'Stunned')}</span>`;
      } else if (kind === 'wall_caught') {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}${hudIconHtml('wall', 'reason-ico')}<span>${L('墙头被拦', 'Caught')}</span>`;
      } else {
        reasonHtml = `${hudIconHtml('broom', 'reason-ico')}${hudIconHtml('anger', 'reason-ico')}<span>${L('被商贩拦住', 'Caught')}</span>`;
      }

      const overAria = isEndless
        ? L('无限狂飙结算！', 'Endless Run Over!')
        : isTimeout
          ? L('时间到啦！', "Time's Up!")
          : L('偷鱼翻车啦！', 'Busted!');
      this.overTitle.setAttribute('aria-label', overAria);
      const overSr = this.overTitle.querySelector('[data-role="title-sr"]');
      if (overSr) overSr.textContent = overAria;
      const enTitleText = isEndless ? 'ENDLESS OVER!' : isTimeout ? "TIME'S UP!" : 'BUSTED!';
      const enTitleSize = isEndless ? '74' : isTimeout ? '86' : '94';
      const overSvg = this.overTitle.querySelector('[data-role="overTitle-en-svg"]');
      if (overSvg) overSvg.setAttribute('aria-label', enTitleText);
      this.overTitle.querySelectorAll<SVGTextElement>('[data-role="overTitle-en-text"]').forEach((t) => {
        if (t.textContent !== enTitleText) {
          t.textContent = enTitleText;
          t.setAttribute('font-size', enTitleSize);
        }
      });

      this.overReason.innerHTML = reasonHtml;
      this.overRecordTag.classList.toggle('hidden', !(isEndless && hud.isNewEndlessRecord));

      if (isEndless) {
        const bestEndlessFish = Math.max(
          hud.endlessBestFish,
          this.progressState.endlessBestFish,
          hud.levelFishEaten,
        );
        this.overFishLabel.innerHTML = hudIconHtml('fish', 'plaque-art-ico');
        this.overFishVal.textContent = String(hud.levelFishEaten);
        this.overBalanceLabel.innerHTML = hudIconHtml('trophy', 'plaque-art-ico');
        this.overBalanceVal.textContent = String(bestEndlessFish);
        this.overEscapedLabel.innerHTML = hudIconHtml('bolt', 'plaque-art-ico');
        this.overEscapedVal.textContent = `${Math.max(1, hud.peakSpeedMultiplier).toFixed(2)}x`;
        this.overStageDistLabel.innerHTML = hudIconHtml('clock', 'plaque-art-ico');
        this.overStageDistVal.textContent = `${formatClockSeconds(hud.elapsedMs / 1000)} · ${hud.distance}m`;
        this.overRestartBtnText.textContent = L('再来一局无限', 'Retry Endless');
        const lvTip = L('切换闯关', 'Stage Mode');
        const rkTip = L('无限鱼数榜', 'Endless Rank');
        this.overLevelsBtn.setAttribute('aria-label', lvTip);
        this.overLevelsBtn.setAttribute('title', lvTip);
        this.overRankBtn.setAttribute('aria-label', rkTip);
        this.overRankBtn.setAttribute('title', rkTip);
      } else {
        this.overFishLabel.innerHTML = hudIconHtml('fish', 'plaque-art-ico');
        this.overFishVal.textContent = `${hud.bankedFish}/${hud.targetFish}`;
        this.overBalanceLabel.innerHTML = hudIconHtml('fish', 'plaque-art-ico');
        const totalFishBal = Math.max(hud.fishBalance, this.progressState.fishBalance);
        this.overBalanceVal.textContent = String(totalFishBal);
        this.overEscapedLabel.innerHTML = hudIconHtml('bolt', 'plaque-art-ico');
        this.overEscapedVal.textContent = String(hud.escapedCount);
        this.overStageDistLabel.innerHTML = hudIconHtml('paw', 'plaque-art-ico');
        this.overStageDistVal.textContent = `Lv.${hud.level} · ${hud.distance}m`;
        this.overRestartBtnText.textContent = L(`重玩第 ${hud.level} 关`, `Retry Lv.${hud.level}`);
        const lvTip = L('关卡卡片', 'Stages');
        const rkTip = L('单关最快榜', 'Stage Best Times');
        this.overLevelsBtn.setAttribute('aria-label', lvTip);
        this.overLevelsBtn.setAttribute('title', lvTip);
        this.overRankBtn.setAttribute('aria-label', rkTip);
        this.overRankBtn.setAttribute('title', rkTip);
      }
    }

    // ── 氛围层：危险暗角与闪电速度线 ──
    const danger = isPlaying ? clamp01(hud.dangerLevel) : 0;
    if (Math.abs(danger - this.lastDanger) > 0.02) {
      this.lastDanger = danger;
      this.dangerFx.style.opacity = (danger * 0.9).toFixed(2);
      this.dangerFx.classList.toggle('is-pulsing', danger > 0.6 || hud.inFinalTenSeconds);
    }
    const speed = isPlaying && hud.onWall && hud.wallBoost ? clamp01((hud.lightningLevel - 0.3) / 0.7) : 0;
    if (Math.abs(speed - this.lastSpeedFx) > 0.02) {
      this.lastSpeedFx = speed;
      this.speedFx.style.opacity = (speed * 0.75).toFixed(2);
      this.speedFx.classList.toggle('is-active', speed > 0.04);
    }

    const layoutKey = `${hud.phase}|${hud.mode}|${chasing ? 1 : 0}|${hud.mouthItem ? 1 : 0}|${hud.onWall ? 1 : 0}|${showTimer ? 1 : 0}|${hud.guide.active ? 1 : 0}|${this.catShop.isVisible() ? 1 : 0}|${this.leaderboard.isVisible() ? 1 : 0}|${this.pauseExitVisible ? 1 : 0}|${this.endingVisible ? 1 : 0}`;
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !this.fishProgressVal.animate) {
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
    this.hudTopActions.style.top = '';
    this.hudTopActions.style.right = '';
    this.hudAggroCard.style.top = '';
    this.hudAggroCard.style.left = '';
    this.hudAggroCard.style.right = '';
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

      // 竖屏顶部：左上（得分面板） + 右上（问号规则回看 + 退出按钮置于商贩怒气上方，不重叠）
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      const exitRightLogic = Math.max(20, Math.ceil((insets.right + 12 - logical.offsetX) / scale));
      this.hudTopActions.style.top = `${statsTopLogic}px`;
      this.hudTopActions.style.right = `${exitRightLogic}px`;
      const exitHeightLogic = Math.max(66, this.hudTopActions.offsetHeight || 72);
      const aggroTopLogic = statsTopLogic + exitHeightLogic + 12;
      this.hudAggroCard.style.top = `${aggroTopLogic}px`;
      const statsHeightLogic = Math.max(92, this.hudStatsCard.offsetHeight || 100);
      const aggroHeightLogic = Math.max(82, this.hudAggroCard.offsetHeight || 96);
      let maxTopBottom = Math.max(statsTopLogic + statsHeightLogic, aggroTopLogic + aggroHeightLogic);

      if (!this.hudTimerPill.classList.contains('hidden')) {
        const timerH = Math.max(50, this.hudTimerPill.offsetHeight || 56);
        const timerW = Math.max(150, this.hudTimerPill.offsetWidth || 180);
        const statsRight = (this.hudStatsCard.offsetLeft || 20) + (this.hudStatsCard.offsetWidth || 416);
        const exitLeft = logical.logicW - exitRightLogic - (this.hudTopActions.offsetWidth || 256);
        if (exitLeft - statsRight >= timerW + 16) {
          const timerTop = statsTopLogic + Math.max(0, Math.round((Math.min(statsHeightLogic, exitHeightLogic) - timerH) * 0.5));
          this.hudTimerPill.style.top = `${timerTop}px`;
        } else {
          const timerTop = maxTopBottom + 10;
          this.hudTimerPill.style.top = `${timerTop}px`;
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

      // 得分面板：PC 保持左上角原位不动；移动端固定放左上角并离顶部多留距离，给返回/全屏按钮让出位置
      let statsTopLogic = baseTopLogic;
      let statsLeftLogic = 32;
      if (insets.left > 0) {
        statsLeftLogic = Math.max(statsLeftLogic, Math.ceil((insets.left + 8 - logical.offsetX) / scale));
      }
      if (this.platform === 'mobile') {
        let leftClearBottomCss = Math.max(insets.top, 84);
        for (const ex of topLeftExclusions) {
          leftClearBottomCss = Math.max(leftClearBottomCss, ex.y + ex.height);
        }
        statsTopLogic = Math.max(
          statsTopLogic,
          Math.ceil((leftClearBottomCss + 18 - logical.offsetY) / scale),
        );
      }
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      this.hudStatsCard.style.left = `${statsLeftLogic}px`;

      // 横屏中间计时器胶囊：贴齐顶部中间安全带
      this.hudTimerPill.style.top = `${baseTopLogic}px`;

      // 右上角操作区（问号规则演示 + 退出按钮）：紧贴右上角安全位置；商贩怒气面板排在其正下方，绝不遮挡
      const exitRightLogic =
        insets.right > 0
          ? Math.max(32, Math.ceil((insets.right + 10 - logical.offsetX) / scale))
          : 32;
      const exitTopLogic = baseTopLogic;
      this.hudTopActions.style.top = `${exitTopLogic}px`;
      this.hudTopActions.style.right = `${exitRightLogic}px`;
      const exitHeightLogic = Math.max(66, this.hudTopActions.offsetHeight || 72);

      const aggroTopLogic = exitTopLogic + exitHeightLogic + 14;
      const aggroRightLogic = exitRightLogic;
      this.hudAggroCard.style.top = `${aggroTopLogic}px`;
      this.hudAggroCard.style.right = `${aggroRightLogic}px`;

      const statsBottom = statsTopLogic + Math.max(108, this.hudStatsCard.offsetHeight || 118);
      const aggroBottom = aggroTopLogic + Math.max(92, this.hudAggroCard.offsetHeight || 104);
      const timerBottom = !this.hudTimerPill.classList.contains('hidden')
        ? baseTopLogic + Math.max(58, this.hudTimerPill.offsetHeight || 64)
        : 0;
      hudBottomLogic = Math.max(statsBottom, aggroBottom, timerBottom);
    }

    // 3. 第一关引导胶囊、飘字吐司与末 10 秒冲刺大字紧跟顶部 HUD 下沿；PC 按键提示锚定左下角安全区
    const subHudTop = Math.max(isPortrait ? 252 : 164, hudBottomLogic + 14);
    this.guideOverlay.setBannerTop(subHudTop);
    this.guideOverlay.refreshLayout();

    const bottomHintLeftLogic = Math.max(32, Math.ceil((insets.left + 20 - logical.offsetX) / scale));
    const bottomHintBottomLogic = Math.max(36, Math.ceil((insets.bottom + 24 - logical.offsetY) / scale));
    this.controlsHint.style.left = `${bottomHintLeftLogic}px`;
    this.controlsHint.style.bottom = `${bottomHintBottomLogic}px`;

    this.toastEl.style.top = `${subHudTop}px`;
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
    this.applyModalSafePadding(this.leaderboard.root, this.leaderboard.card, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.pauseExitModal, this.pauseExitCard, viewportW, viewportH, exclusions, insets, isPortrait);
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
    this.catShop.root.style.paddingTop = `${padTop}px`;
    this.catShop.root.style.paddingBottom = `${padBottom}px`;
    this.catShop.root.style.paddingLeft = `${padLeft}px`;
    this.catShop.root.style.paddingRight = `${padRight}px`;
    this.catShop.headingEl.style.marginLeft = headingShiftLeftLogic > 0 ? `${headingShiftLeftLogic}px` : '';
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

  showToast(toast: ToastNotice): void {
    // 局内游玩阶段屏蔽顶部大横幅吐司，把跑道前方视野 100% 留给玩家（仅保留非游玩态系统提示，如锁关/切语言/静音）
    if (this.currentPhase === 'playing' && toast.id >= 0) {
      return;
    }
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `cat-toast tone-${toast.tone}`;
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

  setSoundMuted(muted: boolean): void {
    this.soundMuted = muted;
    this.endingVideo.muted = muted;
    const label = muted ? L('开启音乐与音效', 'Unmute audio') : L('关闭音乐与音效', 'Mute audio');
    const title = L('音乐与音效（M）', 'Audio (M)');
    for (const btn of this.soundButtons) {
      btn.classList.toggle('is-muted', muted);
      btn.setAttribute('aria-pressed', String(muted));
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', title);
    }
  }

  isSoundMuted(): boolean {
    return this.soundMuted;
  }

  private toggleSound(announce: boolean): void {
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
      });
    }
  }

  private onPhaseChanged(prev: GamePhase, next: GamePhase, hud: HudSnapshot): void {
    this.resetDelivery();
    if (next !== 'playing' && this.pauseExitVisible) {
      this.closePauseExitModal(false);
    }
    // 原生 lazy 在部分浏览器中仍会预取已隐藏的结算图；首局开始后才交给浏览器。
    const resultPanels = next === 'playing' ? [this.clearModal, this.overModal]
      : next === 'gameover' ? [this.overModal] : next === 'levelclear' ? [this.clearModal] : [];
    for (const panel of resultPanels) {
      for (const img of panel.querySelectorAll<HTMLImageElement>('img[data-src]')) {
        img.src = img.dataset.src!;
        delete img.dataset.src;
      }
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
      this.overRevealTimer = window.setTimeout(() => {
        this.overRevealTimer = null;
        this.overReady = true;
        this.overModal.classList.remove('is-locked');
      }, 760);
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
      }
    } else {
      this.overReady = false;
      this.overModal.classList.add('hidden');
      this.overModal.classList.remove('is-delayed', 'is-locked');
      this.clearModal.classList.add('hidden');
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
    }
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
    this.resetDelivery();
    this.homeViewRequest++;
    window.removeEventListener('keydown', this.onMenuKeyDown);
    window.removeEventListener('fishycat-gamepad-pause', this.onGamepadPause);
    if (this.achievementTimer !== null) window.clearTimeout(this.achievementTimer);
    if (this.achievementOutTimer !== null) window.clearTimeout(this.achievementOutTimer);
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    if (this.toastOutTimer !== null) window.clearTimeout(this.toastOutTimer);
    if (this.overRevealTimer !== null) window.clearTimeout(this.overRevealTimer);
    if (this.titleLeaveTimer !== null) window.clearTimeout(this.titleLeaveTimer);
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
    this.toastEl.remove();
    this.achievementToastEl.remove();
    this.titleModal.remove();
    this.modeSelector.dispose();
    this.levelCarousel.dispose();
    this.catShop.dispose();
    this.leaderboard.dispose();
    this.clearModal.remove();
    this.endingModal.remove();
    this.overModal.remove();
    this.pauseExitModal.remove();
    this.settingsModal.remove();
    this.contextLostModal.remove();
  }
}
