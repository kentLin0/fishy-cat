import { L } from '../i18n';
import type { ControlLogicalRect, GameInput } from '../input/input-layer';
import type { InputPlatform } from '../input/input-platform';
import type { GuidePromptState } from '../types';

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

/**
 * 第一关手把手交互式实操引导视觉层（全层 pointer-events: none，绝不阻挡真实按键/触控）：
 * - 顶部简洁行动口令胶囊（带 1~4 步圆点进度）；
 * - 移动端：精准读取真实虚拟摇杆/按钮在 #ui-stage 逻辑坐标中的位置，把伸出食指的小手直接指上去做点击或滑动示意；
 * - PC 端：在画面下方展示高对比度立体机械键帽（A / D / Space），当前要按的键强烈发光 + 卡通小手直接指在键帽上点击。
 */
export class GuideOverlay {
  readonly root: HTMLDivElement;

  private readonly platform: InputPlatform;
  private readonly input: GameInput;

  private readonly banner: HTMLDivElement;
  private readonly stepBadge: HTMLSpanElement;
  private readonly bannerText: HTMLSpanElement;
  private readonly stepDots: HTMLSpanElement[];

  private readonly mobilePointer: HTMLDivElement;
  private readonly mobileSwipeTrack: HTMLDivElement;

  private readonly pcDeck: HTMLDivElement;
  private readonly pcKeyA: HTMLDivElement;
  private readonly pcKeyD: HTMLDivElement;
  private readonly pcKeySpace: HTMLDivElement;
  private readonly pcHand: HTMLDivElement;

  private lastState: GuidePromptState = {
    active: false,
    step: 'none',
    stepIndex: 0,
    totalSteps: 4,
    steerDir: null,
    slowMo: false,
    message: '',
    highlightTarget: null,
  };
  private lastStepKey = '';

  constructor(parent: HTMLElement, platform: InputPlatform, input: GameInput) {
    this.platform = platform;
    this.input = input;

    this.root = document.createElement('div');
    this.root.className = 'live-guide-layer hidden';
    this.root.setAttribute('aria-live', 'polite');
    this.root.innerHTML = `
      <div class="guide-banner" data-role="guide-banner">
        <div class="guide-banner-top">
          <span class="guide-step-pill" data-role="guide-step-pill">新手实操 1/4</span>
          <div class="guide-dots" aria-hidden="true">
            <span class="guide-dot" data-idx="1"></span>
            <span class="guide-dot" data-idx="2"></span>
            <span class="guide-dot" data-idx="3"></span>
            <span class="guide-dot" data-idx="4"></span>
          </div>
        </div>
        <span class="guide-banner-text" data-role="guide-banner-text"></span>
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
          <span class="keycap-main">A</span>
          <span class="keycap-sub" data-role="key-left-sub">← 向左</span>
        </div>
        <div class="guide-pc-keycap keycap-space hidden" data-key="space">
          <span class="keycap-main" data-role="key-space-main">Space 空格</span>
          <span class="keycap-sub" data-role="key-space-sub">或 W / ↑ 跳上白墙</span>
        </div>
        <div class="guide-pc-keycap" data-key="right">
          <span class="keycap-main">D</span>
          <span class="keycap-sub" data-role="key-right-sub">向右 →</span>
        </div>
        <div class="guide-pc-hand hidden" data-role="guide-pc-hand">
          <div class="guide-tap-ripple"></div>
          <div class="guide-hand-mover">${HAND_POINTER_SVG}</div>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.banner = this.root.querySelector<HTMLDivElement>('[data-role="guide-banner"]')!;
    this.stepBadge = this.root.querySelector<HTMLSpanElement>('[data-role="guide-step-pill"]')!;
    this.bannerText = this.root.querySelector<HTMLSpanElement>('[data-role="guide-banner-text"]')!;
    this.stepDots = Array.from(this.root.querySelectorAll<HTMLSpanElement>('.guide-dot'));

    this.mobilePointer = this.root.querySelector<HTMLDivElement>('[data-role="guide-mobile-pointer"]')!;
    this.mobileSwipeTrack = this.root.querySelector<HTMLDivElement>('[data-role="guide-swipe-track"]')!;

    this.pcDeck = this.root.querySelector<HTMLDivElement>('[data-role="guide-pc-deck"]')!;
    this.pcKeyA = this.root.querySelector<HTMLDivElement>('[data-key="left"]')!;
    this.pcKeyD = this.root.querySelector<HTMLDivElement>('[data-key="right"]')!;
    this.pcKeySpace = this.root.querySelector<HTMLDivElement>('[data-key="space"]')!;
    this.pcHand = this.root.querySelector<HTMLDivElement>('[data-role="guide-pc-hand"]')!;
  }

  setBannerTop(topLogicPx: number): void {
    this.banner.style.top = `${Math.max(120, Math.round(topLogicPx))}px`;
  }

  update(state: GuidePromptState): void {
    this.lastState = { ...state };
    if (!state.active || state.step === 'none') {
      this.root.classList.add('hidden');
      this.mobilePointer.classList.add('hidden');
      this.pcDeck.classList.add('hidden');
      this.lastStepKey = '';
      return;
    }

    this.root.classList.remove('hidden');
    this.stepBadge.textContent = L(
      `新手实操 ${state.stepIndex}/${state.totalSteps}`,
      `Tutorial ${state.stepIndex}/${state.totalSteps}`,
    );
    this.bannerText.textContent = this.formatPlatformMessage(state);
    this.banner.classList.toggle('is-slowmo', state.slowMo);

    for (let i = 0; i < this.stepDots.length; i++) {
      const idx = i + 1;
      this.stepDots[i].classList.toggle('is-active', idx === state.stepIndex);
      this.stepDots[i].classList.toggle('is-done', idx < state.stepIndex);
    }

    const stepKey = `${state.step}|${state.steerDir ?? ''}|${state.highlightTarget ?? ''}`;
    if (stepKey !== this.lastStepKey) {
      this.lastStepKey = stepKey;
      this.banner.classList.remove('is-pop');
      void this.banner.offsetWidth;
      this.banner.classList.add('is-pop');
    }

    if (this.platform === 'mobile') {
      this.pcDeck.classList.add('hidden');
      this.renderMobileHand(state);
    } else {
      this.mobilePointer.classList.add('hidden');
      this.renderPcKeyDeck(state);
    }
  }

  /** 语言切换后立即刷新当前实操引导文案与键帽提示 */
  applyLocale(): void {
    const spaceMain = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-main"]');
    const spaceSub = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-sub"]');
    if (spaceMain) spaceMain.textContent = L('Space 空格', 'Space');
    if (spaceSub) spaceSub.textContent = L('或 W / ↑ 跳上白墙', 'or W / ↑ Hop onto wall');
    if (this.lastState.active) {
      this.update(this.lastState);
    }
  }

  /** 视口或按钮排版刷新时，重新把手指精确对齐到虚拟按钮/键帽 */
  refreshLayout(): void {
    if (!this.lastState.active) return;
    if (this.platform === 'mobile') {
      this.renderMobileHand(this.lastState);
    } else {
      this.renderPcKeyDeck(this.lastState);
    }
  }

  private formatPlatformMessage(state: GuidePromptState): string {
    if (this.platform === 'mobile') {
      if (state.step === 'steer_to_fish') {
        return state.steerDir === 'right'
          ? L('向右滑动左下摇杆，靠近金圈鱼摊偷鱼！', 'Drag stick RIGHT toward the gold-ring fish stall!')
          : L('向左滑动左下摇杆，靠近金圈鱼摊偷鱼！', 'Drag stick LEFT toward the gold-ring fish stall!');
      }
      if (state.step === 'jump_wall') {
        return L(
          '商贩追来啦！点击高亮【跳墙】上白墙防盗网！',
          'Vendor chasing! Tap [Wall] to leap onto the white wall!',
        );
      }
      if (state.step === 'wall_left') {
        return L(
          '点击高亮【左摆】，开始防盗网蛇行加速！',
          'Tap [Left] to start weaving along the wall bars!',
        );
      }
      if (state.step === 'wall_right') {
        return L(
          '马上点击高亮【右摆】，左右交替加速！',
          'Now tap [Right]! Alternate Left & Right to speed up!',
        );
      }
      if (state.step === 'wall_sprint') {
        return L(
          '太棒了！快速左右交替点击，甩开商贩吃鱼过关！',
          'Nice! Keep alternating Left / Right to go lightning & escape!',
        );
      }
      return state.message;
    }

    if (state.step === 'steer_to_fish') {
      return state.steerDir === 'right'
        ? L('按住【D】键向右靠拢，跳上金圈鱼摊偷鱼！', 'Hold [D] to steer RIGHT into the gold-ring fish stall!')
        : L('按住【A】键向左靠拢，跳上金圈鱼摊偷鱼！', 'Hold [A] to steer LEFT into the gold-ring fish stall!');
    }
    if (state.step === 'jump_wall') {
      return L(
        '商贩追来啦！按【Space 空格】跃上白墙防盗网！',
        'Vendor chasing! Press [Space] to leap onto the white wall!',
      );
    }
    if (state.step === 'wall_left') {
      return L(
        '按【A】键左摆，开始防盗网蛇行加速！',
        'Press [A] to weave left along the wall bars!',
      );
    }
    if (state.step === 'wall_right') {
      return L(
        '马上按【D】键右摆，左右交替加速！',
        'Now press [D]! Alternate A & D to build speed!',
      );
    }
    if (state.step === 'wall_sprint') {
      return L(
        '太棒了！快速交替按【A / D】，变闪电甩掉商贩过关！',
        'Awesome! Alternate [A / D] rapidly to go lightning & escape!',
      );
    }
    return state.message;
  }

  private renderMobileHand(state: GuidePromptState): void {
    const target = state.highlightTarget;
    if (!target) {
      this.mobilePointer.classList.add('hidden');
      return;
    }
    const rect: ControlLogicalRect | null = this.input.getControlLogicalRect(target);
    if (!rect) {
      this.mobilePointer.classList.add('hidden');
      return;
    }

    const cx = rect.x + rect.width * 0.5;
    const cy = rect.y + rect.height * 0.5;
    this.mobilePointer.style.left = `${cx}px`;
    this.mobilePointer.style.top = `${cy}px`;
    this.mobilePointer.classList.remove('hidden', 'mode-tap', 'mode-swipe-left', 'mode-swipe-right');

    if (target === 'move') {
      const dir = state.steerDir === 'right' ? 'right' : 'left';
      this.mobilePointer.classList.add(dir === 'left' ? 'mode-swipe-left' : 'mode-swipe-right');
      this.mobileSwipeTrack.classList.remove('hidden', 'dir-left', 'dir-right');
      this.mobileSwipeTrack.classList.add(dir === 'left' ? 'dir-left' : 'dir-right');
    } else {
      this.mobilePointer.classList.add('mode-tap');
      this.mobileSwipeTrack.classList.add('hidden');
    }
  }

  private renderPcKeyDeck(state: GuidePromptState): void {
    const step = state.step;
    this.pcDeck.classList.remove('hidden');

    const leftSub = this.pcKeyA.querySelector<HTMLSpanElement>('[data-role="key-left-sub"]')!;
    const rightSub = this.pcKeyD.querySelector<HTMLSpanElement>('[data-role="key-right-sub"]')!;
    const spaceMain = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-main"]');
    const spaceSub = this.pcKeySpace.querySelector<HTMLSpanElement>('[data-role="key-space-sub"]');
    if (spaceMain) spaceMain.textContent = L('Space 空格', 'Space');
    if (spaceSub) spaceSub.textContent = L('或 W / ↑ 跳上白墙', 'or W / ↑ Hop onto wall');

    let activeKeyEl: HTMLDivElement | null = null;

    if (step === 'jump_wall') {
      this.pcKeyA.classList.add('hidden');
      this.pcKeyD.classList.add('hidden');
      this.pcKeySpace.classList.remove('hidden');
      this.pcKeySpace.classList.add('is-key-hot');
      this.pcKeyA.classList.remove('is-key-hot', 'is-key-muted');
      this.pcKeyD.classList.remove('is-key-hot', 'is-key-muted');
      activeKeyEl = this.pcKeySpace;
    } else {
      this.pcKeySpace.classList.add('hidden');
      this.pcKeySpace.classList.remove('is-key-hot');
      this.pcKeyA.classList.remove('hidden');
      this.pcKeyD.classList.remove('hidden');

      if (step === 'steer_to_fish') {
        leftSub.textContent = L('← 向左靠拢', '← Steer Left');
        rightSub.textContent = L('向右靠拢 →', 'Steer Right →');
        const hotLeft = state.steerDir !== 'right';
        this.pcKeyA.classList.toggle('is-key-hot', hotLeft);
        this.pcKeyA.classList.toggle('is-key-muted', !hotLeft);
        this.pcKeyD.classList.toggle('is-key-hot', !hotLeft);
        this.pcKeyD.classList.toggle('is-key-muted', hotLeft);
        activeKeyEl = hotLeft ? this.pcKeyA : this.pcKeyD;
      } else {
        leftSub.textContent = L('← 左摆加速', '← Weave Left');
        rightSub.textContent = L('右摆加速 →', 'Weave Right →');
        const hotLeft = state.highlightTarget === 'wallLeft';
        const hotRight = state.highlightTarget === 'wallRight';
        this.pcKeyA.classList.toggle('is-key-hot', hotLeft);
        this.pcKeyA.classList.toggle('is-key-muted', !hotLeft);
        this.pcKeyD.classList.toggle('is-key-hot', hotRight);
        this.pcKeyD.classList.toggle('is-key-muted', !hotRight);
        activeKeyEl = hotLeft ? this.pcKeyA : hotRight ? this.pcKeyD : null;
      }
    }

    if (activeKeyEl) {
      this.pcHand.classList.remove('hidden');
      const targetCenterX = activeKeyEl.offsetLeft + activeKeyEl.offsetWidth * 0.5;
      const targetCenterY = activeKeyEl.offsetTop + activeKeyEl.offsetHeight * 0.62;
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
