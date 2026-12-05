import { L } from '../i18n';
import { TOTAL_LEVELS } from '../levels';
import type { LeaderboardEntry } from '../platform-bridge/contracts';
import {
  formatClearTimeMs,
  formatEndlessFishScore,
  type GameLeaderboardService,
  type LeaderboardTab,
  type LeaderboardViewData,
} from '../leaderboard-service';
import type { PlayerProgressState } from '../progression';
import { RANK_UI_ART } from './home-art';
import { subtitleSproutSvg } from './stall-modal';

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
 * - 三大页签：单关最快榜（asc）、全 10 关总速通（asc）、无限偷鱼榜（desc，越多越靠前）；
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
    this.root.className = 'modal-wrap rank-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card rank-card rank-wood-shell" data-role="rank-card">
        <div class="rank-wood-stage">
          <img class="rank-frame-bg" src="${RANK_UI_ART.frame}" alt="" draggable="false" />

          <button type="button" class="lv-round-wood-btn rank-close-wood-btn" data-qa="rank-close" aria-label="关闭排行榜" title="关闭（Esc）">
            <img src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
          </button>

          <div class="rank-board-inner">
            <div class="rank-wood-head">
              ${subtitleSproutSvg('left')}
              <h2 class="rank-title" data-role="rank-title" data-text="谁偷鱼通关最快">谁偷鱼通关最快</h2>
              ${subtitleSproutSvg('right')}
            </div>

            <div class="rank-tabs" data-role="rank-tabs" role="tablist" aria-label="排行榜切换">
              <button type="button" class="rank-tab is-active" data-qa="rank-tab-level" data-tab="level" role="tab" aria-selected="true">单关最快</button>
              <button type="button" class="rank-tab" data-qa="rank-tab-all" data-tab="all" role="tab" aria-selected="false">10关速通</button>
              <button type="button" class="rank-tab is-endless-tab" data-qa="rank-tab-endless" data-tab="endless" role="tab" aria-selected="false">无限鱼数</button>
            </div>

            <div class="rank-level-bar" data-role="rank-level-bar" aria-label="选择关卡榜单"></div>

            <p class="rank-sub" data-role="rank-sub">按通关用时从快到慢排名，越快名次越靠前</p>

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
    this.tabButtons.get('all')!.textContent = L('10关速通', '10-Stage');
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

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    if (this.visible) {
      this.renderSelfFooter(null, '');
    }
  }

  open(tab: LeaderboardTab = 'level', level?: number): void {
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
    this.root.classList.add('hidden');
    this.unsubState?.();
    this.unsubState = null;
    this.handlers.onVisibilityChange();
  }

  private formatScoreForTab(tab: LeaderboardTab, score: number): string {
    return tab === 'endless' ? formatEndlessFishScore(score) : formatClearTimeMs(score);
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

    const titleText =
      this.activeTab === 'endless'
        ? L('无限偷鱼谁最多', 'Top Endless Bandits')
        : L('谁偷鱼通关最快', 'Fastest Fish Bandits');
    this.titleEl.textContent = titleText;
    this.titleEl.setAttribute('data-text', titleText);

    this.subtitleEl.textContent =
      this.activeTab === 'endless'
        ? L(
            '无限模式单局偷鱼排行 · 偷到的鲜鱼越多名次越靠前',
            'Endless Mode single-run ranking · More fish ranks higher',
          )
        : this.activeTab === 'all'
          ? L(
              '10 关各自最快用时相加，全通关耗时越短排名越靠前',
              'Sum of fastest clears across all 10 stages — shorter total ranks higher',
            )
          : L(
              `第 ${this.activeLevel} 关最快通关榜 · 用时越短名次越靠前`,
              `Stage ${this.activeLevel} speedrun board · Faster clear ranks higher`,
            );
  }

  private renderLoading(): void {
    this.listContainer.replaceChildren();
    const wrap = document.createElement('div');
    wrap.className = 'rank-state-box';
    const spinner = document.createElement('div');
    spinner.className = 'rank-spinner';
    const text = document.createElement('p');
    text.className = 'rank-state-text';
    text.textContent =
      this.activeTab === 'endless'
        ? L('正在拉取无限偷鱼排行榜…', 'Loading Endless Mode fish rankings…')
        : L('正在拉取全服最快通关榜单…', 'Loading speedrun leaderboard…');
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
      title.textContent =
        data.tab === 'endless'
          ? L('暂无无限鱼数纪录', 'No Endless Records Yet')
          : L('暂无速通纪录', 'No Records Yet');
      desc.textContent =
        data.message || L('快来抢下全服榜首！', 'Be the first to claim the #1 spot!');
      box.append(medalIcon, title, desc);
    } else if (data.status === 'local_only') {
      title.textContent =
        data.tab === 'endless'
          ? L('本机无限偷鱼纪录', 'Personal Endless Best')
          : L('本机速通纪录', 'Personal Best Times');
      desc.textContent =
        data.message ||
        L(
          '当前为独立网页模式，下方展示你的个人最佳纪录。',
          'Standalone web mode — your personal best record is tracked below.',
        );
      box.append(medalIcon, title, desc);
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
    scoreEl.textContent = this.formatScoreForTab(tab, item.score);

    row.append(rankEl, nameEl, scoreEl);
    return row;
  }

  private renderSelfFooter(self: LeaderboardEntry | null, selfPlayerId: string): void {
    this.selfBar.replaceChildren();

    if (self && selfPlayerId && self.player_id === selfPlayerId) {
      this.selfBar.dataset.mode = 'cloud';
      const left = document.createElement('span');
      left.className = 'rank-self-label';
      left.textContent = L(`我的排名：第 ${self.rank} 名`, `Your Rank: #${self.rank}`);

      const right = document.createElement('strong');
      right.className = 'rank-self-val';
      right.textContent = this.formatScoreForTab(this.activeTab, self.score);
      this.selfBar.append(left, right);
      return;
    }

    this.selfBar.dataset.mode = 'local-fallback';
    const left = document.createElement('span');
    left.className = 'rank-self-label';
    const right = document.createElement('strong');
    right.className = 'rank-self-val';

    if (this.activeTab === 'endless') {
      const bestEndless = this.progress?.endlessBestFish ?? 0;
      left.textContent = L('我的无限模式最多偷鱼', 'My Endless Mode Best');
      right.textContent =
        bestEndless > 0 ? formatEndlessFishScore(bestEndless) : L('暂无纪录', 'No record');
    } else if (this.activeTab === 'all') {
      const totalMs = this.progress?.bestTotalClearMs ?? 0;
      const cleared = this.progress?.highestLevelCleared ?? 0;
      left.textContent =
        totalMs > 0
          ? L('我的 10 关最快总用时', 'My 10-Stage Total Best')
          : L(
              `已通 ${cleared}/${TOTAL_LEVELS} 关 · 通关第 10 关上榜`,
              `${cleared}/${TOTAL_LEVELS} Cleared · Finish Lv.10 to rank`,
            );
      right.textContent = totalMs > 0 ? formatClearTimeMs(totalMs) : L('未完赛', 'Incomplete');
    } else {
      const lvMs = this.progress?.levelBestTimesMs?.[this.activeLevel] ?? 0;
      left.textContent = L(`我的第 ${this.activeLevel} 关最快`, `My Stage ${this.activeLevel} Best`);
      right.textContent = lvMs > 0 ? formatClearTimeMs(lvMs) : L('未通关', 'Not cleared');
    }
    this.selfBar.append(left, right);
  }

  dispose(): void {
    this.close();
    this.root.remove();
  }
}
