import { getUiStage } from '../display/ui-stage';
import { L } from '../i18n';
import type { ActiveInputDevice } from '../input/input-layer';
import { WALL_CUE_END, WALL_CUE_GO_AT, WALL_WINDOW, type WallKey, type WallNote } from '../sfx';
import { hudIconHtml } from './hud-art';
import './wall-rhythm.css';

const LINE = 12; // 百分比；所有箭头的中心在到拍瞬间和竖线重合。
const VISIBLE_TICKS = 8;

function arrowSvgHtml(dir: WallKey, cls = 'wr-arrow-svg'): string {
  const rot = dir === 'right' ? 0 : dir === 'down' ? 90 : dir === 'left' ? 180 : -90;
  return `<svg class="${cls}" viewBox="0 0 36 36" aria-hidden="true" style="transform:rotate(${rot}deg)"><path d="M5 18H28M20 9L29 18L20 27" fill="none" stroke="currentColor" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function escapeHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderCueRichHtml(text: string): string {
  if (!text) return '';
  let html = escapeHtml(text);
  html = html.replace(/←/g, `${arrowSvgHtml('left', 'wr-cue-arrow-svg')}<span class="sr-only">${L('左', 'Left')}</span>`);
  html = html.replace(/→/g, `${arrowSvgHtml('right', 'wr-cue-arrow-svg')}<span class="sr-only">${L('右', 'Right')}</span>`);
  html = html.replace(/↑/g, `${arrowSvgHtml('up', 'wr-cue-arrow-svg')}<span class="sr-only">${L('上', 'Up')}</span>`);
  html = html.replace(/↓/g, `${arrowSvgHtml('down', 'wr-cue-arrow-svg')}<span class="sr-only">${L('下', 'Down')}</span>`);
  return html;
}

export interface WallBeatKeyHints {
  left?: string;
  right?: string;
  up?: string;
  down?: string;
}

function waitPromptForKey(
  key: WallKey,
  device: ActiveInputDevice,
  special?: WallNote['special'],
  keyHints?: WallBeatKeyHints,
): string {
  if (special === 'cross') {
    const dir = key === 'right' ? (keyHints?.right ?? '→') : (keyHints?.left ?? '←');
    if (device === 'xbox' || device === 'playstation') return L(`按住 ${dir} 不放滑绳跨街！`, `Hold ${dir} Cross Rope!`);
    return L(`按住 ${dir} 不放滑绳跨街！`, `Hold ${dir} Cross Rope!`);
  }
  if (special === 'rope_up') {
    if (device === 'xbox') return L('松手点 ↑ / Y 越床单！', 'Release & Tap ↑ / Y!');
    if (device === 'playstation') return L('松手点 ↑ / △ 越床单！', 'Release & Tap ↑ / △!');
    const upK = keyHints?.up ?? '↑';
    return L(`松手点 ${upK} 越床单！`, `Release & Tap ${upK}!`);
  }
  if (device === 'xbox') {
    if (key === 'left') return L('按 ← / X 左移', 'Tap ← / X');
    if (key === 'right') return L('按 → / B 右移', 'Tap → / B');
    if (key === 'up') return L('按 ↑ / Y 跳栏！', 'Tap ↑ / Y Jump!');
    return L('按 ↓ / A 送鱼！', 'Tap ↓ / A Bank!');
  }
  if (device === 'playstation') {
    if (key === 'left') return L('按 ← / □ 左移', 'Tap ← / □');
    if (key === 'right') return L('按 → / ○ 右移', 'Tap → / ○');
    if (key === 'up') return L('按 ↑ / △ 跳栏！', 'Tap ↑ / △ Jump!');
    return L('按 ↓ / ✕ 送鱼！', 'Tap ↓ / ✕ Bank!');
  }
  if (key === 'left') {
    const k = keyHints?.left ?? '←';
    return L(`按 ${k} 左移`, `Tap ${k}`);
  }
  if (key === 'right') {
    const k = keyHints?.right ?? '→';
    return L(`按 ${k} 右移`, `Tap ${k}`);
  }
  if (key === 'up') {
    const k = keyHints?.up ?? '↑';
    return L(`按 ${k} 跳栏！`, `Tap ${k} Jump!`);
  }
  const dk = keyHints?.down ?? '↓';
  return L(`按 ${dk} 送鱼！`, `Tap ${dk} Bank!`);
}

function buildHelpText(
  tutorialMode: boolean,
  mobile: boolean,
  device: ActiveInputDevice,
  dropHintKey?: string,
): string {
  const key = mobile
    ? '↓'
    : dropHintKey ||
      (device === 'playstation' ? '↓ / ✕' : device === 'xbox' ? '↓ / A' : '↓ / S');
  return tutorialMode
    ? device === 'xbox' || device === 'playstation'
      ? L(`慢动作教学：按完节拍存鱼 · 随时 ${key} 提前下墙保鱼`, `Slow-mo: finish beats to bank · ${key} drops early & keeps fish`)
      : L(`慢动作教学：按完黄线存鱼 · 随时 ${key} 提前下墙保鱼`, `Slow-mo: finish beats to bank · ${key} drops early & keeps fish`)
    : L(`按完节拍存鱼 · 随时按 ${key} 或点下墙保鱼不眩晕`, `Finish beats to bank · ${key} or Drop keeps fish safely`);
}

function ariaForKey(key: WallKey): string {
  if (key === 'left') return L('墙头向左移动', 'Move left on wall');
  if (key === 'right') return L('墙头向右移动', 'Move right on wall');
  if (key === 'up') return L('起跳越过横栏', 'Jump over barrier');
  return L('末拍存鱼并下墙', 'Bank fish and drop on the final beat');
}

interface CarriageView {
  root: HTMLElement;
  btn: HTMLButtonElement;
  tail: HTMLElement | null;
  fill: HTMLElement | null;
  baseTailPct: number;
}

/** 只在一次上墙期间挂载；沿用同一个 HUD 层，无自建渲染或计时循环。 */
export class WallRhythmHud {
  private readonly root = document.createElement('div');
  private readonly rail: HTMLElement;
  private readonly cue: HTMLElement;
  private readonly counter: HTMLElement;
  private readonly helpEl: HTMLElement;
  private device: ActiveInputDevice;
  private dropHintKey?: string;
  private keyHints?: WallBeatKeyHints;
  private views: CarriageView[] = [];
  private responseUntil = -1;
  private response = '';
  private nudgeUntil = -1;
  private nudgeProtectedUntil = -1;
  private nudgeText = '';

  constructor(
    private readonly mobile: boolean,
    private readonly tickSeconds: number,
    private readonly tutorialMode: boolean,
    private readonly onKey: (key: WallKey, eventTime: number) => void,
    dropHintKey?: string,
    initialDevice: ActiveInputDevice = 'keyboard',
    private readonly onKeyRelease?: (key: WallKey) => void,
    initialKeyHints?: WallBeatKeyHints,
  ) {
    this.device = initialDevice;
    this.dropHintKey = dropHintKey;
    this.keyHints = initialKeyHints;
    this.root.className = `wall-rhythm${mobile ? ' wall-rhythm-mobile' : ''}${tutorialMode ? ' wall-rhythm-tutorial' : ''}`;
    this.root.dataset.qa = 'wall-rhythm';
    const help = buildHelpText(tutorialMode, mobile, initialDevice, dropHintKey);
    this.root.innerHTML = `<div class="wr-cue" role="status" aria-live="polite" aria-atomic="true"></div><div class="wr-board"><div class="wr-head"><b>${hudIconHtml('bolt')} ${L('墙头节拍', 'WALL BEAT')}</b><span>${help}</span><strong></strong></div><div class="wr-rail"><i class="wr-line"></i></div></div>`;
    this.rail = this.root.querySelector('.wr-rail')!;
    this.cue = this.root.querySelector('.wr-cue')!;
    this.counter = this.root.querySelector('.wr-head strong')!;
    this.helpEl = this.root.querySelector('.wr-head span')!;
    getUiStage().layer('hud').append(this.root);
  }

  setInputDevice(device: ActiveInputDevice, dropHintKey?: string, keyHints?: WallBeatKeyHints): void {
    const hintsChanged =
      this.keyHints?.left !== keyHints?.left ||
      this.keyHints?.right !== keyHints?.right ||
      this.keyHints?.up !== keyHints?.up ||
      this.keyHints?.down !== keyHints?.down;
    if (this.device === device && this.dropHintKey === dropHintKey && !hintsChanged) return;
    this.device = device;
    this.dropHintKey = dropHintKey;
    this.keyHints = keyHints;
    this.helpEl.textContent = buildHelpText(this.tutorialMode, this.mobile, device, dropHintKey);
  }

  batch(notes: readonly WallNote[]): void {
    for (const v of this.views) v.root.remove();
    const travel = VISIBLE_TICKS * this.tickSeconds;
    this.views = notes.map(note => {
      const el = document.createElement('div');
      el.className = 'wr-carriage';
      el.dataset.key = note.key;
      el.dataset.tick = String(note.tick);
      if (note.special) el.dataset.special = note.special;
      const isHold = note.special === 'cross' && Boolean(note.holdDuration && note.holdDuration > 0);
      let baseTailPct = 0;
      let tail: HTMLElement | null = null;
      let fill: HTMLElement | null = null;
      if (isHold && note.holdDuration) {
        el.dataset.hold = '1';
        baseTailPct = (note.holdDuration / travel) * (92 - LINE);
        tail = document.createElement('span');
        tail.className = 'wr-hold-tail';
        tail.style.width = `${baseTailPct.toFixed(3)}%`;
        fill = document.createElement('i');
        fill.className = 'wr-hold-fill';
        const endKnob = document.createElement('b');
        endKnob.className = 'wr-hold-end';
        tail.append(fill, endKnob);
        el.append(tail);
      }

      const cap = document.createElement('button');
      cap.type = 'button';
      cap.tabIndex = -1;
      const baseAria = ariaForKey(note.key);
      cap.setAttribute(
        'aria-label',
        note.special === 'cross'
          ? L('长按沿晾衣绳跨街甩开追兵并清除对侧通电', 'Hold to cross clothesline and clear opposite wall')
          : note.special === 'rope_up'
            ? L('松手起跳越过晾衣绳大床单', 'Release and hop over clothesline sheet')
            : baseAria,
      );
      let pointerHeld = false;
      const release = (): void => {
        if (!pointerHeld) return;
        pointerHeld = false;
        this.onKeyRelease?.(note.key);
      };
      cap.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        pointerHeld = true;
        try {
          cap.setPointerCapture(event.pointerId);
        } catch {
          /* ignore */
        }
        this.onKey(note.key, event.timeStamp);
      });
      cap.addEventListener('pointerup', release);
      cap.addEventListener('pointercancel', release);
      cap.addEventListener('lostpointercapture', release);
      cap.addEventListener('click', event => {
        if (!event.detail) this.onKey(note.key, event.timeStamp);
      });
      cap.innerHTML = arrowSvgHtml(note.key, 'wr-btn-arrow-svg');
      if (isHold) {
        const badge = document.createElement('span');
        badge.className = 'wr-hold-badge';
        badge.textContent = L('按住', 'HOLD');
        cap.append(badge);
      }
      el.append(cap);
      this.rail.append(el);
      return { root: el, btn: cap, tail, fill, baseTailPct };
    });
  }

  hit(time: number, perfect: boolean): void {
    this.responseUntil = time + 0.30;
    this.response = perfect ? L('正中！', 'PERFECT!') : L('合拍！', 'ON BEAT!');
    if (performance.now() * 0.001 >= this.nudgeProtectedUntil) {
      this.nudgeUntil = -1;
    }
  }

  nudge(realTimeSec: number, text: string, durationSec = 1.35, protectSec = 0.75): void {
    this.nudgeText = text;
    this.nudgeUntil = realTimeSec + durationSec;
    this.nudgeProtectedUntil = realTimeSec + protectSec;
    if (this.lastCueText !== text || this.cue.dataset.state !== 'nudge') {
      this.lastCueText = text;
      this.cue.innerHTML = renderCueRichHtml(text);
      this.cue.dataset.state = 'nudge';
      this.cue.classList.remove('wr-cue-pop');
      void this.cue.offsetWidth;
      this.cue.classList.add('wr-cue-pop');
    }
  }

  private lastCueText = '';

  draw(
    notes: readonly WallNote[],
    cursor: number,
    time: number,
    combo: number,
    opts?: {
      tutorial?: boolean;
      waiting?: boolean;
      windowSec?: number;
      holdingIndex?: number;
      holdProgress?: number;
      ropePhase?: 'none' | 'holding' | 'await_jump' | 'vaulting' | 'done' | 'aborted';
    },
  ): void {
    const nowSec = performance.now() * 0.001;
    const waiting = Boolean(opts?.waiting);
    const win = opts?.windowSec ?? WALL_WINDOW;
    const holdingIndex = opts?.holdingIndex ?? -1;
    const holdProgress = Math.max(0, Math.min(1, opts?.holdProgress ?? 0));
    const ropePhase = opts?.ropePhase ?? 'none';
    const next = notes[cursor];
    let text: string;
    let state: string;
    if (nowSec < this.nudgeUntil) {
      text = this.nudgeText;
      state = 'nudge';
    } else if (waiting && next) {
      text = waitPromptForKey(next.key, this.device, next.special, this.keyHints);
      state = 'wait';
    } else if (ropePhase === 'holding' && holdingIndex >= 0 && notes[holdingIndex]) {
      const heldKey = notes[holdingIndex].key;
      const dir = heldKey === 'right' ? (this.keyHints?.right ?? '→') : (this.keyHints?.left ?? '←');
      text = L(`按住 ${dir} 滑行中…`, `HOLD ${dir}…`);
      state = 'cross';
    } else if (ropePhase === 'await_jump') {
      const upK = this.keyHints?.up ?? '↑';
      text = L(`松手点 ${upK} 越床单！`, `TAP ${upK} HOP SHEET!`);
      state = 'rope_up';
    } else if (time < this.responseUntil) {
      text = this.response;
      state = 'hit';
    } else if (time < WALL_CUE_GO_AT) {
      text = L('准备', 'Ready');
      state = 'ready';
    } else if (time < WALL_CUE_END) {
      text = L('开始！', 'GO!');
      state = 'go';
    } else if (next?.special === 'cross' && time >= next.time - 0.68) {
      const dir = next.key === 'right' ? (this.keyHints?.right ?? '→') : (this.keyHints?.left ?? '←');
      text = L(`长按 ${dir} 滑绳跨街！`, `HOLD ${dir} CROSS!`);
      state = 'cross';
    } else if (next?.special === 'rope_up' && time >= next.time - 0.45) {
      const upK = this.keyHints?.up ?? '↑';
      text = L(`松手点 ${upK} 越床单！`, `TAP ${upK} HOP SHEET!`);
      state = 'rope_up';
    } else {
      text = '';
      state = '';
    }
    if (this.lastCueText !== text || this.cue.dataset.state !== state) {
      this.lastCueText = text;
      this.cue.innerHTML = renderCueRichHtml(text);
      this.cue.dataset.state = state;
      this.cue.classList.remove('wr-cue-pop');
      void this.cue.offsetWidth;
      this.cue.classList.add('wr-cue-pop');
    }
    const comboText = combo ? `×${combo}` : '';
    if (this.counter.textContent !== comboText) this.counter.textContent = comboText;
    this.root.classList.toggle('wr-waiting', waiting);
    this.root.classList.toggle(
      'wr-in-window',
      waiting || ropePhase === 'holding' || (!!next && time >= next.time - win && time <= next.time + win),
    );
    const travel = VISIBLE_TICKS * this.tickSeconds;
    for (let i = 0; i < notes.length; i++) {
      const v = this.views[i];
      const isHolding = i === holdingIndex;
      v.root.hidden = i < cursor && !isHolding;
      v.root.classList.toggle('is-wait-target', waiting && i === cursor);
      v.root.classList.toggle('is-holding', isHolding);
      if (!v.root.hidden) {
        const rawPct = LINE + (notes[i].time - time) * (92 - LINE) / travel;
        const offsetPct = waiting && i === cursor ? Math.max(LINE, rawPct) : rawPct;
        v.root.style.transform = `translateX(${offsetPct.toFixed(3)}%)`;
        if (v.tail) {
          if (isHolding && offsetPct < LINE) {
            const clipPct = Math.max(0, Math.min(v.baseTailPct, LINE - offsetPct));
            v.btn.style.left = `${clipPct.toFixed(3)}%`;
            v.tail.style.left = `${clipPct.toFixed(3)}%`;
            v.tail.style.width = `${Math.max(0, v.baseTailPct - clipPct).toFixed(3)}%`;
          } else {
            v.btn.style.left = '';
            v.tail.style.left = '';
            v.tail.style.width = `${v.baseTailPct.toFixed(3)}%`;
          }
          if (v.fill) {
            v.fill.style.width = isHolding ? `${(holdProgress * 100).toFixed(1)}%` : '0%';
          }
        }
      }
    }
  }

  dispose(): void { this.root.remove(); }
}
