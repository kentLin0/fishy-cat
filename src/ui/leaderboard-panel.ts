import { TOTAL_LEVELS } from '../levels';
import type { LeaderboardEntry } from '../platform-bridge/contracts';
import {
  formatClearTimeMs,
  type GameLeaderboardService,
  type LeaderboardTab,
  type LeaderboardViewData,
} from '../leaderboard-service';
import type { PlayerProgressState } from '../progression';

export interface LeaderboardOverlayHandlers {
  onReload: () => void;
  onVisibilityChange: () => void;
}

/**
 * 全服云端速通排行榜弹窗（按最快通关耗时升序排名，用时越短排越前）：
 * - Tab 1：单关最快榜（支持一键切换第 1~10 关）
 * - Tab 2：全 10 关总速通榜（10 关最佳用时总和）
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

  private visible = false;
  private activeTab: LeaderboardTab = 'level';
  private activeLevel = 1;
  private requestSeq = 0;
  private unsubState: (() => void) | null = null;
  private progress: PlayerProgressState | null = null;

  constructor(
    parent: HTMLElement,
    service: GameLeaderboardService,
    handlers: LeaderboardOverlayHandlers,
  ) {
    this.service = service;
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card rank-card" data-role="rank-card">
        <div class="rank-head">
          <div class="rank-head-title">
            <span class="badge-pill rank-pill">最快通关榜</span>
            <h2 class="rank-title">谁偷鱼通关最快</h2>
          </div>
          <button type="button" class="rank-close-btn" data-qa="rank-close" aria-label="关闭排行榜">关闭</button>
        </div>

        <div class="rank-tabs" role="tablist" aria-label="排行榜切换">
          <button type="button" class="rank-tab is-active" data-qa="rank-tab-level" data-tab="level" role="tab" aria-selected="true">单关最快榜</button>
          <button type="button" class="rank-tab" data-qa="rank-tab-all" data-tab="all" role="tab" aria-selected="false">全 10 关总速通</button>
        </div>

        <div class="rank-level-bar" data-role="rank-level-bar" aria-label="选择关卡榜单"></div>

        <p class="rank-sub" data-role="rank-sub">按通关用时从快到慢排名，越快名次越靠前</p>

        <div class="rank-body" data-role="rank-body"></div>
        <div class="rank-self-bar" data-role="rank-self"></div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="rank-card"]')!;
    this.levelBar = this.root.querySelector<HTMLDivElement>('[data-role="rank-level-bar"]')!;
    this.listContainer = this.root.querySelector<HTMLDivElement>('[data-role="rank-body"]')!;
    this.selfBar = this.root.querySelector<HTMLDivElement>('[data-role="rank-self"]')!;
    this.subtitleEl = this.root.querySelector<HTMLParagraphElement>('[data-role="rank-sub"]')!;

    const levelTabBtn = this.root.querySelector<HTMLButtonElement>('[data-tab="level"]')!;
    const allTabBtn = this.root.querySelector<HTMLButtonElement>('[data-tab="all"]')!;
    this.tabButtons = new Map<LeaderboardTab, HTMLButtonElement>([
      ['level', levelTabBtn],
      ['all', allTabBtn],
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
      chip.textContent = `第${lv}关`;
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

    const closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="rank-close"]')!;
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.close();
    });

    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });

    this.syncTabButtons();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    if (this.visible) {
      this.renderSelfFooter(null, '');
    }
  }

  open(tab: LeaderboardTab = 'level', level?: number): void {
    this.activeTab = tab;
    if (level !== undefined) {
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
    this.root.classList.add('hidden');
    this.unsubState?.();
    this.unsubState = null;
    this.handlers.onVisibilityChange();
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
    }
    this.subtitleEl.textContent =
      this.activeTab === 'all'
        ? '10 关各自最快用时相加，全通关耗时越短排名越靠前'
        : `第 ${this.activeLevel} 关最快通关榜：用时越短名次越靠前`;
  }

  private renderLoading(): void {
    this.listContainer.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'rank-state';
    const spinner = document.createElement('div');
    spinner.className = 'rank-spinner';
    const text = document.createElement('p');
    text.className = 'rank-state-desc';
    text.textContent = '正在拉取全服最快通关榜单…';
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
    this.listContainer.replaceChildren();

    if (data.status === 'ok') {
      const list = document.createElement('div');
      list.className = 'rank-list';
      for (const item of data.items) {
        const isSelf = Boolean(data.selfPlayerId && item.player_id === data.selfPlayerId);
        list.append(this.buildRow(item, isSelf));
      }
      this.listContainer.append(list);
      this.renderSelfFooter(data.self, data.selfPlayerId);
      return;
    }

    const box = document.createElement('div');
    box.className = 'rank-state';
    const title = document.createElement('h3');
    title.className = 'rank-state-title';
    const desc = document.createElement('p');
    desc.className = 'rank-state-desc';

    if (data.status === 'empty') {
      title.textContent = '暂无速通纪录';
      desc.textContent = data.message || '快来抢下全服最快通关榜首！';
      box.append(title, desc);
    } else if (data.status === 'local_only') {
      title.textContent = '本机速通纪录';
      desc.textContent = data.message || '当前为独立网页模式，下方展示你的个人最快通关纪录。';
      box.append(title, desc);
    } else if (data.status === 'not_ready') {
      title.textContent = '平台连接失败';
      desc.textContent =
        data.message || '暂未获取到平台身份，请点击下方按钮重新加载游戏后再查看全服排名。';
      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'primary-btn rank-action-btn';
      reloadBtn.dataset.qa = 'rank-reload-game';
      reloadBtn.textContent = '重新加载游戏';
      reloadBtn.addEventListener('click', () => {
        reloadBtn.blur();
        this.handlers.onReload();
      });
      box.append(title, desc, reloadBtn);
    } else {
      title.textContent = data.status === 'unavailable_ready' ? '暂不可用' : '加载失败';
      desc.textContent = data.message || '排行榜请求未完成，请点击重试。';
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'primary-btn rank-action-btn';
      retryBtn.dataset.qa = 'rank-retry';
      retryBtn.textContent = '重试';
      retryBtn.addEventListener('click', () => {
        retryBtn.blur();
        void this.loadActiveBoard();
      });
      box.append(title, desc, retryBtn);
    }

    this.listContainer.append(box);
    this.renderSelfFooter(data.self, data.selfPlayerId);
  }

  private buildRow(item: LeaderboardEntry, isSelf: boolean): HTMLDivElement {
    const row = document.createElement('div');
    row.className = `rank-row${isSelf ? ' is-self' : ''}${item.rank <= 3 ? ` is-top-${item.rank}` : ''}`;

    const rankEl = document.createElement('span');
    rankEl.className = 'rank-pos';
    rankEl.textContent = item.rank <= 3 ? ['🥇', '🥈', '🥉'][item.rank - 1] : String(item.rank);

    const nameEl = document.createElement('span');
    nameEl.className = 'rank-name';
    const rawName = (item.player_name || '').trim() || '匿名小猫';
    nameEl.textContent = isSelf ? `${rawName}（我）` : rawName;

    const timeEl = document.createElement('span');
    timeEl.className = 'rank-score';
    timeEl.textContent = formatClearTimeMs(item.score);

    row.append(rankEl, nameEl, timeEl);
    return row;
  }

  private renderSelfFooter(self: LeaderboardEntry | null, selfPlayerId: string): void {
    this.selfBar.replaceChildren();

    if (self && selfPlayerId && self.player_id === selfPlayerId) {
      this.selfBar.dataset.mode = 'cloud';
      const left = document.createElement('span');
      left.className = 'rank-self-label';
      left.textContent = `我的排名：第 ${self.rank} 名`;

      const right = document.createElement('strong');
      right.className = 'rank-self-val';
      right.textContent = formatClearTimeMs(self.score);
      this.selfBar.append(left, right);
      return;
    }

    this.selfBar.dataset.mode = 'local-fallback';
    const left = document.createElement('span');
    left.className = 'rank-self-label';
    const right = document.createElement('strong');
    right.className = 'rank-self-val';

    if (this.activeTab === 'all') {
      const totalMs = this.progress?.bestTotalClearMs ?? 0;
      const cleared = this.progress?.highestLevelCleared ?? 0;
      left.textContent =
        totalMs > 0 ? '我的 10 关最快总用时' : `已通 ${cleared}/${TOTAL_LEVELS} 关 · 通关第 10 关上榜`;
      right.textContent = totalMs > 0 ? formatClearTimeMs(totalMs) : '未完赛';
    } else {
      const lvMs = this.progress?.levelBestTimesMs?.[this.activeLevel] ?? 0;
      left.textContent = `我的第 ${this.activeLevel} 关最快`;
      right.textContent = lvMs > 0 ? formatClearTimeMs(lvMs) : '未通关';
    }
    this.selfBar.append(left, right);
  }

  dispose(): void {
    this.close();
    this.root.remove();
  }
}
