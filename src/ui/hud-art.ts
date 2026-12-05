import fishIconUrl from '../assets/ui/hud/icons/fish.png';
import trophyIconUrl from '../assets/ui/hud/icons/trophy.png';
import boltIconUrl from '../assets/ui/hud/icons/bolt.png';
import clockIconUrl from '../assets/ui/hud/icons/clock.png';
import pawIconUrl from '../assets/ui/hud/icons/paw.png';
import angerIconUrl from '../assets/ui/hud/icons/anger.png';
import broomIconUrl from '../assets/ui/hud/icons/broom.png';
import wallIconUrl from '../assets/ui/hud/icons/wall.png';
import catIconUrl from '../assets/ui/hud/icons/cat.png';

import cardRectUrl from '../assets/ui/hud/frames/card-rect.png';
import cardCapsuleUrl from '../assets/ui/hud/frames/card-capsule.png';

import arrowUpUrl from '../assets/ui/hud/parts/arrow-up.png';
import arrowRightUrl from '../assets/ui/hud/parts/arrow-right.png';
import barTrackUrl from '../assets/ui/hud/parts/bar-track.png';
import barHeatUrl from '../assets/ui/hud/parts/bar-heat.png';
import barEscapeUrl from '../assets/ui/hud/parts/bar-escape.png';
import pillMintUrl from '../assets/ui/hud/parts/pill-mint.png';
import pillGoldUrl from '../assets/ui/hud/parts/pill-gold.png';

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

export function hudArrowHtml(dir: 'up' | 'right', extraClass = ''): string {
  const url = dir === 'up' ? HUD_PARTS.arrowUp : HUD_PARTS.arrowRight;
  const cls = extraClass ? `hud-art-arrow hud-art-arrow-${dir} ${extraClass}` : `hud-art-arrow hud-art-arrow-${dir}`;
  return `<img class="${cls}" src="${url}" alt="" draggable="false" />`;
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
