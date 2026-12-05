import * as THREE from 'three';
import gameConfig from '../configs/game.json';
import './style.css';
import './ui/home-rank-3d.css';
import './ui/hud-v2.css';
import { createPlatformBridge } from './platform-bridge';
import { getLocale, initI18n, isOpenGameHosted, L, subscribeLocale } from './i18n';
import { initUiStage } from './display/ui-stage';
import { createSafeAreaManager } from './display/safe-area';
import { RenderQuality } from './display/render-quality';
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
  input.setActionLabel('wallLeft', L('左摆', 'Left'));
  input.setActionLabel('wallRight', L('右摆', 'Right'));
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
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
// three r185 起 PCFSoftShadowMap 已弃用并自动回退为 PCFShadowMap，显式使用以消除控制台警告（画面一致）
renderer.shadowMap.type = THREE.PCFShadowMap;
const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
const yuziGlbPromise = preloadYuziGlb(maxAnisotropy);
// 首屏同步预加载卖鱼大叔与木柄扫把（首页正前方摊位即见高清 3D 模型），其余 4 位商贩紧随后台并发热升级
const coreVendorGlbPromise = preloadCoreVendorGlbs(maxAnisotropy);
setLoadingStage(44, 'webgl-ready', L('正在摆好鱼摊和水果摊…', 'Setting up fish & fruit stalls…'));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.25, 220);

let viewportW = Math.max(1, container.clientWidth);
let viewportH = Math.max(1, container.clientHeight);
// 高清渲染：按设备原生像素比，小屏 / 宿主放大显示时超采样，掉帧时自适应回收（见 display/render-quality.ts）
const renderQuality = new RenderQuality();
let currentDpr = 1;
let isPageHidden = document.hidden;
let isHostPaused = false;
let isContextLost = false;
let rafId = 0;
let lastTs = performance.now();

let game: CatGoingOutGame | null = null;
let uiController: GameUiController | null = null;

function applyRendererResolution(): void {
  currentDpr = renderQuality.compute(viewportW, viewportH, window.devicePixelRatio || 1);
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(viewportW, viewportH);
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
    onHudUpdate: (hud) => uiController?.update(hud),
    onToast: (toast) => uiController?.showToast(toast),
    onFishEarned: (delta, runFishEaten, mode) => {
      progression.recordFishEarned(delta, runFishEaten);
      if (mode === 'endless') {
        if (progression.recordEndlessFishProgress(runFishEaten)) {
          void leaderboardService.reportEndlessBestFish(progression.getState().endlessBestFish);
        }
      }
    },
    onLevelCleared: (level, runFishEaten, clearTimeMs) => {
      const rec = progression.recordLevelCleared(level, runFishEaten, clearTimeMs);
      const latest = progression.getState();
      void leaderboardService.reportBestTimes(latest.levelBestTimesMs, latest.bestTotalClearMs);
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
      const latest = progression.getState();
      if (latest.endlessBestFish > 0) {
        void leaderboardService.reportEndlessBestFish(latest.endlessBestFish);
      }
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
});

// 身份就绪后将已有各关最快通关耗时、全通总用时及无限模式最高鱼数同步上报全服榜（失败不阻断游玩）
const syncLeaderboardOnActive = (): void => {
  const s = progression.getState();
  if (s.highestLevelCleared > 0 || Object.keys(s.levelBestTimesMs).length > 0) {
    void leaderboardService.reportBestTimes(s.levelBestTimesMs, s.bestTotalClearMs);
  }
  if (s.endlessBestFish > 0) {
    void leaderboardService.reportEndlessBestFish(s.endlessBestFish);
  }
};
void platformBridge.whenReady().then(() => {
  if (platformBridge.isReady()) syncLeaderboardOnActive();
});
const unsubPlatformReport = platformBridge.onStateChange((state) => {
  if (state === 'active') syncLeaderboardOnActive();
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

  input.sample();
  game!.update(dt);
  input.endFrame();

  renderer.render(scene, camera);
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
    renderer.render(scene, camera);
  }
};

const syncVendorGlbModels = (): void => {
  if (isDisposed || !game) return;
  if (game.upgradeVendorsToGlb() > 0) {
    if (coverShotParam) {
      game.setupCoverShowcase(coverMode);
    }
    if (!isContextLost) {
      renderer.render(scene, camera);
    }
  }
};

input.sample();
game.update(0);
input.endFrame();
renderer.render(scene, camera);
game.markFrameRendered();
preview.afterRender();

// 后台先起渲染循环预热着色器与 DPR，同时外层 #app-loading 严格等待所有关卡卡片/UI图片/字体/3D橘猫与核心商贩解码后再揭幕
rafId = requestAnimationFrame(renderLoop);

let isDisposed = false;
const startBackgroundVendorPreload = (): Promise<void> =>
  preloadRemainingVendorGlbs(maxAnisotropy, () => {
    syncVendorGlbModels();
  });

const assetPreload = headlessShotMode
  ? {
      ready: Promise.all([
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
      warmerHost: container,
      uiRoot: uiStage.root,
      extraTasks: [
        yuziGlbPromise.then((loaded) => {
          if (!isDisposed) syncYuziGlbModel(loaded);
        }),
        coreVendorGlbPromise.then(() => {
          syncVendorGlbModels();
          // 其余 4 位商贩紧随其后异步后台解码，绝不阻塞首屏揭幕
          void startBackgroundVendorPreload();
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
  if (!isContextLost) {
    renderer.render(scene, camera);
    game?.markFrameRendered();
    preview.afterRender();
  }
  setLoadingStage(98, 'assets-ready', L('发现金圈鱼摊！', 'Spotted a gold-ring fish stall!'));
  preview.markReady();
  finishLoadingScreen();
  if (!headlessShotMode) {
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
