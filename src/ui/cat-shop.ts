import {
  DEFAULT_CAT_ID,
  SHOP_CAT_LIST,
  getCatDefinition,
  type CatDefinition,
  type CatId,
} from '../cats';
import { getLocalizedCatCopy, L } from '../i18n';
import type { PlayerProgressState, RedeemResult } from '../progression';
import { hudIconHtml } from './hud-art';

export interface CatShopHandlers {
  onShowcaseChange: (open: boolean, previewCatId: CatId) => void;
  onSpinPreview: () => void;
  onSelectCat: (catId: CatId) => boolean;
  onRedeemCat: (catId: CatId) => RedeemResult;
  onVisibilityChange: () => void;
  onNotice: (text: string, tone: 'score' | 'warn' | 'boost') => void;
}

/**
 * 为公开猫舍的 4 只猫咪绘制贴合三视图的矢量萌猫头像（纯内联 SVG，零外链）：
 * 仅覆盖 yuzi / lizi / fantuan / yuyuan（绝不列出 05 云朵）。
 */
function renderCatAvatarSvg(cat: CatDefinition): string {
  const [bgA, bgB] = cat.palette.badgeBg;
  const gradId = `catAvatarBg_${cat.id}`;

  if (cat.id === 'yuzi') {
    return `
      <svg class="shop-cat-avatar" viewBox="0 0 96 96" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${bgA}"/><stop offset="100%" stop-color="${bgB}"/>
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="22" fill="url(#${gradId})"/>
        <path d="M22 44 L17 17 L41 31 Z" fill="#ea8934" stroke="#6c3a14" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M24 38 L22 23 L35 32 Z" fill="#f3a4ab"/>
        <path d="M74 44 L79 17 L55 31 Z" fill="#ea8934" stroke="#6c3a14" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M72 38 L74 23 L61 32 Z" fill="#f3a4ab"/>
        <ellipse cx="48" cy="56" rx="31" ry="26" fill="#ea8934" stroke="#6c3a14" stroke-width="2.6"/>
        <path d="M40 33 L43 44 M48 31 L48 43 M56 33 L53 44" stroke="#be581a" stroke-width="3.2" stroke-linecap="round"/>
        <ellipse cx="48" cy="65" rx="18" ry="12" fill="#fdf6e7"/>
        <circle cx="36" cy="52" r="6.5" fill="#f5b739" stroke="#6c3a14" stroke-width="2"/>
        <circle cx="36.5" cy="52" r="3.6" fill="#231915"/><circle cx="38.2" cy="50" r="1.7" fill="#fff"/>
        <circle cx="60" cy="52" r="6.5" fill="#f5b739" stroke="#6c3a14" stroke-width="2"/>
        <circle cx="59.5" cy="52" r="3.6" fill="#231915"/><circle cx="61.2" cy="50" r="1.7" fill="#fff"/>
        <ellipse cx="48" cy="59" rx="4.2" ry="3" fill="#ee878f"/>
        <path d="M42 64 Q48 73 54 64 Z" fill="#e86f7c" stroke="#6c3a14" stroke-width="1.8" stroke-linejoin="round"/>
        <ellipse cx="26" cy="60" rx="4.6" ry="2.8" fill="#f5a59f" opacity=".7"/>
        <ellipse cx="70" cy="60" rx="4.6" ry="2.8" fill="#f5a59f" opacity=".7"/>
      </svg>`;
  }

  if (cat.id === 'lizi') {
    return `
      <svg class="shop-cat-avatar" viewBox="0 0 96 96" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${bgA}"/><stop offset="100%" stop-color="${bgB}"/>
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="22" fill="url(#${gradId})"/>
        <path d="M24 44 L10 11 L43 32 Z" fill="#3a231a" stroke="#261610" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M24 38 L16 19 L36 32 Z" fill="#704434"/>
        <path d="M72 44 L86 11 L53 32 Z" fill="#3a231a" stroke="#261610" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M72 38 L80 19 L60 32 Z" fill="#704434"/>
        <ellipse cx="48" cy="58" rx="26" ry="24" fill="#efe0c8" stroke="#4a3125" stroke-width="2.4"/>
        <ellipse cx="48" cy="58" rx="20" ry="16" fill="#462b20" opacity=".92"/>
        <circle cx="37" cy="54" r="6.8" fill="#4ec6ff" stroke="#1c3556" stroke-width="2"/>
        <circle cx="37.5" cy="54" r="3.5" fill="#141822"/><circle cx="39.2" cy="51.8" r="1.8" fill="#fff"/>
        <circle cx="59" cy="54" r="6.8" fill="#4ec6ff" stroke="#1c3556" stroke-width="2"/>
        <circle cx="58.5" cy="54" r="3.5" fill="#141822"/><circle cx="60.2" cy="51.8" r="1.8" fill="#fff"/>
        <ellipse cx="48" cy="61.5" rx="3.8" ry="2.7" fill="#22140f"/>
        <circle cx="48" cy="68" r="2.7" fill="#d97b77" stroke="#22140f" stroke-width="1.4"/>
      </svg>`;
  }

  if (cat.id === 'fantuan') {
    return `
      <svg class="shop-cat-avatar" viewBox="0 0 96 96" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${bgA}"/><stop offset="100%" stop-color="${bgB}"/>
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="22" fill="url(#${gradId})"/>
        <path d="M23 44 L17 15 L42 32 Z" fill="#252830" stroke="#14161c" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M25 39 L22 22 L36 33 Z" fill="#f0a6ae"/>
        <path d="M73 44 L79 15 L54 32 Z" fill="#252830" stroke="#14161c" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M71 39 L74 22 L60 33 Z" fill="#f0a6ae"/>
        <ellipse cx="48" cy="57" rx="28" ry="25" fill="#252830" stroke="#14161c" stroke-width="2.4"/>
        <path d="M24 62 Q36 55 48 53 Q60 55 72 62 Q68 82 48 82 Q28 82 24 62 Z" fill="#fbfaf6"/>
        <path d="M28 40 Q42 20 62 34 Q50 38 41 48 Q33 44 28 40 Z" fill="#181a20" stroke="#0d0e13" stroke-width="2"/>
        <circle cx="37" cy="54" r="6.4" fill="#5bd656" stroke="#183f22" stroke-width="2"/>
        <ellipse cx="37.2" cy="54" rx="2.9" ry="4.4" fill="#15171b"/><circle cx="39" cy="51.8" r="1.7" fill="#fff"/>
        <circle cx="59" cy="54" r="6.4" fill="#5bd656" stroke="#183f22" stroke-width="2"/>
        <ellipse cx="58.8" cy="54" rx="2.9" ry="4.4" fill="#15171b"/><circle cx="60.6" cy="51.8" r="1.7" fill="#fff"/>
        <ellipse cx="48" cy="61" rx="3.8" ry="2.7" fill="#ef939c"/>
        <path d="M40 66 Q48 72 56 66" fill="none" stroke="#252830" stroke-width="2.2" stroke-linecap="round"/>
        <circle cx="62" cy="65" r="2.2" fill="#1a1c22"/>
      </svg>`;
  }

  // 03 芋圆（蓝灰英短：发腮宽脸 + 半眯淡定金眼）
  return `
    <svg class="shop-cat-avatar" viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${bgA}"/><stop offset="100%" stop-color="${bgB}"/>
        </linearGradient>
      </defs>
      <rect width="96" height="96" rx="22" fill="url(#${gradId})"/>
      <path d="M22 44 L20 22 L39 34 Z" fill="#8c899e" stroke="#575368" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M25 39 L24 27 L34 34 Z" fill="#bfa0ac"/>
      <path d="M74 44 L76 22 L57 34 Z" fill="#8c899e" stroke="#575368" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M71 39 L72 27 L62 34 Z" fill="#bfa0ac"/>
      <ellipse cx="48" cy="58" rx="35" ry="27" fill="#8c899e" stroke="#575368" stroke-width="2.4"/>
      <ellipse cx="38" cy="67" rx="12" ry="9" fill="#9f9bb0"/>
      <ellipse cx="58" cy="67" rx="12" ry="9" fill="#9f9bb0"/>
      <ellipse cx="36" cy="54" rx="6.6" ry="4.5" fill="#eab33b" stroke="#575368" stroke-width="1.8"/>
      <circle cx="36" cy="54.5" r="2.6" fill="#231c18"/><circle cx="37.8" cy="53" r="1.2" fill="#fff"/>
      <path d="M28 51 Q36 52 44 51" stroke="#6f6b82" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse cx="60" cy="54" rx="6.6" ry="4.5" fill="#eab33b" stroke="#575368" stroke-width="1.8"/>
      <circle cx="60" cy="54.5" r="2.6" fill="#231c18"/><circle cx="61.8" cy="53" r="1.2" fill="#fff"/>
      <path d="M52 51 Q60 52 68 51" stroke="#6f6b82" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse cx="48" cy="60.5" rx="4.2" ry="3" fill="#816f7b"/>
      <path d="M43 66 Q48 63 53 66" fill="none" stroke="#575368" stroke-width="2" stroke-linecap="round"/>
    </svg>`;
}

/**
 * 活封面 3D 猫舍预览与积分兑换抽屉：
 * - 上半区保持全透明展示 3D 精细猫咪特写（支持点击旋转查看正/侧/背三视图）；
 * - 底部抽屉仅展示 4 只公开可兑换/可切换角色（01 柚子、04 栗子、02 饭团、03 芋圆），绝不列出 05 云朵。
 */
export class CatShopOverlay {
  readonly root: HTMLDivElement;
  readonly drawer: HTMLDivElement;

  private readonly handlers: CatShopHandlers;
  private readonly balanceVal: HTMLSpanElement;
  private readonly totalVal: HTMLSpanElement;
  private readonly gridEl: HTMLDivElement;
  private readonly detailName: HTMLSpanElement;
  private readonly detailTagline: HTMLSpanElement;
  private readonly actionBtn: HTMLButtonElement;
  private readonly cardMap = new Map<CatId, HTMLButtonElement>();

  private visible = false;
  private previewCatId: CatId = DEFAULT_CAT_ID;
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
        <button type="button" class="shop-back-btn" data-qa="shop-close" aria-label="返回封面">← 返回</button>
        <div class="shop-wallet-pills" data-role="shop-wallet-pills" aria-label="我的鲜鱼">
          <span class="wallet-pill wallet-balance" data-role="shop-balance-wrap">${hudIconHtml('fish', 'chip-ico')} 可用 <b data-role="shop-balance">0</b> 条</span>
          <span class="wallet-pill wallet-total" data-role="shop-total-wrap">累计 <b data-role="shop-total">0</b> 条</span>
        </div>
        <button type="button" class="shop-spin-btn" data-qa="shop-spin" aria-label="旋转查看猫咪三视图" title="转一转查看正/侧/背面">↻ 转一转</button>
      </div>
      <div class="shop-viewport-hit" data-qa="shop-viewport-spin" title="点击旋转猫咪"></div>
      <div class="shop-drawer" data-role="shop-drawer">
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
    this.balanceVal = this.root.querySelector<HTMLSpanElement>('[data-role="shop-balance"]')!;
    this.totalVal = this.root.querySelector<HTMLSpanElement>('[data-role="shop-total"]')!;
    this.gridEl = this.root.querySelector<HTMLDivElement>('[data-role="shop-grid"]')!;
    this.detailName = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-name"]')!;
    this.detailTagline = this.root.querySelector<HTMLSpanElement>('[data-role="shop-detail-tagline"]')!;
    this.actionBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-action"]')!;

    const closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-close"]')!;
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.close();
    });

    const spinBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-spin"]')!;
    spinBtn.addEventListener('click', () => {
      spinBtn.blur();
      this.handlers.onSpinPreview();
    });

    const viewportHit = this.root.querySelector<HTMLDivElement>('[data-qa="shop-viewport-spin"]')!;
    viewportHit.addEventListener('click', () => {
      this.handlers.onSpinPreview();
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
        <div class="shop-card-top">
          ${renderCatAvatarSvg(cat)}
          <span class="shop-cat-badge" data-role="cat-badge"></span>
        </div>
        <div class="shop-card-meta">
          <span class="shop-cat-name"><small>${cat.code}</small> ${cat.name}</span>
          <span class="shop-cat-breed">${cat.breedLabel}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        card.blur();
        this.previewCat(cat.id);
      });
      this.gridEl.append(card);
      this.cardMap.set(cat.id, card);
    }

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
    this.visible = true;
    this.previewCatId = SHOP_CAT_LIST.some((c) => c.id === this.progress.selectedCat)
      ? this.progress.selectedCat
      : DEFAULT_CAT_ID;
    this.root.classList.remove('hidden');
    this.renderState();
    this.handlers.onShowcaseChange(true, this.previewCatId);
    this.handlers.onVisibilityChange();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    this.handlers.onShowcaseChange(false, this.progress.selectedCat);
    this.handlers.onVisibilityChange();
  }

  private previewCat(catId: CatId): void {
    this.previewCatId = catId;
    this.renderState();
    this.handlers.onShowcaseChange(true, catId);
  }

  private handlePrimaryAction(): void {
    const cat = getCatDefinition(this.previewCatId);
    const catCopy = getLocalizedCatCopy(cat.id, cat);
    const unlocked = this.progress.unlockedCats.includes(cat.id);

    if (unlocked) {
      if (this.progress.selectedCat === cat.id) return;
      if (this.handlers.onSelectCat(cat.id)) {
        this.handlers.onNotice(L(`已切换「${catCopy.name}」出战！`, `Switched active cat to ${catCopy.name}!`), 'boost');
      }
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
  }

  applyLocale(): void {
    const backBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-close"]');
    if (backBtn) {
      backBtn.textContent = L('← 返回', '← Back');
      backBtn.setAttribute('aria-label', L('返回封面', 'Back to title'));
    }
    const spinBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="shop-spin"]');
    if (spinBtn) {
      spinBtn.textContent = L('↻ 转一转', '↻ Spin');
      spinBtn.setAttribute('aria-label', L('旋转查看猫咪三视图', 'Rotate cat preview'));
      spinBtn.title = L('转一转查看正/侧/背面', 'Rotate to inspect all angles');
    }
    const viewportHit = this.root.querySelector<HTMLDivElement>('[data-qa="shop-viewport-spin"]');
    if (viewportHit) viewportHit.title = L('点击旋转猫咪', 'Click to spin cat');
    const walletPills = this.root.querySelector<HTMLDivElement>('[data-role="shop-wallet-pills"]');
    if (walletPills) walletPills.setAttribute('aria-label', L('我的鲜鱼', 'My Fish'));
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
    this.balanceVal.textContent = String(this.progress.fishBalance);
    this.totalVal.textContent = String(this.progress.totalFishEarned);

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
    const unlocked = this.progress.unlockedCats.includes(current.id);
    const selected = this.progress.selectedCat === current.id;
    this.detailName.textContent = `${current.code} ${curCopy.name} · ${curCopy.breedLabel}`;
    this.detailTagline.textContent = curCopy.tagline;

    this.actionBtn.classList.remove('btn-redeem', 'btn-disabled');
    if (selected) {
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

  dispose(): void {
    this.root.remove();
  }
}
