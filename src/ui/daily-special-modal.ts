import { getAllDailyThemes, resolveDailySpecialConfig, type DailySpecialConfig } from '../daily-special';
import { L } from '../i18n';
import { retryBrokenImages } from './asset-preloader';
import {
  DAILY_THEME_ICON_ART,
  HOME_UI_ART,
  RANK_UI_ART,
  VIRAL_UI_ART,
} from './home-art';
import { HUD_ICONS } from './hud-art';
import { subtitleSproutSvg } from './stall-modal';

export interface DailySpecialModalHandlers {
  onStartDaily: (config: DailySpecialConfig) => void;
  onCancel?: () => void;
  onVisibilityChange?: () => void;
}

const WEEKDAY_LABELS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const WEEKDAY_LABELS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const WEEKDAY_SHORT_TAG: Readonly<Record<number, { zh: string; en: string }>> = {
  1: { zh: '金鱼', en: 'Gold' },
  2: { zh: '大胃', en: 'Belly' },
  3: { zh: '薄荷', en: 'Mint' },
  4: { zh: '果蔬', en: 'Fruit' },
  5: { zh: '总管', en: 'Boss' },
  6: { zh: '夜市', en: 'Night' },
  0: { zh: '电光', en: 'Volt' },
};

/**
 * 「📅 今日菜市场特供（Daily Seed）」3D 主题看板弹窗：
 * 翠绿奶油满宽棚 + 双倍金鱼顶饰外框，内置 3D 主题主视觉、彩色 3D 词条胶囊与 7 日 3D 图标印章。
 */
export class DailySpecialOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly handlers: DailySpecialModalHandlers;
  private readonly titleEl: HTMLHeadingElement;
  private readonly datePillEl: HTMLSpanElement;
  private readonly heroImgEl: HTMLImageElement;
  private readonly eyebrowEl: HTMLSpanElement;
  private readonly heroNameEl: HTMLElement;
  private readonly heroDescEl: HTMLParagraphElement;
  private readonly tagsEl: HTMLDivElement;
  private readonly bestRecordEl: HTMLDivElement;
  private readonly weekStripEl: HTMLDivElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;

  private visible = false;
  private dailyBestMap: Readonly<Record<string, number>> = {};
  private endlessBestFish = 0;
  private currentConfig: DailySpecialConfig = resolveDailySpecialConfig();

  constructor(parent: HTMLElement, handlers: DailySpecialModalHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap daily-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card daily-card viral-framed-modal" data-role="daily-card" role="dialog" aria-modal="true" aria-labelledby="daily-modal-title">
        <img class="viral-frame-bg" data-src="${VIRAL_UI_ART.dailyFrame}" alt="" draggable="false" />
        <div class="daily-interior">
          <div class="daily-head">
            <div class="daily-title-row">
              ${subtitleSproutSvg('left')}
              <h2 class="daily-title" id="daily-modal-title" data-role="daily-title">肉鸽无限 · 今日特供</h2>
              ${subtitleSproutSvg('right')}
            </div>
            <div class="daily-head-right">
              <span class="daily-date-pill" data-role="daily-date-pill"></span>
              <button type="button" class="lv-round-wood-btn daily-close-btn" data-qa="daily-close" aria-label="关闭">
                <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
              </button>
            </div>
          </div>

          <div class="daily-spotlight">
            <div class="daily-hero-stage">
              <img class="daily-hero-ico-img" data-role="daily-hero-img" alt="" draggable="false" />
            </div>
            <div class="daily-hero-copy">
              <div class="daily-eyebrow-row">
                <span class="daily-eyebrow-badge" data-role="daily-eyebrow-tag">今日特供</span>
                <div class="daily-best-pill" data-role="daily-best-pill"></div>
              </div>
              <strong class="daily-hero-name" data-role="daily-hero-name"></strong>
              <p class="daily-hero-desc" data-role="daily-hero-desc"></p>
              <div class="daily-tags-row" data-role="daily-tags"></div>
            </div>
          </div>

          <div class="daily-divider" aria-hidden="true"></div>

          <div class="daily-week-strip" data-role="daily-week-strip"></div>

          <div class="daily-actions">
            <button type="button" class="btn-clay-img btn-clay-green daily-start-btn" data-qa="daily-start-run">
              <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayGreen}" alt="" draggable="false" />
              <span data-role="daily-start-label">开始肉鸽无限</span>
            </button>
          </div>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="daily-card"]')!;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="daily-title"]')!;
    this.datePillEl = this.root.querySelector<HTMLSpanElement>('[data-role="daily-date-pill"]')!;
    this.heroImgEl = this.root.querySelector<HTMLImageElement>('[data-role="daily-hero-img"]')!;
    this.eyebrowEl = this.root.querySelector<HTMLSpanElement>('[data-role="daily-eyebrow-tag"]')!;
    this.heroNameEl = this.root.querySelector<HTMLElement>('[data-role="daily-hero-name"]')!;
    this.heroDescEl = this.root.querySelector<HTMLParagraphElement>('[data-role="daily-hero-desc"]')!;
    this.tagsEl = this.root.querySelector<HTMLDivElement>('[data-role="daily-tags"]')!;
    this.bestRecordEl = this.root.querySelector<HTMLDivElement>('[data-role="daily-best-pill"]')!;
    this.weekStripEl = this.root.querySelector<HTMLDivElement>('[data-role="daily-week-strip"]')!;
    this.playBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="daily-start-run"]')!;
    this.closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="daily-close"]')!;
    this.rendered = false;

    this.closeBtn.addEventListener('click', () => this.cancel());
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.cancel();
    });
    this.playBtn.addEventListener('click', () => {
      const config = this.currentConfig;
      this.close();
      this.handlers.onStartDaily(config);
    });
  }

  private rendered = false;

  isVisible(): boolean {
    return this.visible;
  }

  syncDailyBest(bestMap: Readonly<Record<string, number>>, endlessBestFish?: number): void {
    this.dailyBestMap = { ...bestMap };
    if (typeof endlessBestFish === 'number') {
      this.endlessBestFish = Math.max(0, Math.floor(endlessBestFish));
    }
    if (this.visible) this.renderContent();
  }

  open(bestMap?: Readonly<Record<string, number>>, endlessBestFish?: number): void {
    if (bestMap) this.dailyBestMap = { ...bestMap };
    if (typeof endlessBestFish === 'number') {
      this.endlessBestFish = Math.max(0, Math.floor(endlessBestFish));
    }
    this.currentConfig = resolveDailySpecialConfig();
    this.visible = true;
    this.renderContent();
    this.rendered = true;
    this.root.classList.remove('hidden');
    retryBrokenImages(this.root);
    this.handlers.onVisibilityChange?.();
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    this.handlers.onVisibilityChange?.();
  }

  cancel(): void {
    if (!this.visible) return;
    this.close();
    this.handlers.onCancel?.();
  }

  applyLocale(): void {
    if (!this.visible && !this.rendered) return;
    this.renderContent();
  }

  handleGamepadAction(action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): boolean {
    if (!this.visible) return false;
    if (action === 'back') {
      this.cancel();
      return true;
    }
    if (action === 'confirm') {
      const config = this.currentConfig;
      this.close();
      this.handlers.onStartDaily(config);
      return true;
    }
    return true;
  }

  private renderContent(): void {
    const cfg = this.currentConfig;
    const theme = cfg.theme;
    const weekday = theme.weekday;
    const dayLabel = L(WEEKDAY_LABELS_ZH[weekday] ?? '今日', WEEKDAY_LABELS_EN[weekday] ?? 'Today');
    const shortDate = cfg.dateKey.slice(5).replace('-', '/');

    this.titleEl.textContent = L('肉鸽无限 · 今日特供', 'Endless · Daily Special');
    this.datePillEl.textContent = `${dayLabel} · ${shortDate}`;
    this.heroImgEl.src = DAILY_THEME_ICON_ART[weekday] ?? VIRAL_UI_ART.icoGoldfishBasket;
    this.eyebrowEl.textContent = L('今日特供', "TODAY'S BUFF");
    this.heroNameEl.textContent = L(theme.nameZh, theme.nameEn);
    this.heroDescEl.textContent = L(theme.subtitleZh, theme.subtitleEn);
    this.closeBtn.setAttribute('aria-label', L('关闭', 'Close'));

    const playSpan = this.playBtn.querySelector('[data-role="daily-start-label"]');
    if (playSpan) playSpan.textContent = L('开始肉鸽无限', 'Start Endless Run');

    const tags: Array<{ icon: string; tone: 'gold' | 'coral' | 'sky'; text: string }> = [];
    if (theme.goldenFishBonusChance > 0) {
      tags.push({
        icon: HOME_UI_ART.titleFish,
        tone: 'gold',
        text: L(
          `金鱼 +${Math.round(theme.goldenFishBonusChance * 100)}%`,
          `Gold +${Math.round(theme.goldenFishBonusChance * 100)}%`,
        ),
      });
    }
    if (theme.catnipStartBonusSec > 0) {
      tags.push({
        icon: VIRAL_UI_ART.icoCatnip,
        tone: 'gold',
        text: L(`薄荷 +${theme.catnipStartBonusSec}s`, `Catnip +${theme.catnipStartBonusSec}s`),
      });
    }
    if (theme.twinPatrolAlways) {
      tags.push({
        icon: HUD_ICONS.broom,
        tone: 'coral',
        text: L('双人巡逻', 'Twin Patrol'),
      });
    }
    if (theme.immediateBoss) {
      tags.push({
        icon: HUD_ICONS.anger,
        tone: 'coral',
        text: L('总管速追', 'Boss Chase'),
      });
    }
    if (theme.extraProduceStalls) {
      tags.push({
        icon: VIRAL_UI_ART.icoOrange,
        tone: 'gold',
        text: L('果蔬满街', 'Extra Citrus'),
      });
    }
    if (theme.startingBonusFishSlots > 0) {
      tags.push({
        icon: VIRAL_UI_ART.icoFeastBowl,
        tone: 'gold',
        text: L(`嘴容量 +${theme.startingBonusFishSlots}`, `Mouth +${theme.startingBonusFishSlots}`),
      });
    }
    if (theme.baseSpeedMul !== 1) {
      tags.push({
        icon: HUD_ICONS.bolt,
        tone: 'sky',
        text: L(`移速 ×${theme.baseSpeedMul.toFixed(2)}`, `Speed ×${theme.baseSpeedMul.toFixed(2)}`),
      });
    }
    if (theme.highFreqClothesline && tags.length < 3) {
      tags.push({
        icon: HUD_ICONS.wall,
        tone: 'sky',
        text: L('高频晾衣绳', 'Fast Ropes'),
      });
    }

    this.tagsEl.innerHTML = tags
      .slice(0, 3)
      .map(
        (tag) =>
          `<span class="daily-tag-chip is-${tag.tone}"><img src="${tag.icon}" alt="" draggable="false" /><span>${tag.text}</span></span>`,
      )
      .join('');

    const bestToday = this.dailyBestMap[cfg.dateKey] ?? 0;
    const endlessBest = Math.max(0, this.endlessBestFish);
    let bestHtmlText = L('满 5 鱼三选一秘籍 · 每日 0 点轮换', '5-Fish Card Draft · Daily Reset');
    if (bestToday > 0 && endlessBest > bestToday) {
      bestHtmlText = L(
        `今日最佳 ${bestToday} 条 · 最高 ${endlessBest} 条`,
        `Today ${bestToday} · Best ${endlessBest}`,
      );
    } else if (bestToday > 0) {
      bestHtmlText = L(`今日最高 ${bestToday} 条鱼`, `Today Best: ${bestToday}`);
    } else if (endlessBest > 0) {
      bestHtmlText = L(`满 5 鱼选秘籍 · 最高 ${endlessBest} 条`, `5-Fish Draft · Best ${endlessBest}`);
    }
    this.bestRecordEl.innerHTML = `<img src="${HUD_ICONS.trophy}" alt="" draggable="false" /><span>${bestHtmlText}</span>`;

    const orderedDays = [1, 2, 3, 4, 5, 6, 0];
    const allThemes = getAllDailyThemes();
    this.weekStripEl.innerHTML = orderedDays
      .map((wd) => {
        const item = allThemes.find((t) => t.weekday === wd);
        if (!item) return '';
        const isToday = wd === weekday;
        const iconUrl = DAILY_THEME_ICON_ART[wd] ?? VIRAL_UI_ART.icoGoldfishBasket;
        const shortTag = WEEKDAY_SHORT_TAG[wd] ?? { zh: '特供', en: 'Run' };
        const dayText = isToday
          ? L('今日', 'TODAY')
          : L(WEEKDAY_LABELS_ZH[wd], WEEKDAY_LABELS_EN[wd]);
        return `
          <div class="daily-week-item${isToday ? ' is-today' : ''}" title="${L(item.nameZh, item.nameEn)}：${L(item.subtitleZh, item.subtitleEn)}">
            <span class="daily-week-day">${dayText}</span>
            <img class="daily-week-ico-img" src="${iconUrl}" alt="" draggable="false" />
            <span class="daily-week-name">${L(shortTag.zh, shortTag.en)}</span>
          </div>
        `;
      })
      .join('');
  }
}
