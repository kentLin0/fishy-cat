import { getCatDefinition, type CatId } from '../cats';
import { getLocalizedCatCopy, getLocalizedLevelCopy, L } from '../i18n';
import type { GameLeaderboardService, RunLeaderboardEvaluation } from '../leaderboard-service';
import { getLevelConfig } from '../levels';
import type { GameMode } from '../types';
import { retryBrokenImages } from './asset-preloader';
import { CAT_FIGURE_ART, RANK_UI_ART, VIRAL_UI_ART, WANTED_ROOF_PAW_ART } from './home-art';
import { HUD_ICONS } from './hud-art';

const WANTED_PAW_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><ellipse cx="12" cy="15.5" rx="5.2" ry="4.2" fill="#d96b27"/><circle cx="6.2" cy="10.2" r="2.1" fill="#d96b27"/><circle cx="9.8" cy="7.4" r="2.2" fill="#d96b27"/><circle cx="14.2" cy="7.4" r="2.2" fill="#d96b27"/><circle cx="17.8" cy="10.2" r="2.1" fill="#d96b27"/></svg>`;
const UI_FONT = '"Fredoka", "ZCOOL KuaiLe", "PingFang SC", "Microsoft YaHei", sans-serif';
const WANTED_FRAME_BASE_W = 819;
const WANTED_FRAME_BASE_H = 845;
const WANTED_ROOF_PAW_BOX = { x: 444, y: 116, w: 112, h: 136 } as const;

const EMPTY_PAW_TITLES: Readonly<Record<CatId, { zh: string; en: string }>> = {
  yuzi: { zh: '含泪空军胖橘', en: 'Empty-Pawed Orange' },
  lizi: { zh: '含泪空军小暹罗', en: 'Empty-Pawed Siamese' },
  fantuan: { zh: '含泪空军奶牛猫', en: 'Empty-Pawed Tuxedo' },
  yuyuan: { zh: '含泪空军灰团子', en: 'Empty-Pawed Gray Chonker' },
  yunduo: { zh: '含泪空军雪白喵', en: 'Empty-Pawed Snowball' },
};

export interface WantedPosterInput {
  mode: GameMode;
  level: number;
  levelName: string;
  catId: CatId;
  fishEaten: number;
  goldenFishStolen: number;
  fishLostCount: number;
  netCounters: number;
  produceHits?: number;
  catnipKnocks: number;
  outrageCount: number;
  shockedThisRun: boolean;
  bestSingleHaul: number;
  elapsedMs: number;
  cleared: boolean;
  isDailySpecial?: boolean;
  dailyThemeName?: string;
}

export interface WantedTitleBadge {
  titleZh: string;
  titleEn: string;
  stampZh: string;
  stampEn: string;
  accentColor: string;
}

export interface WantedPosterMetaCopy {
  headerTitleZh: string;
  headerTitleEn: string;
  stageSubZh: string;
  stageSubEn: string;
  ribbonZh: string;
  ribbonEn: string;
  stampZh: string;
  stampEn: string;
  suspectZh: string;
  suspectEn: string;
  quotedTitleZh: string;
  quotedTitleEn: string;
  counterVal: string;
  issuerZh: string;
  issuerEn: string;
  dateStr: string;
}

/** 根据当局行为埋点判定幽默风趣的菜市场通缉称号 */
export function computeWantedTitle(input: WantedPosterInput): WantedTitleBadge {
  if (input.netCounters >= 2) {
    return {
      titleZh: '水果摊恐怖分子',
      titleEn: 'Fruit Stall Terrorist',
      stampZh: '果蔬炮王',
      stampEn: 'PRODUCE ACE',
      accentColor: '#d95432',
    };
  }
  if (input.catnipKnocks >= 3) {
    return {
      titleZh: '菜市场泥头猫',
      titleEn: 'Market Catnip Bulldozer',
      stampZh: '横冲直撞',
      stampEn: 'BULLDOZER',
      accentColor: '#2d8b65',
    };
  }
  if (input.shockedThisRun && input.cleared) {
    return {
      titleZh: '带电蹦迪王',
      titleEn: 'High-Voltage Disco King',
      stampZh: '抗电传说',
      stampEn: 'SPARK KING',
      accentColor: '#3773cc',
    };
  }
  if (input.fishLostCount >= 3 || (input.fishEaten === 0 && !input.cleared)) {
    const emptyCopy = EMPTY_PAW_TITLES[input.catId] ?? EMPTY_PAW_TITLES.yuzi;
    return {
      titleZh: emptyCopy.zh,
      titleEn: emptyCopy.en,
      stampZh: '含泪撤退',
      stampEn: 'DRY PAWS',
      accentColor: '#8d5b34',
    };
  }
  if (input.bestSingleHaul >= 3) {
    return {
      titleZh: '十里八乡鱼贩克星',
      titleEn: 'Nine-Alley Fish Bane',
      stampZh: '满载传说',
      stampEn: 'BIG HAUL',
      accentColor: '#c95c1e',
    };
  }
  if (input.goldenFishStolen >= 2) {
    return {
      titleZh: '金鱼大盗头目',
      titleEn: 'Golden Carp Phantom',
      stampZh: '专挑贵的',
      stampEn: 'GOLD THIEF',
      accentColor: '#c88719',
    };
  }
  if (input.outrageCount >= 2) {
    return {
      titleZh: '全街拉警报刺头',
      titleEn: 'Alley Siren Menace',
      stampZh: '民愤拉满',
      stampEn: 'OUTRAGE',
      accentColor: '#b93f32',
    };
  }
  return {
    titleZh: '巷口摸鱼惯犯',
    titleEn: 'Alley Fish Rascal',
    stampZh: '通缉在逃',
    stampEn: 'WANTED',
    accentColor: '#8f4722',
  };
}

/** 按本地时区格式化 YYYY-MM-DD 日期印章，避免 UTC 跨日偏移 */
export function formatLocalDateStamp(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 构建通缉令弹框 DOM 与导出 PNG 1:1 同源文案集合 */
export function formatWantedPosterMetaCopy(
  input: WantedPosterInput,
  date = new Date(),
): WantedPosterMetaCopy {
  const badge = computeWantedTitle(input);
  const catDef = getCatDefinition(input.catId);
  const catCopy = getLocalizedCatCopy(input.catId, catDef);
  const lvCfg = getLevelConfig(input.level);
  const lvCopy = getLocalizedLevelCopy(input.level, lvCfg);
  const dateStr = formatLocalDateStamp(date);
  const produceCount = Math.max(
    0,
    Math.floor(input.produceHits ?? 0),
    Math.floor(input.netCounters ?? 0),
  );
  const knockCount = Math.max(0, Math.floor(input.catnipKnocks ?? 0));

  const stageSubZh = input.isDailySpecial
    ? `肉鸽无限 · ${input.dailyThemeName || '今日特供'}`
    : input.mode === 'endless'
      ? '肉鸽无限模式 · 街头狂飙'
      : `第 ${input.level} 关 · ${lvCopy.name}`;
  const stageSubEn = input.isDailySpecial
    ? `Roguelike Endless · ${input.dailyThemeName || 'Daily Special'}`
    : input.mode === 'endless'
      ? 'Roguelike Endless · Alley Rush'
      : `Stage ${input.level} · ${lvCopy.name}`;

  return {
    headerTitleZh: '菜市场紧急通缉令',
    headerTitleEn: 'Emergency Market Wanted',
    stageSubZh,
    stageSubEn,
    ribbonZh: '紧急通缉',
    ribbonEn: 'WANTED',
    stampZh: badge.stampZh,
    stampEn: badge.stampEn,
    suspectZh: `嫌疑哈基米：${catCopy.name}（${catCopy.breedLabel}）`,
    suspectEn: `Suspect: ${catCopy.name} (${catCopy.breedLabel})`,
    quotedTitleZh: `「${badge.titleZh}」`,
    quotedTitleEn: `"${badge.titleEn}"`,
    counterVal: `${produceCount} / ${knockCount}`,
    issuerZh: `《爱吃鱼的猫》菜市场治安联防办 · ${dateStr}`,
    issuerEn: `Fishy Cat · Market Security Office · ${dateStr}`,
    dateStr,
  };
}

/** 基于游戏内真实排行榜评估结果生成通缉令战绩评价文案（彻底告别硬算假比例） */
export function formatWantedLeaderboardCopy(
  evalResult: RunLeaderboardEvaluation,
  isDailySpecial = false,
  fishEaten?: number,
): { topZh: string; topEn: string; bottomZh: string; bottomEn: string } {
  const boardZh =
    evalResult.tab === 'endless'
      ? '无限偷鱼榜'
      : `第 ${evalResult.level} 关排行榜`;
  const boardEn =
    evalResult.tab === 'endless'
      ? 'Endless Board'
      : `Stage ${evalResult.level} Board`;

  const hasFeedHint = fishEaten !== undefined && fishEaten > 0;
  const feedDays = hasFeedHint ? Math.max(1, Math.ceil(fishEaten / 2)) : 0;

  if (!evalResult.qualified) {
    return {
      topZh: hasFeedHint ? `${boardZh} · 本局未上榜（够奶猫吃 ${feedDays} 天）` : `${boardZh} · 本局未上榜`,
      topEn: hasFeedHint ? `${boardEn} · Unranked (${feedDays}d kitten rations)` : `${boardEn} · Unranked`,
      bottomZh:
        evalResult.tab === 'endless'
          ? '带回至少 1 条鲜鱼即可登上排行榜！'
          : '送够目标鲜鱼过关即可登上排行榜！',
      bottomEn:
        evalResult.tab === 'endless'
          ? 'Bank at least 1 fish to rank!'
          : 'Clear the stage to rank on board!',
    };
  }

  const topZh = hasFeedHint
    ? `${boardZh} · 第 ${evalResult.rank} 名（够奶猫吃 ${feedDays} 天）`
    : `${boardZh} · 第 ${evalResult.rank} 名`;
  const topEn = hasFeedHint
    ? `${boardEn} · Rank #${evalResult.rank} (${feedDays}d kitten rations)`
    : `${boardEn} · Rank #${evalResult.rank}`;

  if (evalResult.rank <= 1) {
    return {
      topZh,
      topEn,
      bottomZh: '荣登榜首 · 超越全街 100% 哈基米！',
      bottomEn: '#1 on Board · Beat 100% of Cats!',
    };
  }
  return {
    topZh,
    topEn,
    bottomZh:
      fishEaten !== undefined
        ? `作案手法超越全街 ${evalResult.beatPct}% 哈基米！`
        : `超越全街 ${evalResult.beatPct}% 哈基米！`,
    bottomEn: `Beat ${evalResult.beatPct}% of Alley Cats!`,
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawContainImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  x: number,
  y: number,
  w: number,
  h: number,
  offsetX = 0,
  offsetY = 0,
): void {
  if (!img || !img.naturalWidth || !img.naturalHeight) return;
  const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const dx = x + (w - dw) / 2 + offsetX;
  const dy = y + (h - dh) / 2 + offsetY;
  ctx.drawImage(img, dx, dy, dw, dh);
}

function fitTextSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startPx: number,
  minPx = 10,
  weight = '900',
): number {
  let px = startPx;
  while (px > minPx) {
    ctx.font = `${weight} ${px}px ${UI_FONT}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    px -= 0.5;
  }
  return px;
}

function drawClayMedalBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  topColor: string,
  bottomColor: string,
  borderColor: string,
  ledgeColor: string,
  ledgeDepth = 4,
): void {
  ctx.fillStyle = ledgeColor;
  drawRoundedRectPath(ctx, x, y + ledgeDepth, w, h, r);
  ctx.fill();

  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, topColor);
  grad.addColorStop(1, bottomColor);
  ctx.fillStyle = grad;
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fill();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 2.5;
  drawRoundedRectPath(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, r - 1));
  ctx.stroke();
}

function drawPawIconCanvas(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale = 1.28): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#d96b27';

  ctx.beginPath();
  ctx.ellipse(0, 3.5, 5.2, 4.2, 0, 0, Math.PI * 2);
  ctx.fill();

  const toes: Array<[number, number, number]> = [
    [-5.8, -1.8, 2.1],
    [-2.2, -4.6, 2.2],
    [2.2, -4.6, 2.2],
    [5.8, -1.8, 2.1],
  ];
  for (const [tx, ty, tr] of toes) {
    ctx.beginPath();
    ctx.arc(tx, ty, tr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
let waxOverlayCanvasCache: Promise<HTMLCanvasElement | null> | null = null;

function loadImgForCanvas(url: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  const hit = imageCache.get(url);
  if (hit) return hit;
  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imageCache.set(url, promise);
  return promise;
}

/** 离屏提取羊皮卷右下角红色猫爪火漆印章，供绘制相框之后叠盖于相片框上方 */
function getWaxSealOverlayCanvas(parchmentUrl: string): Promise<HTMLCanvasElement | null> {
  if (waxOverlayCanvasCache) return waxOverlayCanvasCache;
  waxOverlayCanvasCache = (async () => {
    if (typeof document === 'undefined') return null;
    const img = await loadImgForCanvas(parchmentUrl);
    if (!img || !img.naturalWidth || !img.naturalHeight) return null;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return null;
    octx.drawImage(img, 0, 0);
    const frame = octx.getImageData(0, 0, w, h);
    const data = frame.data;
    const x0 = Math.floor(w * 0.54);
    const x1 = Math.floor(w * 0.92);
    const y0 = Math.floor(h * 0.44);
    const y1 = Math.floor(h * 0.73);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (x < x0 || x > x1 || y < y0 || y > y1) {
          data[idx + 3] = 0;
          continue;
        }
        const r = data[idx];
        const g = data[idx + 1];
        const a = data[idx + 3];
        if (r - g <= 30 || r <= 110 || a <= 40) {
          data[idx + 3] = 0;
        }
      }
    }
    octx.putImageData(frame, 0, 0);
    return off;
  })();
  return waxOverlayCanvasCache;
}

export interface WantedPosterHandlers {
  onVisibilityChange?: () => void;
  onNotice?: (text: string, tone: 'score' | 'warn' | 'boost') => void;
}

/**
 * 《菜市场紧急通缉令》3D 羊皮抓拍海报弹窗：
 * - 深焦糖木瓦斜檐 + 金鱼铜铃 + 扒檐橘猫爪外框；
 * - 左侧 3D 卷边羊皮纸：紧急通缉丝带 + 拍立得抓拍 + 斜盖「民愤拉满」朱砂印章 + 嫌疑哈基米 + 「全街拉警报刺头」称号牌；
 * - 右侧 3D 战绩档案：砖红「菜市场紧急通缉令 · 第 X 关」横幅 + 2×2 四格 3D 软黏土勋章 + 真实排行榜与奶猫口粮评语；
 * - 底部展示官方联防办落款印记，与导出的 PNG (`984×1015`) 文案及布局保持 1:1 高度同源。
 */
export class WantedPosterOverlay {
  readonly root: HTMLDivElement;
  readonly card: HTMLDivElement;

  private readonly leaderboardService: GameLeaderboardService;
  private readonly handlers: WantedPosterHandlers;
  private readonly titleEl: HTMLHeadingElement;
  private readonly stageSubEl: HTMLDivElement;
  private readonly ribbonEl: HTMLDivElement;
  private readonly roofPawImg: HTMLImageElement;
  private readonly catFigureImg: HTMLImageElement;
  private readonly suspectEl: HTMLDivElement;
  private readonly badgeTitleEl: HTMLDivElement;
  private readonly badgeStampEl: HTMLDivElement;
  private readonly statFishValEl: HTMLDivElement;
  private readonly statFishLblEl: HTMLDivElement;
  private readonly statHaulValEl: HTMLDivElement;
  private readonly statHaulLblEl: HTMLDivElement;
  private readonly statCounterValEl: HTMLDivElement;
  private readonly statCounterLblEl: HTMLDivElement;
  private readonly statTimeValEl: HTMLDivElement;
  private readonly statTimeLblEl: HTMLDivElement;
  private readonly hintEl: HTMLDivElement;
  private readonly issuerEl: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly downloadBtn: HTMLButtonElement;
  private readonly downloadTextEl: HTMLSpanElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly closeBottomBtn: HTMLButtonElement;

  private visible = false;
  private lastInput: WantedPosterInput | null = null;
  private lastEval: RunLeaderboardEvaluation | null = null;
  private renderToken = 0;
  private renderTask: Promise<void> = Promise.resolve();

  constructor(
    parent: HTMLElement,
    leaderboardService: GameLeaderboardService,
    handlers: WantedPosterHandlers = {},
  ) {
    this.leaderboardService = leaderboardService;
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.className = 'modal-wrap wanted-modal-wrap hidden';
    this.root.innerHTML = `
      <div class="modal-card wanted-card viral-framed-modal" data-role="wanted-card" role="dialog" aria-modal="true" aria-labelledby="wanted-modal-title">
        <img class="viral-frame-bg" data-src="${VIRAL_UI_ART.wantedFrame}" alt="" draggable="false" />
        <img class="wanted-roof-paw" data-role="wanted-roof-paw" alt="" draggable="false" decoding="async" />
        <button type="button" class="lv-round-wood-btn wanted-close-btn" data-qa="wanted-close" aria-label="关闭">
          <img data-src="${RANK_UI_ART.btnCloseWood}" alt="" draggable="false" />
        </button>
        <div class="wanted-interior">
          <div class="wanted-split">
            <div class="wanted-parchment-poster">
              <img class="parchment-bg" data-src="${VIRAL_UI_ART.wantedParchment}" alt="" draggable="false" />
              <div class="parchment-ribbon-txt" data-role="wanted-ribbon">紧急通缉</div>
              <div class="parchment-photo-slot">
                <img class="parchment-cat-fig" data-role="wanted-cat-fig" alt="" draggable="false" />
                <img class="parchment-loot-fish" data-src="${HUD_ICONS.fish}" alt="" draggable="false" />
              </div>
              <div class="parchment-slant-stamp" data-role="wanted-badge-stamp">民愤拉满</div>
              <div class="parchment-suspect-line" data-role="wanted-suspect">嫌疑哈基米：柚子（元气胖橘）</div>
              <div class="parchment-title-stamp" data-role="wanted-badge-title">「巷口摸鱼惯犯」</div>
            </div>

            <div class="wanted-right">
              <div class="wanted-head-banner">
                <h2 class="wanted-title" id="wanted-modal-title" data-role="wanted-title">菜市场紧急通缉令</h2>
                <div class="wanted-stage-sub" data-role="wanted-stage-sub">第 1 关 · 顺爪摸鱼</div>
              </div>

              <div class="wanted-stats-grid">
                <div class="wanted-mini-medal is-hero">
                  <img data-src="${HUD_ICONS.fish}" alt="" draggable="false" />
                  <div class="wanted-medal-copy">
                    <div class="medal-val" data-role="wanted-stat-fish">0 条</div>
                    <div class="medal-lbl" data-role="wanted-stat-fish-lbl">本局带回鲜鱼</div>
                  </div>
                </div>
                <div class="wanted-mini-medal">
                  <img data-src="${HUD_ICONS.trophy}" alt="" draggable="false" />
                  <div class="wanted-medal-copy">
                    <div class="medal-val" data-role="wanted-stat-haul">0 条</div>
                    <div class="medal-lbl" data-role="wanted-stat-haul-lbl">最高单趟狂偷</div>
                  </div>
                </div>
                <div class="wanted-mini-medal">
                  <img data-src="${VIRAL_UI_ART.icoOrange}" alt="" draggable="false" />
                  <div class="wanted-medal-copy">
                    <div class="medal-val" data-role="wanted-stat-counter">0 / 0</div>
                    <div class="medal-lbl" data-role="wanted-stat-counter-lbl">果蔬反制/撞飞</div>
                  </div>
                </div>
                <div class="wanted-mini-medal">
                  <img data-src="${HUD_ICONS.clock}" alt="" draggable="false" />
                  <div class="wanted-medal-copy">
                    <div class="medal-val" data-role="wanted-stat-time">0.0s</div>
                    <div class="medal-lbl" data-role="wanted-stat-time-lbl">街巷作案耗时</div>
                  </div>
                </div>
              </div>

              <div class="wanted-fun-pill">
                <span class="wanted-paw-svg" aria-hidden="true">${WANTED_PAW_SVG}</span>
                <div class="wanted-fun-txt" data-role="wanted-hint"></div>
              </div>
            </div>
          </div>

          <div class="wanted-issuer-bar" data-role="wanted-issuer">《爱吃鱼的猫》菜市场治安联防办 · 2026-12-15</div>

          <div class="wanted-actions">
            <button type="button" class="btn-clay-img btn-clay-green wanted-save-btn" data-qa="wanted-save">
              <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayGreen}" alt="" draggable="false" />
              <span data-role="wanted-save-text">保存海报</span>
            </button>
            <button type="button" class="btn-clay-img btn-clay-amber wanted-dismiss-btn" data-qa="wanted-dismiss">
              <img class="clay-btn-bg" data-src="${VIRAL_UI_ART.btnClayAmber}" alt="" draggable="false" />
              <span data-role="wanted-dismiss-text">返回结算</span>
            </button>
          </div>

          <canvas class="wanted-hidden-canvas" data-role="wanted-canvas" width="984" height="1015" aria-hidden="true"></canvas>
        </div>
      </div>
    `;
    parent.append(this.root);

    this.card = this.root.querySelector<HTMLDivElement>('[data-role="wanted-card"]')!;
    this.titleEl = this.root.querySelector<HTMLHeadingElement>('[data-role="wanted-title"]')!;
    this.stageSubEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stage-sub"]')!;
    this.ribbonEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-ribbon"]')!;
    this.roofPawImg = this.root.querySelector<HTMLImageElement>('[data-role="wanted-roof-paw"]')!;
    this.catFigureImg = this.root.querySelector<HTMLImageElement>('[data-role="wanted-cat-fig"]')!;
    this.suspectEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-suspect"]')!;
    this.badgeTitleEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-badge-title"]')!;
    this.badgeStampEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-badge-stamp"]')!;
    this.statFishValEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-fish"]')!;
    this.statFishLblEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-fish-lbl"]')!;
    this.statHaulValEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-haul"]')!;
    this.statHaulLblEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-haul-lbl"]')!;
    this.statCounterValEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-counter"]')!;
    this.statCounterLblEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-counter-lbl"]')!;
    this.statTimeValEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-time"]')!;
    this.statTimeLblEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-stat-time-lbl"]')!;
    this.hintEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-hint"]')!;
    this.issuerEl = this.root.querySelector<HTMLDivElement>('[data-role="wanted-issuer"]')!;
    this.canvas = this.root.querySelector<HTMLCanvasElement>('[data-role="wanted-canvas"]')!;
    this.downloadBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="wanted-save"]')!;
    this.downloadTextEl = this.root.querySelector<HTMLSpanElement>('[data-role="wanted-save-text"]')!;
    this.closeBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="wanted-close"]')!;
    this.closeBottomBtn = this.root.querySelector<HTMLButtonElement>('[data-qa="wanted-dismiss"]')!;

    this.closeBtn.addEventListener('click', () => this.close());
    this.closeBottomBtn.addEventListener('click', () => this.close());
    this.root.addEventListener('click', (event) => {
      if (event.target === this.root) this.close();
    });
    this.downloadBtn.addEventListener('click', () => {
      void this.saveAsPng();
    });
  }

  isVisible(): boolean {
    return this.visible;
  }

  open(input: WantedPosterInput): void {
    this.lastInput = input;
    this.lastEval = this.leaderboardService.evaluateRunLocally({
      mode: input.mode,
      level: input.level,
      cleared: input.cleared,
      elapsedMs: input.elapsedMs,
      fishEaten: input.fishEaten,
    });
    this.visible = true;
    this.applyLocale();
    this.root.classList.remove('hidden');
    retryBrokenImages(this.root);
    this.handlers.onVisibilityChange?.();
    this.renderTask = this.refreshRankAndRenderCanvas(input);
  }

  close(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.classList.add('hidden');
    this.handlers.onVisibilityChange?.();
  }

  applyLocale(): void {
    this.titleEl.textContent = L('菜市场紧急通缉令', 'Emergency Market Wanted');
    this.ribbonEl.textContent = L('紧急通缉', 'WANTED');
    this.downloadTextEl.textContent = L('保存海报', 'Save Poster');
    const dismissSpan = this.closeBottomBtn.querySelector('span');
    if (dismissSpan) dismissSpan.textContent = L('返回结算', 'Back');
    this.closeBtn.setAttribute('aria-label', L('关闭', 'Close'));
    this.statFishLblEl.textContent = L('本局带回鲜鱼', 'Fish Banked');
    this.statHaulLblEl.textContent = L('最高单趟狂偷', 'Best Haul');
    this.statCounterLblEl.textContent = L('果蔬反制/撞飞', 'Counters / Knock');
    this.statTimeLblEl.textContent = L('街巷作案耗时', 'Clear Time');

    if (this.lastInput) {
      const evalRes =
        this.lastEval ??
        this.leaderboardService.evaluateRunLocally({
          mode: this.lastInput.mode,
          level: this.lastInput.level,
          cleared: this.lastInput.cleared,
          elapsedMs: this.lastInput.elapsedMs,
          fishEaten: this.lastInput.fishEaten,
        });
      this.syncLiveDomStats(this.lastInput, evalRes);
      if (this.visible) {
        this.renderTask = this.draw3dPosterCanvas(this.lastInput, evalRes);
      }
    }
  }

  handleGamepadAction(action: 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back'): boolean {
    if (!this.visible) return false;
    if (action === 'back') {
      this.close();
      return true;
    }
    if (action === 'confirm') {
      void this.saveAsPng();
      return true;
    }
    return true;
  }

  private syncLiveDomStats(input: WantedPosterInput, evalResult: RunLeaderboardEvaluation): void {
    const meta = formatWantedPosterMetaCopy(input);
    const fish = Math.max(0, Math.floor(input.fishEaten));
    const timeSec = (Math.max(0, input.elapsedMs) / 1000).toFixed(1);
    const copy = formatWantedLeaderboardCopy(evalResult, Boolean(input.isDailySpecial), fish);

    this.titleEl.textContent = L(meta.headerTitleZh, meta.headerTitleEn);
    this.stageSubEl.textContent = L(meta.stageSubZh, meta.stageSubEn);
    this.ribbonEl.textContent = L(meta.ribbonZh, meta.ribbonEn);

    this.roofPawImg.src = WANTED_ROOF_PAW_ART[input.catId] ?? WANTED_ROOF_PAW_ART.yuzi;
    this.roofPawImg.dataset.catId = input.catId;
    this.catFigureImg.src = CAT_FIGURE_ART[input.catId] ?? CAT_FIGURE_ART.yuzi;
    this.badgeStampEl.textContent = L(meta.stampZh, meta.stampEn);
    this.suspectEl.textContent = L(meta.suspectZh, meta.suspectEn);
    this.badgeTitleEl.textContent = L(meta.quotedTitleZh, meta.quotedTitleEn);

    this.statFishValEl.textContent = L(`${fish} 条`, `${fish}`);
    this.statHaulValEl.textContent = L(`${input.bestSingleHaul} 条`, `${input.bestSingleHaul}`);
    this.statCounterValEl.textContent = meta.counterVal;
    this.statTimeValEl.textContent = `${timeSec}s`;

    this.hintEl.innerHTML = `<span>${L(copy.topZh, copy.topEn)}</span><b>${L(copy.bottomZh, copy.bottomEn)}</b>`;
    this.issuerEl.textContent = L(meta.issuerZh, meta.issuerEn);
  }

  private async refreshRankAndRenderCanvas(input: WantedPosterInput): Promise<void> {
    const token = ++this.renderToken;
    const evalPromise = this.leaderboardService
      .evaluateRunOnLeaderboard({
        mode: input.mode,
        level: input.level,
        cleared: input.cleared,
        elapsedMs: input.elapsedMs,
        fishEaten: input.fishEaten,
      })
      .catch(() =>
        this.leaderboardService.evaluateRunLocally({
          mode: input.mode,
          level: input.level,
          cleared: input.cleared,
          elapsedMs: input.elapsedMs,
          fishEaten: input.fishEaten,
        }),
      );

    // 并行拉取榜单评估与图片素材加载，缩短弹出延迟
    const [evalResult] = await Promise.all([
      evalPromise,
      this.draw3dPosterCanvas(
        input,
        this.lastEval ??
          this.leaderboardService.evaluateRunLocally({
            mode: input.mode,
            level: input.level,
            cleared: input.cleared,
            elapsedMs: input.elapsedMs,
            fishEaten: input.fishEaten,
          }),
        token,
      ),
    ]);

    if (token !== this.renderToken) return;
    this.lastEval = evalResult;
    this.syncLiveDomStats(input, evalResult);
    await this.draw3dPosterCanvas(input, evalResult, token);
  }

  private async saveAsPng(): Promise<void> {
    try {
      await this.renderTask;
      const dataUrl = this.canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const stamp = formatLocalDateStamp();
      link.download = `fishy-cat-wanted-${stamp}.png`;
      link.href = dataUrl;
      document.body.append(link);
      link.click();
      link.remove();
      this.handlers.onNotice?.(L('已生成通缉令 PNG，请查看下载！', 'Wanted Poster PNG saved!'), 'boost');
    } catch {
      this.handlers.onNotice?.(L('请直接长按或截图保存海报！', 'Long-press or screenshot to save!'), 'warn');
    }
  }

  private async draw3dPosterCanvas(
    input: WantedPosterInput,
    evalResult: RunLeaderboardEvaluation,
    expectedToken = ++this.renderToken,
  ): Promise<void> {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }

    const [frameImg, roofPawImg, parchmentImg, catFigImg, fishImg, trophyImg, orangeImg, clockImg, waxOverlay] =
      await Promise.all([
        loadImgForCanvas(VIRAL_UI_ART.wantedFrame),
        loadImgForCanvas(WANTED_ROOF_PAW_ART[input.catId] ?? WANTED_ROOF_PAW_ART.yuzi),
        loadImgForCanvas(VIRAL_UI_ART.wantedParchment),
        loadImgForCanvas(CAT_FIGURE_ART[input.catId] ?? CAT_FIGURE_ART.yuzi),
        loadImgForCanvas(HUD_ICONS.fish),
        loadImgForCanvas(HUD_ICONS.trophy),
        loadImgForCanvas(VIRAL_UI_ART.icoOrange),
        loadImgForCanvas(HUD_ICONS.clock),
        getWaxSealOverlayCanvas(VIRAL_UI_ART.wantedParchment),
      ]);

    if (expectedToken !== this.renderToken) return;

    const W = this.canvas.width; // 984
    const H = this.canvas.height; // 1015
    const isEn = L('zh', 'en') === 'en';
    const meta = formatWantedPosterMetaCopy(input);
    const fishCount = Math.max(0, Math.floor(input.fishEaten));
    const rankCopy = formatWantedLeaderboardCopy(evalResult, Boolean(input.isDailySpecial), fishCount);
    const timeSec = (Math.max(0, input.elapsedMs) / 1000).toFixed(1);

    ctx.clearRect(0, 0, W, H);

    // 1. 3D 无爪木瓦斜檐底框 + 按当前出战猫咪动态叠绘的屋檐小猫爪 + 金鱼铜铃
    if (frameImg && frameImg.naturalWidth > 0) {
      ctx.drawImage(frameImg, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#fff3dc';
      drawRoundedRectPath(ctx, 20, 20, W - 40, H - 40, 28);
      ctx.fill();
    }
    if (roofPawImg && roofPawImg.naturalWidth > 0) {
      ctx.drawImage(
        roofPawImg,
        (WANTED_ROOF_PAW_BOX.x / WANTED_FRAME_BASE_W) * W,
        (WANTED_ROOF_PAW_BOX.y / WANTED_FRAME_BASE_H) * H,
        (WANTED_ROOF_PAW_BOX.w / WANTED_FRAME_BASE_W) * W,
        (WANTED_ROOF_PAW_BOX.h / WANTED_FRAME_BASE_H) * H,
      );
    }

    // 与 CSS `.wanted-interior` 严格对齐的内区范围（避开顶部 38.46% 金鱼铜铃与底部 92.4% 木框，与 DOM 保持等比协调）
    const ix = W * 0.164;
    const iy = H * 0.402;
    const iw = W * 0.676;
    const ih = H * 0.496;
    const splitH = 384;

    // 2. 左侧 3D 卷边羊皮纸抓拍海报（自然宽高比 540 / 741）
    const ph = splitH;
    const pw = ph * (540 / 741);
    const px = ix;
    const py = iy;

    ctx.save();
    ctx.shadowColor = 'rgba(72, 36, 10, 0.26)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 7;
    if (parchmentImg && parchmentImg.naturalWidth > 0) {
      ctx.drawImage(parchmentImg, px, py, pw, ph);
    } else {
      ctx.fillStyle = '#f5e2bd';
      drawRoundedRectPath(ctx, px, py, pw, ph, 14);
      ctx.fill();
    }
    ctx.restore();

    // 2A. 羊皮卷顶部红丝带标题「紧急通缉」
    const ribbonText = isEn ? meta.ribbonEn : meta.ribbonZh;
    const ribbonSize = fitTextSingleLine(ctx, ribbonText, pw * 0.6, 24, 15, '900');
    ctx.save();
    ctx.font = `900 ${ribbonSize}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#7b1a11';
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2.5;
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff6dc';
    ctx.fillText(ribbonText, px + pw * 0.5, py + ph * 0.125);
    ctx.restore();

    // 2B. 暖黄渐变拍立得内槽 + 3D 全身猫 + 战利品小鱼
    const sx = px + pw * 0.305;
    const sw = pw * 0.386;
    const sy = py + ph * 0.266;
    const sh = ph * 0.294;
    ctx.save();
    drawRoundedRectPath(ctx, sx, sy, sw, sh, 8);
    ctx.clip();
    const slotGrad = ctx.createRadialGradient(
      sx + sw * 0.46,
      sy + sh * 0.45,
      sw * 0.08,
      sx + sw * 0.46,
      sy + sh * 0.45,
      Math.max(sw, sh) * 0.72,
    );
    slotGrad.addColorStop(0, '#fff8dc');
    slotGrad.addColorStop(0.75, '#ffe19c');
    slotGrad.addColorStop(1, '#f4c36d');
    ctx.fillStyle = slotGrad;
    ctx.fillRect(sx, sy, sw, sh);

    drawContainImage(ctx, catFigImg, sx + sw * 0.07, sy + sh * 0.07, sw * 0.86, sh * 0.86, -4, 3);

    if (fishImg && fishImg.naturalWidth > 0) {
      ctx.save();
      const fishSize = 36;
      ctx.translate(sx + 6 + fishSize / 2, sy + sh - 6 - fishSize / 2);
      ctx.rotate((-18 * Math.PI) / 180);
      ctx.shadowColor = 'rgba(80, 30, 5, 0.35)';
      ctx.shadowBlur = 3;
      ctx.shadowOffsetY = 2.5;
      drawContainImage(ctx, fishImg, -fishSize / 2, -fishSize / 2, fishSize, fishSize);
      ctx.restore();
    }
    ctx.restore();

    // 2C. 叠盖红色猫爪火漆前景层
    if (waxOverlay) {
      ctx.drawImage(waxOverlay, px, py, pw, ph);
    }

    // 2D. 拍立得右上角斜盖朱砂红方章（如「民愤拉满」）
    const stampTxt = isEn ? meta.stampEn : meta.stampZh;
    const stampCx = px + pw * 0.775;
    const stampCy = py + ph * 0.302;
    const stampPx = fitTextSingleLine(ctx, stampTxt, pw * 0.32, 16, 11, '900');
    ctx.font = `900 ${stampPx}px ${UI_FONT}`;
    const stampW = Math.min(pw * 0.4, Math.max(72, ctx.measureText(stampTxt).width + 20));
    const stampH = 29;
    ctx.save();
    ctx.translate(stampCx, stampCy);
    ctx.rotate((-9 * Math.PI) / 180);
    ctx.shadowColor = 'rgba(90, 20, 10, 0.24)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = 'rgba(255, 248, 236, 0.96)';
    drawRoundedRectPath(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 8);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#c23424';
    ctx.lineWidth = 2.4;
    drawRoundedRectPath(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 8);
    ctx.stroke();
    ctx.fillStyle = '#b62819';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampTxt, 0, 1);
    ctx.restore();

    // 2E. 嫌疑猫档案行（「嫌疑哈基米：柚子（元气胖橘）」）
    const suspectTxt = isEn ? meta.suspectEn : meta.suspectZh;
    const suspectPx = fitTextSingleLine(ctx, suspectTxt, pw * 0.88, 16, 10.5, '800');
    ctx.fillStyle = '#5e2e0f';
    ctx.font = `800 ${suspectPx}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(suspectTxt, px + pw * 0.5, py + ph * 0.722);

    // 2F. 砖红立体悬赏称号牌（「「全街拉警报刺头」」）
    const bx = px + pw * 0.08;
    const bw = pw * 0.84;
    const by = py + ph * 0.782;
    const bh = 38;
    ctx.fillStyle = '#5b150c';
    drawRoundedRectPath(ctx, bx, by + 3.5, bw, bh, 12);
    ctx.fill();

    const badgeGrad = ctx.createLinearGradient(bx, by, bx, by + bh);
    badgeGrad.addColorStop(0, '#b93827');
    badgeGrad.addColorStop(1, '#932518');
    ctx.fillStyle = badgeGrad;
    drawRoundedRectPath(ctx, bx, by, bw, bh, 12);
    ctx.fill();

    const quotedTxt = isEn ? meta.quotedTitleEn : meta.quotedTitleZh;
    const badgeTextPx = fitTextSingleLine(ctx, quotedTxt, bw - 14, 18.5, 11.5, '900');
    ctx.fillStyle = '#fff7e6';
    ctx.font = `900 ${badgeTextPx}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(quotedTxt, bx + bw / 2, by + bh / 2 + 1);

    // 3. 右列：砖红「菜市场紧急通缉令」横幅 + 2×2 四格 3D 软黏土勋章 + 真实排行评语
    const gapSplit = 16;
    const rx = px + pw + gapSplit;
    const rw = ix + iw - rx;
    const ry = iy;
    const rh = splitH;

    // 3A. 顶部砖红立体横幅
    const bannerH = 74;
    drawClayMedalBox(ctx, rx, ry, rw, bannerH, 16, '#b33424', '#8e2317', '#6e180e', '#5c130a', 4);
    ctx.strokeStyle = 'rgba(255, 224, 168, 0.36)';
    ctx.lineWidth = 1.4;
    drawRoundedRectPath(ctx, rx + 5, ry + 5, rw - 10, bannerH - 10, 12);
    ctx.stroke();

    const headTitle = isEn ? meta.headerTitleEn : meta.headerTitleZh;
    const headTitlePx = fitTextSingleLine(ctx, headTitle, rw - 24, 24.5, 15, '900');
    ctx.save();
    ctx.fillStyle = '#fff7e6';
    ctx.font = `900 ${headTitlePx}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = '#5c130a';
    ctx.shadowOffsetY = 2;
    ctx.fillText(headTitle, rx + rw / 2, ry + bannerH * 0.37);
    ctx.restore();

    const stageSub = isEn ? meta.stageSubEn : meta.stageSubZh;
    const stageSubPx = fitTextSingleLine(ctx, stageSub, rw - 28, 15.5, 11, '800');
    ctx.fillStyle = '#ffe2a8';
    ctx.font = `800 ${stageSubPx}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stageSub, rx + rw / 2, ry + bannerH * 0.74);

    // 3B. 中部 2×2 四格 3D 软黏土勋章
    const gridGapX = 10;
    const gridGapY = 10;
    const vGap = 12;
    const pillH = 90;
    const gridTop = ry + bannerH + vGap;
    const cellH = 93;
    const cellW = (rw - gridGapX) / 2;

    const cells: Array<{
      col: number;
      row: number;
      hero?: boolean;
      img: HTMLImageElement | null;
      val: string;
      lbl: string;
    }> = [
      {
        col: 0,
        row: 0,
        hero: true,
        img: fishImg,
        val: isEn ? `${fishCount}` : `${fishCount} 条`,
        lbl: isEn ? 'Fish Banked' : '本局带回鲜鱼',
      },
      {
        col: 1,
        row: 0,
        img: trophyImg,
        val: isEn ? `${input.bestSingleHaul}` : `${input.bestSingleHaul} 条`,
        lbl: isEn ? 'Best Haul' : '最高单趟狂偷',
      },
      {
        col: 0,
        row: 1,
        img: orangeImg,
        val: meta.counterVal,
        lbl: isEn ? 'Counters / Knock' : '果蔬反制/撞飞',
      },
      {
        col: 1,
        row: 1,
        img: clockImg,
        val: `${timeSec}s`,
        lbl: isEn ? 'Clear Time' : '街巷作案耗时',
      },
    ];

    for (const c of cells) {
      const cx = rx + c.col * (cellW + gridGapX);
      const cy = gridTop + c.row * (cellH + gridGapY);
      drawClayMedalBox(
        ctx,
        cx,
        cy,
        cellW,
        cellH,
        16,
        c.hero ? '#fff5dc' : '#fffaf0',
        c.hero ? '#fde3ad' : '#f7e6c6',
        c.hero ? '#df9d46' : '#d4a66a',
        c.hero ? '#c68432' : '#bb8c50',
        4,
      );
      drawContainImage(ctx, c.img, cx + 12, cy + (cellH - 40) / 2, 40, 40);
      const textX = cx + 58;
      const textMaxW = cellW - 66;
      const valPx = fitTextSingleLine(ctx, c.val, textMaxW, 26, 14, '900');
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#562707';
      ctx.font = `900 ${valPx}px ${UI_FONT}`;
      ctx.fillText(c.val, textX, cy + cellH * 0.37);

      const lblPx = fitTextSingleLine(ctx, c.lbl, textMaxW, 14.5, 10, '700');
      ctx.fillStyle = '#8b5626';
      ctx.font = `700 ${lblPx}px ${UI_FONT}`;
      ctx.fillText(c.lbl, textX, cy + cellH * 0.72);
    }

    // 3C. 底部排行榜真实对比 + 奶猫口粮评语胶囊卡
    const pillY = gridTop + cellH * 2 + gridGapY + vGap;
    const pillActualH = Math.max(pillH, ry + rh - pillY);
    drawClayMedalBox(ctx, rx, pillY, rw, pillActualH, 16, '#ffe8d6', '#ffd4b3', '#df8048', '#c16430', 4.5);
    drawPawIconCanvas(ctx, rx + 26, pillY + pillActualH * 0.5, 1.38);

    const pillTxtX = rx + 48;
    const pillTxtMaxW = rw - 58;
    const topStr = isEn ? rankCopy.topEn : rankCopy.topZh;
    const bottomStr = isEn ? rankCopy.bottomEn : rankCopy.bottomZh;
    const topPx = fitTextSingleLine(ctx, topStr, pillTxtMaxW, 14.5, 10.5, '700');
    const bottomPx = fitTextSingleLine(ctx, bottomStr, pillTxtMaxW, 16.5, 11.5, '900');

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#7c3512';
    ctx.font = `700 ${topPx}px ${UI_FONT}`;
    ctx.fillText(topStr, pillTxtX, pillY + pillActualH * 0.34);

    ctx.fillStyle = '#b52d1a';
    ctx.font = `900 ${bottomPx}px ${UI_FONT}`;
    ctx.fillText(bottomStr, pillTxtX, pillY + pillActualH * 0.68);

    // 4. 底部官方联防办暖木奶油落款铭牌
    const footerW = Math.min(iw * 0.92, 610);
    const footerH = 44;
    const footerX = ix + (iw - footerW) / 2;
    const footerY = iy + splitH + (ih - splitH - footerH) / 2 + 4;

    drawClayMedalBox(
      ctx,
      footerX,
      footerY,
      footerW,
      footerH,
      22,
      '#fff7e4',
      '#f4dcb0',
      '#cf9652',
      '#b0783a',
      4,
    );

    const footerTxt = isEn ? meta.issuerEn : meta.issuerZh;
    const footerPx = fitTextSingleLine(ctx, footerTxt, footerW - 28, 16, 11, '800');
    ctx.fillStyle = '#6a3712';
    ctx.font = `800 ${footerPx}px ${UI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(footerTxt, footerX + footerW / 2, footerY + footerH / 2 + 0.5);
  }
}
