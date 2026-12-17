import * as THREE from 'three';
import gameConfig from '../configs/game.json';
import './style.css';
import './ui/home-rank-3d.css';
import './ui/hud-v2.css';
import { createPlatformBridge } from './platform-bridge';
import { getLocale, initI18n, L, subscribeLocale } from './i18n';
import { initUiStage } from './display/ui-stage';
import { createSafeAreaManager } from './display/safe-area';
import { RenderQuality, ShadowRefreshClock } from './display/render-quality';
import { getInputPlatform } from './input/input-platform';
import { createInputLayer } from './input/input-layer';
import { DEFAULT_CAT_ID, isCatId, type CatId } from './cats';
import type { AchievementId } from './achievements';
import type { BossAttackKind } from './stage-mechanics';
import type { RoguelikeCardId } from './roguelike-cards';
import { PlayerProgression } from './progression';
import { GameLeaderboardService } from './leaderboard-service';
import { RewardedAdController } from './ad-rewards';
import { CatGoingOutGame, type TitleCatIdleStyle } from './game';
import { clearAudioByteCaches, GameAudio, preloadPrimaryMusicBytes } from './audio';
import { createWarmSkyEnvironment, createWarmSkyEnvironmentAsync } from './env-lighting';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { preloadChalkMuralImages } from './chalk-murals';
import {
  clearCatGlbPrototypeCache,
  ensureCatGlbReady,
  isCatGlbReady,
  preloadCatGlb,
} from './yuzi-glb';
import {
  clearVendorGlbPrototypeCache,
  ensureVendorGlbsReady,
  getRequiredVendorIdsForRun,
  isVendorGlbReady,
  preloadCoreVendorGlbs,
  preloadRemainingVendorGlbs,
  type VendorGlbId,
} from './vendor-glb';
import { CAT_SHOP_ENABLED, GameUiController } from './ui';
import { HOME_BOOT_IMAGES } from './ui/home-art';
import { hudIconHtml } from './ui/hud-art';
import {
  disposePreloadedImages,
  preloadGameVisualAssets,
  preloadIdleUiAssets,
  preloadSecondaryUiAssets,
  setBackgroundPreloadPaused,
  waitIfBackgroundPreloadPaused,
} from './ui/asset-preloader';
import { failLoadingScreen, finishLoadingScreen, getLoadingState, setLoadingStage } from './loading';
import patrolPush from './assets/video/patrol-push.mp4?url';
import patrolDrop from './assets/video/patrol-drop.mp4?url';
import patrolStun from './assets/video/patrol-stun.mp4?url';
import patrolEnd from './assets/video/patrol-end.mp4?url';
import wallElectric from './assets/video/wall-electric.mp4?url';
import type { GameConfig, GameProbeSnapshot } from './types';

// 必须在任何 markReady() 之前初始化平台桥接服务与自动双语引擎（绝不 await 阻塞首帧）
const platformBridge = createPlatformBridge();
initI18n(platformBridge.defaultLocale ?? 'en', {
  preferFallback: Boolean(platformBridge.preferHostedEnglishFallback),
});
setLoadingStage(32, 'module-ready', L('正在铺设暖阳街巷…', 'Setting up the sunny alley…'));
void platformBridge.init();

const progression = new PlayerProgression(platformBridge);
const leaderboardService = new GameLeaderboardService(platformBridge);
const rewardedAds = new RewardedAdController(platformBridge, progression);

declare global {
  interface Window {
    __GAME_PROBE__?: {
      snapshot(): GameProbeSnapshot;
      setDebugMouthOpen?(value: number | null): void;
      triggerMeow?(): void;
      triggerLevelClear?(
        level?: number,
        opts?: { fishLostCount?: number; timeRemainingSec?: number; clearTimeMs?: number },
      ): void;
      stepFrame?(dtSec?: number): void;
      setLoopPaused?(paused: boolean): void;
      setTitleIdlePreview?(opts: {
        catId?: CatId;
        style?: TitleCatIdleStyle;
        freezeCamera?: boolean;
        pauseLoop?: boolean;
        hideUi?: boolean;
      }): Promise<boolean>;
      inspectCatPose?(catId: CatId, angle: 'front' | 'side' | 'back' | 'wall'): Promise<boolean>;
      startStageLevel?(level: number, opts?: { withBossIntro?: boolean }): void;
      bankBossFish?(count?: number): void;
      ensureVendorsReady?(): Promise<void>;
      startEndless?(): void;
      advanceEndlessTime?(elapsedSec: number): void;
      forceBossSpawn?(): void;
      forceBossSkill?(kind: BossAttackKind): boolean;
      hitBoss?(hits?: number): void;
      forceNetCast?(): boolean;
      triggerCatnipFrenzy?(durationSec?: number): void;
      openDebugRoguelikeDraft?(cardIds?: RoguelikeCardId[]): void;
      testElectricWallDash?(side?: 'left' | 'right'): void;
      getChalkMuralStatus?(): ReturnType<CatGoingOutGame['getChalkMuralReadiness']>;
      getShadowReadiness?(): ReturnType<CatGoingOutGame['getShadowAndVisibilityReadiness']>;
      sampleAudioBusTelemetry?(): ReturnType<CatGoingOutGame['sampleAudioBusTelemetry']>;
      playTestSfxBurst?(): void;
    };
  }
}

const container = document.querySelector<HTMLDivElement>('#game')!;
const canvas = document.createElement('canvas');
container.append(canvas);

// UI 层与输入虚拟控件必须在 connectPreview 之前初始化，确保截图与触点层级完整。
const uiStage = initUiStage(container);
const platform = getInputPlatform();
const hostOverlayParam = new URLSearchParams(window.location.search).get('hostOverlay');
const safeArea = createSafeAreaManager(container, platform, {
  hostOverlayFallback:
    hostOverlayParam === '1'
      ? true
      : hostOverlayParam === '0'
        ? false
        : false,
});
const input = createInputLayer({
  container,
  ui: uiStage,
  canvas,
  getExclusions: () => safeArea.getExclusions(),
  getDeviceInsets: () => safeArea.getDeviceInsets(),
});

function syncMobileActionLabels(): void {
  input.setActionBadge('hopTable', hudIconHtml('fish', 'touch-btn-svg'));
  input.setActionBadge('jumpWall', hudIconHtml('wall', 'touch-btn-svg'));
  input.setActionLabel('hopTable', L('跳摊', 'Hop'));
  input.setActionLabel('jumpWall', L('跳墙', 'Wall'));
  input.setActionLabel('dropWall', '↓');
  input.setActionLabel('wallLeft', '←');
  input.setActionLabel('wallUp', '↑');
  input.setActionLabel('wallRight', '→');
}
syncMobileActionLabels();

const preview = platformBridge.connectPreview(canvas, {
  uiRoot: '#ui-root',
  renderForCapture: () => {
    if (!isContextLost) {
      renderer.render(scene, camera);
    }
  },
});

let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  failLoadingScreen(
    L(
      '图形渲染器初始化失败，请确认浏览器已开启 WebGL 后重试。',
      'WebGL renderer failed to initialize. Please enable WebGL and reload.',
    ),
  );
  throw err;
}
// 查询每个新程序的驱动诊断日志会强制 GPU 同步；开发时保留完整着色器报错。
renderer.debug.checkShaderErrors = import.meta.env.DEV;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
// three r185 起 PCFSoftShadowMap 已弃用并自动回退为 PCFShadowMap，显式使用以消除控制台警告（画面一致）
renderer.shadowMap.type = THREE.PCFShadowMap;
const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());

const allowDevHooks = import.meta.env.DEV;
const searchParams = new URLSearchParams(window.location.search);
const coverShotParam = allowDevHooks ? searchParams.get('coverShot') : null;
const coverMode: 'wide' | 'square' | 'auntie' | 'auntieTop' =
  coverShotParam === 'square' || coverShotParam === 'auntie' || coverShotParam === 'auntieTop'
    ? coverShotParam
    : 'wide';
const catPreviewParam = allowDevHooks ? searchParams.get('catPreview') : null;
const catAngleParam = allowDevHooks ? searchParams.get('angle') : null;
const headlessShotMode = allowDevHooks && Boolean(coverShotParam || (catPreviewParam && isCatId(catPreviewParam)));
function isLocalStorageAvailable(): boolean {
  try {
    const key = '__fishy_cat_ls_test__';
    window.localStorage.setItem(key, '1');
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

type GlbBootCatId = CatId;
const resolveGlbCatId = (id: string | null | undefined): GlbBootCatId =>
  isCatId(id) ? id : DEFAULT_CAT_ID;
const bootCatId: GlbBootCatId =
  catPreviewParam && isCatId(catPreviewParam)
    ? resolveGlbCatId(catPreviewParam)
    : resolveGlbCatId(CAT_SHOP_ENABLED ? progression.getState().selectedCat : DEFAULT_CAT_ID);
// 首屏仅按需加载当前出战/预览猫咪模型，其余商店猫咪等进入猫舍或选用时按需下载。
const bootCatGlbPromise = preloadCatGlb(bootCatId, maxAnisotropy);
// 首页可见的卖鱼商贩和扫把属于关键资源；其余四位等封面显示后逐个加载。
const coreVendorGlbPromise = preloadCoreVendorGlbs(maxAnisotropy);
// 主旋律背景音乐同步率先发起预下载（带软超时与自动重试，避免与后台重资源抢带宽导致偶发静音）
const bootMusicPromise = preloadPrimaryMusicBytes();
// 从页面 0% 启动期起即创建全局唯一的音频引擎，确保玩家在加载条期间的首次点击就能捕获 User Activation 解锁硬件
const bootAudio = new GameAudio();
// 外墙粉笔画与首页可见图集同步在启动极早期并发预取解码，抢回冷启带宽窗口
void preloadChalkMuralImages();
const earlyBootImageHolders: HTMLImageElement[] = [];
if (typeof Image !== 'undefined' && !headlessShotMode) {
  for (const url of HOME_BOOT_IMAGES) {
    if (!url || url.startsWith('data:')) continue;
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    earlyBootImageHolders.push(img);
  }
}
setLoadingStage(38, 'webgl-ready', L('正在铺开暖阳晴空…', 'Preparing sunny sky…'));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.25, 220);

let viewportW = Math.max(1, container.clientWidth);
let viewportH = Math.max(1, container.clientHeight);
// 高刷与游玩稳帧渲染质量控制器：若识别软件渲染器首帧即走保守画质避免后续重创 shadow.map
const renderQuality = new RenderQuality();
try {
  const glCtx = renderer.getContext();
  const dbgExt = glCtx.getExtension('WEBGL_debug_renderer_info');
  const glVendorStr = String(
    dbgExt ? glCtx.getParameter(dbgExt.UNMASKED_RENDERER_WEBGL) : glCtx.getParameter(glCtx.RENDERER),
  );
  if (/swiftshader|llvmpipe|software/i.test(glVendorStr)) {
    renderQuality.startConservative();
  }
} catch {
  /* ignore */
}
const shadowClock = new ShadowRefreshClock();
let lastPhase = '';
let currentDpr = 1;
let isPageHidden = document.hidden;
let isHostPaused = false;
let isUserPaused = false;
let isRuleDemoPaused = false;
let isContextLost = false;
let rafId = 0;
let lastTs = performance.now();

let isDisposed = false;
let warmSkyEnvTexture: THREE.Texture | null = null;
let bootTextures: ProceduralTextureSet | null = null;
let game: CatGoingOutGame | null = null;
let uiController: GameUiController | null = null;
let bootPreloadTimer = 0;
let readyFallbackTimer = 0;
let idleUiPreloadTimer = 0;
let idleSkyEnvTimer = 0;
let unsubProgress: (() => void) | null = null;
let unsubPlatformReport: (() => void) | null = null;
let unsubPlayerChange: (() => void) | undefined;
let unsubAuthState: (() => void) | undefined;
let unsubAdSupport: (() => void) | undefined;
let unsubHostMute: (() => void) | undefined;
let unsubHostPause: (() => void) | undefined;
let unsubLocale: (() => void) | null = null;
let assetPreload: { ready: Promise<void>; dispose: () => void } | null = null;
let busyPlaying = false;
let ruleVideoPreloadPaused = false;
const syncBackgroundPreloadPause = (): void => {
  const paused = ruleVideoPreloadPaused || busyPlaying || lastPhase === 'playing';
  setBackgroundPreloadPaused(paused);
};
let vendorUpgradePending = false;
let lastVendorUpgrade = -Infinity;
let backgroundVendorsPending = false;
let heavyPreloadTimer = 0;
let finaleWarmRequested = false;
let sceneShaderWarmInFlight = false;
let combatShadersWarmed = false;
let settledModalFreezeAt = 0;
let settledModalFrozen = false;

function resetSettledModalFreeze(): void {
  settledModalFreezeAt = 0;
  settledModalFrozen = false;
}

const yieldForLoadingPaint = (): Promise<void> =>
  headlessShotMode
    ? Promise.resolve()
    : new Promise((resolve) => {
        let done = false;
        let rafHandle = 0;
        let timer = 0;
        const finish = (): void => {
          if (done) return;
          done = true;
          if (rafHandle) cancelAnimationFrame(rafHandle);
          if (timer) window.clearTimeout(timer);
          resolve();
        };
        timer = window.setTimeout(finish, 80);
        rafHandle = window.requestAnimationFrame(() => {
          window.setTimeout(finish, 0);
        });
      });

const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  fallbackValue: T,
): Promise<T> =>
  new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallbackValue);
    }, timeoutMs);
    promise
      .then((val) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(val);
      })
      .catch(() => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(fallbackValue);
      });
  });

const scheduleIdleSecondaryPreloads = (): void => {
  if (isDisposed || headlessShotMode) return;
  if (idleUiPreloadTimer) return;
  // 揭幕稳定 3.5s 后、且仅在非激战主页态再后台温和激活次级弹窗与猫舍资源，让冷启首屏请求与带宽让路给首绘
  idleUiPreloadTimer = window.setTimeout(() => {
    idleUiPreloadTimer = 0;
    if (isDisposed) return;
    if (busyPlaying || (lastPhase !== '' && lastPhase !== 'title')) {
      scheduleIdleSecondaryPreloads();
      return;
    }
    game?.warmSecondaryAudio();
    void uiController?.preloadSecondaryPanels();
    void preloadSecondaryUiAssets(uiStage.root).then(() => {
      if (isDisposed || busyPlaying || (lastPhase !== '' && lastPhase !== 'title')) return;
      void preloadIdleUiAssets().then(() => {
        if (!isDisposed && !busyPlaying && (lastPhase === '' || lastPhase === 'title')) {
          void import('./ui/cat-shop').then(({ preloadCatShopAssets }) => {
            const catShopRoot = uiStage.root.querySelector<HTMLElement>('.shop-stage') ?? undefined;
            void preloadCatShopAssets(catShopRoot);
          });
        }
      });
    });
  }, 3500);
};

// 关卡前规则演示视频全部采用 faststart MP4 原生流式播放，按需加载并在关闭后释放解码器。

// 新规则先播放预录二维演示：进关前仅首次自动弹出，看过/关闭后记忆；局内点击右上角问号可随时暂停回看。
const SEEN_RULE_DEMOS_STORAGE_KEY = 'fishy_hajimi_seen_rule_demos_v1';

interface RuleDemoSpec {
  key: string;
  video: string;
  title: string;
  text: string;
}

function loadSeenRuleDemos(): Set<string> {
  const seen = new Set<string>();
  try {
    const raw = window.localStorage.getItem(SEEN_RULE_DEMOS_STORAGE_KEY);
    if (!raw) return seen;
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (typeof item === 'string' && item) seen.add(item);
      }
    }
  } catch {
    /* 无痕模式或受限环境忽略本地读取错误 */
  }
  return seen;
}

const seenRuleDemos = loadSeenRuleDemos();

function markRuleDemoSeen(key: string): void {
  if (!key || seenRuleDemos.has(key)) return;
  seenRuleDemos.add(key);
  try {
    window.localStorage.setItem(SEEN_RULE_DEMOS_STORAGE_KEY, JSON.stringify([...seenRuleDemos]));
  } catch {
    /* 无痕模式或受限环境忽略本地写入错误 */
  }
}

function getRuleDemoSpec(level: number, matchStageRange = false): RuleDemoSpec | null {
  if (level === 0) {
    return {
      key: 'endless',
      video: patrolEnd,
      title: L('无限模式注意', 'Endless mode'),
      text: L('无限模式：碰到挑担阿姨，本局立即结束。', 'Endless: a collision ends the run.'),
    };
  }
  if (matchStageRange && level === 1) {
    return {
      key: 'lv1',
      video: wallElectric,
      title: L('小心通电围墙', 'Watch the electrified wall'),
      text: L('从围墙下来后该侧栏杆会通蓝电，去另一边上墙才能断电！', 'Dropping from a wall electrifies it. Climb the opposite wall to discharge it!'),
    };
  }
  if (matchStageRange ? level >= 2 && level <= 3 : level === 2) {
    return {
      key: 'lv2',
      video: patrolPush,
      title: L('小心挑担阿姨', 'Watch the peddler'),
      text: L('第 2—3 关：碰到会被往后推，左右绕开或上墙。', 'Stages 2–3: she pushes you back. Dodge or climb.'),
    };
  }
  if (matchStageRange ? level >= 4 && level <= 6 : level === 4) {
    return {
      key: 'lv4',
      video: patrolDrop,
      title: L('挑担阿姨升级了', 'A new peddler hazard'),
      text: L('第 4—6 关：碰到会掉落嘴里最后一件鱼或面包。', 'Stages 4–6: a collision drops your last fish or bread.'),
    };
  }
  if (matchStageRange ? level >= 7 && level <= 9 : level === 7) {
    return {
      key: 'lv7',
      video: patrolStun,
      title: L('碰撞会眩晕', 'Collisions now stun'),
      text: L('第 7—9 关：碰到会掉落最后一件货，还会眩晕。', 'Stages 7–9: a collision drops your last item and stuns you.'),
    };
  }
  return null;
}

let patrolDemoOpen = false;
let dismissActivePatrolDemo: (() => void) | null = null;
const patrolDemoClosedWaiters: Array<() => void> = [];

function waitUntilPatrolDemoClosed(): Promise<void> {
  if (!patrolDemoOpen || isDisposed) return Promise.resolve();
  return new Promise((resolve) => {
    patrolDemoClosedWaiters.push(resolve);
  });
}

function flushPatrolDemoClosedWaiters(): void {
  if (patrolDemoClosedWaiters.length === 0) return;
  const waiters = patrolDemoClosedWaiters.splice(0, patrolDemoClosedWaiters.length);
  for (const notify of waiters) {
    notify();
  }
}

function openPatrolDemoModal(
  spec: RuleDemoSpec,
  mode: 'pre-start' | 'manual-review',
  onDone: () => void,
): void {
  if (patrolDemoOpen) return;
  patrolDemoOpen = true;
  ruleVideoPreloadPaused = true;
  syncBackgroundPreloadPause();
  const overlay = document.createElement('div');
  overlay.className = 'patrol-demo';
  overlay.dataset.qa = 'patrol-demo';
  overlay.dataset.mode = mode === 'manual-review' ? 'review' : 'pre-start';
  overlay.innerHTML = `
    <div class="patrol-demo-card" role="dialog" aria-modal="true" aria-labelledby="patrol-demo-title">
      <div class="patrol-demo-title" id="patrol-demo-title"></div>
      <div class="patrol-demo-media" data-role="patrol-demo-media">
        <video muted playsinline webkit-playsinline="true" preload="auto"></video>
        <button type="button" class="patrol-demo-manual-play hidden" data-qa="patrol-demo-play" aria-label="播放演示">▶</button>
        <div class="patrol-demo-loading" data-role="patrol-demo-loading" aria-live="polite">
          <span class="patrol-demo-spinner" aria-hidden="true"></span>
          <span class="patrol-demo-loading-text"></span>
        </div>
      </div>
      <p></p>
      <button type="button" data-qa="close-patrol-demo"></button>
    </div>
  `;
  const mediaWrap = overlay.querySelector<HTMLDivElement>('[data-role="patrol-demo-media"]')!;
  const manualPlayBtn = overlay.querySelector<HTMLButtonElement>('[data-qa="patrol-demo-play"]')!;
  manualPlayBtn.setAttribute('aria-label', L('播放演示动画', 'Play demo video'));
  const prefersReducedMotion =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
    Boolean(uiController?.getSettings().reduceFlashing);
  const loadingText = overlay.querySelector<HTMLSpanElement>('.patrol-demo-loading-text')!;
  const video = overlay.querySelector('video')!;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = prefersReducedMotion ? 'metadata' : 'auto';
  video.loop = mode === 'manual-review';
  const close = overlay.querySelector<HTMLButtonElement>('[data-qa="close-patrol-demo"]')!;
  overlay.querySelector('.patrol-demo-title')!.textContent = spec.title;
  loadingText.textContent = L('正在加载演示画面…', 'Loading preview…');
  overlay.querySelector('p')!.textContent = spec.text;
  close.textContent = mode === 'manual-review'
    ? L('知道了，继续', 'Got it, resume')
    : L('知道了，开始', 'Got it, start');

  const mediaAbort = new AbortController();
  const setMediaLoading = (loading: boolean): void => {
    mediaWrap.classList.toggle('is-loading', loading);
    if (loading) mediaWrap.classList.remove('is-failed');
  };
  let finished = false;
  let hasShownFrame = false;
  let loadingDelayTimer = 0;
  let retryTimer = 0;
  let retryCount = 0;
  const onKey = (event: KeyboardEvent) => {
    event.stopImmediatePropagation();
    if (event.key === 'Tab') {
      event.preventDefault();
      close.focus();
      return;
    }
    if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      finish();
    }
  };
  const onGamepadNav = (event: Event) => {
    const action = (event as CustomEvent<{ action?: string }>).detail?.action;
    if (action === 'confirm' || action === 'back') {
      event.stopImmediatePropagation();
      finish();
    }
  };
  const clearTimers = () => {
    if (loadingDelayTimer) {
      window.clearTimeout(loadingDelayTimer);
      loadingDelayTimer = 0;
    }
    if (retryTimer) {
      window.clearTimeout(retryTimer);
      retryTimer = 0;
    }
  };
  const cleanupOverlay = () => {
    clearTimers();
    mediaAbort.abort();
    video.pause();
    video.removeAttribute('src');
    video.load();
    close.blur();
    if (document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('fishycat-gamepad-nav', onGamepadNav, true);
    overlay.remove();
    patrolDemoOpen = false;
    ruleVideoPreloadPaused = false;
    syncBackgroundPreloadPause();
    if (dismissActivePatrolDemo === forceDismiss) {
      dismissActivePatrolDemo = null;
    }
    flushPatrolDemoClosedWaiters();
  };
  const forceDismiss = () => {
    if (finished) return;
    finished = true;
    cleanupOverlay();
    if (mode === 'manual-review') {
      isRuleDemoPaused = false;
    }
  };
  dismissActivePatrolDemo = forceDismiss;

  const finish = () => {
    if (finished) return;
    finished = true;
    markRuleDemoSeen(spec.key);
    cleanupOverlay();
    onDone();
  };
  const markVideoReady = () => {
    if (finished) return;
    hasShownFrame = true;
    clearTimers();
    mediaWrap.classList.remove('is-loading', 'is-failed');
  };
  const showMediaFallback = () => {
    if (finished || hasShownFrame) return;
    clearTimers();
    mediaWrap.classList.remove('is-loading');
    mediaWrap.classList.add('is-failed');
    loadingText.textContent = L('演示画面暂未加载，请看下方说明后开始', 'Preview unavailable — read the tip below');
  };

  close.addEventListener('click', finish);
  manualPlayBtn.addEventListener('click', () => {
    manualPlayBtn.classList.add('hidden');
    void video.play().catch(() => {});
  });
  video.addEventListener('loadedmetadata', () => {
    if (prefersReducedMotion) markVideoReady();
  }, { signal: mediaAbort.signal });
  video.addEventListener('loadeddata', markVideoReady, { signal: mediaAbort.signal });
  video.addEventListener('canplay', markVideoReady, { signal: mediaAbort.signal });
  video.addEventListener('playing', () => {
    manualPlayBtn.classList.add('hidden');
    markVideoReady();
  }, { signal: mediaAbort.signal });
  video.addEventListener('timeupdate', () => {
    if (video.currentTime > 0 || video.readyState >= 2) markVideoReady();
  }, { signal: mediaAbort.signal });
  if (mode === 'pre-start') {
    video.addEventListener('ended', finish, { once: true, signal: mediaAbort.signal });
  }
  video.addEventListener('error', () => {
    if (finished || hasShownFrame) return;
    if (retryCount < 1) {
      retryCount += 1;
      clearTimers();
      setMediaLoading(true);
      retryTimer = window.setTimeout(() => {
        retryTimer = 0;
        startVideoLoad(true);
      }, 600);
      return;
    }
    showMediaFallback();
  }, { signal: mediaAbort.signal });
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('fishycat-gamepad-nav', onGamepadNav, true);
  uiStage.layer('modal').append(overlay);

  const startVideoLoad = (isRetry: boolean): void => {
    if (finished) return;
    clearTimers();
    if (!hasShownFrame && !prefersReducedMotion) {
      if (isRetry) {
        setMediaLoading(true);
      } else {
        // 首次打开命中缓存时 0 闪烁；若 120ms 后仍未出帧再温和显示转圈
        loadingDelayTimer = window.setTimeout(() => {
          loadingDelayTimer = 0;
          if (!finished && !hasShownFrame && video.readyState < 2) {
            setMediaLoading(true);
          }
        }, 120);
      }
    }
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = prefersReducedMotion ? 'metadata' : 'auto';
    video.loop = mode === 'manual-review';
    const url = isRetry
      ? `${spec.video}${spec.video.includes('?') ? '&' : '?'}_vretry=1`
      : spec.video;
    video.src = url;
    if (prefersReducedMotion) {
      manualPlayBtn.classList.remove('hidden');
      markVideoReady();
    } else {
      manualPlayBtn.classList.add('hidden');
      void video.play().catch(() => {
        if (!finished && video.readyState >= 2) {
          markVideoReady();
        }
      });
    }
  };
  startVideoLoad(false);
  close.focus();
}

function openRuleDemoFromHud(): void {
  if (patrolDemoOpen || !game || isUserPaused) return;
  const snap = game.getProbeSnapshot(viewportW, viewportH, currentDpr).game;
  if (snap.phase !== 'playing') return;
  const demoLevel = snap.mode === 'endless' ? 0 : snap.level;
  const spec = getRuleDemoSpec(demoLevel, true);
  if (!spec) return;
  isRuleDemoPaused = true;
  game.setUserPaused(true);
  openPatrolDemoModal(spec, 'manual-review', () => {
    isRuleDemoPaused = false;
    lastTs = performance.now();
    renderQuality.restartWarmup();
    if (!isPageHidden && !isHostPaused && !isUserPaused && !isContextLost) {
      game?.setUserPaused(false);
      applyViewSize();
    }
  });
}

const SHADER_WARM_TIMEOUT = Symbol('shader-warm-timeout');

/**
 * 在限定超时内异步预热战斗着色器，仅当在未超时且上下文未丢失状态下真实完成时标记已预热。
 */
async function warmCombatShadersWithTimeout(targetGame: CatGoingOutGame, timeoutMs: number): Promise<void> {
  if (combatShadersWarmed || isContextLost || isDisposed) return;
  const res = await withTimeout<boolean | typeof SHADER_WARM_TIMEOUT>(
    targetGame.warmAllCombatShaders(renderer).then(() => true),
    timeoutMs,
    SHADER_WARM_TIMEOUT,
  );
  if (res !== SHADER_WARM_TIMEOUT && !isContextLost && !isDisposed) {
    combatShadersWarmed = true;
  }
}

// 提前异步编译已挂载到场景中的商贩与集市新材质着色器，消除首局首次入镜同步卡顿。
function warmSceneShadersIdle(): void {
  if (sceneShaderWarmInFlight || isDisposed || isContextLost || busyPlaying || lastPhase !== 'title') return;
  sceneShaderWarmInFlight = true;
  const runWarm = async () => {
    try {
      if (isDisposed || isContextLost || busyPlaying || lastPhase !== 'title') return;
      if (game) {
        await warmCombatShadersWithTimeout(game, 1500);
      } else {
        await withTimeout(renderer.compileAsync(scene, camera).catch(() => {}), 1500, undefined);
      }
    } finally {
      sceneShaderWarmInFlight = false;
    }
  };
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => { void runWarm(); }, { timeout: 500 });
  } else {
    window.setTimeout(() => { void runWarm(); }, 0);
  }
}

function scheduleIdleSkyEnvironment(): void {
  if (isDisposed || headlessShotMode || warmSkyEnvTexture || idleSkyEnvTimer) return;
  idleSkyEnvTimer = window.setTimeout(() => {
    idleSkyEnvTimer = 0;
    if (isDisposed || headlessShotMode || warmSkyEnvTexture || isContextLost) return;
    if (busyPlaying || (lastPhase !== '' && lastPhase !== 'title')) {
      scheduleIdleSkyEnvironment();
      return;
    }
    void createWarmSkyEnvironmentAsync(renderer)
      .then((envTex) => {
        if (isDisposed || !envTex) {
          envTex?.dispose();
          return;
        }
        warmSkyEnvTexture = envTex;
        game?.applySkyEnvironment(envTex, 0.42);
      })
      .catch(() => {});
  }, 900);
}

// 只预热猫洞自己的材质，不渲染隐藏的门，也不为整条街编译第二套光照程序。
function warmFinaleDoor(door: THREE.Group): void {
  if (finaleWarmRequested) return;
  finaleWarmRequested = true;
  const warm = () => {
    if (isDisposed || isContextLost) return;
    void renderer.compileAsync(door, camera, scene).catch(() => { finaleWarmRequested = false; });
  };
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warm, { timeout: 350 });
  else window.setTimeout(warm, 0);
}

let appliedW = 0;
let appliedH = 0;
function applyRendererResolution(): void {
  const dpr = renderQuality.compute(viewportW, viewportH, window.devicePixelRatio || 1);
  if (appliedW === viewportW && appliedH === viewportH && Math.abs(currentDpr - dpr) < 1e-4) return;
  if (appliedW !== viewportW || appliedH !== viewportH) {
    canvas.style.width = `${viewportW}px`;
    canvas.style.height = `${viewportH}px`;
  }
  appliedW = viewportW;
  appliedH = viewportH;
  currentDpr = dpr;
  // setPixelRatio 内部也会 setSize；合并为一次，避免旋转/恢复/重复 resize 时清空同一个高清缓冲。
  renderer.setDrawingBufferSize(viewportW, viewportH, dpr);
}

function renderMainScene(): void {
  if (isContextLost) return;
  renderer.render(scene, camera);
}

function applyViewSize(): void {
  const vw = container.clientWidth;
  const vh = container.clientHeight;
  if (!(vw > 0) || !(vh > 0)) return;
  viewportW = vw;
  viewportH = vh;
  applyRendererResolution();
  camera.aspect = vw / vh;
  camera.updateProjectionMatrix();

  uiStage.apply(vw, vh);
  safeArea.update(vw, vh);
  const stageLogical = uiStage.logical;
  const stageScale = Math.max(0.05, stageLogical.scale);
  const safeBottomCss = safeArea.getDeviceInsets().bottom;
  const stageBottomSafeLogic = Math.round((safeBottomCss - stageLogical.offsetY) / stageScale);
  uiStage.stage.style.setProperty('--stage-safe-bottom-logic', `${stageBottomSafeLogic}px`);
  input.updateLayout();
  uiController?.updateLayout(vw, vh);
  game?.refreshCamera();
  shadowClock.reset();
  if (settledModalFrozen && !isContextLost && game) {
    renderer.shadowMap.autoUpdate = true;
    renderMainScene();
    game.markFrameRendered();
  }
}

let runVendorLaunchPending = false;
let marketPropsWarmed = false;
let marketPropsWarmPromise: Promise<void> | null = null;
function ensureMarketPropsWarmedOnce(): Promise<void> {
  if (marketPropsWarmed || !game) return Promise.resolve();
  if (!marketPropsWarmPromise) {
    marketPropsWarmPromise = game
      .preloadMarketProps(maxAnisotropy)
      .then(() => {
        marketPropsWarmed = true;
      })
      .catch(() => {})
      .finally(() => {
        marketPropsWarmPromise = null;
      });
  }
  return Promise.race([
    marketPropsWarmPromise,
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 3500);
    }),
  ]);
}

async function launchRunWhenVendorsReady(
  level: number,
  mode: 'stage' | 'endless',
  showOverlay: boolean,
  startAction: () => void,
): Promise<void> {
  const needed = getRequiredVendorIdsForRun(level, mode);
  const vendorsReady = needed.every((id) => isVendorGlbReady(id));
  const shouldWarmCombat = !combatShadersWarmed && !isContextLost && !isDisposed && Boolean(game);
  if (vendorsReady && marketPropsWarmed && !shouldWarmCombat) {
    if (vendorUpgradePending && !isDisposed && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
    }
    startAction();
    return;
  }
  if (runVendorLaunchPending) return;
  runVendorLaunchPending = true;
  let showedOverlay = false;
  const overlayTimer = showOverlay
    ? window.setTimeout(() => {
        showedOverlay = true;
        uiController?.setRunPrepareOverlay(
          true,
          L('正在布置街巷…', 'Preparing alley…'),
          L('正在唤醒集市商贩…', 'Waking up market vendors…'),
        );
      }, 60)
    : 0;
  try {
    await Promise.all([
      vendorsReady ? Promise.resolve() : ensureVendorGlbsReady(needed, maxAnisotropy, 4200),
      ensureMarketPropsWarmedOnce(),
    ]);
    if (!isDisposed && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
      if (!combatShadersWarmed && !isContextLost) {
        await warmCombatShadersWithTimeout(game, 900);
      }
    }
  } finally {
    if (overlayTimer) window.clearTimeout(overlayTimer);
    runVendorLaunchPending = false;
    if (showedOverlay) {
      uiController?.setRunPrepareOverlay(false);
    }
  }
  if (!isDisposed) startAction();
}

function mountUiController(): GameUiController {
  const clearTransientPauses = (): void => {
    dismissActivePatrolDemo?.();
    isRuleDemoPaused = false;
    isUserPaused = false;
    lastTs = performance.now();
    renderQuality.restartWarmup();
    if (!isPageHidden && !isHostPaused && !isContextLost) {
      game?.setUserPaused(false);
      applyViewSize();
    }
  };

  return new GameUiController(container, uiStage, safeArea, platform, input, leaderboardService, {
  onStart: (level, opts) => {
    clearTransientPauses();
    const selected = level === undefined ? progression.getState().currentLevel : progression.selectLevel(level);
    void launchRunWhenVendorsReady(selected, 'stage', true, () => game?.startRun(selected, opts));
  },
  onStartEndless: (opts) => {
    clearTransientPauses();
    void launchRunWhenVendorsReady(0, 'endless', true, () => game?.startEndlessRun(opts));
  },
  onUpgradeTalent: (talentId) => progression.upgradeTalent(talentId),
  onSpendFish: (amount) => progression.spendFish(amount),
  onWatchBlindboxAd: async () => {
    const res = await rewardedAds.claimPregameBlindbox(`bb_${Date.now()}`);
    uiController?.showToast({
      id: -1,
      text: res.message,
      tone: res.ok ? 'score' : 'warn',
      system: true,
    });
    return res.ok;
  },
  onPickRoguelikeCard: (cardId) => {
    isRuleDemoPaused = false;
    lastTs = performance.now();
    renderQuality.restartWarmup();
    if (!isPageHidden && !isHostPaused && !isUserPaused && !isContextLost) {
      game?.setUserPaused(false);
      applyViewSize();
    }
    game?.applyRoguelikeCardPick(cardId);
  },
  onPreviewLevel: (level) => {
    game?.setSelectedLevel(level);
  },
  onSetBackdropDaylight: (forceDaylight) => {
    game?.setTitleBackdropForceDaylight(forceDaylight);
  },
  onRestart: (opts) => {
    clearTransientPauses();
    if (vendorUpgradePending && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
    }
    game?.restartRun(opts);
  },
  onNextLevel: (opts) => {
    clearTransientPauses();
    const curLv = game?.getProbeSnapshot(viewportW, viewportH, currentDpr).game.level ?? 1;
    const nextLevel = Math.min(10, curLv + 1);
    if (!progression.isLevelUnlocked(nextLevel)) {
      game?.restartRun();
      return;
    }
    void launchRunWhenVendorsReady(nextLevel, 'stage', true, () => game?.startNextLevel(opts));
  },
  onReturnTitle: () => {
    clearTransientPauses();
    game?.returnToTitle();
  },
  onOpenRuleDemo: () => openRuleDemoFromHud(),
  onUiTap: () => game?.playUiTapSound(),
  onReload: () => window.location.reload(),
  onToggleSound: () => (game ? game.toggleMuted() : bootAudio.toggleMuted()),
  onSetSoundMuted: (muted) => {
    if (game) game.setMuted(muted);
    else bootAudio.setMuted(muted);
  },
  onPreloadCat: (catId) => {
    void preloadCatGlb(catId, maxAnisotropy);
  },
  onEnsureCatReady: async (catId) => {
    if (isCatGlbReady(catId)) return true;
    const loaded = await ensureCatGlbReady(catId, maxAnisotropy, 8000);
    if (loaded && !isDisposed) game?.upgradeYuziToGlbIfActive(catId);
    return loaded;
  },
  onSelectCat: (catId) => {
    if (!CAT_SHOP_ENABLED) return false;
    const ok = progression.selectCat(catId);
    if (ok) {
      game?.setCat(catId, true);
      if (!isCatGlbReady(catId)) {
        void preloadCatGlb(catId, maxAnisotropy).then((loaded) => {
          if (loaded && !isDisposed) game?.upgradeYuziToGlbIfActive(catId);
        });
      }
    }
    return ok;
  },
  onRedeemCat: (catId) => {
    if (!CAT_SHOP_ENABLED) return { ok: false, reason: 'not_for_sale', catId };
    const res = progression.redeemCat(catId);
    if (res.ok) {
      game?.setCat(catId, true);
      triggerAchievement('cat_collector');
      if (!isCatGlbReady(catId)) {
        void preloadCatGlb(catId, maxAnisotropy).then((loaded) => {
          if (loaded && !isDisposed) game?.upgradeYuziToGlbIfActive(catId);
        });
      }
    }
    return res;
  },
  onSettingsChange: (settings) => {
    game?.applySettings(settings);
  },
  onUserPauseChange: (paused) => {
    if (isUserPaused === paused) return;
    isUserPaused = paused;
    if (paused) {
      game?.setUserPaused(true);
    } else {
      lastTs = performance.now();
      renderQuality.restartWarmup();
      if (!isPageHidden && !isHostPaused && !isRuleDemoPaused && !isContextLost) {
        game?.setUserPaused(false);
        applyViewSize();
      }
    }
  },
  onConfirmExitRun: () => {
    clearTransientPauses();
    game?.exitRunWithSettlement();
  },
  onClearTransientPopups: () => {
    game?.clearTransientPopups();
  },
    onEndingVideoState: (playing) => {
      if (playing) {
        game?.pauseAudioForVideo();
      } else {
        game?.resumeAudioAfterVideo();
      }
    },
    onPlayStarPop: (starIndex) => game?.playStarPopSound(starIndex),
    onPlayStarLost: () => game?.playStarLostSound(),
    onPlayRewardTick: (progress01) => game?.playRewardTickSound(progress01),
    onOpenNativeLeaderboard: (tab, level) => leaderboardService.tryOpenNativeLeaderboard(tab, level),
    onRequestPlatformLogin: async () => {
      const next = await platformBridge.requestLogin?.();
      if (next) {
        uiController?.setAuthState(next);
        if (next.status === 'ready') {
          uiController?.showToast({
            id: -1,
            text: L('登录成功！', 'Signed in!'),
            tone: 'score',
            system: true,
          });
        }
      }
    },
    onWatchDoubleFishAd: async (runId, baseFish) => {
      const res = await rewardedAds.claimDoubleSettlementFish(runId, baseFish);
      uiController?.showToast({
        id: -1,
        text: res.message,
        tone: res.ok ? 'score' : 'warn',
        system: true,
      });
      return res.ok;
    },
    onWatchReviveAd: async (runId) => {
      const res = await rewardedAds.claimRevive(runId, () => game?.reviveFromAd() ?? false);
      if (!res.ok) {
        uiController?.showToast({
          id: -1,
          text: res.message,
          tone: 'warn',
          system: true,
        });
      }
      return res.ok;
    },
    onWatchShopFishAd: async () => {
      const res = await rewardedAds.claimShopFishPack();
      uiController?.showToast({
        id: -1,
        text: res.message,
        tone: res.ok ? 'score' : 'warn',
        system: true,
      });
      return res.ok;
    },
  });
}

const triggerAchievement = (id: AchievementId): void => {
  if (!progression.unlockAchievement(id)) return;
  platformBridge.unlockAchievement?.(id);
  uiController?.showAchievementToast(id);
  game?.playAchievementSound();
};

function mountGameAndSubscriptions(
  ui: GameUiController,
  textures: ProceduralTextureSet,
  deferSegments = false,
): CatGoingOutGame {
  const initialProgress = progression.getState();
  const created = new CatGoingOutGame(
    scene,
    camera,
    gameConfig as GameConfig,
    input,
    {
      onHudUpdate: (hud) => {
        if (lastPhase !== hud.phase) {
          lastPhase = hud.phase;
          shadowClock.reset();
          if (hud.phase === 'gameover' || hud.phase === 'levelclear') {
            settledModalFreezeAt = performance.now();
            settledModalFrozen = false;
          } else {
            resetSettledModalFreeze();
          }
        }
        busyPlaying = hud.phase === 'playing' && hud.startCountdown <= 0;
        syncBackgroundPreloadPause();
        ui.update(hud);
      },
      onToast: (toast) => ui.showToast(toast),
      onDamageFeedback: (dir, heavy) => ui.showDamageArc(dir, heavy),
      onAudioVisualCue: (kind, side) => ui.showAudioVisualCue(kind, side),
      isBankDeliveryInFlight: () => ui.isBankDeliveryInFlight(),
      prepareFinaleDoor: warmFinaleDoor,
      onFishEarned: (delta, currentRunFish, mode, level) => {
        progression.recordSettledFish(delta, currentRunFish, mode === 'endless' ? 'endless' : level);
      },
      onBonusWalletFish: (bonus) => {
        progression.recordBonusWalletFish(bonus);
      },
      onAchievementUnlock: (id) => {
        triggerAchievement(id);
      },
      onLevelCleared: (level, runFishEaten, clearTimeMs, stars) => {
        const rec = progression.recordLevelCleared(level, runFishEaten, clearTimeMs, stars);
        progression.unlockFamilyMemory(level);
        const latest = progression.getState();
        platformBridge.trackEvent?.('level_cleared', {
          level,
          mode: 'stage',
          duration_ms: Math.floor(clearTimeMs),
          score: runFishEaten,
          result: 'completed',
        });
        if (level >= 1) triggerAchievement('stage_1_clear');
        if (level >= 5 || latest.highestLevelCleared >= 5) {
          triggerAchievement('stage_5_clear');
        }
        if (level >= 10 || latest.highestLevelCleared >= 10) {
          triggerAchievement('all_stages_clear');
        }
        return rec;
      },
      onEndlessFinished: (runFishEaten, elapsedMs) => {
        const rec = progression.recordEndlessRunFinished(runFishEaten, elapsedMs);
        platformBridge.trackEvent?.('endless_finished', {
          level: 0,
          mode: 'endless',
          duration_ms: Math.floor(elapsedMs),
          score: runFishEaten,
          result: 'completed',
        });
        if (runFishEaten >= 10) triggerAchievement('endless_10');
        return rec;
      },
      onRunFailed: (info) => {
        platformBridge.trackEvent?.('run_failed', info);
      },
      onRunFinished: (runFishEaten) => {
        progression.flushRunCheckpoint(runFishEaten);
      },
      onRequestRoguelikePick: (choices, state) => {
        isRuleDemoPaused = true;
        created.setUserPaused(true);
        ui.openRoguelikeDraft(choices, state);
      },
      onFamilyMemoryStep: (step) => {
        progression.unlockFamilyMemory(step);
        ui.notifyFamilyMemoryStep(step);
      },
      onDailySpecialSettled: (dateKey, runFish) => {
        progression.recordDailySpecialRun(dateKey, runFish);
      },
      getProgress: () => progression.getState(),
    },
    {
      maxAnisotropy,
      initialCatId: CAT_SHOP_ENABLED ? initialProgress.selectedCat : DEFAULT_CAT_ID,
      catShopEnabled: CAT_SHOP_ENABLED,
      textures,
      deferSegments,
      audio: bootAudio,
    },
  );
  created.applySettings(ui.getSettings());
  ui.setSoundMuted(created.isMuted());
  ui.setPlayerName(platformBridge.getPlayerName());
  if (platformBridge.loginCopy) {
    ui.setLoginCopy(platformBridge.loginCopy);
  }
  if (platformBridge.getAuthState) {
    ui.setAuthState(platformBridge.getAuthState());
  }
  ui.setRewardedAdAvailable(rewardedAds.isSupported());
  leaderboardService.syncLocalProgress(initialProgress);
  ui.setProgressState(initialProgress);
  ui.setUnlockedAchievements(progression.getUnlockedAchievements());

  unsubAuthState?.();
  unsubAuthState = platformBridge.onAuthStateChange?.((auth) => {
    ui.setAuthState(auth);
  });
  unsubAdSupport?.();
  unsubAdSupport = rewardedAds.onSupportChange((supported) => {
    ui.setRewardedAdAvailable(supported);
  });

  // 云存档异步读回或关卡/鲜鱼变更后，同步重建 UI 与 3D 出战猫咪
  unsubProgress = progression.subscribe((state) => {
    leaderboardService.syncLocalProgress(state);
    ui.setProgressState(state);
    ui.setUnlockedAchievements(progression.getUnlockedAchievements());
    created.syncProgressFromStore();
    if (CAT_SHOP_ENABLED && !isCatGlbReady(state.selectedCat)) {
      void preloadCatGlb(state.selectedCat, maxAnisotropy).then((loaded) => {
        if (loaded && !isDisposed) created.upgradeYuziToGlbIfActive(state.selectedCat);
      });
    }
    void leaderboardService.reportRecords(state);
  });

  // 新设备或迟到的平台身份也会上报本机已有纪录。
  unsubPlatformReport = platformBridge.onStateChange((state) => {
    ui.setPlayerName(platformBridge.getPlayerName());
  if (platformBridge.loginCopy) {
    ui.setLoginCopy(platformBridge.loginCopy);
  }
    if (state === 'active') void leaderboardService.reportRecords(progression.getState());
  });
  unsubPlayerChange = platformBridge.onPlayerChange?.(() => {
    ui.setPlayerName(platformBridge.getPlayerName());
  if (platformBridge.loginCopy) {
    ui.setLoginCopy(platformBridge.loginCopy);
  }
    void platformBridge.listAchievements?.().then((ids) => {
      if (!isDisposed && ids.length > 0) {
        progression.mergeUnlockedAchievements(ids);
      }
    });
    void leaderboardService.reportRecords(progression.getState());
  });
  void platformBridge.whenReady().then(() => {
    ui.setPlayerName(platformBridge.getPlayerName());
  if (platformBridge.loginCopy) {
    ui.setLoginCopy(platformBridge.loginCopy);
  }
    void platformBridge.listAchievements?.().then((ids) => {
      if (!isDisposed && ids.length > 0) {
        progression.mergeUnlockedAchievements(ids);
      }
    });
    return leaderboardService.reportRecords(progression.getState());
  });
  unsubHostMute = platformBridge.onHostMute?.((muted) => {
    created.setHostMuted(muted);
  });
  unsubHostPause = platformBridge.onHostPause?.((paused) => {
    if (isHostPaused === paused) return;
    isHostPaused = paused;
    if (paused) {
      input.resetInputs();
      created.suspendForBackground();
    } else {
      lastTs = performance.now();
      renderQuality.restartWarmup();
      if (!isPageHidden && !isContextLost && !isUserPaused && !isRuleDemoPaused) {
        created.resumeFromBackground();
        applyViewSize();
      }
    }
  });
  unsubLocale = subscribeLocale(() => {
    syncMobileActionLabels();
    ui.applyLocale();
    created.refreshHudForLocale();
  });
  return created;
}

const resizeObserver = new ResizeObserver(applyViewSize);
resizeObserver.observe(container);
window.addEventListener('resize', applyViewSize);
window.visualViewport?.addEventListener('resize', applyViewSize);
applyViewSize();

// 全平台首次交互安全解锁音频（轻量捕获，不阻止默认行为也不抢触点；从 0% 加载起即捕获首次点击，兼容 iOS Safari / WebView）
const onFirstUserGesture = (): void => {
  bootAudio.unlock();
  game?.unlockAudio();
};
window.addEventListener('pointerdown', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('mousedown', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('touchstart', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('touchend', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('click', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('keydown', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('keyup', onFirstUserGesture, { capture: true, passive: true });

// 页面前后台切换与暂停恢复（避免后台时间跳变与触点残留）
const onVisibilityChange = (): void => {
  isPageHidden = document.hidden;
  if (isPageHidden) {
    input.resetInputs();
    game?.suspendForBackground();
  } else {
    lastTs = performance.now();
    renderQuality.restartWarmup();
    if (!isHostPaused && !isUserPaused && !isRuleDemoPaused && !isContextLost) {
      game?.resumeFromBackground();
      applyViewSize();
    }
  }
};

const onPageHide = (): void => {
  isPageHidden = true;
  input.resetInputs();
  game?.suspendForBackground();
  try {
    window.localStorage.setItem(SESSION_CLEAN_EXIT_KEY, 'clean');
  } catch {
    /* ignore */
  }
};

const onContextLost = (event: Event): void => {
  event.preventDefault();
  isContextLost = true;
  finaleWarmRequested = false;
  input.resetInputs();
  game?.suspendForBackground();
  uiController?.setContextLost(true);
};

const onContextRestored = (): void => {
  isContextLost = false;
  combatShadersWarmed = false;
  lastTs = performance.now();
  renderQuality.restartWarmup();
  uiController?.setContextLost(false);
  applyViewSize();
  if (!isPageHidden && !isHostPaused && !isUserPaused && !isRuleDemoPaused) {
    game?.resumeFromBackground();
  }
};

const CRASH_RING_STORAGE_KEY = 'fishy_cat_crash_ring_v1';
const SESSION_CLEAN_EXIT_KEY = 'fishy_cat_session_exit_v1';
const recordRuntimeCrash = (kind: string, message: string, stack?: string): void => {
  try {
    const raw = window.localStorage.getItem(CRASH_RING_STORAGE_KEY);
    const prev: unknown = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(prev) ? prev.slice(-9) : [];
    list.push({
      ts: Date.now(),
      kind,
      msg: String(message || 'unknown').slice(0, 280),
      stack: stack ? String(stack).slice(0, 1200) : undefined,
    });
    window.localStorage.setItem(CRASH_RING_STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* 无痕模式或受限存储环境静默跳过 */
  }
};
try {
  const nowMs = Date.now();
  if (window.localStorage.getItem(SESSION_CLEAN_EXIT_KEY) === 'running') {
    recordRuntimeCrash('unclean_exit', 'Previous session ended unexpectedly before pagehide');
  }
  const rawRing = window.localStorage.getItem(CRASH_RING_STORAGE_KEY);
  if (rawRing) {
    const parsed: unknown = JSON.parse(rawRing);
    if (Array.isArray(parsed)) {
      const recentCrashes = parsed.filter(
        (entry): entry is { ts?: number } =>
          Boolean(entry && typeof entry === 'object' && typeof (entry as { ts?: unknown }).ts === 'number' && nowMs - (entry as { ts: number }).ts <= 5 * 60 * 1000),
      );
      if (recentCrashes.length >= 2) {
        renderQuality.startConservative();
      }
    }
  }
  window.localStorage.setItem(SESSION_CLEAN_EXIT_KEY, 'running');
} catch {
  /* ignore */
}
const onGlobalRuntimeError = (ev: ErrorEvent): void => {
  const errStack = ev.error instanceof Error ? ev.error.stack : undefined;
  recordRuntimeCrash('error', ev.message || ev.filename || 'Error', errStack);
};
const onGlobalUnhandledRejection = (ev: PromiseRejectionEvent): void => {
  const r = ev.reason;
  const msg = r instanceof Error ? r.message : typeof r === 'string' ? r : 'UnhandledRejection';
  const stack = r instanceof Error ? r.stack : undefined;
  recordRuntimeCrash('rejection', msg, stack);
  if (!isDisposed) {
    const loadState = getLoadingState();
    if (loadState.visible && !loadState.failed) {
      failLoadingScreen(L(`启动加载异常：${msg}`, `Startup error: ${msg}`));
    }
  }
};

document.addEventListener('visibilitychange', onVisibilityChange);
window.addEventListener('pagehide', onPageHide);
window.addEventListener('error', onGlobalRuntimeError);
window.addEventListener('unhandledrejection', onGlobalUnhandledRejection);
canvas.addEventListener('webglcontextlost', onContextLost);
canvas.addEventListener('webglcontextrestored', onContextRestored);

// 显式安装只读玩法观测探针（生产构建仅暴露只读 snapshot()，调试方法严格限定 DEV）
const probeApi: NonNullable<Window['__GAME_PROBE__']> = {
  snapshot(): GameProbeSnapshot {
    const snap = game!.getProbeSnapshot(viewportW, viewportH, currentDpr);
    snap.locale = getLocale();
    const quality = renderQuality.getState();
    snap.render = {
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      pixelRatio: currentDpr,
      deviceDpr: window.devicePixelRatio || 1,
      bufferWidth: renderer.domElement.width,
      bufferHeight: renderer.domElement.height,
      targetRatio: quality.targetRatio,
      floorRatio: quality.floorRatio,
      adaptiveScale: quality.adaptiveScale,
      avgFrameMs: quality.avgFrameMs,
      downgradeLocked: quality.downgradeLocked,
      maxAnisotropy,
    };
    snap.loading = getLoadingState();
    const prog = progression.getState();
    const rosterUi = uiController?.getRosterUiState();
    snap.roster = {
      activeCatId: game!.getActiveCatId(),
      selectedCatId: prog.selectedCat,
      fishBalance: prog.fishBalance,
      totalFishEarned: prog.totalFishEarned,
      currentLevel: prog.currentLevel,
      highestLevelCleared: prog.highestLevelCleared,
      endlessBestFish: prog.endlessBestFish,
      endlessBestTimeMs: prog.endlessBestTimeMs,
      unlockedCats: prog.unlockedCats,
      shopVisible: rosterUi?.shopVisible ?? false,
      shopListedCats: rosterUi?.shopListedCats ?? [],
      leaderboardVisible: rosterUi?.leaderboardVisible ?? false,
      lastSyncSource: prog.lastSyncSource,
    };
    return snap;
  },
};
if (allowDevHooks) {
  probeApi.setDebugMouthOpen = (value: number | null): void => {
    game?.setDebugMouthOpen(value);
    if (game) {
      game.update(0.016);
      renderMainScene();
    }
  };
  probeApi.triggerMeow = (): void => {
    game?.debugTriggerMeow();
  };
  probeApi.triggerLevelClear = (
    level?: number,
    opts?: { fishLostCount?: number; timeRemainingSec?: number; clearTimeMs?: number },
  ): void => {
    game?.debugTriggerLevelClear(level, opts);
  };
  probeApi.startStageLevel = (level: number, opts?: { withBossIntro?: boolean }): void => {
    lastPhase = 'playing';
    busyPlaying = true;
    resetSettledModalFreeze();
    shadowClock.reset();
    renderer.shadowMap.autoUpdate = true;
    syncBackgroundPreloadPause();
    if (vendorUpgradePending && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
    }
    game?.debugStartLevel(level, opts);
  };
  probeApi.bankBossFish = (count?: number): void => {
    game?.debugBankBossFish(count);
  };
  probeApi.ensureVendorsReady = async (): Promise<void> => {
    await Promise.all([
      ensureVendorGlbsReady(['fish', 'fruit', 'veggie', 'bakery', 'auntie', 'boss'], maxAnisotropy, 6000),
      ensureMarketPropsWarmedOnce(),
    ]);
    if (!isDisposed && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
      if (!isContextLost) {
        await game.warmAllCombatShaders(renderer);
        combatShadersWarmed = true;
      }
    }
  };
  probeApi.startEndless = (): void => {
    lastPhase = 'playing';
    busyPlaying = true;
    resetSettledModalFreeze();
    shadowClock.reset();
    renderer.shadowMap.autoUpdate = true;
    syncBackgroundPreloadPause();
    if (vendorUpgradePending && game) {
      vendorUpgradePending = game.upgradeVendorsToGlb(Infinity) > 0;
    }
    game?.debugStartEndless();
  };
  probeApi.advanceEndlessTime = (elapsedSec: number): void => {
    game?.debugAdvanceEndlessTime(elapsedSec);
  };
  probeApi.forceBossSpawn = (): void => {
    game?.debugForceBossSpawn();
  };
  probeApi.forceBossSkill = (kind: BossAttackKind): boolean => {
    return game?.debugForceBossSkill(kind) ?? false;
  };
  probeApi.hitBoss = (hits?: number): void => {
    game?.debugHitBoss(hits);
  };
  probeApi.forceNetCast = (): boolean => {
    return game?.debugForceNetCast() ?? false;
  };
  probeApi.triggerCatnipFrenzy = (durationSec?: number): void => {
    game?.debugTriggerCatnipFrenzy(durationSec);
  };
  probeApi.openDebugRoguelikeDraft = (cardIds?: RoguelikeCardId[]): void => {
    uiController?.openDebugRoguelikeDraft(cardIds);
  };
  probeApi.testElectricWallDash = (side?: 'left' | 'right'): void => {
    game?.debugTestElectricWallDash(side);
  };
  probeApi.sampleAudioBusTelemetry = () =>
    game?.sampleAudioBusTelemetry() ?? {
      unlocked: false,
      contextState: 'none',
      muted: false,
      peakLinear: 0,
      rmsDb: -120,
      clippedSamples: 0,
      lowBandAvg: 0,
      midBandAvg: 0,
      highBandAvg: 0,
    };
  probeApi.playTestSfxBurst = (): void => {
    game?.playAuditSfxBurst();
  };
  probeApi.getChalkMuralStatus = () =>
    game?.getChalkMuralReadiness() ?? {
      totalMaterials: 0,
      loadedMaterials: 0,
      visibleMaterials: 0,
      visibleSegments: 0,
      hiddenMuralsInVisibleSegments: 0,
      hiddenFencesInVisibleSegments: 0,
    };
  probeApi.getShadowReadiness = () =>
    game?.getShadowAndVisibilityReadiness() ?? {
      shadowSpan: 0,
      shadowCameraFar: 0,
      shadowCenterLead: 0,
      missingShadowSegments: 0,
      missingShadowStalls: 0,
      missingShadowVendors: 0,
      missingShadowPatrols: 0,
      missingShadowChasers: 0,
      hiddenPropsInVisibleStalls: 0,
      hiddenBuntingInVisibleSegments: 0,
      hiddenFencesInVisibleSegments: 0,
      hiddenMuralsInVisibleSegments: 0,
    };
  probeApi.stepFrame = (dtSec = 1 / 60): void => {
    if (!game) return;
    resetSettledModalFreeze();
    shadowClock.reset();
    renderer.shadowMap.autoUpdate = true;
    input.sample();
    game.update(dtSec);
    input.endFrame();
    renderMainScene();
    game.markFrameRendered();
  };
  probeApi.setLoopPaused = (paused: boolean): void => {
    isUserPaused = Boolean(paused);
    resetSettledModalFreeze();
    shadowClock.reset();
    lastTs = performance.now();
  };
  probeApi.setTitleIdlePreview = async (opts): Promise<boolean> => {
    if (!game) return false;
    if (opts.pauseLoop !== undefined) isUserPaused = Boolean(opts.pauseLoop);
    if (opts.catId) {
      const ok = await ensureCatGlbReady(opts.catId, maxAnisotropy, 15000);
      if (ok && !isDisposed) {
        game.setCat(opts.catId, false);
      }
    }
    if (opts.freezeCamera !== undefined) {
      game.setTitleCameraSwayFrozen(opts.freezeCamera);
    }
    game.setForceFullIdleMotion(true);
    if (opts.style) {
      game.setTitleIdleStyle(opts.style);
    }
    if (opts.hideUi !== undefined) {
      const uiRoot = document.getElementById('ui-root');
      if (uiRoot) uiRoot.style.display = opts.hideUi ? 'none' : '';
    }
    game.refreshCamera();
    shadowClock.reset();
    renderer.shadowMap.autoUpdate = true;
    game.update(0);
    renderMainScene();
    game.markFrameRendered();
    return true;
  };
  probeApi.inspectCatPose = async (catId, angle): Promise<boolean> => {
    if (!game) return false;
    isUserPaused = true;
    const ok = await ensureCatGlbReady(catId, maxAnisotropy, 15000);
    game.setupCatInspection(catId, angle);
    const uiRoot = document.getElementById('ui-root');
    if (uiRoot) uiRoot.style.display = 'none';
    shadowClock.reset();
    renderer.shadowMap.autoUpdate = true;
    game.update(0);
    renderMainScene();
    game.markFrameRendered();
    return ok;
  };
}

function renderLoop(now: number): void {
  if (isPageHidden || isHostPaused || isUserPaused || isRuleDemoPaused || isContextLost) {
    lastTs = now;
    rafId = requestAnimationFrame(renderLoop);
    return;
  }

  // 进入结算遮罩（胜利/失败）并完成最后相机落位后冻结 3D 逐帧重绘，彻底消除弹窗期间的 GPU 空转与掉帧
  if (
    (lastPhase === 'gameover' || lastPhase === 'levelclear') &&
    settledModalFreezeAt > 0 &&
    now - settledModalFreezeAt >= 480
  ) {
    settledModalFrozen = true;
    lastTs = now;
    rafId = requestAnimationFrame(renderLoop);
    return;
  }

  const frameMs = now - lastTs;
  const dt = Math.max(0, frameMs / 1000);
  lastTs = now;
  if (renderQuality.sampleFrame(frameMs)) {
    applyRendererResolution();
    const rqState = renderQuality.getState();
    game?.setShadowQualityTier(rqState.adaptiveScale <= 0.5 || rqState.lowShadowTier);
  }

  if (backgroundVendorsPending && !getLoadingState().visible) {
    backgroundVendorsPending = false;
    scheduleIdleSecondaryPreloads();
    scheduleHeavyBackgroundPreloads();
  }
  // 仅在闲置主页态分批补齐剩段并装配商贩蒙皮；避免在激战或结算弹出时并发触发 GPU 上传毛刺
  if (!busyPlaying && (lastPhase === '' || lastPhase === 'title')) {
    game!.buildNextStreetSegments(1);
    if (vendorUpgradePending) {
      vendorUpgradePending = game!.upgradeVendorsToGlb(3) > 0;
      lastVendorUpgrade = now;
      if (!vendorUpgradePending) {
        warmSceneShadersIdle();
      }
    }
  }
  input.sample();
  game!.update(dt, now);
  input.endFrame();

  // 高刷与游玩态（含特写/倒计时/激战）按 shadowClock 节拍平滑复用太阳阴影；单步、截图和其它显式绘制始终获得当前阴影
  renderer.shadowMap.autoUpdate = shadowClock.due(
    frameMs,
    lastPhase === 'playing',
    renderQuality.getState().avgFrameMs,
  );
  renderMainScene();
  renderer.shadowMap.autoUpdate = true; // 单步、截图和其它显式绘制始终获得当前阴影
  game!.markFrameRendered();
  preview.afterRender();

  rafId = requestAnimationFrame(renderLoop);
}

const syncBootCatGlbModel = (loaded: boolean): void => {
  if (!loaded || !game) return;
  if (game.upgradeYuziToGlbIfActive(bootCatId)) {
    if (coverShotParam) {
      game.setupCoverShowcase(coverMode);
    } else if (catPreviewParam === bootCatId) {
      const angle =
        catAngleParam === 'side' || catAngleParam === 'back' || catAngleParam === 'wall'
          ? catAngleParam
          : 'front';
      game.setupCatInspection(bootCatId, angle);
    }
  }
};

const syncVendorGlbModels = (): void => {
  if (isDisposed || !game) return;
  if (!headlessShotMode) {
    vendorUpgradePending = true;
    return;
  }
  if (game.upgradeVendorsToGlb() > 0 && coverShotParam) game.setupCoverShowcase(coverMode);
};

// 首帧已完成预热；不在不透明的加载幕布下循环更新、绘制整条街道。
let heavyBackgroundStarted = false;
const startBackgroundVendorPreload = (): Promise<void> =>
  preloadRemainingVendorGlbs(maxAnisotropy, syncVendorGlbModels, () => isDisposed);

function scheduleHeavyBackgroundPreloads(): void {
  if (heavyBackgroundStarted || isDisposed || headlessShotMode) return;
  heavyBackgroundStarted = true;
  const runHeavy = async () => {
    await Promise.allSettled([bootCatGlbPromise, coreVendorGlbPromise]);
    await waitUntilPatrolDemoClosed();
    await waitIfBackgroundPreloadPaused();
    if (isDisposed || !game) return;
    await startBackgroundVendorPreload();
    await waitIfBackgroundPreloadPaused();
    if (!busyPlaying && lastPhase === 'title') {
      warmSceneShadersIdle();
    }
    await waitUntilPatrolDemoClosed();
    await waitIfBackgroundPreloadPaused();
    if (isDisposed || !game) return;
    await ensureMarketPropsWarmedOnce();
    await waitIfBackgroundPreloadPaused();
    if (!busyPlaying && lastPhase === 'title') {
      warmSceneShadersIdle();
    }
  };
  const softWait = new Promise<void>((resolve) => {
    heavyPreloadTimer = window.setTimeout(resolve, 600);
  });
  void Promise.race([bootMusicPromise.then(() => undefined), softWait]).then(() => {
    window.clearTimeout(heavyPreloadTimer);
    heavyPreloadTimer = 0;
    if (isDisposed) return;
    heavyPreloadTimer = window.setTimeout(() => {
      heavyPreloadTimer = 0;
      void runHeavy();
    }, 350);
  });
}

async function bootstrapSceneAndLoading(): Promise<void> {
  try {
    await yieldForLoadingPaint();
    if (isDisposed) return;

    setLoadingStage(43, 'textures-ready', L('正在调配奶油绘本颜料…', 'Mixing creamy storybook paints…'));
    bootTextures = createProceduralTextures({ anisotropy: maxAnisotropy });
    if (!headlessShotMode) {
      const texList = Object.values(bootTextures).filter(
        (t): t is THREE.Texture => t instanceof THREE.Texture,
      );
      for (let i = 0; i < texList.length; i++) renderer.initTexture(texList[i]);
      setLoadingStage(50, 'uploading-textures', L('正在摆好鱼摊和水果摊…', 'Setting up fish & fruit stalls…'));
      await yieldForLoadingPaint();
      if (isDisposed) return;
    }

    uiController = mountUiController();
    game = mountGameAndSubscriptions(uiController, bootTextures, !headlessShotMode);
    const initRqState = renderQuality.getState();
    if (initRqState.adaptiveScale <= 0.5 || initRqState.lowShadowTier) {
      game.setShadowQualityTier(true);
    }
    if (headlessShotMode) {
      warmSkyEnvTexture = createWarmSkyEnvironment(renderer);
      game.applySkyEnvironment(warmSkyEnvTexture, 0.42);
    }
    // 尽早发起关键集市道具模型预拉取，避免拖延至 loading 收尾才建立连接
    const essentialPropsPromise = game.preloadEssentialMarketProps(maxAnisotropy).catch(() => {});
    if (!headlessShotMode) {
      setLoadingStage(
        54,
        'building-segments',
        L('正在铺设暖阳街巷与粉笔壁画…', 'Laying sunny alley & chalk murals…'),
      );
      // 首页揭幕仅先行构造前 3 段（86.4m 完整填满首屏视角），余下 6 段于主页闲置帧补齐或在开局时兜底建满
      game.buildNextStreetSegments(3);
      setLoadingStage(
        60,
        'building-segments',
        L('正在点亮街巷暖阳与粉笔壁画…', 'Lighting sunny alley & chalk murals…'),
      );
    }
    const muralWaitPromise = game.preloadChalkMurals(isContextLost ? undefined : renderer);
    if (headlessShotMode) {
      await muralWaitPromise;
    }
    if (isDisposed) return;
    setLoadingStage(64, 'murals-ready', L('小橘猫正在压腿热身…', 'The orange cat is stretching those paws…'));
    window.__GAME_PROBE__ = probeApi;
    applyViewSize();

  if (coverShotParam) {
    game.setupCoverShowcase(coverMode);
    const uiRoot = document.getElementById('ui-root');
    if (uiRoot) uiRoot.style.display = 'none';
    const loadEl = document.getElementById('app-loading');
    if (loadEl) loadEl.remove();
  } else if (catPreviewParam && isCatId(catPreviewParam)) {
    const angle =
      catAngleParam === 'side' || catAngleParam === 'back' || catAngleParam === 'wall'
        ? catAngleParam
        : 'front';
    game.setupCatInspection(catPreviewParam, angle);
    const uiRoot = document.getElementById('ui-root');
    if (uiRoot) uiRoot.style.display = 'none';
    const loadEl = document.getElementById('app-loading');
    if (loadEl) loadEl.remove();
  }

  input.sample();
  game.update(0);
  input.endFrame();
  if (!isContextLost && headlessShotMode) {
    renderMainScene();
    game.markFrameRendered();
    preview.afterRender();
  }

  let assetPct = 65;
  assetPreload = headlessShotMode
    ? {
        ready: Promise.all([
          game.preloadEssentialMarketProps(maxAnisotropy),
          game.preloadMarketProps(maxAnisotropy).then(() => {
            marketPropsWarmed = true;
          }),
          bootCatGlbPromise
            .then((loaded) => {
              if (!isDisposed) syncBootCatGlbModel(loaded);
            })
            .catch(() => {}),
          coreVendorGlbPromise
            .then(() => {
              syncVendorGlbModels();
            })
            .catch(() => {}),
          coverShotParam ? startBackgroundVendorPreload().catch(() => {}) : Promise.resolve(),
        ]).then(() => undefined),
        dispose: () => {},
      }
    : preloadGameVisualAssets({
        uiRoot: uiStage.root,
        weightedTasks: [
          {
            promise: Promise.race([
              muralWaitPromise,
              new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
            ]),
            weightBytes: 240_000,
          },
          {
            promise: bootCatGlbPromise.then((loaded) => {
              if (!isDisposed) syncBootCatGlbModel(loaded);
            }),
            weightBytes: 1_650_000,
          },
          {
            promise: coreVendorGlbPromise.then(syncVendorGlbModels),
            weightBytes: 1_225_000,
          },
          {
            promise: Promise.race([
              essentialPropsPromise,
              new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
            ]),
            weightBytes: 360_000,
          },
          {
            promise: Promise.race([
              bootMusicPromise.then(() => undefined),
              new Promise<void>((resolve) => {
                bootPreloadTimer = window.setTimeout(resolve, 150);
              }),
            ]).finally(() => {
              window.clearTimeout(bootPreloadTimer);
              bootPreloadTimer = 0;
            }),
            weightBytes: 750_000,
          },
        ],
        timeoutMs: 12000,
        onByteProgress: (loadedBytes, totalBytes, loadedCount, totalCount) => {
          if (isDisposed) return;
          const ratio = Math.max(0, Math.min(1, loadedBytes / Math.max(1, totalBytes)));
          const pct = 65 + Math.round(ratio * 30);
          if (pct > assetPct) {
            assetPct = pct;
          }
          setLoadingStage(
            Math.max(assetPct, pct),
            'loading-assets',
            L(
              `加载街巷素材 (${loadedCount}/${totalCount})…`,
              `Loading alley assets (${loadedCount}/${totalCount})…`,
            ),
          );
        },
      });

    void assetPreload.ready
      .then(async () => {
        try {
          if (isDisposed) return;
          if (!headlessShotMode) {
            setLoadingStage(96, 'upgrading-models', L('正在唤醒橘猫与鱼摊老板…', 'Waking up Yuzu & fishmonger…'));
          }
          if (vendorUpgradePending) vendorUpgradePending = game!.upgradeVendorsToGlb(1) > 0;
          if (!headlessShotMode && !isContextLost) {
            // 直接进行首屏可见物体轻量首绘，彻底消除全场景 compileAsync 在 ANGLE D3D11 上轮询 2.2s 超时阻塞
            renderMainScene();
            game?.markFrameRendered();
            preview.afterRender();
            setLoadingStage(98, 'assets-ready', L('新鲜鱼摊已开张！', 'Fresh fish stalls are open!'));
          } else if (!isContextLost) {
            renderMainScene();
            game?.markFrameRendered();
            preview.afterRender();
          }
          let readyNotified = false;
          const notifyPlatformReady = (): void => {
            if (readyNotified || isDisposed) return;
            readyNotified = true;
            window.clearTimeout(readyFallbackTimer);
            readyFallbackTimer = 0;
            preview.markReady();
            if (!headlessShotMode && !isLocalStorageAvailable()) {
              uiController?.showToast({
                id: -1,
                text: L(
                  '当前处于无痕或受限浏览环境，进度将在关闭页面后重置',
                  'Private or restricted storage — progress may not save locally',
                ),
                tone: 'warn',
                system: true,
              });
            }
          };
          readyFallbackTimer = window.setTimeout(notifyPlatformReady, 4500);
          finishLoadingScreen(notifyPlatformReady);
          earlyBootImageHolders.length = 0;
          lastTs = performance.now();
          rafId = requestAnimationFrame(renderLoop);
          if (!headlessShotMode) {
            backgroundVendorsPending = true;
            scheduleIdleSecondaryPreloads();
            scheduleIdleSkyEnvironment();
            game?.startTitleMusic();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err || 'Preload failed');
          recordRuntimeCrash('boot-preload', msg, err instanceof Error ? err.stack : undefined);
          if (!isDisposed && getLoadingState().visible && !getLoadingState().failed) {
            failLoadingScreen(L(`启动加载异常：${msg}`, `Startup failed: ${msg}`));
          }
        }
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err || 'Preload failed');
        recordRuntimeCrash('boot-preload', msg, err instanceof Error ? err.stack : undefined);
        if (!isDisposed && getLoadingState().visible && !getLoadingState().failed) {
          failLoadingScreen(L(`启动加载异常：${msg}`, `Startup failed: ${msg}`));
        }
      });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || 'Bootstrap failed');
    recordRuntimeCrash('bootstrap', msg, err instanceof Error ? err.stack : undefined);
    if (!isDisposed && getLoadingState().visible && !getLoadingState().failed) {
      failLoadingScreen(L(`启动加载异常：${msg}`, `Startup failed: ${msg}`));
    }
  }
}

void bootstrapSceneAndLoading();

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => {
    const loadingDuringHmr = getLoadingState().visible && !getLoadingState().failed;
    isDisposed = true;
    window.clearTimeout(bootPreloadTimer);
    window.clearTimeout(heavyPreloadTimer);
    window.clearTimeout(readyFallbackTimer);
    window.clearTimeout(idleUiPreloadTimer);
    window.clearTimeout(idleSkyEnvTimer);
    dismissActivePatrolDemo?.();
    ruleVideoPreloadPaused = false;
    busyPlaying = false;
    lastPhase = '';
    setBackgroundPreloadPaused(false);
    flushPatrolDemoClosedWaiters();
    assetPreload?.dispose();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    window.removeEventListener('resize', applyViewSize);
    window.visualViewport?.removeEventListener('resize', applyViewSize);
    window.removeEventListener('pointerdown', onFirstUserGesture, { capture: true });
    window.removeEventListener('mousedown', onFirstUserGesture, { capture: true });
    window.removeEventListener('touchstart', onFirstUserGesture, { capture: true });
    window.removeEventListener('touchend', onFirstUserGesture, { capture: true });
    window.removeEventListener('click', onFirstUserGesture, { capture: true });
    window.removeEventListener('keydown', onFirstUserGesture, { capture: true });
    window.removeEventListener('keyup', onFirstUserGesture, { capture: true });
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('error', onGlobalRuntimeError);
    window.removeEventListener('unhandledrejection', onGlobalUnhandledRejection);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    delete window.__GAME_PROBE__;
    unsubProgress?.();
    unsubPlatformReport?.();
    unsubPlayerChange?.();
    unsubAuthState?.();
    unsubAdSupport?.();
    unsubHostMute?.();
    unsubHostPause?.();
    unsubLocale?.();
    uiController?.dispose();
    game?.applySkyEnvironment(null);
    if (game) {
      game.dispose();
    } else {
      bootAudio.dispose();
    }
    input.dispose();
    safeArea.dispose();
    uiStage.dispose();
    preview.dispose();
    rewardedAds.dispose();
    progression.dispose();
    platformBridge.dispose();
    scene.environment = null;
    warmSkyEnvTexture?.dispose();
    disposePreloadedImages();
    clearAudioByteCaches();
    clearCatGlbPrototypeCache();
    clearVendorGlbPrototypeCache();
    renderer.dispose();
    canvas.remove();
    if (loadingDuringHmr) {
      window.location.reload();
    }
  });
}
