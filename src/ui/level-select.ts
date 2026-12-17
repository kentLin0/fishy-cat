import { formatDurationMs, getLocalizedLevelCopy, L } from '../i18n';
import { normalizeKeyboardCode } from '../input/input-primitives';
import { ALL_LEVELS, TOTAL_LEVELS, type LevelConfig } from '../levels';
import type { PlayerProgressState } from '../progression';
import { HOME_UI_ART, LEVEL_CARD_ART, LEVEL_CARD_THEMES, MODE_CARD_ART } from './home-art';
import { waitImageDecoded } from './asset-preloader';
import { hudIconHtml, uiGlyphSvg } from './hud-art';
import { celebrationStarSvg } from './stall-modal';

export interface HomeLevelCarouselHandlers {
  /** 用户触发开始某已解锁关卡（直接点击居中卡片，或外部调用 startSelected） */
  onSelectAndPlay: (level: number) => void;
  /** 第 10 关通关后点击回看温情结局视频 */
  onWatchEnding: () => void;
  /** 用户点击未解锁关卡时的提示回调 */
  onLockedTap: (requiredPrevLevel: number, targetLevel: number) => void;
  /** 当前居中聚焦关卡变化时回调（用于同步底部主按钮文案与皮肤） */
  onActiveLevelChange?: (level: number, unlocked: boolean, cleared: boolean) => void;
  /** 键盘方向键是否可响应（仅在首页显示且无弹窗遮挡时返回 true） */
  canHandleKeyboard?: () => boolean;
}

interface CardSlotRefs {
  slot: HTMLDivElement;
  card: HTMLDivElement;
  art: HTMLImageElement;
  numBadge: HTMLSpanElement;
  clearedStamp: HTMLImageElement;
  lockVeil: HTMLDivElement;
  lockImg: HTMLImageElement;
  lockHint: HTMLSpanElement;
  nameEl: HTMLHeadingElement;
  starsRow: HTMLDivElement;
  metaChip: HTMLSpanElement;
  starReqs: HTMLDivElement;
}

/**
 * 首页直选「裸眼 3D 破框关卡卡片」横滑轮播：
 * - 10 关各自使用独立的裸眼 3D 破框场景卡片（无公共模板木框），卡片底部 22% 奶油区由程序渲染 Q 版立体艺术字；
 * - 直接内嵌于首页，无需二次弹窗：点击邻卡丝滑居中、点击居中已解锁卡或底部双鱼大木牌主按钮即刻开跑；
 * - 支持触摸/鼠标跟手拖拽、桌面鼠标悬停裸眼 3D 立体微倾视差、左右圆木箭头、1~10 圆点直达、滚轮与方向键切换；
 * - 未解锁关卡柔和雾化并叠加 3D 木挂锁，点击触发摇锁与解锁提示；第 10 关通关后展示「回看温情结局」入口。
 */
export class HomeLevelCarousel {
  readonly root: HTMLDivElement;

  private readonly handlers: HomeLevelCarouselHandlers;
  private readonly viewportEl: HTMLDivElement;
  private readonly trackEl: HTMLDivElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly footerEl: HTMLDivElement;
  private readonly dotsEl: HTMLDivElement;
  private readonly endingDockBtn: HTMLButtonElement;

  private readonly slots = new Map<number, CardSlotRefs>();
  private readonly dotButtons = new Map<number, HTMLButtonElement>();

  private progress: PlayerProgressState | null = null;
  private activeIndex = 0; // 0 .. TOTAL_LEVELS - 1
  private lastAutoCurrentLevel = -1;
  private readonly artTasks = new Map<number, Promise<void>>();
  private readonly readyArt = new Set<number>();
  private stageRequested = false;
  private navigationId = 0;
  private pendingIndex: number | null = null;

  // 拖拽手势状态
  private dragPointerId: number | null = null;
  private dragDownLevel = 0;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartTime = 0;
  private dragLastX = 0;
  private dragLastTime = 0;
  private dragVelocityX = 0;
  private dragDeltaX = 0;
  private dragMoved = false;
  private suppressClickUntil = 0;
  private lastWheelTs = 0;

  constructor(parent: HTMLElement, handlers: HomeLevelCarouselHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'home-carousel-root';
    this.root.dataset.role = 'home-carousel';
    this.root.innerHTML = `
      <div class="lv3d-stage" data-role="lv3d-stage">
        <button type="button" class="lv-round-wood-btn lv-nav-arrow lv-nav-prev" data-qa="level-prev" aria-label="上一关">
          <img data-stage-src="${HOME_UI_ART.btnArrowLeft}" alt="" draggable="false" />
        </button>

        <div class="lv3d-viewport" data-role="lv3d-viewport" role="region" aria-roledescription="carousel" aria-label="十关裸眼 3D 卡片直选">
          <div class="lv3d-track" data-role="level-card-grid" role="list"></div>
        </div>

        <button type="button" class="lv-round-wood-btn lv-nav-arrow lv-nav-next" data-qa="level-next" aria-label="下一关">
          <img data-stage-src="${HOME_UI_ART.btnArrowLeft}" alt="" draggable="false" />
        </button>
      </div>

      <div class="lv3d-footer" data-role="lv3d-footer">
        <div class="lv3d-footer-side is-left" data-role="lv3d-footer-left"></div>
        <div class="lv-dots-bar" data-role="level-dots" role="tablist" aria-label="快速跳转关卡"></div>
        <div class="lv3d-footer-side is-right" data-role="lv3d-footer-right">
          <button type="button" class="stall-mini-btn lv-ending-dock-btn hidden" data-qa="level-10-watch-ending">
            ${uiGlyphSvg('video', 'ending-replay-svg')}<span>回看温情结局视频</span>
          </button>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.viewportEl = this.root.querySelector<HTMLDivElement>('[data-role="lv3d-viewport"]')!;
    this.trackEl = this.root.querySelector<HTMLDivElement>('[data-role="level-card-grid"]')!;
    this.prevBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-prev"]')!;
    this.nextBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-next"]')!;
    this.footerEl = this.root.querySelector<HTMLDivElement>('[data-role="lv3d-footer"]')!;
    this.dotsEl = this.root.querySelector<HTMLDivElement>('[data-role="level-dots"]')!;
    this.endingDockBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="level-10-watch-ending"]')!;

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
      this.handlers.onWatchEnding();
    });

    // 构建 10 张独立裸眼 3D 卡片与底部 1~10 快捷圆点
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
      dot.innerHTML = `<span class="lv-dot-pip" aria-hidden="true"></span>`;
      dot.addEventListener('click', () => {
        dot.blur();
        this.setActiveIndex(cfg.level - 1);
      });
      this.dotsEl.append(dot);
      this.dotButtons.set(cfg.level, dot);
    }

    this.viewportEl.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    this.viewportEl.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);

    this.applyLocale();
    this.updateCarouselTransforms(false);
    this.updateNavAndFooter();
  }

  private buildLevelCardSlot(cfg: LevelConfig): CardSlotRefs {
    const isFinale = cfg.hasEndingVideo;
    const theme = LEVEL_CARD_THEMES[cfg.level] ?? LEVEL_CARD_THEMES[1];

    const slot = document.createElement('div');
    slot.className = `lv3d-slot${isFinale ? ' is-finale' : ''}`;
    slot.dataset.level = String(cfg.level);
    slot.dataset.qa = `level-card-${cfg.level}`;
    slot.setAttribute('role', 'listitem');
    const stampCss =
      theme.stampTop || theme.stampRight || theme.stampWidth
        ? `${theme.stampTop ? `--lv-stamp-top:${theme.stampTop};` : ''}${theme.stampRight ? `--lv-stamp-right:${theme.stampRight};` : ''}${theme.stampWidth ? `--lv-stamp-width:${theme.stampWidth};` : ''}`
        : '';
    slot.innerHTML = `
      <div
        class="lv3d-card is-art-loading${isFinale ? ' is-finale' : ''}"
        data-role="lv3d-card"
        style="--lv-accent:${theme.accent};--lv-accent-deep:${theme.accentDeep};--lv-pill-bg:${theme.pillBg};--lv-pill-border:${theme.pillBorder};--lv-pill-text:${theme.pillText};--lv-frame-t:${theme.frameTop};--lv-frame-r:${theme.frameRight};--lv-frame-b:${theme.frameBottom};--lv-frame-l:${theme.frameLeft};--lv-outer-t:${theme.outerTop};--lv-outer-r:${theme.outerRight};--lv-outer-b:${theme.outerBottom};--lv-outer-l:${theme.outerLeft};${stampCss}"
      >
        <div class="lv3d-art-loader" aria-hidden="true">
          <span class="ui-warm-spinner"></span>
        </div>
        <img class="lv3d-art" alt="" draggable="false" decoding="async" />
        <span class="lv3d-badge-num${isFinale ? ' is-finale' : ''}" data-role="lv-num-badge">第 ${cfg.level} 关</span>
        <img class="lv3d-cleared-stamp hidden" data-role="lv-cleared-stamp" data-stage-src="${HOME_UI_ART.badgeCleared}" alt="已通关" draggable="false" />

        <div class="lv3d-lock-veil hidden" data-role="lv-lock-veil" aria-hidden="true">
          <img class="lv3d-lock-img" data-role="lv-lock-img" data-stage-src="${HOME_UI_ART.badgeLock}" alt="" draggable="false" />
          <span class="lv3d-lock-hint" data-role="lv-lock-hint">通关第 ${Math.max(1, cfg.level - 1)} 关后解锁</span>
        </div>

        <div class="lv3d-caption" data-role="lv-caption">
          <h3 class="lv3d-name" data-role="lv-name" data-text="${cfg.name}">${cfg.name}</h3>
          <div class="lv3d-meta-row" data-role="lv-meta-row">
            <div class="lv3d-stars-row hidden" data-role="lv-stars-row" aria-hidden="true">
              <span class="lv3d-star" data-star="1">${celebrationStarSvg('lv3d-star-svg')}</span>
              <span class="lv3d-star" data-star="2">${celebrationStarSvg('lv3d-star-svg')}</span>
              <span class="lv3d-star" data-star="3">${celebrationStarSvg('lv3d-star-svg')}</span>
            </div>
            <span class="lv3d-chip" data-role="lv-meta-chip">${cfg.isBossLevel ? `${hudIconHtml('anger', 'chip-ico')} 偷鱼击倒总管 ${cfg.bossMaxHp ?? 10}血` : `${hudIconHtml('fish', 'chip-ico')} 送回 ${cfg.targetFish} 条`}</span>
          </div>
          <div class="lv3d-star-reqs" data-role="lv-star-reqs"></div>
        </div>
      </div>
    `;

    const card = slot.querySelector<HTMLDivElement>('[data-role="lv3d-card"]')!;
    const numBadge = slot.querySelector<HTMLSpanElement>('[data-role="lv-num-badge"]')!;
    const clearedStamp = slot.querySelector<HTMLImageElement>('[data-role="lv-cleared-stamp"]')!;
    const lockVeil = slot.querySelector<HTMLDivElement>('[data-role="lv-lock-veil"]')!;
    const lockImg = slot.querySelector<HTMLImageElement>('[data-role="lv-lock-img"]')!;
    const lockHint = slot.querySelector<HTMLSpanElement>('[data-role="lv-lock-hint"]')!;
    const nameEl = slot.querySelector<HTMLHeadingElement>('[data-role="lv-name"]')!;
    const starsRow = slot.querySelector<HTMLDivElement>('[data-role="lv-stars-row"]')!;
    const metaChip = slot.querySelector<HTMLSpanElement>('[data-role="lv-meta-chip"]')!;
    const starReqs = slot.querySelector<HTMLDivElement>('[data-role="lv-star-reqs"]')!;

    // 裸眼 3D 鼠标悬停微倾视差（仅桌面端居中激活卡片启用，幅度克制舒适）
    card.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch') return;
      if (this.dragPointerId !== null || cfg.level - 1 !== this.activeIndex) return;
      const rect = card.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
      const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
      card.style.setProperty('--tilt-y', `${(nx * 6.5).toFixed(2)}deg`);
      card.style.setProperty('--tilt-x', `${(-ny * 5).toFixed(2)}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--tilt-y', '0deg');
      card.style.setProperty('--tilt-x', '0deg');
    });

    // 点击卡片：邻卡丝滑居中；居中已解锁卡直接开跑；居中锁定卡摇锁提醒
    slot.addEventListener('click', (event) => {
      if (performance.now() < this.suppressClickUntil) return;
      const idx = cfg.level - 1;
      if (idx !== this.activeIndex) {
        event.preventDefault();
        event.stopPropagation();
        this.setActiveIndex(idx);
        return;
      }
      this.activateLevel(cfg.level);
    });

    return {
      slot,
      card,
      art: card.querySelector<HTMLImageElement>('.lv3d-art')!,
      numBadge,
      clearedStamp,
      lockVeil,
      lockImg,
      lockHint,
      nameEl,
      starsRow,
      metaChip,
      starReqs,
    };
  }

  private loadCard(level: number): Promise<void> {
    const existing = this.artTasks.get(level);
    if (existing) return existing;
    const refs = this.slots.get(level)!;
    const art = refs.art;
    const source = new Image();
    source.decoding = 'async';
    source.src = LEVEL_CARD_ART[level];
    const task = new Promise<void>(resolve => {
      // 弱网超时仍能选关；原图继续下载，到达后才用它替换已缓存的模式封面。
      const fallback = (): void => {
        art.src = MODE_CARD_ART.stage;
        // 正常已随首页解码；即便首屏资源也断网，超时不能再等第二个失败请求。
        resolve();
      };
      const timer = window.setTimeout(fallback, 8000);
      void waitImageDecoded(source).then(async () => {
        clearTimeout(timer);
        if (!source.naturalWidth) { fallback(); return; }
        art.src = source.src;
        await waitImageDecoded(art);
        resolve();
      });
    }).then(() => {
      this.readyArt.add(level);
      refs.card.classList.remove('is-art-loading');
    });
    this.artTasks.set(level, task);
    return task;
  }

  private visibleWindow(index: number): number[] {
    // 居中、左右邻卡以及拖动一格时将进入画面的下一张，最多五张。
    return [0, -1, 1, -2, 2].map(d => index + d + 1).filter(lv => lv >= 1 && lv <= TOTAL_LEVELS);
  }

  isArtReady(index = this.activeIndex): boolean {
    return this.visibleWindow(index).every(lv => this.readyArt.has(lv));
  }

  async prepareForDisplay(): Promise<void> {
    if (!this.stageRequested) {
      this.stageRequested = true;
      for (const img of this.root.querySelectorAll<HTMLImageElement>('img[data-stage-src]')) {
        img.src = img.dataset.stageSrc!;
        delete img.dataset.stageSrc;
      }
    }
    do {
      await Promise.all(this.visibleWindow(this.activeIndex).map(lv => this.loadCard(lv)));
      // 云存档可能在等待期间改变当前关卡。
    } while (!this.isArtReady());
  }

  getActiveLevel(): number {
    return this.activeIndex + 1;
  }

  isLevelUnlocked(level: number): boolean {
    const highest = this.progress?.highestLevelCleared ?? 0;
    return level <= Math.min(TOTAL_LEVELS, highest + 1);
  }

  isLevelCleared(level: number): boolean {
    const highest = this.progress?.highestLevelCleared ?? 0;
    const stars = this.progress?.levelBestStars?.[level] ?? 0;
    const bestMs = this.progress?.levelBestTimesMs?.[level] ?? 0;
    return level <= highest || stars >= 1 || bestMs >= 500;
  }

  focusLevel(level: number): void {
    const target = Math.max(1, Math.min(TOTAL_LEVELS, Math.round(level)));
    this.setActiveIndex(target - 1);
  }

  /** 启动当前居中聚焦的关卡（供首页底部双鱼木牌主按钮与 Space/Enter 快捷键调用） */
  startSelectedLevel(): void {
    this.activateLevel(this.getActiveLevel());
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
    this.handlers.onSelectAndPlay(level);
  }

  stepBy(delta: number): void {
    this.setActiveIndex((this.pendingIndex ?? this.activeIndex) + delta);
  }

  private setActiveIndex(rawIndex: number): void {
    const clamped = Math.max(0, Math.min(TOTAL_LEVELS - 1, Math.round(rawIndex)));
    const request = ++this.navigationId;
    this.pendingIndex = null;
    if (this.stageRequested && !this.isArtReady(clamped)) {
      this.pendingIndex = clamped;
      this.updateCarouselTransforms(false);
      void Promise.all(this.visibleWindow(clamped).map(lv => this.loadCard(lv))).then(() => {
        if (request === this.navigationId) this.setActiveIndex(clamped);
      });
      return;
    }
    const prevRefs = this.slots.get(this.activeIndex + 1);
    if (prevRefs && clamped !== this.activeIndex) {
      prevRefs.card.style.setProperty('--tilt-y', '0deg');
      prevRefs.card.style.setProperty('--tilt-x', '0deg');
    }
    this.activeIndex = clamped;
    this.dragDeltaX = 0;
    this.updateCarouselTransforms(false);
    this.updateNavAndFooter();
    this.notifyActiveLevel();
  }

  private notifyActiveLevel(): void {
    const lv = this.getActiveLevel();
    this.handlers.onActiveLevelChange?.(lv, this.isLevelUnlocked(lv), this.isLevelCleared(lv));
  }

  private updateCarouselTransforms(isDragging: boolean): void {
    this.trackEl.classList.toggle('is-dragging', isDragging);
    const stepCss = this.getStepCssWidth();
    // 跟手预览最多一格（邻卡的邻卡已解码）；释放时仍按原拖距跳至目标，直到目标就绪才换画面。
    const dragFraction = isDragging ? Math.max(-1, Math.min(1, this.dragDeltaX / stepCss)) : 0;
    const nearestIndex = Math.max(
      0,
      Math.min(TOTAL_LEVELS - 1, Math.round(this.activeIndex - dragFraction)),
    );

    for (const cfg of ALL_LEVELS) {
      const refs = this.slots.get(cfg.level);
      if (!refs) continue;
      const idx = cfg.level - 1;
      const offset = idx - this.activeIndex + dragFraction;
      const absOff = Math.abs(offset);

      const opacity =
        absOff <= 1
          ? 1 - absOff * 0.14
          : absOff < 1.55
            ? 0.86 * (1 - (absOff - 1) / 0.55)
            : 0;
      const clampedVisible = opacity > 0.01;
      const isCenter = idx === nearestIndex;
      const isNeighbor = Math.abs(idx - nearestIndex) === 1;

      refs.slot.classList.toggle('is-active', isCenter);
      refs.slot.classList.toggle('is-neighbor', isNeighbor);
      refs.slot.classList.toggle('is-far', !clampedVisible);
      refs.slot.setAttribute('aria-hidden', String(!isCenter && !isNeighbor));
      refs.slot.tabIndex = !isDragging && idx === this.activeIndex ? 0 : -1;

      refs.slot.style.setProperty('--lv-offset', offset.toFixed(4));
      refs.slot.style.setProperty('--lv-abs', Math.min(2, absOff).toFixed(4));
      refs.slot.style.setProperty('--lv-opacity', opacity.toFixed(3));
      refs.slot.style.zIndex = String(Math.max(1, 30 - Math.round(absOff * 10)));
    }
  }

  private getStepCssWidth(): number {
    const activeSlot = this.slots.get(this.activeIndex + 1)?.slot;
    if (!activeSlot) return 220;
    const rect = activeSlot.getBoundingClientRect();
    const rawW = rect.width > 36 ? rect.width : 220;
    return Math.max(84, rawW * 0.82);
  }

  private updateNavAndFooter(): void {
    const activeLevel = this.activeIndex + 1;
    this.prevBtn.disabled = this.activeIndex <= 0;
    this.nextBtn.disabled = this.activeIndex >= TOTAL_LEVELS - 1;

    for (const [lv, dot] of this.dotButtons) {
      const isActive = lv === activeLevel;
      dot.classList.toggle('is-active', isActive);
      dot.setAttribute('aria-selected', String(isActive));
    }

    const clearedAll = (this.progress?.highestLevelCleared ?? 0) >= TOTAL_LEVELS;
    const showEndingBtn = clearedAll && activeLevel === TOTAL_LEVELS;
    this.endingDockBtn.classList.toggle('hidden', !showEndingBtn);
    this.footerEl.classList.toggle('has-ending-btn', showEndingBtn);
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (this.dragPointerId !== null) return;
    const slotEl = (event.target as HTMLElement | null)?.closest<HTMLElement>('.lv3d-slot');
    this.dragDownLevel = slotEl ? Number(slotEl.dataset.level || 0) : 0;
    this.dragPointerId = event.pointerId;
    const now = performance.now();
    this.dragStartX = event.clientX;
    this.dragStartY = event.clientY;
    this.dragStartTime = now;
    this.dragLastX = event.clientX;
    this.dragLastTime = now;
    this.dragVelocityX = 0;
    this.dragDeltaX = 0;
    this.dragMoved = false;

    try {
      this.viewportEl.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.dragPointerId !== event.pointerId) return;
    const dx = event.clientX - this.dragStartX;
    const dy = event.clientY - this.dragStartY;

    if (!this.dragMoved) {
      // 首页舞台无纵向滚动条，不再用死锁 y 轴拦截弧线拇指滑动；超过 6px 且带水平分量即进入顺滑跟手态
      if (Math.hypot(dx, dy) < 6 || Math.abs(dx) < 4) return;
      this.dragMoved = true;
    }

    const now = performance.now();
    const dt = now - this.dragLastTime;
    if (dt > 0) {
      const instVx = (event.clientX - this.dragLastX) / dt;
      this.dragVelocityX = this.dragVelocityX * 0.35 + instVx * 0.65;
      this.dragLastX = event.clientX;
      this.dragLastTime = now;
    }

    const atLeftEdge = this.activeIndex === 0 && dx > 0;
    const atRightEdge = this.activeIndex === TOTAL_LEVELS - 1 && dx < 0;
    this.dragDeltaX = atLeftEdge || atRightEdge ? dx * 0.32 : dx;
    this.updateCarouselTransforms(true);
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.finishPointerGesture(event, false);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.finishPointerGesture(event, true);
  };

  private finishPointerGesture(event: PointerEvent, cancelled: boolean): void {
    if (this.dragPointerId !== event.pointerId) return;
    const wasMoved = this.dragMoved;
    const downLevel = this.dragDownLevel;
    const deltaX = this.dragDeltaX;
    const now = performance.now();
    const totalDuration = Math.max(1, now - this.dragStartTime);
    const idleBeforeRelease = now - this.dragLastTime;
    const rawVx =
      idleBeforeRelease > 95
        ? 0
        : totalDuration < 240
          ? Math.abs(deltaX / totalDuration) > Math.abs(this.dragVelocityX)
            ? deltaX / totalDuration
            : this.dragVelocityX
          : this.dragVelocityX;

    this.dragPointerId = null;
    this.dragDownLevel = 0;
    this.dragDeltaX = 0;
    this.dragVelocityX = 0;
    this.dragMoved = false;

    try {
      if (this.viewportEl.hasPointerCapture(event.pointerId)) {
        this.viewportEl.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore */
    }

    if (!wasMoved) {
      if (
        !cancelled &&
        downLevel >= 1 &&
        Math.hypot(event.clientX - this.dragStartX, event.clientY - this.dragStartY) < 10
      ) {
        this.suppressClickUntil = now + 320;
        const idx = downLevel - 1;
        if (idx !== this.activeIndex) {
          this.setActiveIndex(idx);
        } else {
          this.activateLevel(downLevel);
        }
      }
      return;
    }

    this.suppressClickUntil = now + 320;
    const stepCss = this.getStepCssWidth();
    const dragFraction = deltaX / stepCss;

    let targetIndex = this.activeIndex;
    if (Math.abs(dragFraction) >= 0.72) {
      targetIndex = Math.round(this.activeIndex - dragFraction - Math.sign(rawVx) * 0.22);
    } else if (dragFraction <= -0.14 || (deltaX <= -12 && rawVx <= -0.22)) {
      targetIndex = this.activeIndex + 1;
    } else if (dragFraction >= 0.14 || (deltaX >= 12 && rawVx >= 0.22)) {
      targetIndex = this.activeIndex - 1;
    }

    const clamped = Math.max(0, Math.min(TOTAL_LEVELS - 1, targetIndex));
    if (clamped !== this.activeIndex) {
      this.setActiveIndex(clamped);
    } else {
      this.updateCarouselTransforms(false);
    }
  }

  private readonly onWheel = (event: WheelEvent): void => {
    const primaryDelta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(primaryDelta) < 12) return;
    event.preventDefault();
    const now = performance.now();
    if (now - this.lastWheelTs < 240) return;
    this.lastWheelTs = now;
    this.stepBy(primaryDelta > 0 ? 1 : -1);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (this.handlers.canHandleKeyboard && !this.handlers.canHandleKeyboard()) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(target.tagName)) return;

    const code = normalizeKeyboardCode(event);
    if (code === 'ArrowLeft' || code === 'KeyA') {
      event.preventDefault();
      this.stepBy(-1);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      event.preventDefault();
      this.stepBy(1);
    }
  };

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    const desired = Math.max(1, Math.min(TOTAL_LEVELS, state.currentLevel));
    if (desired !== this.lastAutoCurrentLevel) {
      this.lastAutoCurrentLevel = desired;
      this.setActiveIndex(desired - 1);
    }
    this.renderState();
    this.notifyActiveLevel();
  }

  applyLocale(): void {
    this.prevBtn.setAttribute('aria-label', L('上一关', 'Previous stage'));
    this.nextBtn.setAttribute('aria-label', L('下一关', 'Next stage'));
    this.viewportEl.setAttribute('aria-label', L('十关裸眼 3D 卡片直选', '10-stage 3D level cards'));
    this.dotsEl.setAttribute('aria-label', L('快速跳转关卡', 'Jump to stage'));
    this.endingDockBtn.innerHTML = `${uiGlyphSvg('video', 'ending-replay-svg')}<span>${L('回看温情结局视频', 'Watch Heartwarming Ending')}</span>`;
    this.renderState();
    this.notifyActiveLevel();
  }

  private renderState(): void {
    const highest = this.progress?.highestLevelCleared ?? 0;
    const bestTimes = this.progress?.levelBestTimesMs ?? {};
    const bestStars = this.progress?.levelBestStars ?? {};
    const maxUnlocked = Math.min(TOTAL_LEVELS, highest + 1);

    for (const cfg of ALL_LEVELS) {
      const refs = this.slots.get(cfg.level);
      const dot = this.dotButtons.get(cfg.level);
      if (!refs) continue;

      const lvCopy = getLocalizedLevelCopy(cfg.level, cfg);
      const cleared =
        cfg.level <= highest || (bestStars[cfg.level] ?? 0) >= 1 || (bestTimes[cfg.level] ?? 0) >= 500;
      const unlocked = cfg.level <= maxUnlocked;
      const isNext = cfg.level === maxUnlocked && !cleared;
      const isFinale = cfg.hasEndingVideo;

      refs.numBadge.textContent = isFinale
        ? L(`第 ${cfg.level} 关 · 终章`, `LV.${cfg.level} · FINALE`)
        : L(`第 ${cfg.level} 关`, `LV.${cfg.level}`);

      refs.nameEl.textContent = lvCopy.name;
      refs.nameEl.setAttribute('data-text', lvCopy.name);

      const bestMs = bestTimes[cfg.level] ?? 0;
      const earnedStars = cleared ? Math.max(1, Math.min(3, bestStars[cfg.level] ?? 1)) : 0;
      refs.starsRow.classList.toggle('hidden', !cleared);
      if (cleared) {
        refs.starsRow.querySelectorAll<HTMLElement>('.lv3d-star').forEach((starEl) => {
          const idx = Number(starEl.dataset.star || '0');
          starEl.classList.toggle('is-lit', idx > 0 && idx <= earnedStars);
        });
        if (bestMs > 0) {
          refs.metaChip.className = 'lv3d-chip is-best';
          refs.metaChip.innerHTML = `${hudIconHtml('clock', 'chip-ico')} ${formatDurationMs(bestMs)}`;
          refs.metaChip.classList.remove('hidden');
        } else {
          refs.metaChip.innerHTML = '';
          refs.metaChip.classList.add('hidden');
        }
      } else {
        refs.metaChip.className = 'lv3d-chip';
        refs.metaChip.classList.remove('hidden');
        refs.metaChip.innerHTML = cfg.isBossLevel
          ? `${hudIconHtml('anger', 'chip-ico')} ${L(`偷鱼击倒总管 ${cfg.bossMaxHp ?? 10}血`, `Steal Fish · ${cfg.bossMaxHp ?? 10} Boss HP`)}`
          : `${hudIconHtml('fish', 'chip-ico')} ${L(`送回 ${cfg.targetFish} 条`, `Bank ${cfg.targetFish}`)}`;
      }

      const sr = cfg.starRules;
      if (sr.tutorialAutoThreeStars) {
        refs.starReqs.innerHTML = `${celebrationStarSvg('lv-req-star')}<span>${L('通关即满 3★', 'Clear = 3★')}</span>`;
      } else if (cfg.isBossLevel) {
        refs.starReqs.innerHTML = `${celebrationStarSvg('lv-req-star')}<span>3★:</span><span class="lv-req-seg">${hudIconHtml('anger', 'lv-req-ico')}${cfg.bossMaxHp ?? 10}HP</span><span class="lv-req-sep">·</span><span class="lv-req-seg">${L(`丢≤${sr.maxFishLost}`, `Drop≤${sr.maxFishLost}`)}</span><span class="lv-req-sep">·</span><span class="lv-req-seg">${hudIconHtml('clock', 'lv-req-ico')}<${sr.maxClearTimeSec}s</span>`;
      } else {
        refs.starReqs.innerHTML = `${celebrationStarSvg('lv-req-star')}<span>3★:</span><span class="lv-req-seg">${hudIconHtml('fish', 'lv-req-ico')}×${cfg.targetFish}</span><span class="lv-req-sep">·</span><span class="lv-req-seg">${L(`丢≤${sr.maxFishLost}`, `Drop≤${sr.maxFishLost}`)}</span><span class="lv-req-sep">·</span><span class="lv-req-seg">${hudIconHtml('clock', 'lv-req-ico')}${L(`剩≥${sr.minRemainingSec}s`, `≥${sr.minRemainingSec}s left`)}</span>`;
      }
      refs.starReqs.classList.toggle('is-perfect', cleared && earnedStars >= 3);

      const prev = Math.max(1, cfg.level - 1);
      refs.lockHint.textContent = cfg.isBossLevel
        ? L(`通关第 ${prev} 关解锁 · 无尽40s可提前战`, `Clear Lv.${prev} · Boss @40s Endless`)
        : L(`通关第 ${prev} 关解锁`, `Clear Lv.${prev} to unlock`);

      refs.slot.classList.toggle('is-cleared', cleared);
      refs.slot.classList.toggle('is-next', isNext);
      refs.slot.classList.toggle('is-locked', !unlocked);
      refs.slot.setAttribute('aria-disabled', String(!unlocked));

      refs.clearedStamp.classList.toggle('hidden', !cleared);
      refs.clearedStamp.alt = L('已通关', 'Cleared');
      refs.lockVeil.classList.toggle('hidden', unlocked);

      if (dot) {
        dot.setAttribute(
          'aria-label',
          L(`第 ${cfg.level} 关 · ${lvCopy.name}`, `Level ${cfg.level} · ${lvCopy.name}`),
        );
        dot.classList.toggle('is-cleared', cleared);
        dot.classList.toggle('is-open', unlocked && !cleared);
        dot.classList.toggle('is-locked', !unlocked);
      }
    }

    this.updateNavAndFooter();
  }

  dispose(): void {
    this.navigationId++;
    this.viewportEl.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    this.viewportEl.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}
