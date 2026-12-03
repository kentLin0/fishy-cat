import cardNormalUrl from '../assets/ui/levels/card-normal.png';
import cardFinaleUrl from '../assets/ui/levels/card-finale.png';
import titleSelectUrl from '../assets/ui/levels/title-select.png';
import btnArrowLeftUrl from '../assets/ui/levels/btn-arrow-left.png';
import btnCloseWoodUrl from '../assets/ui/levels/btn-close-wood.png';
import badgeLockUrl from '../assets/ui/levels/badge-lock.png';
import badgeClearedUrl from '../assets/ui/levels/badge-cleared.png';
import btnOrangeWoodUrl from '../assets/ui/levels/btn-orange-wood.png';
import { STALL_ART, subtitleSproutSvg } from './stall-modal';
import { ALL_LEVELS, TOTAL_LEVELS, type LevelConfig } from '../levels';
import { formatClearTimeMs } from '../leaderboard-service';
import type { PlayerProgressState } from '../progression';

export const LEVEL_SELECT_ART = {
  cardNormal: cardNormalUrl,
  cardFinale: cardFinaleUrl,
  titleSelect: titleSelectUrl,
  btnArrowLeft: btnArrowLeftUrl,
  btnCloseWood: btnCloseWoodUrl,
  badgeLock: badgeLockUrl,
  badgeCleared: badgeClearedUrl,
  btnOrangeWood: btnOrangeWoodUrl,
  btnGreenWood: STALL_ART.btnGreenWood,
} as const;

export interface LevelSelectHandlers {
  onSelectAndPlay: (level: number) => void;
  onWatchEnding: () => void;
  onLockedTap: (requiredPrevLevel: number, targetLevel: number) => void;
  onVisibilityChange: () => void;
}

interface CardSlotRefs {
  slot: HTMLDivElement;
  card: HTMLDivElement;
  statusTag: HTMLSpanElement;
  clearedStamp: HTMLImageElement;
  bestRow: HTMLDivElement;
  lockVeil: HTMLDivElement;
  lockImg: HTMLImageElement;
  ctaBtn: HTMLButtonElement;
  ctaBg: HTMLImageElement;
  ctaLabel: HTMLSpanElement;
}

/**
 * 10 关 3D 软黏土左右侧滑关卡大木卡弹窗：
 * - 第 1~9 关使用青绿条纹雨棚大木卡 + 翠绿双鱼木牌按钮，第 10 关终章使用暖金雨棚大木卡 + 暖橘双鱼木牌按钮；
 * - 支持触摸/鼠标左右跟手拖拽滑动、左右圆木箭头、点击相邻卡片、底部 10 关圆点直达、键盘方向键与滚轮切关；
 * - 严格按顺序解锁：未解锁关卡展示 3D 软黏土小挂锁，点击触发萌趣摇锁与提示；
 * - 第 10 关通关后在终章卡下方露出「回看温情结局视频」入口。
 */
export class LevelSelectOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly handlers: LevelSelectHandlers;
  private readonly progressTextEl: HTMLSpanElement;
  private readonly viewportEl: HTMLDivElement;
  private readonly trackEl: HTMLDivElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly dotsEl: HTMLDivElement;
  private readonly endingDockBtn: HTMLButtonElement;

  private readonly slots = new Map<number, CardSlotRefs>();
  private readonly dotButtons = new Map<number, HTMLButtonElement>();

  private visible = false;
  private progress: PlayerProgressState | null = null;
  private activeIndex = 0; // 0 .. TOTAL_LEVELS - 1

  // 拖拽手势状态
  private dragPointerId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragDeltaX = 0;
  private dragAxisLocked: 'none' | 'x' | 'y' = 'none';
  private dragMoved = false;
  private suppressClickUntil = 0;
  private lastWheelTs = 0;

  constructor(parent: HTMLElement, handlers: LevelSelectHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap level-select-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card level-select-card lv-carousel-shell" data-role="level-select-card">
        <div class="lv-carousel-header">
          <div class="lv-header-spacer" aria-hidden="true"></div>
          <div class="lv-title-block">
            <h2 class="lv-title-art-wrap" aria-label="选关出发！">
              <span class="sr-only">选关出发！</span>
              <img class="lv-title-art" src="${LEVEL_SELECT_ART.titleSelect}" alt="" draggable="false" />
            </h2>
            <div class="lv-header-subtitle">
              ${subtitleSproutSvg('left')}
              <span class="lv-progress-text" data-role="level-progress-pill">已通关 0 / ${TOTAL_LEVELS} 关 · 左右滑动选关</span>
              ${subtitleSproutSvg('right')}
            </div>
          </div>
          <button type="button" class="lv-round-wood-btn lv-close-wood-btn" data-qa="level-select-close" aria-label="关闭选关" title="关闭（Esc）">
            <img src="${LEVEL_SELECT_ART.btnCloseWood}" alt="" draggable="false" />
          </button>
        </div>

        <div class="lv-carousel-stage" data-role="lv-carousel-stage">
          <button type="button" class="lv-round-wood-btn lv-nav-arrow lv-nav-prev" data-qa="level-prev" aria-label="上一关">
            <img src="${LEVEL_SELECT_ART.btnArrowLeft}" alt="" draggable="false" />
          </button>

          <div class="lv-carousel-viewport" data-role="lv-carousel-viewport" role="region" aria-roledescription="carousel" aria-label="十关大木卡侧滑选择">
            <div class="lv-carousel-track" data-role="level-card-grid" role="list"></div>
          </div>

          <button type="button" class="lv-round-wood-btn lv-nav-arrow lv-nav-next" data-qa="level-next" aria-label="下一关">
            <img src="${LEVEL_SELECT_ART.btnArrowLeft}" alt="" draggable="false" />
          </button>
        </div>

        <div class="lv-carousel-footer">
          <button type="button" class="stall-mini-btn lv-ending-dock-btn hidden" data-qa="level-10-watch-ending">
            🎬 回看温情结局视频
          </button>
          <div class="lv-dots-bar" data-role="lv-dots-bar" role="tablist" aria-label="快速跳转关卡"></div>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="level-select-card"]')!;
    this.progressTextEl = this.root.querySelector<HTMLSpanElement>('[data-role="level-progress-pill"]')!;
    this.viewportEl = this.root.querySelector<HTMLDivElement>('[data-role="lv-carousel-viewport"]')!;
    this.trackEl = this.root.querySelector<HTMLDivElement>('[data-role="level-card-grid"]')!;
    this.prevBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-prev"]')!;
    this.nextBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-next"]')!;
    this.dotsEl = this.root.querySelector<HTMLDivElement>('[data-role="lv-dots-bar"]')!;
    this.endingDockBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-10-watch-ending"]')!;

    const closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-select-close"]')!;
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.close();
    });

    this.prevBtn.addEventListener('click', () => {
      this.prevBtn.blur();
      this.stepBy(-1);
    });
    this.nextBtn.addEventListener('click', () => {
      this.nextBtn.blur();
      this.stepBy(1);
    });

    this.endingDockBtn.addEventListener('click', () => {
      this.endingDockBtn.blur();
      this.close();
      this.handlers.onWatchEnding();
    });

    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });

    // 构建 10 张 3D 关卡大木卡与 10 颗底部进度圆点
    for (const cfg of ALL_LEVELS) {
      const refs = this.buildLevelCardSlot(cfg);
      this.trackEl.append(refs.slot);
      this.slots.set(cfg.level, refs);

      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `lv-dot-btn${cfg.hasEndingVideo ? ' is-finale' : ''}`;
      dot.dataset.level = String(cfg.level);
      dot.dataset.qa = `level-dot-${cfg.level}`;
      dot.setAttribute('role', 'tab');
      dot.setAttribute('aria-label', `第 ${cfg.level} 关 · ${cfg.name}`);
      dot.innerHTML = `<span class="lv-dot-num">${cfg.level}</span>`;
      dot.addEventListener('click', () => {
        dot.blur();
        this.setActiveIndex(cfg.level - 1);
      });
      this.dotsEl.append(dot);
      this.dotButtons.set(cfg.level, dot);
    }

    // 绑定左右侧滑指针手势、滚轮与键盘导航
    this.viewportEl.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.viewportEl.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
  }

  private buildLevelCardSlot(cfg: LevelConfig): CardSlotRefs {
    const isFinale = cfg.hasEndingVideo;
    const cardBgUrl = isFinale ? LEVEL_SELECT_ART.cardFinale : LEVEL_SELECT_ART.cardNormal;
    const ctaBgUrl = isFinale ? LEVEL_SELECT_ART.btnOrangeWood : LEVEL_SELECT_ART.btnGreenWood;
    const timeValText = cfg.timeLimitSec > 0 ? `${cfg.timeLimitSec} 秒` : '不限时';
    const timeLabelText = cfg.timeLimitSec > 0 ? '限时挑战' : '教学模式';

    const slot = document.createElement('div');
    slot.className = `lv-card-slot${isFinale ? ' is-finale' : ''}`;
    slot.dataset.level = String(cfg.level);
    slot.dataset.qa = `level-card-${cfg.level}`;
    slot.setAttribute('role', 'listitem');
    slot.innerHTML = `
      <div class="lv-wood-card${isFinale ? ' is-finale' : ''}">
        <img class="lv-wood-bg" src="${cardBgUrl}" alt="" draggable="false" />
        <img class="lv-cleared-stamp hidden" data-role="lv-cleared-stamp" src="${LEVEL_SELECT_ART.badgeCleared}" alt="已通关" draggable="false" />

        <div class="lv-board-content">
          <div class="lv-board-top-row">
            <span class="lv-level-pill${isFinale ? ' is-finale' : ''}">
              <i aria-hidden="true">${cfg.icon}</i> 第 ${cfg.level} 关${isFinale ? ' · 终章' : ''}
            </span>
            <span class="lv-status-badge" data-role="lv-status">未解锁</span>
          </div>

          <h3 class="lv-board-name">${cfg.name}</h3>
          <div class="lv-board-feature">${cfg.featureTag}</div>
          <p class="lv-board-desc">${cfg.subtitle}</p>

          <div class="lv-board-metrics">
            <div class="lv-metric-pill">
              <span class="lv-metric-label">🐟 目标鲜鱼</span>
              <strong class="lv-metric-val">${cfg.targetFish} 条</strong>
            </div>
            <div class="lv-metric-pill">
              <span class="lv-metric-label">${cfg.timeLimitSec > 0 ? '⏱' : '🐾'} ${timeLabelText}</span>
              <strong class="lv-metric-val">${timeValText}</strong>
            </div>
          </div>

          <div class="lv-board-record" data-role="lv-best"></div>
        </div>

        <div class="lv-lock-veil hidden" data-role="lv-lock-veil" aria-hidden="true">
          <img class="lv-lock-img" data-role="lv-lock-img" src="${LEVEL_SELECT_ART.badgeLock}" alt="" draggable="false" />
          <span class="lv-lock-hint">通关第 ${Math.max(1, cfg.level - 1)} 关后解锁</span>
        </div>

        <button type="button" class="lv-wood-cta-btn${isFinale ? ' is-orange' : ' is-green'}" data-qa="level-play-${cfg.level}">
          <img class="lv-wood-cta-bg" data-role="lv-cta-bg" src="${ctaBgUrl}" alt="" draggable="false" />
          <span class="lv-wood-cta-label" data-role="lv-cta-label">开始第 ${cfg.level} 关</span>
        </button>
      </div>
    `;

    const card = slot.querySelector<HTMLDivElement>('.lv-wood-card')!;
    const statusTag = slot.querySelector<HTMLSpanElement>('[data-role="lv-status"]')!;
    const clearedStamp = slot.querySelector<HTMLImageElement>('[data-role="lv-cleared-stamp"]')!;
    const bestRow = slot.querySelector<HTMLDivElement>('[data-role="lv-best"]')!;
    const lockVeil = slot.querySelector<HTMLDivElement>('[data-role="lv-lock-veil"]')!;
    const lockImg = slot.querySelector<HTMLImageElement>('[data-role="lv-lock-img"]')!;
    const ctaBtn = slot.querySelector<HTMLButtonElement>(`[data-qa="level-play-${cfg.level}"]`)!;
    const ctaBg = slot.querySelector<HTMLImageElement>('[data-role="lv-cta-bg"]')!;
    const ctaLabel = slot.querySelector<HTMLSpanElement>('[data-role="lv-cta-label"]')!;

    // 点击卡片本身：若是邻卡则丝滑滚动居中；若是居中锁定卡则触发摇锁与提示
    slot.addEventListener('click', (event) => {
      if (performance.now() < this.suppressClickUntil) return;
      const idx = cfg.level - 1;
      if (idx !== this.activeIndex) {
        event.preventDefault();
        event.stopPropagation();
        this.setActiveIndex(idx);
        return;
      }
      // 点到居中卡片的空白区且未解锁，给予贴心摇锁反馈
      if (!this.isLevelUnlocked(cfg.level) && event.target !== ctaBtn && !ctaBtn.contains(event.target as Node)) {
        this.triggerLockedFeedback(cfg.level);
      }
    });

    ctaBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      ctaBtn.blur();
      if (performance.now() < this.suppressClickUntil) return;
      const idx = cfg.level - 1;
      if (idx !== this.activeIndex) {
        this.setActiveIndex(idx);
        return;
      }
      this.activateLevel(cfg.level);
    });

    return {
      slot,
      card,
      statusTag,
      clearedStamp,
      bestRow,
      lockVeil,
      lockImg,
      ctaBtn,
      ctaBg,
      ctaLabel,
    };
  }

  private isLevelUnlocked(level: number): boolean {
    const highest = this.progress?.highestLevelCleared ?? 0;
    return level <= Math.min(TOTAL_LEVELS, highest + 1);
  }

  private triggerLockedFeedback(level: number): void {
    const refs = this.slots.get(level);
    if (refs) {
      refs.lockImg.classList.remove('is-shaking');
      void refs.lockImg.offsetWidth;
      refs.lockImg.classList.add('is-shaking');
    }
    this.handlers.onLockedTap(Math.max(1, level - 1), level);
  }

  private activateLevel(level: number): void {
    if (!this.isLevelUnlocked(level)) {
      this.triggerLockedFeedback(level);
      return;
    }
    this.close();
    this.handlers.onSelectAndPlay(level);
  }

  private stepBy(delta: number): void {
    this.setActiveIndex(this.activeIndex + delta);
  }

  private setActiveIndex(rawIndex: number): void {
    const clamped = Math.max(0, Math.min(TOTAL_LEVELS - 1, Math.round(rawIndex)));
    this.activeIndex = clamped;
    this.dragDeltaX = 0;
    this.updateCarouselTransforms(false);
    this.updateNavAndFooter();
  }

  private updateCarouselTransforms(isDragging: boolean): void {
    this.trackEl.classList.toggle('is-dragging', isDragging);
    // 计算像素拖拽比例（转为卡片步进偏移分数）
    const cardWidthCss = Math.max(220, this.getPrimarySlotCssWidth());
    const dragFraction = isDragging ? this.dragDeltaX / (cardWidthCss * 0.9) : 0;

    for (const cfg of ALL_LEVELS) {
      const refs = this.slots.get(cfg.level);
      if (!refs) continue;
      const idx = cfg.level - 1;
      const offset = idx - this.activeIndex + dragFraction;
      const absOff = Math.abs(offset);

      // 视口仅呈现聚焦卡及其左右相邻卡；拖动超过半步时预备卡柔和淡入，静止时两侧零残影
      const opacity =
        absOff <= 1
          ? 1 - absOff * 0.16
          : absOff < 1.55
            ? 0.84 * (1 - (absOff - 1) / 0.55)
            : 0;
      const clampedVisible = opacity > 0.01;
      const isCenter = !isDragging && idx === this.activeIndex;
      const isNeighbor = !isDragging && Math.abs(idx - this.activeIndex) === 1;

      refs.slot.classList.toggle('is-active', isCenter);
      refs.slot.classList.toggle('is-neighbor', isNeighbor);
      refs.slot.classList.toggle('is-far', !clampedVisible);
      refs.slot.setAttribute('aria-hidden', String(!isCenter && !isNeighbor));
      refs.ctaBtn.tabIndex = isCenter ? 0 : -1;

      // 通过 CSS 自定义属性交由样式表做横屏 / 竖屏精确位移与透视缩放
      refs.slot.style.setProperty('--lv-offset', offset.toFixed(4));
      refs.slot.style.setProperty('--lv-abs', Math.min(2, absOff).toFixed(4));
      refs.slot.style.setProperty('--lv-opacity', opacity.toFixed(3));
      refs.slot.style.zIndex = String(Math.max(1, 30 - Math.round(absOff * 10)));
    }
  }

  private getPrimarySlotCssWidth(): number {
    const activeSlot = this.slots.get(this.activeIndex + 1)?.slot;
    if (!activeSlot) return 320;
    const rect = activeSlot.getBoundingClientRect();
    return rect.width > 40 ? rect.width : 320;
  }

  private updateNavAndFooter(): void {
    this.prevBtn.disabled = this.activeIndex <= 0;
    this.nextBtn.disabled = this.activeIndex >= TOTAL_LEVELS - 1;

    const highest = this.progress?.highestLevelCleared ?? 0;
    const activeLevel = this.activeIndex + 1;
    const showEndingBtn = activeLevel === TOTAL_LEVELS && highest >= TOTAL_LEVELS;
    this.endingDockBtn.classList.toggle('hidden', !showEndingBtn);

    for (const cfg of ALL_LEVELS) {
      const dot = this.dotButtons.get(cfg.level);
      if (!dot) continue;
      const isCurrentDot = cfg.level === activeLevel;
      dot.classList.toggle('is-active', isCurrentDot);
      dot.setAttribute('aria-selected', String(isCurrentDot));
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (!this.visible) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.dragPointerId = event.pointerId;
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.dragDeltaX = 0;
    this.dragAxisLocked = 'none';
    this.dragMoved = false;
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.visible || this.dragPointerId !== event.pointerId) return;
    const dx = event.clientX - this.dragStartX;
    const dy = event.clientY - this.dragStartY;

    if (this.dragAxisLocked === 'none') {
      if (Math.hypot(dx, dy) < 9) return;
      this.dragAxisLocked = Math.abs(dx) >= Math.abs(dy) * 0.85 ? 'x' : 'y';
      if (this.dragAxisLocked === 'y') {
        this.dragPointerId = null;
        return;
      }
      this.dragMoved = true;
    }

    if (this.dragAxisLocked === 'x') {
      // 首尾边界柔和橡皮筋阻尼
      const atStartBounce = this.activeIndex === 0 && dx > 0;
      const atEndBounce = this.activeIndex === TOTAL_LEVELS - 1 && dx < 0;
      this.dragDeltaX = atStartBounce || atEndBounce ? dx * 0.28 : dx;
      this.updateCarouselTransforms(true);
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.dragPointerId !== event.pointerId) return;
    const moved = this.dragMoved;
    const dx = this.dragDeltaX;
    this.dragPointerId = null;
    this.dragAxisLocked = 'none';
    this.dragMoved = false;
    this.dragDeltaX = 0;

    if (moved) {
      this.suppressClickUntil = performance.now() + 260;
      const threshold = Math.max(42, this.getPrimarySlotCssWidth() * 0.16);
      if (dx <= -threshold && this.activeIndex < TOTAL_LEVELS - 1) {
        this.activeIndex += 1;
      } else if (dx >= threshold && this.activeIndex > 0) {
        this.activeIndex -= 1;
      }
      this.updateCarouselTransforms(false);
      this.updateNavAndFooter();
    }
  };

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.visible) return;
    const dominant = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(dominant) < 18) return;
    event.preventDefault();
    const now = performance.now();
    if (now - this.lastWheelTs < 240) return;
    this.lastWheelTs = now;
    this.stepBy(dominant > 0 ? 1 : -1);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') {
      event.preventDefault();
      this.stepBy(-1);
    } else if (event.code === 'ArrowRight' || event.code === 'KeyD') {
      event.preventDefault();
      this.stepBy(1);
    } else if (event.code === 'Enter' || event.code === 'Space') {
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === 'BUTTON') return;
      event.preventDefault();
      this.activateLevel(this.activeIndex + 1);
    }
  };

  isVisible(): boolean {
    return this.visible;
  }

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    this.renderState();
  }

  open(): void {
    if (this.visible) return;
    this.visible = true;
    this.root.classList.remove('hidden');
    // 每次打开直接定位到当前关（无首次从第 1 关横移过来的跳闪或残影）
    const curLv = this.progress?.currentLevel ?? 1;
    this.activeIndex = Math.max(0, Math.min(TOTAL_LEVELS - 1, curLv - 1));
    this.dragDeltaX = 0;
    this.trackEl.classList.add('is-dragging');
    this.renderState();
    void this.trackEl.offsetWidth;
    this.trackEl.classList.remove('is-dragging');
    this.handlers.onVisibilityChange();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.dragPointerId = null;
    this.dragDeltaX = 0;
    this.root.classList.add('hidden');
    this.handlers.onVisibilityChange();
  }

  private renderState(): void {
    const highest = this.progress?.highestLevelCleared ?? 0;
    const bestTimes = this.progress?.levelBestTimesMs ?? {};
    const maxUnlocked = Math.min(TOTAL_LEVELS, highest + 1);

    this.progressTextEl.textContent =
      highest >= TOTAL_LEVELS
        ? `🏆 已全部通关 ${TOTAL_LEVELS} / ${TOTAL_LEVELS} 关 · 左右滑动重温`
        : `已通关 ${highest} / ${TOTAL_LEVELS} 关 · 左右滑动挑一关`;

    for (const cfg of ALL_LEVELS) {
      const refs = this.slots.get(cfg.level);
      const dot = this.dotButtons.get(cfg.level);
      if (!refs) continue;

      const cleared = cfg.level <= highest;
      const unlocked = cfg.level <= maxUnlocked;
      const isNext = cfg.level === maxUnlocked && !cleared;
      const isFinale = cfg.hasEndingVideo;

      refs.slot.classList.toggle('is-cleared', cleared);
      refs.slot.classList.toggle('is-next', isNext);
      refs.slot.classList.toggle('is-locked', !unlocked);
      refs.slot.setAttribute('aria-disabled', String(!unlocked));

      refs.clearedStamp.classList.toggle('hidden', !cleared);
      refs.lockVeil.classList.toggle('hidden', unlocked);

      if (cleared) {
        refs.statusTag.textContent = '✓ 已通关';
        refs.statusTag.className = 'lv-status-badge tag-cleared';
      } else if (unlocked) {
        refs.statusTag.textContent = cfg.level === 1 ? '新手起步' : isFinale ? '终章挑战' : '可挑战';
        refs.statusTag.className = 'lv-status-badge tag-open';
      } else {
        refs.statusTag.textContent = '未解锁';
        refs.statusTag.className = 'lv-status-badge tag-locked';
      }

      const bestMs = bestTimes[cfg.level] ?? 0;
      if (cleared && bestMs > 0) {
        refs.bestRow.textContent = `⚡ 本关最快 ${formatClearTimeMs(bestMs)}`;
        refs.bestRow.className = 'lv-board-record is-record';
      } else if (unlocked) {
        refs.bestRow.textContent = cfg.isTutorial
          ? '🐾 跟着手势指引轻松拿捏'
          : isFinale
            ? '🎬 过关即可解锁温情结局'
            : '✨ 吃够目标鲜鱼并甩光仇恨过关';
        refs.bestRow.className = 'lv-board-record is-tip';
      } else {
        refs.bestRow.textContent = '';
        refs.bestRow.className = 'lv-board-record hidden';
      }

      // 横木杆下方双鱼按钮贴图与文案
      refs.ctaBtn.classList.toggle('is-locked', !unlocked);
      if (!unlocked) {
        refs.ctaBg.src = LEVEL_SELECT_ART.btnOrangeWood;
        refs.ctaLabel.textContent = '暂未解锁';
      } else if (isFinale) {
        refs.ctaBg.src = LEVEL_SELECT_ART.btnOrangeWood;
        refs.ctaLabel.textContent = cleared ? '再刷第 10 关' : '冲刺第 10 关';
      } else {
        refs.ctaBg.src = LEVEL_SELECT_ART.btnGreenWood;
        refs.ctaLabel.textContent = cleared
          ? `再玩第 ${cfg.level} 关`
          : cfg.level === 1
            ? '开始新手课'
            : `开始第 ${cfg.level} 关`;
      }

      if (dot) {
        dot.classList.toggle('is-cleared', cleared);
        dot.classList.toggle('is-open', unlocked && !cleared);
        dot.classList.toggle('is-locked', !unlocked);
      }
    }

    this.updateCarouselTransforms(false);
    this.updateNavAndFooter();
  }

  dispose(): void {
    this.viewportEl.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.viewportEl.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}
