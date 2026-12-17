import { L } from '../i18n';
import {
  ROGUELIKE_EVO_TIER1_CARDS,
  ROGUELIKE_EVO_TIER2_CARDS,
  type RoguelikeCardId,
  type RoguelikeCardRarity,
  type RoguelikeCardSpec,
} from '../roguelike-cards';
import { retryBrokenImages } from './asset-preloader';
import { ROGUELIKE_CARD_ICON_ART, VIRAL_UI_ART } from './home-art';

function getRarityFrameUrl(rarity: RoguelikeCardRarity): string {
  if (rarity === 'legend') return VIRAL_UI_ART.codexCardLegend;
  if (rarity === 'rare') return VIRAL_UI_ART.codexCardRare;
  return VIRAL_UI_ART.codexCardCommon;
}

export interface RoguelikeDraftHandlers {
  onPickCard: (cardId: RoguelikeCardId) => void;
  onVisibilityChange?: () => void;
}

/**
 * 无尽/每日菜市场肉鸽大闹模式：每存满 5 条鱼安全下墙触发的独立 3D 实体卡三选一《街头猫王秘籍》弹窗。
 */
export class RoguelikeDraftOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly handlers: RoguelikeDraftHandlers;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subEl: HTMLParagraphElement;
  private readonly evoHintEl: HTMLDivElement;
  private readonly optionsEl: HTMLDivElement;
  private readonly optionBtns: HTMLButtonElement[] = [];

  private visible = false;
  private choices: RoguelikeCardSpec[] = [];
  private totalPicked = 0;
  private bankedFish = 0;
  private activeStacks: Partial<Record<RoguelikeCardId, number>> = {};
  private focusedIndex = -1;

  constructor(parent: HTMLElement, handlers: RoguelikeDraftHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap draft-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card draft-card viral-floating-stage" data-role="draft-card" role="dialog" aria-modal="true" aria-labelledby="draft-title">
        <div class="draft-head">
          <div class="floating-banner-box">
            <img class="floating-banner-bg" data-src="${VIRAL_UI_ART.headerBanner}" alt="" draggable="false" />
            <h2 class="draft-title" id="draft-title" data-role="draft-title">街头猫王秘籍（3选1）</h2>
          </div>
          <p class="draft-sub" data-role="draft-sub"></p>
          <div class="draft-evo-pill hidden" data-role="draft-evo-pill"></div>
        </div>
        <div class="draft-options" data-role="draft-options"></div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="draft-card"]')!;
    this.card.tabIndex = -1;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="draft-title"]')!;
    this.subEl = this.root.querySelector<HTMLParagraphElement>('[data-role="draft-sub"]')!;
    this.evoHintEl = this.root.querySelector<HTMLDivElement>('[data-role="draft-evo-pill"]')!;
    this.optionsEl = this.root.querySelector<HTMLDivElement>('[data-role="draft-options"]')!;

    window.addEventListener('keydown', this.handleWindowKeydown);
  }

  isVisible(): boolean {
    return this.visible;
  }

  open(
    choices: RoguelikeCardSpec[],
    state: {
      totalPicked: number;
      bankedFish: number;
      activeStacks?: Partial<Record<RoguelikeCardId, number>>;
    },
  ): void {
    this.choices = choices.slice(0, 3);
    this.totalPicked = Math.max(0, state.totalPicked);
    this.bankedFish = Math.max(0, state.bankedFish);
    this.activeStacks = { ...(state.activeStacks ?? {}) };
    this.focusedIndex = this.choices.length > 0 ? 0 : -1;
    this.visible = true;
    this.optionsEl.dataset.inputMode = 'keyboard';
    this.applyLocale();
    this.syncFocusVisual(false);
    this.root.classList.remove('hidden');
    this.card.focus({ preventScroll: true });
    retryBrokenImages(this.root);
    this.handlers.onVisibilityChange?.();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    this.handlers.onVisibilityChange?.();
  }

  dispose(): void {
    this.close();
    window.removeEventListener('keydown', this.handleWindowKeydown);
    this.root.remove();
  }

  applyLocale(): void {
    this.titleEl.textContent = L('街头猫王秘籍（3选1）', 'Alley King Codex (Pick 1)');
    this.subEl.textContent = L(
      `已存满 ${this.bankedFish} 条鱼！按 1 / 2 / 3 或点击挑选 1 本秘籍武装全场`,
      `${this.bankedFish} fish banked! Pick 1 boost card right now (Keys 1 / 2 / 3)`,
    );
    const nextCount = this.totalPicked + 1;
    if (nextCount === ROGUELIKE_EVO_TIER1_CARDS) {
      this.evoHintEl.classList.remove('hidden');
      this.evoHintEl.textContent = L(
        '本次选取即触发一阶进化：街巷霸主猫（体型 +8% · 金电弧）',
        'Next pick triggers Tier 1 Evolution: Alley Overlord (+8% size & spark)',
      );
    } else if (nextCount === ROGUELIKE_EVO_TIER2_CARDS) {
      this.evoHintEl.classList.remove('hidden');
      this.evoHintEl.textContent = L(
        '本次选取即触发终极进化：传奇金色猫王（体型 +16% · 金闪电）',
        'Next pick triggers Tier 2 Evolution: Golden Cat King (+16% size & storm)',
      );
    } else {
      const targetNext = nextCount < ROGUELIKE_EVO_TIER1_CARDS ? ROGUELIKE_EVO_TIER1_CARDS : ROGUELIKE_EVO_TIER2_CARDS;
      if (this.totalPicked < ROGUELIKE_EVO_TIER2_CARDS) {
        const remain = targetNext - this.totalPicked;
        this.evoHintEl.classList.remove('hidden');
        this.evoHintEl.textContent = L(
          `已修习 ${this.totalPicked} 本秘籍 · 再拿 ${remain} 本解锁形态进化`,
          `${this.totalPicked} cards active · ${remain} more to next Evolution`,
        );
      } else {
        this.evoHintEl.classList.add('hidden');
      }
    }
    this.renderChoices();
  }

  handleGamepadAction(action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): boolean {
    if (!this.visible || this.optionBtns.length === 0) return false;
    if (action === 'left' || action === 'up') {
      this.optionsEl.dataset.inputMode = 'keyboard';
      this.focusedIndex =
        this.focusedIndex < 0
          ? this.optionBtns.length - 1
          : (this.focusedIndex + this.optionBtns.length - 1) % this.optionBtns.length;
      this.syncFocusVisual();
      return true;
    }
    if (action === 'right' || action === 'down') {
      this.optionsEl.dataset.inputMode = 'keyboard';
      this.focusedIndex = this.focusedIndex < 0 ? 0 : (this.focusedIndex + 1) % this.optionBtns.length;
      this.syncFocusVisual();
      return true;
    }
    if (action === 'confirm') {
      const picked =
        this.choices[this.focusedIndex >= 0 ? this.focusedIndex : 0] ?? this.choices[0];
      if (picked) this.selectCard(picked.id);
      return true;
    }
    if (action === 'back') {
      return true;
    }
    return true;
  }

  private readonly handleWindowKeydown = (e: KeyboardEvent): void => {
    if (!this.visible) return;
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      const idx = Number(e.key) - 1;
      const choice = this.choices[idx];
      if (choice) {
        e.preventDefault();
        e.stopPropagation();
        this.selectCard(choice.id);
      }
      return;
    }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      e.preventDefault();
      e.stopPropagation();
      this.handleGamepadAction('left');
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      e.stopPropagation();
      this.handleGamepadAction('right');
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      this.handleGamepadAction('confirm');
    }
  };

  private selectCard(cardId: RoguelikeCardId): void {
    this.close();
    this.handlers.onPickCard(cardId);
  }

  private renderChoices(): void {
    this.optionsEl.innerHTML = '';
    this.optionBtns.length = 0;

    this.choices.forEach((card, idx) => {
      const curLv = this.activeStacks[card.id] ?? 0;
      const lvBadge = curLv > 0 ? `Lv.${curLv} → ${curLv + 1}` : L('新秘籍', 'NEW');
      const frameUrl = getRarityFrameUrl(card.rarity);
      const iconUrl = ROGUELIKE_CARD_ICON_ART[card.id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `draft-option-btn viral-codex-card is-rarity-${card.rarity}${idx === this.focusedIndex ? ' is-focused' : ''}`;
      btn.dataset.cardId = card.id;
      btn.setAttribute('data-qa', `draft-pick-${idx}`);
      btn.innerHTML = `
        <img class="codex-frame-img" src="${frameUrl}" alt="" draggable="false" />
        <div class="codex-card-inner">
          <div class="codex-card-upper">
            <span class="draft-option-hotkey">${idx + 1}</span>
            <span class="draft-option-level">${lvBadge}</span>
            <img class="codex-card-3d-ico" src="${iconUrl}" alt="" draggable="false" />
          </div>
          <div class="codex-card-lower">
            <strong class="draft-option-name codex-card-name">${L(card.nameZh, card.nameEn)}</strong>
            <span class="draft-option-tag codex-card-tag is-rarity-${card.rarity}">${L(card.tagZh, card.tagEn)}</span>
            <p class="draft-option-desc codex-card-desc">${L(card.descZh, card.descEn)}</p>
          </div>
        </div>
      `;
      btn.addEventListener('click', () => this.selectCard(card.id));
      const onPointerActive = (): void => {
        this.optionsEl.dataset.inputMode = 'pointer';
        if (this.focusedIndex !== idx) {
          this.focusedIndex = idx;
          this.syncFocusVisual(false);
        }
      };
      btn.addEventListener('pointerenter', onPointerActive);
      btn.addEventListener('pointermove', onPointerActive);
      btn.addEventListener('focus', () => {
        this.optionsEl.dataset.inputMode = 'keyboard';
        this.focusedIndex = idx;
        this.syncFocusVisual(false);
      });
      this.optionsEl.append(btn);
      this.optionBtns.push(btn);
    });
  }

  private syncFocusVisual(grabDomFocus = true): void {
    this.optionBtns.forEach((btn, idx) => {
      btn.classList.toggle('is-focused', idx === this.focusedIndex);
      if (grabDomFocus && idx === this.focusedIndex) btn.focus();
    });
  }
}
