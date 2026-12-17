import { L } from '../i18n';
import {
  PREGAME_BLINDBOX_COST_FISH,
  drawBlindboxThreeCards,
  type CardPoolContext,
  type RoguelikeCardRarity,
  type RoguelikeCardSpec,
} from '../roguelike-cards';
import { retryBrokenImages } from './asset-preloader';
import { RANK_UI_ART, ROGUELIKE_CARD_ICON_ART, VIRAL_UI_ART } from './home-art';
import { HUD_ICONS } from './hud-art';

function getRarityFrameUrl(rarity: RoguelikeCardRarity): string {
  if (rarity === 'legend') return VIRAL_UI_ART.codexCardLegend;
  if (rarity === 'rare') return VIRAL_UI_ART.codexCardRare;
  return VIRAL_UI_ART.codexCardCommon;
}

export interface PregameBlindboxHandlers {
  onSpendFish: (cost: number) => boolean;
  onWatchAd?: () => Promise<boolean>;
  onConfirmRun: (cards: RoguelikeCardSpec[]) => void;
  onCancel: () => void;
  onVisibilityChange?: () => void;
  onNotice?: (text: string, tone: 'score' | 'warn' | 'boost') => void;
}

/**
 * 【开局大吉盲盒（3选1）】无白框悬浮 3D 实体卡弹窗：
 * - 顶部悬浮 3D 遮阳棚标题木牌 + 鲜鱼钱包胶囊 + 木关闭钮；
 * - 抽卡前展示 3 张独立悬浮 3D 礼盒卡背，翻开后变为 3 张按关卡机制过滤且按稀有度分档的 3D 实体卡；
 * - 统一 3 选 1 规则：点击任意一张卡立即携带该 1 张卡开跑，或切换选中高亮后按确认键/底部绿钮带入单卡出发。
 */
export class PregameBlindboxOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly handlers: PregameBlindboxHandlers;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subEl: HTMLParagraphElement;
  private readonly balancePillEl: HTMLSpanElement;
  private readonly cardsRowEl: HTMLDivElement;
  private readonly actionsDrawEl: HTMLDivElement;
  private readonly actionsDrawnEl: HTMLDivElement;
  private readonly fishDrawBtn: HTMLButtonElement;
  private readonly adDrawBtn: HTMLButtonElement;
  private readonly skipBtn: HTMLButtonElement;
  private readonly goRunBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private visible = false;
  private isRestart = false;
  private adSupported = false;
  private adBusy = false;
  private fishBalance = 0;
  private drawnCards: RoguelikeCardSpec[] = [];
  private selectedIndex = 0;
  private cardBtns: HTMLButtonElement[] = [];
  private cardContext?: CardPoolContext;
  private contextLabelZh = '';
  private contextLabelEn = '';
  private openedAtMs = 0;
  private warnShakeTimer: number | null = null;

  constructor(parent: HTMLElement, handlers: PregameBlindboxHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap blindbox-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card blindbox-card viral-floating-stage" data-role="blindbox-card" role="dialog" aria-modal="true" aria-labelledby="blindbox-title">
        <div class="blindbox-head">
          <div class="floating-banner-box">
            <img class="floating-banner-bg" data-src="${VIRAL_UI_ART.headerBanner}" alt="" draggable="false" />
            <h2 class="blindbox-title" id="blindbox-title" data-role="blindbox-title">开局大吉盲盒（3选1）</h2>
          </div>
          <div class="blindbox-head-tools">
            <span class="blindbox-wallet-pill">
              <img data-src="${HUD_ICONS.fish}" alt="" draggable="false" />
              <span data-role="blindbox-balance">可用 0</span>
            </span>
            <button type="button" class="lv-round-wood-btn blindbox-close-btn" data-qa="blindbox-close" aria-label="返回">
              <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
            </button>
          </div>
        </div>

        <p class="blindbox-sub" data-role="blindbox-sub"></p>

        <div class="blindbox-cards-row" data-role="blindbox-cards"></div>

        <div class="blindbox-actions-draw" data-role="blindbox-actions-draw">
          <button type="button" class="btn-clay-img btn-clay-green blindbox-btn-fish" data-qa="blindbox-draw-fish">
            <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayGreen}" alt="" draggable="false" />
            <span data-role="blindbox-fish-label">5 鱼抽卡（3选1）</span>
          </button>
          <button type="button" class="btn-wood-action btn-wood-ad blindbox-btn-ad hidden" data-qa="blindbox-draw-ad">
            <span class="ad-play-badge" aria-hidden="true">▶</span>
            <span data-role="blindbox-ad-label">视频免费抽（3选1）</span>
          </button>
          <button type="button" class="btn-clay-img btn-clay-amber blindbox-btn-skip" data-qa="blindbox-skip">
            <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayAmber}" alt="" draggable="false" />
            <span data-role="blindbox-skip-label">跳过直接开跑</span>
          </button>
        </div>

        <div class="blindbox-actions-drawn hidden" data-role="blindbox-actions-drawn">
          <button type="button" class="btn-clay-img btn-clay-green blindbox-btn-go" data-qa="blindbox-go">
            <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayGreen}" alt="" draggable="false" />
            <span data-role="blindbox-go-label">选定出发！</span>
          </button>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="blindbox-card"]')!;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="blindbox-title"]')!;
    this.subEl = this.root.querySelector<HTMLParagraphElement>('[data-role="blindbox-sub"]')!;
    this.balancePillEl = this.root.querySelector<HTMLSpanElement>('[data-role="blindbox-balance"]')!;
    this.cardsRowEl = this.root.querySelector<HTMLDivElement>('[data-role="blindbox-cards"]')!;
    this.actionsDrawEl = this.root.querySelector<HTMLDivElement>('[data-role="blindbox-actions-draw"]')!;
    this.actionsDrawnEl = this.root.querySelector<HTMLDivElement>('[data-role="blindbox-actions-drawn"]')!;
    this.fishDrawBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="blindbox-draw-fish"]')!;
    this.adDrawBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="blindbox-draw-ad"]')!;
    this.skipBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="blindbox-skip"]')!;
    this.goRunBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="blindbox-go"]')!;
    this.closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="blindbox-close"]')!;

    this.fishDrawBtn.addEventListener('click', () => this.handleFishDraw());
    this.adDrawBtn.addEventListener('click', () => void this.handleAdDraw());
    this.skipBtn.addEventListener('click', () => this.confirmAndClose([]));
    this.goRunBtn.addEventListener('click', () => this.confirmSelectedCard());
    this.closeBtn.addEventListener('click', () => this.cancel());
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.cancel();
    });
    window.addEventListener('keydown', this.handleWindowKeydown);
  }

  isVisible(): boolean {
    return this.visible;
  }

  hasRevealedCards(): boolean {
    return this.drawnCards.length > 0;
  }

  setAdSupported(supported: boolean): void {
    this.adSupported = supported;
    this.syncDrawButtons();
  }

  setFishBalance(balance: number): void {
    this.fishBalance = Math.max(0, Math.floor(balance));
    this.balancePillEl.textContent = L(`可用 ${this.fishBalance}`, `${this.fishBalance} Fish`);
    this.syncDrawButtons();
  }

  open(opts: {
    contextZh: string;
    contextEn: string;
    fishBalance: number;
    adSupported: boolean;
    cardContext?: CardPoolContext;
    isRestart?: boolean;
  }): void {
    this.contextLabelZh = opts.contextZh;
    this.contextLabelEn = opts.contextEn;
    this.isRestart = Boolean(opts.isRestart);
    this.fishBalance = Math.max(0, Math.floor(opts.fishBalance));
    this.adSupported = opts.adSupported;
    this.cardContext = opts.cardContext;
    this.adBusy = false;
    this.drawnCards = [];
    this.selectedIndex = 0;
    this.cardBtns = [];
    this.clearWarnShake();
    this.visible = true;
    this.openedAtMs = performance.now();
    this.renderMysterySlots();
    this.actionsDrawEl.classList.remove('hidden');
    this.actionsDrawnEl.classList.add('hidden');
    this.applyLocale();
    this.syncDrawButtons();
    this.root.classList.remove('hidden');
    retryBrokenImages(this.root);
    this.handlers.onVisibilityChange?.();
    const shouldAutoFocusInitial =
      document.activeElement instanceof HTMLElement &&
      document.activeElement.matches(':focus-visible');
    const initialFocus = !this.fishDrawBtn.disabled
      ? this.fishDrawBtn
      : !this.adDrawBtn.classList.contains('hidden') && !this.adDrawBtn.disabled
        ? this.adDrawBtn
        : this.skipBtn;
    if (shouldAutoFocusInitial) {
      window.requestAnimationFrame(() => {
        if (this.visible && document.body.contains(initialFocus)) {
          initialFocus.focus({ preventScroll: true });
        }
      });
    }
  }

  close(silent = false): void {
    if (!this.visible) return;
    this.visible = false;
    this.adBusy = false;
    this.clearWarnShake();
    if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.root.classList.add('hidden');
    if (!silent) {
      this.handlers.onVisibilityChange?.();
    }
  }

  cancel(): void {
    this.close();
    this.handlers.onCancel();
  }

  dispose(): void {
    this.clearWarnShake();
    window.removeEventListener('keydown', this.handleWindowKeydown);
    this.close(true);
    this.root.remove();
  }

  applyLocale(): void {
    this.titleEl.textContent = L('开局大吉盲盒（3选1）', 'Lucky Blindbox (Pick 1)');
    const targetCtx = L(this.contextLabelZh, this.contextLabelEn);
    this.subEl.textContent =
      this.drawnCards.length > 0
        ? L(
            `已抽出 3 张秘籍！点选任意 1 张（再点 1 次或点底部绿钮带入【${targetCtx}】）`,
            `Revealed 3 cards! Click to select, click again or Go for ${targetCtx}!`,
          )
        : this.isRestart
          ? L(
              `重新挑战【${targetCtx}】：花 ${PREGAME_BLINDBOX_COST_FISH} 鱼抽 3 张秘籍，任选 1 张开局`,
              `Retry ${targetCtx}: ${PREGAME_BLINDBOX_COST_FISH} fish to draw 3 cards & pick 1`,
            )
          : L(
              `即将进入【${targetCtx}】：花 ${PREGAME_BLINDBOX_COST_FISH} 鱼抽 3 张秘籍，任选 1 张开局`,
              `${targetCtx}: ${PREGAME_BLINDBOX_COST_FISH} fish to draw 3 cards & pick 1`,
            );
    this.balancePillEl.textContent = L(`可用 ${this.fishBalance}`, `${this.fishBalance} Fish`);

    const fishLabel = this.fishDrawBtn.querySelector('[data-role="blindbox-fish-label"]');
    if (fishLabel) {
      fishLabel.textContent = L(
        `${PREGAME_BLINDBOX_COST_FISH} 鱼抽卡（3选1）`,
        `${PREGAME_BLINDBOX_COST_FISH} Fish · Pick 1`,
      );
    }
    const adLabel = this.adDrawBtn.querySelector('[data-role="blindbox-ad-label"]');
    if (adLabel) {
      adLabel.textContent = this.adBusy
        ? L('加载视频中...', 'Loading...')
        : L('视频免费抽（3选1）', 'Watch Ad · Pick 1');
    }
    const skipLabel = this.skipBtn.querySelector('[data-role="blindbox-skip-label"]');
    if (skipLabel) skipLabel.textContent = L('跳过直接开跑', 'Skip & Run');

    this.closeBtn.setAttribute('aria-label', L('返回', 'Back'));
    if (this.drawnCards.length > 0) {
      this.renderDrawnCards();
      this.syncSelectedUi();
    } else {
      this.renderMysterySlots();
    }
  }

  handleGamepadAction(action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): boolean {
    if (!this.visible) return false;
    if (action === 'back') {
      this.cancel();
      return true;
    }
    if (action === 'confirm' && performance.now() - this.openedAtMs < 120) {
      return true;
    }
    if (this.drawnCards.length > 0) {
      if (action === 'left' || action === 'up') {
        this.setSelectedIndex((this.selectedIndex + this.drawnCards.length - 1) % this.drawnCards.length);
        return true;
      }
      if (action === 'right' || action === 'down') {
        this.setSelectedIndex((this.selectedIndex + 1) % this.drawnCards.length);
        return true;
      }
      if (action === 'confirm') {
        this.confirmSelectedCard();
        return true;
      }
      return true;
    }
    if (action === 'confirm') {
      const active = document.activeElement;
      if (active instanceof HTMLButtonElement && this.root.contains(active) && !active.disabled) {
        active.click();
      } else {
        this.confirmAndClose([]);
      }
      return true;
    }
    return true;
  }

  private clearWarnShake(): void {
    if (this.warnShakeTimer !== null) {
      window.clearTimeout(this.warnShakeTimer);
      this.warnShakeTimer = null;
    }
    this.subEl.classList.remove('is-warn-shake');
  }

  private showInlineInsufficientHint(): void {
    this.clearWarnShake();
    this.subEl.textContent = L(
      `鲜鱼不足 ${PREGAME_BLINDBOX_COST_FISH} 条，可直接跳过开跑哦`,
      `Need ${PREGAME_BLINDBOX_COST_FISH} fish to draw, or skip to start!`,
    );
    this.subEl.classList.add('is-warn-shake');
    this.warnShakeTimer = window.setTimeout(() => {
      this.warnShakeTimer = null;
      this.subEl.classList.remove('is-warn-shake');
    }, 1500);
  }

  private readonly handleWindowKeydown = (e: KeyboardEvent): void => {
    if (!this.visible || this.adBusy || e.repeat) return;
    if (this.drawnCards.length === 0) {
      if ((e.key === 'Enter' || e.key === ' ') && performance.now() - this.openedAtMs < 120) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1;
      const picked = this.drawnCards[idx];
      if (picked) {
        e.preventDefault();
        e.stopPropagation();
        this.confirmAndClose([picked]);
      }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      e.stopPropagation();
      this.setSelectedIndex((this.selectedIndex + this.drawnCards.length - 1) % this.drawnCards.length);
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      e.stopPropagation();
      this.setSelectedIndex((this.selectedIndex + 1) % this.drawnCards.length);
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      if (performance.now() - this.openedAtMs < 120) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const active = document.activeElement;
      if (active === this.closeBtn) return;
      e.preventDefault();
      e.stopPropagation();
      this.confirmSelectedCard();
    }
  };

  private handleFishDraw(): void {
    if (this.adBusy || this.drawnCards.length > 0) return;
    if (this.fishBalance < PREGAME_BLINDBOX_COST_FISH) {
      this.showInlineInsufficientHint();
      return;
    }
    const balanceBeforeSpend = this.fishBalance;
    const ok = this.handlers.onSpendFish(PREGAME_BLINDBOX_COST_FISH);
    if (!ok) {
      this.showInlineInsufficientHint();
      return;
    }
    // onSpendFish 会同步经 progression.subscribe -> ui.setProgressState 回写 setFishBalance；仅在单测无回调回写时本地兜底扣减一次
    if (this.fishBalance === balanceBeforeSpend) {
      this.fishBalance = Math.max(0, balanceBeforeSpend - PREGAME_BLINDBOX_COST_FISH);
    }
    this.revealThreeCards();
  }

  private async handleAdDraw(): Promise<void> {
    if (!this.adSupported || this.adBusy || this.drawnCards.length > 0 || !this.handlers.onWatchAd) {
      return;
    }
    this.adBusy = true;
    this.applyLocale();
    this.syncDrawButtons();
    try {
      const granted = await this.handlers.onWatchAd();
      if (!this.visible) return;
      this.adBusy = false;
      if (granted) {
        this.revealThreeCards();
      } else {
        this.applyLocale();
        this.syncDrawButtons();
      }
    } catch {
      this.adBusy = false;
      this.applyLocale();
      this.syncDrawButtons();
    }
  }

  private revealThreeCards(): void {
    this.drawnCards = drawBlindboxThreeCards(Math.random, this.cardContext);
    this.selectedIndex = 0;
    this.actionsDrawEl.classList.add('hidden');
    this.actionsDrawnEl.classList.remove('hidden');
    this.applyLocale();
    this.syncDrawButtons();
    this.cardBtns[0]?.focus();
  }

  private setSelectedIndex(idx: number): void {
    if (this.drawnCards.length === 0) return;
    const next = Math.max(0, Math.min(this.drawnCards.length - 1, idx));
    if (next !== this.selectedIndex) {
      this.selectedIndex = next;
    }
    this.syncSelectedUi();
    this.cardBtns[this.selectedIndex]?.focus({ preventScroll: true });
  }

  private syncSelectedUi(): void {
    this.cardBtns.forEach((btn, idx) => {
      const selected = idx === this.selectedIndex;
      btn.classList.toggle('is-selected', selected);
      btn.classList.toggle('is-focused', selected);
      btn.setAttribute('aria-pressed', String(selected));
      const tag = btn.querySelector<HTMLElement>('[data-role="blindbox-pick-tag"]');
      if (tag) {
        tag.textContent = selected ? L('已选 · 再点出发', 'PICKED · Click Go') : '';
        tag.classList.toggle('hidden', !selected);
      }
    });
    const picked = this.drawnCards[this.selectedIndex] ?? this.drawnCards[0];
    const goLabel = this.goRunBtn.querySelector('[data-role="blindbox-go-label"]');
    if (goLabel && picked) {
      goLabel.textContent = L(
        `选定「${picked.nameZh}」出发！`,
        `Start with ${picked.nameEn}!`,
      );
    }
  }

  private confirmSelectedCard(): void {
    const picked = this.drawnCards[this.selectedIndex] ?? this.drawnCards[0];
    this.confirmAndClose(picked ? [picked] : []);
  }

  private confirmAndClose(cards: RoguelikeCardSpec[]): void {
    const selected = cards.slice(0, 1);
    this.close();
    this.handlers.onConfirmRun(selected);
  }

  private syncDrawButtons(): void {
    const affordable = this.fishBalance >= PREGAME_BLINDBOX_COST_FISH;
    this.fishDrawBtn.disabled = !affordable || this.adBusy;
    this.adDrawBtn.classList.toggle('hidden', !this.adSupported);
    this.adDrawBtn.disabled = !this.adSupported || this.adBusy;
    this.skipBtn.disabled = this.adBusy;
  }

  private renderMysterySlots(): void {
    this.cardsRowEl.innerHTML = '';
    this.cardBtns = [];
    this.cardsRowEl.classList.remove('is-revealed-row');
    for (let i = 0; i < 3; i++) {
      const slot = document.createElement('div');
      slot.className = 'blindbox-slot is-mystery';
      slot.innerHTML = `
        <img class="blindbox-back-img" src="${VIRAL_UI_ART.blindboxBack}" alt="" draggable="false" />
        <span class="blindbox-mystery-pill">${L(`神秘祝福 #${i + 1}`, `Blessing #${i + 1}`)}</span>
      `;
      this.cardsRowEl.append(slot);
    }
  }

  private renderDrawnCards(): void {
    this.cardsRowEl.innerHTML = '';
    this.cardBtns = [];
    this.cardsRowEl.classList.add('is-revealed-row');
    this.drawnCards.forEach((card, idx) => {
      const frameUrl = getRarityFrameUrl(card.rarity);
      const iconUrl = ROGUELIKE_CARD_ICON_ART[card.id];
      const selected = idx === this.selectedIndex;
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = `blindbox-slot is-revealed is-selectable draft-option-btn viral-codex-card is-rarity-${card.rarity}${selected ? ' is-selected is-focused' : ''}`;
      slot.dataset.cardId = card.id;
      slot.setAttribute('data-qa', `blindbox-pick-${idx}`);
      slot.setAttribute('aria-pressed', String(selected));
      slot.style.setProperty('--reveal-delay', `${idx * 70}ms`);
      slot.innerHTML = `
        <img class="codex-frame-img" src="${frameUrl}" alt="" draggable="false" />
        <div class="codex-card-inner">
          <div class="codex-card-upper">
            <span class="draft-option-hotkey">${idx + 1}</span>
            <span class="draft-option-level${selected ? '' : ' hidden'}" data-role="blindbox-pick-tag">${selected ? L('已选 · 再点出发', 'PICKED · Click Go') : ''}</span>
            <img class="codex-card-3d-ico" src="${iconUrl}" alt="" draggable="false" />
          </div>
          <div class="codex-card-lower">
            <strong class="blindbox-slot-name codex-card-name">${L(card.nameZh, card.nameEn)}</strong>
            <span class="codex-card-tag is-rarity-${card.rarity}">${L(card.tagZh, card.tagEn)}</span>
            <p class="blindbox-slot-desc codex-card-desc">${L(card.descZh, card.descEn)}</p>
          </div>
        </div>
      `;
      let wasSelectedBeforePointerDown = false;
      slot.addEventListener('pointerdown', () => {
        wasSelectedBeforePointerDown = this.selectedIndex === idx;
      });
      slot.addEventListener('pointerenter', () => {
        // 仅悬停视觉高亮，不再在点击不同卡瞬间悄悄改写选定状态后又立刻启动；清晰区分悬停与确认
      });
      slot.addEventListener('focus', () => {
        if (slot.matches(':focus-visible') && this.selectedIndex !== idx) {
          this.selectedIndex = idx;
          this.syncSelectedUi();
        }
      });
      slot.addEventListener('click', (event) => {
        const isPointerClick = event.detail > 0;
        const armed = wasSelectedBeforePointerDown;
        wasSelectedBeforePointerDown = false;
        if (this.selectedIndex !== idx || (isPointerClick && !armed)) {
          this.setSelectedIndex(idx);
          return;
        }
        this.confirmAndClose([card]);
      });
      this.cardsRowEl.append(slot);
      this.cardBtns.push(slot);
    });
  }
}
