import fishIconUrl from '../assets/ui/hud/icons/fish.webp';
import trophyIconUrl from '../assets/ui/hud/icons/trophy.webp';
import boltIconUrl from '../assets/ui/hud/icons/bolt.webp';
import clockIconUrl from '../assets/ui/hud/icons/clock.webp';
import pawIconUrl from '../assets/ui/hud/icons/paw.webp';
import angerIconUrl from '../assets/ui/hud/icons/anger.webp';
import broomIconUrl from '../assets/ui/hud/icons/broom.webp';
import wallIconUrl from '../assets/ui/hud/icons/wall.webp';
import catIconUrl from '../assets/ui/hud/icons/cat.webp';

import cardRectUrl from '../assets/ui/hud/frames/card-rect.webp';
import cardCapsuleUrl from '../assets/ui/hud/frames/card-capsule.webp';

import arrowUpUrl from '../assets/ui/hud/parts/arrow-up.webp';
import arrowRightUrl from '../assets/ui/hud/parts/arrow-right.webp';
import barTrackUrl from '../assets/ui/hud/parts/bar-track.webp';
import barHeatUrl from '../assets/ui/hud/parts/bar-heat.webp';
import barEscapeUrl from '../assets/ui/hud/parts/bar-escape.webp';
import pillMintUrl from '../assets/ui/hud/parts/pill-mint.webp';
import pillGoldUrl from '../assets/ui/hud/parts/pill-gold.webp';

export type HudIconId =
  | 'fish'
  | 'trophy'
  | 'bolt'
  | 'clock'
  | 'paw'
  | 'anger'
  | 'broom'
  | 'wall'
  | 'cat';

export const HUD_ICONS: Record<HudIconId, string> = {
  fish: fishIconUrl,
  trophy: trophyIconUrl,
  bolt: boltIconUrl,
  clock: clockIconUrl,
  paw: pawIconUrl,
  anger: angerIconUrl,
  broom: broomIconUrl,
  wall: wallIconUrl,
  cat: catIconUrl,
};

export const HUD_FRAMES = {
  cardRect: cardRectUrl,
  cardCapsule: cardCapsuleUrl,
} as const;

export const HUD_PARTS = {
  arrowUp: arrowUpUrl,
  arrowRight: arrowRightUrl,
  barTrack: barTrackUrl,
  barHeat: barHeatUrl,
  barEscape: barEscapeUrl,
  pillMint: pillMintUrl,
  pillGold: pillGoldUrl,
} as const;

export const HUD_PRELOAD_URLS: readonly string[] = [
  ...Object.values(HUD_ICONS),
  ...Object.values(HUD_FRAMES),
  ...Object.values(HUD_PARTS),
];

/**
 * 渲染统一最新 3D 软黏土手绘立体图标 `<img>`，保持原始比例且杜绝闪烁与裁切。
 */
export function hudIconHtml(id: HudIconId, extraClass = '', alt = ''): string {
  const cls = extraClass ? `hud-art-ico hud-art-ico-${id} ${extraClass}` : `hud-art-ico hud-art-ico-${id}`;
  return `<img class="${cls}" src="${HUD_ICONS[id]}" alt="${alt}" draggable="false" />`;
}

export function hudArrowHtml(dir: 'up' | 'right' | 'down' | 'left', extraClass = ''): string {
  const url = dir === 'up' || dir === 'down' ? HUD_PARTS.arrowUp : HUD_PARTS.arrowRight;
  const rotStyle =
    dir === 'down' || dir === 'left' ? ' style="transform:rotate(180deg)"' : '';
  const cls = extraClass ? `hud-art-arrow hud-art-arrow-${dir} ${extraClass}` : `hud-art-arrow hud-art-arrow-${dir}`;
  return `<img class="${cls}" src="${url}" alt="" draggable="false"${rotStyle} />`;
}

// ── 复刻「柚子集市-HUD卡片设计与切图/02-透明切图/引导共用符号.svg」的可复用矢量符号 ──

export function guideStepDotSvg(state: 'done' | 'now' | 'later'): string {
  if (state === 'done') {
    return `<svg class="guide-dot-svg is-done" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="3.3" fill="#3f8777" stroke="#276659" stroke-width="0.55"/><path d="m2.25 4 1.1 1.15 2.2-2.35" fill="none" stroke="#fff7da" stroke-width="1.05" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  if (state === 'now') {
    return `<svg class="guide-dot-svg is-now" viewBox="0 0 19 8" aria-hidden="true"><rect x="0.5" y="0.7" width="18" height="6.4" rx="3.2" fill="#df792f" stroke="#b05c28" stroke-width="0.65"/><path d="M4 2.05h10.4" fill="none" stroke="#ffc574" stroke-width="1.05" stroke-linecap="round"/></svg>`;
  }
  return `<svg class="guide-dot-svg is-later" viewBox="0 0 8 8" aria-hidden="true"><circle cx="4" cy="4" r="2.85" fill="#ead7b7" stroke="#bca584" stroke-width="0.75"/></svg>`;
}

export function guideChevronSvg(dir: 'left' | 'right', color: string, extraClass = ''): string {
  const flip = dir === 'left' ? ' transform="translate(14 0) scale(-1 1)"' : '';
  return `<svg class="guide-sym-chevron ${extraClass}" viewBox="0 0 14 16" style="color:${color}" aria-hidden="true"><g${flip}><path d="M2.9 1.7Q2 1.1 2 2.6v10.8q0 1.5 1 .9l8.7-5.4q1.2-.9 0-1.8Z" fill="currentColor"/><path d="M3.3 3.2 10 7.2" fill="none" stroke="#fff2c9" stroke-opacity=".55" stroke-width="1.1" stroke-linecap="round"/></g></svg>`;
}

export function guideSwapSvg(color = '#2b7774'): string {
  return `<svg class="guide-sym-swap" viewBox="0 0 18 16" style="color:${color}" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 4.5h13l-3-2.7M15.8 11.5H3l3 2.7"/></g></svg>`;
}

export function unlockSparkSvg(): string {
  return `<svg class="hud-unlock-spark" viewBox="0 0 18 17" aria-hidden="true"><path d="M7.5 1.5 9.4 6.2 14 8.1 9.4 10.1 7.5 15 5.6 10.1 1 8.1 5.6 6.2Z" fill="#f4b648" stroke="#9c632e" stroke-width="0.9" stroke-linejoin="round"/><path d="M14.9 1.2 15.7 3.1 17.5 3.8 15.7 4.6 14.9 6.4 14.2 4.6 12.4 3.8 14.2 3.1Z" fill="#ac762e"/></svg>`;
}

export function timerUrgentRaysSvg(): string {
  return `<svg class="hud-timer-urgent-rays" viewBox="0 0 34 28" aria-hidden="true"><path d="M3.6 8.4 1.5 6.2m6.3-1.3L6.5 2.1m21.9 4.3 2-2" fill="none" stroke="#b64b30" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}

export type UiGlyphKind =
  | 'fire'
  | 'shield'
  | 'bread'
  | 'basket'
  | 'party'
  | 'sparkle'
  | 'battery'
  | 'orange'
  | 'video'
  | 'cat'
  | 'paw'
  | 'fish'
  | 'bolt'
  | 'trophy'
  | 'barrier'
  | 'houses'
  | 'eyes'
  | 'storm'
  | 'star'
  | 'sunrise'
  | 'sun'
  | 'sunset'
  | 'moon'
  | 'leaf'
  | 'net'
  | 'scroll'
  | 'calendar'
  | 'magnet';

const UI_GLYPH_BODY: Record<UiGlyphKind, string> = {
  fire: '<path d="M12.6 2.2c.6 3.5-2.1 5.4-2.1 8.1 0 1.4.9 2.4 2 2.4 1.4 0 2.1-1.3 2-3.4 2.4 1.7 3.9 4.2 3.9 6.8a6.4 6.4 0 0 1-12.8 0c0-4.2 2.9-8 7-13.9Z" fill="#ff7d3b" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 11.4c.5 1.8-.9 2.9-.9 4.4a2.9 2.9 0 0 0 5.8 0c0-1.9-1.1-3.4-2.8-4.4-.1 1-.7 1.7-1.4 1.7-.5 0-.8-.5-.7-1.7Z" fill="#ffe174"/>',
  shield: '<path d="M12 2.5 19.5 5.4v5.8c0 4.9-3.2 8.7-7.5 10.3C7.7 19.9 4.5 16.1 4.5 11.2V5.4L12 2.5Z" fill="#5fc497" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="m8.8 11.9 2.2 2.2 4.3-4.6" fill="none" stroke="#fff9e8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  bread: '<g transform="rotate(-24 12 12)"><rect x="3" y="8" width="18" height="8" rx="4" fill="#df9b47" stroke="#5b3b24" stroke-width="1.8"/><path d="M7.5 8.6 9.3 13m2.9-4.4 1.8 4.4m2.9-4.4 1.7 4.4" fill="none" stroke="#ffe5aa" stroke-width="1.7" stroke-linecap="round"/></g>',
  basket: '<path d="M5 10.5h14l-1.5 8.5a2 2 0 0 1-2 1.6H8.5a2 2 0 0 1-2-1.6L5 10.5Z" fill="#dfa255" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="M3.8 8.8h16.4v2.4H3.8z" rx="1.2" fill="#f3be6f" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/><path d="M8.5 8.8c0-2.6 1.5-4.3 3.5-4.3s3.5 1.7 3.5 4.3" fill="none" stroke="#5b3b24" stroke-width="1.8" stroke-linecap="round"/><path d="M9 14h6m-5.5 3h5" fill="none" stroke="#8e541c" stroke-width="1.5" stroke-linecap="round"/>',
  party: '<path d="m4.5 19.5 3.6-10.2 6.6 6.6-10.2 3.6Z" fill="#f5a73b" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="M12.5 6.5c.9-1.8 2.6-2.8 4.4-2.8M16.4 10.5c1.8-.3 3.3.4 4.1 1.7M9.6 3.5l.6 1.9M19.8 5.2l-1.6 1.3" fill="none" stroke="#e4573d" stroke-width="1.8" stroke-linecap="round"/>',
  sparkle: '<path d="M11 2.4 13.1 8.4l6 2.1-6 2.1L11 18.6l-2.1-6-6-2.1 6-2.1Z" fill="#ffd25a" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/><path d="M18.6 3.5 19.4 5.5l2 .8-2 .8-.8 2-.8-2-2-.8 2-.8Z" fill="#fff2b2" stroke="#5b3b24" stroke-width="1.1" stroke-linejoin="round"/>',
  battery: '<rect x="5" y="6" width="14" height="14" rx="3" fill="#fff4d6" stroke="#5b3b24" stroke-width="1.8"/><path d="M9.2 3.5h5.6v2.5H9.2z" fill="#d99a4e" stroke="#5b3b24" stroke-width="1.6" stroke-linejoin="round"/><rect x="7.5" y="10" width="9" height="7.5" rx="1.5" fill="#59b989"/><path d="M12.8 9.4 10.3 13.5h2.2l-.7 3.3 2.8-4.1h-2.2z" fill="#ffe164" stroke="#5b3b24" stroke-width="0.9" stroke-linejoin="round"/>',
  orange: '<circle cx="12" cy="13.5" r="7" fill="#f58a2d" stroke="#5b3b24" stroke-width="1.8"/><path d="M12 6.5c0-1.6.9-2.8 2.4-3.3M12 6.5c1.6-1.4 3.4-1.5 4.8-.6-1.1 1.4-2.8 1.7-4.8.6Z" fill="#63b56c" stroke="#5b3b24" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="9.6" cy="11.2" r="1.1" fill="#ffd79a"/>',
  video: '<rect x="3.5" y="7" width="17" height="12.5" rx="2.8" fill="#ffeec8" stroke="#5b3b24" stroke-width="1.8"/><path d="M3.5 10.2h17M7 7l1.8 3.2m3.8-3.2 1.8 3.2m3.6-3.2 1.5 2.7" fill="none" stroke="#5b3b24" stroke-width="1.6" stroke-linecap="round"/><path d="M10.4 12.6v4.6l4.1-2.3-4.1-2.3Z" fill="#e67e28" stroke="#5b3b24" stroke-width="1.3" stroke-linejoin="round"/>',
  cat: '<path d="M5.2 9.5 4.4 4.2l4.2 2.4a8.2 8.2 0 0 1 6.8 0l4.2-2.4-.8 5.3a6.5 6.5 0 0 1 1 3.5c0 3.7-3.4 6.5-7.8 6.5S4.2 16.7 4.2 13c0-1.3.4-2.5 1-3.5Z" fill="#f59a45" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><ellipse cx="12" cy="15.2" rx="4.2" ry="2.8" fill="#fff3dc"/><circle cx="9.2" cy="12" r="1.1" fill="#5b3b24"/><circle cx="14.8" cy="12" r="1.1" fill="#5b3b24"/><polygon points="12,13.3 11,14.5 13,14.5" fill="#e97982"/>',
  paw: '<ellipse cx="12" cy="15.4" rx="4.6" ry="3.6" fill="#fff2d9" stroke="#5b3b24" stroke-width="1.7"/><circle cx="6.2" cy="10.4" r="2" fill="#f3ad61" stroke="#5b3b24" stroke-width="1.5"/><circle cx="9.8" cy="7.2" r="2.1" fill="#f3ad61" stroke="#5b3b24" stroke-width="1.5"/><circle cx="14.4" cy="7.2" r="2.1" fill="#f3ad61" stroke="#5b3b24" stroke-width="1.5"/><circle cx="17.8" cy="10.4" r="2" fill="#f3ad61" stroke="#5b3b24" stroke-width="1.5"/>',
  fish: '<path d="M17.2 12 21 8.5v7L17.2 12Z" fill="#53b3df" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/><ellipse cx="11" cy="12" rx="7" ry="4.8" fill="#7fd2f2" stroke="#5b3b24" stroke-width="1.8"/><circle cx="7.4" cy="11.2" r="1.1" fill="#5b3b24"/><path d="M11.8 10.2c1 1.1 1 2.5 0 3.6" fill="none" stroke="#fff9eb" stroke-width="1.5" stroke-linecap="round"/>',
  bolt: '<path d="M13.5 2.5 6.2 13h5l-1 8.5 7.6-10.7h-5.1L13.5 2.5Z" fill="#ffd24c" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/>',
  trophy: '<path d="M7 4.5h10v5.5a5 5 0 0 1-10 0V4.5Z" fill="#ffd04f" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 6.2H4.2v1.8A3 3 0 0 0 7 11M17 6.2h2.8V8A3 3 0 0 1 17 11" fill="none" stroke="#5b3b24" stroke-width="1.7" stroke-linecap="round"/><path d="M12 15v3.5m-3.6 1.2h7.2" fill="none" stroke="#5b3b24" stroke-width="1.9" stroke-linecap="round"/>',
  barrier: '<rect x="3.5" y="7.5" width="17" height="5" rx="1.5" fill="#fff3dd" stroke="#5b3b24" stroke-width="1.7"/><path d="m7.2 7.5-1.5 5m6.8-5-1.5 5m6.8-5-1.5 5" stroke="#e4573d" stroke-width="2.1"/><path d="M6.8 12.5v7M17.2 12.5v7" stroke="#5b3b24" stroke-width="2" stroke-linecap="round"/>',
  houses: '<path d="M3.5 12.5 8.5 8l5 4.5V19h-10v-6.5Z" fill="#fff2d6" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/><path d="M2.5 12.5 8.5 7l6 5.5" fill="none" stroke="#d8683a" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.5 10.8 17 6.8l4.5 4V19h-9v-8.2Z" fill="#fde3b2" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/>',
  eyes: '<ellipse cx="8" cy="12" rx="3.8" ry="5" fill="#fffdf6" stroke="#5b3b24" stroke-width="1.7"/><ellipse cx="16" cy="12" rx="3.8" ry="5" fill="#fffdf6" stroke="#5b3b24" stroke-width="1.7"/><circle cx="9" cy="12.5" r="1.8" fill="#5b3b24"/><circle cx="17" cy="12.5" r="1.8" fill="#5b3b24"/>',
  storm: '<path d="M7.5 14h9.2a3.3 3.3 0 0 0 .4-6.6 4.6 4.6 0 0 0-8.8-1A3.6 3.6 0 0 0 7.5 14Z" fill="#dcebf7" stroke="#5b3b24" stroke-width="1.7" stroke-linejoin="round"/><path d="m12.8 13-2.3 3.8h2l-.7 3.7 3.1-4.5h-2Z" fill="#ffd24c" stroke="#5b3b24" stroke-width="1.2" stroke-linejoin="round"/>',
  star: '<path d="m12 3 2.6 5.4 6 .8-4.3 4.2 1 6L12 16.5 6.7 19.4l1-6L3.4 9.2l6-.8L12 3Z" fill="#ffd24c" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/>',
  sunrise: '<path d="M4 16.5h16" stroke="#5b3b24" stroke-width="1.8" stroke-linecap="round"/><path d="M7.2 16.5a4.8 4.8 0 0 1 9.6 0" fill="#ffbe4f" stroke="#5b3b24" stroke-width="1.7"/><path d="M12 6.5v2.2m-5.6.3 1.5 1.5m9.7-1.5-1.5 1.5" stroke="#e8872c" stroke-width="1.8" stroke-linecap="round"/>',
  sun: '<circle cx="12" cy="12" r="4.5" fill="#ffca4f" stroke="#5b3b24" stroke-width="1.7"/><path d="M12 3.5v2m0 13v2M3.5 12h2m13 0h2m-14-6 1.4 1.4m8.2 8.2 1.4 1.4m0-11-1.4 1.4m-8.2 8.2-1.4 1.4" stroke="#e8872c" stroke-width="1.7" stroke-linecap="round"/>',
  sunset: '<path d="M4 16.5h16" stroke="#5b3b24" stroke-width="1.8" stroke-linecap="round"/><path d="M7.2 16.5a4.8 4.8 0 0 1 9.6 0" fill="#f37c42" stroke="#5b3b24" stroke-width="1.7"/><path d="M12 10.5V7m0 3.5-2-2m2 2 2-2" stroke="#d95b2b" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  moon: '<path d="M15.8 14.8a6 6 0 0 1-6.6-9.4 6.5 6.5 0 1 0 9.4 6.6 5.9 5.9 0 0 1-2.8 2.8Z" fill="#ffe17d" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/>',
  leaf: '<path d="M5.5 18.5C5.2 10.6 10.6 5.2 19 4.8c-.4 8.2-5.6 13.5-13.5 13.7Z" fill="#6fcf88" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/><path d="M5.5 18.5c3.5-3.8 7.1-7.4 11-11" fill="none" stroke="#fff6d6" stroke-width="1.6" stroke-linecap="round"/>',
  net: '<circle cx="12" cy="12" r="7.8" fill="rgba(255,232,198,0.22)" stroke="#5b3b24" stroke-width="1.8"/><path d="M6.6 8.2h10.8M5.4 12h13.2M6.6 15.8h10.8M8.2 6.6v10.8M12 5.4v13.2M15.8 6.6v10.8" fill="none" stroke="#d95f36" stroke-width="1.4" stroke-linecap="round"/>',
  scroll: '<rect x="5" y="4.5" width="14" height="15" rx="3" fill="#fff2d2" stroke="#5b3b24" stroke-width="1.8"/><path d="M4.5 7h15M8.5 11h7M8.5 14.5h5" fill="none" stroke="#b97532" stroke-width="1.7" stroke-linecap="round"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="3" fill="#fff8e8" stroke="#5b3b24" stroke-width="1.8"/><path d="M4 10h16" stroke="#5b3b24" stroke-width="1.7"/><path d="M8.5 3.5v3.2M15.5 3.5v3.2" stroke="#5b3b24" stroke-width="1.9" stroke-linecap="round"/><rect x="8.5" y="12.5" width="7" height="4.5" rx="1.2" fill="#ea7b46"/>',
  magnet: '<path d="M6.5 6.5v6a5.5 5.5 0 0 0 11 0v-6" fill="none" stroke="#e4573d" stroke-width="4.4" stroke-linecap="butt"/><path d="M6.5 6.5v6a5.5 5.5 0 0 0 11 0v-6" fill="none" stroke="#5b3b24" stroke-width="1.3" stroke-linecap="round"/><rect x="4.3" y="4" width="4.4" height="3.2" rx="1" fill="#edf4f8" stroke="#5b3b24" stroke-width="1.3"/><rect x="15.3" y="4" width="4.4" height="3.2" rx="1" fill="#edf4f8" stroke="#5b3b24" stroke-width="1.3"/>',
};

export function uiGlyphSvg(kind: UiGlyphKind, extraClass = ''): string {
  const cls = extraClass ? `ui-glyph-svg ui-glyph-${kind} ${extraClass}` : `ui-glyph-svg ui-glyph-${kind}`;
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${UI_GLYPH_BODY[kind]}</svg>`;
}

export function globeIconSvg(extraClass = ''): string {
  const cls = extraClass ? `hud-globe-svg ${extraClass}` : 'hud-globe-svg';
  return `<svg class="${cls}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.2" fill="#63b8d6" stroke="#6b4118" stroke-width="1.7"/><ellipse cx="10" cy="10" rx="4.1" ry="8.1" fill="none" stroke="#fff8e3" stroke-width="1.4"/><path d="M2.4 10h15.2M3.8 6.2h12.4M3.8 13.8h12.4" fill="none" stroke="#fff8e3" stroke-width="1.25" stroke-linecap="round"/><circle cx="10" cy="10" r="8.2" fill="none" stroke="#6b4118" stroke-width="1.7"/></svg>`;
}

export function hudCueArrowSvg(side: 'left' | 'right' | 'rear' | 'top' | 'center'): string {
  const path =
    side === 'left'
      ? 'M14 4.2 5.5 10 14 15.8Z'
      : side === 'right'
        ? 'M6 4.2 14.5 10 6 15.8Z'
        : 'M4.2 6 10 14.5 15.8 6Z';
  return `<svg class="audio-cue-arr-svg" viewBox="0 0 20 20" aria-hidden="true"><path d="${path}" fill="#fff7da" stroke="#5b3b24" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}
