import musicLoopUrl from './assets/audio/cat-stroll-loop.mp3?url';
import musicChaseUrl from './assets/audio/cat-stroll-chase.mp3?url';
import meow1Url from './assets/audio/cat-meow-1.mp3?url';
import meow2Url from './assets/audio/cat-meow-2.mp3?url';
import voiceReadyUrl from './assets/audio/voice-ready.wav?url';
import voiceGoUrl from './assets/audio/voice-go.wav?url';
import {
  LightningHum,
  WALL_PHRASE_BEATS,
  WALL_PHRASE_COUNT,
  spark,
  synthCaught,
  synthLightningCharge,
  synthLightningEnd,
  synthLightningTransform,
  synthWallDj,
  synthWallTap,
  type WallKey,
  type WallNote,
  type CaughtKind,
} from './sfx';

/**
 * 《哈基米偷鱼吃》音频：Web Audio 三路总线（主 → 压缩 → 输出；音效总线；音乐总线 → 低通 → 闪避）。
 *
 * 背景音乐为原创无镲片循环配乐（F 大调 128 BPM，32 小节 = 60 秒），分主层与追逐叠加层两条音轨，
 * 文件结构均为「循环尾 0.5 s | 60 s 循环体 | 循环头 0.5 s」，用 loopStart / loopEnd 截取中段，
 * 无论解码器是否裁掉 MP3 编码器延迟都能无缝循环，两层同起点同长度始终对齐节拍。
 */
const MUSIC_PAD_SECONDS = 0.5;
const MUSIC_LOOP_SECONDS = 60;
const SOUND_PREF_KEY = 'craft_cat_going_out_sound';

const MASTER_LEVEL = 0.62;
const SFX_LEVEL = 1.05;
const MUSIC_LEVEL: Record<MusicMood, number> = { off: 0, title: 0.21, indoor: 0.16, outdoor: 0.26 };
const CHASE_LAYER_MAX = 0.85;
const OPEN_HZ = 16000;
const TITLE_HZ = 3400;
const INDOOR_HZ = 760;

export type MusicMood = 'off' | 'title' | 'indoor' | 'outdoor';
export type MeowMood = 'start' | 'steal' | 'wrong' | 'caught';

export interface AudioDebugState {
  unlocked: boolean;
  contextState: string;
  muted: boolean;
  musicLoaded: boolean;
  meowLoaded: boolean;
  musicPlaying: boolean;
  musicMood: MusicMood;
  chaseLevel: number;
  musicError: string;
  /** 白色闪电持续电流嗡鸣的当前强度 0..1 */
  lightningHum: number;
  /** 本页面已实际播放的重设计音效次数（按名称），用于验收触发时机 */
  sfxCounts: Record<string, number>;
}

interface MusicVoice {
  base: AudioBufferSourceNode;
  chase: AudioBufferSourceNode;
  baseGain: GainNode;
  chaseGain: GainNode;
}

function loadMutedPref(): boolean {
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) === 'off';
  } catch {
    return false;
  }
}

function saveMutedPref(muted: boolean): void {
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, muted ? 'off' : 'on');
  } catch {
    // 存储不可用时只在本次会话生效
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function fetchAudio(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`背景音乐加载失败 HTTP ${res.status}`);
  return res.arrayBuffer();
}

function decodeAudio(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise((resolve, reject) => {
    // 同时兼容回调式（旧 Safari）与 Promise 式 decodeAudioData
    const maybe = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
    if (maybe && typeof maybe.catch === 'function') maybe.catch(reject);
  });
}

function extractMeowEnvelope(buf: AudioBuffer, stepSec = 0.02): Float32Array {
  const ch = buf.getChannelData(0);
  const stepSamples = Math.max(1, Math.floor(buf.sampleRate * stepSec));
  const count = Math.max(1, Math.ceil(ch.length / stepSamples));
  const raw = new Float32Array(count);
  let peak = 0;
  for (let i = 0; i < count; i++) {
    const start = i * stepSamples;
    const end = Math.min(ch.length, start + stepSamples);
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      const s = ch[j];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    raw[i] = rms;
    if (rms > peak) peak = rms;
  }
  const out = new Float32Array(count);
  if (peak <= 1e-5) return out;
  for (let i = 0; i < count; i++) {
    // 去掉底噪，放大中段元音能量，让嘴巴随猫叫声浪明显张合
    const norm = Math.max(0, (raw[i] / peak - 0.07) / 0.93);
    out[i] = Math.min(1, Math.pow(norm, 0.72));
  }
  return out;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicDuck: GainNode | null = null;

  private muted = loadMutedPref();
  private hostMuted = false;
  private readonly rawMusic: Promise<ArrayBuffer[]>;
  private readonly rawMeows: Promise<ArrayBuffer[]>;
  private readonly rawVoices: Promise<ArrayBuffer[]>;
  private voiceBuffers: { ready: AudioBuffer; go: AudioBuffer } | null = null;
  private voicesDecoding: Promise<void> | null = null;
  private buffers: { base: AudioBuffer; chase: AudioBuffer } | null = null;
  private meowBuffers: AudioBuffer[] | null = null;
  private meowEnvelopes: Float32Array[] | null = null;
  private activeMeowVis: {
    env: Float32Array | null;
    startPerfMs: number;
    durationMs: number;
    scale: number;
  } | null = null;
  private decoding: Promise<void> | null = null;
  private meowsDecoding: Promise<void> | null = null;
  private voice: MusicVoice | null = null;
  private activeMeow: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private pendingMeow: { mood: MeowMood; atMs: number } | null = null;
  private lastMeowAt = -10;
  private meowVariantCursor = 0;
  private wanted: MusicMood = 'off';
  private mood: MusicMood = 'off';
  private pendingRunReset = false;
  private chaseLevel = 0;
  private chaseSent = -1;
  private musicError = '';
  private homeTimer: number | null = null;
  private suspendTimer: number | null = null;
  private hum: LightningHum | null = null;
  private humSent = 0;
  private lastSparkAt = -1;
  private wallTrack: { bpm: number; buffer: AudioBuffer | null } | null = null;
  private wallDj: {
    elapsed: number; perf: number; audio: number | null; paused: boolean;
    tickSeconds: number; visit: number; nextTick: number;
    synthOnly: boolean;
    bus: GainNode | null; source: AudioBufferSourceNode | null;
  } | null = null;
  private readonly sfxCounts: Record<string, number> = {};

  constructor() {
    // 下载不依赖 AudioContext，开局前预取；解码在首次用户手势创建上下文后进行
    this.rawMusic = Promise.all([fetchAudio(musicLoopUrl), fetchAudio(musicChaseUrl)]);
    this.rawMusic.catch((err: unknown) => {
      this.musicError = describeError(err);
    });
    this.rawMeows = Promise.all([fetchAudio(meow1Url), fetchAudio(meow2Url)]);
    this.rawMeows.catch(() => undefined);
    this.rawVoices = Promise.all([fetchAudio(voiceReadyUrl), fetchAudio(voiceGoUrl)]);
    this.rawVoices.catch(() => undefined);
  }

  // ───────────────────────── 生命周期 ─────────────────────────

  private isSilenced(): boolean {
    return this.muted || this.hostMuted;
  }

  unlock(): void {
    if (this.isSilenced()) return;
    if (!this.ensureContext()) return;
    this.resumeContext();
    void this.ensureMusicDecoded();
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    this.tryStartWantedMusic();
  }

  /** 加载进场即尝试播放封面背景音乐（允许自动播放则直接响起；若被浏览器策略挂起，则在首次任意交互时自动接续起播） */
  startTitleMusic(): void {
    this.clearHomeTimer();
    if (this.wanted === 'off') {
      this.wanted = 'title';
    }
    if (this.isSilenced()) return;
    if (!this.ensureContext()) return;
    this.resumeContext();
    void this.ensureMusicDecoded();
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    this.tryStartWantedMusic();
  }

  suspendForBackground(): void {
    const w = this.wallDj;
    if (w && !w.paused) {
      w.elapsed = this.wallTime();
      w.paused = true;
      w.audio = null;
      this.closeWallBus();
    }
    this.suspendContext();
  }

  private suspendContext(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      if (ctx.state === 'running') void ctx.suspend().catch(() => undefined);
    } catch {
      /* 受限 WebView 忽略 */
    }
  }

  resumeFromBackground(): void {
    const w = this.wallDj;
    if (w?.paused) {
      w.perf = performance.now();
      w.nextTick = Math.ceil(w.elapsed / w.tickSeconds);
      w.paused = false;
    }
    if (this.isSilenced()) return;
    this.resumeContext();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private applyEffectiveSilence(): void {
    if (this.suspendTimer !== null) {
      window.clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (this.isSilenced()) {
      this.closeWallBus();
      this.stopLightningHum();
      this.stopActiveMeow(0.05);
      this.pendingMeow = null;
      if (this.ctx && this.master) {
        this.rampParam(this.master.gain, 0, 0.08);
        this.suspendTimer = window.setTimeout(() => {
          this.suspendTimer = null;
          if (this.isSilenced()) this.suspendContext();
        }, 140);
      }
      return;
    }
    if (!this.ensureContext()) return;
    if (this.wallDj && !this.wallDj.synthOnly) this.prepareWallTrack(this.wallDj.tickSeconds);
    this.resumeContext();
    if (this.master) this.rampParam(this.master.gain, MASTER_LEVEL, 0.12);
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    void this.ensureMusicDecoded().then(() => {
      if (this.wanted !== 'off' && !this.voice && this.canPlayMusic()) this.startVoice(this.wanted, false);
    });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    saveMutedPref(muted);
    this.applyEffectiveSilence();
  }

  /** 宿主平台静音开关（如 OpenGame 海报静音 / 页面顶栏静音），不覆盖玩家本地音量偏好 */
  setHostMuted(hostMuted: boolean): void {
    if (this.hostMuted === hostMuted) return;
    this.hostMuted = hostMuted;
    this.applyEffectiveSilence();
  }

  dispose(): void {
    this.stopWallDj();
    this.clearHomeTimer();
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    this.stopLightningHum();
    this.stopActiveMeow(0);
    this.pendingMeow = null;
    this.stopVoice(0);
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.buffers = null;
    this.wallTrack = null;
    this.meowBuffers = null;
    this.decoding = null;
    this.meowsDecoding = null;
  }

  getDebugState(): AudioDebugState {
    return {
      unlocked: Boolean(this.ctx),
      contextState: this.ctx ? String(this.ctx.state) : 'none',
      muted: this.muted,
      musicLoaded: Boolean(this.buffers),
      meowLoaded: Boolean(this.meowBuffers && this.meowBuffers.length > 0),
      musicPlaying: Boolean(this.voice),
      musicMood: this.mood,
      chaseLevel: Number(this.chaseLevel.toFixed(2)),
      musicError: this.musicError,
      lightningHum: Number((this.hum?.level ?? 0).toFixed(2)),
      sfxCounts: { ...this.sfxCounts },
    };
  }

  private countSfx(name: string): void {
    this.sfxCounts[name] = (this.sfxCounts[name] ?? 0) + 1;
  }

  // ───────────────────────── 背景音乐 ─────────────────────────

  /** 出门开跑：无论封面音乐播到第几小节，均重置到第 1 小节起播并低通由闷到亮扫开 */
  startRunMusic(tickSeconds: number): void {
    this.clearHomeTimer();
    this.wanted = 'outdoor';
    this.pendingRunReset = true;
    if (this.isSilenced()) return;
    if (!this.ensureContext()) return;
    this.prepareWallTrack(tickSeconds);
    this.resumeContext();
    if (!this.canPlayMusic()) {
      void this.ensureMusicDecoded();
      return;
    }
    this.pendingRunReset = false;
    this.startVoice('outdoor', true);
  }

  /** 每帧传入追逐强度（0~1），追逐叠加层平滑淡入淡出 */
  setChaseLevel(level: number): void {
    const target = Math.max(0, Math.min(1, level));
    this.chaseLevel = target;
    const v = this.voice;
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const gain = target * CHASE_LAYER_MAX;
    if (Math.abs(gain - this.chaseSent) < 0.03 && !(gain === 0 && this.chaseSent > 0)) return;
    const now = ctx.currentTime;
    const rising = gain > this.chaseSent;
    v.chaseGain.gain.cancelScheduledValues(now);
    v.chaseGain.gain.setTargetAtTime(gain, now, rising ? 0.08 : 0.45);
    this.chaseSent = gain;
  }

  /** 眩晕：两层音乐同步慢速摇摆变调，并短暂变闷 */
  musicStun(duration: number): void {
    const v = this.voice;
    const ctx = this.ctx;
    if (!v || !ctx || !this.musicFilter) return;
    const now = ctx.currentTime;
    const d = Math.max(0.8, duration);
    for (const src of [v.base, v.chase]) {
      const p = src.playbackRate;
      p.cancelScheduledValues(now);
      p.setValueAtTime(1, now);
      p.linearRampToValueAtTime(0.9, now + 0.22);
      p.linearRampToValueAtTime(0.97, now + d * 0.45);
      p.linearRampToValueAtTime(0.92, now + d * 0.7);
      p.linearRampToValueAtTime(1, now + d);
    }
    const f = this.musicFilter.frequency;
    f.cancelScheduledValues(now);
    f.setValueAtTime(Math.max(60, f.value), now);
    f.exponentialRampToValueAtTime(1400, now + 0.18);
    f.setValueAtTime(1400, now + d * 0.8);
    f.exponentialRampToValueAtTime(OPEN_HZ, now + d);
  }

  /** 被抓 / 被推出画面：磁带降速停转，片刻后回到「屋里」闷声小音量循环 */
  musicCaught(): void {
    this.clearHomeTimer();
    this.wanted = 'indoor';
    const v = this.voice;
    const ctx = this.ctx;
    if (v && ctx) {
      const now = ctx.currentTime;
      for (const src of [v.base, v.chase]) {
        const p = src.playbackRate;
        p.cancelScheduledValues(now);
        p.setValueAtTime(p.value, now);
        p.linearRampToValueAtTime(0.42, now + 0.8);
      }
      this.stopVoice(0.85);
    }
    this.homeTimer = window.setTimeout(() => {
      this.homeTimer = null;
      if (this.wanted === 'indoor' && this.canPlayMusic()) this.startVoice('indoor', false);
    }, 1500);
  }

  /** 得分提示音期间短暂压低音乐 */
  duckMusic(depth = 0.5, hold = 0.25, release = 0.6): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicDuck) return;
    const g = this.musicDuck.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(depth, now + 0.04);
    g.setValueAtTime(depth, now + 0.04 + hold);
    g.linearRampToValueAtTime(1, now + 0.04 + hold + release);
  }

  private canPlayMusic(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running' && this.buffers && !this.isSilenced());
  }

  private tryStartWantedMusic(): void {
    if (this.wanted === 'off' || !this.canPlayMusic()) return;
    if (this.voice && !this.pendingRunReset && this.mood === this.wanted) return;
    const isRunReset = this.pendingRunReset || this.wanted === 'outdoor';
    this.pendingRunReset = false;
    this.startVoice(this.wanted, isRunReset);
  }

  private flushPendingMeow(): void {
    const pending = this.pendingMeow;
    if (!pending || this.isSilenced() || !this.meowBuffers || this.meowBuffers.length === 0) return;
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.pendingMeow = null;
    if (performance.now() - pending.atMs <= 650) {
      this.playMeow(pending.mood, 0.02);
    }
  }

  private ensureMusicDecoded(): Promise<void> {
    if (this.buffers) return Promise.resolve();
    if (this.decoding) return this.decoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    this.decoding = this.rawMusic
      .then(async ([loop, chase]) => {
        const [base, chaseBuffer] = await Promise.all([
          decodeAudio(ctx, loop.slice(0)),
          decodeAudio(ctx, chase.slice(0)),
        ]);
        if (this.ctx !== ctx) return;
        const minSeconds = MUSIC_PAD_SECONDS * 2 + MUSIC_LOOP_SECONDS - 0.05;
        if (base.duration < minSeconds || chaseBuffer.duration < minSeconds) {
          throw new Error(`背景音乐时长异常：${base.duration.toFixed(2)}s / ${chaseBuffer.duration.toFixed(2)}s`);
        }
        this.buffers = { base, chase: chaseBuffer };
        this.tryStartWantedMusic();
      })
      .catch((err: unknown) => {
        this.musicError = describeError(err);
      });
    return this.decoding;
  }

  private ensureMeowsDecoded(): Promise<void> {
    if (this.meowBuffers) return Promise.resolve();
    if (this.meowsDecoding) return this.meowsDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    this.meowsDecoding = this.rawMeows
      .then(async (rawList) => {
        const decoded = await Promise.all(rawList.map((raw) => decodeAudio(ctx, raw.slice(0))));
        if (this.ctx !== ctx) return;
        this.meowBuffers = decoded;
        this.meowEnvelopes = decoded.map((buf) => extractMeowEnvelope(buf));
        const pending = this.pendingMeow;
        this.pendingMeow = null;
        if (pending && performance.now() - pending.atMs <= 450 && !this.isSilenced()) {
          this.playMeow(pending.mood, 0.02);
        }
      })
      .catch(() => {
        this.meowsDecoding = null;
      });
    return this.meowsDecoding;
  }

  private ensureVoicesDecoded(): Promise<void> {
    if (this.voiceBuffers) return Promise.resolve();
    if (this.voicesDecoding) return this.voicesDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    this.voicesDecoding = this.rawVoices
      .then(async ([ready, go]) => {
        const [readyBuf, goBuf] = await Promise.all([decodeAudio(ctx, ready.slice(0)), decodeAudio(ctx, go.slice(0))]);
        if (this.ctx !== ctx) return;
        this.voiceBuffers = { ready: readyBuf, go: goBuf };
      })
      .catch(() => {
        this.voicesDecoding = null;
      });
    return this.voicesDecoding;
  }

  private stopActiveMeow(fade: number): void {
    const cur = this.activeMeow;
    this.activeMeow = null;
    const ctx = this.ctx;
    if (!cur || !ctx) return;
    const now = ctx.currentTime;
    try {
      cur.gain.gain.cancelScheduledValues(now);
      cur.gain.gain.setValueAtTime(cur.gain.gain.value, now);
      if (fade > 0) {
        cur.gain.gain.linearRampToValueAtTime(0.0001, now + fade);
        cur.src.stop(now + fade + 0.02);
      } else {
        cur.src.stop(now);
      }
    } catch {
      cur.src.disconnect();
      cur.gain.disconnect();
    }
  }

  private startVoice(mood: MusicMood, doorSweep: boolean): void {
    const ctx = this.ctx;
    const buffers = this.buffers;
    const duck = this.musicDuck;
    if (!ctx || !buffers || !duck) return;
    this.stopVoice(0.12);
    const when = ctx.currentTime + 0.03;
    const makeLayer = (buffer: AudioBuffer): { src: AudioBufferSourceNode; gain: GainNode } => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = MUSIC_PAD_SECONDS;
      src.loopEnd = MUSIC_PAD_SECONDS + MUSIC_LOOP_SECONDS;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(duck);
      return { src, gain };
    };
    const base = makeLayer(buffers.base);
    const chase = makeLayer(buffers.chase);
    base.gain.gain.setValueAtTime(0, when);
    base.gain.gain.linearRampToValueAtTime(1, when + 0.35);
    chase.gain.gain.setValueAtTime(0, when);
    base.src.start(when, MUSIC_PAD_SECONDS);
    chase.src.start(when, MUSIC_PAD_SECONDS);
    this.voice = { base: base.src, chase: chase.src, baseGain: base.gain, chaseGain: chase.gain };
    this.chaseSent = 0;
    this.applyMood(mood, doorSweep, true);
    if (this.chaseLevel > 0) this.setChaseLevel(this.chaseLevel);
  }

  private stopVoice(fade: number): void {
    const v = this.voice;
    this.voice = null;
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const now = ctx.currentTime;
    for (const g of [v.baseGain, v.chaseGain]) {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + Math.max(0.01, fade));
    }
    const pairs: Array<[AudioBufferSourceNode, GainNode]> = [
      [v.base, v.baseGain],
      [v.chase, v.chaseGain],
    ];
    for (const [src, gain] of pairs) {
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
      try {
        src.stop(now + Math.max(0.01, fade) + 0.05);
      } catch {
        src.disconnect();
        gain.disconnect();
      }
    }
  }

  private applyMood(mood: MusicMood, doorSweep: boolean, starting: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || !this.musicFilter) return;
    this.mood = mood;
    this.rampParam(this.musicBus.gain, this.wallDj ? 0 : MUSIC_LEVEL[mood], mood === 'outdoor' ? 0.45 : 0.8);
    const f = this.musicFilter.frequency;
    const now = ctx.currentTime;
    f.cancelScheduledValues(now);
    if (mood === 'outdoor') {
      f.setValueAtTime(doorSweep ? 520 : Math.max(60, f.value), now);
      f.exponentialRampToValueAtTime(OPEN_HZ, now + (doorSweep ? 1.15 : 0.6));
    } else if (mood === 'title') {
      if (starting) {
        f.setValueAtTime(TITLE_HZ, now);
      } else {
        f.setValueAtTime(Math.max(60, f.value), now);
        f.exponentialRampToValueAtTime(TITLE_HZ, now + 0.5);
      }
    } else if (mood === 'indoor') {
      if (starting) {
        f.setValueAtTime(INDOOR_HZ, now);
      } else {
        f.setValueAtTime(Math.max(60, f.value), now);
        f.exponentialRampToValueAtTime(INDOOR_HZ, now + 0.5);
      }
    }
  }

  private clearHomeTimer(): void {
    if (this.homeTimer !== null) {
      window.clearTimeout(this.homeTimer);
      this.homeTimer = null;
    }
  }

  // ───────────────────────── 上下文与工具 ─────────────────────────

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = MASTER_LEVEL;
      const glue = ctx.createDynamicsCompressor();
      glue.threshold.value = -10;
      glue.knee.value = 8;
      glue.ratio.value = 3;
      glue.attack.value = 0.004;
      glue.release.value = 0.22;
      master.connect(glue);
      glue.connect(ctx.destination);

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_LEVEL;
      sfxBus.connect(master);

      const musicBus = ctx.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(master);
      const musicFilter = ctx.createBiquadFilter();
      musicFilter.type = 'lowpass';
      musicFilter.frequency.value = OPEN_HZ;
      musicFilter.Q.value = 0.6;
      musicFilter.connect(musicBus);
      const musicDuck = ctx.createGain();
      musicDuck.gain.value = 1;
      musicDuck.connect(musicFilter);

      this.ctx = ctx;
      this.master = master;
      this.sfxBus = sfxBus;
      this.musicBus = musicBus;
      this.musicFilter = musicFilter;
      this.musicDuck = musicDuck;
      ctx.onstatechange = () => {
        if (this.ctx !== ctx) return;
        if (ctx.state === 'running') {
          this.tryStartWantedMusic();
          this.flushPendingMeow();
        } else if (this.wallDj) {
          // 系统中断音频时游戏可能仍在前台；恢复后从当前箭头续播。
          this.wallDj.audio = null;
          this.closeWallBus();
        }
      };
      return ctx;
    } catch {
      // 自动化浏览器或受限 WebView 无音频时安全降级，不阻塞玩法
      return null;
    }
  }

  private resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const state = ctx.state as string;
      if (state === 'suspended' || state === 'interrupted') {
        void ctx
          .resume()
          .then(() => {
            if (this.ctx === ctx && ctx.state === 'running') {
              this.tryStartWantedMusic();
              this.flushPendingMeow();
            }
          })
          .catch(() => undefined);
      }
    } catch {
      /* 等待下一次真实手势重试 */
    }
  }

  private rampParam(param: AudioParam, value: number, seconds: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(value, now + seconds);
  }

  // ───────────────────────── 程序音效（无噪声呼啸、无反镲） ─────────────────────────

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    if (this.isSilenced() || !ctx || !this.sfxBus || ctx.state !== 'running') return;
    try {
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.onended = () => {
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // 安全降级
    }
  }

  playUiTap(): void {
    this.playTone(620, 880, 0.06, 'sine', 0.08);
  }

  playFishSteal(): void {
    this.playTone(580, 880, 0.11, 'sine', 0.13, 0);
    this.playTone(880, 1120, 0.12, 'triangle', 0.11, 0.08);
    // 木盆翻倒碰地闷响
    this.playTone(230, 95, 0.16, 'triangle', 0.12, 0.12);
    this.playTone(150, 70, 0.14, 'sine', 0.1, 0.2);
  }

  playTableHop(): void {
    this.playTone(340, 560, 0.11, 'sine', 0.1, 0);
  }

  /** 落地软垫闷响，strength 0~1 */
  playLand(strength = 0.6): void {
    const s = Math.max(0.2, Math.min(1, strength));
    this.playTone(170, 85, 0.1, 'sine', 0.13 * s, 0);
    this.playTone(520, 360, 0.035, 'triangle', 0.035 * s, 0);
  }

  /** 吃鱼三连口 */
  playEatFish(): void {
    for (let i = 0; i < 3; i++) {
      this.playTone(470 + i * 40, 320 + i * 30, 0.06, 'triangle', 0.1, i * 0.13);
    }
    this.playTone(680, 920, 0.12, 'sine', 0.11, 0.42);
  }

  playBumpPasserby(): void {
    this.playTone(210, 145, 0.11, 'sine', 0.1, 0);
    this.playTone(165, 120, 0.09, 'triangle', 0.08, 0.04);
  }

  playVendorAlert(): void {
    this.playTone(320, 480, 0.12, 'sawtooth', 0.07, 0);
    this.playTone(460, 290, 0.14, 'sawtooth', 0.06, 0.11);
  }

  playJumpWall(): void {
    this.playTone(280, 640, 0.16, 'sine', 0.12, 0);
  }

  playDropWall(): void {
    this.playTone(440, 210, 0.14, 'triangle', 0.1, 0);
  }

  /** 音效可播放时返回实时上下文与音效总线 */
  private sfxOut(): { ctx: AudioContext; bus: GainNode } | null {
    const ctx = this.ctx;
    if (this.isSilenced() || !ctx || !this.sfxBus || ctx.state !== 'running') return null;
    return { ctx, bus: this.sfxBus };
  }

  /** 每次只预取本关速度，切关后丢弃旧解码结果。下载期间仍能用轻量合成拍点玩。 */
  private prepareWallTrack(tickSeconds: number): void {
    const ctx = this.ctx;
    const bpm = Math.round(30 / tickSeconds);
    if (!ctx || this.isSilenced() || this.wallTrack?.bpm === bpm) return;
    const track: NonNullable<typeof this.wallTrack> = { bpm, buffer: null };
    this.wallTrack = track;
    const url = new URL(`./assets/audio/wall-dj-${bpm}.flac`, import.meta.url);
    void fetchAudio(url.href)
      .then(data => this.wallTrack === track ? decodeAudio(ctx, data) : null)
      .then(buffer => {
        if (this.wallTrack === track && this.ctx === ctx) track.buffer = buffer;
      })
      .catch((err: unknown) => {
        if (this.wallTrack !== track) return;
        this.wallTrack = null; // 下次上墙可重试，本轮合成节拍照常运行。
        console.warn(`墙头配乐 ${bpm} BPM 加载失败`, describeError(err));
      });
  }

  startWallDj(tickSeconds: number, visit: number, synthOnly = false): void {
    this.stopWallDj();
    if (synthOnly) this.wallTrack = null;
    else this.prepareWallTrack(tickSeconds);
    const perf = performance.now();
    const audio = this.wallOutputTime(perf);
    // 第一声木击从采样 0 起播。显示和判定等同一声到达设备输出时才从 0 起算。
    const elapsed = audio === null || !this.ctx ? 0 : -Math.max(0, this.ctx.currentTime + 0.005 - audio);
    this.wallDj = { elapsed, perf, audio, paused: false, tickSeconds, visit, nextTick: 0, synthOnly, bus: null, source: null };
    if (this.musicBus) this.rampParam(this.musicBus.gain, 0, 0.12);
  }

  /** 把按下时的 DOM 时间戳映射到扬声器正在播放的拍点；无声时退回前台单调时钟。 */
  wallTime(eventTime?: number): number {
    const w = this.wallDj;
    if (!w) return 0;
    if (w.paused) return w.elapsed;
    const now = performance.now();
    const output = this.wallOutputTime(now);
    const delta = (now - w.perf) * 0.001;
    const elapsed = w.elapsed + (w.audio !== null && output !== null ? output - w.audio : delta);
    w.perf = now;
    w.elapsed = Math.max(w.elapsed, elapsed);
    w.audio = output;
    return w.elapsed + (eventTime === undefined ? 0 : (eventTime - now) * 0.001);
  }

  private wallOutputTime(now: number): number | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.isSilenced()) return null;
    const ts = ctx.getOutputTimestamp?.();
    if (ts?.performanceTime && ts.contextTime !== undefined && Math.abs(now - ts.performanceTime) < 500) {
      return ts.contextTime + (now - ts.performanceTime) * 0.001;
    }
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  updateWallDj(notes: readonly WallNote[], time: number): void {
    const w = this.wallDj;
    const o = this.sfxOut();
    if (!w || w.paused || w.source || !o || !this.master) return;
    const output = this.wallOutputTime(performance.now()) ?? o.ctx.currentTime;
    const latency = Math.max(0, o.ctx.currentTime - output);
    const buffer = w.synthOnly ? null : this.wallTrack?.buffer;
    if (buffer) {
      const slot = WALL_PHRASE_BEATS * 2 * w.tickSeconds;
      const when = Math.max(o.ctx.currentTime + 0.002, output - time);
      const offset = Math.max(0, time + when - output);
      if (offset >= slot) return;
      this.closeWallBus(); // 可在加载完成的当帧接替合成拍点，保持当前拍位。
      const bus = o.ctx.createGain();
      bus.gain.value = 0.64;
      bus.connect(this.master);
      const source = o.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(bus);
      source.onended = () => { source.disconnect(); bus.disconnect(); };
      source.start(when, (w.visit % WALL_PHRASE_COUNT) * slot + offset, slot - offset);
      w.bus = bus;
      w.source = source;
      this.countSfx('wall-dj-phrase');
      return;
    }
    if (!w.bus) {
      w.bus = o.ctx.createGain();
      w.bus.gain.value = 0.84;
      w.bus.connect(this.master);
    }
    w.nextTick = Math.max(w.nextTick, Math.ceil((time - 0.045) / w.tickSeconds));
    while (w.nextTick * w.tickSeconds <= time + 0.2 + latency) {
      const tick = w.nextTick++;
      const at = Math.max(o.ctx.currentTime + 0.002, output + tick * w.tickSeconds - time);
      synthWallDj(o.ctx, w.bus, at, tick, notes.find(n => n.tick === tick)?.key);
      this.countSfx('wall-dj-tick');
    }
  }

  private closeWallBus(hold = 0): void {
    const w = this.wallDj;
    const bus = w?.bus;
    if (!w || !bus || !this.ctx) return;
    const release = this.ctx.currentTime + hold;
    if (this.ctx.state !== 'running') bus.disconnect();
    bus.gain.setTargetAtTime(0, release, 0.008);
    if (w.source) w.source.stop(release + 0.06);
    else window.setTimeout(() => bus.disconnect(), (hold + 0.08) * 1000);
    w.source = null;
    w.bus = null;
  }

  stopWallDj(hold = 0): void {
    if (!this.wallDj) return;
    this.closeWallBus(hold);
    this.wallDj = null;
    if (this.musicBus) this.rampParam(this.musicBus.gain, MUSIC_LEVEL[this.mood], 0.25);
  }

  playWallTap(key: WallKey): void {
    const o = this.sfxOut();
    if (!o) return;
    synthWallTap(o.ctx, o.bus, o.ctx.currentTime + 0.002, key);
    this.countSfx(`wall-tap-${key}`);
  }

  /** 末拍下墙的收尾重音：墙头乐句正好在末拍处结束，这一下补上「落地」的鼓点。 */
  playWallFinish(): void {
    const o = this.sfxOut();
    if (!o) return;
    const at = o.ctx.currentTime + 0.002;
    synthWallTap(o.ctx, o.bus, at, 'down');
    synthWallDj(o.ctx, o.bus, at + 0.004, 0, 'down');
    this.countSfx('wall-finish');
  }

  /** 进入「闪电加速」档 */
  playLightningCharge(): void {
    const o = this.sfxOut();
    if (!o) return;
    synthLightningCharge(o.ctx, o.bus, o.ctx.currentTime + 0.005);
    this.countSfx('lightning-charge');
  }

  /** 变身「白色闪电」：音乐让一下位，突出变身 */
  playLightningTransform(): void {
    const o = this.sfxOut();
    if (!o) return;
    this.duckMusic(0.7, 0.3, 0.5);
    synthLightningTransform(o.ctx, o.bus, o.ctx.currentTime + 0.005);
    this.countSfx('lightning-transform');
  }

  /** 闪电退场放电 */
  playLightningEnd(): void {
    const o = this.sfxOut();
    if (!o) return;
    synthLightningEnd(o.ctx, o.bus, o.ctx.currentTime + 0.005);
    this.countSfx('lightning-end');
  }

  /** 与画面电火花同步的噼啪声（节流，避免过密） */
  playLightningSpark(level: number): void {
    const o = this.sfxOut();
    if (!o) return;
    const now = o.ctx.currentTime;
    if (now - this.lastSparkAt < 0.065 || Math.random() > 0.55) return;
    this.lastSparkAt = now;
    const lv = Math.max(0, Math.min(1, level));
    spark(o.ctx, o.bus, now + 0.002, 0.018 + lv * 0.03, 0.85 + Math.random() * 0.5);
    this.countSfx('lightning-spark');
  }

  /** 每帧传入闪电持续强度（0 = 停），驱动电流嗡鸣；变化很小时不重复排程 */
  setLightningHum(level: number): void {
    const lv = Math.max(0, Math.min(1, level));
    const o = this.sfxOut();
    if (!o) {
      if (lv === 0) this.stopLightningHum();
      return;
    }
    if (Math.abs(lv - this.humSent) < 0.025 && !(lv === 0 && this.humSent > 0)) return;
    if (!this.hum) this.hum = new LightningHum(o.ctx, o.bus);
    if (lv > 0 && this.humSent === 0) this.countSfx('lightning-hum-start');
    this.hum.set(lv, o.ctx.currentTime);
    this.humSent = lv;
  }

  private stopLightningHum(): void {
    if (this.hum && this.ctx) this.hum.set(0, this.ctx.currentTime);
    this.humSent = 0;
  }

  playStun(): void {
    this.playTone(390, 190, 0.22, 'sawtooth', 0.11, 0);
    this.playTone(280, 140, 0.28, 'sine', 0.11, 0.12);
    this.playTone(220, 120, 0.28, 'triangle', 0.09, 0.26);
  }

  /** 下墙时围墙通电合闸声 */
  playWallElectrify(): void {
    const o = this.sfxOut();
    if (!o) return;
    const now = o.ctx.currentTime;
    spark(o.ctx, o.bus, now + 0.002, 0.045, 1.15);
    this.playTone(320, 960, 0.09, 'sawtooth', 0.075, 0);
    this.playTone(980, 520, 0.12, 'triangle', 0.07, 0.045);
    this.countSfx('wall-electrify');
  }

  /** 跳上通电围墙被电击时的卡通高频高压滋啦颤音 */
  playElectrocute(): void {
    this.duckMusic(0.42, 0.25, 0.55);
    const o = this.sfxOut();
    if (o) {
      const now = o.ctx.currentTime;
      for (let i = 0; i < 6; i++) {
        spark(o.ctx, o.bus, now + i * 0.085, 0.052, 1.35);
      }
    }
    for (let i = 0; i < 6; i++) {
      this.playTone(135 + (i % 2) * 55, 185 + (i % 2) * 70, 0.085, 'sawtooth', 0.11, i * 0.085);
      this.playTone(620 + (i % 2) * 290, 440 + (i % 2) * 210, 0.08, 'square', 0.055, i * 0.085);
    }
    this.countSfx('wall-electrocute');
  }

  playEscapeSuccess(): void {
    this.duckMusic(0.45, 0.35, 0.7);
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.13, 0);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.13, 0.09);
    this.playTone(783.99, 1046.5, 0.22, 'triangle', 0.14, 0.18);
  }

  /** 第一关实操引导进入新操作提示的轻快叮咚音 */
  playGuideCue(): void {
    this.playTone(660, 880, 0.08, 'sine', 0.085, 0);
    this.playTone(990, 1180, 0.1, 'triangle', 0.075, 0.065);
  }

  /** 墙头口令语音：偏尖的女声喊 Ready / GO（预生成 wav，静音时不出声）。 */
  speakWallCue(word: 'Ready' | 'GO'): void {
    if (this.isSilenced()) return;
    if (!this.ensureContext()) return;
    this.resumeContext();
    const play = (): void => {
      const o = this.sfxOut();
      const buf = this.voiceBuffers?.[word === 'GO' ? 'go' : 'ready'];
      if (!o || !buf) {
        if (!this.voiceBuffers) void this.ensureVoicesDecoded().then(play);
        return;
      }
      const src = o.ctx.createBufferSource();
      src.buffer = buf;
      // 保留已选女声素材，压缩播放时间以便 Ready 和 GO 在一秒内接续。
      src.playbackRate.value = word === 'GO' ? 1.15 : 1.7;
      const gain = o.ctx.createGain();
      gain.gain.value = word === 'GO' ? 0.95 : 0.82;
      src.connect(gain);
      gain.connect(o.bus);
      src.onended = () => { src.disconnect(); gain.disconnect(); };
      src.start(o.ctx.currentTime + 0.005);
      this.countSfx(word === 'GO' ? 'wall-voice-go' : 'wall-voice-ready');
    };
    play();
  }

  /** 开局 3-2-1-GO 倒计时拍点音 */
  playCountdownTick(isGo: boolean): void {
    if (isGo) {
      this.playTone(587.33, 880, 0.14, 'triangle', 0.14, 0);
      this.playTone(880, 1174.66, 0.22, 'sine', 0.13, 0.07);
    } else {
      this.playTone(523.25, 480, 0.11, 'triangle', 0.12, 0);
    }
  }

  /** 关卡最后 10 秒倒计时紧迫嘀嗒音 */
  playUrgentTick(secLeft: number): void {
    const pitch = secLeft <= 3 ? 980 : 780;
    this.playTone(pitch, pitch * 0.88, 0.075, 'sine', secLeft <= 3 ? 0.12 : 0.085, 0);
  }

  /** 过关庆祝四音上行和弦 */
  playLevelClear(): void {
    this.duckMusic(0.4, 0.65, 0.85);
    this.playTone(523.25, 523.25, 0.14, 'triangle', 0.14, 0);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.14, 0.1);
    this.playTone(783.99, 783.99, 0.16, 'triangle', 0.14, 0.2);
    this.playTone(1046.5, 1046.5, 0.34, 'sine', 0.16, 0.31);
    this.playTone(1318.5, 1318.5, 0.3, 'triangle', 0.1, 0.34);
    this.countSfx('level-clear');
  }

  /** 第 10 关播放温情结局视频时温和淡出暂停背景音乐，避免与视频原声冲突 */
  pauseForEndingVideo(): void {
    this.clearHomeTimer();
    this.stopLightningHum();
    this.stopActiveMeow(0.08);
    this.wanted = 'off';
    this.stopVoice(0.32);
  }

  /** 关闭第 10 关结局视频后温和恢复封面配乐 */
  resumeAfterEndingVideo(): void {
    this.startTitleMusic();
  }

  /**
   * 采样当前猫叫对应的嘴部张合幅度 (0 = 闭嘴, 1 = 大张口喵叫)：
   * 音频已解码播放时严格跟随真实猫叫声浪包络，未解锁/静音时也可由短包络平滑驱动。
   */
  getMeowMouthOpen(nowPerfMs = performance.now()): number {
    const vis = this.activeMeowVis;
    if (!vis) return 0;
    const elapsed = nowPerfMs - vis.startPerfMs;
    if (elapsed < 0) return 0;
    if (elapsed >= vis.durationMs) {
      this.activeMeowVis = null;
      return 0;
    }
    const u = elapsed / Math.max(1, vis.durationMs);
    if (vis.env && vis.env.length > 1) {
      const f = u * (vis.env.length - 1);
      const i0 = Math.floor(f);
      const i1 = Math.min(vis.env.length - 1, i0 + 1);
      const frac = f - i0;
      const val = vis.env[i0] * (1 - frac) + vis.env[i1] * frac;
      return Math.min(1, Math.max(0, val * vis.scale));
    }
    // 兜底平滑「喵～」双峰韵律包络（快速张嘴 → 饱满发声 → 自然合拢）
    const env = Math.sin(Math.min(1, u) * Math.PI) * (0.78 + 0.22 * Math.sin(u * Math.PI * 2.5));
    return Math.min(1, Math.max(0, env * vis.scale));
  }

  /** 播放真实录屏大嗓门猫叫（带防连刷冷却与情绪音高微调，避免重叠吵耳） */
  playMeow(mood: MeowMood = 'start', delay = 0): void {
    const o = this.sfxOut();
    if (!o) {
      if (!this.isSilenced()) {
        this.pendingMeow = { mood, atMs: performance.now() };
      }
      this.activeMeowVis = {
        env: null,
        startPerfMs: performance.now() + Math.max(0, delay) * 1000,
        durationMs: mood === 'caught' ? 540 : mood === 'wrong' ? 380 : 480,
        scale: mood === 'caught' ? 1.0 : 0.88,
      };
      return;
    }
    const buffers = this.meowBuffers;
    if (!buffers || buffers.length === 0) {
      this.pendingMeow = { mood, atMs: performance.now() };
      void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
      this.activeMeowVis = {
        env: null,
        startPerfMs: performance.now() + Math.max(0, delay) * 1000,
        durationMs: mood === 'caught' ? 540 : 460,
        scale: 0.86,
      };
      return;
    }
    const now = o.ctx.currentTime;
    // 普通猫叫至少间隔 1.5s，避免频繁触发重叠；被抓猫叫由 playCaught 单独必播
    if (mood !== 'caught' && now - this.lastMeowAt < 1.5) return;
    this.lastMeowAt = now;

    // 按情绪选择不同猫叫切片与自然音高偏移（柔和耐听，不突兀炸耳）
    let idx = 0;
    let rate = 1.0;
    let level = 0.09;
    if (mood === 'start') {
      idx = 0;
      rate = 1.04;
      level = 0.08;
    } else if (mood === 'steal') {
      idx = this.meowVariantCursor % buffers.length;
      this.meowVariantCursor += 1;
      rate = idx === 0 ? 1.06 : 1.09;
      level = 0.09;
    } else if (mood === 'wrong') {
      idx = (this.meowVariantCursor + 1) % buffers.length;
      this.meowVariantCursor += 1;
      rate = 1.12;
      level = 0.1;
    } else {
      idx = buffers.length > 1 ? 1 : 0;
      rate = 0.96;
      level = 0.11;
    }

    const buffer = buffers[idx] ?? buffers[0];
    const env = this.meowEnvelopes?.[idx] ?? this.meowEnvelopes?.[0] ?? null;
    this.stopActiveMeow(0.06);
    const actualDelay = Math.max(0.002, delay);
    const startAt = now + actualDelay;
    this.activeMeowVis = {
      env,
      startPerfMs: performance.now() + actualDelay * 1000,
      durationMs: Math.max(220, (buffer.duration / rate) * 1000),
      scale: mood === 'caught' ? 1.0 : 0.94,
    };
    const src = o.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const tone = o.ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 4600;
    const gain = o.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(level, startAt + 0.025);
    src.connect(tone);
    tone.connect(gain);
    gain.connect(o.bus);
    const entry = { src, gain };
    this.activeMeow = entry;
    src.onended = () => {
      if (this.activeMeow === entry) this.activeMeow = null;
      src.disconnect();
      tone.disconnect();
      gain.disconnect();
    };
    src.start(startAt);
    this.countSfx('meow');
    this.countSfx(`meow-${mood}`);
  }

  /** 被抓 / 被推出画面结算音：撞击 → 晕乎乎下坠 → 「哎——呀」两音下行 → 真实大嗓门委屈「喵～」 */
  playCaught(kind: CaughtKind = 'vendor'): void {
    this.stopLightningHum();
    this.stopActiveMeow(0.05);
    this.pendingMeow = null;
    const o = this.sfxOut();
    if (!o) {
      this.activeMeowVis = {
        env: null,
        startPerfMs: performance.now() + 20,
        durationMs: 560,
        scale: 1.0,
      };
      return;
    }
    const buffers = this.meowBuffers;
    const meowIdx = buffers && buffers.length > 1 ? 1 : 0;
    const meowBuf = buffers && buffers.length > 0 ? (buffers[meowIdx] ?? buffers[0]) : null;
    const meowEnv = this.meowEnvelopes?.[meowIdx] ?? this.meowEnvelopes?.[0] ?? null;
    synthCaught(o.ctx, o.bus, o.ctx.currentTime + 0.005, kind, meowBuf);
    this.activeMeowVis = {
      env: meowEnv,
      startPerfMs: performance.now() + 25,
      durationMs: meowBuf ? Math.max(280, (meowBuf.duration / 0.96) * 1000) : 540,
      scale: 1.0,
    };
    this.countSfx(`caught-${kind}`);
    if (meowBuf) {
      this.lastMeowAt = o.ctx.currentTime + 0.8;
      this.countSfx('meow');
      this.countSfx('meow-caught');
    }
  }
}
