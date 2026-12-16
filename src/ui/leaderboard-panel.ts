import { L } from '../i18n';
import { getLevelConfig, TOTAL_LEVELS } from '../levels';
import type { LeaderboardEntry } from '../platform-bridge/contracts';
import {
  formatBoardScore,
  type GameLeaderboardService,
  type LeaderboardTab,
  type LeaderboardViewData,
} from '../leaderboard-service';
import type { PlayerProgressState } from '../progression';
import { RANK_UI_ART } from './home-art';
import { retryBrokenImages } from './asset-preloader';
import { celebrationStarSvg, subtitleSproutSvg } from './stall-modal';

export interface LeaderboardOverlayHandlers {
  onReload: () => void;
  onVisibilityChange: () => void;
}

const MEDAL_ART_BY_RANK: Readonly<Record<number, string>> = {
  1: RANK_UI_ART.medalGold,
  2: RANK_UI_ART.medalSilver,
  3: RANK_UI_ART.medalBronze,
};

/**
 * 3D 软黏土「鱼市荣誉木榜」全服排行榜弹窗：
 * - 三大页签：单关最快、10 关速通、无限单局最高鱼数；
 * - 严格遵循平台排行榜规范：先 loading → whenReady → isReady → query；绝不造假榜。
 */
export class LeaderboardOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly service: GameLeaderboardService;
  private readonly handlers: LeaderboardOverlayHandlers;

  private readonly tabButtons: Map<LeaderboardTab, HTMLButtonElement>;
  private readonly levelBar: HTMLDivElement;
  private readonly levelChipButtons = new Map<number, HTMLButtonElement>();
  private readonly listContainer: HTMLDivElement;
  private readonly selfBar: HTMLDivElement;
  private readonly subtitleEl: HTMLParagraphElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly tabsWrapEl: HTMLDivElement;
  private readonly axisProbeA: HTMLSpanElement;
  private readonly axisProbeB: HTMLSpanElement;

  private visible = false;
  private activeTab: LeaderboardTab = 'level';
  private activeLevel = 1;
  private requestSeq = 0;
  private unsubState: (() => void) | null = null;
  private progress: PlayerProgressState | null = null;
  private scrollMomentumRaf = 0;
  private activeDragPointerId: number | null = null;

  constructor(
    parent: HTMLElement,
    service: GameLeaderboardService,
    handlers: LeaderboardOverlayHandlers,
  ) {
    this.service = service;
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap rank-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card rank-card rank-wood-shell" data-role="rank-card">
        <div class="rank-wood-stage">
          <img class="rank-frame-bg" data-src="${RANK_UI_ART.frame}" alt="" draggable="false" />
          <div class="rank-wide-awning" aria-hidden="true"></div>
          <img class="rank-mobile-mascot" data-src="${RANK_UI_ART.mascot}" alt="" draggable="false" />
          <span class="rank-axis-probe rank-axis-probe-a" data-role="rank-axis-a" aria-hidden="true"></span>
          <span class="rank-axis-probe rank-axis-probe-b" data-role="rank-axis-b" aria-hidden="true"></span>

          <button type="button" class="lv-round-wood-btn rank-close-wood-btn" data-qa="rank-close" aria-label="关闭排行榜" title="关闭（Esc）">
            <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
          </button>

          <div class="rank-board-inner">
            <div class="rank-wood-head">
              ${subtitleSproutSvg('left')}
              <h2 class="rank-title" data-role="rank-title" data-text="偷鱼排行榜">偷鱼排行榜</h2>
              ${subtitleSproutSvg('right')}
            </div>

            <div class="rank-tabs" data-role="rank-tabs" role="tablist" aria-label="排行榜切换">
              <button type="button" class="rank-tab is-active" data-qa="rank-tab-level" data-tab="level" role="tab" aria-selected="true">单关最快</button>
              <button type="button" class="rank-tab" data-qa="rank-tab-all" data-tab="all" role="tab" aria-selected="false">10关速通</button>
              <button type="button" class="rank-tab is-endless-tab" data-qa="rank-tab-endless" data-tab="endless" role="tab" aria-selected="false">无限鱼数</button>
            </div>

            <div class="rank-level-bar" data-role="rank-level-bar" aria-label="选择关卡榜单"></div>

            <p class="rank-sub" data-role="rank-sub">按通关用时从短到长排名</p>

            <div class="rank-body" data-role="rank-body"></div>
            <div class="rank-self-bar" data-role="rank-self"></div>
          </div>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="rank-card"]')!;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="rank-title"]')!;
    this.tabsWrapEl = this.root.querySelector<HTMLDivElement>('[data-role="rank-tabs"]')!;
    this.levelBar = this.root.querySelector<HTMLDivElement>('[data-role="rank-level-bar"]')!;
    this.listContainer = this.root.querySelector<HTMLDivElement>('[data-role="rank-body"]')!;
    this.selfBar = this.root.querySelector<HTMLDivElement>('[data-role="rank-self"]')!;
    this.subtitleEl = this.root.querySelector<HTMLParagraphElement>('[data-role="rank-sub"]')!;
    this.axisProbeA = this.root.querySelector<HTMLSpanElement>('[data-role="rank-axis-a"]')!;
    this.axisProbeB = this.root.querySelector<HTMLSpanElement>('[data-role="rank-axis-b"]')!;
    this.installTouchScroll();

    const levelTabBtn = this.root.querySelector<HTMLButtonElement>('[data-tab="level"]')!;
    const allTabBtn = this.root.querySelector<HTMLButtonElement>('[data-tab="all"]')!;
    const endlessTabBtn = this.root.querySelector<HTMLButtonElement>('[data-tab="endless"]')!;
    this.tabButtons = new Map<LeaderboardTab, HTMLButtonElement>([
      ['level', levelTabBtn],
      ['all', allTabBtn],
      ['endless', endlessTabBtn],
    ]);

    for (const [tab, btn] of this.tabButtons) {
      btn.addEventListener('click', () => {
        btn.blur();
        if (this.activeTab === tab) return;
        this.activeTab = tab;
        this.syncTabButtons();
        void this.loadActiveBoard();
      });
    }

    for (let lv = 1; lv <= TOTAL_LEVELS; lv++) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'rank-lv-chip';
      chip.dataset.qa = `rank-lv-${lv}`;
      chip.textContent = L(`第${lv}关`, `Lv.${lv}`);
      chip.addEventListener('click', () => {
        chip.blur();
        if (this.activeLevel === lv && this.activeTab === 'level') return;
        this.activeLevel = lv;
        this.activeTab = 'level';
        this.syncTabButtons();
        void this.loadActiveBoard();
      });
      this.levelBar.append(chip);
      this.levelChipButtons.set(lv, chip);
    }

    this.closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="rank-close"]')!;
    this.closeBtn.addEventListener('click', () => {
      this.closeBtn.blur();
      this.close();
    });

    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });

    this.applyLocale();
  }

  applyLocale(): void {
    this.closeBtn.setAttribute('aria-label', L('关闭排行榜', 'Close leaderboard'));
    this.closeBtn.title = L('关闭（Esc）', 'Close (Esc)');
    this.tabsWrapEl.setAttribute('aria-label', L('排行榜切换', 'Switch leaderboard tab'));
    this.levelBar.setAttribute('aria-label', L('选择关卡榜单', 'Choose stage leaderboard'));
    this.tabButtons.get('level')!.textContent = L('单关最快', 'Stage Best');
    this.tabButtons.get('all')!.textContent = L('10关速通', '10-Stage Run');
    this.tabButtons.get('endless')!.textContent = L('无限鱼数', 'Endless Fish');
    for (const [lv, chip] of this.levelChipButtons) {
      chip.textContent = L(`第${lv}关`, `Lv.${lv}`);
    }
    this.syncTabButtons();
    if (this.visible) {
      void this.loadActiveBoard();
    } else {
      this.renderSelfFooter(null, '');
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  private localScore(state: PlayerProgressState | null): number {
    if (this.activeTab === 'all') return state?.bestTotalClearMs ?? 0;
    if (this.activeTab === 'endless') return state?.endlessBestFish ?? 0;
    return state?.levelBestTimesMs[this.activeLevel] ?? 0;
  }

  setProgress(state: PlayerProgressState): void {
    const previous = this.localScore(this.progress);
    this.progress = state;
    if (this.visible && this.localScore(state) !== previous) void this.loadActiveBoard();
  }

  open(tab: LeaderboardTab = 'level', level?: number): void {
    retryBrokenImages(this.root, 2);
    this.activeTab = tab;
    if (level !== undefined && level > 0) {
      this.activeLevel = Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(level)));
    } else if (this.progress) {
      this.activeLevel = Math.max(1, Math.min(TOTAL_LEVELS, this.progress.highestLevelCleared || 1));
    }
    const wasVisible = this.visible;
    this.visible = true;
    this.root.classList.remove('hidden');
    this.syncTabButtons();

    if (!this.unsubState) {
      this.unsubState = this.service.onPlatformStateChange((next) => {
        if (next === 'active' && this.visible) {
          void this.loadActiveBoard();
        }
      });
    }

    void this.loadActiveBoard();
    if (!wasVisible) {
      this.handlers.onVisibilityChange();
    }
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.requestSeq += 1;
    this.stopScrollMomentum();
    this.root.classList.add('hidden');
    this.unsubState?.();
    this.unsubState = null;
    this.handlers.onVisibilityChange();
  }

  private stopScrollMomentum(): void {
    if (this.scrollMomentumRaf) {
      cancelAnimationFrame(this.scrollMomentumRaf);
      this.scrollMomentumRaf = 0;
    }
    this.activeDragPointerId = null;
  }

  /**
   * 兼容常规竖/横屏与 90° CSS 旋转宿主容器的触控拖动滚动：
   * 通过 100 逻辑像素 Y 轴探针实时反解榜单在屏幕上的真实纵轴向量，绕开缩放/旋转容器中
   * 原生 touch-action: pan-y 方向错位或被宿主吞掉的问题。
   */
  private installTouchScroll(): void {
    const el = this.listContainer;
    let startClientX = 0;
    let startClientY = 0;
    let startScrollTop = 0;
    let axisX = 0;
    let axisY = 100;
    let axisLenSq = 10000;
    let lastLocalY = 0;
    let lastTime = 0;
    let velocity = 0; // local logical px / ms

    const projectLocalY = (clientX: number, clientY: number): number => {
      const dx = clientX - startClientX;
      const dy = clientY - startClientY;
      return ((dx * axisX + dy * axisY) / axisLenSq) * 100;
    };

    el.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse') return;
      if (event.target instanceof HTMLElement && event.target.closest('button')) return;
      if (el.scrollHeight <= el.clientHeight + 1) return;

      this.stopScrollMomentum();
      const a = this.axisProbeA.getBoundingClientRect();
      const b = this.axisProbeB.getBoundingClientRect();
      const vx = b.left - a.left;
      const vy = b.top - a.top;
      const lenSq = vx * vx + vy * vy;
      if (lenSq < 1) return;

      axisX = vx;
      axisY = vy;
      axisLenSq = lenSq;
      startClientX = event.clientX;
      startClientY = event.clientY;
      startScrollTop = el.scrollTop;
      lastLocalY = 0;
      lastTime = performance.now();
      velocity = 0;
      this.activeDragPointerId = event.pointerId;
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    });

    el.addEventListener('pointermove', (event) => {
      if (this.activeDragPointerId !== event.pointerId) return;
      const localY = projectLocalY(event.clientX, event.clientY);
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = Math.max(0, Math.min(maxScroll, startScrollTop - localY));
      const now = performance.now();
      const dt = now - lastTime;
      if (dt > 0) {
        const instantVel = (lastLocalY - localY) / dt;
        velocity = velocity * 0.35 + instantVel * 0.65;
        lastLocalY = localY;
        lastTime = now;
      }
      event.preventDefault();
    });

    const endDrag = (event: PointerEvent): void => {
      if (this.activeDragPointerId !== event.pointerId) return;
      this.activeDragPointerId = null;
      try {
        if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      if (performance.now() - lastTime > 90 || Math.abs(velocity) < 0.08) return;
      let prevTs = performance.now();
      let vel = Math.max(-4.5, Math.min(4.5, velocity));
      const tick = (now: number): void => {
        const dt = Math.min(34, Math.max(1, now - prevTs));
        prevTs = now;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const nextTop = el.scrollTop + vel * dt;
        if (nextTop <= 0 || nextTop >= maxScroll) {
          el.scrollTop = Math.max(0, Math.min(maxScroll, nextTop));
          this.scrollMomentumRaf = 0;
          return;
        }
        el.scrollTop = nextTop;
        vel *= Math.pow(0.92, dt / 16);
        if (Math.abs(vel) < 0.04) {
          this.scrollMomentumRaf = 0;
          return;
        }
        this.scrollMomentumRaf = requestAnimationFrame(tick);
      };
      this.scrollMomentumRaf = requestAnimationFrame(tick);
    };

    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  private syncTabButtons(): void {
    for (const [tab, btn] of this.tabButtons) {
      const active = tab === this.activeTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    this.levelBar.classList.toggle('hidden', this.activeTab !== 'level');
    for (const [lv, chip] of this.levelChipButtons) {
      chip.classList.toggle('is-active', lv === this.activeLevel);
      chip.setAttribute('aria-pressed', String(lv === this.activeLevel));
    }

    const titleText = L('偷鱼排行榜', 'Leaderboards');
    this.titleEl.textContent = titleText;
    this.titleEl.setAttribute('data-text', titleText);
    this.updateSubtitleText();
  }

  private updateSubtitleText(source?: LeaderboardViewData['source']): void {
    const base =
      this.activeTab === 'level'
        ? this.activeLevel === 10
          ? L(
              '第 10 关 · 最快击败鱼市总管耗时',
              'Stage 10 · Fastest time to defeat the Market Boss',
            )
          : L(
              `第 ${this.activeLevel} 关 · 存够目标鱼数用时越短，排名越高`,
              `Stage ${this.activeLevel} · Fastest time to bank the target catch`,
            )
        : this.activeTab === 'endless'
          ? L('无限模式 · 按单局最高鱼数排名', 'Endless mode · Most fish in one run')
          : L('通关全部 10 关后，按各关最佳用时之和排名', 'Clear all 10 stages to rank by the sum of your stage best times');
    const sourceSuffix =
      source === 'platform'
        ? L(' · 全服排行', ' · Global')
        : source === 'local'
          ? L(' · 本机排行', ' · Local')
          : '';
    this.subtitleEl.textContent = `${base}${sourceSuffix}`;
  }

  private renderLoading(): void {
    this.listContainer.textContent = '';
    const wrap = document.createElement('div');
    wrap.className = 'rank-state-box';
    const spinner = document.createElement('div');
    spinner.className = 'rank-spinner';
    const text = document.createElement('p');
    text.className = 'rank-state-text';
    text.textContent = L('正在加载排行榜…', 'Loading rankings…');
    wrap.append(spinner, text);
    this.listContainer.append(wrap);
    this.renderSelfFooter(null, '');
  }

  private async loadActiveBoard(): Promise<void> {
    const seq = ++this.requestSeq;
    const tab = this.activeTab;
    const lv = this.activeLevel;
    this.renderLoading();

    const data = await this.service.fetchBoard(tab, lv);
    if (!this.visible || seq !== this.requestSeq || tab !== this.activeTab || lv !== this.activeLevel) {
      return;
    }
    this.renderResult(data);
    this.handlers.onVisibilityChange();
  }

  private renderResult(data: LeaderboardViewData): void {
    this.listContainer.textContent = '';

    if (data.status === 'ok') {
      this.updateSubtitleText(data.source);
      const list = document.createElement('div');
      list.className = 'rank-list';
      for (const item of data.items) {
        const isSelf = Boolean(data.selfPlayerId && item.player_id === data.selfPlayerId);
        list.append(this.buildRow(item, isSelf, data.tab));
      }
      this.listContainer.append(list);
      this.renderSelfFooter(data.self, data.selfPlayerId);
      return;
    }

    const box = document.createElement('div');
    box.className = 'rank-state-box';

    const medalIcon = document.createElement('img');
    medalIcon.className = 'rank-state-medal';
    medalIcon.src = RANK_UI_ART.medalGold;
    medalIcon.alt = '';
    medalIcon.draggable = false;

    const title = document.createElement('h3');
    title.className = 'rank-state-title';
    const desc = document.createElement('p');
    desc.className = 'rank-state-text';

    if (data.status === 'empty') {
      title.textContent = L('暂无排行纪录', 'No Records Yet');
      desc.textContent =
        data.message || L('快来抢下全服榜首！', 'Be the first to claim the #1 spot!');
      box.append(medalIcon, title, desc, this.buildBenchmarkBox());
    } else if (data.status === 'local_only') {
      title.textContent = L('本机纪录', 'Your Records');
      desc.textContent = data.message;
      box.append(medalIcon, title, desc, this.buildBenchmarkBox());
    } else if (data.status === 'not_ready') {
      title.textContent = L('平台连接失败', 'Connection Failed');
      desc.textContent =
        data.message ||
        L(
          '暂未获取到平台身份，请点击下方按钮重新加载游戏后再查看全服排名。',
          'Unable to fetch player session. Reload the game to view global rankings.',
        );
      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'primary-btn rank-action-btn';
      reloadBtn.dataset.qa = 'rank-reload-game';
      reloadBtn.textContent = L('重新加载游戏', 'Reload Game');
      reloadBtn.addEventListener('click', () => {
        reloadBtn.blur();
        this.handlers.onReload();
      });
      box.append(title, desc, reloadBtn);
    } else {
      title.textContent =
        data.status === 'unavailable_ready'
          ? L('暂不可用', 'Unavailable')
          : L('加载失败', 'Load Failed');
      desc.textContent =
        data.message || L('排行榜请求未完成，请点击重试。', 'Could not load rankings. Please retry.');
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'primary-btn rank-action-btn';
      retryBtn.dataset.qa = 'rank-retry';
      retryBtn.textContent = L('重试', 'Retry');
      retryBtn.addEventListener('click', () => {
        retryBtn.blur();
        void this.loadActiveBoard();
      });
      box.append(title, desc, retryBtn);
    }

    this.listContainer.append(box);
    this.renderSelfFooter(data.self, data.selfPlayerId);
  }

  private buildBenchmarkBox(): HTMLDivElement {
    const bench = document.createElement('div');
    bench.className = 'rank-bench-box';
    const head = document.createElement('div');
    head.className = 'rank-bench-head';
    head.textContent = L('官方挑战标杆 · Target Benchmarks', 'Target Benchmarks');
    bench.append(head);

    let rows: Array<[number, string, string]>;
    if (this.activeTab === 'endless') {
      rows = [
        [3, L('金牌档位', 'Gold Tier'), L('30+ 条鲜鱼', '30+ Fish')],
        [2, L('银牌档位', 'Silver Tier'), L('18+ 条鲜鱼', '18+ Fish')],
        [1, L('铜牌档位', 'Bronze Tier'), L('10+ 条鲜鱼', '10+ Fish')],
      ];
    } else if (this.activeTab === 'all') {
      rows = [
        [3, L('宗师速通', 'Master Pace'), '≤ 03:20.0'],
        [2, L('疾风速通', 'Swift Pace'), '≤ 04:30.0'],
        [1, L('全关通关', 'Full Clear'), L('完成全部 10 关', 'All 10 Stages')],
      ];
    } else {
      const cfg = getLevelConfig(this.activeLevel);
      if (cfg.starRules.tutorialAutoThreeStars) {
        rows = [
          [3, L(`第 ${cfg.level} 关满星`, `Stage ${cfg.level} Clear`), L(`送回 ${cfg.targetFish} 条鱼`, `Bank ${cfg.targetFish} Fish`)],
          [2, L('稳健过关', 'Steady Run'), L('熟悉墙头节拍', 'Learn Wall Beats')],
          [1, L('基础目标', 'Clear Goal'), L('限时 60 秒内', 'Within 60s')],
        ];
      } else if (cfg.isBossLevel) {
        rows = [
          [3, L('闪电击败总管', 'Master Pace'), `≤ ${cfg.starRules.maxClearTimeSec}s · ${L(`丢鱼 ≤ ${cfg.starRules.maxFishLost}`, `Drops ≤ ${cfg.starRules.maxFishLost}`)}`],
          [2, L('稳健守鱼线', 'Swift Pace'), L(`丢鱼 ≤ ${cfg.starRules.maxFishLost} 条`, `Drops ≤ ${cfg.starRules.maxFishLost}`)],
          [1, L('击败总管', 'Defeat Boss'), L(`削空 ${cfg.bossMaxHp ?? 10} 格血条`, `Deplete ${cfg.bossMaxHp ?? 10} HP`)],
        ];
      } else {
        const clearSec3 = Math.max(5, cfg.timeLimitSec - cfg.starRules.minRemainingSec);
        rows = [
          [3, L('满星疾风线', 'Master Pace'), `≤ ${clearSec3}s · ${L(`丢鱼 ≤ ${cfg.starRules.maxFishLost}`, `Drops ≤ ${cfg.starRules.maxFishLost}`)}`],
          [2, L('无损过关线', 'Swift Pace'), L(`丢鱼 ≤ ${cfg.starRules.maxFishLost} 条`, `Drops ≤ ${cfg.starRules.maxFishLost}`)],
          [1, L('通关基准线', 'Clear Goal'), `≤ ${cfg.timeLimitSec}s · ${L(`送回 ${cfg.targetFish} 鱼`, `Bank ${cfg.targetFish} Fish`)}`],
        ];
      }
    }

    for (const [stars, label, val] of rows) {
      const row = document.createElement('div');
      row.className = 'rank-bench-row';
      const lEl = document.createElement('span');
      lEl.className = 'rank-bench-label';
      const starsSpan = document.createElement('span');
      starsSpan.className = 'rank-bench-stars';
      starsSpan.setAttribute('aria-label', `${stars}/3`);
      starsSpan.innerHTML = [0, 1, 2]
        .map((i) => celebrationStarSvg(i < stars ? 'rank-bench-star' : 'rank-bench-star is-dim'))
        .join('');
      const txtEl = document.createElement('span');
      txtEl.textContent = label;
      lEl.append(starsSpan, txtEl);

      const rEl = document.createElement('strong');
      rEl.className = 'rank-bench-val';
      rEl.textContent = val;
      row.append(lEl, rEl);
      bench.append(row);
    }
    return bench;
  }

  private buildRow(item: LeaderboardEntry, isSelf: boolean, tab: LeaderboardTab): HTMLDivElement {
    const row = document.createElement('div');
    row.className = `rank-row${isSelf ? ' is-self' : ''}${item.rank <= 3 ? ` is-top-${item.rank}` : ''}`;

    const rankEl = document.createElement('span');
    rankEl.className = 'rank-pos';
    const medalUrl = MEDAL_ART_BY_RANK[item.rank];
    if (medalUrl) {
      const img = document.createElement('img');
      img.className = 'rank-medal-img';
      img.src = medalUrl;
      img.alt = `#${item.rank}`;
      img.draggable = false;
      rankEl.append(img);
    } else {
      const num = document.createElement('span');
      num.className = 'rank-num-badge';
      num.textContent = String(item.rank);
      rankEl.append(num);
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'rank-name';
    const rawName = (item.player_name || '').trim() || L('匿名小猫', 'Stray Cat');
    nameEl.textContent = isSelf ? L(`${rawName}（我）`, `${rawName} (You)`) : rawName;

    const scoreEl = document.createElement('span');
    scoreEl.className = `rank-score${tab === 'endless' ? ' is-endless' : ''}`;
    scoreEl.textContent = formatBoardScore(tab, item.score);

    row.append(rankEl, nameEl, scoreEl);
    return row;
  }

  private renderSelfFooter(self: LeaderboardEntry | null, selfPlayerId: string): void {
    this.selfBar.textContent = '';

    if (self && selfPlayerId && self.player_id === selfPlayerId) {
      this.selfBar.dataset.mode = 'cloud';
      const left = document.createElement('span');
      left.className = 'rank-self-label';
      left.textContent = L(`我的排名：第 ${self.rank} 名`, `Your Rank: #${self.rank}`);

      const right = document.createElement('strong');
      right.className = 'rank-self-val';
      right.textContent = formatBoardScore(this.activeTab, self.score);
      this.selfBar.append(left, right);
      return;
    }

    this.selfBar.dataset.mode = 'local-fallback';
    const left = document.createElement('span');
    left.className = 'rank-self-label';
    const right = document.createElement('strong');
    right.className = 'rank-self-val';

    const score = this.localScore(this.progress);
    if (this.activeTab === 'all') {
      left.textContent = L('我的十关最佳总用时', 'My 10-Stage Total');
      right.textContent = score ? formatBoardScore('all', score) : L('尚未集齐十关纪录', 'All 10 times needed');
    } else {
      left.textContent = this.activeTab === 'endless' ? L('我的无限单局最高', 'My Endless Best')
        : L(`我的第 ${this.activeLevel} 关最快`, `My Stage ${this.activeLevel} Best Time`);
      right.textContent = score ? formatBoardScore(this.activeTab, score) : L('暂无纪录', 'No record');
    }
    this.selfBar.append(left, right);
  }

  dispose(): void {
    this.stopScrollMomentum();
    this.close();
    this.root.remove();
  }
}
