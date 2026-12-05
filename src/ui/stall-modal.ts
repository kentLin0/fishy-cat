/**
 * 「市井木头鱼摊招牌」3D 软黏土手绘分片资源与辅助部件：
 * - 翻车 / 过关（第 1~9 关）结算使用 7 张高精透明分片 PNG 1:1 拼装还原原画质感；
 * - 第 10 关终章结局视频结算复用同套绿色双鱼木牌主按钮、圆形木框音量钮与暖金波浪雨棚。
 */
import stallFrameUrl from '../assets/ui/stall/stall-frame.png?url';
import crateGameoverUrl from '../assets/ui/stall/crate-gameover.png?url';
import crateClearUrl from '../assets/ui/stall/crate-clear.png?url';
import btnGreenWoodUrl from '../assets/ui/stall/btn-green-wood.png?url';
import btnSoundWoodUrl from '../assets/ui/stall/btn-sound-wood.png?url';
import titleGameoverUrl from '../assets/ui/stall/title-gameover.png?url';
import titleClearUrl from '../assets/ui/stall/title-clear.png?url';
import { L } from '../i18n';

export type StallModalTheme = 'gameover' | 'clear' | 'finale';

export const STALL_ART = {
  frame: stallFrameUrl,
  crateGameover: crateGameoverUrl,
  crateClear: crateClearUrl,
  btnGreenWood: btnGreenWoodUrl,
  btnSoundWood: btnSoundWoodUrl,
  titleGameover: titleGameoverUrl,
  titleClear: titleClearUrl,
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
      <img class="stall-btn-img" src="${btnSoundWoodUrl}" alt="" draggable="false" />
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
      <img class="stall-btn-img" src="${btnGreenWoodUrl}" alt="" draggable="false" />
      <span class="stall-img-btn-label" data-role="${labelRole}">${initialText}</span>
    </button>`;
}

export type StallCircleIconKind = 'replay' | 'levels' | 'rank' | 'home' | 'video' | 'back' | 'endless' | 'shop';

/** 软黏土画风粗圆手绘纯图标 SVG（用于大号圆形触控钮，手机拇指一眼秒懂、零文字赘述） */
export function stallCircleIconSvg(kind: StallCircleIconKind): string {
  if (kind === 'replay') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M48 31 A16.5 16.5 0 1 1 42.5 18.6" fill="none" stroke="#3c8a4c" stroke-width="7.5" stroke-linecap="round"/>
        <path d="M46 11 L47.5 23 L35.5 22.5 Z" fill="#3c8a4c" stroke="#3c8a4c" stroke-width="2.5" stroke-linejoin="round"/>
      </svg>`;
  }
  if (kind === 'levels') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <rect x="13" y="14" width="16" height="16" rx="4.5" fill="#2c8f76" stroke="#1b5e4d" stroke-width="2.5"/>
        <rect x="35" y="14" width="16" height="16" rx="4.5" fill="#f0a236" stroke="#9e5a0c" stroke-width="2.5"/>
        <rect x="13" y="36" width="16" height="16" rx="4.5" fill="#f0a236" stroke="#9e5a0c" stroke-width="2.5"/>
        <rect x="35" y="36" width="16" height="16" rx="4.5" fill="#3496d8" stroke="#185b8e" stroke-width="2.5"/>
      </svg>`;
  }
  if (kind === 'rank') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M21 15 H43 V27 C43 34.5 38 39.5 32 39.5 C26 39.5 21 34.5 21 27 Z" fill="#f6b93b" stroke="#9c5b0b" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M21 19 H14 C14 27 16.5 31 21.5 31" fill="none" stroke="#b56c10" stroke-width="4" stroke-linecap="round"/>
        <path d="M43 19 H50 C50 27 47.5 31 42.5 31" fill="none" stroke="#b56c10" stroke-width="4" stroke-linecap="round"/>
        <rect x="28.5" y="39" width="7" height="8" rx="2" fill="#d98c1c" stroke="#9c5b0b" stroke-width="2.5"/>
        <rect x="20" y="46.5" width="24" height="6.5" rx="3.2" fill="#c77614" stroke="#7d4306" stroke-width="2.6"/>
        <circle cx="32" cy="25.5" r="3.5" fill="#fff7d6"/>
      </svg>`;
  }
  if (kind === 'home') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M12 31 L32 14 L52 31" fill="none" stroke="#c85f22" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M18 29 V49 C18 51 19.5 52 21.5 52 H42.5 C44.5 52 46 51 46 49 V29 Z" fill="#f3b154" stroke="#8a4b14" stroke-width="3.2" stroke-linejoin="round"/>
        <rect x="27" y="36" width="10" height="16" rx="4" fill="#8a4b14"/>
      </svg>`;
  }
  if (kind === 'video') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="20" fill="#f3a638" stroke="#94520c" stroke-width="3.2"/>
        <path d="M27 22 L44 32 L27 42 Z" fill="#fffaf0" stroke="#94520c" stroke-width="2.8" stroke-linejoin="round"/>
      </svg>`;
  }
  if (kind === 'endless') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M21 24 C14.5 24 11 28 11 32 C11 36 14.5 40 21 40 C27 40 31 32 32 32 C33 32 37 24 43 24 C49.5 24 53 28 53 32 C53 36 49.5 40 43 40 C37 40 33 32 32 32 C31 32 27 24 21 24 Z"
              fill="none" stroke="#1888d6" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
  if (kind === 'back') {
    return `
      <svg class="stall-circle-svg" viewBox="0 0 64 64" aria-hidden="true">
        <path d="M38 16 L20 32 L38 48" fill="none" stroke="#7d4818" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>
        <line x1="23" y1="32" x2="48" y2="32" stroke="#7d4818" stroke-width="7.5" stroke-linecap="round"/>
      </svg>`;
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
