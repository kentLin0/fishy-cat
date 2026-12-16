import {
  DEFAULT_CAT_ID,
  SHOP_CAT_LIST,
  getCatDefinition,
  type CatDefinition,
  type CatId,
} from '../cats';
import { getLocalizedCatCopy, L } from '../i18n';
import { normalizeKeyboardCode } from '../input/input-primitives';
import type { PlayerProgressState, RedeemResult, UpgradeTalentResult } from '../progression';
import {
  ALL_SHOP_TALENT_IDS,
  MAX_SHOP_TALENT_LEVEL,
  SHOP_TALENT_SPECS,
  createDefaultTalentLevels,
  getNextTalentCost,
  type ShopTalentId,
} from '../shop-talents';
import { hudIconHtml, uiGlyphSvg } from './hud-art';
import { VIRAL_UI_ART } from './home-art';

const SHOP_TALENT_ART: Readonly<Record<ShopTalentId, string>> = {
  bounty_plus: VIRAL_UI_ART.icoBogoFish,
  catnip_duration: VIRAL_UI_ART.icoCatnipPot,
  orange_stun: VIRAL_UI_ART.icoOrange,
  golden_chance: VIRAL_UI_ART.icoGoldfishBasket,
};
import yuziAvatar from '../assets/ui/shop/yuzi.webp';
import liziAvatar from '../assets/ui/shop/lizi.webp';
import fantuanAvatar from '../assets/ui/shop/fantuan.webp';
import yuyuanAvatar from '../assets/ui/shop/yuyuan.webp';
import yunduoAvatar from '../assets/ui/shop/yunduo.webp';
import backIcon from '../assets/ui/shop/back.webp';
import checkIcon from '../assets/ui/shop/check.webp';
import pawIcon from '../assets/ui/shop/paw.webp';
import shopBackgroundUrl from '../assets/ui/shop/shop-background.webp';
import yuziFigure from '../assets/ui/shop/figure-yuzi.webp';
import liziFigure from '../assets/ui/shop/figure-lizi.webp';
import fantuanFigure from '../assets/ui/shop/figure-fantuan.webp';
import yuyuanFigure from '../assets/ui/shop/figure-yuyuan.webp';
import yunduoFigure from '../assets/ui/shop/figure-yunduo.webp';
import { retryBrokenImages, runPausedQueue, waitImageDecoded } from './asset-preloader';

export interface CatShopHandlers {
  onSelectCat: (catId: CatId) => boolean;
  onRedeemCat: (catId: CatId) => RedeemResult;
  onUpgradeTalent?: (talentId: ShopTalentId) => UpgradeTalentResult;
  onPreloadCat?: (catId: CatId) => void;
  onEnsureCatReady?: (catId: CatId) => Promise<boolean>;
  onOpenAchievements?: () => void;
  onWatchFishPackAd?: () => Promise<boolean>;
  onVisibilityChange: () => void;
  onNotice: (text: string, tone: 'score' | 'warn' | 'boost') => void;
}

const SHOP_AVATARS: Partial<Record<CatId, string>> = {
  yuzi: yuziAvatar, lizi: liziAvatar,
  fantuan: fantuanAvatar, yuyuan: yuyuanAvatar, yunduo: yunduoAvatar,
};

const SHOP_FIGURES: Partial<Record<CatId, string>> = {
  yuzi: yuziFigure, lizi: liziFigure,
  fantuan: fantuanFigure, yuyuan: yuyuanFigure, yunduo: yunduoFigure,
};

const SHOP_PRELOAD_URLS: readonly string[] = [
  shopBackgroundUrl,
  yuziFigure,
  liziFigure,
  fantuanFigure,
  yuyuanFigure,
  yunduoFigure,
  yuziAvatar,
  liziAvatar,
  fantuanAvatar,
  yuyuanAvatar,
  yunduoAvatar,
  backIcon,
  checkIcon,
  pawIcon,
];

// 常驻持有已解码图片实例，避免浏览器在打开猫舍或切换猫咪时重复解码导致卡顿。
const preloadedShopImages: HTMLImageElement[] = [];
let shopPreloadPromise: Promise<void> | null = null;

function activateShopImg(img: HTMLImageElement): Promise<void> {
  const src = img.dataset.src;
  if (src) {
    img.dataset.retrySrc = src;
    img.src = src;
    delete img.dataset.src;
    if (!preloadedShopImages.includes(img)) {
      preloadedShopImages.push(img);
    }
  }
  if (img.complete && img.naturalWidth > 0) {
    return Promise.resolve();
  }
  return waitImageDecoded(img);
}

export function preloadCatShopAssets(shopRoot?: HTMLElement): Promise<void> {
  if (shopPreloadPromise) return shopPreloadPromise;
  const deferredImgs = shopRoot
    ? Array.from(shopRoot.querySelectorAll<HTMLImageElement>('img[data-src]'))
    : [];
  if (shopRoot && deferredImgs.length > 0) {
    const priorityOf = (img: HTMLImageElement): number => {
      if (img.dataset.role === 'shop-bg-img') return 0;
      if (img.classList.contains('shop-figure') && img.dataset.catId === DEFAULT_CAT_ID) return 1;
      if (img.classList.contains('shop-button-icon') || img.classList.contains('shop-cat-avatar')) return 2;
      if (img.classList.contains('shop-figure')) return 4;
      return 3;
    };
    deferredImgs.sort((a, b) => priorityOf(a) - priorityOf(b));
  }
  const remainingUrls = SHOP_PRELOAD_URLS.filter((url) =>
    shopRoot ? false : Boolean(url),
  );
  shopPreloadPromise = runPausedQueue(deferredImgs, 2, activateShopImg).then(() =>
    runPausedQueue(remainingUrls, 2, async (url) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      preloadedShopImages.push(img);
      await waitImageDecoded(img);
    }),
  );
  return shopPreloadPromise;
}

function renderCatAvatar(cat: CatDefinition): string {
  return `<span class="shop-avatar-frame"><img class="shop-cat-avatar" data-src="${SHOP_AVATARS[cat.id] ?? yuziAvatar}" alt="" draggable="false"></span>`;
}

/**
 * 猫舍角色展示与鲜鱼兑换界面（纯高清立绘预加载，零 3D 展示台切换闪烁）。
 */
export class CatShopOverlay {
  readonly root: HTMLDivElement;
  readonly drawer: HTMLDivElement;
  readonly headingEl: HTMLDivElement;
  readonly walletPillsEl: HTMLDivElement;

  private readonly handlers: CatShopHandlers;
  private readonly gridEl: HTMLDivElement;
  private readonly footerEl: HTMLDivElement;
  private readonly talentsPanelEl: HTMLDivElement;
  private readonly tabCatsBtn: HTMLButtonElement;
  private readonly tabTalentsBtn: HTMLButtonElement;
  private readonly talentCardMap = new Map<ShopTalentId, HTMLDivElement>();
  private readonly detailName: HTMLSpanElement;
  private readonly detailTagline: HTMLSpanElement;
  private readonly actionBtn: HTMLButtonElement;
  private readonly shadowEl: HTMLDivElement;
  private readonly figureLoader: HTMLDivElement;
  private readonly bgImg: HTMLImageElement;
  private readonly shopLoaderEl: HTMLDivElement;
  private readonly shopLoaderTextEl: HTMLSpanElement;
  private readonly adFishBtn: HTMLButtonElement;
  private readonly adFishLabelEl: HTMLSpanElement;
  private readonly cardMap = new Map<CatId, HTMLButtonElement>();
  private readonly figureMap = new Map<CatId, HTMLImageElement>();

  private visible = false;
  private activeTab: 'cats' | 'talents' = 'cats';
  private previewCatId: CatId = DEFAULT_CAT_ID;
  private switchTimer = 0;
  private openLoadToken = 0;
  private busyAction = false;
  private rewardedAdAvailable = false;
  private rewardedAdBusy = false;
  private unlockedAchCount = 0;
  private totalAchCount = 9;
  private progress: PlayerProgressState = {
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

  constructor(parent: HTMLElement, handlers: CatShopHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'shop-stage hidden';
    this.root.innerHTML = `
      <img class="shop-bg-img" data-role="shop-bg-img" data-src="${shopBackgroundUrl}" alt="" draggable="false" decoding="async" />
      <div class="shop-topbar" data-role="shop-topbar">
        <div class="shop-heading" data-role="shop-heading"><button type="button" class="shop-back-btn" data-qa="shop-close" aria-label="返回"><img class="shop-button-icon" data-src="${backIcon}" alt="">返回</button><h1 class="shop-title" data-role="shop-title">猫舍</h1></div>
        <div class="shop-wallet-pills" data-role="shop-wallet-pills" aria-label="我的鲜鱼">
          <span class="wallet-pill shop-rank-pill" data-role="shop-hoarder-rank"></span>
          <span class="wallet-pill wallet-balance" data-role="shop-balance-wrap">${hudIconHtml('fish', 'chip-ico')} 可用 <b data-role="shop-balance">0</b> 条</span>
          <button type="button" class="shop-ad-fish-btn hidden" data-qa="shop-ad-fish">
            <span class="ad-play-badge" aria-hidden="true">▶</span>
            <span data-role="shop-ad-fish-label">观看激励视频 +10 鲜鱼</span>
          </button>
        </div>
      </div>
      <div class="shop-loading-overlay hidden" data-role="shop-loading" data-qa="shop-loading" role="status" aria-live="polite">
        <div class="home-stage-loading-card shop-loading-card">
          <div class="home-stage-loading-ring">
            <span class="ui-warm-spinner is-lg" aria-hidden="true"></span>
            <span class="home-stage-loading-paw" aria-hidden="true">${uiGlyphSvg('paw', 'home-loading-paw-svg')}</span>
          </div>
          <span class="home-stage-loading-text" data-role="shop-loading-text">正在布置猫舍…</span>
        </div>
      </div>
      <div class="shop-viewport-hit" data-role="shop-figure-stage">
        <div class="shop-figure-shadow" aria-hidden="true"></div>
        <div class="shop-figure-loader hidden" data-role="shop-figure-loader" aria-hidden="true">
          <div class="home-stage-loading-ring">
            <span class="ui-warm-spinner is-lg"></span>
            <span class="home-stage-loading-paw">${uiGlyphSvg('paw', 'home-loading-paw-svg')}</span>
          </div>
        </div>
      </div>
      <div class="shop-drawer" data-role="shop-drawer">
        <div class="shop-drawer-head-row">
          <div class="shop-roster-title"><img data-src="${pawIcon}" alt=""><span data-role="shop-roster-title">选择伙伴</span></div>
          <div class="shop-tabs-bar" role="tablist" aria-label="猫舍分页">
            <button type="button" class="shop-tab-btn is-active" role="tab" aria-selected="true" data-qa="shop-tab-cats">${uiGlyphSvg('cat', 'shop-tab-ico')}<span>选猫出战</span></button>
            <button type="button" class="shop-tab-btn" role="tab" aria-selected="false" data-qa="shop-tab-talents">${uiGlyphSvg('bolt', 'shop-tab-ico')}<span>永久小天赋</span></button>
          </div>
        </div>
        <div class="shop-grid" data-role="shop-grid" role="listbox" aria-label="猫咪角色列表"></div>
        <div class="shop-talents-panel hidden" data-role="shop-talents-panel"></div>
        <div class="shop-footer" data-role="shop-footer">
          <div class="shop-detail">
            <span class="shop-detail-name" data-role="shop-detail-name">01 柚子 · 元气胖橘</span>
            <span class="shop-detail-tagline" data-role="shop-detail-tagline"></span>
          </div>
          <button type="button" class="primary-btn shop-action-btn" data-qa="shop-action">当前出战中</button>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.bgImg = this.root.querySelector<HTMLImageElement>('[data-role="shop-bg-img"]')!;
    this.shopLoaderEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-loading"]')!;
    this.shopLoaderTextEl = this.root.querySelector<HTMLSpanElement>('[data-role="shop-loading-text"]')!;
    this.adFishBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-ad-fish"]')!;
    this.adFishLabelEl = this.adFishBtn.querySelector<HTMLSpanElement>('[data-role="shop-ad-fish-label"]')!;
    this.drawer = this.root.querySelector<HTMLDivElement>('[data-role="shop-drawer"]')!;
    this.headingEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-heading"]')!;
    this.walletPillsEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-wallet-pills"]')!;
    const figureStage = this.root.querySelector<HTMLDivElement>('[data-role="shop-figure-stage"]')!;
    this.shadowEl = figureStage.querySelector<HTMLDivElement>('.shop-figure-shadow')!;
    this.figureLoader = figureStage.querySelector<HTMLDivElement>('[data-role="shop-figure-loader"]')!;
    this.gridEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-grid"]')!;
    this.footerEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-footer"]')!;
    this.talentsPanelEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-talents-panel"]')!;
    this.tabCatsBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-tab-cats"]')!;
    this.tabTalentsBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-tab-talents"]')!;
    this.detailName = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-name"]')!;
    this.detailTagline = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-tagline"]')!;
    this.actionBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-action"]')!;

    this.tabCatsBtn.addEventListener('click', () => this.switchTab('cats'));
    this.tabTalentsBtn.addEventListener('click', () => this.switchTab('talents'));

    for (const talentId of ALL_SHOP_TALENT_IDS) {
      const talentArtUrl = SHOP_TALENT_ART[talentId];
      const item = document.createElement('div');
      item.className = 'shop-talent-card';
      item.dataset.talentId = talentId;
      item.innerHTML = `
        <div class="shop-talent-head">
          <img class="shop-talent-ico-img" data-src="${talentArtUrl}" alt="" loading="lazy" decoding="async" draggable="false" />
          <div class="shop-talent-meta">
            <strong class="shop-talent-name" data-role="talent-name"></strong>
            <span class="shop-talent-lv" data-role="talent-lv">Lv.0/5</span>
          </div>
        </div>
        <p class="shop-talent-desc" data-role="talent-desc"></p>
        <div class="shop-talent-pips" data-role="talent-pips" aria-hidden="true"></div>
        <button type="button" class="shop-talent-buy-btn" data-qa="shop-talent-${talentId}">强化</button>
      `;
      const buyBtn = item.querySelector<HTMLButtonElement>(`[data-qa="shop-talent-${talentId}"]`)!;
      buyBtn.addEventListener('click', () => this.handleUpgradeTalent(talentId));
      this.talentsPanelEl.append(item);
      this.talentCardMap.set(talentId, item);
    }

    // 全部公开猫咪立绘先挂 data-src 延后按需加载，切换时只切显隐类名，实现零卡顿秒切。
    for (const cat of SHOP_CAT_LIST) {
      const fig = document.createElement('img');
      fig.className = 'shop-figure';
      fig.dataset.src = SHOP_FIGURES[cat.id] ?? yuziFigure;
      fig.alt = '';
      fig.draggable = false;
      fig.decoding = 'async';
      fig.dataset.catId = cat.id;
      figureStage.append(fig);
      this.figureMap.set(cat.id, fig);
    }

    const closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-close"]')!;
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.close();
    });

    this.actionBtn.addEventListener('click', () => {
      this.actionBtn.blur();
      this.handlePrimaryAction();
    });
    this.adFishBtn.addEventListener('click', () => {
      this.adFishBtn.blur();
      void this.handleWatchFishPackAd();
    });

    // 仅渲染公开猫舍列表（SHOP_CAT_LIST 不含 05 云朵）
    for (const cat of SHOP_CAT_LIST) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'shop-cat-card';
      card.dataset.catId = cat.id;
      card.dataset.qa = `shop-cat-${cat.id}`;
      card.setAttribute('role', 'option');
      card.innerHTML = `
        ${renderCatAvatar(cat)}
        <div class="shop-card-meta">
          <span class="shop-cat-name"><small>${cat.code}</small> ${cat.name}</span>
          <span class="shop-cat-breed">${cat.breedLabel}</span>
          <span class="shop-cat-badge" data-role="cat-badge"></span>
        </div>
        <img class="shop-card-check" data-src="${checkIcon}" alt="">
      `;
      card.addEventListener('click', () => {
        card.blur();
        this.previewCat(cat.id);
      });
      this.gridEl.append(card);
      this.cardMap.set(cat.id, card);
    }

    window.addEventListener('keydown', this.onKeyDown);
    this.renderState();
  }

  isVisible(): boolean {
    return this.visible;
  }

  isPreviewingActiveCat(): boolean {
    return (
      this.progress.unlockedCats.includes(this.previewCatId) &&
      this.progress.selectedCat === this.previewCatId
    );
  }

  getListedCatIds(): CatId[] {
    return SHOP_CAT_LIST.map((c) => c.id);
  }

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    if (!this.visible) {
      // 未打开猫舍时，默认聚焦当前出战的公开猫
      this.previewCatId = SHOP_CAT_LIST.some((c) => c.id === state.selectedCat)
        ? state.selectedCat
        : DEFAULT_CAT_ID;
    }
    this.renderState();
  }

  setUnlockedAchievementsCount(unlocked: number, total = 9): void {
    this.unlockedAchCount = Math.max(0, unlocked);
    this.totalAchCount = Math.max(1, total);
    if (this.visible) this.renderState();
  }

  setRewardedAdAvailable(available: boolean): void {
    this.rewardedAdAvailable = Boolean(available);
    this.syncAdButton();
  }

  private syncAdButton(): void {
    const show = this.rewardedAdAvailable && Boolean(this.handlers.onWatchFishPackAd);
    this.adFishBtn.classList.toggle('hidden', !show);
    this.adFishBtn.disabled = !show || this.rewardedAdBusy;
    this.adFishBtn.classList.toggle('is-busy', this.rewardedAdBusy);
    this.adFishLabelEl.textContent = this.rewardedAdBusy
      ? L('激励视频播放中…', 'Watching Ad…')
      : L('观看激励视频 +10 鲜鱼', 'Watch Ad · +10 Fish');
  }

  private async handleWatchFishPackAd(): Promise<void> {
    if (!this.rewardedAdAvailable || this.rewardedAdBusy || !this.handlers.onWatchFishPackAd) return;
    this.rewardedAdBusy = true;
    this.syncAdButton();
    try {
      await this.handlers.onWatchFishPackAd();
    } finally {
      this.rewardedAdBusy = false;
      this.syncAdButton();
    }
  }

  stepPreviewBy(delta: 1 | -1): void {
    const curIndex = SHOP_CAT_LIST.findIndex((c) => c.id === this.previewCatId);
    const baseIndex = curIndex >= 0 ? curIndex : 0;
    const nextIndex = (baseIndex + delta + SHOP_CAT_LIST.length) % SHOP_CAT_LIST.length;
    this.previewCat(SHOP_CAT_LIST[nextIndex].id);
  }

  warmCoreAssets(): void {
    void activateShopImg(this.bgImg).then(() => {
      if (this.bgImg.complete && this.bgImg.naturalWidth > 0) {
        this.bgImg.classList.add('is-loaded');
      }
    });
    const targetId = SHOP_CAT_LIST.some((c) => c.id === this.progress.selectedCat)
      ? this.progress.selectedCat
      : this.previewCatId;
    const fig = this.figureMap.get(targetId);
    if (fig) void activateShopImg(fig);
    for (const el of this.root.querySelectorAll<HTMLImageElement>(
      '.shop-button-icon, .shop-roster-title img, .shop-cat-avatar, .shop-card-check',
    )) {
      void activateShopImg(el);
    }
  }

  open(): void {
    if (this.visible) return;
    this.visible = true;
    this.clearFigureTransition();
    this.previewCatId = SHOP_CAT_LIST.some((c) => c.id === this.progress.selectedCat)
      ? this.progress.selectedCat
      : DEFAULT_CAT_ID;
    this.handlers.onPreloadCat?.(this.previewCatId);

    // 抢占最高优先级激活背景图与当前聚焦猫咪，避免被其它隐藏立绘抢占带宽
    const activeFig = this.figureMap.get(this.previewCatId);
    const bgPromise = activateShopImg(this.bgImg).then(() => {
      if (this.bgImg.complete && this.bgImg.naturalWidth > 0) {
        this.bgImg.classList.add('is-loaded');
      }
    });
    const figPromise = activeFig ? activateShopImg(activeFig) : Promise.resolve();
    for (const el of this.root.querySelectorAll<HTMLImageElement>(
      '.shop-button-icon, .shop-roster-title img, .shop-cat-avatar, .shop-card-check',
    )) {
      void activateShopImg(el);
    }
    retryBrokenImages(this.root, 2);
    void preloadCatShopAssets(this.root);

    const bgReady = this.bgImg.complete && this.bgImg.naturalWidth > 0;
    const figReady = !activeFig || (activeFig.complete && activeFig.naturalWidth > 0);
    this.bgImg.classList.toggle('is-loaded', bgReady);

    const token = ++this.openLoadToken;
    if (bgReady && figReady) {
      this.shopLoaderEl.classList.add('hidden');
      this.figureLoader.classList.add('hidden');
    } else {
      this.shopLoaderTextEl.textContent = L('正在布置猫舍…', 'Opening Cat Shelter…');
      this.shopLoaderEl.classList.remove('hidden');
      this.figureLoader.classList.add('hidden');
      void Promise.race([
        Promise.all([bgPromise, figPromise]),
        new Promise<void>((resolve) => window.setTimeout(resolve, 6000)),
      ]).then(() => {
        if (this.bgImg.complete && this.bgImg.naturalWidth > 0) {
          this.bgImg.classList.add('is-loaded');
        }
        if (!this.visible || token !== this.openLoadToken) return;
        this.shopLoaderEl.classList.add('hidden');
        this.syncFigureLoader(this.previewCatId);
      });
    }

    this.root.classList.remove('hidden');
    this.renderState();
    this.handlers.onVisibilityChange();
  }

  close(): void {
    if (!this.visible) return;
    this.openLoadToken++;
    this.shopLoaderEl.classList.add('hidden');
    this.clearFigureTransition();
    this.visible = false;
    this.root.classList.add('hidden');
    this.handlers.onVisibilityChange();
  }

  private clearFigureTransition(): void {
    if (this.switchTimer) {
      window.clearTimeout(this.switchTimer);
      this.switchTimer = 0;
    }
    for (const fig of this.figureMap.values()) {
      fig.classList.remove('is-leaving', 'is-entering');
    }
    this.shadowEl.classList.remove('is-switching');
  }

  private syncFigureLoader(catId: CatId): void {
    if (!this.shopLoaderEl.classList.contains('hidden')) {
      this.figureLoader.classList.add('hidden');
      return;
    }
    const fig = this.figureMap.get(catId);
    if (!fig) {
      this.figureLoader.classList.add('hidden');
      return;
    }
    if (fig.complete && fig.naturalWidth > 0) {
      this.figureLoader.classList.add('hidden');
      return;
    }
    this.figureLoader.classList.remove('hidden');
    void activateShopImg(fig).then(() => {
      if (this.previewCatId === catId) {
        this.figureLoader.classList.add('hidden');
      }
    });
  }

  private previewCat(catId: CatId): void {
    if (catId === this.previewCatId) return;
    const prevId = this.previewCatId;
    this.clearFigureTransition();
    this.previewCatId = catId;
    this.handlers.onPreloadCat?.(catId);
    this.syncFigureLoader(catId);
    this.renderState();

    const prevFig = this.figureMap.get(prevId);
    const nextFig = this.figureMap.get(catId);
    if (prevFig && nextFig && prevFig !== nextFig) {
      // 强制回流以支持连续点击不同猫咪时重播动画
      void nextFig.offsetWidth;
      prevFig.classList.add('is-leaving');
      nextFig.classList.add('is-entering');
      this.shadowEl.classList.add('is-switching');
      this.switchTimer = window.setTimeout(() => {
        this.clearFigureTransition();
      }, 310);
    }
  }

  private async handlePrimaryAction(): Promise<void> {
    if (this.busyAction) return;
    const cat = getCatDefinition(this.previewCatId);
    const catCopy = getLocalizedCatCopy(cat.id, cat);
    const unlocked = this.progress.unlockedCats.includes(cat.id);

    if (unlocked && this.progress.selectedCat === cat.id) return;
    if (!unlocked && cat.unlockByAllAchievements) {
      this.handlers.onOpenAchievements?.();
      return;
    }
    if (!unlocked && this.progress.fishBalance < cat.price) {
      const needed = cat.price - this.progress.fishBalance;
      this.handlers.onNotice(
        L(
          `还差 ${needed} 条鱼就能兑换「${catCopy.name}」，快去多偷几条鱼吧！`,
          `Need ${needed} more fish to unlock ${catCopy.name}!`,
        ),
        'warn',
      );
      return;
    }

    if (this.handlers.onEnsureCatReady) {
      this.busyAction = true;
      this.renderState();
      try {
        await this.handlers.onEnsureCatReady(cat.id);
      } finally {
        this.busyAction = false;
      }
    }

    if (unlocked) {
      if (this.handlers.onSelectCat(cat.id)) {
        this.handlers.onNotice(L(`已切换「${catCopy.name}」出战！`, `Switched active cat to ${catCopy.name}!`), 'boost');
      }
      this.renderState();
      return;
    }

    const res = this.handlers.onRedeemCat(cat.id);
    if (res.ok) {
      this.handlers.onNotice(
        L(`兑换成功！「${catCopy.name}」已加入出战队伍！`, `Unlocked ${catCopy.name}! Ready to steal fish!`),
        'score',
      );
    } else if (res.reason === 'insufficient_fish') {
      this.handlers.onNotice(
        L(
          `还差 ${res.needed ?? 0} 条鱼就能兑换「${catCopy.name}」，快去多偷几条鱼吧！`,
          `Need ${res.needed ?? 0} more fish to unlock ${catCopy.name}!`,
        ),
        'warn',
      );
    }
    this.renderState();
  }

  applyLocale(): void {
    this.shopLoaderTextEl.textContent = L('正在布置猫舍…', 'Opening Cat Shelter…');
    const backBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-close"]');
    if (backBtn) {
      const existing = backBtn.querySelector<HTMLImageElement>('img');
      const attr = this.visible || (existing && !existing.dataset.src) ? 'src' : 'data-src';
      backBtn.innerHTML = `<img class="shop-button-icon" ${attr}="${backIcon}" alt="">${L('返回', 'Back')}`;
      backBtn.setAttribute('aria-label', L('返回', 'Back'));
    }
    const walletPills = this.root.querySelector<HTMLDivElement>('[data-role="shop-wallet-pills"]');
    if (walletPills) walletPills.setAttribute('aria-label', L('我的鲜鱼', 'My Fish'));
    const title = this.root.querySelector<HTMLElement>('[data-role="shop-title"]');
    if (title) title.textContent = L('猫舍', 'Cat Shelter');
    const rosterTitle = this.root.querySelector<HTMLElement>('[data-role="shop-roster-title"]');
    if (rosterTitle) {
      rosterTitle.textContent =
        this.activeTab === 'talents' ? L('永久小天赋', 'Permanent Talents') : L('选择伙伴', 'Choose a companion');
    }
    this.tabCatsBtn.innerHTML = `${uiGlyphSvg('cat', 'shop-tab-ico')}<span>${L('选猫出战', 'Cats')}</span>`;
    this.tabTalentsBtn.innerHTML = `${uiGlyphSvg('bolt', 'shop-tab-ico')}<span>${L('永久小天赋', 'Talents')}</span>`;
    this.root
      .querySelector<HTMLDivElement>('.shop-tabs-bar')
      ?.setAttribute('aria-label', L('猫舍分页', 'Cat shelter tabs'));
    this.gridEl.setAttribute('aria-label', L('猫咪角色列表', 'Cat roster'));
    this.syncAdButton();
    this.renderState();
  }

  private switchTab(tab: 'cats' | 'talents'): void {
    this.activeTab = tab;
    const isTalents = tab === 'talents';
    this.tabCatsBtn.classList.toggle('is-active', !isTalents);
    this.tabCatsBtn.setAttribute('aria-selected', String(!isTalents));
    this.tabTalentsBtn.classList.toggle('is-active', isTalents);
    this.tabTalentsBtn.setAttribute('aria-selected', String(isTalents));
    this.gridEl.classList.toggle('hidden', isTalents);
    this.footerEl.classList.toggle('hidden', isTalents);
    this.talentsPanelEl.classList.toggle('hidden', !isTalents);
    this.renderState();
  }

  private handleUpgradeTalent(talentId: ShopTalentId): void {
    if (!this.handlers.onUpgradeTalent) return;
    const res = this.handlers.onUpgradeTalent(talentId);
    const spec = SHOP_TALENT_SPECS[talentId];
    const name = L(spec.nameZh, spec.nameEn);
    if (res.ok) {
      this.handlers.onNotice(
        L(`「${name}」已强化至 Lv.${res.level}！`, `${name} upgraded to Lv.${res.level}!`),
        'score',
      );
    } else if (res.reason === 'insufficient_fish') {
      this.handlers.onNotice(
        L(
          `还差 ${res.needed ?? 0} 条鲜鱼才能强化「${name}」`,
          `Need ${res.needed ?? 0} more fish for ${name}`,
        ),
        'warn',
      );
    } else if (res.reason === 'max_level') {
      this.handlers.onNotice(
        L(`「${name}」已满级！`, `${name} is already maxed!`),
        'boost',
      );
    }
    this.renderState();
  }

  private renderTalents(): void {
    const levels = this.progress.talents ?? createDefaultTalentLevels();
    for (const talentId of ALL_SHOP_TALENT_IDS) {
      const spec = SHOP_TALENT_SPECS[talentId];
      const card = this.talentCardMap.get(talentId);
      if (!card) continue;
      const lv = Math.max(0, Math.min(MAX_SHOP_TALENT_LEVEL, levels[talentId] ?? 0));
      const cost = getNextTalentCost(lv);
      const isMax = cost === null || lv >= MAX_SHOP_TALENT_LEVEL;
      const canBuy = !isMax && this.progress.fishBalance >= cost;

      card.classList.toggle('is-max', isMax);
      card.classList.toggle('is-affordable', canBuy);

      const nameEl = card.querySelector<HTMLElement>('[data-role="talent-name"]')!;
      const lvEl = card.querySelector<HTMLSpanElement>('[data-role="talent-lv"]')!;
      const descEl = card.querySelector<HTMLParagraphElement>('[data-role="talent-desc"]')!;
      const pipsEl = card.querySelector<HTMLDivElement>('[data-role="talent-pips"]')!;
      const buyBtn = card.querySelector<HTMLButtonElement>(`[data-qa="shop-talent-${talentId}"]`)!;

      nameEl.textContent = L(spec.nameZh, spec.nameEn);
      lvEl.textContent = `Lv.${lv}/${MAX_SHOP_TALENT_LEVEL}`;
      descEl.textContent = L(spec.descZh(lv), spec.descEn(lv));
      pipsEl.innerHTML = Array.from({ length: MAX_SHOP_TALENT_LEVEL }, (_, i) =>
        `<span class="shop-talent-pip${i < lv ? ' is-lit' : ''}"></span>`,
      ).join('');

      buyBtn.classList.toggle('is-max', isMax);
      buyBtn.classList.toggle('is-affordable', canBuy);
      buyBtn.disabled = isMax;
      if (isMax) {
        buyBtn.textContent = L('已满级', 'MAX');
      } else {
        buyBtn.innerHTML = `${hudIconHtml('fish', 'chip-ico')} <span>${cost} · ${L('升级', 'Upgrade')}</span>`;
      }
    }
  }

  private renderState(): void {
    const rankEl = this.root.querySelector<HTMLSpanElement>('[data-role="shop-hoarder-rank"]');
    if (rankEl) {
      const totalEarned = Math.max(0, this.progress.totalFishEarned | 0);
      const tierText =
        totalEarned >= 250
          ? L('鱼市传说', 'Market Legend')
          : totalEarned >= 100
            ? L('飞檐大盗 · 冲 250', 'Roof Phantom · next 250')
            : totalEarned >= 30
              ? L('街巷鱼盗 · 冲 100', 'Alley Raider · next 100')
              : L('见习馋猫 · 冲 30', 'Rookie Paw · next 30');
      rankEl.innerHTML = `${hudIconHtml('trophy', 'chip-ico')}<span>${tierText}</span>`;
    }
    const balWrap = this.root.querySelector<HTMLSpanElement>('[data-role="shop-balance-wrap"]');
    if (balWrap) {
      balWrap.innerHTML = L(
        `${hudIconHtml('fish', 'chip-ico')} 可用 <b data-role="shop-balance">${this.progress.fishBalance}</b> 条`,
        `${hudIconHtml('fish', 'chip-ico')} Fish <b data-role="shop-balance">${this.progress.fishBalance}</b>`,
      );
    }

    const rosterTitle = this.root.querySelector<HTMLElement>('[data-role="shop-roster-title"]');
    if (rosterTitle) {
      rosterTitle.textContent =
        this.activeTab === 'talents' ? L('永久小天赋', 'Permanent Talents') : L('选择伙伴', 'Choose a companion');
    }
    this.renderTalents();

    for (const cat of SHOP_CAT_LIST) {
      const card = this.cardMap.get(cat.id);
      if (!card) continue;
      const catCopy = getLocalizedCatCopy(cat.id, cat);
      const nameEl = card.querySelector<HTMLSpanElement>('.shop-cat-name');
      const breedEl = card.querySelector<HTMLSpanElement>('.shop-cat-breed');
      if (nameEl) nameEl.innerHTML = `<small>${cat.code}</small> ${catCopy.name}`;
      if (breedEl) breedEl.textContent = catCopy.breedLabel;

      const unlocked = this.progress.unlockedCats.includes(cat.id);
      const selected = this.progress.selectedCat === cat.id;
      const focused = this.previewCatId === cat.id;
      const affordable = !unlocked && !cat.unlockByAllAchievements && this.progress.fishBalance >= cat.price;

      card.classList.toggle('is-focused', focused);
      card.classList.toggle('is-selected', selected);
      card.classList.toggle('is-locked', !unlocked);
      card.classList.toggle('is-affordable', affordable);
      card.setAttribute('aria-selected', String(focused));

      const badge = card.querySelector<HTMLSpanElement>('[data-role="cat-badge"]')!;
      if (selected) {
        badge.textContent = L('出战中', 'Active');
        badge.className = 'shop-cat-badge badge-active';
      } else if (unlocked) {
        badge.textContent = L('已拥有', 'Owned');
        badge.className = 'shop-cat-badge badge-owned';
      } else if (cat.unlockByAllAchievements) {
        badge.innerHTML = `${hudIconHtml('trophy', 'chip-ico')}<span>${this.unlockedAchCount}/${this.totalAchCount}</span>`;
        badge.className = 'shop-cat-badge badge-locked';
      } else if (affordable) {
        badge.innerHTML = L(`${hudIconHtml('fish', 'chip-ico')} ${cat.price} 可换`, `${hudIconHtml('fish', 'chip-ico')} ${cat.price} Ready`);
        badge.className = 'shop-cat-badge badge-affordable';
      } else {
        badge.innerHTML = L(`${hudIconHtml('fish', 'chip-ico')} ${cat.price} 条`, `${hudIconHtml('fish', 'chip-ico')} ${cat.price}`);
        badge.className = 'shop-cat-badge badge-locked';
      }
    }

    const current = getCatDefinition(this.previewCatId);
    const curCopy = getLocalizedCatCopy(current.id, current);
    for (const [id, fig] of this.figureMap) {
      const isActive = id === current.id;
      fig.classList.toggle('is-active', isActive);
      if (isActive) {
        fig.dataset.qa = 'shop-figure';
        fig.alt = L(`${curCopy.name}的展示图`, `Preview of ${curCopy.name}`);
      } else {
        delete fig.dataset.qa;
        fig.alt = '';
      }
    }
    const unlocked = this.progress.unlockedCats.includes(current.id);
    const selected = this.progress.selectedCat === current.id;
    this.detailName.textContent = `${current.code} ${curCopy.name} · ${curCopy.breedLabel}`;
    this.detailTagline.textContent = L(
      `最多叼 ${current.stealCapacity} 件食物 · 特长：${current.perk.labelZh}`,
      `Carry ${current.stealCapacity} food · Perk: ${current.perk.labelEn}`,
    );

    this.actionBtn.classList.remove('btn-redeem', 'btn-disabled', 'is-loading');
    if (this.busyAction) {
      this.actionBtn.classList.add('is-loading');
      this.actionBtn.disabled = true;
      this.actionBtn.innerHTML = `<span class="ui-warm-spinner is-btn" aria-hidden="true"></span><span>${L('正在准备小猫…', 'Loading cat…')}</span>`;
    } else if (selected) {
      this.actionBtn.textContent = L('当前出战中', 'Currently Active');
      this.actionBtn.disabled = true;
      this.actionBtn.classList.add('btn-disabled');
    } else if (unlocked) {
      this.actionBtn.textContent = L(`派「${curCopy.name}」出战`, `Play as ${curCopy.name}`);
      this.actionBtn.disabled = false;
    } else if (current.unlockByAllAchievements) {
      this.actionBtn.textContent = L(
        `查看成就进度 (${this.unlockedAchCount}/${this.totalAchCount})`,
        `9 Badges to Unlock (${this.unlockedAchCount}/${this.totalAchCount})`,
      );
      this.actionBtn.disabled = false;
      this.actionBtn.classList.add('btn-redeem');
    } else if (this.progress.fishBalance >= current.price) {
      this.actionBtn.textContent = L(`用 ${current.price} 条鱼兑换`, `Unlock (${current.price} Fish)`);
      this.actionBtn.disabled = false;
      this.actionBtn.classList.add('btn-redeem');
    } else {
      const diff = current.price - this.progress.fishBalance;
      this.actionBtn.textContent = L(`还差 ${diff} 条鱼`, `Need ${diff} More Fish`);
      this.actionBtn.disabled = false;
      this.actionBtn.classList.add('btn-disabled');
    }
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.visible || event.repeat) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(target.tagName))) {
      return;
    }
    const code = normalizeKeyboardCode(event);
    let step = 0;
    if (code === 'ArrowLeft' || code === 'KeyA' || code === 'ArrowUp' || code === 'KeyW') {
      step = -1;
    } else if (code === 'ArrowRight' || code === 'KeyD' || code === 'ArrowDown' || code === 'KeyS') {
      step = 1;
    } else if (code === 'Enter' || code === 'Space') {
      if (target?.tagName === 'BUTTON') return;
      event.preventDefault();
      void this.handlePrimaryAction();
      return;
    } else {
      return;
    }
    event.preventDefault();
    const curIndex = SHOP_CAT_LIST.findIndex((c) => c.id === this.previewCatId);
    const baseIndex = curIndex >= 0 ? curIndex : 0;
    const nextIndex = (baseIndex + step + SHOP_CAT_LIST.length) % SHOP_CAT_LIST.length;
    this.previewCat(SHOP_CAT_LIST[nextIndex].id);
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.clearFigureTransition();
    this.root.remove();
  }
}
