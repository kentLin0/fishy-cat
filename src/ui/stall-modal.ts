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

/** 3D 软黏土圆形木框喇叭音量按钮（贴图底 + 静音斜杠 SVG 叠加层） */
export function woodSoundImageButtonHtml(qa: string): string {
  return `
    <button type="button" class="sound-btn stall-img-sound-btn" data-qa="${qa}" aria-pressed="false" aria-label="关闭音乐与音效" title="音乐与音效（M）">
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
