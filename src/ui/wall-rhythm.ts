import { getUiStage } from '../display/ui-stage';
import { L } from '../i18n';
import { WALL_CUE_END, WALL_CUE_GO_AT, WALL_WINDOW, type WallKey, type WallNote } from '../sfx';
import { hudIconHtml } from './hud-art';
import './wall-rhythm.css';

const ARROW: Record<WallKey, string> = { left: '←', right: '→', up: '↑', down: '↓' };
const LINE = 12; // 百分比；所有箭头的中心在到拍瞬间和竖线重合。
const VISIBLE_TICKS = 8;

function waitPromptForKey(key: WallKey): string {
  if (key === 'left') return L('按 ← 左移', 'Tap ←');
  if (key === 'right') return L('按 → 右移', 'Tap →');
  if (key === 'up') return L('按 ↑ 跳栏！', 'Tap ↑ Jump!');
  return L('按 ↓ 送鱼！', 'Tap ↓ Bank!');
}

function ariaForKey(key: WallKey): string {
  if (key === 'left') return L('墙头向左移动', 'Move left on wall');
  if (key === 'right') return L('墙头向右移动', 'Move right on wall');
  if (key === 'up') return L('起跳越过横栏', 'Jump over barrier');
  return L('末拍存鱼并下墙', 'Bank fish and drop on the final beat');
}

/** 只在一次上墙期间挂载；沿用同一个 HUD 层，无自建渲染或计时循环。 */
export class WallRhythmHud {
  private readonly root = document.createElement('div');
  private readonly rail: HTMLElement;
  private readonly cue: HTMLElement;
  private readonly counter: HTMLElement;
  private views: HTMLElement[] = [];
  private responseUntil = -1;
  private response = '';
  private nudgeUntil = -1;
  private nudgeText = '';

  constructor(
    mobile: boolean,
    private readonly tickSeconds: number,
    private readonly tutorialMode: boolean,
    private readonly onKey: (key: WallKey, eventTime: number) => void,
  ) {
    this.root.className = `wall-rhythm${mobile ? ' wall-rhythm-mobile' : ''}${tutorialMode ? ' wall-rhythm-tutorial' : ''}`;
    this.root.dataset.qa = 'wall-rhythm';
    const key = mobile ? '↓' : '↓ / S';
    const help = tutorialMode
      ? L('慢动作教学：箭头到黄线时按对应方向键', 'Slow-mo guide: tap the arrow at the gold line')
      : L(`末拍 ${key} 下墙存鱼，早按或漏按会晕`, `Bank and drop on final ${key}. Early or late: stun`);
    this.root.innerHTML = `<div class="wr-cue"></div><div class="wr-board"><div class="wr-head"><b>${hudIconHtml('bolt')} ${L('墙头节拍', 'WALL BEAT')}</b><span>${help}</span><strong></strong></div><div class="wr-rail"><i class="wr-line"></i></div></div>`;
    this.rail = this.root.querySelector('.wr-rail')!;
    this.cue = this.root.querySelector('.wr-cue')!;
    this.counter = this.root.querySelector('.wr-head strong')!;
    getUiStage().layer('hud').append(this.root);
  }

  batch(notes: readonly WallNote[]): void {
    for (const el of this.views) el.remove();
    this.views = notes.map(note => {
      const el = document.createElement('div');
      el.className = 'wr-carriage';
      el.dataset.key = note.key;
      el.dataset.tick = String(note.tick);
      const cap = document.createElement('button');
      cap.type = 'button';
      cap.setAttribute('aria-label', ariaForKey(note.key));
      cap.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        this.onKey(note.key, event.timeStamp);
      });
      cap.addEventListener('click', event => {
        if (!event.detail) this.onKey(note.key, event.timeStamp);
      });
      cap.textContent = ARROW[note.key];
      el.append(cap);
      this.rail.append(el);
      return el;
    });
  }

  hit(time: number, perfect: boolean): void {
    this.responseUntil = time + 0.30;
    this.response = perfect ? L('正中！', 'PERFECT!') : L('合拍！', 'ON BEAT!');
    this.nudgeUntil = -1;
  }

  nudge(realTimeSec: number, text: string): void {
    this.nudgeText = text;
    this.nudgeUntil = realTimeSec + 0.68;
  }

  draw(
    notes: readonly WallNote[],
    cursor: number,
    time: number,
    combo: number,
    opts?: { tutorial?: boolean; waiting?: boolean },
  ): void {
    const nowSec = performance.now() * 0.001;
    const waiting = Boolean(opts?.waiting);
    const next = notes[cursor];
    let text: string;
    let state: string;
    if (nowSec < this.nudgeUntil) {
      text = this.nudgeText;
      state = 'nudge';
    } else if (waiting && next) {
      text = waitPromptForKey(next.key);
      state = 'wait';
    } else if (time < this.responseUntil) {
      text = this.response;
      state = 'hit';
    } else if (time < WALL_CUE_GO_AT) {
      text = 'Ready';
      state = 'ready';
    } else if (time < WALL_CUE_END) {
      text = 'GO';
      state = 'go';
    } else {
      text = '';
      state = '';
    }
    if (this.cue.textContent !== text || this.cue.dataset.state !== state) {
      this.cue.textContent = text;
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
      waiting || (!!next && time >= next.time - WALL_WINDOW && time <= next.time + WALL_WINDOW),
    );
    const travel = VISIBLE_TICKS * this.tickSeconds;
    for (let i = 0; i < notes.length; i++) {
      const el = this.views[i];
      el.hidden = i < cursor;
      el.classList.toggle('is-wait-target', waiting && i === cursor);
      if (!el.hidden) {
        const rawPct = LINE + (notes[i].time - time) * (92 - LINE) / travel;
        const offsetPct = waiting && i === cursor ? Math.max(LINE, rawPct) : rawPct;
        el.style.transform = `translateX(${offsetPct.toFixed(3)}%)`;
      }
    }
  }

  dispose(): void { this.root.remove(); }
}
