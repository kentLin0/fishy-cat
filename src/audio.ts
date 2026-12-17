import musicLoopUrl from './assets/audio/cat-stroll-loop.mp3?url';
import musicChaseUrl from './assets/audio/cat-stroll-chase.mp3?url';
import meow1Url from './assets/audio/cat-meow-1.mp3?url';
import meow2Url from './assets/audio/cat-meow-2.mp3?url';
import voiceReadyUrl from './assets/audio/voice-ready.wav?url';
import voiceGoUrl from './assets/audio/voice-go.wav?url';
import foleySplashUrl from './assets/audio/foley-basin-splash.mp3?url';
import foleyBroomUrl from './assets/audio/foley-broom-whoosh.mp3?url';
import foleyPawUrl from './assets/audio/foley-paw-land.mp3?url';
import foleyTableHopUrl from './assets/audio/foley-table-hop.wav?url';
import foleyVendorHitUrl from './assets/audio/foley-vendor-hit.wav?url';
import {
  LightningHum,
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
import { waitIfBackgroundPreloadPaused } from './ui/asset-preloader';

/**
 * 《爱吃鱼的猫》音频：Web Audio 三路总线（主 → 压缩 → 输出；音效总线；音乐总线 → 低通 → 闪避）。
 *
 * 背景音乐分街道漫步主旋律（120 BPM，32 小节 = 64 秒）与商贩追击配乐（~130 BPM，32 小节 = 59.117 秒），
 * 文件结构均为「循环尾 0.5 s | 循环体 | 循环头 0.5 s」，用 loopStart / loopEnd 截取中段，
 * 无论解码器是否裁掉 MP3 编码器延迟都能无缝循环，并在漫步态与追击态间做互补交叉淡化。
 */
const MUSIC_PAD_SECONDS = 0.5;
const BASE_MUSIC_LOOP_SECONDS = 64;
const CHASE_MUSIC_LOOP_SECONDS = 59.117;
const SOUND_PREF_KEY = 'craft_cat_going_out_sound';
const WALL_LOOP_PAD = 0.5;
const WALL_SECTION_START_BEATS = [0, 32, 96, 64] as const;

const MASTER_LEVEL = 0.62;
const SFX_LEVEL = 1.05;

export const AUDIO_MASTER_DSP_CONFIG = {
  masterLevel: MASTER_LEVEL,
  glue: { threshold: -10, knee: 8, ratio: 3, attack: 0.004, release: 0.22 },
  limiter: { threshold: -1.2, knee: 0, ratio: 20, attack: 0.001, release: 0.08 },
  softClipCeil: 0.94,
  softClipSamples: 2048,
} as const;

/**
 * 构建主音频总线压限与末级软削波链（Master -> Glue -> Limiter -> WaveShaper），
 * 供运行期混音总线与离线过载压测同源复用。
 */
export function buildMasterDspChain(
  ctx: BaseAudioContext,
  initialGain: number,
): {
  master: GainNode;
  glue: DynamicsCompressorNode;
  limiter: DynamicsCompressorNode;
  softClipper: WaveShaperNode | null;
  outNode: AudioNode;
} {
  const master = ctx.createGain();
  master.gain.value = initialGain;
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = AUDIO_MASTER_DSP_CONFIG.glue.threshold;
  glue.knee.value = AUDIO_MASTER_DSP_CONFIG.glue.knee;
  glue.ratio.value = AUDIO_MASTER_DSP_CONFIG.glue.ratio;
  glue.attack.value = AUDIO_MASTER_DSP_CONFIG.glue.attack;
  glue.release.value = AUDIO_MASTER_DSP_CONFIG.glue.release;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = AUDIO_MASTER_DSP_CONFIG.limiter.threshold;
  limiter.knee.value = AUDIO_MASTER_DSP_CONFIG.limiter.knee;
  limiter.ratio.value = AUDIO_MASTER_DSP_CONFIG.limiter.ratio;
  limiter.attack.value = AUDIO_MASTER_DSP_CONFIG.limiter.attack;
  limiter.release.value = AUDIO_MASTER_DSP_CONFIG.limiter.release;
  const softClipper = typeof ctx.createWaveShaper === 'function' ? ctx.createWaveShaper() : null;
  if (softClipper) {
    const samples = AUDIO_MASTER_DSP_CONFIG.softClipSamples;
    const curve = new Float32Array(samples);
    const ceil = AUDIO_MASTER_DSP_CONFIG.softClipCeil;
    for (let i = 0; i < samples; i++) {
      const x = (i / (samples - 1)) * 2 - 1;
      curve[i] = ceil * Math.tanh(x / ceil);
    }
    softClipper.curve = curve;
    softClipper.oversample = '2x';
  }
  master.connect(glue);
  glue.connect(limiter);
  const outNode: AudioNode = softClipper ?? limiter;
  if (softClipper) {
    limiter.connect(softClipper);
  }
  return { master, glue, limiter, softClipper, outNode };
}
const MUSIC_LEVEL: Record<MusicMood, number> = { off: 0, title: 0.21, indoor: 0.16, outdoor: 0.26 };
const CHASE_LAYER_MAX = 1.0;
const OPEN_HZ = 16000;
const TITLE_HZ = 3400;
const INDOOR_HZ = 760;

export type MusicMood = 'off' | 'title' | 'indoor' | 'outdoor';
export type MeowMood = 'start' | 'steal' | 'wrong' | 'caught';

/** 人类听觉对声压近似呈幂/对数响应，使用 gamma 2.2 将线性滑块滑感映射为自然分贝衰减曲线 */
function volumeToPerceptualGain(v: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
  return clamped <= 0.001 ? 0 : Math.pow(clamped, 2.2);
}

export interface AudioDebugState {
  unlocked: boolean;
  contextState: string;
  muted: boolean;
  musicLoaded: boolean;
  chaseLoaded: boolean;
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
  baseGain: GainNode;
  chase: AudioBufferSourceNode | null;
  chaseGain: GainNode | null;
  startedAt: number;
}

function loadMutedPref(): boolean {
  try {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mute') === '1') {
      return true;
    }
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

interface FetchRetryOptions {
  timeoutMs?: number;
  maxAttempts?: number;
  baseDelayMs?: number;
  cooldownMs?: number;
}

class HttpAudioStatusError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchAudioOnce(url: string, timeoutMs: number): Promise<ArrayBuffer> {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : 0;
  try {
    const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) throw new HttpAudioStatusError(res.status, `背景音乐加载失败 HTTP ${res.status}`);
    return await res.arrayBuffer();
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

async function fetchAudioWithRetry(url: string, options?: FetchRetryOptions): Promise<ArrayBuffer> {
  const timeoutMs = options?.timeoutMs ?? 9000;
  const maxAttempts = Math.max(1, options?.maxAttempts ?? 3);
  const baseDelayMs = options?.baseDelayMs ?? 450;
  let lastErr: unknown = new Error('音频加载失败');

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fetchAudioOnce(url, timeoutMs);
    } catch (err) {
      lastErr = err;
      const status = err instanceof HttpAudioStatusError ? err.status : 0;
      const nonRetryableClientError = status >= 400 && status < 500 && status !== 408 && status !== 429;
      if (nonRetryableClientError || attempt >= maxAttempts) {
        break;
      }
      await sleep(baseDelayMs * Math.pow(2, attempt - 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(describeError(lastErr));
}

class ResilientAudioCache {
  private bytes: ArrayBuffer | null = null;
  private inflight: Promise<ArrayBuffer> | null = null;
  private lastFailAt = 0;
  private readonly url: string;
  private readonly options: FetchRetryOptions;

  constructor(url: string, options: FetchRetryOptions = {}) {
    this.url = url;
    this.options = options;
  }

  load(force = false): Promise<ArrayBuffer> {
    if (this.bytes) return Promise.resolve(this.bytes);
    if (this.inflight) return this.inflight;
    const cooldownMs = this.options.cooldownMs ?? 1200;
    if (!force && this.lastFailAt > 0 && Date.now() - this.lastFailAt < cooldownMs) {
      return Promise.reject(new Error('音频加载重试冷却中'));
    }
    const req = fetchAudioWithRetry(this.url, this.options)
      .then((buf) => {
        this.bytes = buf;
        this.lastFailAt = 0;
        return buf;
      })
      .catch((err) => {
        this.lastFailAt = Date.now();
        throw err;
      })
      .finally(() => {
        if (this.inflight === req) this.inflight = null;
      });
    this.inflight = req;
    return req;
  }

  /** 解码为 AudioBuffer 后释放原始编码字节，避免同一份音频长期占用双份内存 */
  releaseBytes(): void {
    if (!this.inflight) {
      this.bytes = null;
    }
  }
}

const primaryMusicCache = new ResilientAudioCache(musicLoopUrl, {
  timeoutMs: 25000,
  maxAttempts: 3,
  baseDelayMs: 450,
  cooldownMs: 1200,
});
const chaseMusicCache = new ResilientAudioCache(musicChaseUrl, {
  timeoutMs: 25000,
  maxAttempts: 3,
  baseDelayMs: 450,
  cooldownMs: 1200,
});
const meowCaches = [
  new ResilientAudioCache(meow1Url, { timeoutMs: 18000, maxAttempts: 2, baseDelayMs: 350, cooldownMs: 1200 }),
  new ResilientAudioCache(meow2Url, { timeoutMs: 18000, maxAttempts: 2, baseDelayMs: 350, cooldownMs: 1200 }),
] as const;
const voiceCaches = {
  ready: new ResilientAudioCache(voiceReadyUrl, { timeoutMs: 18000, maxAttempts: 2, baseDelayMs: 350, cooldownMs: 1200 }),
  go: new ResilientAudioCache(voiceGoUrl, { timeoutMs: 18000, maxAttempts: 2, baseDelayMs: 350, cooldownMs: 1200 }),
};
type FoleySampleKind = 'splash' | 'broom' | 'paw' | 'tableHop' | 'vendorHit';
const foleyCaches: Record<FoleySampleKind, ResilientAudioCache> = {
  splash: new ResilientAudioCache(foleySplashUrl, { timeoutMs: 12000, maxAttempts: 2, baseDelayMs: 300, cooldownMs: 1200 }),
  broom: new ResilientAudioCache(foleyBroomUrl, { timeoutMs: 12000, maxAttempts: 2, baseDelayMs: 300, cooldownMs: 1200 }),
  paw: new ResilientAudioCache(foleyPawUrl, { timeoutMs: 12000, maxAttempts: 2, baseDelayMs: 300, cooldownMs: 1200 }),
  tableHop: new ResilientAudioCache(foleyTableHopUrl, { timeoutMs: 12000, maxAttempts: 2, baseDelayMs: 300, cooldownMs: 1200 }),
  vendorHit: new ResilientAudioCache(foleyVendorHitUrl, { timeoutMs: 12000, maxAttempts: 2, baseDelayMs: 300, cooldownMs: 1200 }),
};

/** 释放所有全局音频预取原始 ArrayBuffer，供解码完成后回收或 HMR 销毁 */
export function clearAudioByteCaches(): void {
  primaryMusicCache.releaseBytes();
  chaseMusicCache.releaseBytes();
  for (const c of meowCaches) c.releaseBytes();
  voiceCaches.ready.releaseBytes();
  voiceCaches.go.releaseBytes();
  for (const c of Object.values(foleyCaches)) c.releaseBytes();
}

/** 尽早发起主旋律预加载并与首屏共享字节缓存；网络异常时安全返回 null，后续可随时重拉。 */
export function preloadPrimaryMusicBytes(force = false): Promise<ArrayBuffer | null> {
  return primaryMusicCache.load(force).catch(() => null);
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

export interface AudioBusTelemetry {
  unlocked: boolean;
  contextState: string;
  muted: boolean;
  peakLinear: number;
  rmsDb: number;
  clippedSamples: number;
  lowBandAvg: number;
  midBandAvg: number;
  highBandAvg: number;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private busAnalyser: AnalyserNode | null = null;
  private busTimeBuf: Float32Array<ArrayBuffer> | null = null;
  private busFreqBuf: Uint8Array<ArrayBuffer> | null = null;
  private sfxBus: GainNode | null = null;
  private sfxMasterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicMasterGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicDuck: GainNode | null = null;

  private muted = loadMutedPref();
  private hostMuted = false;
  private bgmVolume = 1;
  private sfxVolume = 1;
  private voiceBuffers: { ready: AudioBuffer; go: AudioBuffer } | null = null;
  private voicesDecoding: Promise<void> | null = null;
  private baseBuffer: AudioBuffer | null = null;
  private chaseBuffer: AudioBuffer | null = null;
  private meowBuffers: AudioBuffer[] | null = null;
  private meowEnvelopes: Float32Array[] | null = null;
  private activeMeowVis: {
    env: Float32Array | null;
    startPerfMs: number;
    durationMs: number;
    scale: number;
  } | null = null;
  private baseDecoding: Promise<void> | null = null;
  private chaseDecoding: Promise<void> | null = null;
  private meowsDecoding: Promise<void> | null = null;
  private secondaryWarmed = false;
  private voice: MusicVoice | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceSource2: AudioBufferSourceNode | null = null;
  private ambienceLfo: OscillatorNode | null = null;
  private activeMeow: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private pendingMeow: { mood: MeowMood; atMs: number } | null = null;
  private lastMeowAt = -10;
  private lastUiTapAt = -1;
  private readonly maxConcurrentSfxVoices = 14;
  private readonly activeSfxVoices: Array<{
    stopAt: (t: number) => void;
    release: () => void;
    startTime: number;
    gainPeak: number;
    protected?: boolean;
  }> = [];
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
    freeLoop: boolean;
    waiting: boolean;
    bus: GainNode | null;
    filter: BiquadFilterNode | null;
    source: AudioBufferSourceNode | null;
  } | null = null;
  private readonly sfxCounts: Record<string, number> = {};
  private foleyNoiseBuf: AudioBuffer | null = null;
  private foleySamples: Partial<Record<FoleySampleKind, AudioBuffer>> = {};
  private foleysDecoding: Promise<void> | null = null;
  private readonly foleyBags: Record<'splash' | 'wood' | 'thud' | 'whoosh', number[]> = {
    splash: [],
    wood: [],
    thud: [],
    whoosh: [],
  };
  private readonly onNetworkOnline = (): void => {
    if (this.isSilenced()) return;
    if (!this.baseBuffer || !this.chaseBuffer) {
      void this.ensureMusicDecoded(true);
    }
    this.tryStartWantedMusic();
  };

  constructor() {
    // 首屏仅先拉主旋律字节以秒开封面bgm；追逐层、猫叫、语音与拟音全部延后至揭幕稳定期按需温热
    void preloadPrimaryMusicBytes();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onNetworkOnline);
    }
  }

  /** 在首屏稳定后或开跑时按顺序温和预拉次级 9 轨音效（幂等防重入） */
  warmSecondaryAudio(): void {
    if (this.secondaryWarmed) return;
    this.secondaryWarmed = true;
    void preloadPrimaryMusicBytes().finally(async () => {
      await waitIfBackgroundPreloadPaused();
      await chaseMusicCache.load().catch(() => undefined);
      await waitIfBackgroundPreloadPaused();
      await Promise.all(meowCaches.map((c) => c.load())).catch(() => undefined);
      await waitIfBackgroundPreloadPaused();
      await Promise.all([voiceCaches.ready.load(), voiceCaches.go.load()]).catch(() => undefined);
      await waitIfBackgroundPreloadPaused();
      await Promise.all([
        foleyCaches.splash.load(),
        foleyCaches.broom.load(),
        foleyCaches.paw.load(),
        foleyCaches.tableHop.load(),
        foleyCaches.vendorHit.load(),
      ]).catch(() => undefined);
    });
  }

  // ───────────────────────── 生命周期 ─────────────────────────

  private isSilenced(): boolean {
    return this.muted || this.hostMuted;
  }

  private wakeAudioHardware(ctx: AudioContext): void {
    if (ctx.state === 'running') return;
    try {
      const buf = ctx.createBuffer(1, 1, Math.max(8000, ctx.sampleRate || 22050));
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          /* ignore */
        }
      };
      src.start(0);
    } catch {
      /* 部分限制态浏览器不允许在手势外 start，交给后续手势与 resume 接管 */
    }
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (this.isSilenced() && this.master) {
      this.master.gain.setValueAtTime(0, ctx.currentTime);
    }
    this.wakeAudioHardware(ctx);
    this.resumeContext();
    if (this.isSilenced()) return;
    void this.ensureMusicDecoded(false);
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    void this.ensureFoleysDecoded();
    this.tryStartWantedMusic();
  }

  /** 加载进场即尝试播放封面背景音乐（允许自动播放则直接响起；若被浏览器策略挂起，则在首次任意交互时自动接续起播） */
  startTitleMusic(): void {
    this.clearHomeTimer();
    if (this.wanted === 'off') {
      this.wanted = 'title';
    }
    if (this.isSilenced()) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.wakeAudioHardware(ctx);
    this.resumeContext();
    void this.ensureMusicDecoded(true);
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    void this.ensureFoleysDecoded();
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
    void this.ensureMusicDecoded(false);
    this.tryStartWantedMusic();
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
    if (this.wallDj) this.prepareWallTrack(this.wallDj.tickSeconds);
    this.resumeContext();
    if (this.master) this.rampParam(this.master.gain, MASTER_LEVEL, 0.12);
    void this.ensureMeowsDecoded();
    void this.ensureVoicesDecoded();
    void this.ensureFoleysDecoded();
    void this.ensureMusicDecoded(true).then(() => {
      if (this.wanted !== 'off' && !this.voice && this.canPlayMusic()) this.tryStartWantedMusic();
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

  setBgmVolume(volume: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    if (this.musicMasterGain) {
      this.rampParam(this.musicMasterGain.gain, volumeToPerceptualGain(this.bgmVolume), 0.06);
    }
  }

  setSfxVolume(volume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1));
    if (this.sfxMasterGain) {
      this.rampParam(this.sfxMasterGain.gain, volumeToPerceptualGain(this.sfxVolume), 0.06);
    }
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onNetworkOnline);
    }
    this.stopWallDj();
    this.clearHomeTimer();
    if (this.suspendTimer !== null) window.clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    this.stopLightningHum();
    this.stopActiveMeow(0);
    this.pendingMeow = null;
    this.stopVoice(0);
    if (this.ambienceSource) {
      try { this.ambienceSource.stop(); } catch { /* ignore */ }
      this.ambienceSource = null;
    }
    if (this.ambienceSource2) {
      try { this.ambienceSource2.stop(); } catch { /* ignore */ }
      this.ambienceSource2 = null;
    }
    if (this.ambienceLfo) {
      try { this.ambienceLfo.stop(); } catch { /* ignore */ }
      this.ambienceLfo = null;
    }
    if (this.ctx) {
      this.ctx.onstatechange = null;
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.busAnalyser = null;
    this.busTimeBuf = null;
    this.busFreqBuf = null;
    this.baseBuffer = null;
    this.chaseBuffer = null;
    this.wallTrack = null;
    this.meowBuffers = null;
    this.voiceBuffers = null;
    this.foleySamples = {};
    this.baseDecoding = null;
    this.chaseDecoding = null;
    this.meowsDecoding = null;
    this.voicesDecoding = null;
    this.foleysDecoding = null;
    clearAudioByteCaches();
  }

  getDebugState(): AudioDebugState {
    return {
      unlocked: Boolean(this.ctx),
      contextState: this.ctx ? String(this.ctx.state) : 'none',
      muted: this.muted,
      musicLoaded: Boolean(this.baseBuffer),
      chaseLoaded: Boolean(this.chaseBuffer),
      meowLoaded: Boolean(this.meowBuffers && this.meowBuffers.length > 0),
      musicPlaying: Boolean(this.voice),
      musicMood: this.mood,
      chaseLevel: Number(this.chaseLevel.toFixed(2)),
      musicError: this.musicError,
      lightningHum: Number((this.hum?.level ?? 0).toFixed(2)),
      sfxCounts: { ...this.sfxCounts },
    };
  }

  /**
   * 从末级输出旁的只读 AnalyserNode 采集混音总线瞬时峰值、RMS(dB)、削波数及三段频谱均值。
   * 仅作工程校验探针，绝不接入主音频信号链路。
   */
  sampleBusTelemetry(): AudioBusTelemetry {
    if (!this.ctx || !this.busAnalyser) {
      return {
        unlocked: Boolean(this.ctx),
        contextState: this.ctx ? String(this.ctx.state) : 'none',
        muted: this.isSilenced(),
        peakLinear: 0,
        rmsDb: -120,
        clippedSamples: 0,
        lowBandAvg: 0,
        midBandAvg: 0,
        highBandAvg: 0,
      };
    }
    const timeSize = this.busAnalyser.fftSize;
    const freqSize = this.busAnalyser.frequencyBinCount;
    if (!this.busTimeBuf || this.busTimeBuf.length !== timeSize) {
      this.busTimeBuf = new Float32Array(timeSize);
    }
    if (!this.busFreqBuf || this.busFreqBuf.length !== freqSize) {
      this.busFreqBuf = new Uint8Array(freqSize);
    }
    this.busAnalyser.getFloatTimeDomainData(this.busTimeBuf);
    this.busAnalyser.getByteFrequencyData(this.busFreqBuf);

    let peakLinear = 0;
    let sumSq = 0;
    let clippedSamples = 0;
    for (let i = 0; i < timeSize; i++) {
      const s = this.busTimeBuf[i];
      const abs = Math.abs(s);
      if (abs > peakLinear) peakLinear = abs;
      if (abs >= 0.999) clippedSamples++;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, timeSize));
    const rmsDb = rms > 1e-6 ? Number((20 * Math.log10(rms)).toFixed(2)) : -120;

    const avgBand = (start: number, end: number): number => {
      const hi = Math.min(freqSize, end);
      if (hi <= start) return 0;
      let total = 0;
      for (let i = start; i < hi; i++) total += this.busFreqBuf![i];
      return Number((total / (hi - start)).toFixed(2));
    };

    return {
      unlocked: true,
      contextState: String(this.ctx.state),
      muted: this.isSilenced(),
      peakLinear: Number(peakLinear.toFixed(4)),
      rmsDb,
      clippedSamples,
      lowBandAvg: avgBand(0, 16),
      midBandAvg: avgBand(16, 96),
      highBandAvg: avgBand(96, freqSize),
    };
  }

  private countSfx(name: string): void {
    this.sfxCounts[name] = (this.sfxCounts[name] ?? 0) + 1;
  }

  // ───────────────────────── 背景音乐 ─────────────────────────

  /** 出门开跑：无论封面音乐播到第几小节，均重置到第 1 小节起播并低通由闷到亮扫开 */
  startRunMusic(tickSeconds: number): void {
    this.warmSecondaryAudio();
    this.clearHomeTimer();
    this.wanted = 'outdoor';
    this.pendingRunReset = true;
    if (this.isSilenced()) return;
    if (!this.ensureContext()) return;
    this.prepareWallTrack(tickSeconds);
    this.resumeContext();
    if (!this.canPlayMusic()) {
      void this.ensureMusicDecoded(true);
      return;
    }
    this.pendingRunReset = false;
    this.startVoice('outdoor', true);
    void this.ensureMusicDecoded(true);
  }

  /** 每帧传入追逐强度（0~1），在漫步主旋律与追击配乐间平滑互补交叉淡化 */
  setChaseLevel(level: number): void {
    const target = Math.max(0, Math.min(1, level));
    this.chaseLevel = target;
    const v = this.voice;
    const ctx = this.ctx;
    if (!v || !v.chaseGain || !ctx) return;
    const active = this.mood === 'outdoor' && target >= 0.35;
    const chaseTarget = active ? CHASE_LAYER_MAX : 0;
    if (Math.abs(chaseTarget - this.chaseSent) < 0.01) return;
    const baseTarget = active ? 0 : 1;
    const now = ctx.currentTime;
    const tau = active ? 0.14 : 0.38;
    v.chaseGain.gain.cancelScheduledValues(now);
    v.chaseGain.gain.setValueAtTime(v.chaseGain.gain.value, now);
    v.chaseGain.gain.setTargetAtTime(chaseTarget, now, tau);
    v.baseGain.gain.cancelScheduledValues(now);
    v.baseGain.gain.setValueAtTime(v.baseGain.gain.value, now);
    v.baseGain.gain.setTargetAtTime(baseTarget, now, tau);
    this.chaseSent = chaseTarget;
  }

  /** 眩晕：两层音乐同步慢速摇摆变调，并短暂变闷 */
  musicStun(duration: number): void {
    const v = this.voice;
    const ctx = this.ctx;
    if (!v || !ctx || !this.musicFilter) return;
    const now = ctx.currentTime;
    const d = Math.max(0.8, duration);
    for (const src of [v.base, v.chase]) {
      if (!src) continue;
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
        if (!src) continue;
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
    return Boolean(this.ctx && this.ctx.state === 'running' && this.baseBuffer && !this.isSilenced());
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

  private async decodeAndValidateMusicTrack(
    ctx: AudioContext,
    bytes: ArrayBuffer,
    label: string,
    loopSeconds: number,
  ): Promise<AudioBuffer> {
    const buf = await decodeAudio(ctx, bytes.slice(0));
    const minSeconds = MUSIC_PAD_SECONDS * 2 + loopSeconds - 0.08;
    if (buf.duration < minSeconds) {
      throw new Error(`${label}时长异常：${buf.duration.toFixed(2)}s`);
    }
    return buf;
  }

  private ensureBaseMusicDecoded(forceRetry = false): Promise<void> {
    if (this.baseBuffer) return Promise.resolve();
    if (this.baseDecoding) return this.baseDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const task = primaryMusicCache
      .load(forceRetry)
      .then((raw) => this.decodeAndValidateMusicTrack(ctx, raw, '背景音乐', BASE_MUSIC_LOOP_SECONDS))
      .then((base) => {
        if (this.ctx !== ctx) return;
        this.baseBuffer = base;
        primaryMusicCache.releaseBytes();
        this.musicError = '';
        this.tryStartWantedMusic();
      })
      .catch((err: unknown) => {
        if (this.ctx === ctx) {
          this.musicError = describeError(err);
        }
      })
      .finally(() => {
        if (this.baseDecoding === task) this.baseDecoding = null;
      });
    this.baseDecoding = task;
    return task;
  }

  private ensureChaseMusicDecoded(forceRetry = false): Promise<void> {
    if (this.chaseBuffer) return Promise.resolve();
    if (this.chaseDecoding) return this.chaseDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const task = chaseMusicCache
      .load(forceRetry)
      .then((raw) => this.decodeAndValidateMusicTrack(ctx, raw, '追逐音轨', CHASE_MUSIC_LOOP_SECONDS))
      .then((chase) => {
        if (this.ctx !== ctx) return;
        this.chaseBuffer = chase;
        chaseMusicCache.releaseBytes();
        this.attachChaseLayerIfReady();
      })
      .catch(() => {
        // 追逐叠层失败绝不阻断或覆盖主旋律播放状态
      })
      .finally(() => {
        if (this.chaseDecoding === task) this.chaseDecoding = null;
      });
    this.chaseDecoding = task;
    return task;
  }

  private ensureMusicDecoded(forceRetry = false): Promise<void> {
    const basePromise = this.ensureBaseMusicDecoded(forceRetry);
    void this.ensureChaseMusicDecoded(forceRetry);
    return basePromise;
  }

  private ensureMeowsDecoded(): Promise<void> {
    if (this.meowBuffers) return Promise.resolve();
    if (this.meowsDecoding) return this.meowsDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const task = Promise.all(meowCaches.map((c) => c.load()))
      .then(async (rawList) => {
        const decoded = await Promise.all(rawList.map((raw) => decodeAudio(ctx, raw.slice(0))));
        if (this.ctx !== ctx) return;
        this.meowBuffers = decoded;
        for (const c of meowCaches) c.releaseBytes();
        this.meowEnvelopes = decoded.map((buf) => extractMeowEnvelope(buf));
        const pending = this.pendingMeow;
        this.pendingMeow = null;
        if (pending && performance.now() - pending.atMs <= 450 && !this.isSilenced()) {
          this.playMeow(pending.mood, 0.02);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.meowsDecoding === task) this.meowsDecoding = null;
      });
    this.meowsDecoding = task;
    return task;
  }

  private ensureVoicesDecoded(): Promise<void> {
    if (this.voiceBuffers) return Promise.resolve();
    if (this.voicesDecoding) return this.voicesDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const task = Promise.all([voiceCaches.ready.load(), voiceCaches.go.load()])
      .then(async ([ready, go]) => {
        const [readyBuf, goBuf] = await Promise.all([decodeAudio(ctx, ready.slice(0)), decodeAudio(ctx, go.slice(0))]);
        if (this.ctx !== ctx) return;
        this.voiceBuffers = { ready: readyBuf, go: goBuf };
        voiceCaches.ready.releaseBytes();
        voiceCaches.go.releaseBytes();
      })
      .catch(() => undefined)
      .finally(() => {
        if (this.voicesDecoding === task) this.voicesDecoding = null;
      });
    this.voicesDecoding = task;
    return task;
  }

  private ensureFoleysDecoded(): Promise<void> {
    if (
      this.foleySamples.splash &&
      this.foleySamples.broom &&
      this.foleySamples.paw &&
      this.foleySamples.tableHop &&
      this.foleySamples.vendorHit
    ) {
      return Promise.resolve();
    }
    if (this.foleysDecoding) return this.foleysDecoding;
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    const kinds: FoleySampleKind[] = ['splash', 'broom', 'paw', 'tableHop', 'vendorHit'];
    const task: Promise<void> = Promise.all(
      kinds.map(async (kind) => {
        if (this.foleySamples[kind]) return;
        const raw = await foleyCaches[kind].load();
        const buf = await decodeAudio(ctx, raw.slice(0));
        if (this.ctx === ctx) {
          this.foleySamples[kind] = buf;
          foleyCaches[kind].releaseBytes();
        }
      }),
    )
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        if (this.foleysDecoding === task) this.foleysDecoding = null;
      });
    this.foleysDecoding = task;
    return task;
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

  private makeMusicLayer(
    ctx: AudioContext,
    duck: GainNode,
    buffer: AudioBuffer,
    loopSeconds: number,
  ): { src: AudioBufferSourceNode; gain: GainNode } {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = MUSIC_PAD_SECONDS;
    src.loopEnd = Math.min(buffer.duration, MUSIC_PAD_SECONDS + loopSeconds);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(duck);
    return { src, gain };
  }

  /** 追逐配乐异步解码完毕后，若主旋律已在播放则挂载就绪，并按当前追逐状态执行交叉淡化。 */
  private attachChaseLayerIfReady(): void {
    const ctx = this.ctx;
    const v = this.voice;
    const duck = this.musicDuck;
    const chaseBuffer = this.chaseBuffer;
    if (!ctx || !v || v.chase || !duck || !chaseBuffer || ctx.state !== 'running' || this.isSilenced()) return;
    const when = Math.max(ctx.currentTime + 0.02, v.startedAt);
    const loopPos = Math.max(0, when - v.startedAt) % CHASE_MUSIC_LOOP_SECONDS;
    const chase = this.makeMusicLayer(ctx, duck, chaseBuffer, CHASE_MUSIC_LOOP_SECONDS);
    chase.gain.gain.setValueAtTime(0, when);
    chase.src.start(when, MUSIC_PAD_SECONDS + loopPos);
    v.chase = chase.src;
    v.chaseGain = chase.gain;
    this.chaseSent = 0;
    if (this.chaseLevel >= 0.35) this.setChaseLevel(this.chaseLevel);
  }

  private startVoice(mood: MusicMood, doorSweep: boolean): void {
    const ctx = this.ctx;
    const baseBuffer = this.baseBuffer;
    const duck = this.musicDuck;
    if (!ctx || !baseBuffer || !duck) return;
    this.stopVoice(0.12);
    const when = ctx.currentTime + 0.03;
    const useChaseNow = mood === 'outdoor' && Boolean(this.chaseBuffer) && this.chaseLevel >= 0.35;
    const base = this.makeMusicLayer(ctx, duck, baseBuffer, BASE_MUSIC_LOOP_SECONDS);
    base.gain.gain.setValueAtTime(0, when);
    base.gain.gain.linearRampToValueAtTime(useChaseNow ? 0 : 1, when + 0.35);
    base.src.start(when, MUSIC_PAD_SECONDS);

    let chaseSrc: AudioBufferSourceNode | null = null;
    let chaseGain: GainNode | null = null;
    if (this.chaseBuffer) {
      const chase = this.makeMusicLayer(ctx, duck, this.chaseBuffer, CHASE_MUSIC_LOOP_SECONDS);
      chase.gain.gain.setValueAtTime(0, when);
      if (useChaseNow) {
        chase.gain.gain.linearRampToValueAtTime(CHASE_LAYER_MAX, when + 0.25);
      }
      chase.src.start(when, MUSIC_PAD_SECONDS);
      chaseSrc = chase.src;
      chaseGain = chase.gain;
    }

    this.voice = { base: base.src, baseGain: base.gain, chase: chaseSrc, chaseGain, startedAt: when };
    this.chaseSent = useChaseNow ? CHASE_LAYER_MAX : 0;
    this.applyMood(mood, doorSweep, true);
    if (this.chaseLevel >= 0.35) this.setChaseLevel(this.chaseLevel);
  }

  private stopVoice(fade: number): void {
    const v = this.voice;
    this.voice = null;
    const ctx = this.ctx;
    if (!v || !ctx) return;
    const now = ctx.currentTime;
    const pairs: Array<[AudioBufferSourceNode, GainNode]> = [[v.base, v.baseGain]];
    if (v.chase && v.chaseGain) pairs.push([v.chase, v.chaseGain]);
    for (const [src, gain] of pairs) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + Math.max(0.01, fade));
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
    if (mood !== 'outdoor' && this.chaseSent > 0) {
      this.setChaseLevel(0);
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
      const navSession =
        typeof navigator !== 'undefined'
          ? (navigator as unknown as { audioSession?: { type?: string } }).audioSession
          : undefined;
      if (navSession && navSession.type !== 'playback') {
        try {
          navSession.type = 'playback';
        } catch {
          /* ignore */
        }
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const { master, outNode } = buildMasterDspChain(
        ctx,
        this.isSilenced() ? 0 : AUDIO_MASTER_DSP_CONFIG.masterLevel,
      );
      outNode.connect(ctx.destination);
      let busAnalyser: AnalyserNode | null = null;
      if (typeof ctx.createAnalyser === 'function') {
        busAnalyser = ctx.createAnalyser();
        busAnalyser.fftSize = 1024;
        busAnalyser.smoothingTimeConstant = 0;
        outNode.connect(busAnalyser);
      }

      const sfxMasterGain = ctx.createGain();
      sfxMasterGain.gain.value = volumeToPerceptualGain(this.sfxVolume);
      sfxMasterGain.connect(master);
      const sfxBus = ctx.createGain();
      sfxBus.gain.value = SFX_LEVEL;
      sfxBus.connect(sfxMasterGain);

      const musicMasterGain = ctx.createGain();
      musicMasterGain.gain.value = volumeToPerceptualGain(this.bgmVolume);
      musicMasterGain.connect(master);
      const musicBus = ctx.createGain();
      musicBus.gain.value = 0;
      musicBus.connect(musicMasterGain);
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
      this.busAnalyser = busAnalyser;
      this.sfxMasterGain = sfxMasterGain;
      this.sfxBus = sfxBus;
      this.musicMasterGain = musicMasterGain;
      this.musicBus = musicBus;
      this.musicFilter = musicFilter;
      this.musicDuck = musicDuck;
      this.startAmbienceBed(ctx, sfxMasterGain);
      ctx.onstatechange = () => {
        if (this.ctx !== ctx) return;
        if (ctx.state === 'running') {
          if (!this.isSilenced()) {
            this.tryStartWantedMusic();
            this.flushPendingMeow();
          }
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

  /**
   * 合成零网络请求、3 秒无缝循环的程序化海岸市井微风声床，挂入 sfxMasterGain 下随静音/后台/SFX音量自动消隐
   */
  private startAmbienceBed(ctx: AudioContext, sfxMasterGain: GainNode): void {
    try {
      if (
        typeof ctx.createBuffer !== 'function' ||
        typeof ctx.createBufferSource !== 'function' ||
        typeof ctx.createBiquadFilter !== 'function' ||
        typeof ctx.createOscillator !== 'function'
      ) {
        return;
      }
      const sr = ctx.sampleRate || 44100;
      const durationSec = 8.5;
      const totalSamples = Math.max(1024, Math.round(sr * durationSec));
      const fadeSamples = Math.max(16, Math.min(Math.floor(totalSamples * 0.25), Math.round(sr * 0.35)));
      const raw = new Float32Array(totalSamples + fadeSamples);

      // 确定性 LCG + Paul Kellet 粉红噪声滤波器
      let seed = 0x51a7f319;
      const nextRand = (): number => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        return (seed / 0xffffffff) * 2 - 1;
      };
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < raw.length; i++) {
        const white = nextRand();
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
        raw[i] = Math.max(-1, Math.min(1, pink));
      }

      const buf = ctx.createBuffer(1, totalSamples, sr);
      const out = buf.getChannelData(0);
      for (let i = 0; i < totalSamples; i++) {
        out[i] = raw[i + fadeSamples];
      }
      // 尾首 0.15s 余弦交叉淡化确保循环接缝零咔哒声
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const tailW = 0.5 * (1 - Math.cos(Math.PI * t));
        const headW = 1 - tailW;
        const idx = totalSamples - fadeSamples + i;
        out[idx] = out[idx] * headW + raw[i] * tailW;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 620;
      filter.Q.value = 0.7;

      const bedGain = ctx.createGain();
      bedGain.gain.value = 0.018;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.16;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.005;
      lfo.connect(lfoGain);
      lfoGain.connect(bedGain.gain);

      src.connect(filter);
      filter.connect(bedGain);
      bedGain.connect(sfxMasterGain);

      src.start();
      lfo.start();
      this.ambienceSource = src;
      this.ambienceLfo = lfo;

      // 第二条互质时长（11.3s）高通叶风声床：与 8.5s 低频海风叠出 ~96s 不重样空间呼吸感
      const dur2Sec = 11.3;
      const totalSamples2 = Math.max(1024, Math.round(sr * dur2Sec));
      const fadeSamples2 = Math.max(16, Math.min(Math.floor(totalSamples2 * 0.25), Math.round(sr * 0.35)));
      const raw2 = new Float32Array(totalSamples2 + fadeSamples2);
      let c0 = 0, c1 = 0, c2 = 0, c3 = 0, c4 = 0, c5 = 0, c6 = 0;
      for (let i = 0; i < raw2.length; i++) {
        const w = nextRand();
        c0 = 0.99886 * c0 + w * 0.0555179;
        c1 = 0.99332 * c1 + w * 0.0750759;
        c2 = 0.96900 * c2 + w * 0.1538520;
        c3 = 0.86650 * c3 + w * 0.3104856;
        c4 = 0.55000 * c4 + w * 0.5329522;
        c5 = -0.7616 * c5 - w * 0.0168980;
        const p = (c0 + c1 + c2 + c3 + c4 + c5 + c6 + w * 0.5362) * 0.11;
        c6 = w * 0.115926;
        raw2[i] = Math.max(-1, Math.min(1, p));
      }
      const buf2 = ctx.createBuffer(1, totalSamples2, sr);
      const out2 = buf2.getChannelData(0);
      for (let i = 0; i < totalSamples2; i++) out2[i] = raw2[i + fadeSamples2];
      for (let i = 0; i < fadeSamples2; i++) {
        const t = i / fadeSamples2;
        const tailW = 0.5 * (1 - Math.cos(Math.PI * t));
        const idx = totalSamples2 - fadeSamples2 + i;
        out2[idx] = out2[idx] * (1 - tailW) + raw2[i] * tailW;
      }
      const src2 = ctx.createBufferSource();
      src2.buffer = buf2;
      src2.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1350;
      bp.Q.value = 0.85;
      const bedGain2 = ctx.createGain();
      bedGain2.gain.value = 0.007;
      src2.connect(bp);
      bp.connect(bedGain2);
      bedGain2.connect(sfxMasterGain);
      src2.start();
      this.ambienceSource2 = src2;
    } catch {
      /* 环境声床可选增强，异常时不影响主音频链路 */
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
            if (this.ctx === ctx && ctx.state === 'running' && !this.isSilenced()) {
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

  private registerSfxVoice(
    entry: {
      stopAt: (t: number) => void;
      release: () => void;
      startTime: number;
      gainPeak: number;
      protected?: boolean;
    },
    now: number,
  ): () => void {
    while (this.activeSfxVoices.length >= this.maxConcurrentSfxVoices) {
      let victimIdx = -1;
      let quietestScore = Infinity;
      for (let i = 0; i < this.activeSfxVoices.length; i++) {
        const v = this.activeSfxVoices[i];
        if (v.protected) continue;
        const estAmp = v.gainPeak * Math.exp(-Math.max(0, now - v.startTime) * 7.5);
        if (estAmp < quietestScore) {
          quietestScore = estAmp;
          victimIdx = i;
        }
      }
      if (victimIdx < 0) victimIdx = 0;
      const [victim] = this.activeSfxVoices.splice(victimIdx, 1);
      if (victim) {
        try {
          victim.stopAt(now + 0.015);
          victim.release();
        } catch {
          /* ignore */
        }
      }
    }
    this.activeSfxVoices.push(entry);
    return () => {
      const idx = this.activeSfxVoices.indexOf(entry);
      if (idx >= 0) this.activeSfxVoices.splice(idx, 1);
      entry.release();
    };
  }

  private connectWithPan(
    ctx: AudioContext,
    node: AudioNode,
    dest: AudioNode,
    pan = 0,
    distanceMeters = 0,
  ): AudioNode[] {
    const owned: AudioNode[] = [];
    let tail: AudioNode = node;
    if (distanceMeters > 9 && typeof ctx.createBiquadFilter === 'function') {
      const airLpf = ctx.createBiquadFilter();
      airLpf.type = 'lowpass';
      airLpf.frequency.value = Math.max(2200, 16000 * Math.exp(-(distanceMeters - 9) * 0.085));
      airLpf.Q.value = 0.55;
      tail.connect(airLpf);
      tail = airLpf;
      owned.push(airLpf);
    }
    if (Math.abs(pan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.82, Math.min(0.82, pan));
      tail.connect(panner);
      tail = panner;
      owned.push(panner);
    }
    tail.connect(dest);
    return owned;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0,
    pan = 0,
    distanceMeters = 0,
    options?: { protected?: boolean; pitchJitter?: number },
  ): void {
    const ctx = this.ctx;
    if (this.isSilenced() || !ctx || !this.sfxBus || ctx.state !== 'running') return;
    try {
      const jitterSpan = options?.pitchJitter ?? 0.022;
      const pitchMul = jitterSpan > 0 ? 1 + (Math.random() * 2 - 1) * jitterSpan : 1;
      const f0 = Math.max(20, freqStart * pitchMul);
      const f1 = Math.max(40, freqEnd * pitchMul);
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, now);
      if (f1 !== f0) {
        osc.frequency.exponentialRampToValueAtTime(f1, now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      const spatialNodes = this.connectWithPan(ctx, gain, this.sfxBus, pan, distanceMeters);
      const cleanup = this.registerSfxVoice(
        {
          startTime: now,
          gainPeak,
          protected: options?.protected,
          stopAt: (t) => {
            gain.gain.cancelScheduledValues(ctx.currentTime);
            gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.005);
            osc.stop(Math.max(ctx.currentTime + 0.015, t));
          },
          release: () => {
            osc.disconnect();
            gain.disconnect();
            for (const sn of spatialNodes) sn.disconnect();
          },
        },
        now,
      );
      osc.onended = cleanup;
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // 安全降级
    }
  }

  private ensureFoleyNoise(ctx: AudioContext): AudioBuffer {
    if (this.foleyNoiseBuf && this.foleyNoiseBuf.sampleRate === ctx.sampleRate) {
      return this.foleyNoiseBuf;
    }
    const len = Math.max(1024, Math.ceil(ctx.sampleRate * 0.35));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.62 * b0 + 0.38 * white;
      data[i] = b0 * 0.72 + white * 0.28;
    }
    this.foleyNoiseBuf = buf;
    return buf;
  }

  private nextFoleySlot(kind: 'splash' | 'wood' | 'thud' | 'whoosh'): number {
    const bag = this.foleyBags[kind];
    if (bag.length === 0) {
      bag.push(0, 1, 2, 3);
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = bag[i];
        bag[i] = bag[j];
        bag[j] = tmp;
      }
    }
    return bag.pop() ?? 0;
  }

  private playFoleyBurst(
    kind: 'splash' | 'wood' | 'thud' | 'whoosh',
    gainPeak: number,
    delay = 0,
    pan = 0,
    distanceMeters = 0,
  ): void {
    const o = this.sfxOut();
    if (!o) return;
    try {
      const slot = this.nextFoleySlot(kind);
      const pitchMul = [0.94, 0.99, 1.04, 1.09][slot] ?? 1;
      const now = o.ctx.currentTime + delay;
      const src = o.ctx.createBufferSource();
      src.buffer = this.ensureFoleyNoise(o.ctx);
      src.playbackRate.value = pitchMul;

      const filter = o.ctx.createBiquadFilter();
      const gain = o.ctx.createGain();
      let dur = 0.085;
      if (kind === 'splash') {
        dur = 0.095;
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1850 * pitchMul, now);
        filter.Q.value = 1.3;
      } else if (kind === 'wood') {
        dur = 0.065;
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(480 * pitchMul, now);
        filter.Q.value = 3.2;
      } else if (kind === 'thud') {
        dur = 0.085;
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(260 * pitchMul, now);
        filter.Q.value = 0.9;
      } else {
        dur = 0.09;
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(880 * pitchMul, now);
        filter.frequency.exponentialRampToValueAtTime(1480 * pitchMul, now + dur);
        filter.Q.value = 1.1;
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      const spatialNodes = this.connectWithPan(o.ctx, gain, o.bus, pan, distanceMeters);
      const cleanup = this.registerSfxVoice(
        {
          startTime: now,
          gainPeak,
          stopAt: (t) => {
            gain.gain.setTargetAtTime(0.0001, o.ctx.currentTime, 0.005);
            src.stop(Math.max(o.ctx.currentTime + 0.015, t));
          },
          release: () => {
            src.disconnect();
            filter.disconnect();
            gain.disconnect();
            for (const sn of spatialNodes) sn.disconnect();
          },
        },
        now,
      );
      src.onended = cleanup;
      src.start(now, (slot * 0.06) % 0.2, dur + 0.015);
    } catch {
      // 安全降级
    }
  }

  private playFoleySample(
    kind: FoleySampleKind,
    gainPeak: number,
    delay = 0,
    pan = 0,
    distanceMeters = 0,
  ): boolean {
    const o = this.sfxOut();
    const buf = this.foleySamples[kind];
    if (!o || !buf) return false;
    try {
      const bagKey =
        kind === 'splash'
          ? 'splash'
          : kind === 'broom'
            ? 'whoosh'
            : kind === 'tableHop'
              ? 'wood'
              : 'thud';
      const slot = this.nextFoleySlot(bagKey);
      const pitchTable = kind === 'tableHop' ? [0.97, 1.0, 1.03, 1.06] : [0.94, 0.99, 1.04, 1.08];
      const pitchMul = pitchTable[slot] ?? 1;
      const now = o.ctx.currentTime + Math.max(0, delay);
      const src = o.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = pitchMul;
      const gain = o.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.006);
      src.connect(gain);
      const spatialNodes = this.connectWithPan(o.ctx, gain, o.bus, pan, distanceMeters);
      const cleanup = this.registerSfxVoice(
        {
          startTime: now,
          gainPeak,
          stopAt: (t) => {
            gain.gain.setTargetAtTime(0.0001, o.ctx.currentTime, 0.005);
            src.stop(Math.max(o.ctx.currentTime + 0.015, t));
          },
          release: () => {
            src.disconnect();
            gain.disconnect();
            for (const sn of spatialNodes) sn.disconnect();
          },
        },
        now,
      );
      src.onended = cleanup;
      src.start(now);
      return true;
    } catch {
      return false;
    }
  }

  playUiTap(): void {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.lastUiTapAt >= 0 && nowMs - this.lastUiTapAt < 45) return;
    this.lastUiTapAt = nowMs;
    this.playTone(620, 880, 0.055, 'sine', 0.065);
  }

  playFishSteal(pan = 0): void {
    this.playTone(580, 880, 0.11, 'sine', 0.13, 0, pan);
    this.playTone(880, 1120, 0.12, 'triangle', 0.11, 0.08, pan);
    // 木盆翻倒碰地闷响 + 冰水泼溅/实木撞击质感
    this.playTone(230, 95, 0.16, 'triangle', 0.12, 0.12, pan);
    this.playTone(150, 70, 0.14, 'sine', 0.1, 0.2, pan);
    if (!this.playFoleySample('splash', 0.24, 0.005, pan)) {
      this.playFoleyBurst('splash', 0.075, 0.01, pan);
    }
    this.playFoleyBurst('wood', 0.11, 0.12, pan);
    this.countSfx('fish-steal');
  }

  playTableHop(): void {
    if (!this.playFoleySample('tableHop', 0.44, 0)) {
      this.playFoleyBurst('wood', 0.09, 0);
      this.playFoleyBurst('thud', 0.06, 0.03);
    }
    this.countSfx('table-hop');
  }

  /** 商贩或总管扫把击打中猫（set5 暖木绘本皮鼓击打采样） */
  playVendorHit(blockedByBread = false, pan = 0, distanceMeters = 0): void {
    if (!this.playFoleySample('vendorHit', blockedByBread ? 0.34 : 0.48, 0, pan, distanceMeters)) {
      this.playTone(185, 95, 0.11, 'triangle', 0.12, 0, pan, distanceMeters);
      this.playFoleyBurst('thud', 0.11, 0, pan, distanceMeters);
    }
    if (blockedByBread) {
      this.playFoleyBurst('wood', 0.045, 0.02, pan, distanceMeters);
    }
    this.countSfx('vendor-hit');
  }

  /** 落地软垫闷响，strength 0~1 */
  playLand(strength = 0.6): void {
    const s = Math.max(0.2, Math.min(1, strength));
    this.playTone(170, 85, 0.1, 'sine', 0.13 * s, 0);
    this.playTone(520, 360, 0.035, 'triangle', 0.035 * s, 0);
    if (!this.playFoleySample('paw', 0.22 * s, 0)) {
      this.playFoleyBurst('thud', 0.085 * s, 0);
    }
  }

  /** 追兵近身挥扫把前 0.28s 蓄力破风预警音 */
  playBroomWindup(pan = 0, distanceMeters = 0): void {
    if (!this.playFoleySample('broom', 0.26, 0, pan, distanceMeters)) {
      this.playFoleyBurst('whoosh', 0.11, 0, pan, distanceMeters);
    }
    this.countSfx('broom-windup');
  }

  /** 吃鱼三连口 */
  playEatFish(): void {
    for (let i = 0; i < 3; i++) {
      this.playTone(470 + i * 40, 320 + i * 30, 0.06, 'triangle', 0.1, i * 0.13);
    }
    this.playTone(680, 920, 0.12, 'sine', 0.11, 0.42);
  }

  playBumpPasserby(pan = 0, distanceMeters = 0): void {
    this.playTone(210, 145, 0.11, 'sine', 0.1, 0, pan, distanceMeters);
    this.playTone(165, 120, 0.09, 'triangle', 0.08, 0.04, pan, distanceMeters);
    this.playFoleyBurst('wood', 0.085, 0, pan, distanceMeters);
    this.playFoleyBurst('thud', 0.09, 0.02, pan, distanceMeters);
  }

  playVendorAlert(pan = 0, distanceMeters = 0): void {
    const distAtten = distanceMeters > 10 ? Math.max(0.55, 1 - (distanceMeters - 10) * 0.025) : 1;
    this.playTone(320, 480, 0.12, 'sawtooth', 0.07 * distAtten, 0, pan, distanceMeters);
    this.playTone(460, 290, 0.14, 'sawtooth', 0.06 * distAtten, 0.11, pan, distanceMeters);
  }

  playJumpWall(): void {
    this.playTone(280, 640, 0.16, 'sine', 0.12, 0);
    this.playFoleyBurst('whoosh', 0.065, 0);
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
    const url = new URL(`./assets/audio/wall-dj-${bpm}.mp3`, import.meta.url);
    void fetchAudioWithRetry(url.href, { timeoutMs: 7000, maxAttempts: 2, baseDelayMs: 350 })
      .then((data) => (this.wallTrack === track ? decodeAudio(ctx, data) : null))
      .then(buffer => {
        if (this.wallTrack === track && this.ctx === ctx) track.buffer = buffer;
      })
      .catch((err: unknown) => {
        if (this.wallTrack !== track) return;
        this.wallTrack = null; // 下次上墙可重试，本轮合成节拍照常运行。
        console.warn(`墙头配乐 ${bpm} BPM 加载失败`, describeError(err));
      });
  }

  startWallDj(tickSeconds: number, visit: number, freeLoop = false): void {
    this.stopWallDj();
    this.ensureContext();
    this.prepareWallTrack(tickSeconds);
    const perf = performance.now();
    const audio = this.wallOutputTime(perf);
    // 第一声木击从采样 0 起播。显示和判定等同一声到达设备输出时才从 0 起算。
    const elapsed = audio === null || !this.ctx ? 0 : -Math.max(0, this.ctx.currentTime + 0.005 - audio);
    this.wallDj = {
      elapsed,
      perf,
      audio,
      paused: false,
      tickSeconds,
      visit,
      nextTick: 0,
      freeLoop,
      waiting: false,
      bus: null,
      filter: null,
      source: null,
    };
    if (this.musicBus) this.rampParam(this.musicBus.gain, 0, 0.12);
  }

  /** 第 1 关教学等键暂停期间柔和滤波蓄力，按键瞬间扫亮恢复完整频响。 */
  setWallDjWaiting(waiting: boolean): void {
    const w = this.wallDj;
    if (!w || w.waiting === waiting) return;
    w.waiting = waiting;
    const ctx = this.ctx;
    if (!ctx || !w.freeLoop || !w.bus || !w.filter) return;
    const now = ctx.currentTime;
    const dur = waiting ? 0.12 : 0.08;
    const f = w.filter.frequency;
    f.cancelScheduledValues(now);
    f.setValueAtTime(Math.max(120, f.value), now);
    f.exponentialRampToValueAtTime(waiting ? 2200 : 18000, now + dur);
    this.rampParam(w.bus.gain, waiting ? 0.46 : 0.64, dur);
  }

  /** 在非教学关（如第 6/8 关首次晾衣绳引导）临时冻结/恢复墙头时钟，保持音画节拍完全对齐。 */
  setWallDjFrozen(frozen: boolean): void {
    const w = this.wallDj;
    if (!w || w.paused === frozen) return;
    if (frozen) {
      w.elapsed = this.wallTime();
      w.paused = true;
      w.audio = null;
      this.closeWallBus(0.06);
    } else {
      const perf = performance.now();
      w.perf = perf;
      w.audio = this.wallOutputTime(perf);
      w.nextTick = Math.ceil(w.elapsed / w.tickSeconds);
      w.paused = false;
    }
  }

  /** 把按下时的 DOM 时间戳映射到扬声器正在播放的拍点；无声或时钟异常突跳时退回前台单调时钟。 */
  wallTime(eventTime?: number): number {
    const w = this.wallDj;
    if (!w) return 0;
    if (w.paused) return w.elapsed;
    const now = performance.now();
    const output = this.wallOutputTime(now);
    const delta = Math.max(0, (now - w.perf) * 0.001);
    const audioDelta = w.audio !== null && output !== null ? output - w.audio : delta;
    const step = Math.abs(audioDelta - delta) <= 0.08 ? audioDelta : delta;
    const elapsed = w.elapsed + step;
    w.perf = now;
    w.elapsed = Math.max(w.elapsed, elapsed);
    w.audio = output;
    const offset = eventTime === undefined ? 0 : Math.max(-0.08, Math.min(0.02, (eventTime - now) * 0.001));
    return w.elapsed + offset;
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
    const buffer = this.wallTrack?.buffer;
    if (buffer) {
      const beatSec = 2 * w.tickSeconds;
      const hasPad = buffer.duration > WALL_LOOP_PAD * 2 + 8;
      const loopStart = hasPad ? WALL_LOOP_PAD : 0;
      const loopEnd = hasPad ? buffer.duration - WALL_LOOP_PAD : buffer.duration;
      const loopLen = Math.max(1, loopEnd - loopStart);
      const sectionOffset = (WALL_SECTION_START_BEATS[w.visit % WALL_SECTION_START_BEATS.length] * beatSec) % loopLen;
      const outBus = this.musicMasterGain ?? this.master;
      if (w.freeLoop) {
        this.closeWallBus();
        const filter = o.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 0.7;
        filter.frequency.value = w.waiting ? 2200 : 18000;
        const bus = o.ctx.createGain();
        bus.gain.value = w.waiting ? 0.46 : 0.64;
        filter.connect(bus);
        bus.connect(outBus);
        const source = o.ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.loopStart = loopStart;
        source.loopEnd = loopEnd;
        source.connect(filter);
        source.onended = () => {
          source.disconnect();
          filter.disconnect();
          bus.disconnect();
        };
        source.start(o.ctx.currentTime + 0.002, loopStart + sectionOffset);
        w.filter = filter;
        w.bus = bus;
        w.source = source;
        this.countSfx('wall-dj-phrase');
        return;
      }
      const when = Math.max(o.ctx.currentTime + 0.002, output - time);
      const offset = Math.max(0, time + when - output);
      this.closeWallBus(); // 可在加载完成的当帧接替合成拍点，保持当前拍位。
      const bus = o.ctx.createGain();
      bus.gain.value = 0.64;
      bus.connect(outBus);
      const source = o.ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = loopStart;
      source.loopEnd = loopEnd;
      source.connect(bus);
      source.onended = () => { source.disconnect(); bus.disconnect(); };
      source.start(when, loopStart + ((sectionOffset + offset) % loopLen));
      w.filter = null;
      w.bus = bus;
      w.source = source;
      this.countSfx('wall-dj-phrase');
      return;
    }
    if (w.waiting) return;
    if (!w.bus) {
      w.bus = o.ctx.createGain();
      w.bus.gain.value = 0.84;
      w.bus.connect(this.musicMasterGain ?? this.master);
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
    const filter = w.filter;
    const release = this.ctx.currentTime + hold;
    if (this.ctx.state !== 'running') {
      filter?.disconnect();
      bus.disconnect();
    }
    bus.gain.setTargetAtTime(0, release, 0.008);
    if (w.source) w.source.stop(release + 0.06);
    else window.setTimeout(() => {
      filter?.disconnect();
      bus.disconnect();
    }, (hold + 0.08) * 1000);
    w.source = null;
    w.filter = null;
    w.bus = null;
  }

  stopWallDj(hold = 0): void {
    if (!this.wallDj) return;
    this.closeWallBus(hold);
    this.wallDj = null;
    if (this.musicBus) this.rampParam(this.musicBus.gain, MUSIC_LEVEL[this.mood], 0.25);
  }

  playWallTap(key: WallKey, combo = 0): void {
    const o = this.sfxOut();
    if (!o) return;
    synthWallTap(o.ctx, o.bus, o.ctx.currentTime + 0.002, key, combo);
    this.countSfx(`wall-tap-${key}`);
  }

  /** 一趟多鱼连送赏金欢快琶音 */
  playBigHaul(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(587.33, 659.25, 0.1, 'triangle', 0.13, 0, 0, 0, prot);
    this.playTone(698.46, 880, 0.12, 'triangle', 0.13, 0.07, 0, 0, prot);
    this.playTone(880, 1174.66, 0.18, 'sine', 0.14, 0.14, 0, 0, prot);
  }

  /** 墙头全中完美冲刺触发音 */
  playPerfectWall(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(523.25, 783.99, 0.14, 'triangle', 0.13, 0, 0, 0, prot);
    this.playTone(698.46, 1046.5, 0.22, 'sine', 0.14, 0.09, 0, 0, prot);
  }

  /** 解锁技巧成就清脆提示音 */
  playAchievement(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(587.33, 587.33, 0.1, 'sine', 0.11, 0, 0, 0, prot);
    this.playTone(880, 1046.5, 0.16, 'triangle', 0.12, 0.08, 0, 0, prot);
    this.playTone(1174.66, 1396.91, 0.24, 'sine', 0.12, 0.16, 0, 0, prot);
  }

  /** 结算逐颗弹星演出音效（第 1..3 颗音高递升） */
  playStarPop(starIndex: 1 | 2 | 3): void {
    const prot = { protected: true, pitchJitter: 0 };
    if (starIndex === 1) {
      this.playTone(523.25, 659.25, 0.12, 'triangle', 0.14, 0, 0, 0, prot);
      this.playTone(659.25, 783.99, 0.16, 'sine', 0.12, 0.05, 0, 0, prot);
    } else if (starIndex === 2) {
      this.playTone(659.25, 783.99, 0.12, 'triangle', 0.14, 0, 0, 0, prot);
      this.playTone(783.99, 987.77, 0.18, 'sine', 0.13, 0.05, 0, 0, prot);
    } else {
      this.playTone(783.99, 1046.5, 0.13, 'triangle', 0.15, 0, 0, 0, prot);
      this.playTone(1046.5, 1318.51, 0.22, 'sine', 0.15, 0.06, 0, 0, prot);
      this.playTone(1567.98, 1567.98, 0.18, 'triangle', 0.08, 0.11, 0, 0, prot);
    }
    this.countSfx(`star-pop-${starIndex}`);
  }

  /** 局内失星轻提示音：温和不刺耳的短暂下行两音 */
  playStarLost(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(520, 410, 0.08, 'sine', 0.07, 0, 0, 0, prot);
    this.playTone(410, 330, 0.1, 'triangle', 0.06, 0.06, 0, 0, prot);
    this.countSfx('star-lost');
  }

  /** 结算鲜鱼入账滚动计数短叮音 */
  playRewardTick(progress01 = 0.5): void {
    const t = Math.max(0, Math.min(1, progress01));
    const base = 660 + t * 320;
    this.playTone(base, base * 1.18, 0.045, 'sine', 0.075, 0);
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

  /** 跳上通电围墙被电击时的卡通高频高压滋啦颤音（收敛连发降低瞬时声部洪峰） */
  playElectrocute(): void {
    this.duckMusic(0.42, 0.25, 0.55);
    const o = this.sfxOut();
    if (o) {
      const now = o.ctx.currentTime;
      for (let i = 0; i < 4; i++) {
        spark(o.ctx, o.bus, now + i * 0.11, 0.052, 1.35);
      }
    }
    for (let i = 0; i < 4; i++) {
      this.playTone(135 + (i % 2) * 55, 185 + (i % 2) * 70, 0.095, 'sawtooth', 0.11, i * 0.11);
      this.playTone(620 + (i % 2) * 290, 440 + (i % 2) * 210, 0.09, 'square', 0.055, i * 0.11);
    }
    this.countSfx('wall-electrocute');
  }

  playEscapeSuccess(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.duckMusic(0.45, 0.35, 0.7);
    this.playTone(523.25, 523.25, 0.12, 'triangle', 0.13, 0, 0, 0, prot);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.13, 0.09, 0, 0, prot);
    this.playTone(783.99, 1046.5, 0.22, 'triangle', 0.14, 0.18, 0, 0, prot);
  }

  /** 第一关实操引导进入新操作提示的轻快叮咚音 */
  playGuideCue(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(660, 880, 0.08, 'sine', 0.085, 0, 0, 0, prot);
    this.playTone(990, 1180, 0.1, 'triangle', 0.075, 0.065, 0, 0, prot);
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
    if (kind === 'vendor') {
      this.playFoleySample('broom', 0.28, 0);
    }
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

  /** 吃到猫薄荷狂奔的清亮魔力上扬琶音 */
  playCatnipPickup(): void {
    this.duckMusic(0.55, 0.2, 0.45);
    this.playTone(587.33, 880, 0.12, 'triangle', 0.14, 0);
    this.playTone(880, 1174.66, 0.14, 'sine', 0.14, 0.06);
    this.playTone(1174.66, 1567.98, 0.18, 'triangle', 0.12, 0.12);
    this.countSfx('catnip-pickup');
  }

  /** 猫薄荷狂奔撞飞商贩/挑担阿姨的喜剧保龄球砰咚音 */
  playCatnipKnock(): void {
    this.playTone(260, 92, 0.16, 'sine', 0.22, 0);
    this.playTone(680, 1320, 0.12, 'triangle', 0.12, 0.03);
    this.countSfx('catnip-knock');
  }

  /** 猫薄荷结束迷糊打滚短音 */
  playCatnipGroggy(): void {
    this.playTone(540, 310, 0.18, 'sine', 0.11, 0);
    this.playTone(390, 260, 0.2, 'triangle', 0.09, 0.09);
    this.countSfx('catnip-groggy');
  }

  /** 鱼贩蓄力撒网前的紧迫双短警报 */
  playNetTelegraph(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(880, 1046.5, 0.08, 'triangle', 0.12, 0, 0, 0, prot);
    this.playTone(987.77, 1174.66, 0.09, 'triangle', 0.12, 0.11, 0, 0, prot);
    this.countSfx('net-telegraph');
  }

  /** 渔网落地的沉闷绳网展开声 */
  playNetLand(): void {
    this.playTone(210, 95, 0.16, 'triangle', 0.14, 0);
    this.playFoleySample('paw', 0.18, 0);
    this.countSfx('net-land');
  }

  /** 扔出果蔬命中蓄力商贩/总管打断时的爽脆赏金和弦 */
  playCounterHit(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.playTone(698.46, 1046.5, 0.12, 'triangle', 0.15, 0, 0, 0, prot);
    this.playTone(1046.5, 1396.91, 0.22, 'sine', 0.16, 0.07, 0, 0, prot);
    this.countSfx('net-counter');
  }

  /** 跨街晾衣绳飞渡的轻快风铃滑索音 */
  playClotheslineZip(): void {
    this.playTone(440, 987.77, 0.18, 'sine', 0.13, 0);
    this.playTone(659.25, 1318.5, 0.22, 'triangle', 0.11, 0.05);
    this.countSfx('clothesline-zip');
  }

  /** 第 10 关/无限突袭 鱼市总管低沉威慑号角 */
  playBossHorn(): void {
    const prot = { protected: true, pitchJitter: 0 };
    this.duckMusic(0.45, 0.25, 0.65);
    this.playTone(146.83, 138.59, 0.34, 'sawtooth', 0.14, 0, 0, 0, prot);
    this.playTone(220, 207.65, 0.36, 'triangle', 0.12, 0.04, 0, 0, prot);
    this.countSfx('boss-horn');
  }

  /** 鱼市总管整排横扫扫把的破风沉重挥击 */
  playBossSweep(): void {
    this.playFoleySample('broom', 0.32, 0);
    this.playTone(320, 120, 0.22, 'sawtooth', 0.12, 0);
    this.countSfx('boss-sweep');
  }

  /** 终章总管扑空栽进大木鱼盆的水花四溅滑稽音效 */
  playBossSplash(): void {
    this.playFoleySample('splash', 0.36, 0);
    this.playTone(240, 76, 0.26, 'sine', 0.22, 0);
    this.playTone(783.99, 523.25, 0.18, 'triangle', 0.12, 0.1);
    this.countSfx('boss-splash');
  }

  /** 第 10 关开场总管暴怒重跺脚引起的浑厚地面震颤声 */
  playBossStomp(): void {
    this.playTone(112, 36, 0.32, 'sine', 0.28, 0);
    this.playTone(84, 42, 0.28, 'triangle', 0.2, 0.02);
    this.playFoleySample('paw', 0.3, 0);
    this.countSfx('boss-stomp');
  }
}
