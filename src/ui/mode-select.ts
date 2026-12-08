import { L } from '../i18n';
import { normalizeKeyboardCode } from '../input/input-primitives';
import { STAGE_TIME_LIMIT_SEC, TOTAL_LEVELS } from '../levels';
import type { PlayerProgressState } from '../progression';
import type { GameMode } from '../types';
import { MODE_CARD_ART } from './home-art';
import { hudIconHtml } from './hud-art';

export interface HomeModeSelectorHandlers {
  /** 点击某模式卡片或确认启动该模式时触发 */
  onEnterMode: (mode: GameMode) => void;
  /** 当前高亮聚焦的模式切换时触发（同步底部主按钮文案与皮肤） */
  onFocusModeChange?: (mode: GameMode) => void;
  /** 是否允许处理左右方向键切换聚焦模式 */
  canHandleKeyboard?: () => boolean;
}

interface ModeCardRefs {
  slot: HTMLButtonElement;
  card: HTMLDivElement;
  badge: HTMLSpanElement;
  nameEl: HTMLHeadingElement;
  chipPrimary: HTMLSpanElement;
  chipSecondary: HTMLSpanElement;
}

/**
 * 首页「闯关模式 / 无限模式」裸眼 3D 双卡选择舞台：
 * - 两张高精透明裸眼 3D 破框大卡并排展示（暖阳翡翠绿闯关卡 + 电光蔚蓝 ∞ 无限卡）；
 * - PC 端鼠标悬停支持裸眼 3D 微倾视差与同步聚焦，单击卡片即可直达对应模式；
 * - 移动端竖屏双列大卡同屏展示，一眼看清两种模式、一键直达，零多余滑屏。
 */
export class HomeModeSelector {
  readonly root: HTMLDivElement;

  private readonly handlers: HomeModeSelectorHandlers;
  private readonly cards: Record<GameMode, ModeCardRefs>;

  private selectedMode: GameMode = 'stage';
  private progress: PlayerProgressState | null = null;
  private visible = true;

  constructor(parent: HTMLElement, handlers: HomeModeSelectorHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'home-mode-root';
    this.root.dataset.role = 'home-mode-selector';
    this.root.innerHTML = `
      <div class="mode3d-stage" data-role="mode3d-stage" role="group" aria-label="选择游戏模式">
        <button
          type="button"
          class="mode3d-slot is-stage is-selected"
          data-mode="stage"
          data-qa="mode-card-stage"
          style="
            --mc-frame-left: 11.2%;
            --mc-frame-right: 17.2%;
            --mc-badge-left: 13.8%;
            --mc-accent: #258e69;
            --mc-accent-deep: #165e44;
            --mc-pill-bg: rgba(114, 210, 174, 0.25);
            --mc-pill-border: rgba(54, 168, 126, 0.54);
            --mc-pill-text: #196449;
          "
        >
          <div class="mode3d-card" data-role="mode3d-card">
            <img class="mode3d-art" src="${MODE_CARD_ART.stage}" alt="" draggable="false" loading="eager" decoding="sync" fetchpriority="high" />
            <span class="mode3d-badge" data-role="mode-badge">10 关冒险</span>
            <div class="mode3d-caption">
              <h3 class="mode3d-name" data-role="mode-name" data-text="闯关模式">闯关模式</h3>
              <div class="mode3d-meta-row">
                <span class="mode3d-chip" data-role="mode-chip-1">${hudIconHtml('paw', 'chip-ico')} 含新手课</span>
                <span class="mode3d-chip" data-role="mode-chip-2">${hudIconHtml('clock', 'chip-ico')} ${STAGE_TIME_LIMIT_SEC} 秒送鱼</span>
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          class="mode3d-slot is-endless"
          data-mode="endless"
          data-qa="mode-card-endless"
          style="
            --mc-frame-left: 16.4%;
            --mc-frame-right: 17.2%;
            --mc-badge-left: 19.0%;
            --mc-accent: #1488d8;
            --mc-accent-deep: #0b538a;
            --mc-pill-bg: rgba(96, 198, 255, 0.26);
            --mc-pill-border: rgba(34, 156, 232, 0.56);
            --mc-pill-text: #0f568c;
          "
        >
          <div class="mode3d-card" data-role="mode3d-card">
            <img class="mode3d-art" src="${MODE_CARD_ART.endless}" alt="" draggable="false" loading="eager" decoding="sync" fetchpriority="high" />
            <span class="mode3d-badge is-endless" data-role="mode-badge">越跑越快</span>
            <div class="mode3d-caption">
              <h3 class="mode3d-name" data-role="mode-name" data-text="无限模式">无限模式</h3>
              <div class="mode3d-meta-row">
                <span class="mode3d-chip" data-role="mode-chip-1">${hudIconHtml('bolt', 'chip-ico')} 极速提速</span>
                <span class="mode3d-chip" data-role="mode-chip-2">${hudIconHtml('trophy', 'chip-ico')} 鱼数排行</span>
              </div>
            </div>
          </div>
        </button>
      </div>
    `;
    parent.append(this.root);

    const bindSlot = (mode: GameMode): ModeCardRefs => {
      const slot = this.root.querySelector<HTMLButtonElement>(`[data-mode="${mode}"]`)!;
      const card = slot.querySelector<HTMLDivElement>('[data-role="mode3d-card"]')!;
      const badge = slot.querySelector<HTMLSpanElement>('[data-role="mode-badge"]')!;
      const nameEl = slot.querySelector<HTMLHeadingElement>('[data-role="mode-name"]')!;
      const chipPrimary = slot.querySelector<HTMLSpanElement>('[data-role="mode-chip-1"]')!;
      const chipSecondary = slot.querySelector<HTMLSpanElement>('[data-role="mode-chip-2"]')!;

      slot.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        this.setSelectedMode(mode);
      });
      slot.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        const rect = card.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.5) * 2));
        const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height - 0.5) * 2));
        card.style.setProperty('--tilt-y', `${(nx * 5.5).toFixed(2)}deg`);
        card.style.setProperty('--tilt-x', `${(-ny * 4.5).toFixed(2)}deg`);
      });
      slot.addEventListener('pointerleave', () => {
        card.style.setProperty('--tilt-y', '0deg');
        card.style.setProperty('--tilt-x', '0deg');
      });
      slot.addEventListener('click', () => {
        slot.blur();
        this.setSelectedMode(mode);
        this.handlers.onEnterMode(mode);
      });

      return { slot, card, badge, nameEl, chipPrimary, chipSecondary };
    };

    this.cards = {
      stage: bindSlot('stage'),
      endless: bindSlot('endless'),
    };

    window.addEventListener('keydown', this.onKeyDown);
    this.applyLocale();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
  }

  isVisible(): boolean {
    return this.visible;
  }

  getSelectedMode(): GameMode {
    return this.selectedMode;
  }

  setSelectedMode(mode: GameMode): void {
    const changed = this.selectedMode !== mode;
    this.selectedMode = mode;
    this.cards.stage.slot.classList.toggle('is-selected', mode === 'stage');
    this.cards.endless.slot.classList.toggle('is-selected', mode === 'endless');
    this.cards.stage.slot.setAttribute('aria-pressed', String(mode === 'stage'));
    this.cards.endless.slot.setAttribute('aria-pressed', String(mode === 'endless'));
    if (changed) {
      this.handlers.onFocusModeChange?.(mode);
    }
  }

  activateSelectedMode(): void {
    this.handlers.onEnterMode(this.selectedMode);
  }

  setProgress(state: PlayerProgressState): void {
    this.progress = state;
    this.renderCopy();
  }

  applyLocale(): void {
    const stageEl = this.root.querySelector<HTMLElement>('[data-role="mode3d-stage"]');
    stageEl?.setAttribute('aria-label', L('选择游戏模式', 'Choose game mode'));
    this.renderCopy();
  }

  private renderCopy(): void {
    const cleared = this.progress?.highestLevelCleared ?? 0;
    const endlessBest = this.progress?.endlessBestFish ?? 0;

    // 闯关模式卡片文案
    const stageRefs = this.cards.stage;
    const stageTitle = L('闯关模式', 'Stage Mode');
    stageRefs.badge.textContent = L('10 关冒险', '10 STAGES');
    stageRefs.nameEl.textContent = stageTitle;
    stageRefs.nameEl.setAttribute('data-text', stageTitle);
    stageRefs.chipPrimary.innerHTML =
      cleared > 0
        ? `${hudIconHtml('paw', 'chip-ico')} ${L(`已通 ${cleared}/${TOTAL_LEVELS}`, `${cleared}/${TOTAL_LEVELS} Clear`)}`
        : `${hudIconHtml('paw', 'chip-ico')} ${L('含新手课', 'With Guide')}`;
    stageRefs.chipSecondary.innerHTML = `${hudIconHtml('clock', 'chip-ico')} ${L(`${STAGE_TIME_LIMIT_SEC} 秒送鱼`, `${STAGE_TIME_LIMIT_SEC}s to Bank`)}`;
    stageRefs.slot.setAttribute(
      'aria-label',
      L(`进入闯关模式（已通 ${cleared}/${TOTAL_LEVELS} 关）`, `Enter Stage Mode (${cleared}/${TOTAL_LEVELS} cleared)`),
    );

    // 无限模式卡片文案
    const endlessRefs = this.cards.endless;
    const endlessTitle = L('无限模式', 'Endless');
    endlessRefs.badge.textContent = L('越跑越快', 'SPEED UP');
    endlessRefs.nameEl.textContent = endlessTitle;
    endlessRefs.nameEl.setAttribute('data-text', endlessTitle);
    endlessRefs.chipPrimary.innerHTML =
      endlessBest > 0
        ? `${hudIconHtml('fish', 'chip-ico')} ${L(`最高 ${endlessBest} 条`, `Best ${endlessBest}`)}`
        : `${hudIconHtml('bolt', 'chip-ico')} ${L('极速提速', 'Speed Ramp')}`;
    endlessRefs.chipSecondary.innerHTML = `${hudIconHtml('trophy', 'chip-ico')} ${L('鱼数排行', 'Fish Rank')}`;
    endlessRefs.slot.setAttribute(
      'aria-label',
      L(
        `开启无限模式（最高偷鱼 ${endlessBest} 条）`,
        `Start Endless Mode (best ${endlessBest} fish)`,
      ),
    );
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.visible) return;
    if (!this.handlers.canHandleKeyboard?.()) return;
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(target.tagName)) return;

    const code = normalizeKeyboardCode(event);
    if (code === 'ArrowLeft' || code === 'KeyA') {
      event.preventDefault();
      this.setSelectedMode('stage');
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      event.preventDefault();
      this.setSelectedMode('endless');
    }
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}
