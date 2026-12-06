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
import { PlayerProgression } from './progression';
import { GameLeaderboardService } from './leaderboard-service';
import { CatGoingOutGame } from './game';
import { preloadYuziGlb } from './yuzi-glb';
import { preloadCoreVendorGlbs, preloadRemainingVendorGlbs } from './vendor-glb';
import { CAT_SHOP_ENABLED, GameUiController } from './ui';
import { preloadGameVisualAssets } from './ui/asset-preloader';
import { failLoadingScreen, finishLoadingScreen, getLoadingState, setLoadingStage } from './loading';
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
  input.setActionLabel('dropWall', L('下墙', 'Drop'));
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
const yuziGlbPromise = preloadYuziGlb(maxAnisotropy);
// 首页可见的卖鱼商贩和扫把属于关键资源；其余四位等封面显示后逐个加载。
const coreVendorGlbPromise = preloadCoreVendorGlbs(maxAnisotropy);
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
let isContextLost = false;
let rafId = 0;
let lastTs = performance.now();

let game: CatGoingOutGame | null = null;
let uiController: GameUiController | null = null;
let busyPlaying = false;
let vendorUpgradePending = false;
let lastVendorUpgrade = -Infinity;
let backgroundVendorsPending = false;
let finaleWarmRequested = false;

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
    if (level !== undefined) {
      progression.selectLevel(level);
    }
    game?.startRun(level);
  },
  onStartEndless: () => {
    game?.startEndlessRun();
  },
  onPreviewLevel: (level) => {
    game?.setSelectedLevel(level);
  },
  onRestart: () => game?.restartRun(),
  onNextLevel: () => game?.startNextLevel(),
  onReturnTitle: () => game?.returnToTitle(),
  onReload: () => window.location.reload(),
  onToggleSound: () => game?.toggleMuted() ?? false,
  onShopShowcaseChange: (open, previewCatId) => {
    if (!CAT_SHOP_ENABLED && open) return;
    game?.setShopShowcase(open, previewCatId);
  },
  onShopSpinPreview: () => {
    if (!CAT_SHOP_ENABLED) return;
    game?.spinShopShowcase();
  },
  onSelectCat: (catId) => {
    if (!CAT_SHOP_ENABLED) return false;
    const ok = progression.selectCat(catId);
    if (ok) game?.setCat(catId, true);
    return ok;
  },
  onRedeemCat: (catId) => {
    if (!CAT_SHOP_ENABLED) return { ok: false, reason: 'not_for_sale', catId };
    const res = progression.redeemCat(catId);
    if (res.ok) game?.setCat(catId, true);
    return res;
  },
  onEndingVideoState: (playing) => {
    if (playing) {
      game?.pauseAudioForVideo();
    } else {
      game?.resumeAudioAfterVideo();
    }
  },
});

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
    onLevelCleared: (level, runFishEaten, clearTimeMs) => {
      const rec = progression.recordLevelCleared(level, runFishEaten, clearTimeMs);
      const latest = progression.getState();
      platformBridge.trackEvent?.('level_cleared', {
        level,
        duration_ms: Math.floor(clearTimeMs),
        score: runFishEaten,
        result: 'completed',
      });
      if (level >= 1) platformBridge.unlockAchievement?.('stage_1_clear');
      if (level >= 5 || latest.highestLevelCleared >= 5) {
        platformBridge.unlockAchievement?.('stage_5_clear');
      }
      if (level >= 10 || latest.highestLevelCleared >= 10) {
        platformBridge.unlockAchievement?.('all_stages_clear');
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
uiController.setSoundMuted(game.isMuted());
uiController.setProgressState(initialProgress);

// 云存档异步读回或关卡/鲜鱼变更后，同步重建 UI 与 3D 出战猫咪
const unsubProgress = progression.subscribe((state) => {
  uiController?.setProgressState(state);
  game?.syncProgressFromStore();
  void leaderboardService.reportRecords(state);
});

// 新设备或迟到的平台身份也会上报本机已有纪录。
const unsubPlatformReport = platformBridge.onStateChange((state) => {
  if (state === 'active') void leaderboardService.reportRecords(progression.getState());
});
void platformBridge.whenReady().then(() => leaderboardService.reportRecords(progression.getState()));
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
    if (!isPageHidden && !isContextLost) {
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

// 全平台首次交互安全解锁音频（轻量捕获，不阻止默认行为也不抢触点；若自动播放被策略挂起则立刻补起封面 BGM）
const onFirstUserGesture = (): void => {
  game?.unlockAudio();
};
window.addEventListener('pointerdown', onFirstUserGesture, { capture: true, passive: true });
window.addEventListener('touchstart', onFirstUserGesture, { capture: true, passive: true });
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
    game?.resumeFromBackground();
    applyViewSize();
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
  game?.resumeFromBackground();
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
  if (isPageHidden || isHostPaused || isContextLost) {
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
    void game!.preloadMarketProps(maxAnisotropy);
    void startBackgroundVendorPreload();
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
const searchParams = new URLSearchParams(window.location.search);
const coverShotParam = searchParams.get('coverShot');
const coverMode: 'wide' | 'square' | 'auntie' | 'auntieTop' =
  coverShotParam === 'square' || coverShotParam === 'auntie' || coverShotParam === 'auntieTop'
    ? coverShotParam
    : 'wide';
const catPreviewParam = searchParams.get('catPreview');
const catAngleParam = searchParams.get('angle');
const headlessShotMode = Boolean(coverShotParam || (catPreviewParam && isCatId(catPreviewParam)));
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
const syncYuziGlbModel = (loaded: boolean): void => {
  if (!loaded || !game) return;
  if (game.upgradeYuziToGlbIfActive()) {
    if (coverShotParam) {
      game.setupCoverShowcase(coverMode);
    } else if (catPreviewParam === 'yuzi') {
      const angle =
        catAngleParam === 'side' || catAngleParam === 'back' || catAngleParam === 'wall'
          ? catAngleParam
          : 'front';
      game.setupCatInspection('yuzi', angle);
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
const startBackgroundVendorPreload = (): Promise<void> =>
  preloadRemainingVendorGlbs(maxAnisotropy, syncVendorGlbModels, () => isDisposed);

const assetPreload = headlessShotMode
  ? {
      ready: Promise.all([
        game.preloadMarketProps(maxAnisotropy),
        yuziGlbPromise
          .then((loaded) => {
            if (!isDisposed) syncYuziGlbModel(loaded);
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
        yuziGlbPromise.then((loaded) => {
          if (!isDisposed) syncYuziGlbModel(loaded);
        }),
        coreVendorGlbPromise.then(syncVendorGlbModels),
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
  setLoadingStage(98, 'assets-ready', L('发现金圈鱼摊！', 'Spotted a gold-ring fish stall!'));
  preview.markReady();
  finishLoadingScreen();
  lastTs = performance.now();
  rafId = requestAnimationFrame(renderLoop);
  if (!headlessShotMode) {
    backgroundVendorsPending = true;
    game?.startTitleMusic();
  }
});

if (import.meta.hot) {
  import.meta.hot.accept();
  import.meta.hot.dispose(() => {
    isDisposed = true;
    assetPreload.dispose();
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    window.removeEventListener('resize', applyViewSize);
    window.visualViewport?.removeEventListener('resize', applyViewSize);
    window.removeEventListener('pointerdown', onFirstUserGesture, { capture: true });
    window.removeEventListener('touchstart', onFirstUserGesture, { capture: true });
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
