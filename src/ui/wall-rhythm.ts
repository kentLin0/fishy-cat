import { getUiStage } from '../display/ui-stage';
import { L } from '../i18n';
import { WALL_WINDOW, type WallKey, type WallNote } from '../sfx';
import { hudIconHtml } from './hud-art';
import './wall-rhythm.css';

const ARROW: Record<WallKey, string> = { left: '←', right: '→', up: '↑', down: '↓' };
const LINE = 12; // 百分比；所有箭头的中心在到拍瞬间和竖线重合。
const VISIBLE_TICKS = 8;

/** 只在一次上墙期间挂载；沿用同一个 HUD 层，无自建渲染或计时循环。 */
export class WallRhythmHud {
  private readonly root = document.createElement('div');
  private readonly rail: HTMLElement;
  private readonly cue: HTMLElement;
  private readonly counter: HTMLElement;
  private views: HTMLElement[] = [];
  private responseUntil = -1;
  private response = '';

  constructor(mobile: boolean, private readonly tickSeconds: number, private readonly onDrop: (eventTime: number) => void, private readonly stage: boolean) {
    this.root.className = `wall-rhythm${mobile ? ' wall-rhythm-mobile' : ''}`;
    this.root.dataset.qa = 'wall-rhythm';
    const key = mobile ? '↓' : '↓ / S';
    const help = stage
      ? L(`末拍 ${key} 存鱼，早按或漏按会晕`, `Bank on final ${key}. Early or late: stun`)
      : L(`末拍 ${key} 下墙，早按或漏按会晕`, `Drop on final ${key}. Early or late: stun`);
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
      const cap = document.createElement(note.key === 'down' ? 'button' : 'b');
      if (cap instanceof HTMLButtonElement) {
        cap.type = 'button';
        cap.setAttribute('aria-label', this.stage ? L('末拍存鱼并下墙', 'Bank fish and drop on the final beat') : L('末拍下墙', 'Drop on the final beat'));
        cap.addEventListener('pointerdown', event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          this.onDrop(event.timeStamp);
        });
        cap.addEventListener('click', event => { if (!event.detail) this.onDrop(event.timeStamp); });
      }
      cap.textContent = ARROW[note.key];
      el.append(cap);
      this.rail.append(el);
      return el;
    });
  }

  hit(time: number, perfect: boolean): void {
    this.responseUntil = time + 0.30;
    this.response = perfect ? L('正中！', 'PERFECT!') : L('合拍！', 'ON BEAT!');
  }

  draw(notes: readonly WallNote[], cursor: number, time: number, combo: number): void {
    // 固定英文口令（不随语言切换）：Ready（一拍）→ GO（第一箭前一拍）→ 命中提示；状态变化时弹一下。
    const goAt = Math.max(0, notes[0].time - 2 * this.tickSeconds);
    let text: string; let state: string;
    if (time < this.responseUntil) { text = this.response; state = 'hit'; }
    else if (time < goAt) { text = 'Ready'; state = 'ready'; }
    else if (time < notes[0].time + WALL_WINDOW) { text = 'GO'; state = 'go'; }
    else { text = ''; state = ''; }
    if (this.cue.textContent !== text) {
      this.cue.textContent = text;
      this.cue.dataset.state = state;
      this.cue.classList.remove('wr-cue-pop');
      void this.cue.offsetWidth;
      this.cue.classList.add('wr-cue-pop');
    }
    const comboText = combo ? `×${combo}` : '';
    if (this.counter.textContent !== comboText) this.counter.textContent = comboText;
    const next = notes[cursor];
    this.root.classList.toggle('wr-in-window', !!next && time >= next.time - WALL_WINDOW && time <= next.time + WALL_WINDOW);
    const travel = VISIBLE_TICKS * this.tickSeconds;
    for (let i = 0; i < notes.length; i++) {
      const el = this.views[i];
      el.hidden = i < cursor;
      if (!el.hidden) el.style.transform = `translateX(${(LINE + (notes[i].time - time) * (92 - LINE) / travel).toFixed(3)}%)`;
    }
  }

  dispose(): void { this.root.remove(); }
}
