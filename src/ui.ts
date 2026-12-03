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
import { DEFAULT_CAT_ID, SHOP_CAT_LIST, type CatId } from './cats';
import { getLocale, getLocalizedLevelCopy, L, toggleLocale } from './i18n';
import { getLevelConfig, TOTAL_LEVELS } from './levels';
import { formatClearTimeMs, type GameLeaderboardService } from './leaderboard-service';
import type { PlayerProgressState, RedeemResult } from './progression';
import type { GamePhase, HudSnapshot, ToastNotice } from './types';
import { GuideOverlay } from './ui/guide-overlay';
import { HomeLevelCarousel } from './ui/level-select';
import { CatShopOverlay } from './ui/cat-shop';
import { LeaderboardOverlay } from './ui/leaderboard-panel';
import { HOME_UI_ART } from './ui/home-art';
import {
  clayTitleEnSvg,
  STALL_ART,
  stallAwningSvg,
  subtitleSproutSvg,
  woodGreenImageButtonHtml,
  woodSoundImageButtonHtml,
} from './ui/stall-modal';

export interface UiHandlers {
  onStart: (level?: number) => void;
  onPreviewLevel?: (level: number) => void;
  onRestart: () => void;
  onNextLevel: () => void;
  onReturnTitle: () => void;
  onReload?: () => void;
  /** 切换静音，返回切换后的静音状态 */
  onToggleSound?: () => boolean;
  onShopShowcaseChange?: (open: boolean, previewCatId: CatId) => void;
  onShopSpinPreview?: () => void;
  onSelectCat?: (catId: CatId) => boolean;
  onRedeemCat?: (catId: CatId) => RedeemResult;
  onEndingVideoState?: (playing: boolean) => void;
}

/** 是否开放猫舍换猫入口（暂屏蔽，保留全部底层代码与存档字段以便后续随时恢复） */
export const CAT_SHOP_ENABLED = false;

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
  private readonly hudLayer: HTMLDivElement;
  private readonly panelLayer: HTMLDivElement;
  private readonly modalLayer: HTMLDivElement;
  private readonly toastLayer: HTMLDivElement;
  private readonly handlers: UiHandlers;

  // ── 顶部 HUD（无分数：关卡 + 鱼数进度 + 限时倒计时 + 商贩仇恨） ──
  private readonly hudBar: HTMLDivElement;
  private readonly hudStatsCard: HTMLDivElement;
  private readonly hudTimerPill: HTMLDivElement;
  private readonly hudTimerVal: HTMLSpanElement;
  private readonly hudAggroCard: HTMLDivElement;
  private readonly hudLevelBadge: HTMLSpanElement;
  private readonly fishProgressVal: HTMLSpanElement;
  private readonly fishGoalDots: HTMLDivElement;
  private readonly elapsedVal: HTMLSpanElement;
  private readonly distVal: HTMLSpanElement;

  private readonly hateVal: HTMLSpanElement;
  private readonly hateFill: HTMLDivElement;
  private readonly carryPill: HTMLDivElement;
  private readonly chaseBox: HTMLDivElement;
  private readonly chaseText: HTMLSpanElement;
  private readonly escapeFill: HTMLDivElement;

  private readonly wallGuide: HTMLDivElement;
  private readonly leftKeyPill: HTMLSpanElement;
  private readonly rightKeyPill: HTMLSpanElement;
  private readonly wallComboBadge: HTMLSpanElement;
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
  private readonly homeCornerActions: HTMLDivElement;
  private readonly titleLogoSvg: SVGSVGElement;
  private readonly titleStartBtn: HTMLButtonElement;
  private readonly titleStartBg: HTMLImageElement;
  private readonly titleStartLabel: HTMLSpanElement;
  private readonly titleWalletLabel: HTMLSpanElement;

  private readonly levelCarousel: HomeLevelCarousel;
  private readonly catShop: CatShopOverlay;
  private readonly leaderboard: LeaderboardOverlay;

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

  // ── 第 10 关终章温情结局视频结算弹窗（暖金波浪雨棚鱼摊） ──
  private readonly endingModal: HTMLDivElement;
  private readonly endingCard: HTMLDivElement;
  private readonly endingVideo: HTMLVideoElement;
  private readonly endingPlayOverlay: HTMLButtonElement;
  private readonly endingStatsRow: HTMLDivElement;

  // ── 翻车 / 超时结算弹窗（松石绿波浪雨棚鱼摊） ──
  private readonly overModal: HTMLDivElement;
  private readonly overCard: HTMLDivElement;
  private readonly overTitle: HTMLHeadingElement;
  private readonly overReason: HTMLSpanElement;
  private readonly overFishVal: HTMLElement;
  private readonly overBalanceVal: HTMLElement;
  private readonly overEscapedVal: HTMLElement;
  private readonly overStageDistVal: HTMLElement;
  private readonly overShopBtn: HTMLButtonElement;
  private readonly overRestartBtn: HTMLButtonElement;
  private readonly overRestartBtnText: HTMLSpanElement;

  private readonly contextLostModal: HTMLDivElement;
  private readonly contextLostCard: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;

  private progressState: PlayerProgressState = {
    fishBalance: 0,
    totalFishEarned: 0,
    fishSpent: 0,
    bestFish: 0,
    highestLevelCleared: 0,
    currentLevel: 1,
    levelBestTimesMs: {},
    bestTotalClearMs: 0,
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
  private soundMuted = false;
  private lastFishEaten = 0;
  private lastCombo = 0;
  private lastStartCountdown = -1;
  private lastFinalTenSec = -1;
  private lastDanger = -1;
  private lastSpeedFx = -1;
  private lastHudLevel = 1;
  private lastHud: HudSnapshot | null = null;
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
    this.hudLayer = uiStage.layer('hud');
    this.panelLayer = uiStage.layer('panel');
    this.modalLayer = uiStage.layer('modal');
    this.toastLayer = uiStage.layer('toast');
    this.handlers = handlers;

    // ── 顶部 HUD（关卡 + 鲜鱼目标进度 + 限时倒计时 + 商贩仇恨） ──
    this.hudBar = document.createElement('div');
    this.hudBar.className = 'cat-hud hidden';
    this.hudBar.innerHTML = `
      <div class="hud-card hud-stats" data-role="hud-stats">
        <div class="stat-main">
          <div class="hud-level-row">
            <span class="hud-level-pill" data-role="hud-level">第 1 关</span>
            <span class="stat-label" data-i18n="hud-fish-goal">鲜鱼进度</span>
          </div>
          <span class="stat-value fish-stat-value" data-role="fish-progress">🐟 0 / 1</span>
          <div class="fish-goal-dots" data-role="fish-goal-dots" aria-hidden="true"></div>
        </div>
        <div class="stat-divider"></div>
        <div class="stat-sub-group">
          <div class="stat-mini"><span class="mini-label" data-i18n="hud-elapsed">用时</span><span class="mini-val" data-role="elapsed">0.0s</span></div>
          <div class="stat-mini"><span class="mini-label" data-i18n="hud-dist">距离</span><span class="mini-val" data-role="dist">0m</span></div>
        </div>
      </div>

      <div class="hud-timer-pill hidden" data-role="hud-timer" aria-live="off">
        <span class="hud-timer-icon" aria-hidden="true">⏱</span>
        <span class="hud-timer-val" data-role="hud-timer-val">01:00</span>
      </div>

      <div class="hud-card hud-aggro" data-role="hud-aggro">
        <div class="aggro-row">
          <span class="mini-label" data-i18n="hud-hate">商贩仇恨</span>
          <span class="aggro-num" data-role="hate">0%</span>
        </div>
        <div class="bar-track"><div class="bar-fill hate-fill" data-role="hate-fill"></div></div>
        <div class="carry-pill hidden" data-role="carry-pill">🐟 嘴叼鲜鱼 · 甩出画面即吃掉</div>
        <div class="chase-box hidden" data-role="chase-box">
          <div class="aggro-row chase-row">
            <span class="chase-tag" data-role="chase-text">商贩追击中！上白墙甩出画面吃鱼</span>
          </div>
          <div class="bar-track escape-track"><div class="bar-fill escape-fill" data-role="escape-fill"></div></div>
        </div>
      </div>
    `;
    this.hudLayer.append(this.hudBar);

    this.hudStatsCard = this.hudBar.querySelector('[data-role="hud-stats"]')!;
    this.hudTimerPill = this.hudBar.querySelector('[data-role="hud-timer"]')!;
    this.hudTimerVal = this.hudBar.querySelector('[data-role="hud-timer-val"]')!;
    this.hudAggroCard = this.hudBar.querySelector('[data-role="hud-aggro"]')!;
    this.hudLevelBadge = this.hudBar.querySelector('[data-role="hud-level"]')!;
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

    // ── 最后 10 秒冲刺倒数大字（轻透不遮挡操作） ──
    this.finalTenLayer = document.createElement('div');
    this.finalTenLayer.className = 'final-ten-layer hidden';
    this.finalTenLayer.innerHTML = `
      <span class="final-ten-label" data-i18n="final-ten">最后冲刺</span>
      <span class="final-ten-num" data-role="final-ten-num">10</span>
    `;
    this.hudLayer.append(this.finalTenLayer);
    this.finalTenNum = this.finalTenLayer.querySelector('[data-role="final-ten-num"]')!;

    // ── 围墙防盗网蛇行左下角极简左右键帽提示（仅 PC 上墙显示，不遮挡前方跑道视野） ──
    this.wallGuide = document.createElement('div');
    this.wallGuide.className = 'wall-guide only-pc hidden';
    this.wallGuide.innerHTML = `
      <div class="wall-keys">
        <span class="wall-key-pill" data-role="wall-left-pill" data-i18n="wall-left-pc">← A</span>
        <span class="wall-key-pill" data-role="wall-right-pill" data-i18n="wall-right-pc">D →</span>
        <span class="wall-combo-badge hidden" data-role="wall-combo"></span>
        <span class="wall-drop-cap" data-i18n="wall-drop-pc">S 下墙</span>
      </div>
    `;
    this.hudLayer.append(this.wallGuide);

    this.leftKeyPill = this.wallGuide.querySelector('[data-role="wall-left-pill"]')!;
    this.rightKeyPill = this.wallGuide.querySelector('[data-role="wall-right-pill"]')!;
    this.wallComboBadge = this.wallGuide.querySelector('[data-role="wall-combo"]')!;

    // ── 左下角极简地面键帽提示（仅 PC 地面非引导态显示，上墙时自动切换为 wallGuide） ──
    this.controlsHint = document.createElement('div');
    this.controlsHint.className = 'controls-hint only-pc hidden';
    this.controlsHint.innerHTML = `
      <span class="hint-key-group" data-hint="move"><kbd>← A</kbd><kbd>D →</kbd></span>
      <span class="hint-key-group" data-hint="jump"><kbd>Space</kbd><em>上墙</em></span>
    `;
    this.hudLayer.append(this.controlsHint);

    // ── 第一关手把手交互式实操引导层（挂在 hudLayer 顶部，不拦任何点击与按键） ──
    this.guideOverlay = new GuideOverlay(this.hudLayer, platform, input);

    // ── 实时飘字吐司 ──
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'cat-toast hidden';
    this.toastLayer.append(this.toastEl);

    // ── 全屏 3D 活封面 + 裸眼 3D 关卡卡片直选 ──
    this.titleModal = document.createElement('div');
    this.titleModal.className = 'title-stage';
    this.titleModal.innerHTML = `
      <div class="home-corner-bar" data-role="home-corner-bar">
        <div class="home-fish-badge" data-role="title-wallet-badge" aria-label="鲜鱼库存">
          <img class="home-fish-badge-bg" src="${HOME_UI_ART.fishBadge}" alt="" draggable="false" />
          <span class="home-fish-badge-val" data-role="title-wallet">0</span>
        </div>

        <div class="home-corner-actions" data-role="title-meta-bar" aria-label="快捷入口">
          <button type="button" class="home-wood-icon-btn" data-qa="open-leaderboard" aria-label="最快通关榜" title="最快通关榜">
            <img src="${HOME_UI_ART.btnRankWood}" alt="" draggable="false" />
            <span class="home-icon-tag" data-i18n="home-rank-tag">排行</span>
          </button>
          <button type="button" class="home-wood-icon-btn home-lang-icon-btn" data-qa="lang-toggle" aria-label="Switch language">
            <img src="${HOME_UI_ART.btnLangWood}" alt="" draggable="false" />
            <span class="home-icon-tag home-lang-tag" data-role="lang-toggle-label">EN</span>
          </button>
        </div>
      </div>

      <div class="title-hero" data-role="title-hero">
        <div class="title-logo-wrap" role="heading" aria-level="1" aria-label="哈基米偷鱼吃 Fishy Hajimi">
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

      <div class="title-dock home-action-dock" data-role="title-dock">
        <button type="button" class="home-wood-circle-btn" data-qa="replay-level-1" aria-label="重练第 1 关新手实操" title="重练第 1 关新手实操">
          <img src="${HOME_UI_ART.btnReplayWood}" alt="" draggable="false" />
        </button>

        <button type="button" class="home-wood-start-btn" data-qa="start">
          <img class="home-wood-start-bg" data-role="home-start-bg" src="${HOME_UI_ART.btnGreenWood}" alt="" draggable="false" />
          <span class="home-wood-start-label" data-role="home-start-label">开始新手课</span>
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
    this.homeCornerActions = this.titleModal.querySelector<HTMLDivElement>('[data-role="title-meta-bar"]')!;
    this.titleLogoSvg = this.titleModal.querySelector<SVGSVGElement>('.title-logo-svg')!;
    this.titleStartBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="start"]')!;
    this.titleStartBg = this.titleModal.querySelector<HTMLImageElement>('[data-role="home-start-bg"]')!;
    this.titleStartLabel = this.titleModal.querySelector<HTMLSpanElement>('[data-role="home-start-label"]')!;
    this.titleWalletLabel = this.titleModal.querySelector<HTMLSpanElement>('[data-role="title-wallet"]')!;

    const carouselMount = this.titleModal.querySelector<HTMLDivElement>('[data-role="home-carousel-mount"]')!;
    this.levelCarousel = new HomeLevelCarousel(carouselMount, {
      onSelectAndPlay: (level) => {
        this.handlers.onStart(level);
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
        this.syncHomeStartButton(level, unlocked, cleared);
        this.handlers.onPreviewLevel?.(level);
      },
      canHandleKeyboard: () =>
        this.currentPhase === 'title' &&
        !this.catShop.isVisible() &&
        !this.leaderboard.isVisible() &&
        !this.endingVisible,
    });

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
      this.levelCarousel.startSelectedLevel();
    });
    const replayLv1Btn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="replay-level-1"]')!;
    replayLv1Btn.addEventListener('click', () => {
      replayLv1Btn.blur();
      this.handlers.onStart(1);
    });
    const titleRankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]')!;
    titleRankBtn.addEventListener('click', () => {
      titleRankBtn.blur();
      this.leaderboard.open('level', this.levelCarousel.getActiveLevel());
    });

    // ── 活封面 3D 猫舍预览与鲜鱼兑换抽屉 ──
    this.catShop = new CatShopOverlay(this.panelLayer, {
      onShowcaseChange: (open, previewCatId) => {
        this.handlers.onShopShowcaseChange?.(open, previewCatId);
      },
      onSpinPreview: () => {
        this.handlers.onShopSpinPreview?.();
      },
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

    // ── 普通关卡过关结算界面（第 1~9 关，3D 软黏土透明分片 1:1 拼装 + 招牌外侧悬浮功能条） ──
    this.clearModal = document.createElement('div');
    this.clearModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.clearModal.innerHTML = `
      <div class="modal-card stall-modal-card stall-art-card stall-theme-clear" data-role="clear-card">
        <div class="stall-art-stage">
          <img class="stall-frame-bg" src="${STALL_ART.frame}" alt="" draggable="false" />
          <img class="stall-crate-img" src="${STALL_ART.crateClear}" alt="" draggable="false" />
          <h2 class="stall-title-img-wrap" data-role="clear-title" aria-label="本关过关啦！">
            <span class="sr-only" data-role="title-sr">本关过关啦！</span>
            <img class="stall-title-img art-title-zh" src="${STALL_ART.titleClear}" alt="" draggable="false" />
            <span class="stall-title-img art-title-en">${clayTitleEnSvg('clearTitle', 'LEVEL CLEAR!', 'clear')}</span>
          </h2>
          <div class="stall-art-subtitle">
            ${subtitleSproutSvg('left')}
            <span class="stall-subtitle-text" data-role="clear-subtitle">第 1 关 · 仇恨已甩光！</span>
            ${subtitleSproutSvg('right')}
            <span class="stall-art-record hidden" data-role="clear-record-tag" data-i18n="clear-record-tag">⚡新纪录</span>
          </div>

          <div class="over-stat stall-art-plaque plaque-r1-l">
            <span class="plaque-label" data-i18n="clear-fish-label">本关鲜鱼</span>
            <strong class="plaque-val" data-role="clear-fish">1/1 条</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r1-r">
            <span class="plaque-label" data-i18n="clear-time-label">本关用时</span>
            <strong class="plaque-val" data-role="clear-time">0.00秒</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-l">
            <span class="plaque-label" data-i18n="clear-best-label">本关最快</span>
            <strong class="plaque-val" data-role="clear-best">0.00秒</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-r">
            <span class="plaque-label" data-i18n="clear-wallet-label">${CAT_SHOP_ENABLED ? '可用鲜鱼' : '鲜鱼库存'}</span>
            <strong class="plaque-val" data-role="clear-wallet">0 条</strong>
          </div>

          ${woodGreenImageButtonHtml('next-level', 'clear-next-label', '进入第 2 关')}
          ${woodSoundImageButtonHtml('sound-toggle-clear')}
        </div>

        <div class="stall-external-dock">
          <div class="stall-next-ribbon" data-role="clear-next-box"></div>
          <div class="stall-mini-actions${CAT_SHOP_ENABLED ? '' : ' is-three'}">
            <button type="button" class="stall-mini-btn" data-qa="clear-replay" data-i18n="clear-replay">↻ 重玩本关</button>
            <button type="button" class="stall-mini-btn" data-qa="clear-open-levels" data-i18n="clear-levels">🗺️ 关卡卡片</button>
            <button type="button" class="stall-mini-btn stall-mini-shop${CAT_SHOP_ENABLED ? '' : ' hidden'}" data-qa="clear-open-shop" data-i18n="clear-shop"${CAT_SHOP_ENABLED ? '' : ' aria-hidden="true" disabled'}>🐱 猫舍换猫</button>
            <button type="button" class="stall-mini-btn" data-qa="clear-open-leaderboard" data-i18n="clear-rank">⏱️ 最快榜</button>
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

    // ── 第 10 关终章温情结局结算画面（暖金波浪雨棚木鱼摊 + 修复好放鱼音效的结局视频！） ──
    this.endingModal = document.createElement('div');
    this.endingModal.className = 'modal-wrap stall-modal-wrap ending-wrap hidden';
    this.endingModal.innerHTML = `
      <div class="modal-card stall-modal-card stall-theme-finale ending-stall-card" data-role="ending-card">
        <div class="stall-awning">${stallAwningSvg('finale')}</div>
        <div class="stall-board stall-board-finale">
          <div class="finale-head-block">
            <div class="badge-pill finale-pill" data-i18n="ending-badge">🏆 终章通关 · 第 10 关 回家开饭</div>
            <h2 class="ending-title" data-i18n="ending-title">原来拼命偷鱼，是为了给老婆和孩子加餐</h2>
            <p class="ending-sub" data-i18n="ending-sub">一路闯过十条街巷、顶着扫帚化身白色闪电——只为把最肥美的鲜鱼带回温暖小窝。</p>
          </div>
          <div class="ending-video-frame" data-role="ending-video-frame">
            <video
              class="ending-video"
              data-role="ending-video"
              preload="metadata"
              playsinline
              webkit-playsinline="true"
              controls
            ></video>
            <button type="button" class="ending-play-overlay hidden" data-qa="ending-play-btn" aria-label="点击播放结局视频">
              <span class="ending-play-icon" aria-hidden="true">▶</span>
              <span data-i18n="ending-play">点击播放温情结局（含原声）</span>
            </button>
          </div>
          <div class="ending-stats-row" data-role="ending-stats-row"></div>
          <div class="stall-finale-cta-row">
            ${woodGreenImageButtonHtml('ending-replay-level', 'ending-replay-label', '再刷第 10 关')}
            ${woodSoundImageButtonHtml('sound-toggle-ending')}
          </div>
        </div>
        <div class="stall-feet" aria-hidden="true">
          <div class="stall-foot"></div>
          <div class="stall-foot"></div>
        </div>
        <div class="stall-external-dock">
          <div class="stall-mini-actions">
            <button type="button" class="stall-mini-btn" data-qa="ending-replay-video" data-i18n="ending-replay-video">↻ 重播结局</button>
            <button type="button" class="stall-mini-btn" data-qa="ending-open-levels" data-i18n="ending-levels">🗺️ 关卡卡片</button>
            <button type="button" class="stall-mini-btn" data-qa="ending-open-leaderboard" data-i18n="ending-rank">🏆 全通速通榜</button>
            <button type="button" class="stall-mini-btn" data-qa="ending-home" data-i18n="ending-home">🏠 返回封面</button>
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.endingModal);
    this.endingCard = this.endingModal.querySelector('[data-role="ending-card"]')!;
    this.endingVideo = this.endingModal.querySelector<HTMLVideoElement>('[data-role="ending-video"]')!;
    this.endingPlayOverlay = this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-play-btn"]')!;
    this.endingStatsRow = this.endingModal.querySelector<HTMLDivElement>('[data-role="ending-stats-row"]')!;

    this.endingPlayOverlay.addEventListener('click', () => {
      this.endingPlayOverlay.blur();
      this.playEndingVideoFromUserGesture();
    });
    this.endingVideo.addEventListener('play', () => {
      this.endingPlayOverlay.classList.add('hidden');
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-replay-video"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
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
      this.handlers.onReturnTitle();
    });
    this.endingModal.querySelector<HTMLButtonElement>('[data-qa="ending-replay-level"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.closeEndingVideoModal();
      this.handlers.onStart(TOTAL_LEVELS);
    });

    // ── 翻车 / 超时结算界面（3D 软黏土透明分片 1:1 拼装 + 招牌外侧悬浮功能条） ──
    this.overModal = document.createElement('div');
    this.overModal.className = 'modal-wrap stall-modal-wrap hidden';
    this.overModal.innerHTML = `
      <div class="modal-card stall-modal-card stall-art-card stall-theme-gameover" data-role="over-card">
        <div class="stall-art-stage">
          <img class="stall-frame-bg" src="${STALL_ART.frame}" alt="" draggable="false" />
          <img class="stall-crate-img" src="${STALL_ART.crateGameover}" alt="" draggable="false" />
          <h2 class="stall-title-img-wrap" data-role="over-title" aria-label="偷鱼翻车啦！">
            <span class="sr-only" data-role="title-sr">偷鱼翻车啦！</span>
            <img class="stall-title-img art-title-zh" src="${STALL_ART.titleGameover}" alt="" draggable="false" />
            <span class="stall-title-img art-title-en">${clayTitleEnSvg('overTitle', 'BUSTED!', 'gameover')}</span>
          </h2>
          <div class="stall-art-subtitle">
            ${subtitleSproutSvg('left')}
            <span class="stall-subtitle-text" data-role="reason">被商贩拦住啦！</span>
            ${subtitleSproutSvg('right')}
          </div>

          <div class="over-stat stall-art-plaque plaque-r1-l">
            <span class="plaque-label" data-i18n="over-fish-label">本关鲜鱼</span>
            <strong class="plaque-val" data-role="over-fish">0/1 条</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r1-r">
            <span class="plaque-label" data-i18n="over-balance-label">${CAT_SHOP_ENABLED ? '可用鲜鱼' : '鲜鱼库存'}</span>
            <strong class="plaque-val" data-role="over-balance">0 条</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-l">
            <span class="plaque-label" data-i18n="over-escaped-label">成功逃脱</span>
            <strong class="plaque-val" data-role="over-escaped">0 次</strong>
          </div>
          <div class="over-stat stall-art-plaque plaque-r2-r">
            <span class="plaque-label" data-i18n="over-stage-dist-label">关卡 / 距离</span>
            <strong class="plaque-val" data-role="over-stage-dist">第1关 · 0m</strong>
          </div>

          ${woodGreenImageButtonHtml('restart', 'over-restart-label', '重玩第 1 关')}
          ${woodSoundImageButtonHtml('sound-toggle-over')}
        </div>

        <div class="stall-external-dock">
          <div class="stall-mini-actions${CAT_SHOP_ENABLED ? '' : ' is-three'}">
            <button type="button" class="stall-mini-btn" data-qa="over-open-levels" data-i18n="over-levels">🗺️ 关卡卡片</button>
            <button type="button" class="stall-mini-btn stall-mini-shop${CAT_SHOP_ENABLED ? '' : ' hidden'}" data-qa="over-open-shop" data-i18n="over-shop"${CAT_SHOP_ENABLED ? '' : ' aria-hidden="true" disabled'}>🐱 猫舍换猫</button>
            <button type="button" class="stall-mini-btn" data-qa="over-open-leaderboard" data-i18n="over-rank">⏱️ 最快榜</button>
            <button type="button" class="stall-mini-btn" data-qa="over-home" data-i18n="over-home">🏠 返回封面</button>
          </div>
        </div>
      </div>
    `;
    this.panelLayer.append(this.overModal);
    this.overCard = this.overModal.querySelector('[data-role="over-card"]')!;
    this.overTitle = this.overModal.querySelector('[data-role="over-title"]')!;
    this.overReason = this.overModal.querySelector('[data-role="reason"]')!;
    this.overFishVal = this.overModal.querySelector('[data-role="over-fish"]')!;
    this.overBalanceVal = this.overModal.querySelector('[data-role="over-balance"]')!;
    this.overEscapedVal = this.overModal.querySelector('[data-role="over-escaped"]')!;
    this.overStageDistVal = this.overModal.querySelector('[data-role="over-stage-dist"]')!;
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
      this.handlers.onReturnTitle();
    });
    this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-open-levels"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      if (!this.overReady) return;
      this.returnToHomeLevelCard(this.lastHudLevel);
    });
    this.overShopBtn.addEventListener('click', () => {
      this.overShopBtn.blur();
      if (!this.overReady || !CAT_SHOP_ENABLED) return;
      this.catShop.open();
    });
    this.overModal.querySelector<HTMLButtonElement>('[data-qa="over-open-leaderboard"]')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      if (!this.overReady) return;
      this.leaderboard.open('level', this.lastHudLevel);
    });

    // ── 全服最快通关云端排行榜弹窗 ──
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
    this.applyLocale();
  }

  private renderEndingStats(hud?: HudSnapshot): void {
    const clearMs = hud?.clearTimeMs ?? this.progressState.levelBestTimesMs[TOTAL_LEVELS] ?? 0;
    const totalMs = this.progressState.bestTotalClearMs;
    const fishBal = Math.max(hud?.fishBalance ?? 0, this.progressState.fishBalance);
    const pieces: string[] = [];
    if (clearMs > 0) {
      pieces.push(
        `<span>${L(`第 ${TOTAL_LEVELS} 关用时`, `Lv.${TOTAL_LEVELS} Time`)} <b>${formatClearTimeMs(clearMs)}</b></span>`,
      );
    }
    if (totalMs > 0) {
      pieces.push(`<span>${L('10 关总速通', '10-Level Total')} <b>${formatClearTimeMs(totalMs)}</b></span>`);
    }
    const fishLabel = CAT_SHOP_ENABLED
      ? L('可用鲜鱼', 'Fish Available')
      : L('鲜鱼库存', 'Fish Stash');
    pieces.push(`<span>${fishLabel} <b>🐟 ${L(`${fishBal} 条`, `${fishBal}`)}</b></span>`);
    this.endingStatsRow.innerHTML = pieces.join('<span class="dot">·</span>');
  }

  private openEndingVideoModal(fromManualReplay: boolean, hud?: HudSnapshot): void {
    this.endingManualPreview = fromManualReplay;
    this.endingVisible = true;
    this.endingModal.classList.remove('hidden');
    this.handlers.onEndingVideoState?.(true);

    // 懒加载本地打包的第 10 关结局视频，绝不阻塞游戏首帧
    if (!this.endingVideo.src) {
      this.endingVideo.src = endingVideoUrl;
    }
    this.endingVideo.muted = this.soundMuted;
    this.endingVideo.currentTime = 0;

    // 填充终章成果速览条
    this.renderEndingStats(hud);

    this.syncTitleVisibility();
    if (this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }

    // 尝试有声自动播放；若浏览器策略拦截，则露出中央播放按钮一点即播
    const playPromise = this.endingVideo.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        if (this.endingVisible) {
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
        this.endingPlayOverlay.classList.remove('hidden');
      });
    }
  }

  private closeEndingVideoModal(): void {
    if (!this.endingVisible) return;
    this.endingVisible = false;
    this.endingManualPreview = false;
    this.endingVideo.pause();
    this.endingModal.classList.add('hidden');
    this.endingPlayOverlay.classList.add('hidden');
    this.handlers.onEndingVideoState?.(false);
    this.syncTitleVisibility();
  }

  private returnToHomeLevelCard(level: number): void {
    this.handlers.onReturnTitle();
    this.levelCarousel.focusLevel(level);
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
      !this.endingVisible;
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
      'hud-fish-goal': L('鲜鱼进度', 'FISH GOAL'),
      'hud-elapsed': L('用时', 'TIME'),
      'hud-dist': L('距离', 'DIST'),
      'hud-hate': L('商贩仇恨', 'VENDOR HEAT'),
      'final-ten': L('最后冲刺', 'FINAL SPRINT'),
      'wall-left-pc': '← A',
      'wall-right-pc': 'D →',
      'wall-drop-pc': L('S 下墙', 'S Drop'),
      'home-rank-tag': L('排行', 'Ranks'),
      'clear-record-tag': L('⚡新纪录', '⚡NEW BEST'),
      'clear-fish-label': L('本关鲜鱼', 'Level Fish'),
      'clear-time-label': L('本关用时', 'Clear Time'),
      'clear-best-label': L('本关最快', 'Best Time'),
      'clear-wallet-label': fishLabel,
      'clear-replay': L('↻ 重玩本关', '↻ Replay'),
      'clear-levels': L('🗺️ 关卡卡片', '🗺️ Levels'),
      'clear-shop': L('🐱 猫舍换猫', '🐱 Cat Shelter'),
      'clear-rank': L('⏱️ 最快榜', '⏱️ Ranks'),
      'ending-badge': L('🏆 终章通关 · 第 10 关 回家开饭', '🏆 FINALE CLEAR · LV.10 DINNER TIME'),
      'ending-title': L(
        '原来拼命偷鱼，是为了给老婆和孩子加餐',
        'Every fish heist was to bring dinner home to family',
      ),
      'ending-sub': L(
        '一路闯过十条街巷、顶着扫帚化身白色闪电——只为把最肥美的鲜鱼带回温暖小窝。',
        'Ten alleys braved, brooms dodged in white lightning — all to bring the freshest fish home.',
      ),
      'ending-play': L('点击播放温情结局（含原声）', 'Tap to play ending video (with audio)'),
      'ending-replay-video': L('↻ 重播结局', '↻ Replay Video'),
      'ending-levels': L('🗺️ 关卡卡片', '🗺️ Levels'),
      'ending-rank': L('🏆 全通速通榜', '🏆 Full-Run Ranks'),
      'ending-home': L('🏠 返回封面', '🏠 Title'),
      'over-fish-label': L('本关鲜鱼', 'Level Fish'),
      'over-balance-label': fishLabel,
      'over-escaped-label': L('成功逃脱', 'Escapes'),
      'over-stage-dist-label': L('关卡 / 距离', 'Level / Dist'),
      'over-levels': L('🗺️ 关卡卡片', '🗺️ Levels'),
      'over-shop': L('🐱 猫舍换猫', '🐱 Cat Shelter'),
      'over-rank': L('⏱️ 最快榜', '⏱️ Ranks'),
      'over-home': L('🏠 返回封面', '🏠 Title'),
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
      this.wallGuide,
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
      logoWrap.setAttribute('aria-label', en ? 'Fishy Hajimi' : '哈基米偷鱼吃 Fishy Hajimi');
    }
    this.titleModal.querySelectorAll<SVGTextElement>('[data-role="title-logo-text"]').forEach((t) => {
      t.textContent = en ? 'FISHY HAJIMI' : '哈基米偷鱼吃';
      t.setAttribute('font-size', en ? '80' : '96');
      t.setAttribute('letter-spacing', en ? '3' : '5');
    });

    // 活封面角标与辅助按钮无障碍提示
    const walletBadge = this.titleModal.querySelector<HTMLElement>('[data-role="title-wallet-badge"]');
    if (walletBadge) {
      walletBadge.setAttribute('aria-label', fishLabel);
      walletBadge.setAttribute('title', fishLabel);
    }
    const rankBtn = this.titleModal.querySelector<HTMLButtonElement>('[data-qa="open-leaderboard"]');
    if (rankBtn) {
      const rankTip = L('最快通关榜', 'Leaderboard');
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

    // PC 左下角极简地面键帽提示
    this.controlsHint.innerHTML = en
      ? `
        <span class="hint-key-group" data-hint="move"><kbd>← A</kbd><kbd>D →</kbd></span>
        <span class="hint-key-group" data-hint="jump"><kbd>Space</kbd><em>Wall</em></span>
      `
      : `
        <span class="hint-key-group" data-hint="move"><kbd>← A</kbd><kbd>D →</kbd></span>
        <span class="hint-key-group" data-hint="jump"><kbd>Space</kbd><em>上墙</em></span>
      `;

    // 结局主按钮与播放按钮无障碍标签
    this.endingPlayOverlay.setAttribute('aria-label', L('点击播放结局视频', 'Play ending video'));
    const endingReplayLabel = this.endingModal.querySelector<HTMLElement>('[data-role="ending-replay-label"]');
    if (endingReplayLabel) {
      endingReplayLabel.textContent = L(`再刷第 ${TOTAL_LEVELS} 关`, `Replay Lv.${TOTAL_LEVELS}`);
    }

    this.setSoundMuted(this.soundMuted);

    // 级联刷新各子模块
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
    this.levelCarousel.setProgress(state);
    this.catShop.setProgress(state);
    this.leaderboard.setProgress(state);

    const hasAffordable =
      CAT_SHOP_ENABLED &&
      SHOP_CAT_LIST.some(
        (c) => !state.unlockedCats.includes(c.id) && c.price > 0 && state.fishBalance >= c.price,
      );

    this.titleWalletLabel.textContent = String(state.fishBalance);

    const activeLv = this.levelCarousel.getActiveLevel();
    this.syncHomeStartButton(
      activeLv,
      this.levelCarousel.isLevelUnlocked(activeLv),
      this.levelCarousel.isLevelCleared(activeLv),
    );

    this.overBalanceVal.textContent = L(`${state.fishBalance} 条`, `${state.fishBalance}`);
    this.clearWalletVal.textContent = L(`${state.fishBalance} 条`, `${state.fishBalance}`);
    this.overShopBtn.classList.toggle('is-affordable', hasAffordable);
    this.clearShopBtn.classList.toggle('is-affordable', hasAffordable);
  }

  private readonly onMenuKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (!this.contextLostModal.classList.contains('hidden')) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT|BUTTON|VIDEO)$/.test(target.tagName)) return;

    if (event.code === 'Escape') {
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
      if (this.endingVisible && this.endingManualPreview) {
        event.preventDefault();
        this.closeEndingVideoModal();
        return;
      }
    }

    if (event.code === 'KeyM') {
      this.toggleSound(true);
      return;
    }
    if (this.catShop.isVisible() || this.leaderboard.isVisible() || this.endingVisible) {
      return;
    }
    if (this.currentPhase === 'title' && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      this.levelCarousel.startSelectedLevel();
      return;
    }
    if (this.currentPhase === 'levelclear' && (event.code === 'Space' || event.code === 'Enter')) {
      event.preventDefault();
      this.handlers.onNextLevel();
      return;
    }
    if (
      this.currentPhase === 'gameover' &&
      this.overReady &&
      (event.code === 'Space' || event.code === 'Enter' || event.code === 'KeyR')
    ) {
      event.preventDefault();
      this.handlers.onRestart();
    }
  };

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

    const isPlaying = hud.phase === 'playing';
    this.hudBar.classList.toggle('hidden', !isPlaying);
    this.controlsHint.classList.toggle('hidden', !isPlaying || hud.guide.active || hud.onWall);

    if (hud.phase !== prevPhase) {
      this.onPhaseChanged(prevPhase, hud.phase, hud);
    }
    this.syncTitleVisibility();

    // 兜底：舞台是 overflow 裁切容器，若被浏览器滚动定位卷动过，立即归位
    const stage = this.hudLayer.parentElement;
    if (stage && (stage.scrollTop !== 0 || stage.scrollLeft !== 0)) {
      stage.scrollTop = 0;
      stage.scrollLeft = 0;
    }

    // ── 顶部鱼数与关卡进度 ──
    this.hudLevelBadge.textContent = L(`第 ${hud.level} 关`, `Lv.${hud.level}`);
    if (hud.levelFishEaten > this.lastFishEaten) {
      this.replayAnimation(this.fishProgressVal, 'bump');
    }
    this.lastFishEaten = hud.levelFishEaten;
    this.fishProgressVal.textContent = `🐟 ${hud.levelFishEaten} / ${hud.targetFish}`;
    this.renderFishGoalDots(hud.levelFishEaten, hud.targetFish);
    this.elapsedVal.textContent = `${(hud.elapsedMs / 1000).toFixed(1)}s`;
    this.distVal.textContent = `${hud.distance}m`;

    // ── 限时倒计时胶囊（第 2~10 关） ──
    const showTimer = isPlaying && hud.timeLimitSec > 0;
    this.hudTimerPill.classList.toggle('hidden', !showTimer);
    if (showTimer) {
      this.hudTimerVal.textContent = formatClockSeconds(hud.timeRemaining);
      this.hudTimerPill.classList.toggle('is-urgent', hud.inFinalTenSeconds);
    }

    // ── 开局 3-2-1-开偷 倒计时大字 ──
    const showStartCd = isPlaying && hud.startCountdown >= 0;
    this.startCountdownLayer.classList.toggle('hidden', !showStartCd);
    if (showStartCd) {
      if (hud.startCountdown !== this.lastStartCountdown) {
        this.lastStartCountdown = hud.startCountdown;
        this.startCountdownNum.textContent =
          hud.startCountdown === 0 ? L('开偷！', 'STEAL!') : String(hud.startCountdown);
        this.startCountdownNum.classList.toggle('is-go', hud.startCountdown === 0);
        this.startCountdownGoal.textContent = L(
          `第 ${hud.level} 关 · ${hud.timeLimitSec} 秒内偷到 ${hud.targetFish} 条鲜鱼并甩掉仇恨`,
          `Level ${hud.level} · Steal ${hud.targetFish} fish in ${hud.timeLimitSec}s & shake the chase`,
        );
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

    // ── 仇恨与追击进度条 ──
    this.hateVal.textContent = `${hud.hate}%`;
    this.hateFill.style.width = `${hud.hate}%`;
    this.hateFill.classList.toggle('high', hud.hate >= 70);
    this.carryPill.classList.toggle('hidden', !hud.carryingFish);
    if (hud.carryingFish) {
      this.carryPill.textContent = hud.carryingGoldenFish
        ? L('✨ 嘴叼双倍大金鱼 (+2条) · 甩开即吃！', '✨ Golden Fish (+2) · Shake the chase to eat!')
        : L('🐟 嘴叼鲜鱼 · 甩出画面即吃掉', '🐟 Holding Fish · Escape off-screen to eat');
      this.carryPill.classList.toggle('is-golden', hud.carryingGoldenFish);
    }

    const chasing = hud.chasingCount > 0;
    this.chaseBox.classList.toggle('hidden', !chasing);
    if (chasing) {
      if (hud.waitingClearHate) {
        this.chaseText.textContent = L(
          '🐟 鱼数已够！甩掉追兵清仇恨即可立刻过关！',
          '🐟 Goal met! Shake the vendors to clear!',
        );
      } else if (hud.carryingFish) {
        this.chaseText.textContent =
          hud.chasingCount > 1
            ? L(
                `${hud.chasingCount}名商贩狂追中！甩出画面吃掉鲜鱼`,
                `${hud.chasingCount} vendors chasing! Outrun them to eat!`,
              )
            : L(
                '商贩追击中！上白墙加速甩出画面吃鱼',
                'Vendor chasing! Leap on the wall to escape!',
              );
      } else {
        this.chaseText.textContent =
          hud.chasingCount > 1
            ? L(
                `误踩招来${hud.chasingCount}名商贩！快上白墙甩开`,
                `${hud.chasingCount} angry vendors! Climb the wall!`,
              )
            : L(
                '误踩非鱼摊无鱼！快上白墙甩开追兵',
                'Wrong stall — no fish! Climb the wall!',
              );
      }
      this.escapeFill.style.width = `${Math.round(hud.escapeProgress * 100)}%`;
    }

    // ── 左下角极简墙头左右交替键帽提示（仅 PC 非引导态显示，不遮挡前方街巷视野） ──
    const showWall = isPlaying && hud.onWall && !hud.guide.active;
    this.wallGuide.classList.toggle('hidden', !showWall);
    if (showWall && hud.wallCombo > this.lastCombo && hud.wallCombo > 1) {
      this.replayAnimation(this.wallComboBadge, 'pop');
    }
    this.lastCombo = hud.wallCombo;
    if (showWall) {
      const expectLeft = hud.expectedWallKey === 'left' || hud.expectedWallKey === 'any';
      const expectRight = hud.expectedWallKey === 'right' || hud.expectedWallKey === 'any';
      this.leftKeyPill.classList.toggle('active', expectLeft);
      this.rightKeyPill.classList.toggle('active', expectRight);
      const isLightning = hud.wallBoost && hud.lightningLevel >= 0.4;
      const showCombo = hud.wallCombo > 1;
      this.wallComboBadge.classList.toggle('hidden', !showCombo);
      if (showCombo) {
        this.wallComboBadge.textContent =
          hud.wallBoost && hud.lightningLevel >= 0.4 ? `⚡x${hud.wallCombo}` : `x${hud.wallCombo}`;
        this.wallComboBadge.classList.toggle('boosted', hud.wallBoost && !isLightning);
        this.wallComboBadge.classList.toggle('lightning', isLightning);
      }
    }

    // ── PC 左下角地面键位轻动态高亮（非引导关） ──
    if (isPlaying && !hud.guide.active && !hud.onWall) {
      this.controlsHint.querySelector('[data-hint="jump"]')?.classList.toggle(
        'is-hot',
        hud.carryingFish || chasing,
      );
    }

    // ── 第一关实操引导指示层（伸出手指点击/滑动 + PC 立体高亮键帽） ──
    this.guideOverlay.update(hud.guide);

    // ── 普通过关鱼摊招牌数据刷新（第 1~9 关） ──
    if (hud.phase === 'levelclear' && !hud.hasEndingVideo) {
      const clearAria = L(`第 ${hud.level} 关过关啦！`, `Level ${hud.level} Clear!`);
      this.clearTitle.setAttribute('aria-label', clearAria);
      const clearSr = this.clearTitle.querySelector('[data-role="title-sr"]');
      if (clearSr) clearSr.textContent = clearAria;
      this.clearSubtitle.textContent = L(
        `第 ${hud.level} 关 · 仇恨已甩光！`,
        `Level ${hud.level} · Pursuit Escaped!`,
      );
      this.clearRecordTag.classList.toggle('hidden', !hud.isNewTimeRecord);
      this.clearFishVal.textContent = L(
        `${hud.levelFishEaten}/${hud.targetFish} 条`,
        `${hud.levelFishEaten}/${hud.targetFish}`,
      );
      this.clearTimeVal.textContent = formatClearTimeMs(hud.clearTimeMs);
      this.clearBestVal.textContent = formatClearTimeMs(hud.bestLevelTimeMs || hud.clearTimeMs);
      const totalFishBal = Math.max(hud.fishBalance, this.progressState.fishBalance);
      this.clearWalletVal.textContent = L(`${totalFishBal} 条`, `${totalFishBal}`);

      const nextCfg = getLevelConfig(Math.min(TOTAL_LEVELS, hud.level + 1));
      const nextCopy = getLocalizedLevelCopy(nextCfg.level, nextCfg);
      this.clearNextBox.innerHTML = `
        <span class="snr-tag">${L('✨ 下关已解锁', '✨ Next Unlocked')}</span>
        <strong>${nextCfg.icon} ${L(`第 ${nextCfg.level} 关 · ${nextCopy.name}`, `Lv.${nextCfg.level} · ${nextCopy.name}`)}</strong>
        <span class="snr-desc">${L(
          `🐟 ${nextCfg.targetFish} 条 · ⏱ ${nextCfg.timeLimitSec}秒 · ${nextCopy.featureTag}`,
          `🐟 ${nextCfg.targetFish} Fish · ⏱ ${nextCfg.timeLimitSec}s · ${nextCopy.featureTag}`,
        )}</span>
      `;
      this.clearNextBtnText.textContent = L(`进入第 ${nextCfg.level} 关`, `Next: Level ${nextCfg.level}`);
    }

    // ── 翻车 / 超时鱼摊招牌数据刷新 ──
    if (hud.phase === 'gameover') {
      const kind = hud.caughtKind;
      const isTimeout = kind === 'timeout' || (!kind && (hud.caughtReason || '').includes('时间到'));
      let shortReason: string;
      if (isTimeout) {
        shortReason = L('时间到啦，差一点就够鱼啦！', "Time's up! So close to the goal!");
      } else if (kind === 'pushed') {
        shortReason = L('被路人挤出画面啦！', 'Pushed off-screen by passersby!');
      } else if (kind === 'wrong_stall') {
        shortReason = L('误踩错摊，被商贩拦住啦！', 'Wrong stall! Caught by the vendor!');
      } else if (kind === 'wall_stun') {
        shortReason = L('墙头同侧连按眩晕，被拦截啦！', 'Wall stun! Caught by the vendor!');
      } else if (kind === 'wall_caught') {
        shortReason = L('逃得太慢，在墙头被赶上啦！', 'Too slow — caught on the wall!');
      } else if (kind === 'vendor') {
        shortReason = L('未及时上墙，被鱼摊商贩拦住啦！', 'Caught by the fish vendor! Leap on the wall!');
      } else {
        shortReason = hud.caughtReason || L('被追上来的商贩拦住了！', 'Caught by the chasing vendor!');
      }

      const overAria = isTimeout ? L('时间到啦！', "Time's Up!") : L('偷鱼翻车啦！', 'Busted!');
      this.overTitle.setAttribute('aria-label', overAria);
      const overSr = this.overTitle.querySelector('[data-role="title-sr"]');
      if (overSr) overSr.textContent = overAria;
      const enTitleText = isTimeout ? "TIME'S UP!" : 'BUSTED!';
      const enTitleSize = isTimeout ? '86' : '94';
      const overSvg = this.overTitle.querySelector('[data-role="overTitle-en-svg"]');
      if (overSvg) overSvg.setAttribute('aria-label', enTitleText);
      this.overTitle.querySelectorAll<SVGTextElement>('[data-role="overTitle-en-text"]').forEach((t) => {
        if (t.textContent !== enTitleText) {
          t.textContent = enTitleText;
          t.setAttribute('font-size', enTitleSize);
        }
      });

      this.overReason.textContent = shortReason;
      this.overFishVal.textContent = L(
        `${hud.levelFishEaten}/${hud.targetFish} 条`,
        `${hud.levelFishEaten}/${hud.targetFish}`,
      );
      const totalFishBal = Math.max(hud.fishBalance, this.progressState.fishBalance);
      this.overBalanceVal.textContent = L(`${totalFishBal} 条`, `${totalFishBal}`);
      this.overEscapedVal.textContent = L(`${hud.escapedCount} 次`, `${hud.escapedCount}`);
      this.overStageDistVal.textContent = L(
        `第${hud.level}关 · ${hud.distance}m`,
        `Lv.${hud.level} · ${hud.distance}m`,
      );
      this.overRestartBtnText.textContent = L(`重玩第 ${hud.level} 关`, `Retry Level ${hud.level}`);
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

    const layoutKey = `${hud.phase}|${chasing ? 1 : 0}|${hud.carryingFish ? 1 : 0}|${showWall ? 1 : 0}|${showTimer ? 1 : 0}|${hud.guide.active ? 1 : 0}|${this.catShop.isVisible() ? 1 : 0}|${this.leaderboard.isVisible() ? 1 : 0}|${this.endingVisible ? 1 : 0}`;
    if (layoutKey !== this.lastLayoutKey && this.lastViewportW > 0 && this.lastViewportH > 0) {
      this.lastLayoutKey = layoutKey;
      this.updateLayout(this.lastViewportW, this.lastViewportH);
    }
  }

  private renderFishGoalDots(eaten: number, target: number): void {
    const clampedTarget = Math.max(1, target);
    if (clampedTarget <= 6) {
      let html = '';
      for (let i = 0; i < clampedTarget; i++) {
        html += `<span class="fish-dot${i < eaten ? ' is-filled' : ''}">🐟</span>`;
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
    this.hudAggroCard.style.top = '';
    this.hudAggroCard.style.left = '';
    this.hudAggroCard.style.right = '';
    this.wallGuide.style.top = '';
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
      // 紧贴真实视口安全顶边：独立浏览器无宿主遮挡时直接置顶，Craft 宿主自动贴紧胶囊下方
      const topGapLogic = topBandBottomCss > 0 ? 8 : 16;
      const topTargetLogic = Math.ceil((topBandBottomCss - logical.offsetY) / scale) + topGapLogic;
      const minTopLogic = -Math.floor(logical.offsetY / scale) + 12;
      const statsTopLogic = Math.max(minTopLogic, topTargetLogic);

      // 竖屏顶部左右并排：左（鲜鱼进度） + 右（商贩仇恨）；倒计时空间充足时同排居中，大号移动端字体时紧贴下沿居中
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      this.hudAggroCard.style.top = `${statsTopLogic}px`;
      const statsHeightLogic = Math.max(92, this.hudStatsCard.offsetHeight || 100);
      const aggroHeightLogic = Math.max(82, this.hudAggroCard.offsetHeight || 96);
      let maxTopBottom = statsTopLogic + Math.max(statsHeightLogic, aggroHeightLogic);

      if (!this.hudTimerPill.classList.contains('hidden')) {
        const timerH = Math.max(50, this.hudTimerPill.offsetHeight || 56);
        const timerW = Math.max(150, this.hudTimerPill.offsetWidth || 180);
        const statsRight = (this.hudStatsCard.offsetLeft || 20) + (this.hudStatsCard.offsetWidth || 416);
        const aggroLeft = logical.logicW - 20 - (this.hudAggroCard.offsetWidth || 416);
        if (aggroLeft - statsRight >= timerW + 16) {
          const timerTop = statsTopLogic + Math.max(0, Math.round((Math.min(statsHeightLogic, aggroHeightLogic) - timerH) * 0.5));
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
      const topRightExclusions = exclusions.filter(
        (ex) => ex.y <= 4 && ex.x + ex.width >= viewportW - 4 && ex.width < viewportW * 0.6,
      );
      const fullTopExclusions = exclusions.filter(
        (ex) => ex.y <= 4 && ex.width >= viewportW * 0.6,
      );

      let statsTopLogic = 32;
      let statsLeftLogic = 32;
      for (const ex of fullTopExclusions) {
        statsTopLogic = Math.max(statsTopLogic, Math.ceil((ex.y + ex.height + 8 - logical.offsetY) / scale));
      }
      if (insets.left > 0) {
        statsLeftLogic = Math.max(statsLeftLogic, Math.ceil((insets.left + 8 - logical.offsetX) / scale));
      }
      this.hudStatsCard.style.top = `${statsTopLogic}px`;
      this.hudStatsCard.style.left = `${statsLeftLogic}px`;

      let statsCss = this.elementToContainerCss(this.hudStatsCard);
      for (const ex of topLeftExclusions) {
        if (rectsIntersect(statsCss, ex)) {
          const shiftRightCss = ex.x + ex.width + 10 - statsCss.x;
          statsLeftLogic += Math.ceil(shiftRightCss / scale);
          this.hudStatsCard.style.left = `${statsLeftLogic}px`;
          statsCss = this.elementToContainerCss(this.hudStatsCard);
        }
      }

      // 横屏中间计时器胶囊：贴齐顶部中间安全带
      this.hudTimerPill.style.top = `${statsTopLogic}px`;

      let aggroTopLogic = 32;
      let aggroRightLogic = 32;
      for (const ex of fullTopExclusions) {
        aggroTopLogic = Math.max(aggroTopLogic, Math.ceil((ex.y + ex.height + 8 - logical.offsetY) / scale));
      }
      if (insets.right > 0) {
        aggroRightLogic = Math.max(aggroRightLogic, Math.ceil((insets.right + 8 - logical.offsetX) / scale));
      }
      this.hudAggroCard.style.top = `${aggroTopLogic}px`;
      this.hudAggroCard.style.right = `${aggroRightLogic}px`;

      let aggroCss = this.elementToContainerCss(this.hudAggroCard);
      let aggroIntersectsRight = false;
      let rightExclusionBottomCss = 0;
      let rightExclusionLeftCss = viewportW;
      for (const ex of topRightExclusions) {
        if (rectsIntersect(aggroCss, ex)) {
          aggroIntersectsRight = true;
          rightExclusionBottomCss = Math.max(rightExclusionBottomCss, ex.y + ex.height);
          rightExclusionLeftCss = Math.min(rightExclusionLeftCss, ex.x);
        }
      }
      if (aggroIntersectsRight) {
        const candidateRightLogic = Math.ceil((viewportW - rightExclusionLeftCss + 10 - logical.offsetX) / scale);
        this.hudAggroCard.style.right = `${Math.max(aggroRightLogic, candidateRightLogic)}px`;
        aggroCss = this.elementToContainerCss(this.hudAggroCard);
        const timerCss = !this.hudTimerPill.classList.contains('hidden')
          ? this.elementToContainerCss(this.hudTimerPill)
          : null;
        if (
          rectsIntersect(statsCss, aggroCss) ||
          aggroCss.x < statsCss.x + statsCss.width + 12 ||
          (timerCss && rectsIntersect(timerCss, aggroCss))
        ) {
          this.hudAggroCard.style.right = `${aggroRightLogic}px`;
          aggroTopLogic = Math.max(
            aggroTopLogic,
            Math.ceil((rightExclusionBottomCss + 10 - logical.offsetY) / scale),
          );
          this.hudAggroCard.style.top = `${aggroTopLogic}px`;
        }
      }

      const statsBottom = statsTopLogic + Math.max(108, this.hudStatsCard.offsetHeight || 118);
      const aggroBottom = aggroTopLogic + Math.max(92, this.hudAggroCard.offsetHeight || 104);
      const timerBottom = !this.hudTimerPill.classList.contains('hidden')
        ? statsTopLogic + Math.max(58, this.hudTimerPill.offsetHeight || 64)
        : 0;
      hudBottomLogic = Math.max(statsBottom, aggroBottom, timerBottom);
    }

    // 3. 第一关引导胶囊、飘字吐司与末 10 秒冲刺大字紧跟顶部 HUD 下沿；PC 按键提示锚定左下角安全区
    const subHudTop = Math.max(isPortrait ? 252 : 164, hudBottomLogic + 14);
    this.guideOverlay.setBannerTop(subHudTop);
    this.guideOverlay.refreshLayout();

    const bottomHintLeftLogic = Math.max(32, Math.ceil((insets.left + 20 - logical.offsetX) / scale));
    const bottomHintBottomLogic = Math.max(36, Math.ceil((insets.bottom + 24 - logical.offsetY) / scale));
    this.wallGuide.style.left = `${bottomHintLeftLogic}px`;
    this.wallGuide.style.bottom = `${bottomHintBottomLogic}px`;
    this.wallGuide.style.top = 'auto';
    this.controlsHint.style.left = `${bottomHintLeftLogic}px`;
    this.controlsHint.style.bottom = `${bottomHintBottomLogic}px`;

    this.toastEl.style.top = `${subHudTop}px`;
    this.finalTenLayer.style.top = `${Math.max(isPortrait ? 380 : 210, subHudTop + 10)}px`;

    // 4. 活封面、猫舍与全部模态弹窗统一 0px 精准居中 + 安全区对称避让
    this.applyTitleStagePadding(viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyShopStagePadding(viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.clearModal, this.clearCard, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.endingModal, this.endingCard, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.overModal, this.overCard, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.leaderboard.root, this.leaderboard.card, viewportW, viewportH, exclusions, insets, isPortrait);
    this.applyModalSafePadding(this.contextLostModal, this.contextLostCard, viewportW, viewportH, exclusions, insets, isPortrait);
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

      if (topLeftExclusions.length > 0) {
        const fishW = this.homeFishBadge.offsetWidth || 300;
        const fishH = this.homeFishBadge.offsetHeight || 132;
        const origFishCss = logicalRectToCss(
          { x: padLeft, y: padTop, width: fishW, height: fishH },
          logical,
        );
        let shiftRightCss = 0;
        let maxLeftBottomCss = 0;
        for (const ex of topLeftExclusions) {
          if (rectsIntersect(origFishCss, ex)) {
            shiftRightCss = Math.max(shiftRightCss, ex.x + ex.width + 12 - origFishCss.x);
            maxLeftBottomCss = Math.max(maxLeftBottomCss, ex.y + ex.height);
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
    for (const ex of exclusions) {
      if (ex.y <= 4) {
        topClearCss = Math.max(topClearCss, ex.y + ex.height);
      }
    }
    const padTop = Math.max(isPortrait ? 42 : 24, Math.ceil((topClearCss + 10 - logical.offsetY) / scale));
    const padBottom = Math.max(isPortrait ? 38 : 26, Math.ceil((insets.bottom + 16 - logical.offsetY) / scale));
    const padLeft = Math.max(26, Math.ceil((insets.left + 12 - logical.offsetX) / scale));
    const padRight = Math.max(26, Math.ceil((insets.right + 12 - logical.offsetX) / scale));
    this.catShop.root.style.paddingTop = `${padTop}px`;
    this.catShop.root.style.paddingBottom = `${padBottom}px`;
    this.catShop.root.style.paddingLeft = `${padLeft}px`;
    this.catShop.root.style.paddingRight = `${padRight}px`;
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
      const centeredTopCss = logical.offsetY + ((logical.logicH - cardHLogic) / 2) * scale;
      const centeredLeftCss = logical.offsetX + ((logical.logicW - cardWLogic) / 2) * scale;
      const centeredRect: ExclusionRect = {
        x: centeredLeftCss,
        y: centeredTopCss,
        width: cardWLogic * scale,
        height: cardHLogic * scale,
      };
      for (const ex of exclusions) {
        if (ex.y <= 4 && rectsIntersect(centeredRect, ex)) {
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
    const padTop = canKeepSymmetricV ? symPadV : needTop;
    const padBottom = canKeepSymmetricV ? symPadV : needBottom;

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
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `cat-toast tone-${toast.tone}`;
    this.replayAnimation(this.toastEl, 'is-in');
    if (this.toastHideTimer !== null) window.clearTimeout(this.toastHideTimer);
    if (this.toastOutTimer !== null) window.clearTimeout(this.toastOutTimer);
    this.toastOutTimer = null;
    this.toastHideTimer = window.setTimeout(() => {
      this.toastHideTimer = null;
      this.toastEl.classList.remove('is-in');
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
      }
    }

    if (prev === 'gameover' || prev === 'levelclear' || next === 'playing') {
      this.lastFishEaten = 0;
      this.lastCombo = 0;
    }
  }

  private replayAnimation(el: HTMLElement, cls: string): void {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onMenuKeyDown);
    if (this.toastHideTimer !== null) {
      window.clearTimeout(this.toastHideTimer);
      this.toastHideTimer = null;
    }
    if (this.toastOutTimer !== null) window.clearTimeout(this.toastOutTimer);
    if (this.overRevealTimer !== null) window.clearTimeout(this.overRevealTimer);
    if (this.titleLeaveTimer !== null) window.clearTimeout(this.titleLeaveTimer);
    this.endingVideo.pause();
    this.dangerFx.remove();
    this.speedFx.remove();
    this.hudBar.remove();
    this.startCountdownLayer.remove();
    this.finalTenLayer.remove();
    this.wallGuide.remove();
    this.controlsHint.remove();
    this.guideOverlay.dispose();
    this.toastEl.remove();
    this.titleModal.remove();
    this.levelCarousel.dispose();
    this.catShop.dispose();
    this.leaderboard.dispose();
    this.clearModal.remove();
    this.endingModal.remove();
    this.overModal.remove();
    this.contextLostModal.remove();
  }
}
