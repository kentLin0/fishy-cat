/**
 * 「市井木头鱼摊招牌」3D 软黏土手绘分片资源与辅助部件：
 * - 翻车 / 过关（第 1~9 关）结算使用 7 张高精透明分片 PNG 1:1 拼装还原原画质感；
 * - 第 10 关终章结局视频结算复用同套绿色双鱼木牌主按钮、圆形木框音量钮与暖金波浪雨棚。
 */
import stallFrameUrl from '../assets/ui/stall/stall-frame.webp?url';
import pauseFrameUrl from '../assets/ui/stall/pause-frame.webp';
import crateGameoverUrl from '../assets/ui/stall/crate-gameover.webp?url';
import crateClearUrl from '../assets/ui/stall/crate-clear.webp?url';
import btnGreenWoodUrl from '../assets/ui/stall/btn-green-wood.webp?url';
import btnSoundWoodUrl from '../assets/ui/stall/btn-sound-wood.webp?url';
import titleGameoverUrl from '../assets/ui/stall/title-gameover.webp?url';
import titleClearUrl from '../assets/ui/stall/title-clear.webp?url';
import iconShopHouseUrl from '../assets/ui/stall/icon-shop-house.webp';
import iconReplayUrl from '../assets/ui/stall/icon-replay.webp';
import iconLevelsUrl from '../assets/ui/stall/icon-levels.webp';
import iconRankUrl from '../assets/ui/stall/icon-rank.webp';
import iconHomeUrl from '../assets/ui/stall/icon-home.webp';
import iconVideoUrl from '../assets/ui/stall/icon-video.webp';
import iconAchievementsUrl from '../assets/ui/home/btn-ach-wood.webp';
import iconSettingsWoodUrl from '../assets/ui/home/btn-settings-wood.webp';
import { L } from '../i18n';

export type StallModalTheme = 'gameover' | 'clear' | 'finale';

export const STALL_ART = {
  frame: stallFrameUrl,
  pauseFrame: pauseFrameUrl,
  crateGameover: crateGameoverUrl,
  crateClear: crateClearUrl,
  btnGreenWood: btnGreenWoodUrl,
  btnSoundWood: btnSoundWoodUrl,
  titleGameover: titleGameoverUrl,
  titleClear: titleClearUrl,
  iconShopHouse: iconShopHouseUrl,
  iconReplay: iconReplayUrl,
  iconLevels: iconLevelsUrl,
  iconRank: iconRankUrl,
  iconHome: iconHomeUrl,
  iconVideo: iconVideoUrl,
  iconAchievements: iconAchievementsUrl,
  iconSettings: iconSettingsWoodUrl,
} as const;

/** 副标题左右鼠尾草绿双叶草芽装饰（贴合原图手感） */
export function subtitleSproutSvg(side: 'left' | 'right'): string {
  const flip = side === 'right' ? 'transform="scale(-1,1) translate(-40,0)"' : '';
  return `
    <svg class="stall-sprout-svg" viewBox="0 0 40 28" aria-hidden="true">
      <g ${flip} fill="#72b695">
        <path d="M23 23 C17 14 14 7 19 4 C24 1 29 9 27 21 Z"/>
        <path d="M14 24 C7 21 2 17 5 12 C8 8 14 12 18 20 Z" opacity="0.86"/>
      </g>
    </svg>
  `;
}

/** 3D 软黏土风格英文立体字标 SVG（暖橘金渐变 + 奶油厚底 + 焦糖 3D 立体阴影，用于英文模式下替代中文 3D 标题图） */
export function clayTitleEnSvg(
  idPrefix: string,
  text: string,
  variant: 'clear' | 'gameover' | 'select' = 'clear',
): string {
  const gradTop = variant === 'gameover' ? '#ffb357' : variant === 'select' ? '#ffbe4a' : '#ffbf47';
  const gradMid = variant === 'gameover' ? '#ec6a28' : variant === 'select' ? '#ee7d16' : '#f18219';
  const gradBot = variant === 'gameover' ? '#c84514' : variant === 'select' ? '#cf5b0a' : '#d2620c';
  const baseShadow = variant === 'gameover' ? '#8f300f' : '#9c4b14';
  const fontSize = text.length >= 12 ? 78 : text.length >= 10 ? 86 : 94;
  return `
    <svg class="clay-title-en-svg" viewBox="0 0 720 176" role="img" aria-label="${text}" data-role="${idPrefix}-en-svg">
      <defs>
        <linearGradient id="${idPrefix}ClayGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${gradTop}"/>
          <stop offset="56%" stop-color="${gradMid}"/>
          <stop offset="100%" stop-color="${gradBot}"/>
        </linearGradient>
      </defs>
      <!-- 焦糖 3D 立体底座挤出层 -->
      <text x="360" y="132" text-anchor="middle" font-size="${fontSize}" font-weight="700" letter-spacing="2"
            fill="${baseShadow}" stroke="${baseShadow}" stroke-width="34" stroke-linejoin="round" paint-order="stroke"
            font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold',system-ui,sans-serif"
            data-role="${idPrefix}-en-text">${text}</text>
      <!-- 厚奶油描边外轮廓 -->
      <text x="360" y="121" text-anchor="middle" font-size="${fontSize}" font-weight="700" letter-spacing="2"
            fill="#fff5dc" stroke="#fff5dc" stroke-width="30" stroke-linejoin="round" paint-order="stroke"
            font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold',system-ui,sans-serif"
            data-role="${idPrefix}-en-text">${text}</text>
      <!-- 焦糖内描边 + 暖橘软黏土立体填色 -->
      <text x="360" y="121" text-anchor="middle" font-size="${fontSize}" font-weight="700" letter-spacing="2"
            fill="url(#${idPrefix}ClayGrad)" stroke="#a84e12" stroke-width="7" stroke-linejoin="round" paint-order="stroke"
            font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold',system-ui,sans-serif"
            data-role="${idPrefix}-en-text">${text}</text>
      <!-- 柔润高光叠加 -->
      <text x="360" y="116" text-anchor="middle" font-size="${fontSize}" font-weight="700" letter-spacing="2"
            fill="#fff6dd" opacity="0.24"
            font-family="'Fredoka','ZCOOL KuaiLe','Arial Rounded MT Bold',system-ui,sans-serif"
            data-role="${idPrefix}-en-text">${text}</text>
    </svg>
  `;
}

/** 3D 软黏土圆形木框喇叭音量按钮（贴图底 + 静音斜杠 SVG 叠加层） */
export function woodSoundImageButtonHtml(qa: string): string {
  return `
    <button type="button" class="sound-btn stall-img-sound-btn" data-qa="${qa}" aria-pressed="false" aria-label="${L('关闭音乐与音效', 'Mute audio')}" title="${L('音乐与音效（M）', 'Audio (M)')}">
      <img class="stall-btn-img" data-src="${btnSoundWoodUrl}" alt="" draggable="false" />
      <svg class="stall-sound-mute-slash" viewBox="0 0 100 100" aria-hidden="true">
        <line x1="25" y1="25" x2="75" y2="75" stroke="#fff7e2" stroke-width="14" stroke-linecap="round"/>
        <line x1="25" y1="25" x2="75" y2="75" stroke="#c84b3a" stroke-width="8.5" stroke-linecap="round"/>
      </svg>
    </button>`;
}

/** 3D 软黏土双鱼绿木牌可回弹主按钮（贴图底 + 动态文案） */
export function woodGreenImageButtonHtml(qa: string, labelRole: string, initialText: string): string {
  return `
    <button type="button" class="primary-btn stall-img-primary-btn" data-qa="${qa}">
      <img class="stall-btn-img" data-src="${btnGreenWoodUrl}" alt="" draggable="false" />
      <span class="stall-img-btn-label" data-role="${labelRole}">${initialText}</span>
    </button>`;
}

export type StallCircleIconKind = 'replay' | 'levels' | 'rank' | 'home' | 'video' | 'back' | 'endless' | 'shop' | 'achievements' | 'settings';

/** 3D 软黏土手绘纯图标切片（结算底座统一使用透明 WebP，零扁平矢量混杂） */
export function stallCircleIconSvg(kind: StallCircleIconKind): string {
  if (kind === 'achievements') {
    return `<img class="stall-circle-icon-img" data-src="${iconAchievementsUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'replay') {
    return `<img class="stall-circle-icon-img" data-src="${iconReplayUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'levels') {
    return `<img class="stall-circle-icon-img" data-src="${iconLevelsUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'rank') {
    return `<img class="stall-circle-icon-img" data-src="${iconRankUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'home') {
    return `<img class="stall-circle-icon-img" data-src="${iconHomeUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'video') {
    return `<img class="stall-circle-icon-img" data-src="${iconVideoUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'back') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M38 16 L20 32 L38 48" fill="none" stroke="#7d4818" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="23" y1="32" x2="48" y2="32" stroke="#7d4818" stroke-width="7.5" stroke-linecap="round"/>
      </svg>`;
  }
  if (kind === 'endless') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M21 24 C14.5 24 11 28 11 32 C11 36 14.5 40 21 40 C27 40 31 32 32 32 C33 32 37 24 43 24 C49.5 24 53 28 53 32 C53 36 49.5 40 43 40 C37 40 33 32 32 32 C31 32 27 24 21 24 Z"
              fill="none" stroke="#1888d6" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
  if (kind === 'shop') {
    return `<img class="stall-circle-icon-img" data-src="${iconShopHouseUrl}" alt="" draggable="false" />`;
  }
  if (kind === 'settings') {
    return `<img class="stall-circle-icon-img" data-src="${iconSettingsWoodUrl}" alt="" draggable="false" />`;
  }
  return `
    <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M18 24 L23 13 L30 21 H34 L41 13 L46 24 C49 28 49 36 46 42 C43 47 38 50 32 50 C26 50 21 47 18 42 C15 36 15 28 18 24 Z" fill="#eb943c" stroke="#854512" stroke-width="3.2" stroke-linejoin="round"/>
      <circle cx="26" cy="34" r="2.8" fill="#4f290c"/>
      <circle cx="38" cy="34" r="2.8" fill="#4f290c"/>
      <path d="M29 40 Q32 43 35 40" fill="none" stroke="#4f290c" stroke-width="2.6" stroke-linecap="round"/>
    </svg>`;
}

/** 手机大拇指友好的超大纯图标木质圆钮（零文字，附完整 aria-label / title 辅助提示） */
export function stallIconCircleButtonHtml(
  qa: string,
  kind: StallCircleIconKind,
  ariaLabel: string,
  extraClass = '',
  disabledHidden = false,
): string {
  const cls = `stall-icon-circle-btn kind-${kind}${extraClass ? ` ${extraClass}` : ''}${disabledHidden ? ' hidden' : ''}`;
  const extraAttrs = disabledHidden ? ' aria-hidden="true" disabled' : '';
  return `<button type="button" class="${cls}" data-qa="${qa}" aria-label="${ariaLabel}" title="${ariaLabel}"${extraAttrs}>${stallCircleIconSvg(kind)}</button>`;
}

/** 3D 软黏土立体五角星 SVG（供过关表演舞台与选关卡片星级条共用） */
export function celebrationStarSvg(extraClass = ''): string {
  const cls = extraClass ? `celebration-star-svg ${extraClass}` : 'celebration-star-svg';
  return `
    <svg class="${cls}" viewBox="0 0 64 64" aria-hidden="true">
      <path class="star-outline-back" d="M32 7 L39.5 22.4 L56.5 24.8 L44.2 36.7 L47.1 53.6 L32 45.6 L16.9 53.6 L19.8 36.7 L7.5 24.8 L24.5 22.4 Z"
            fill="#8c4d14" stroke="#7d4310" stroke-width="6" stroke-linejoin="round" transform="translate(0 3)"/>
      <path class="star-body" d="M32 7 L39.5 22.4 L56.5 24.8 L44.2 36.7 L47.1 53.6 L32 45.6 L16.9 53.6 L19.8 36.7 L7.5 24.8 L24.5 22.4 Z"
            fill="#ffd046" stroke="#fff7d6" stroke-width="3.2" stroke-linejoin="round"/>
      <path class="star-shine" d="M32 12.5 L36.6 22.4 L28 28.5 L21 24.4 L27.5 23.3 Z" fill="#fff9dc" opacity="0.78"/>
    </svg>
  `;
}

/** 第 10 关终章暖金波浪遮阳棚（给 16:9 温情结局视频木框使用） */
export function stallAwningSvg(theme: StallModalTheme): string {
  const cMain = theme === 'gameover' ? '#43a98d' : theme === 'clear' ? '#4ca864' : '#e4962e';
  const cMainLit = theme === 'gameover' ? '#58bfa2' : theme === 'clear' ? '#63bd7a' : '#f2ae4b';
  const cMainBot = theme === 'gameover' ? '#2f8970' : theme === 'clear' ? '#36844c' : '#be7418';
  const cCream = '#fff5d8';
  const cCreamLit = '#fffbec';
  const cCreamBot = '#e6d3a5';

  const cols = 11;
  const topLeft = 56;
  const topRight = 844;
  const botLeft = 14;
  const botRight = 886;
  const topY = 14;
  const midY = 66;
  const lipY = 95;

  let stripes = '';
  let scallops = '';
  for (let i = 0; i < cols; i++) {
    const t0 = i / cols;
    const t1 = (i + 1) / cols;
    const x0t = (topLeft + (topRight - topLeft) * t0).toFixed(1);
    const x1t = (topLeft + (topRight - topLeft) * t1).toFixed(1);
    const x0b = (botLeft + (botRight - botLeft) * t0).toFixed(1);
    const x1b = (botLeft + (botRight - botLeft) * t1).toFixed(1);
    const xm = ((Number(x0b) + Number(x1b)) / 2).toFixed(1);
    const isMain = i % 2 === 1;
    const fillTop = isMain ? cMain : cCream;
    const fillLit = isMain ? cMainLit : cCreamLit;
    const fillBot = isMain ? cMainBot : cCreamBot;

    const x0m = (Number(x0t) + (Number(x0b) - Number(x0t)) * 0.34).toFixed(1);
    const x1m = (Number(x1t) + (Number(x1b) - Number(x1t)) * 0.34).toFixed(1);
    const yLit = (topY + (midY - topY) * 0.34).toFixed(1);

    stripes += `
      <polygon points="${x0t},${topY} ${x1t},${topY} ${x1b},${midY} ${x0b},${midY}" fill="${fillTop}"/>
      <polygon points="${x0t},${topY} ${x1t},${topY} ${x1m},${yLit} ${x0m},${yLit}" fill="${fillLit}" opacity="0.58"/>
    `;
    scallops += `
      <path d="M${x0b} ${midY} L${x1b} ${midY} L${x1b} ${midY + 6} C${x1b} ${lipY + 6} ${x0b} ${lipY + 6} ${x0b} ${midY + 6} Z" fill="${fillBot}"/>
      <path d="M${x0b} ${midY} L${x1b} ${midY} L${x1b} ${midY + 3} C${x1b} ${lipY - 3} ${x0b} ${lipY - 3} ${x0b} ${midY + 3} Z" fill="${fillTop}"/>
      <path d="M${x0b} ${midY + 4} C${x0b} ${lipY + 2} ${x1b} ${lipY + 2} ${x1b} ${midY + 4}" fill="none" stroke="rgba(108,64,27,0.34)" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="${xm}" cy="${midY + 8}" rx="18" ry="5" fill="#ffffff" opacity="0.16"/>
    `;
  }

  return `
    <svg class="stall-awning-svg" viewBox="0 0 900 108" preserveAspectRatio="none" aria-hidden="true">
      <rect x="44" y="2" width="40" height="40" rx="13" fill="#d9944c" stroke="#854f22" stroke-width="3.4"/>
      <rect x="52" y="7" width="12" height="20" rx="6" fill="#f1bc79" opacity="0.65"/>
      <rect x="816" y="2" width="40" height="40" rx="13" fill="#d9944c" stroke="#854f22" stroke-width="3.4"/>
      <rect x="824" y="7" width="12" height="20" rx="6" fill="#f1bc79" opacity="0.65"/>
      <ellipse cx="450" cy="96" rx="420" ry="11" fill="rgba(96,58,24,0.22)"/>
      <g>
        ${stripes}
        <polygon points="56,14 844,14 886,66 14,66" fill="none" stroke="rgba(122,74,30,0.42)" stroke-width="3" stroke-linejoin="round"/>
      </g>
      <g>${scallops}</g>
    </svg>
  `;
}
