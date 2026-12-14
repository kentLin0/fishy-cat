import { ACHIEVEMENTS, type AchievementId, type AchievementMeta } from '../achievements';
import { L } from '../i18n';
import { retryBrokenImages } from './asset-preloader';
import { ACHIEVEMENT_COIN_ART, RANK_UI_ART } from './home-art';
import { stallAwningSvg, subtitleSproutSvg } from './stall-modal';

export interface AchievementsOverlayHandlers {
  onVisibilityChange: () => void;
}

interface AchievementCardRefs {
  meta: AchievementMeta;
  el: HTMLDivElement;
  statusEl: HTMLSpanElement;
  titleEl: HTMLElement;
  descEl: HTMLParagraphElement;
}

const UNLOCKED_BADGE_SVG = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5.5 12.6l4.2 4.2 8.8-9.2" fill="none" stroke="#fffef4" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const LOCKED_BADGE_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M8 10.5V8.2a4 4 0 0 1 8 0v2.3" fill="none" stroke="#fffcf4" stroke-width="2.2" stroke-linecap="round"/><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.6" fill="none" stroke="#fffcf4" stroke-width="2.1"/><circle cx="12" cy="15.2" r="1.2" fill="#fffcf4"/></svg>`;

/**
 * 独立 3×3 九宫格成就徽章展示弹窗：
 * - 未解锁呈现灰银软黏土压印态，已解锁点亮专属 3D 暖金色浮雕金币并同步 OpenGame 成就进度。
 */
export class AchievementsOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly handlers: AchievementsOverlayHandlers;
  private readonly titleEl: HTMLHeadingElement;
  private readonly progressEl: HTMLDivElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly gridEl: HTMLDivElement;
  private readonly cardRefs = new Map<AchievementId, AchievementCardRefs>();

  private unlockedIds = new Set<string>();
  private visible = false;

  constructor(parent: HTMLElement, handlers: AchievementsOverlayHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap ach-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card ach-card" data-role="ach-card" role="dialog" aria-modal="true" aria-labelledby="ach-modal-title">
        <div class="modal-inline-awning" aria-hidden="true">${stallAwningSvg('clear')}</div>
        <div class="ach-head">
          <div class="ach-title-row">
            ${subtitleSproutSvg('left')}
            <h2 class="ach-title" id="ach-modal-title" data-role="ach-title" data-text="成就徽章">成就徽章</h2>
            ${subtitleSproutSvg('right')}
          </div>
          <div class="ach-progress-pill" data-role="ach-progress">已解锁 0 / ${ACHIEVEMENTS.length}</div>
          <button type="button" class="lv-round-wood-btn ach-close-btn" data-qa="ach-close" aria-label="关闭成就柜" title="关闭（Esc）">
            <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
          </button>
        </div>
        <div class="ach-grid" data-role="ach-grid"></div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="ach-card"]')!;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="ach-title"]')!;
    this.progressEl = this.root.querySelector<HTMLDivElement>('[data-role="ach-progress"]')!;
    this.closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="ach-close"]')!;
    this.gridEl = this.root.querySelector<HTMLDivElement>('[data-role="ach-grid"]')!;

    for (const meta of ACHIEVEMENTS) {
      const itemEl = document.createElement('div');
      itemEl.className = 'ach-item is-locked';
      itemEl.dataset.achId = meta.id;
      itemEl.innerHTML = `
        <div class="ach-coin-wrap">
          <img class="ach-coin-img" data-src="${ACHIEVEMENT_COIN_ART[meta.id]}" alt="" draggable="false" />
          <span class="ach-status-badge" data-role="ach-status" aria-hidden="true">${LOCKED_BADGE_SVG}</span>
        </div>
        <strong class="ach-item-title" data-role="ach-item-title"></strong>
        <p class="ach-item-desc" data-role="ach-item-desc"></p>
      `;
      this.gridEl.append(itemEl);

      this.cardRefs.set(meta.id, {
        meta,
        el: itemEl,
        statusEl: itemEl.querySelector<HTMLSpanElement>('[data-role="ach-status"]')!,
        titleEl: itemEl.querySelector<HTMLElement>('[data-role="ach-item-title"]')!,
        descEl: itemEl.querySelector<HTMLParagraphElement>('[data-role="ach-item-desc"]')!,
      });
    }

    this.closeBtn.addEventListener('click', () => {
      this.closeBtn.blur();
      this.close();
    });
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) {
        this.close();
      }
    });

    this.applyLocale();
    this.renderStatus();
  }

  isVisible(): boolean {
    return this.visible;
  }

  open(): void {
    retryBrokenImages(this.root, 2);
    const wasVisible = this.visible;
    this.visible = true;
    this.root.classList.remove('hidden');
    if (!wasVisible) {
      this.handlers.onVisibilityChange();
    }
    this.closeBtn.focus();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.handlers.onVisibilityChange();
  }

  setUnlockedIds(ids: readonly string[]): void {
    this.unlockedIds = new Set(ids);
    this.renderStatus();
  }

  applyLocale(): void {
    const titleText = L('成就徽章', 'Achievements');
    this.titleEl.textContent = titleText;
    this.titleEl.setAttribute('data-text', titleText);
    this.closeBtn.setAttribute('aria-label', L('关闭成就柜', 'Close achievements'));
    this.closeBtn.title = L('关闭（Esc）', 'Close (Esc)');
    for (const ref of this.cardRefs.values()) {
      ref.titleEl.textContent = L(ref.meta.titleZh, ref.meta.titleEn);
      ref.descEl.textContent = L(ref.meta.descZh, ref.meta.descEn);
    }
    this.renderProgress();
  }

  dispose(): void {
    this.root.remove();
  }

  private renderStatus(): void {
    for (const ref of this.cardRefs.values()) {
      const unlocked = this.unlockedIds.has(ref.meta.id);
      ref.el.classList.toggle('is-unlocked', unlocked);
      ref.el.classList.toggle('is-locked', !unlocked);
      ref.statusEl.innerHTML = unlocked ? UNLOCKED_BADGE_SVG : LOCKED_BADGE_SVG;
    }
    this.renderProgress();
  }

  private renderProgress(): void {
    let unlockedCount = 0;
    for (const meta of ACHIEVEMENTS) {
      if (this.unlockedIds.has(meta.id)) unlockedCount++;
    }
    const total = ACHIEVEMENTS.length;
    this.progressEl.textContent = L(
      `已解锁 ${unlockedCount} / ${total}`,
      `${unlockedCount} / ${total} Unlocked`,
    );
    this.progressEl.classList.toggle('is-complete', unlockedCount >= total);
  }
}
