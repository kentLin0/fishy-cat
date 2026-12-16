import chalkYuziUrl from '../assets/textures/chalk-murals/chalk-yuzi.webp';
import chalkLiziUrl from '../assets/textures/chalk-murals/chalk-lizi.webp';
import chalkFantuanUrl from '../assets/textures/chalk-murals/chalk-fantuan.webp';
import chalkYuyuanUrl from '../assets/textures/chalk-murals/chalk-yuyuan.webp';
import chalkYunduoUrl from '../assets/textures/chalk-murals/chalk-yunduo.webp';
import chalkFamilyUrl from '../assets/textures/chalk-murals/chalk-family.webp';
import { L } from '../i18n';
import { retryBrokenImages } from './asset-preloader';
import { HOME_UI_ART, RANK_UI_ART, VIRAL_UI_ART } from './home-art';
import { subtitleSproutSvg } from './stall-modal';

export interface FamilyMemoryEntry {
  readonly step: number;
  readonly artUrl: string;
  readonly titleZh: string;
  readonly titleEn: string;
  readonly storyZh: string;
  readonly storyEn: string;
  readonly toastZh: string;
  readonly toastEn: string;
}

export const TOTAL_FAMILY_MEMORIES = 10;

export const FAMILY_MEMORIES: readonly FamilyMemoryEntry[] = [
  {
    step: 1,
    artUrl: chalkYuziUrl,
    titleZh: '第一口鲜鱼',
    titleEn: 'First Bite of Fish',
    storyZh: '第 1 条鲜鱼叼回家！空荡荡的搪瓷盆终于有腥香味了，小猫崽围上来舔得滋滋响。',
    storyEn: 'First fresh fish carried home! Kittens crowded round the enameled bowl.',
    toastZh: '小猫崽吃上了第一口鲜鱼（全家福拼图 1/10）',
    toastEn: 'Kittens ate their first fresh fish! (Memory 1/10)',
  },
  {
    step: 2,
    artUrl: chalkLiziUrl,
    titleZh: '修好旧毛毯',
    titleEn: 'Warm Blanket',
    storyZh: '用第二天的鱼香换了半块晒暖的旧绒毯，晚风再也吹不冷窝里的软肚子啦。',
    storyEn: 'Tucked the snuggly fleece blanket tight against the evening breeze.',
    toastZh: '猫窝铺上了晒暖的新毛毯！（全家福 2/10）',
    toastEn: 'A sun-warmed blanket lines the nest! (2/10)',
  },
  {
    step: 3,
    artUrl: chalkFantuanUrl,
    titleZh: '奶猫翻肚皮',
    titleEn: 'Belly Nap',
    storyZh: '连着三日满载而归，小三花终于翻着圆滚滚的肚皮在门口晒起了太阳。',
    storyEn: 'Round bellies turned up in the courtyard sun after three lucky hauls.',
    toastZh: '猫崽吃饱后翻起了小肚皮！（全家福 3/10）',
    toastEn: 'Kittens napping belly-up in the sun! (3/10)',
  },
  {
    step: 4,
    artUrl: chalkYuyuanUrl,
    titleZh: '挑剔小舌头',
    titleEn: 'Golden Carp',
    storyZh: '家里的挑食怪闻到双倍大金鱼就不肯睡觉了，催着你明早早点蹲菜市场。',
    storyEn: 'Everyone stays up waiting when a Golden Carp scents the doorstep.',
    toastZh: '全窝都在等大金鱼开饭！（全家福 4/10）',
    toastEn: 'The whole litter waits for Golden Carp! (4/10)',
  },
  {
    step: 5,
    artUrl: chalkYunduoUrl,
    titleZh: '半夜磨爪板',
    titleEn: 'Scratch Post',
    storyZh: '小家伙们开始学着你上墙扑鱼的架势，每天晚上在麻绳柱子上叮当练抓功。',
    storyEn: 'Little paws practice wall hops on the twine post after dinner.',
    toastZh: '小猫崽学会你的上墙小动作啦！（全家福 5/10）',
    toastEn: 'Kittens copy your wall-hop moves! (5/10)',
  },
  {
    step: 6,
    artUrl: chalkYuziUrl,
    titleZh: '巷口小纸灯',
    titleEn: 'Alley Lantern',
    storyZh: '屋檐下多挂了一盏橙色小灯，不管甩掉多猛的追兵，回家永远看得见亮。',
    storyEn: 'An orange paper lantern greets you home after outrunning the chase.',
    toastZh: '屋檐下为你点亮回家的灯！（全家福 6/10）',
    toastEn: 'A warm porch lantern lights your way! (6/10)',
  },
  {
    step: 7,
    artUrl: chalkLiziUrl,
    titleZh: '鱼刺风铃响',
    titleEn: 'Wind Chime',
    storyZh: '吃剩的鱼干穿成叮当风铃挂在门框边，每一次翻墙回来都会响起欢迎声。',
    storyEn: 'Dried fishbones sing in the breeze every time you leap down home.',
    toastZh: '风铃又在等你安全回家了！（全家福 7/10）',
    toastEn: 'The wind chime rings for your safe return! (7/10)',
  },
  {
    step: 8,
    artUrl: chalkFantuanUrl,
    titleZh: '邻街小团宠',
    titleEn: 'Street Darlings',
    storyZh: '胖乎乎的幼崽把邻居阿姨都萌化了，虽然鱼摊还得盯紧，但眼里少了些狠劲。',
    storyEn: 'Chubby kittens melted even the sternest aunties down the lane.',
    toastZh: '家里养得胖嘟嘟啦！（全家福 8/10）',
    toastEn: 'Kittens are growing plump and strong! (8/10)',
  },
  {
    step: 9,
    artUrl: chalkYuyuanUrl,
    titleZh: '囤满干鱼筐',
    titleEn: 'Full Pantry',
    storyZh: '储藏角里攒下了整整一筐鱼干，离彻底不用再提心吊胆偷跑只差最后一步！',
    storyEn: 'The pantry basket overflows—only the Fish Market Boss stands in the way!',
    toastZh: '储藏室囤满过冬鱼干啦！（全家福 9/10）',
    toastEn: 'The fish pantry is nearly overflowing! (9/10)',
  },
  {
    step: 10,
    artUrl: chalkFamilyUrl,
    titleZh: '暖光全家福',
    titleEn: 'Family Portrait',
    storyZh: '总管再也拦不住满载而归的英雄橘猫！阳光里一大家子挤在鱼筐旁笑眯了眼。',
    storyEn: 'The Boss defeated! Together around a mountain of fresh fish in warm sunlight.',
    toastZh: '十格拼图全亮！暖光全家福达成！（10/10）',
    toastEn: 'All 10 memories lit! Family Portrait complete! (10/10)',
  },
];

export interface FamilyNestHandlers {
  onVisibilityChange?: () => void;
}

/**
 * 偷鱼养家温情主线 UI 组件包：
 * 1. 首页/选关角落轻量「暖光猫窝 X/10」进度小窗
 * 2. 局内 1.6 秒喂鱼反馈浮层（不遮视线，尊重 zeroHud）
 * 3. 全景 10 格暖光全家福回忆录拍立得相册弹窗（九宫格拉高无溢出，3D 暖橙遮阳棚一体外框）
 */
export class FamilyNestController {
  readonly cornerBtn: HTMLButtonElement;
  readonly inRunBanner: HTMLDivElement;
  readonly modalRoot: HTMLDivElement;
  readonly modalCard: HTMLDivElement;

  private readonly handlers: FamilyNestHandlers;
  private readonly cornerTextEl: HTMLSpanElement;
  private readonly cornerBarEl: HTMLSpanElement;
  private readonly inRunTitleEl: HTMLSpanElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly subEl: HTMLElement;
  private readonly modalFillEl: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly gridEl: HTMLDivElement;
  private readonly cardEls: HTMLDivElement[] = [];

  private unlockedCount = 0;
  private visible = false;
  private bannerTimer: number | null = null;
  private zeroHud = false;

  constructor(
    rootOverlayParent: HTMLElement,
    cornerParent: HTMLElement,
    hudParent: HTMLElement,
    handlers: FamilyNestHandlers = {},
  ) {
    this.handlers = handlers;

    // 1. 首页/选关角落暖光猫窝小窗
    this.cornerBtn = document.createElement('button');
    this.cornerBtn.type = 'button';
    this.cornerBtn.className = 'family-nest-corner-btn';
    this.cornerBtn.setAttribute('data-qa', 'family-nest-open');
    this.cornerBtn.innerHTML = `
      <img class="family-nest-ico" src="${HOME_UI_ART.fishBadge}" alt="" draggable="false" />
      <span class="family-nest-copy">
        <strong data-role="family-corner-label">暖光猫窝</strong>
        <span data-role="family-corner-text">全家福 0/10</span>
      </span>
      <span class="family-nest-mini-bar" aria-hidden="true"><i data-role="family-corner-fill"></i></span>
    `;
    cornerParent.append(this.cornerBtn);
    this.cornerTextEl = this.cornerBtn.querySelector<HTMLSpanElement>('[data-role="family-corner-text"]')!;
    this.cornerBarEl = this.cornerBtn.querySelector<HTMLSpanElement>('[data-role="family-corner-fill"]')!;

    // 2. 局内 1.6s 喂鱼轻反馈浮层
    this.inRunBanner = document.createElement('div');
    this.inRunBanner.className = 'family-inrun-toast hidden';
    this.inRunBanner.setAttribute('data-role', 'family-inrun-toast');
    this.inRunBanner.innerHTML = `
      <img class="family-inrun-ico-img" src="${HOME_UI_ART.fishBadge}" alt="" draggable="false" />
      <span class="family-inrun-text" data-role="family-inrun-text"></span>
    `;
    hudParent.append(this.inRunBanner);
    this.inRunTitleEl = this.inRunBanner.querySelector<HTMLSpanElement>('[data-role="family-inrun-text"]')!;

    // 3. 10 格温情全家福拍立得相册弹窗（3D 满宽暖橙遮阳棚 + 小灯珠 + 抱鱼橘猫一体外框）
    this.modalRoot = document.createElement('div');
    this.modalRoot.className = 'modal-wrap family-modal-wrap hidden';
    this.modalRoot.innerHTML = `
      <div class="modal-card family-card viral-framed-modal" data-role="family-card" role="dialog" aria-modal="true" aria-labelledby="family-modal-title">
        <img class="viral-frame-bg" data-src="${VIRAL_UI_ART.nestFrame}" alt="" draggable="false" />
        <div class="family-interior">
          <div class="family-head">
            <div class="family-title-row">
              ${subtitleSproutSvg('left')}
              <h2 class="family-title" id="family-modal-title" data-role="family-title">暖光猫窝</h2>
              ${subtitleSproutSvg('right')}
            </div>
            <div class="family-head-right">
              <div class="family-progress-pill">
                <img class="pill-fish-ico" data-src="${HOME_UI_ART.fishBadge}" alt="" draggable="false" />
                <span class="nest-bar-track" aria-hidden="true"><i data-role="family-modal-fill"></i></span>
                <b data-role="family-sub">0 / 10</b>
              </div>
              <button type="button" class="lv-round-wood-btn family-close-btn" data-qa="family-close" aria-label="关闭">
                <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
              </button>
            </div>
          </div>
          <div class="family-grid" data-role="family-grid"></div>
        </div>
      </div>
    `;
    rootOverlayParent.append(this.modalRoot);

    this.modalCard = this.modalRoot.querySelector<HTMLDivElement>('[data-role="family-card"]')!;
    this.titleEl = this.modalRoot.querySelector<HTMLHeadingElement>('[data-role="family-title"]')!;
    this.subEl = this.modalRoot.querySelector<HTMLElement>('[data-role="family-sub"]')!;
    this.modalFillEl = this.modalRoot.querySelector<HTMLElement>('[data-role="family-modal-fill"]')!;
    this.closeBtn = this.modalRoot.querySelector<HTMLButtonElement>('[data-qa="family-close"]')!;
    this.gridEl = this.modalRoot.querySelector<HTMLDivElement>('[data-role="family-grid"]')!;

    for (const mem of FAMILY_MEMORIES) {
      const cell = document.createElement('div');
      cell.className = 'family-mem-cell is-locked';
      cell.dataset.step = String(mem.step);
      cell.innerHTML = `
        <div class="family-mem-art-wrap">
          <img class="family-mem-art" data-src="${mem.artUrl}" alt="" draggable="false" />
          <img class="family-mem-cleared-ico" data-src="${HOME_UI_ART.badgeCleared}" alt="" draggable="false" />
          <img class="family-mem-lock-ico" data-src="${HOME_UI_ART.badgeLock}" alt="" draggable="false" />
        </div>
        <strong class="family-mem-name" data-role="mem-name"></strong>
      `;
      this.gridEl.append(cell);
      this.cardEls.push(cell);
    }

    this.cornerBtn.addEventListener('click', () => {
      this.cornerBtn.blur();
      this.open();
    });
    this.closeBtn.addEventListener('click', () => {
      this.closeBtn.blur();
      this.close();
    });
    this.modalRoot.addEventListener('click', (event) => {
      if (event.target === this.modalRoot) this.close();
    });

    this.syncCount(0);
    this.applyLocale();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setZeroHud(zeroHud: boolean): void {
    this.zeroHud = zeroHud;
    if (zeroHud) {
      this.inRunBanner.classList.add('hidden');
    }
  }

  setCornerVisible(visible: boolean): void {
    this.cornerBtn.classList.toggle('hidden', !visible);
  }

  syncCount(count: number): void {
    this.unlockedCount = Math.max(0, Math.min(TOTAL_FAMILY_MEMORIES, Math.floor(count)));
    this.updateCornerWidget();
    this.renderCells();
  }

  showDeliveryMemoryToast(step: number): void {
    if (this.zeroHud) return;
    const clampedStep = Math.max(1, Math.min(TOTAL_FAMILY_MEMORIES, Math.floor(step)));
    const entry = FAMILY_MEMORIES[clampedStep - 1];
    if (!entry) return;
    this.inRunTitleEl.textContent = L(entry.toastZh, entry.toastEn);
    retryBrokenImages(this.inRunBanner);
    this.inRunBanner.classList.remove('hidden', 'is-leaving');
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => {
      this.inRunBanner.classList.add('is-leaving');
      window.setTimeout(() => {
        this.inRunBanner.classList.add('hidden');
        this.inRunBanner.classList.remove('is-leaving');
      }, 240);
    }, 1600);
  }

  hideDeliveryMemoryToast(): void {
    if (this.bannerTimer !== null) {
      window.clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.inRunBanner.classList.add('hidden');
    this.inRunBanner.classList.remove('is-leaving');
  }

  open(): void {
    this.visible = true;
    this.applyLocale();
    this.renderCells();
    this.modalRoot.classList.remove('hidden');
    retryBrokenImages(this.modalRoot);
    this.handlers.onVisibilityChange?.();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.modalRoot.classList.add('hidden');
    this.handlers.onVisibilityChange?.();
  }

  applyLocale(): void {
    const cornerLabel = this.cornerBtn.querySelector<HTMLElement>('[data-role="family-corner-label"]');
    if (cornerLabel) cornerLabel.textContent = L('暖光猫窝', 'Home Nest');
    this.updateCornerWidget();
    this.titleEl.textContent = L('暖光猫窝', 'Home Nest');
    this.closeBtn.setAttribute('aria-label', L('关闭', 'Close'));
    this.renderCells();
  }

  handleGamepadAction(action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): boolean {
    if (!this.visible) return false;
    if (action === 'back' || action === 'confirm') {
      this.close();
      return true;
    }
    return true;
  }

  private updateCornerWidget(): void {
    this.cornerTextEl.textContent = L(
      `全家福 ${this.unlockedCount}/${TOTAL_FAMILY_MEMORIES}`,
      `Album ${this.unlockedCount}/${TOTAL_FAMILY_MEMORIES}`,
    );
    const pct = Math.round((this.unlockedCount / TOTAL_FAMILY_MEMORIES) * 100);
    this.cornerBarEl.style.width = `${pct}%`;
  }

  private renderCells(): void {
    this.subEl.textContent = `${this.unlockedCount} / ${TOTAL_FAMILY_MEMORIES}`;
    const pct = Math.max(4, Math.round((this.unlockedCount / TOTAL_FAMILY_MEMORIES) * 100));
    this.modalFillEl.style.width = `${this.unlockedCount > 0 ? pct : 0}%`;

    this.cardEls.forEach((cell, idx) => {
      const mem = FAMILY_MEMORIES[idx];
      const unlocked = mem.step <= this.unlockedCount;
      cell.classList.toggle('is-unlocked', unlocked);
      cell.classList.toggle('is-locked', !unlocked);
      const nameEl = cell.querySelector<HTMLElement>('[data-role="mem-name"]');
      if (nameEl) {
        nameEl.textContent = unlocked
          ? L(mem.titleZh, mem.titleEn)
          : mem.step === TOTAL_FAMILY_MEMORIES
            ? L('暖光全家福', 'Portrait')
            : L(`第 ${mem.step} 关`, `Stage ${mem.step}`);
      }
      cell.title = unlocked
        ? L(`${mem.titleZh}：${mem.storyZh}`, `${mem.titleEn}: ${mem.storyEn}`)
        : L(
            mem.step === 1 ? '第 1 关成功送回第 1 条鲜鱼点亮' : `通关第 ${mem.step} 关即可点亮回忆`,
            mem.step === 1 ? 'Deliver your 1st fish in Stage 1 to light up' : `Clear Stage ${mem.step} to unlock`,
          );
    });
  }
}
