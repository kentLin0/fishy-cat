import * as THREE from 'three';

/**
 * 动效基础件：
 * - ParticlePool：所有粒子共用一个 InstancedMesh（一次绘制调用），对象池复用，不在帧循环里新建网格；
 * - FloatingScore：世界空间「+10」飘字；
 * - CameraShake：基于 trauma 的镜头震动（平方衰减，叠加多频正弦）；
 * - 常用缓动函数。
 */

export type ParticleKind = 'fish' | 'boost' | 'lightning' | 'star' | 'ice' | 'dust' | 'steam' | 'crumb' | 'fruit' | 'veggie';

interface KindSpec {
  color: THREE.Color;
  gravity: number;
  drag: number;
  speed: readonly [number, number];
  up: readonly [number, number];
  life: readonly [number, number];
  size: readonly [number, number];
  /** true：先鼓起再缩小的烟尘团；false：从大到小的碎屑 */
  puff: boolean;
}

const KIND_SPECS: Record<ParticleKind, KindSpec> = {
  fish: { color: new THREE.Color('#f7b249'), gravity: 9.5, drag: 0, speed: [1.8, 4.6], up: [1.8, 4.2], life: [0.45, 0.75], size: [0.1, 0.14], puff: false },
  boost: { color: new THREE.Color('#e9f6d2'), gravity: 9.5, drag: 0, speed: [1.8, 4.4], up: [1.8, 4.0], life: [0.4, 0.7], size: [0.09, 0.13], puff: false },
  lightning: { color: new THREE.Color('#f2fdff'), gravity: 6, drag: 0, speed: [2.6, 6.4], up: [1.6, 3.6], life: [0.26, 0.46], size: [0.026, 0.048], puff: false },
  star: { color: new THREE.Color('#ffd354'), gravity: 9.5, drag: 0, speed: [1.8, 4.6], up: [1.8, 4.2], life: [0.45, 0.75], size: [0.1, 0.15], puff: false },
  ice: { color: new THREE.Color('#d2eef7'), gravity: 9.5, drag: 0, speed: [1.6, 4.0], up: [1.8, 4.0], life: [0.4, 0.7], size: [0.08, 0.12], puff: false },
  dust: { color: new THREE.Color('#eadfc4'), gravity: -0.5, drag: 4.4, speed: [1.6, 3.4], up: [0.25, 0.8], life: [0.42, 0.66], size: [0.17, 0.27], puff: true },
  steam: { color: new THREE.Color('#fffdf6'), gravity: -1.8, drag: 1.9, speed: [0.3, 0.9], up: [0.9, 1.6], life: [0.55, 0.85], size: [0.12, 0.2], puff: true },
  crumb: { color: new THREE.Color('#f3c47c'), gravity: 9.5, drag: 0, speed: [0.8, 2.2], up: [1.6, 3.0], life: [0.3, 0.48], size: [0.045, 0.07], puff: false },
  fruit: { color: new THREE.Color('#ef7b58'), gravity: 9.5, drag: 0, speed: [1.8, 4.4], up: [1.8, 4.0], life: [0.42, 0.7], size: [0.09, 0.14], puff: false },
  veggie: { color: new THREE.Color('#7fc652'), gravity: 9.5, drag: 0, speed: [1.8, 4.2], up: [1.6, 3.8], life: [0.42, 0.7], size: [0.09, 0.14], puff: false },
};
const KIND_LIST = Object.keys(KIND_SPECS) as ParticleKind[];
const SPEC_BY_INDEX = KIND_LIST.map((k) => KIND_SPECS[k]);

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rand = (range: readonly [number, number]): number => lerp(range[0], range[1], Math.random());

function createSoftPuffTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 180]), 1, 1);
    tex.needsUpdate = true;
    return tex as unknown as THREE.CanvasTexture;
  }
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 2, size * 0.5, size * 0.5, size * 0.48);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.68)');
  grad.addColorStop(0.8, 'rgba(255, 255, 255, 0.2)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface BurstOptions {
  /** 只在水平面四周扩散（落地烟尘环） */
  ring?: boolean;
  /** 速度倍率 */
  speedScale?: number;
  /** 尺寸倍率 */
  sizeScale?: number;
  /** 出生点随机散布半径 */
  jitter?: number;
  /** 粒子的专属颜色。 */
  color?: string;
}

export class ParticlePool {
  readonly mesh: THREE.InstancedMesh;
  readonly softMesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly softGeometry: THREE.BufferGeometry;
  private readonly softTexture: THREE.CanvasTexture;
  private readonly softMaterial: THREE.MeshBasicMaterial;
  private readonly capacity: number;
  private readonly softCapacity = 140;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly kind: Uint8Array;
  private readonly colors: Uint32Array;
  private readonly particleColor = new THREE.Color();
  private count = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly softMat4 = new THREE.Matrix4();
  private readonly softScale = new THREE.Vector3();
  private readonly softQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.78, 0, 0));
  private readonly softPos = new THREE.Vector3();

  constructor(capacity = 260) {
    this.capacity = capacity;
    this.geometry = new THREE.IcosahedronGeometry(1, 1);
    this.material = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 预先建立 instanceColor，首帧即编译带实例颜色的着色器，避免开局后再编译卡顿
    this.mesh.setColorAt(0, KIND_SPECS.boost.color);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;

    // 柔边蓬松云团材质（专供 dust/steam 粒子使用，彻底告别多边形硬白球）
    this.softGeometry = new THREE.PlaneGeometry(2.1, 2.1);
    this.softTexture = createSoftPuffTexture();
    this.softMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      map: this.softTexture,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.softMesh = new THREE.InstancedMesh(this.softGeometry, this.softMaterial, this.softCapacity);
    this.softMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.softMesh.setColorAt(0, KIND_SPECS.dust.color);
    this.softMesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.softMesh.count = 0;
    this.softMesh.frustumCulled = false;
    this.softMesh.castShadow = false;
    this.softMesh.receiveShadow = false;
    this.softMesh.renderOrder = 3;

    this.px = new Float32Array(capacity);
    this.py = new Float32Array(capacity);
    this.pz = new Float32Array(capacity);
    this.vx = new Float32Array(capacity);
    this.vy = new Float32Array(capacity);
    this.vz = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.kind = new Uint8Array(capacity);
    this.colors = new Uint32Array(capacity);
  }

  get activeCount(): number {
    return this.count;
  }

  burst(kind: ParticleKind, x: number, y: number, z: number, count: number, options: BurstOptions = {}): void {
    const spec = KIND_SPECS[kind];
    const kindIndex = KIND_LIST.indexOf(kind);
    const speedScale = options.speedScale ?? 1;
    const sizeScale = options.sizeScale ?? 1;
    const jitter = options.jitter ?? 0;
    const color = options.color ? this.particleColor.set(options.color).getHex() : spec.color.getHex();
    for (let i = 0; i < count; i++) {
      if (this.count >= this.capacity) this.kill(0);
      const idx = this.count++;
      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
      const spd = rand(spec.speed) * speedScale;
      this.px[idx] = x + (jitter ? (Math.random() - 0.5) * jitter : 0);
      this.py[idx] = y;
      this.pz[idx] = z + (jitter ? (Math.random() - 0.5) * jitter : 0);
      this.vx[idx] = Math.cos(angle) * spd;
      this.vz[idx] = Math.sin(angle) * spd;
      this.vy[idx] = options.ring ? rand(spec.up) * 0.5 : rand(spec.up);
      this.life[idx] = 0;
      this.maxLife[idx] = rand(spec.life);
      this.size[idx] = rand(spec.size) * sizeScale;
      this.kind[idx] = kindIndex;
      this.colors[idx] = color;
    }
  }

  update(dt: number): void {
    for (let i = this.count - 1; i >= 0; i--) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i]) {
        this.kill(i);
        continue;
      }
      const spec = SPEC_BY_INDEX[this.kind[i]];
      this.vy[i] -= spec.gravity * dt;
      if (spec.drag > 0) {
        const f = Math.exp(-spec.drag * dt);
        this.vx[i] *= f;
        this.vz[i] *= f;
        if (spec.puff) this.vy[i] *= f;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
    }

    let hardIdx = 0;
    let softIdx = 0;
    for (let i = 0; i < this.count; i++) {
      const spec = SPEC_BY_INDEX[this.kind[i]];
      const t = this.life[i] / this.maxLife[i];
      if (spec.puff) {
        if (softIdx >= this.softCapacity) continue;
        const s = this.size[i] * Math.sin(Math.PI * Math.pow(t, 0.52));
        this.softPos.set(this.px[i], this.py[i], this.pz[i]);
        this.softScale.set(s, s, s);
        this.softMat4.compose(this.softPos, this.softQuat, this.softScale);
        this.softMesh.setMatrixAt(softIdx, this.softMat4);
        this.softMesh.setColorAt(softIdx, this.particleColor.setHex(this.colors[i]));
        softIdx++;
      } else {
        const s = this.size[i] * (1 - t * t);
        this.matrix.makeScale(s, s, s);
        this.matrix.setPosition(this.px[i], this.py[i], this.pz[i]);
        this.mesh.setMatrixAt(hardIdx, this.matrix);
        this.mesh.setColorAt(hardIdx, this.particleColor.setHex(this.colors[i]));
        hardIdx++;
      }
    }
    const hardUpload = hardIdx > 0 || this.mesh.count > 0;
    this.mesh.count = hardIdx;
    if (hardUpload) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
    const softUpload = softIdx > 0 || this.softMesh.count > 0;
    this.softMesh.count = softIdx;
    if (softUpload) {
      this.softMesh.instanceMatrix.needsUpdate = true;
      this.softMesh.instanceColor!.needsUpdate = true;
    }
  }

  clear(): void {
    this.count = 0;
    this.mesh.count = 0;
    this.softMesh.count = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
    this.softGeometry.dispose();
    this.softTexture.dispose();
    this.softMaterial.dispose();
    this.softMesh.dispose();
  }

  private kill(i: number): void {
    const last = this.count - 1;
    if (i !== last) {
      this.px[i] = this.px[last];
      this.py[i] = this.py[last];
      this.pz[i] = this.pz[last];
      this.vx[i] = this.vx[last];
      this.vy[i] = this.vy[last];
      this.vz[i] = this.vz[last];
      this.life[i] = this.life[last];
      this.maxLife[i] = this.maxLife[last];
      this.size[i] = this.size[last];
      this.kind[i] = this.kind[last];
      this.colors[i] = this.colors[last];
    }
    this.count = last;
  }
}

/** 世界空间飘字（吃鱼成功的「金鱼 +1」），弹性放大 → 上浮 → 淡出 */
export class FloatingScore {
  readonly sprite: THREE.Sprite;
  private readonly texture: THREE.CanvasTexture;
  private readonly material: THREE.SpriteMaterial;
  private readonly cache = new Map<string, THREE.CanvasTexture>();
  private readonly origin = new THREE.Vector3();
  private t = 1;
  private text = '';
  private suppressed = false;
  private readonly duration = 1.15;

  constructor() {
    const initCanvas = document.createElement('canvas');
    initCanvas.width = 768;
    initCanvas.height = 140;
    this.texture = new THREE.CanvasTexture(initCanvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.sprite = new THREE.Sprite(this.material);
    this.sprite.visible = false;
    this.sprite.renderOrder = 20;
    this.sprite.center.set(0.5, 0.2);
  }

  get active(): boolean {
    return this.sprite.visible;
  }

  setSuppressed(v: boolean): void {
    this.suppressed = v;
    if (v) this.hide();
  }

  prewarm(labels: readonly string[]): void {
    for (const label of labels) {
      this.draw(label);
    }
    this.sprite.visible = false;
  }

  show(text: string, x: number, y: number, z: number): void {
    if (this.suppressed) return;
    if (text !== this.text) this.draw(text);
    this.origin.set(x, y, z);
    this.t = 0;
    this.sprite.visible = true;
    this.update(0);
  }

  hide(): void {
    this.t = 1;
    this.sprite.visible = false;
  }

  update(dt: number): void {
    if (!this.sprite.visible) return;
    this.t += dt / this.duration;
    if (this.t >= 1) {
      this.hide();
      return;
    }
    const t = this.t;
    const pop = t < 0.22 ? elasticOut(t / 0.22) : 1;
    const scale = 1.65 * Math.max(0.05, pop);
    const aspect = 768 / 140;
    this.sprite.scale.set(scale * aspect, scale, 1);
    this.sprite.position.set(this.origin.x, this.origin.y + easeOutCubic(t) * 1.75, this.origin.z);
    this.material.opacity = t > 0.62 ? 1 - (t - 0.62) / 0.38 : 1;
  }

  dispose(): void {
    this.texture.dispose();
    for (const cached of this.cache.values()) {
      cached.dispose();
    }
    this.cache.clear();
    this.material.dispose();
  }

  private draw(text: string): void {
    this.text = text;
    const hit = this.cache.get(text);
    if (hit) {
      this.cache.delete(text);
      this.cache.set(text, hit);
      if (this.material.map !== hit) {
        this.material.map = hit;
        this.material.needsUpdate = true;
      }
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 140;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontFamily = "'ZCOOL KuaiLe', system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif";
    const fishIconW = 82;
    const gap = 20;
    const maxTotalW = canvas.width - 56;
    let fontSize = text.length <= 6 ? 64 : 56;
    ctx.font = `900 ${fontSize}px ${fontFamily}`;
    let textW = ctx.measureText(text).width;
    const maxTextW = Math.max(120, maxTotalW - fishIconW - gap);
    if (textW > maxTextW && textW > 0) {
      fontSize = Math.max(28, Math.floor(fontSize * (maxTextW / textW)));
      ctx.font = `900 ${fontSize}px ${fontFamily}`;
      textW = ctx.measureText(text).width;
    }

    const totalW = fishIconW + gap + textW;
    const startX = (canvas.width - totalW) * 0.5;
    const fishCenterX = startX + 34;
    const textX = startX + fishIconW + gap;

    // 左侧绘制绘本风矢量金鱼，整体随文字长度共同水平居中
    ctx.save();
    ctx.translate(fishCenterX, 72);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // 鱼尾
    ctx.beginPath();
    ctx.moveTo(24, 0);
    ctx.lineTo(44, -18);
    ctx.lineTo(39, 0);
    ctx.lineTo(44, 18);
    ctx.closePath();
    ctx.fillStyle = '#e8872c';
    ctx.strokeStyle = '#5b3b24';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.fill();
    // 鱼身
    ctx.beginPath();
    ctx.ellipse(0, 0, 30, 20, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffc756';
    ctx.stroke();
    ctx.fill();
    // 鱼身斑纹与大眼
    ctx.beginPath();
    ctx.moveTo(-6, -11);
    ctx.quadraticCurveTo(2, -4, -6, 4);
    ctx.moveTo(5, -12);
    ctx.quadraticCurveTo(13, -4, 5, 5);
    ctx.strokeStyle = '#fff5d4';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-14, -4, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#3a2d24';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(-15.5, -5.5, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    // 右侧绘制粗描边飘字（避免合成 900 伪粗体错位重影，使用 700 字重配合圆角描边）
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = Math.max(7, Math.round(fontSize * 0.2));
    ctx.strokeStyle = '#5b3b24';
    ctx.strokeText(text, textX, 74);
    ctx.fillStyle = '#ffe073';
    ctx.fillText(text, textX, 74);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.cache.set(text, tex);
    if (this.material.map !== tex) {
      this.material.map = tex;
      this.material.needsUpdate = true;
    }
    if (this.cache.size > 16) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined && oldestKey !== text) {
        this.cache.get(oldestKey)?.dispose();
        this.cache.delete(oldestKey);
      }
    }
  }
}

/** trauma 镜头震动：add() 叠加创伤值，强度按平方衰减；reduced motion 下强度为 0 */
export class CameraShake {
  readonly offset = new THREE.Vector3();
  roll = 0;
  private trauma = 0;
  private time = 0;

  constructor(
    private intensity: number,
    private readonly maxOffset = 0.42,
    private readonly maxRoll = 0.032,
  ) {}

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(2, value));
    if (this.intensity <= 0.0001) {
      this.reset();
    }
  }

  get level(): number {
    return this.trauma;
  }

  add(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  reset(): void {
    this.trauma = 0;
    this.offset.set(0, 0, 0);
    this.roll = 0;
  }

  update(dt: number): void {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.55);
    const s = this.trauma * this.trauma * this.intensity;
    if (s <= 0.0001) {
      this.offset.set(0, 0, 0);
      this.roll = 0;
      return;
    }
    const t = this.time * 31;
    this.offset.set(
      (Math.sin(t) + Math.sin(t * 2.3 + 1.7) * 0.6) * 0.62 * s * this.maxOffset,
      (Math.sin(t * 1.3 + 0.5) + Math.sin(t * 2.9) * 0.5) * 0.66 * s * this.maxOffset,
      0,
    );
    this.roll = Math.sin(t * 1.7 + 2.1) * s * this.maxRoll;
  }
}

export function easeOutCubic(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}

/** 弹性回弹：0 → 约 1.1 过冲 → 1 */
export function elasticOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (x >= 1) return 1;
  return 1 - Math.exp(-6.5 * x) * Math.cos(x * 9.5);
}
