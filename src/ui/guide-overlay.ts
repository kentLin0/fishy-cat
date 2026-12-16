import { L } from '../i18n';
import type { ControlLogicalRect, GameInput, GuideBadgeAction } from '../input/input-layer';
import type { InputPlatform } from '../input/input-platform';
import type { GuidePromptState } from '../types';
import {
  guideChevronSvg,
  guideStepDotSvg,
  hudArrowHtml,
  hudIconHtml,
} from './hud-art';

/**
 * 绘本风「伸出食指」的卡通小白手 SVG（暖焦糖描边 + 奶油白手套 + 橘色袖口，指尖位于约 (31, 10)）：
 * 用在移动端真实按钮/摇杆上，以及 PC 端高亮立体键帽上，一眼指示玩家此刻要按哪里。
 */
const HAND_POINTER_SVG = `
  <svg class="guide-hand-svg" viewBox="0 0 88 96" aria-hidden="true">
    <g stroke="#5b3b24" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round">
      <!-- 暖橘袖口 -->
      <rect x="33" y="72" width="32" height="16" rx="7" fill="#eb9a4a"/>
      <!-- 伸出的食指与圆润手掌 -->
      <path d="M26 44 V14 C26 8.5 36.5 8.5 36.5 14 V38
               C36.5 33 46.5 33 46.5 39 V41
               C46.5 36 56.5 36 56.5 42 V44
               C56.5 40 66 40.5 66 47 V58
               C66 68 58 75 47 75 H36
               C25 75 18 66 15 56 L11.5 47.5
               C9.5 42.5 15.5 38 20.5 42.5 L26 47 Z"
            fill="#fffdf6"/>
      <!-- 柔和暖粉指肚高光 -->
      <ellipse cx="31.2" cy="16" rx="2.6" ry="3.2" fill="#f7b7ba" stroke="none"/>
      <!-- 掌心微弯指节线 -->
      <path d="M36.5 40 V48 M46.5 42 V49 M56.5 45 V51" fill="none" stroke-width="3"/>
    </g>
  </svg>
`;

/** 按最新设计图生成金色双箭头指引胶囊 */
function renderDoubleKeyPill(dir: 'left' | 'right'): string {
  const cls = dir === 'left' ? 'gc-key-pill is-gold gc-slide-left' : 'gc-key-pill is-gold gc-slide-right';
  const leftColor = dir === 'left' ? '#a45227' : '#d47733';
  const rightColor = dir === 'left' ? '#d47733' : '#a45227';
  return `<span class="${cls}">${guideChevronSvg(dir, leftColor)}${guideChevronSvg(dir, rightColor)}</span>`;
}

/**
 * 第一关手把手交互式实操引导视觉层（全层 pointer-events: none，绝不阻挡真实按键/触控）：
 * - 顶部 1:1 复刻「柚子集市-HUD卡片设计与切图」04~07 四步暖木框引导卡（含柚子头像、3D 立体图标与矢量圆点进度）；
 * - 移动端：精准读取真实虚拟摇杆/按钮位置并用卡通小手做点击或滑动示意；
 * - PC 端：画面下方展示高对比度立体机械键帽（A / D / Space）+ 卡通小手点击提示。
 */
export class GuideOverlay {
  readonly root: HTMLDivElement;

  private readonly platform: InputPlatform;
  private readonly input: GameInput;

  private readonly banner: HTMLDivElement;
  private readonly bannerText: HTMLDivElement;
  private readonly dotsHost: HTMLDivElement;

  private readonly mobilePointer: HTMLDivElement;
  private readonly mobileSwipeTrack: HTMLDivElement;

  private readonly pcDeck: HTMLDivElement;
  private readonly pcKeyA: HTMLDivElement;
  private readonly pcKeyAMain: HTMLSpanElement;
  private readonly pcKeyD: HTMLDivElement;
  private readonly pcKeyDMain: HTMLSpanElement;
  private readonly pcKeySpace: HTMLDivElement;
  private readonly pcHand: HTMLDivElement;

  private lastState: GuidePromptState = {
    active: false,
    step: 'none',
    stepIndex: 0,
    totalSteps: 3,
    steerDir: null,
    wallKey: null,
    slowMo: false,
    waitingForInput: false,
    message: '',
    highlightTarget: null,
  };
  private lastStepKey = '';
  private lastDeckKey = '';
  private lastDotStep = -1;

  constructor(parent: HTMLElement, platform: InputPlatform, input: GameInput) {
    this.platform = platform;
    this.input = input;

    this.root = document.createElement('div');
    this.root.className = 'live-guide-layer hidden';
    this.root.setAttribute('aria-live', 'polite');
    this.root.innerHTML = `
      <div class="guide-banner guide-banner-iconic" data-role="guide-banner">
        <div class="guide-dots" data-role="guide-dots" aria-hidden="true"></div>
        <div class="guide-icon-cue" data-role="guide-banner-text" aria-hidden="true"></div>
      </div>

      <!-- 移动端：精准贴合真实虚拟按钮 / 摇杆的伸指小手（不挡触点） -->
      <div class="guide-mobile-pointer hidden" data-role="guide-mobile-pointer" aria-hidden="true">
        <div class="guide-swipe-track hidden" data-role="guide-swipe-track">
          <span class="guide-swipe-arrow"></span>
        </div>
        <div class="guide-tap-ripple"></div>
        <div class="guide-hand-mover">${HAND_POINTER_SVG}</div>
      </div>

      <!-- PC 端：游戏画面下方立体按键高亮提示盘 + 伸指小手直接点击目标键帽 -->
      <div class="guide-pc-deck hidden" data-role="guide-pc-deck" aria-hidden="true">
        <div class="guide-pc-keycap" data-key="left">
          <span class="keycap-main" data-role="key-left-main"></span>
          <span class="keycap-sub" data-role="key-left-sub">${guideChevronSvg('left', '#a45227', 'keycap-chev')}</span>
        </div>
        <div class="guide-pc-keycap keycap-space hidden" data-key="space">
          <span class="keycap-main" data-role="key-space-main"></span>
          <span class="keycap-sub" data-role="key-space-sub">${hudIconHtml('fish', 'keycap-ico')}</span>
        </div>
        <div class="guide-pc-keycap" data-key="right">
          <span class="keycap-main" data-role="key-right-main"></span>
          <span class="keycap-sub" data-role="key-right-sub">${guideChevronSvg('right', '#a45227', 'keycap-chev')}</span>
        </div>
        <div class="guide-pc-hand hidden" data-role="guide-pc-hand">
          <div class="guide-tap-ripple"></div>
          <div class="guide-hand-mover">${HAND_POINTER_SVG}</div>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.banner = this.root.querySelector<HTMLDivElement>('[data-role="guide-banner"]')!;
    this.dotsHost = this.root.querySelector<HTMLDivElement>('[data-role="guide-dots"]')!;
    this.bannerText = this.root.querySelector<HTMLDivElement>('[data-role="guide-banner-text"]')!;

    this.mobilePointer = this.root.querySelector<HTMLDivElement>('[data-role="guide-mobile-pointer"]')!;
    this.mobileSwipeTrack = this.root.querySelector<HTMLDivElement>('[data-role="guide-swipe-track"]')!;

    this.pcDeck = this.root.querySelector<HTMLDivElement>('[data-role="guide-pc-deck"]')!;
    this.pcKeyA = this.root.querySelector<HTMLDivElement>('[data-key="left"]')!;
    this.pcKeyAMain = this.root.querySelector<HTMLSpanElement>('[data-role="key-left-main"]')!;
    this.pcKeyD = this.root.querySelector<HTMLDivElement>('[data-key="right"]')!;
    this.pcKeyDMain = this.root.querySelector<HTMLSpanElement>('[data-role="key-right-main"]')!;
    this.pcKeySpace = this.root.querySelector<HTMLDivElement>('[data-key="space"]')!;
    this.pcHand = this.root.querySelector<HTMLDivElement>('[data-role="guide-pc-hand"]')!;
    this.syncDynamicKeyLabels();
  }

  private getBadge(action: GuideBadgeAction): string {
    return this.input.getGuideActionBadge(action);
  }

  private getKeySig(): string {
    return [
      this.input.getActiveDevice(),
      this.getBadge('moveLeft'),
      this.getBadge('moveRight'),
      this.getBadge('hopTable'),
      this.getBadge('jumpWall'),
      this.getBadge('dropWall'),
    ].join(',');
  }

  private syncDynamicKeyLabels(): void {
    this.pcKeyAMain.textContent = this.getBadge('moveLeft');
    this.pcKeyDMain.textContent = this.getBadge('moveRight');
  }

  setBannerTop(topLogicPx: number): void {
    this.banner.style.top = `${Math.max(48, Math.round(topLogicPx))}px`;
  }

  getBannerSize(): { w: number; h: number } {
    return { w: this.banner.offsetWidth, h: this.banner.offsetHeight };
  }

  update(state: GuidePromptState): void {
    this.lastState = { ...state };
    if (!state.active || state.step === 'none') {
      this.root.classList.add('hidden');
      this.mobilePointer.classList.add('hidden');
      this.pcDeck.classList.add('hidden');
      this.lastStepKey = '';
      this.lastDeckKey = '';
      this.lastDotStep = -1;
      return;
    }

    this.root.classList.remove('hidden');
    this.banner.classList.toggle('is-slowmo', state.slowMo);
    this.banner.classList.toggle('is-waiting-pause', state.waitingForInput);

    // 3 步进度指示仅在多步新手课时展示；第 6/8 关单点技巧教学隐藏圆点
    this.dotsHost.classList.toggle('hidden', state.totalSteps <= 1);
    const clampedStep = Math.max(1, Math.min(state.totalSteps, state.stepIndex || 1));
    if (state.totalSteps > 1 && clampedStep !== this.lastDotStep) {
      this.lastDotStep = clampedStep;
      let dotsHtml = '';
      for (let idx = 1; idx <= state.totalSteps; idx++) {
        const kind = idx < clampedStep ? 'done' : idx === clampedStep ? 'now' : 'later';
        dotsHtml += guideStepDotSvg(kind);
      }
      this.dotsHost.innerHTML = dotsHtml;
    }

    const useTouchUi = this.isTouchUiMode();
    const keySig = `${useTouchUi ? 'touch' : 'pc'}|${this.getKeySig()}`;
    const stepKey = `${state.step}|${state.steerDir ?? ''}|${state.wallKey ?? ''}|${state.wallSpecial ?? ''}|${state.waitingForInput ? '1' : '0'}|${state.highlightTarget ?? ''}|${keySig}`;
    if (stepKey !== this.lastStepKey) {
      this.lastStepKey = stepKey;
      this.syncDynamicKeyLabels();
      this.bannerText.innerHTML = this.renderIconCue(state);
      this.banner.setAttribute('aria-label', state.message);
      if (this.banner.classList.contains('is-pop')) {
        this.banner.classList.remove('is-pop');
        this.banner.classList.add('is-pop-alt');
      } else {
        this.banner.classList.remove('is-pop-alt');
        this.banner.classList.add('is-pop');
      }
    }

    if (useTouchUi) {
      this.pcDeck.classList.add('hidden');
      this.renderMobileHand(state);
    } else {
      this.mobilePointer.classList.add('hidden');
      if (stepKey !== this.lastDeckKey) { this.lastDeckKey = stepKey; this.renderPcKeyDeck(state); }
    }
  }

  private isTouchUiMode(): boolean {
    return this.input.isTouchUiVisible?.() ?? this.platform === 'mobile';
  }

  /** 语言或键位/输入设备切换后刷新无障碍标签与立体键帽 */
  applyLocale(): void {
    this.syncDynamicKeyLabels();
    const spaceMain = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-main"]');
    const spaceSub = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-sub"]');
    if (spaceMain) spaceMain.textContent = this.getBadge('hopTable');
    if (spaceSub) spaceSub.innerHTML = hudIconHtml('fish', 'keycap-ico');
    if (this.lastState.active) {
      this.lastStepKey = '';
      this.lastDeckKey = '';
      this.update(this.lastState);
    }
  }

  /** 视口或按钮排版刷新时，重新把手指精确对齐到虚拟按钮/键帽 */
  refreshLayout(): void {
    if (!this.lastState.active) return;
    if (this.isTouchUiMode()) {
      this.pcDeck.classList.add('hidden');
      this.renderMobileHand(this.lastState);
    } else {
      this.mobilePointer.classList.add('hidden');
      this.renderPcKeyDeck(this.lastState);
    }
  }

  /** 1:1 复刻「04~07 引导」视觉设计稿；墙头教学时展示大号色块箭头与明确停顿行动提示，绝不被左手遮挡 */
  private renderIconCue(state: GuidePromptState): string {
    if (state.step === 'wall_beat' && state.wallKey) {
      const k = state.wallKey;
      const mobile = this.isTouchUiMode();
      const glyph = k === 'left' ? '←' : k === 'right' ? '→' : k === 'up' ? '↑' : '↓';
      const badgeLabel = mobile
        ? glyph
        : k === 'left'
          ? this.getBadge('wallLeft')
          : k === 'right'
            ? this.getBadge('wallRight')
            : k === 'up'
              ? this.getBadge('wallUp')
              : this.getBadge('dropWall');
      const hintKey = mobile ? glyph : badgeLabel;
      const badgeCls = `gc-wall-badge is-${k}${state.waitingForInput ? ' is-waiting' : ''}`;
      let actionText = '';
      let subHintText = '';
      if (state.wallSpecial === 'cross') {
        actionText = state.waitingForInput
          ? L(`停顿 · 按住 ${hintKey} 不放滑绳`, `Paused · Hold ${hintKey} to slide`)
          : L(`慢动作 · 准备长按 ${hintKey}`, `Slow-mo · Ready to hold ${hintKey}`);
        subHintText = state.waitingForInput
          ? L('一直按住直到长条滑完再松手', 'Hold until the bar reaches the end')
          : '';
      } else if (state.wallSpecial === 'rope_up') {
        actionText = state.waitingForInput
          ? L(`停顿 · 松手点 ${hintKey} 越床单`, `Paused · Release & tap ${hintKey}`)
          : L(`慢动作 · 准备点 ${hintKey} 跳床单`, `Slow-mo · Ready to tap ${hintKey}`);
        subHintText = state.waitingForInput
          ? L(`松开方向键，点 1 下 ${hintKey} 飞越大床单`, `Release direction and tap ${hintKey} over the sheet`)
          : '';
      } else {
        actionText = state.waitingForInput
          ? k === 'up'
            ? L(`已停顿 · 按 ${hintKey} 跳过横栏`, `Paused · Tap ${hintKey} to jump`)
            : k === 'down'
              ? L(`已停顿 · 按 ${hintKey} 完拍送鱼过关`, `Paused · Tap ${hintKey} to bank & win`)
              : k === 'left'
                ? L(`已停顿 · 按 ${hintKey} 左移`, `Paused · Tap ${hintKey}`)
                : L(`已停顿 · 按 ${hintKey} 右移`, `Paused · Tap ${hintKey}`)
          : L(`慢动作 · 准备按 ${hintKey}`, `Slow-mo · Get ready for ${hintKey}`);
        subHintText = state.waitingForInput && mobile
          ? L('点击发光箭头或下方方向键均可', 'Tap the glowing arrow or arrow keys below')
          : '';
      }
      const subHint = subHintText ? `<small class="gc-wall-sub">${subHintText}</small>` : '';
      return `<div class="gc-wall-cue"><span class="${badgeCls}">${badgeLabel}</span><span class="gc-wall-text"><strong>${actionText}</strong>${subHint}</span></div>`;
    }
    if (state.step === 'chain_choice') {
      const mobile = this.isTouchUiMode();
      const wallBadge = mobile ? L('跳墙', 'Wall') : this.getBadge('jumpWall');
      const actionText = mobile
        ? L('点击「跳墙」跳上围墙送鱼！', 'Tap Wall to climb & bank!')
        : L(`按 ${wallBadge} 跳上围墙送鱼！`, `Press ${wallBadge} to climb the wall & bank!`);
      const nextArrow = state.steerDir === 'left' ? this.getBadge('moveLeft') : state.steerDir === 'right' ? this.getBadge('moveRight') : '';
      const subHint = nextArrow
        ? `<small class="gc-wall-sub">${L(`也可顺路按 ${nextArrow} 去下摊再偷一条`, `Or steer ${nextArrow} to snatch another fish`)}</small>`
        : '';
      return `<div class="gc-wall-cue"><span class="gc-wall-badge is-up is-waiting">${wallBadge}</span><span class="gc-wall-text"><strong>${actionText}</strong>${subHint}</span></div>`;
    }
    if (state.step === 'steer_to_fish') {
      if (state.highlightTarget === 'hopTable') {
        const hopBadge = this.isTouchUiMode() ? L('跳摊', 'Hop') : this.getBadge('hopTable');
        return `<div class="gc-wall-cue"><span class="gc-wall-badge is-up is-waiting">${hopBadge}</span><span class="gc-wall-text"><strong>${L(`已靠近鱼摊 · 按 ${hopBadge} 跳摊偷鱼`, `At stall · Tap ${hopBadge} to hop & steal`)}</strong></span></div>`;
      }
      return state.steerDir === 'right'
        ? `${hudIconHtml('cat', 'gc-ico-cat')}${renderDoubleKeyPill('right')}${hudIconHtml('fish', 'gc-ico-fish')}`
        : `${hudIconHtml('fish', 'gc-ico-fish')}${renderDoubleKeyPill('left')}${hudIconHtml('cat', 'gc-ico-cat')}`;
    }
    return '';
  }

  private renderMobileHand(state: GuidePromptState): void {
    const target = state.highlightTarget;
    if (!target) {
      this.mobilePointer.classList.add('hidden');
      return;
    }
    const rectTarget =
      target === 'move' ? (state.steerDir === 'right' ? 'moveRight' : 'moveLeft') : target;
    const rect: ControlLogicalRect | null = this.input.getControlLogicalRect(rectTarget);
    if (!rect) {
      this.mobilePointer.classList.add('hidden');
      return;
    }

    const isWallBtn =
      rectTarget === 'wallLeft' || rectTarget === 'wallRight' || rectTarget === 'wallUp' || rectTarget === 'dropWall';
    // 墙头四向键把指尖锚在按钮右下边缘，既明确指向当前按键又不遮住按钮正中的箭头文字
    const cx = rect.x + rect.width * (isWallBtn ? 0.72 : 0.5);
    const cy = rect.y + rect.height * (isWallBtn ? 0.76 : 0.5);
    this.mobilePointer.style.left = `${cx}px`;
    this.mobilePointer.style.top = `${cy}px`;
    this.mobilePointer.classList.remove('hidden', 'mode-tap', 'mode-swipe-left', 'mode-swipe-right');
    this.mobilePointer.classList.add('mode-tap');
    this.mobileSwipeTrack.classList.add('hidden');
  }

  private renderPcKeyDeck(state: GuidePromptState): void {
    const step = state.step;
    if (step === 'wall_beat') { this.pcDeck.classList.add('hidden'); return; }
    this.pcDeck.classList.remove('hidden');

    const leftSub = this.pcKeyA.querySelector<HTMLSpanElement>('[data-role="key-left-sub"]')!;
    const rightSub = this.pcKeyD.querySelector<HTMLSpanElement>('[data-role="key-right-sub"]')!;
    const spaceMain = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-main"]');
    const spaceSub = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-sub"]');
    this.syncDynamicKeyLabels();
    if (spaceMain) spaceMain.textContent = `${this.getBadge('hopTable')} / ${this.getBadge('jumpWall')}`;
    if (spaceSub) spaceSub.textContent = L('跳上围墙', 'Climb Wall');

    let activeKeyEl: HTMLDivElement | null = null;

    if (state.highlightTarget === 'hopTable') {
      this.pcKeyA.classList.add('hidden');
      this.pcKeyD.classList.add('hidden');
      this.pcKeySpace.classList.remove('hidden', 'is-key-muted');
      this.pcKeySpace.classList.add('is-key-hot');
      if (spaceMain) spaceMain.textContent = this.getBadge('hopTable');
      if (spaceSub) spaceSub.innerHTML = hudIconHtml('fish', 'keycap-ico');
      activeKeyEl = this.pcKeySpace;
    } else if (state.highlightTarget === 'jumpWall') {
      this.pcKeyA.classList.add('hidden');
      this.pcKeyD.classList.add('hidden');
      this.pcKeySpace.classList.remove('hidden', 'is-key-muted');
      this.pcKeySpace.classList.add('is-key-hot');
      if (spaceMain) spaceMain.textContent = this.getBadge('jumpWall');
      if (spaceSub) spaceSub.textContent = L('跳上围墙', 'Climb Wall');
      activeKeyEl = this.pcKeySpace;
    } else {
      this.pcKeySpace.classList.add('hidden');
      this.pcKeyA.classList.remove('hidden');
      this.pcKeyD.classList.remove('hidden');
      leftSub.innerHTML = guideChevronSvg('left', '#a45227', 'keycap-chev');
      rightSub.innerHTML = guideChevronSvg('right', '#a45227', 'keycap-chev');
      const hotLeft = state.steerDir !== 'right';
      this.pcKeyA.classList.toggle('is-key-hot', hotLeft);
      this.pcKeyA.classList.toggle('is-key-muted', !hotLeft);
      this.pcKeyD.classList.toggle('is-key-hot', !hotLeft);
      this.pcKeyD.classList.toggle('is-key-muted', hotLeft);
      activeKeyEl = hotLeft ? this.pcKeyA : this.pcKeyD;
    }

    if (activeKeyEl) {
      this.pcHand.classList.remove('hidden');
      const isArrowDir = state.highlightTarget !== 'hopTable' && state.highlightTarget !== 'jumpWall';
      const targetCenterX = activeKeyEl.offsetLeft + activeKeyEl.offsetWidth * (isArrowDir ? 0.76 : 0.72);
      const targetCenterY = activeKeyEl.offsetTop + activeKeyEl.offsetHeight * 0.72;
      this.pcHand.style.left = `${targetCenterX}px`;
      this.pcHand.style.top = `${targetCenterY}px`;
    } else {
      this.pcHand.classList.add('hidden');
    }
  }

  dispose(): void {
    this.root.remove();
  }
}
