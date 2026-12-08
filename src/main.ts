import * as THREE from 'three';
import gameConfig from '../configs/game.json';
import './style.css';
import './ui/home-rank-3d.css';
import './ui/hud-v2.css';
import { createPlatformBridge } from './platform-bridge';
import { getLocale, initI18n, isOpenGameHosted, L, subscribeLocale } from './i18n';
import { initUiStage } from './display/ui-stage';
import { createSafeAreaManager } from './display/safe-area';
import { RenderQuality, ShadowRefreshClock } from './display/render-quality';
import { getInputPlatform } from './input/input-platform';
import { createInputLayer } from './input/input-layer';
import { DEFAULT_CAT_ID, isCatId } from './cats';
import type { AchievementId } from './achievements';
import { PlayerProgression } from './progression';
import { GameLeaderboardService } from './leaderboard-service';
import { CatGoingOutGame } from './game';
import { preloadPrimaryMusicBytes } from './audio';
import { ensureCatGlbReady, isCatGlbReady, preloadCatGlb } from './yuzi-glb';
import { preloadCoreVendorGlbs, preloadRemainingVendorGlbs } from './vendor-glb';
import { CAT_SHOP_ENABLED, GameUiController } from './ui';
import { preloadCatShopAssets } from './ui/cat-shop';
import { preloadGameVisualAssets, preloadSecondaryUiAssets } from './ui/asset-preloader';
import { failLoadingScreen, finishLoadingScreen, getLoadingState, setLoadingStage } from './loading';
import patrolPush from './assets/video/patrol-push.mp4?url';
import patrolDrop from './assets/video/patrol-drop.mp4?url';
import patrolStun from './assets/video/patrol-stun.mp4?url';
import patrolEnd from './assets/video/patrol-end.mp4?url';
import wallElectric from './assets/video/wall-electric.mp4?url';
import type { GameConfig, GameProbeSnapshot } from './types';

// 必须在任何 markReady() 之前初始化平台桥接服务与自动双语引擎（绝不 await 阻塞首帧）
const platformBridge = createPlatformBridge();
initI18n(platformBridge.target === 'craft' ? 'zh' : 'en', {
  preferFallback: platformBridge.target === 'opengame' && isOpenGameHosted(),
});
setLoadingStage(32, 'module-ready', L('正在铺设暖阳街巷…', 'Setting up the sunny alley…'));
void platformBridge.init();

const progression = new PlayerProgression(platformBridge);
const leaderboardService = new GameLeaderboardService(platformBridge);

declare global {
  interface Window {
    __GAME_PROBE__?: {
      snapshot(): GameProbeSnapshot;
      setDebugMouthOpen?(value: number | null): void;
      triggerMeow?(): void;
      triggerLevelClear?(level?: number): void;
      stepFrame?(dtSec?: number): void;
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
        : platformBridge.target === 'craft',
});
const input = createInputLayer({
  container,
  ui: uiStage,
  canvas,
  getExclusions: () => safeArea.getExclusions(),
  getDeviceInsets: () => safeArea.getDeviceInsets(),
});

function syncMobileActionLabels(): void {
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
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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
const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
const searchParams = new URLSearchParams(window.location.search);
const coverShotParam = searchParams.get('coverShot');
const coverMode: 'wide' | 'square' | 'auntie' | 'auntieTop' =
  coverShotParam === 'square' || coverShotParam === 'auntie' || coverShotParam === 'auntieTop'
    ? coverShotParam
    : 'wide';
const catPreviewParam = searchParams.get('catPreview');
const catAngleParam = searchParams.get('angle');
const headlessShotMode = Boolean(coverShotParam || (catPreviewParam && isCatId(catPreviewParam)));
type GlbBootCatId = 'yuzi' | 'lizi' | 'fantuan' | 'yuyuan';
const resolveGlbCatId = (id: string | null | undefined): GlbBootCatId =>
  id === 'lizi' || id === 'fantuan' || id === 'yuyuan' ? id : 'yuzi';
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
setLoadingStage(44, 'webgl-ready', L('正在摆好鱼摊和水果摊…', 'Setting up fish & fruit stalls…'));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.25, 220);

let viewportW = Math.max(1, container.clientWidth);
let viewportH = Math.max(1, container.clientHeight);
// 高清渲染：按设备原生像素比，小屏 / 宿主放大显示时超采样，掉帧时自适应回收（见 display/render-quality.ts）
const renderQuality = new RenderQuality();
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

let game: CatGoingOutGame | null = null;
let uiController: GameUiController | null = null;
let busyPlaying = false;
let vendorUpgradePending = false;
let lastVendorUpgrade = -Infinity;
let backgroundVendorsPending = false;
let heavyPreloadTimer = 0;
let finaleWarmRequested = false;

// 关卡前规则演示视频：首屏揭幕后后台预加载为 Blob URL，确保切关弹窗秒播；若尚未缓存完则在视频框内展示清晰 Loading。
const PATROL_VIDEO_URLS = [wallElectric, patrolPush, patrolDrop, patrolStun, patrolEnd] as const;
const patrolVideoBlobUrls = new Map<string, string>();
const patrolVideoLoads = new Map<string, Promise<string>>();

function ensurePatrolVideoUrl(rawUrl: string): Promise<string> {
  const cached = patrolVideoBlobUrls.get(rawUrl);
  if (cached) return Promise.resolve(cached);
  const inflight = patrolVideoLoads.get(rawUrl);
  if (inflight) return inflight;
  const req = fetch(rawUrl)
    .then((res) => (res.ok ? res.blob() : null))
    .then((blob) => {
      if (!blob || isDisposed) return rawUrl;
      const typedBlob = blob.type && blob.type.startsWith('video/') ? blob : new Blob([blob], { type: 'video/mp4' });
      const objUrl = URL.createObjectURL(typedBlob);
      patrolVideoBlobUrls.set(rawUrl, objUrl);
      return objUrl;
    })
    .catch(() => rawUrl);
  patrolVideoLoads.set(rawUrl, req);
  return req;
}

function preloadAllPatrolVideos(): void {
  for (const url of PATROL_VIDEO_URLS) {
    if (isDisposed) return;
    void ensurePatrolVideoUrl(url);
  }
}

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
  if (level === 1) {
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
  if (matchStageRange ? level >= 10 : level === 10) {
    return {
      key: 'lv10',
      video: patrolEnd,
      title: L('最后一关要小心', 'The final stage'),
      text: L('第 10 关：碰到挑担阿姨，本局立即结束。', 'Stage 10: a collision ends the run.'),
    };
  }
  return null;
}

let patrolDemoOpen = false;
let dismissActivePatrolDemo: (() => void) | null = null;

function openPatrolDemoModal(
  spec: RuleDemoSpec,
  mode: 'pre-start' | 'manual-review',
  onDone: () => void,
): void {
  if (patrolDemoOpen) return;
  patrolDemoOpen = true;
  const overlay = document.createElement('div');
  overlay.className = 'patrol-demo';
  overlay.dataset.qa = 'patrol-demo';
  overlay.dataset.mode = mode === 'manual-review' ? 'review' : 'pre-start';
  const cachedUrl = patrolVideoBlobUrls.get(spec.video);
  overlay.innerHTML = `
    <div class="patrol-demo-card" role="dialog" aria-modal="true" aria-labelledby="patrol-demo-title">
      <div class="patrol-demo-title" id="patrol-demo-title"></div>
      <div class="patrol-demo-media${cachedUrl ? '' : ' is-loading'}" data-role="patrol-demo-media">
        <video muted playsinline webkit-playsinline="true" preload="auto"></video>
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
  const loadingText = overlay.querySelector<HTMLSpanElement>('.patrol-demo-loading-text')!;
  const video = overlay.querySelector('video')!;
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.loop = mode === 'manual-review';
  const close = overlay.querySelector('button')!;
  overlay.querySelector('.patrol-demo-title')!.textContent = spec.title;
  loadingText.textContent = L('正在加载演示画面…', 'Loading preview…');
  overlay.querySelector('p')!.textContent = spec.text;
  close.textContent = mode === 'manual-review'
    ? L('知道了，继续', 'Got it, resume')
    : L('知道了，开始', 'Got it, start');

  const setMediaLoading = (loading: boolean): void => {
    mediaWrap.classList.toggle('is-loading', loading);
  };
  let finished = false;
  let fallbackTimer = 0;
  let loadingDelayTimer = 0;
  let triedRawFallback = false;
  const onKey = (event: KeyboardEvent) => {
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); finish(); }
  };
  const clearTimers = () => {
    if (fallbackTimer) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = 0;
    }
    if (loadingDelayTimer) {
      window.clearTimeout(loadingDelayTimer);
      loadingDelayTimer = 0;
    }
  };
  const cleanupOverlay = () => {
    clearTimers();
    video.pause();
    close.blur();
    if (document.activeElement instanceof HTMLElement && overlay.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
    patrolDemoOpen = false;
    if (dismissActivePatrolDemo === forceDismiss) {
      dismissActivePatrolDemo = null;
    }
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
    clearTimers();
    setMediaLoading(false);
  };
  close.addEventListener('click', finish);
  video.addEventListener('loadeddata', markVideoReady);
  video.addEventListener('canplay', markVideoReady);
  video.addEventListener('playing', markVideoReady);
  video.addEventListener('timeupdate', () => {
    if (video.currentTime > 0 || video.readyState >= 2) markVideoReady();
  });
  video.addEventListener('waiting', () => {
    if (!finished && video.readyState < 3) setMediaLoading(true);
  });
  if (mode === 'pre-start') {
    video.addEventListener('ended', finish, { once: true });
  }
  video.addEventListener('error', () => {
    if (!triedRawFallback && video.src !== spec.video) {
      triedRawFallback = true;
      video.src = spec.video;
      video.load();
      void video.play().catch(() => setMediaLoading(false));
      return;
    }
    setMediaLoading(false);
    finish();
  });
  window.addEventListener('keydown', onKey, true);
  uiStage.layer('modal').append(overlay);

  const startPlayback = (srcUrl: string): void => {
    if (finished) return;
    video.src = srcUrl;
    video.load();
    if (video.readyState >= 2) {
      markVideoReady();
    } else if (cachedUrl) {
      // 已命中内存缓存的视频通常 1~2 帧内即可解码；若设备较慢超过 140ms 仍未出帧再显示 Loading，避免一闪而过的转圈
      loadingDelayTimer = window.setTimeout(() => {
        if (!finished && video.readyState < 2) setMediaLoading(true);
      }, 140);
    }
    if (srcUrl !== spec.video) {
      fallbackTimer = window.setTimeout(() => {
        if (!finished && !triedRawFallback && video.readyState < 2) {
          triedRawFallback = true;
          video.src = spec.video;
          video.load();
          void video.play().catch(() => setMediaLoading(false));
        }
      }, 2200);
    }
    void video.play().catch(() => {
      markVideoReady();
      /* 手动关闭仍可进入/继续游戏。 */
    });
  };
  if (cachedUrl) {
    startPlayback(cachedUrl);
  } else {
    void ensurePatrolVideoUrl(spec.video).then(startPlayback);
  }
  close.focus();
}

function showPatrolDemo(level: number, start: () => void): void {
  if (patrolDemoOpen) return;
  const spec = getRuleDemoSpec(level, false);
  if (!spec || seenRuleDemos.has(spec.key)) {
    start();
    return;
  }
  openPatrolDemoModal(spec, 'pre-start', start);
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
  if (appliedW === viewportW && appliedH === viewportH && currentDpr === dpr) return;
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
  input.updateLayout();
  uiController?.updateLayout(vw, vh);
  game?.refreshCamera();
}

uiController = new GameUiController(container, uiStage, safeArea, platform, input, leaderboardService, {
  onStart: (level) => {
    const selected = level === undefined ? progression.getState().currentLevel : progression.selectLevel(level);
    showPatrolDemo(selected, () => game?.startRun(selected));
  },
  onStartEndless: () => {
    showPatrolDemo(0, () => game?.startEndlessRun());
  },
  onPreviewLevel: (level) => {
    game?.setSelectedLevel(level);
  },
  onRestart: () => {
    dismissActivePatrolDemo?.();
    isRuleDemoPaused = false;
    game?.setUserPaused(false);
    game?.restartRun();
  },
  onNextLevel: () => {
    const level = Math.min(10, (game?.getProbeSnapshot(viewportW, viewportH, currentDpr).game.level ?? 0) + 1);
    showPatrolDemo(level, () => game?.startNextLevel());
  },
  onReturnTitle: () => {
    dismissActivePatrolDemo?.();
    isRuleDemoPaused = false;
    game?.setUserPaused(false);
    game?.returnToTitle();
  },
  onOpenRuleDemo: () => openRuleDemoFromHud(),
  onReload: () => window.location.reload(),
  onToggleSound: () => game?.toggleMuted() ?? false,
  onPreloadCat: (catId) => {
    if (catId !== 'yunduo') void preloadCatGlb(catId, maxAnisotropy);
  },
  onEnsureCatReady: async (catId) => {
    if (catId === 'yunduo' || isCatGlbReady(catId)) return true;
    const loaded = await ensureCatGlbReady(catId, maxAnisotropy, 8000);
    if (loaded && !isDisposed) game?.upgradeYuziToGlbIfActive(catId);
    return loaded;
  },
  onSelectCat: (catId) => {
    if (!CAT_SHOP_ENABLED) return false;
    const ok = progression.selectCat(catId);
    if (ok) {
      game?.setCat(catId, true);
      if (catId !== 'yunduo' && !isCatGlbReady(catId)) {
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
      if (catId !== 'yunduo' && !isCatGlbReady(catId)) {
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
    dismissActivePatrolDemo?.();
    isRuleDemoPaused = false;
    isUserPaused = false;
    lastTs = performance.now();
    game?.exitRunWithSettlement();
  },
  onEndingVideoState: (playing) => {
    if (playing) {
      game?.pauseAudioForVideo();
    } else {
      game?.resumeAudioAfterVideo();
    }
  },
});

const triggerAchievement = (id: AchievementId): void => {
  if (!progression.unlockAchievement(id)) return;
  platformBridge.unlockAchievement?.(id);
  uiController?.showAchievementToast(id);
  game?.playAchievementSound();
};

setLoadingStage(54, 'building-scene', L('正在给白墙防盗网擦亮…', 'Polishing the white security bars…'));
const initialProgress = progression.getState();
game = new CatGoingOutGame(
  scene,
  camera,
  gameConfig as GameConfig,
  input,
  {
    onHudUpdate: (hud) => {
      if (lastPhase !== hud.phase) { lastPhase = hud.phase; shadowClock.reset(); }
      busyPlaying = hud.phase === 'playing' && hud.startCountdown <= 0;
      uiController?.update(hud);
    },
    onToast: (toast) => uiController?.showToast(toast),
    isBankDeliveryInFlight: () => uiController?.isBankDeliveryInFlight() ?? false,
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
    onLevelCleared: (level, runFishEaten, clearTimeMs) => {
      const rec = progression.recordLevelCleared(level, runFishEaten, clearTimeMs);
      const latest = progression.getState();
      platformBridge.trackEvent?.('level_cleared', {
        level,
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
        duration_ms: Math.floor(elapsedMs),
        score: runFishEaten,
        result: 'completed',
      });
      if (runFishEaten >= 10) triggerAchievement('endless_10');
      return rec;
    },
    onRunFinished: (runFishEaten) => {
      progression.flushRunCheckpoint(runFishEaten);
    },
    getProgress: () => progression.getState(),
  },
  {
    maxAnisotropy,
    initialCatId: CAT_SHOP_ENABLED ? initialProgress.selectedCat : DEFAULT_CAT_ID,
    catShopEnabled: CAT_SHOP_ENABLED,
  },
);
game.applySettings(uiController.getSettings());
uiController.setSoundMuted(game.isMuted());
uiController.setPlayerName(platformBridge.getPlayerName());
uiController.setProgressState(initialProgress);

// 云存档异步读回或关卡/鲜鱼变更后，同步重建 UI 与 3D 出战猫咪
const unsubProgress = progression.subscribe((state) => {
  uiController?.setProgressState(state);
  game?.syncProgressFromStore();
  if (CAT_SHOP_ENABLED && state.selectedCat !== 'yunduo' && !isCatGlbReady(state.selectedCat)) {
    void preloadCatGlb(state.selectedCat, maxAnisotropy).then((loaded) => {
      if (loaded && !isDisposed) game?.upgradeYuziToGlbIfActive(state.selectedCat);
    });
  }
  void leaderboardService.reportRecords(state);
});

// 新设备或迟到的平台身份也会上报本机已有纪录。
const unsubPlatformReport = platformBridge.onStateChange((state) => {
  uiController?.setPlayerName(platformBridge.getPlayerName());
  if (state === 'active') void leaderboardService.reportRecords(progression.getState());
});
void platformBridge.whenReady().then(() => {
  uiController?.setPlayerName(platformBridge.getPlayerName());
  return leaderboardService.reportRecords(progression.getState());
});
const unsubHostMute = platformBridge.onHostMute?.((muted) => {
  game?.setHostMuted(muted);
});
const unsubHostPause = platformBridge.onHostPause?.((paused) => {
  if (isHostPaused === paused) return;
  isHostPaused = paused;
  if (paused) {
    input.resetInputs();
    game?.suspendForBackground();
  } else {
    lastTs = performance.now();
    renderQuality.restartWarmup();
    if (!isPageHidden && !isContextLost && !isUserPaused && !isRuleDemoPaused) {
      game?.resumeFromBackground();
      applyViewSize();
    }
  }
});
const unsubLocale = subscribeLocale(() => {
  syncMobileActionLabels();
  uiController?.applyLocale();
  game?.refreshHudForLocale();
});
setLoadingStage(62, 'scene-ready', L('哈基米正在压腿热身…', 'The orange cat is stretching those paws…'));

const resizeObserver = new ResizeObserver(applyViewSize);
resizeObserver.observe(container);
window.addEventListener('resize', applyViewSize);
window.visualViewport?.addEventListener('resize', applyViewSize);
applyViewSize();

// 全平台首次交互安全解锁音频（轻量捕获，不阻止默认行为也不抢触点；兼容 iOS Safari / WebView）
const onFirstUserGesture = (): void => {
  game?.unlockAudio();
};
window.addEventListener('pointerdown', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('touchstart', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('touchend', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('click', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('keydown', onFirstUserGesture, { capture: true, passive: true });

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
  lastTs = performance.now();
  renderQuality.restartWarmup();
  uiController?.setContextLost(false);
  applyViewSize();
  if (!isPageHidden && !isHostPaused && !isUserPaused && !isRuleDemoPaused) {
    game?.resumeFromBackground();
  }
};

document.addEventListener('visibilitychange', onVisibilityChange);
window.addEventListener('pagehide', onPageHide);
canvas.addEventListener('webglcontextlost', onContextLost);
canvas.addEventListener('webglcontextrestored', onContextRestored);

// 显式安装真实玩法观测探针
window.__GAME_PROBE__ = {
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
  setDebugMouthOpen(value: number | null): void {
    game?.setDebugMouthOpen(value);
    if (game) {
      game.update(0.016);
      renderer.render(scene, camera);
    }
  },
  triggerMeow(): void {
    game?.debugTriggerMeow();
  },
  triggerLevelClear(level?: number): void {
    game?.debugTriggerLevelClear(level);
  },
  stepFrame(dtSec = 1 / 60): void {
    if (!game) return;
    input.sample();
    game.update(dtSec);
    input.endFrame();
    renderer.render(scene, camera);
    game.markFrameRendered();
  },
};

function renderLoop(now: number): void {
  if (isPageHidden || isHostPaused || isUserPaused || isRuleDemoPaused || isContextLost) {
    lastTs = now;
    rafId = requestAnimationFrame(renderLoop);
    return;
  }

  const frameMs = now - lastTs;
  const dt = Math.max(0, frameMs / 1000);
  lastTs = now;
  if (renderQuality.sampleFrame(frameMs)) applyRendererResolution();

  if (backgroundVendorsPending && !getLoadingState().visible) {
    backgroundVendorsPending = false;
    void preloadSecondaryUiAssets(uiStage.root);
    void preloadCatShopAssets();
    scheduleHeavyBackgroundPreloads();
  }
  // 模型回调只标记；普通模式每帧至多替换一个角色，忙帧先让给操作，低帧率时仍能逐个完成。
  if (vendorUpgradePending && (!busyPlaying || frameMs < 18 || now - lastVendorUpgrade >= 250)) {
    vendorUpgradePending = game!.upgradeVendorsToGlb(1) > 0;
    lastVendorUpgrade = now;
  }
  input.sample();
  game!.update(dt, now);
  input.endFrame();

  // 奔跑时猫和脚边投影必须来自同一帧。静态机位仍可在高刷时复用阴影。
  renderer.shadowMap.autoUpdate = lastPhase === 'playing' || shadowClock.due(frameMs);
  renderer.render(scene, camera);
  renderer.shadowMap.autoUpdate = true; // 单步、截图和其它显式绘制始终获得当前阴影
  game!.markFrameRendered();
  preview.afterRender();

  rafId = requestAnimationFrame(renderLoop);
}

// 同步提交首帧并通知预览就绪（保留平台 markReady 时序，同时结束内联 Loading 揭幕）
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

input.sample();
game.update(0);
input.endFrame();
renderer.render(scene, camera);
game.markFrameRendered();
preview.afterRender();

// 首帧已完成预热；不在不透明的加载幕布下循环更新、绘制整条街道。
let isDisposed = false;
let bootPreloadTimer = 0;
let heavyBackgroundStarted = false;
const startBackgroundVendorPreload = (): Promise<void> =>
  preloadRemainingVendorGlbs(maxAnisotropy, syncVendorGlbModels, () => isDisposed);

function scheduleHeavyBackgroundPreloads(): void {
  if (heavyBackgroundStarted || isDisposed || headlessShotMode) return;
  heavyBackgroundStarted = true;
  const runHeavy = () => {
    if (isDisposed || !game) return;
    preloadAllPatrolVideos();
    void game.preloadMarketProps(maxAnisotropy);
    void startBackgroundVendorPreload();
  };
  const softWait = new Promise<void>((resolve) => {
    heavyPreloadTimer = window.setTimeout(resolve, 1500);
  });
  void Promise.race([bootMusicPromise.then(() => undefined), softWait]).then(() => {
    window.clearTimeout(heavyPreloadTimer);
    heavyPreloadTimer = 0;
    runHeavy();
  });
}

const assetPreload = headlessShotMode
  ? {
      ready: Promise.all([
        game.preloadMarketProps(maxAnisotropy),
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
      extraTasks: [
        bootCatGlbPromise.then((loaded) => {
          if (!isDisposed) syncBootCatGlbModel(loaded);
        }),
        coreVendorGlbPromise.then(syncVendorGlbModels),
        Promise.race([
          bootMusicPromise.then(() => undefined),
          new Promise<void>((resolve) => {
            bootPreloadTimer = window.setTimeout(resolve, 4500);
          }),
        ]).finally(() => {
          window.clearTimeout(bootPreloadTimer);
          bootPreloadTimer = 0;
        }),
      ],
      timeoutMs: 15000,
      onProgress: (loaded, total) => {
        if (isDisposed) return;
        const pct = 64 + Math.round((loaded / Math.max(1, total)) * 32);
        setLoadingStage(
          pct,
          'loading-assets',
          L(
            `正在加载立体卡片与街巷素材 (${loaded}/${total})…`,
            `Loading 3D cards & alley art (${loaded}/${total})…`,
          ),
        );
      },
    });

void assetPreload.ready.then(() => {
  if (isDisposed) return;
  if (vendorUpgradePending) vendorUpgradePending = game!.upgradeVendorsToGlb(1) > 0;
  if (!isContextLost) {
    renderer.render(scene, camera);
    game?.markFrameRendered();
    preview.afterRender();
  }
  setLoadingStage(98, 'assets-ready', L('新鲜鱼摊已开张！', 'Fresh fish stalls are open!'));
  preview.markReady();
  finishLoadingScreen();
  lastTs = performance.now();
  rafId = requestAnimationFrame(renderLoop);
  if (!headlessShotMode) {
    backgroundVendorsPending = true;
    void preloadSecondaryUiAssets(uiStage.root);
    void preloadCatShopAssets();
    game?.startTitleMusic();
  }
});

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => {
    isDisposed = true;
    window.clearTimeout(bootPreloadTimer);
    window.clearTimeout(heavyPreloadTimer);
    dismissActivePatrolDemo?.();
    for (const url of patrolVideoBlobUrls.values()) {
      URL.revokeObjectURL(url);
    }
    patrolVideoBlobUrls.clear();
    patrolVideoLoads.clear();
    assetPreload.dispose();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    window.removeEventListener('resize', applyViewSize);
    window.visualViewport?.removeEventListener('resize', applyViewSize);
    window.removeEventListener('pointerdown', onFirstUserGesture, { capture: true });
    window.removeEventListener('touchstart', onFirstUserGesture, { capture: true });
    window.removeEventListener('touchend', onFirstUserGesture, { capture: true });
    window.removeEventListener('click', onFirstUserGesture, { capture: true });
    window.removeEventListener('keydown', onFirstUserGesture, { capture: true });
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    delete window.__GAME_PROBE__;
    unsubProgress();
    unsubPlatformReport();
    unsubHostMute?.();
    unsubHostPause?.();
    unsubLocale();
    uiController?.dispose();
    game?.dispose();
    input.dispose();
    safeArea.dispose();
    uiStage.dispose();
    preview.dispose();
    progression.dispose();
    platformBridge.dispose();
    renderer.dispose();
    canvas.remove();
  });
}
