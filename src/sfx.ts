/**
 * 《猫咪出门》程序合成音效库。
 *
 * 只用振荡器、调频（FM）、滤波与预先合成的电火花脉冲，不用噪声呼啸、不用反镲；
 * 带音高的部分对齐背景音乐的 F 大调。所有函数只依赖传入的 BaseAudioContext 与输出节点：
 * 游戏里接实时 AudioContext 的音效总线播放，也能在 OfflineAudioContext 里离线渲染试听。
 */

export type CaughtKind = 'vendor' | 'pushed';

/** 原创墙头 DJ 的乐谱。一个小格是半拍；同一个音符驱动主旋律、判定线和横栏。 */
export type WallKey = 'left' | 'right' | 'up' | 'down';
export type WallNoteSpecial = 'cross' | 'rope_up';
export interface WallNote { key: WallKey; tick: number; time: number; special?: WallNoteSpecial; holdDuration?: number }
export const WALL_WINDOW = 0.22;
const WALL_FIRST_TICK = 2;

/** 一个小格是半拍。首关与无限模式 120 BPM，闯关每关增加 5 BPM。 */
export function wallTickSeconds(level: number): number {
  return 30 / (120 + 5 * Math.max(0, level - 1));
}

// 句点为休止。最后一次起跳与下墙相隔至少六格，最快关也能落稳再按末拍。
const WALL_HOOKS = ['LRU..R..D', 'RLU.L.R.D', 'LUR.L.U..R..D', 'RUL.R.L.D'] as const;
// 四句在同一档速度的音轨中各占 14 拍，渲染母带和游戏选段共用此布局。
// 新谱面的末拍 ↓ 在第 12 拍，之后留两拍收尾，音乐才能铺满整段上墙、不会在第一箭就断掉。
export const WALL_PHRASE_COUNT = WALL_HOOKS.length;
export const WALL_PHRASE_BEATS = 14;
const WALL_KEYS: Record<string, WallKey> = { L: 'left', R: 'right', U: 'up', D: 'down' };
const WALL_PITCH: Record<WallKey, number> = { left: 349.23, right: 440, up: 523.25, down: 261.63 };

export function wallPhrase(visit: number, tickSeconds: number): WallNote[] {
  const hook = WALL_HOOKS[visit % WALL_HOOKS.length];
  return Array.from(hook).flatMap((letter, i) => {
    const tick = WALL_FIRST_TICK + i;
    return letter === '.' ? [] : [{ key: WALL_KEYS[letter], tick, time: tick * tickSeconds }];
  });
}

// 第一箭从 0.55 至 0.75 秒开始，随后每两拍一个箭头，前 4 拍随机方向、末拍固定且唯一为 ↓。
const WALL_CHART_FIRST_TICK = 3;
const WALL_CHART_TICKS = [3, 7, 11, 15, 19] as const;
const WALL_RANDOM_KEYS: readonly WallKey[] = ['left', 'right', 'up'];
/** 预计算上墙计划缓冲队列容量（进关卡前填满 10 组，消费 1 组立即于队尾补 1 组） */
export const WALL_PLAN_QUEUE_SIZE = 10;
/** 墙头 ↑ 横栏摆在对应拍点后 0.42s（严密大于最大判定窗 0.315s，杜绝窗口未结束猫已撞栏或压哨来不及跃起） */
export const WALL_OBSTACLE_APPROACH_SEC = 0.42;
/** 跃过横栏顶点后统一 0.28s 利落落地（即使 165 BPM 连续两次 ↑ 也有足够落地缓冲） */
export const WALL_JUMP_FALL_SEC = 0.28;
/** 墙头 ↑ 跳跃最高相对墙顶高度（米） */
export const WALL_JUMP_APEX_HEIGHT = 2.65;
/** 两条口令均在上墙一秒内完成。 */
export const WALL_CUE_GO_AT = 0.4;
export const WALL_CUE_END = 0.95;

export interface WallChartPhraseOptions {
  /** 伪随机源（默认 Math.random；单测可注入固定序列） */
  rng?: () => number;
  /** 需要尽量避开的近期历史谱面键值（如 'left,right,up,left'），防连续上墙重样 */
  avoidPatterns?: ReadonlySet<string> | readonly string[];
  /** 教学模式保底至少包含 1 个 'up'（所在位置仍随机），确保新手能学到跳栏 */
  ensureUp?: boolean;
  /** 创意 B：跨街晾衣绳配置；若传入则将第 3 拍（slot 2）设为跨街方向音符 cross，可选第 4 拍（slot 3）为绳上跳床单 rope_up */
  clothesline?: { fromSide: 'left' | 'right'; withObstacle?: boolean };
}

/** 墙头箭头谱面：四拍准备起步，前 4 拍随机出现 ←/→/↑（防四连全同且避近期重样），第 5 拍唯一固定为 ↓ 存鱼下墙。 */
export function wallChartPhrase(
  _visit: number,
  tickSeconds: number,
  options: WallChartPhraseOptions = {},
): WallNote[] {
  const rawRng = options.rng ?? Math.random;
  const nextRand = (): number => {
    const v = rawRng();
    return Number.isFinite(v) ? Math.min(0.999999, Math.max(0, v)) : 0;
  };
  const avoidSet = options.avoidPatterns
    ? options.avoidPatterns instanceof Set
      ? options.avoidPatterns
      : new Set(options.avoidPatterns)
    : null;
  const ensureUp = Boolean(options.ensureUp);

  const buildCandidate = (): WallKey[] => {
    const keys: WallKey[] = [
      WALL_RANDOM_KEYS[Math.floor(nextRand() * 3)],
      WALL_RANDOM_KEYS[Math.floor(nextRand() * 3)],
      WALL_RANDOM_KEYS[Math.floor(nextRand() * 3)],
      WALL_RANDOM_KEYS[Math.floor(nextRand() * 3)],
    ];
    if (ensureUp && !keys.includes('up')) {
      keys[Math.floor(nextRand() * 4)] = 'up';
    }
    if (keys.every((k) => k === keys[0])) {
      const slotIdx = Math.floor(nextRand() * 4);
      const alts = WALL_RANDOM_KEYS.filter((k) => k !== keys[0]);
      keys[slotIdx] = alts[Math.floor(nextRand() * alts.length)];
    }
    return keys;
  };

  let chosen = buildCandidate();
  if (avoidSet && avoidSet.size > 0) {
    for (let attempt = 1; attempt < 6; attempt++) {
      if (!avoidSet.has(chosen.join(','))) break;
      chosen = buildCandidate();
    }
  }

  const clothesline = options.clothesline;
  if (clothesline) {
    const crossKey: WallKey = clothesline.fromSide === 'left' ? 'right' : 'left';
    chosen[2] = crossKey;
    if (clothesline.withObstacle) {
      chosen[3] = 'up';
    }
    // 无论上墙前从左还是从右起跳，都保证第 0/1/3 拍不全部等同于同一个水平方向（避免翻转第 2 拍后变成四连全同）
    const otherSlots = [chosen[0], chosen[1], chosen[3]];
    if (otherSlots.every((k) => k === 'left') || otherSlots.every((k) => k === 'right')) {
      const alts = WALL_RANDOM_KEYS.filter((k) => k !== chosen[0]);
      chosen[0] = alts[Math.floor(nextRand() * alts.length)];
    }
    if (chosen.every((k) => k === chosen[0])) {
      const alts = WALL_RANDOM_KEYS.filter((k) => k !== chosen[2]);
      chosen[0] = alts[Math.floor(nextRand() * alts.length)];
    }
    if (ensureUp && !chosen.includes('up')) {
      chosen[1] = 'up';
    }
  }

  return WALL_CHART_TICKS.map((tick, idx) => {
    const special: WallNoteSpecial | undefined = clothesline
      ? idx === 2
        ? 'cross'
        : clothesline.withObstacle && idx === 3
          ? 'rope_up'
          : undefined
      : undefined;
    // 创意 B 方案 A：第 3 拍跨街音符携带长按滑绳时长，有床单时提前收尾给第 4 拍 ↑ 预留换手间隙
    const holdDuration =
      special === 'cross'
        ? (clothesline?.withObstacle ? 2.6 : 2.8) * tickSeconds
        : undefined;
    return {
      key: idx < 4 ? chosen[idx] : 'down',
      tick,
      time: tick * tickSeconds,
      ...(special ? { special } : {}),
      ...(holdDuration !== undefined ? { holdDuration } : {}),
    };
  });
}

/**
 * 顶点锁死横栏中心的非对称墙头跳跃抛物线：
 * - 无论玩家在判定窗内偏早按、准点按还是压哨晚按，rise 阶段严格持续至 `jumpApexAt (= obs.contactTime)` 并恰好在栏目正上方抵达最高点 `2.65m`；
 * - 越过栏杆中心后固定用 `fallDuration (0.28s)` 干脆落地，兼顾视觉真实与高速连续 ↑ 衔接。
 */
export function evalWallJumpArc(
  time: number,
  jumpStartAt: number,
  jumpApexAt: number,
  fallDuration = WALL_JUMP_FALL_SEC,
  startHeight = 0,
): number {
  if (jumpApexAt <= jumpStartAt || time <= jumpStartAt) return 0;
  const endAt = jumpApexAt + Math.max(0.12, fallDuration);
  if (time >= endAt) return 0;
  if (time <= jumpApexAt) {
    const riseSpan = Math.max(0.08, jumpApexAt - jumpStartAt);
    const u = Math.max(0, Math.min(1, (time - jumpStartAt) / riseSpan));
    const h0 = Math.max(0, Math.min(WALL_JUMP_APEX_HEIGHT * 0.85, startHeight));
    return h0 + (WALL_JUMP_APEX_HEIGHT - h0) * Math.sin(Math.PI * 0.5 * u);
  }
  const fallSpan = Math.max(0.12, fallDuration);
  const v = Math.max(0, Math.min(1, (time - jumpApexAt) / fallSpan));
  return WALL_JUMP_APEX_HEIGHT * Math.cos(Math.PI * 0.5 * v);
}

export interface PrecomputedWallObstaclePlan {
  noteIndex: number;
  noteTick: number;
  noteTime: number;
  contactTime: number;
  relativeSide: 'same' | 'opposite';
  relOffsetZ: number;
}

export interface PrecomputedWallPlan {
  visit: number;
  tickSeconds: number;
  plannedWallSpeed: number;
  hasClothesline: boolean;
  clotheslineWithObstacle: boolean;
  clotheslineRelOffsetZ: number;
  canonicalNotes: WallNote[];
  obstacles: PrecomputedWallObstaclePlan[];
  patternKey: string;
}

export interface ResolvedWallObstacle {
  noteIndex: number;
  noteTick: number;
  noteTime: number;
  contactTime: number;
  side: 'left' | 'right';
  offsetZ: number;
}

export interface ResolvedWallPlan {
  visit: number;
  tickSeconds: number;
  wallCruiseSpeed: number;
  hasClothesline: boolean;
  clotheslineWithObstacle: boolean;
  clotheslineOffsetZ: number;
  notes: WallNote[];
  obstacles: ResolvedWallObstacle[];
}

export interface WallPlanSpec {
  tickSeconds: number;
  plannedWallSpeed: number;
  ensureUp?: boolean;
  hasClothesline?: boolean;
  clotheslineWithObstacle?: boolean;
  /** 无限模式长局启用前 4 拍确定性动态置换/左右镜像变体，防机械背板 */
  endlessVariant?: boolean;
  rng?: () => number;
}

/**
 * 预计算上墙序列与静态障碍物偏移缓冲队列：
 * - 进关卡前先预计算满 `capacity`（默认 10）组上墙按键顺序与对应的障碍物相对距离；
 * - 触发上墙时直接取出队头放出来用（不再上墙瞬间现场乱算位置），同时立刻在队尾补算 1 组保持满队储备。
 */
export class WallPlanQueue {
  private readonly capacity: number;
  private readonly queue: PrecomputedWallPlan[] = [];
  private readonly recentPatterns: string[] = [];
  private nextVisit = 0;
  private lastSpecKey = '';

  constructor(capacity = WALL_PLAN_QUEUE_SIZE) {
    this.capacity = Math.max(1, Math.floor(capacity));
  }

  get size(): number {
    return this.queue.length;
  }

  peekAll(): readonly PrecomputedWallPlan[] {
    return this.queue;
  }

  private buildSpecKey(spec: WallPlanSpec): string {
    return [
      spec.tickSeconds.toFixed(6),
      spec.ensureUp ? 1 : 0,
      spec.hasClothesline ? 1 : 0,
      spec.clotheslineWithObstacle ? 1 : 0,
      spec.endlessVariant ? 1 : 0,
    ].join(':');
  }

  private buildOne(spec: WallPlanSpec): PrecomputedWallPlan {
    const visit = this.nextVisit++;
    const hasClothesline = Boolean(spec.hasClothesline);
    const clotheslineWithObstacle = hasClothesline && Boolean(spec.clotheslineWithObstacle);
    const ensureUp = Boolean(spec.ensureUp);
    const notes = wallChartPhrase(visit, spec.tickSeconds, {
      rng: spec.rng,
      avoidPatterns: this.recentPatterns,
      ensureUp,
      ...(hasClothesline ? { clothesline: { fromSide: 'left', withObstacle: clotheslineWithObstacle } } : {}),
    });
    const patternKey = notes.slice(0, -1).map((n) => n.key).join(',');
    this.recentPatterns.push(patternKey);
    if (this.recentPatterns.length > 3) this.recentPatterns.shift();

    const obstacles: PrecomputedWallObstaclePlan[] = [];
    for (let idx = 0; idx < notes.length; idx++) {
      const note = notes[idx];
      if (note.key !== 'up' || note.special === 'rope_up') continue;
      const contactTime = note.time + WALL_OBSTACLE_APPROACH_SEC;
      obstacles.push({
        noteIndex: idx,
        noteTick: note.tick,
        noteTime: note.time,
        contactTime,
        relativeSide: hasClothesline && idx >= 3 ? 'opposite' : 'same',
        relOffsetZ: contactTime * spec.plannedWallSpeed,
      });
    }

    const clotheslineRelOffsetZ =
      hasClothesline && notes[2] ? notes[2].time * spec.plannedWallSpeed : 0;

    return {
      visit,
      tickSeconds: spec.tickSeconds,
      plannedWallSpeed: spec.plannedWallSpeed,
      hasClothesline,
      clotheslineWithObstacle,
      clotheslineRelOffsetZ,
      canonicalNotes: notes,
      obstacles,
      patternKey,
    };
  }

  prefill(spec: WallPlanSpec, resetVisit = true): void {
    this.queue.length = 0;
    this.recentPatterns.length = 0;
    if (resetVisit) this.nextVisit = 0;
    this.lastSpecKey = this.buildSpecKey(spec);
    for (let i = 0; i < this.capacity; i++) {
      this.queue.push(this.buildOne(spec));
    }
  }

  syncSpecIfChanged(spec: WallPlanSpec): void {
    const key = this.buildSpecKey(spec);
    if (this.queue.length === 0 || key !== this.lastSpecKey) {
      this.prefill(spec, this.queue.length === 0);
    }
  }

  consume(actualSide: 'left' | 'right', actualWallSpeed: number, replenishSpec: WallPlanSpec): ResolvedWallPlan {
    const key = this.buildSpecKey(replenishSpec);
    if (this.queue.length === 0 || key !== this.lastSpecKey) {
      this.prefill(replenishSpec, this.queue.length === 0);
    }
    const plan = this.queue.shift()!;
    this.queue.push(this.buildOne(replenishSpec));

    const notes = plan.canonicalNotes.map((n) => ({ ...n }));
    // 无限模式对非特殊跨街节拍的前 4 拍施以确定性左右镜像与邻拍置换，同时严格保住末拍唯一 down 与静态障碍对齐
    let variantUpApplied = false;
    if (replenishSpec.endlessVariant && !plan.hasClothesline && notes.length === 5) {
      const mirror = plan.visit % 2 === 1;
      for (let idx = 0; idx < 4; idx++) {
        const n = notes[idx];
        if (!n || n.special) continue;
        if (mirror && (n.key === 'left' || n.key === 'right')) {
          n.key = n.key === 'left' ? 'right' : 'left';
        }
      }
      if (plan.visit >= 4 && plan.visit % 3 === 0) {
        // 安全的相邻两拍置换（仅互换 left/right，不改动 up 障碍对应的 contactTime 与 offsetZ）
        const a = notes[0];
        const b = notes[1];
        if (a && b && (a.key === 'left' || a.key === 'right') && (b.key === 'left' || b.key === 'right')) {
          const tmp = a.key;
          a.key = b.key;
          b.key = tmp;
          variantUpApplied = true;
        }
      }
      void variantUpApplied;
    }
    if (plan.hasClothesline && notes[2]) {
      notes[2].key = actualSide === 'left' ? 'right' : 'left';
    }
    const crossSide: 'left' | 'right' = actualSide === 'left' ? 'right' : 'left';
    const scale = plan.plannedWallSpeed > 1e-6 ? actualWallSpeed / plan.plannedWallSpeed : 1;

    return {
      visit: plan.visit,
      tickSeconds: plan.tickSeconds,
      wallCruiseSpeed: actualWallSpeed,
      hasClothesline: plan.hasClothesline,
      clotheslineWithObstacle: plan.clotheslineWithObstacle,
      clotheslineOffsetZ: plan.clotheslineRelOffsetZ * scale,
      notes,
      obstacles: plan.obstacles.map((o) => ({
        noteIndex: o.noteIndex,
        noteTick: o.noteTick,
        noteTime: o.noteTime,
        contactTime: o.contactTime,
        side: o.relativeSide === 'same' ? actualSide : crossSide,
        offsetZ: o.relOffsetZ * scale,
      })),
    };
  }
}

/** 四拍底鼓、反拍木击、切分低音和三音切片主旋律，均为现合成，不另取音源。 */
export function synthWallDj(ctx: BaseAudioContext, out: AudioNode, at: number, tick: number, key?: WallKey): void {
  if (tick < WALL_FIRST_TICK) {
    voice(ctx, out, { type: 'triangle', at, dur: 0.10, freq: tick ? 698.46 : 349.23, gain: 0.14 });
    return;
  }
  if (tick % 2 === 0) {
    voice(ctx, out, { type: 'sine', at, dur: 0.21, freq: 147, freqTo: 48, glide: 0.085, gain: 0.29, attack: 0.002 });
    if (tick % 4 === 2) voice(ctx, out, { type: 'triangle', at, dur: 0.09, freq: 220, freqTo: 135, gain: 0.10, fm: { ratio: 3.41, depth: 810, depthTo: 0 } });
  } else {
    const bass = [87.31, 87.31, 110, 130.81][(tick >> 1) % 4];
    voice(ctx, out, { type: 'sawtooth', at, dur: 0.16, freq: bass, gain: 0.075, filter: { type: 'lowpass', freq: 750, freqTo: 170 } });
    voice(ctx, out, { type: 'triangle', at, dur: 0.035, freq: 1800, freqTo: 960, gain: 0.035, fm: { ratio: 2.73, depth: 760, depthTo: 0 } });
  }
  if (key) voice(ctx, out, { type: 'triangle', at, dur: 0.22, freq: WALL_PITCH[key], gain: 0.15, fm: { ratio: 2, depth: 150, depthTo: 18 }, pan: key === 'up' ? 0 : key === 'left' ? -0.22 : 0.22 });
}

/** 墙头每次按键的「咚」：低音鼓——正弦从约 170Hz 急坠到 50Hz 左右的鼓腔，
 *  叠一层低中频鼓皮和极短的敲击头；四个方向鼓腔音高略有差别，但都压在低频。 */
const WALL_TAP_DRUM: Record<WallKey, number> = { left: 50, right: 56, up: 63, down: 44 };
export function synthWallTap(ctx: BaseAudioContext, out: AudioNode, at: number, key: WallKey, combo = 0): void {
  const pitchMul = 1 + Math.min(8, Math.max(0, combo)) * 0.045;
  const base = WALL_TAP_DRUM[key] * (1 + Math.min(6, Math.max(0, combo)) * 0.02);
  voice(ctx, out, { type: 'sine', at, dur: 0.2, freq: base * 3.4, freqTo: base, glide: 0.06, gain: 0.36, attack: 0.002 });
  voice(ctx, out, { type: 'triangle', at, dur: 0.085, freq: base * 4.2, freqTo: base * 2.1, glide: 0.045, gain: 0.13, attack: 0.001 });
  voice(ctx, out, { type: 'sine', at, dur: 0.032, freq: 820 * pitchMul, freqTo: 320 * pitchMul, gain: 0.06, attack: 0.001 });
}

export interface VoiceOptions {
  type: OscillatorType;
  /** 绝对开始时间（上下文时间轴，秒） */
  at: number;
  /** 总时长（含衰减，秒） */
  dur: number;
  freq: number;
  /** 结束频率（指数滑音） */
  freqTo?: number;
  /** 滑音时长，默认等于 dur */
  glide?: number;
  /** 峰值增益 */
  gain: number;
  /** 起音时长，默认 5 ms */
  attack?: number;
  /** 衰减曲线，默认指数 */
  release?: 'exp' | 'linear';
  /** 失谐（音分） */
  detune?: number;
  filter?: { type: BiquadFilterType; freq: number; freqTo?: number; q?: number };
  /** 调频：调制器频率 = 载波 × ratio，深度单位 Hz */
  fm?: { ratio: number; depth: number; depthTo?: number };
  /** 颤音：速率 Hz、深度 Hz、延迟起效秒数 */
  vibrato?: { rate: number; depth: number; delay?: number };
  /** 声像 -1..1 */
  pan?: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** 单个合成音：振荡器 →（可选滤波）→ 包络 →（可选声像）→ 输出；可叠加 FM 与颤音 */
export function voice(ctx: BaseAudioContext, out: AudioNode, o: VoiceOptions): void {
  const t0 = o.at;
  const end = t0 + o.dur;
  const glideEnd = t0 + (o.glide ?? o.dur);
  const osc = ctx.createOscillator();
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.freq, t0);
  if (o.freqTo !== undefined && o.freqTo !== o.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo), glideEnd);
  }
  if (o.detune) osc.detune.setValueAtTime(o.detune, t0);

  const amp = ctx.createGain();
  const attack = o.attack ?? 0.005;
  amp.gain.setValueAtTime(0.0001, t0);
  amp.gain.linearRampToValueAtTime(o.gain, t0 + attack);
  if (o.release === 'linear') {
    amp.gain.linearRampToValueAtTime(0.0001, end);
  } else {
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
  }

  const owned: AudioNode[] = [osc, amp];
  let head: AudioNode = osc;
  if (o.filter) {
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter.type;
    filter.frequency.setValueAtTime(o.filter.freq, t0);
    if (o.filter.freqTo !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.filter.freqTo), end);
    }
    filter.Q.value = o.filter.q ?? 0.7;
    head.connect(filter);
    head = filter;
    owned.push(filter);
  }
  head.connect(amp);
  let tail: AudioNode = amp;
  if (o.pan !== undefined && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, o.pan));
    amp.connect(panner);
    tail = panner;
    owned.push(panner);
  }
  tail.connect(out);

  const sources: OscillatorNode[] = [osc];
  if (o.fm) {
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(o.freq * o.fm.ratio, t0);
    if (o.freqTo !== undefined && o.freqTo !== o.freq) {
      mod.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqTo * o.fm.ratio), glideEnd);
    }
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(o.fm.depth, t0);
    if (o.fm.depthTo !== undefined) depth.gain.linearRampToValueAtTime(o.fm.depthTo, end);
    mod.connect(depth);
    depth.connect(osc.frequency);
    sources.push(mod);
    owned.push(depth);
  }
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vibrato.rate;
    const depth = ctx.createGain();
    const delay = o.vibrato.delay ?? 0;
    depth.gain.setValueAtTime(0, t0);
    depth.gain.setValueAtTime(0, t0 + delay);
    depth.gain.linearRampToValueAtTime(o.vibrato.depth, t0 + delay + 0.08);
    lfo.connect(depth);
    depth.connect(osc.frequency);
    sources.push(lfo);
    owned.push(depth);
  }
  for (const src of sources) {
    src.start(t0);
    src.stop(end + 0.03);
  }
  osc.onended = () => {
    for (const node of [...owned, ...sources]) node.disconnect();
  };
}

// ───────────────────────── 电火花脉冲（衰减正弦「噼啪」，非噪声） ─────────────────────────

const sparkCache = new WeakMap<BaseAudioContext, AudioBuffer[]>();

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 4 段 0.11 s 的电火花：一记较低的「啪」+ 若干极短高频衰减正弦「噼」，峰值归一 */
function sparkBuffers(ctx: BaseAudioContext): AudioBuffer[] {
  const cached = sparkCache.get(ctx);
  if (cached) return cached;
  const rate = ctx.sampleRate;
  const rnd = seededRandom(20261202);
  const list: AudioBuffer[] = [];
  for (let v = 0; v < 4; v++) {
    const length = Math.round(rate * 0.11);
    const buffer = ctx.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);
    const pops = 7 + Math.floor(rnd() * 6);
    for (let k = 0; k < pops; k++) {
      const start = k === 0 ? 0 : Math.floor(rnd() * rate * 0.075);
      const freq = k === 0 ? 900 + rnd() * 500 : 2200 + rnd() * 5200;
      const tau = (k === 0 ? 0.0035 : 0.0006 + rnd() * 0.0016) * rate;
      const amplitude = k === 0 ? 0.9 : 0.25 + rnd() * 0.75;
      const phase = rnd() * Math.PI * 2;
      const span = Math.min(length - start, Math.ceil(tau * 7));
      for (let i = 0; i < span; i++) {
        data[start + i] += amplitude * Math.exp(-i / tau) * Math.sin(phase + (2 * Math.PI * freq * i) / rate);
      }
    }
    let peak = 0;
    for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak > 0) {
      const scale = 0.9 / peak;
      for (let i = 0; i < length; i++) data[i] *= scale;
    }
    list.push(buffer);
  }
  sparkCache.set(ctx, list);
  return list;
}

export function spark(ctx: BaseAudioContext, out: AudioNode, at: number, gain: number, rate = 1, variant?: number): void {
  const buffers = sparkBuffers(ctx);
  const src = ctx.createBufferSource();
  const index = variant ?? Math.floor(Math.random() * buffers.length);
  src.buffer = buffers[Math.abs(index) % buffers.length];
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(out);
  src.onended = () => {
    src.disconnect();
    g.disconnect();
  };
  src.start(at);
}

// ───────────────────────── 小猫「喵～」 ─────────────────────────

/** 锯齿声源 + 两个共振峰带通：「咪」→「嗷」元音张开，音高先扬后抑，尾音带颤 */
export function meow(ctx: BaseAudioContext, out: AudioNode, at: number, gain: number, pitch = 1): void {
  const dur = 0.56;
  const end = at + dur;
  const src = ctx.createOscillator();
  src.type = 'sawtooth';
  const f0 = src.frequency;
  f0.setValueAtTime(560 * pitch, at);
  f0.linearRampToValueAtTime(780 * pitch, at + 0.13);
  f0.exponentialRampToValueAtTime(470 * pitch, end);

  const vib = ctx.createOscillator();
  vib.frequency.value = 6.5;
  const vibDepth = ctx.createGain();
  vibDepth.gain.setValueAtTime(0, at);
  vibDepth.gain.setValueAtTime(0, at + 0.16);
  vibDepth.gain.linearRampToValueAtTime(16 * pitch, at + 0.3);
  vib.connect(vibDepth);
  vibDepth.connect(f0);

  const formant1 = ctx.createBiquadFilter();
  formant1.type = 'bandpass';
  formant1.Q.value = 5;
  formant1.frequency.setValueAtTime(420, at);
  formant1.frequency.linearRampToValueAtTime(980, at + 0.22);
  formant1.frequency.linearRampToValueAtTime(760, end);
  const formant2 = ctx.createBiquadFilter();
  formant2.type = 'bandpass';
  formant2.Q.value = 7;
  formant2.frequency.setValueAtTime(2600, at);
  formant2.frequency.exponentialRampToValueAtTime(1250, at + 0.3);
  formant2.frequency.linearRampToValueAtTime(1150, end);
  const formant2Gain = ctx.createGain();
  formant2Gain.gain.value = 0.55;

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.linearRampToValueAtTime(gain, at + 0.05);
  amp.gain.setValueAtTime(gain, at + 0.3);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  // 收掉锯齿的高频毛刺，让喵声更软糯
  const soften = ctx.createBiquadFilter();
  soften.type = 'lowpass';
  soften.frequency.value = 3600;
  soften.Q.value = 0.5;

  src.connect(formant1);
  src.connect(formant2);
  formant1.connect(amp);
  formant2.connect(formant2Gain);
  formant2Gain.connect(amp);
  amp.connect(soften);
  soften.connect(out);
  src.start(at);
  vib.start(at);
  src.stop(end + 0.02);
  vib.stop(end + 0.02);
  src.onended = () => {
    for (const node of [src, vib, vibDepth, formant1, formant2, formant2Gain, amp, soften]) node.disconnect();
  };
}

// ───────────────────────── 被抓 / 被推出画面 ─────────────────────────

/**
 * 被抓结算音（约 1.8 s）：
 * 1. 撞击：商贩扫帚「啪」地拍下（木质 FM 敲击 + 低频闷击 + 高频脆响）；被推出画面则是两下软碰撞「噗、噗」并滑出；
 * 2. 晕乎乎的弹簧下坠；
 * 3. 「哎——呀」两音下行：降 B → F（与配乐同调），锯齿 + 共振低通由亮到闷，双振荡器微失谐，尾音下沉带颤；
 * 4. 委屈的小猫「喵～」（优先播放真实录屏猫叫采样，未解码完时回退合成音）。
 */
export function synthCaught(
  ctx: BaseAudioContext,
  out: AudioNode,
  at: number,
  kind: CaughtKind = 'vendor',
  meowBuffer?: AudioBuffer | null,
): void {
  if (kind === 'vendor') {
    voice(ctx, out, { type: 'sine', at, dur: 0.16, freq: 640, freqTo: 420, glide: 0.05, gain: 0.2, attack: 0.002, fm: { ratio: 1.47, depth: 1300, depthTo: 0 } });
    // 闷击从 180 Hz 起，手机外放也能听到「咚」，再沉到 50 Hz 给耳机用户分量
    voice(ctx, out, { type: 'sine', at, dur: 0.3, freq: 180, freqTo: 50, glide: 0.22, gain: 0.26, attack: 0.002 });
    voice(ctx, out, { type: 'triangle', at, dur: 0.06, freq: 2100, freqTo: 600, gain: 0.08, attack: 0.001 });
    voice(ctx, out, { type: 'sine', at: at + 0.1, dur: 0.38, freq: 1180, freqTo: 260, gain: 0.09, vibrato: { rate: 15, depth: 60 } });
  } else {
    voice(ctx, out, { type: 'sine', at, dur: 0.14, freq: 240, freqTo: 120, gain: 0.28, attack: 0.003 });
    voice(ctx, out, { type: 'sine', at: at + 0.11, dur: 0.16, freq: 200, freqTo: 95, gain: 0.25, attack: 0.003 });
    voice(ctx, out, { type: 'triangle', at: at + 0.13, dur: 0.44, freq: 760, freqTo: 170, gain: 0.08, vibrato: { rate: 11, depth: 30 } });
  }

  const sigh = at + 0.3;
  for (const detune of [-8, 8]) {
    voice(ctx, out, {
      type: 'sawtooth',
      at: sigh,
      dur: 0.24,
      freq: 466.16,
      gain: 0.07,
      attack: 0.012,
      detune,
      pan: detune < 0 ? -0.15 : 0.15,
      filter: { type: 'lowpass', freq: 2600, freqTo: 900, q: 7 },
    });
    voice(ctx, out, {
      type: 'sawtooth',
      at: sigh + 0.22,
      dur: 0.74,
      freq: 349.23,
      freqTo: 311.13,
      glide: 0.72,
      gain: 0.08,
      attack: 0.015,
      detune,
      pan: detune < 0 ? -0.15 : 0.15,
      filter: { type: 'lowpass', freq: 2200, freqTo: 380, q: 8 },
      vibrato: { rate: 5.5, depth: 7, delay: 0.18 },
    });
  }
  if (meowBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = meowBuffer;
    src.playbackRate.value = 0.96;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 4600;
    const gain = ctx.createGain();
    const startAt = sigh + 0.52;
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(0.11, startAt + 0.03);
    src.connect(tone);
    tone.connect(gain);
    gain.connect(out);
    src.onended = () => {
      src.disconnect();
      tone.disconnect();
      gain.disconnect();
    };
    src.start(startAt);
  } else {
    meow(ctx, out, sigh + 0.9, 0.07, 0.96);
  }
}

// ───────────────────────── 闪电 ─────────────────────────

/** 第一档「闪电加速」：方波上扬起电 + F6 / C7 两声清亮「叮」+ 一串电火花 */
export function synthLightningCharge(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  voice(ctx, out, { type: 'square', at, dur: 0.2, freq: 320, freqTo: 1900, gain: 0.07, attack: 0.004, filter: { type: 'highpass', freq: 600 }, fm: { ratio: 2.01, depth: 500, depthTo: 80 } });
  voice(ctx, out, { type: 'sine', at: at + 0.13, dur: 0.24, freq: 1396.91, gain: 0.09, attack: 0.003, pan: -0.25 });
  voice(ctx, out, { type: 'sine', at: at + 0.18, dur: 0.28, freq: 2093, gain: 0.07, attack: 0.003, pan: 0.25 });
  spark(ctx, out, at + 0.15, 0.11, 1.1, 1);
}

/**
 * 第二档「白色闪电」变身：
 * 蓄能（双锯齿上扬 + 带通扫频）→ 劈啪电击（方波急坠 + 高比率 FM + 三串电火花 + 低频冲击）
 * → F 大调闪光琶音 F6-A6-C7-F7，左右交替。
 */
export function synthLightningTransform(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  for (const detune of [-12, 12]) {
    voice(ctx, out, {
      type: 'sawtooth',
      at,
      dur: 0.32,
      freq: 196,
      freqTo: 1568,
      glide: 0.3,
      gain: 0.042,
      attack: 0.02,
      release: 'linear',
      detune,
      filter: { type: 'bandpass', freq: 500, freqTo: 4200, q: 3.5 },
    });
  }
  const hit = at + 0.3;
  voice(ctx, out, { type: 'square', at: hit, dur: 0.16, freq: 3400, freqTo: 140, glide: 0.12, gain: 0.075, attack: 0.001, filter: { type: 'highpass', freq: 300 }, fm: { ratio: 3.7, depth: 1800, depthTo: 0 } });
  voice(ctx, out, { type: 'sine', at: hit, dur: 0.26, freq: 110, freqTo: 52, gain: 0.2, attack: 0.003 });
  spark(ctx, out, hit, 0.15, 1, 0);
  spark(ctx, out, hit + 0.06, 0.1, 1.25, 2);
  spark(ctx, out, hit + 0.15, 0.07, 0.9, 3);
  [1396.91, 1760, 2093, 2793.83].forEach((freq, i) => {
    voice(ctx, out, { type: 'sine', at: hit + 0.04 + i * 0.045, dur: 0.34, freq, gain: 0.05 - i * 0.006, attack: 0.002, pan: i % 2 === 0 ? -0.35 : 0.35 });
  });
}

/** 闪电退场：电量释放下坠 */
export function synthLightningEnd(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  voice(ctx, out, { type: 'sine', at, dur: 0.3, freq: 1300, freqTo: 170, gain: 0.085, attack: 0.004, fm: { ratio: 1.5, depth: 400, depthTo: 0 } });
  voice(ctx, out, { type: 'triangle', at: at + 0.02, dur: 0.22, freq: 640, freqTo: 120, gain: 0.055 });
  spark(ctx, out, at, 0.05, 0.8, 2);
}

/**
 * 白色闪电持续电流嗡鸣：锯齿 / 锯齿 / 方波按 1 : 1.5 : 2 叠加 → 带通 → 颤动（三角 LFO 调幅）。
 * 闪电程度越高音高越高（像马达转速拉高）、带通越亮、颤动越快、音量越大；设为 0 时淡出并停止。
 */
export class LightningHum {
  private nodes: {
    oscs: OscillatorNode[];
    lfo: OscillatorNode;
    lfoDepth: GainNode;
    bandpass: BiquadFilterNode;
    tremolo: GainNode;
    out: GainNode;
  } | null = null;
  private current = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly destination: AudioNode,
  ) {}

  get level(): number {
    return this.current;
  }

  set(level: number, at = this.ctx.currentTime): void {
    const lv = clamp01(level);
    if (lv <= 0.001) {
      if (this.nodes) this.stop(at);
      this.current = 0;
      return;
    }
    if (!this.nodes) this.start(at);
    const n = this.nodes!;
    const base = 98 * (1 + lv * 0.28);
    const ratios = [1, 1.5, 2.01];
    n.oscs.forEach((osc, i) => {
      osc.frequency.cancelScheduledValues(at);
      osc.frequency.setTargetAtTime(base * ratios[i], at, 0.08);
    });
    n.bandpass.frequency.cancelScheduledValues(at);
    n.bandpass.frequency.setTargetAtTime(650 + lv * 1900, at, 0.1);
    n.lfo.frequency.cancelScheduledValues(at);
    n.lfo.frequency.setTargetAtTime(14 + lv * 22, at, 0.1);
    n.out.gain.cancelScheduledValues(at);
    n.out.gain.setTargetAtTime(0.012 + lv * 0.05, at, 0.09);
    this.current = lv;
  }

  private start(at: number): void {
    const ctx = this.ctx;
    const out = ctx.createGain();
    // 用固有值置 0（不排程），随后 set() 的 cancelScheduledValues 不会把它撤销成默认 1
    out.gain.value = 0;
    const tremolo = ctx.createGain();
    tremolo.gain.value = 0.62;
    const lfo = ctx.createOscillator();
    lfo.type = 'triangle';
    lfo.frequency.value = 14;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.38;
    lfo.connect(lfoDepth);
    lfoDepth.connect(tremolo.gain);
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.value = 2.2;
    bandpass.frequency.value = 900;
    const types: OscillatorType[] = ['sawtooth', 'sawtooth', 'square'];
    const oscs = types.map((type, i) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = 98 * [1, 1.5, 2.01][i];
      if (i === 1) osc.detune.value = 9;
      osc.connect(bandpass);
      return osc;
    });
    bandpass.connect(tremolo);
    tremolo.connect(out);
    out.connect(this.destination);
    for (const osc of [...oscs, lfo]) osc.start(at);
    this.nodes = { oscs, lfo, lfoDepth, bandpass, tremolo, out };
  }

  private stop(at: number): void {
    const n = this.nodes;
    if (!n) return;
    this.nodes = null;
    n.out.gain.cancelScheduledValues(at);
    n.out.gain.setTargetAtTime(0, at, 0.06);
    for (const osc of [...n.oscs, n.lfo]) osc.stop(at + 0.45);
    n.lfo.onended = () => {
      for (const node of [...n.oscs, n.lfo, n.lfoDepth, n.bandpass, n.tremolo, n.out]) node.disconnect();
    };
  }
}
