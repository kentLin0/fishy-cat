import {
  DEFAULT_CAT_ID,
  SHOP_CAT_LIST,
  getCatDefinition,
  type CatDefinition,
  type CatId,
} from '../cats';
import { getLocalizedCatCopy, L } from '../i18n';
import { normalizeKeyboardCode } from '../input/input-primitives';
import type { PlayerProgressState, RedeemResult } from '../progression';
import { hudIconHtml } from './hud-art';
import yuziAvatar from '../assets/ui/shop/yuzi.webp';
import liziAvatar from '../assets/ui/shop/lizi.webp';
import fantuanAvatar from '../assets/ui/shop/fantuan.webp';
import yuyuanAvatar from '../assets/ui/shop/yuyuan.webp';
import backIcon from '../assets/ui/shop/back.webp';
import checkIcon from '../assets/ui/shop/check.webp';
import pawIcon from '../assets/ui/shop/paw.webp';
import shopBackgroundUrl from '../assets/ui/shop/shop-background.webp';
import yuziFigure from '../assets/ui/shop/figure-yuzi.webp';
import liziFigure from '../assets/ui/shop/figure-lizi.webp';
import fantuanFigure from '../assets/ui/shop/figure-fantuan.webp';
import yuyuanFigure from '../assets/ui/shop/figure-yuyuan.webp';
import { waitImageDecoded } from './asset-preloader';

export interface CatShopHandlers {
  onSelectCat: (catId: CatId) => boolean;
  onRedeemCat: (catId: CatId) => RedeemResult;
  onPreloadCat?: (catId: CatId) => void;
  onEnsureCatReady?: (catId: CatId) => Promise<boolean>;
  onVisibilityChange: () => void;
  onNotice: (text: string, tone: 'score' | 'warn' | 'boost') => void;
}

const SHOP_AVATARS: Partial<Record<CatId, string>> = {
  yuzi: yuziAvatar, lizi: liziAvatar,
  fantuan: fantuanAvatar, yuyuan: yuyuanAvatar,
};

const SHOP_FIGURES: Partial<Record<CatId, string>> = {
  yuzi: yuziFigure, lizi: liziFigure,
  fantuan: fantuanFigure, yuyuan: yuyuanFigure,
};

const SHOP_PRELOAD_URLS: readonly string[] = [
  shopBackgroundUrl,
  yuziFigure,
  liziFigure,
  fantuanFigure,
  yuyuanFigure,
  yuziAvatar,
  liziAvatar,
  fantuanAvatar,
  yuyuanAvatar,
  backIcon,
  checkIcon,
  pawIcon,
];

// 常驻持有已解码图片实例，避免浏览器在打开猫舍或切换猫咪时重复解码导致卡顿。
const preloadedShopImages: HTMLImageElement[] = [];
let shopPreloadPromise: Promise<void> | null = null;

export function preloadCatShopAssets(): Promise<void> {
  if (shopPreloadPromise) return shopPreloadPromise;
  shopPreloadPromise = Promise.allSettled(
    SHOP_PRELOAD_URLS.map((url) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      preloadedShopImages.push(img);
      return waitImageDecoded(img);
    }),
  ).then(() => undefined);
  return shopPreloadPromise;
}

function renderCatAvatar(cat: CatDefinition): string {
  return `<span class="shop-avatar-frame"><img class="shop-cat-avatar" src="${SHOP_AVATARS[cat.id] ?? yuziAvatar}" alt="" draggable="false"></span>`;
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
  private readonly detailName: HTMLSpanElement;
  private readonly detailTagline: HTMLSpanElement;
  private readonly actionBtn: HTMLButtonElement;
  private readonly shadowEl: HTMLDivElement;
  private readonly figureLoader: HTMLDivElement;
  private readonly cardMap = new Map<CatId, HTMLButtonElement>();
  private readonly figureMap = new Map<CatId, HTMLImageElement>();

  private visible = false;
  private previewCatId: CatId = DEFAULT_CAT_ID;
  private switchTimer = 0;
  private busyAction = false;
  private progress: PlayerProgressState = {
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

  constructor(parent: HTMLElement, handlers: CatShopHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'shop-stage hidden';
    this.root.innerHTML = `
      <div class="shop-topbar" data-role="shop-topbar">
        <div class="shop-heading" data-role="shop-heading"><button type="button" class="shop-back-btn" data-qa="shop-close" aria-label="返回"><img class="shop-button-icon" src="${backIcon}" alt="">返回</button><h1 class="shop-title" data-role="shop-title">猫舍</h1></div>
        <div class="shop-wallet-pills" data-role="shop-wallet-pills" aria-label="我的鲜鱼">
          <span class="wallet-pill wallet-balance" data-role="shop-balance-wrap">${hudIconHtml('fish', 'chip-ico')} 可用 <b data-role="shop-balance">0</b> 条</span>
          <span class="wallet-pill wallet-total" data-role="shop-total-wrap">累计 <b data-role="shop-total">0</b> 条</span>
        </div>
      </div>
      <div class="shop-viewport-hit" data-role="shop-figure-stage">
        <div class="shop-figure-shadow" aria-hidden="true"></div>
        <div class="shop-figure-loader hidden" data-role="shop-figure-loader" aria-hidden="true">
          <span class="ui-warm-spinner is-lg"></span>
        </div>
      </div>
      <div class="shop-drawer" data-role="shop-drawer">
        <div class="shop-roster-title"><img src="${pawIcon}" alt=""><span data-role="shop-roster-title">选择伙伴</span></div>
        <div class="shop-grid" data-role="shop-grid" role="listbox" aria-label="猫咪角色列表"></div>
        <div class="shop-footer">
          <div class="shop-detail">
            <span class="shop-detail-name" data-role="shop-detail-name">01 柚子 · 元气胖橘</span>
            <span class="shop-detail-tagline" data-role="shop-detail-tagline"></span>
          </div>
          <button type="button" class="primary-btn shop-action-btn" data-qa="shop-action">当前出战中</button>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.drawer = this.root.querySelector<HTMLDivElement>('[data-role="shop-drawer"]')!;
    this.headingEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-heading"]')!;
    this.walletPillsEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-wallet-pills"]')!;
    const figureStage = this.root.querySelector<HTMLDivElement>('[data-role="shop-figure-stage"]')!;
    this.shadowEl = figureStage.querySelector<HTMLDivElement>('.shop-figure-shadow')!;
    this.figureLoader = figureStage.querySelector<HTMLDivElement>('[data-role="shop-figure-loader"]')!;
    this.gridEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-grid"]')!;
    this.detailName = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-name"]')!;
    this.detailTagline = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-tagline"]')!;
    this.actionBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-action"]')!;

    // 全部公开猫咪立绘一次性挂载并预解码，切换时只切显隐类名，实现零卡顿秒切。
    for (const cat of SHOP_CAT_LIST) {
      const fig = document.createElement('img');
      fig.className = 'shop-figure';
      fig.src = SHOP_FIGURES[cat.id] ?? yuziFigure;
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
        <img class="shop-card-check" src="${checkIcon}" alt="">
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

  open(): void {
    if (this.visible) return;
    void preloadCatShopAssets();
    this.visible = true;
    this.clearFigureTransition();
    this.previewCatId = SHOP_CAT_LIST.some((c) => c.id === this.progress.selectedCat)
      ? this.progress.selectedCat
      : DEFAULT_CAT_ID;
    this.handlers.onPreloadCat?.(this.previewCatId);
    this.syncFigureLoader(this.previewCatId);
    this.root.classList.remove('hidden');
    this.renderState();
    this.handlers.onVisibilityChange();
  }

  close(): void {
    if (!this.visible) return;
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
    const fig = this.figureMap.get(catId);
    if (!fig || (fig.complete && fig.naturalWidth > 0)) {
      this.figureLoader.classList.add('hidden');
      return;
    }
    this.figureLoader.classList.remove('hidden');
    void waitImageDecoded(fig).then(() => {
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
    const backBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-close"]');
    if (backBtn) {
      backBtn.innerHTML = `<img class="shop-button-icon" src="${backIcon}" alt="">${L('返回', 'Back')}`;
      backBtn.setAttribute('aria-label', L('返回', 'Back'));
    }
    const walletPills = this.root.querySelector<HTMLDivElement>('[data-role="shop-wallet-pills"]');
    if (walletPills) walletPills.setAttribute('aria-label', L('我的鲜鱼', 'My Fish'));
    const title = this.root.querySelector<HTMLElement>('[data-role="shop-title"]');
    if (title) title.textContent = L('猫舍', 'Cat Shelter');
    const rosterTitle = this.root.querySelector<HTMLElement>('[data-role="shop-roster-title"]');
    if (rosterTitle) rosterTitle.textContent = L('选择伙伴', 'Choose a companion');
    this.gridEl.setAttribute('aria-label', L('猫咪角色列表', 'Cat roster'));
    this.renderState();
  }

  private renderState(): void {
    const balWrap = this.root.querySelector<HTMLSpanElement>('[data-role="shop-balance-wrap"]');
    const totWrap = this.root.querySelector<HTMLSpanElement>('[data-role="shop-total-wrap"]');
    if (balWrap) {
      balWrap.innerHTML = L(
        `${hudIconHtml('fish', 'chip-ico')} 可用 <b data-role="shop-balance">${this.progress.fishBalance}</b> 条`,
        `${hudIconHtml('fish', 'chip-ico')} Fish <b data-role="shop-balance">${this.progress.fishBalance}</b>`,
      );
    }
    if (totWrap) {
      totWrap.innerHTML = L(
        `累计 <b data-role="shop-total">${this.progress.totalFishEarned}</b> 条`,
        `Total <b data-role="shop-total">${this.progress.totalFishEarned}</b>`,
      );
    }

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
      const affordable = !unlocked && this.progress.fishBalance >= cat.price;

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
