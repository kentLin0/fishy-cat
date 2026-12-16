import * as THREE from 'three';
import chalkYuziUrl from './assets/textures/chalk-murals/chalk-yuzi.webp';
import chalkLiziUrl from './assets/textures/chalk-murals/chalk-lizi.webp';
import chalkFantuanUrl from './assets/textures/chalk-murals/chalk-fantuan.webp';
import chalkYuyuanUrl from './assets/textures/chalk-murals/chalk-yuyuan.webp';
import chalkYunduoUrl from './assets/textures/chalk-murals/chalk-yunduo.webp';
import chalkFamilyUrl from './assets/textures/chalk-murals/chalk-family.webp';

export type ChalkMuralId = 'yuzi' | 'lizi' | 'fantuan' | 'yuyuan' | 'yunduo' | 'family';

export interface ChalkMuralUvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface ChalkMuralEntry {
  readonly id: ChalkMuralId;
  readonly material: THREE.MeshStandardMaterial;
  readonly aspect: number;
  readonly wide: boolean;
  readonly uvRect: ChalkMuralUvRect;
}

export interface ChalkMuralLibrary {
  readonly entries: readonly ChalkMuralEntry[];
  readonly textures: readonly THREE.Texture[];
  readonly atlasMaterial: THREE.MeshStandardMaterial;
  readonly ready: Promise<void>;
  dispose(): void;
}

interface ChalkMuralSpec {
  readonly id: ChalkMuralId;
  readonly url: string;
  readonly aspect: number;
  readonly wide: boolean;
}

const CHALK_MURAL_SPECS: readonly ChalkMuralSpec[] = [
  { id: 'yuzi', url: chalkYuziUrl, aspect: 1.023, wide: false },
  { id: 'lizi', url: chalkLiziUrl, aspect: 1.0, wide: false },
  { id: 'fantuan', url: chalkFantuanUrl, aspect: 1.036, wide: false },
  { id: 'yuyuan', url: chalkYuyuanUrl, aspect: 1.011, wide: false },
  { id: 'yunduo', url: chalkYunduoUrl, aspect: 1.013, wide: false },
  { id: 'family', url: chalkFamilyUrl, aspect: 0.999, wide: false },
];

let cachedImagePromises: Map<ChalkMuralId, Promise<HTMLImageElement | null>> | null = null;

/**
 * 带自动退避重试的浏览器图片加载与后台解码，确保弱网或并发抢带宽下也能可靠完成。
 */
function loadImageWithRetry(url: string, retries = 2): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  const tryLoad = (attempt: number): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (typeof img.decode === 'function') {
          void img.decode().catch(() => undefined).then(() => resolve(img));
        } else {
          resolve(img);
        }
      };
      img.onerror = () => {
        if (attempt < retries) {
          setTimeout(() => {
            void tryLoad(attempt + 1).then(resolve);
          }, 200 * (attempt + 1));
        } else {
          resolve(null);
        }
      };
      img.src = url;
    });
  return tryLoad(0);
}

function ensureChalkMuralImagePromises(): Map<ChalkMuralId, Promise<HTMLImageElement | null>> {
  if (!cachedImagePromises) {
    cachedImagePromises = new Map<ChalkMuralId, Promise<HTMLImageElement | null>>();
  }
  for (const spec of CHALK_MURAL_SPECS) {
    if (!cachedImagePromises.has(spec.id)) {
      const promise = loadImageWithRetry(spec.url).then((img) => {
        // 最终失败时剔除缓存占位，以便后续冷重试可重新发起请求
        if (!img) {
          cachedImagePromises?.delete(spec.id);
        }
        return img;
      });
      cachedImagePromises.set(spec.id, promise);
    }
  }
  return cachedImagePromises;
}

/**
 * 启动期幂等预取并后台解码全部 6 张房屋外墙粉笔画图片，可安全运行于浏览器与 Node 单测环境。
 */
export function preloadChalkMuralImages(): Promise<void> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return Promise.resolve();
  }
  const promises = ensureChalkMuralImagePromises();
  return Promise.all(promises.values()).then(() => undefined);
}

const ATLAS_COLS = 3;
const ATLAS_ROWS = 2;
const ATLAS_CELL_W = 640;
const ATLAS_CELL_H = 512;
const ATLAS_DRAW_SIZE = 496;
const ATLAS_PAD_X = 72;
const ATLAS_PAD_Y = 8;
const ATLAS_WIDTH = 2048;
const ATLAS_HEIGHT = 1024;

function computeAtlasUvRect(idx: number): ChalkMuralUvRect {
  const col = idx % ATLAS_COLS;
  const row = Math.floor(idx / ATLAS_COLS);
  const px0 = col * ATLAS_CELL_W + ATLAS_PAD_X;
  const px1 = px0 + ATLAS_DRAW_SIZE;
  const pyTop = row * ATLAS_CELL_H + ATLAS_PAD_Y;
  const pyBot = pyTop + ATLAS_DRAW_SIZE;
  return {
    u0: px0 / ATLAS_WIDTH,
    u1: px1 / ATLAS_WIDTH,
    v0: 1 - pyBot / ATLAS_HEIGHT,
    v1: 1 - pyTop / ATLAS_HEIGHT,
  };
}

/**
 * 利用 Canvas2D 硬件贴图边缘复制为每张粉笔画四边延拓 4px 隔色 Gutter，零 CPU Readback 即可防止 Mipmap 跨格黑晕或渗色。
 */
function blitChalkSlotWithGutter(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
): void {
  ctx.drawImage(img, dx, dy, ATLAS_DRAW_SIZE, ATLAS_DRAW_SIZE);
  const iw = img.naturalWidth || img.width || 0;
  const ih = img.naturalHeight || img.height || 0;
  if (iw <= 2 || ih <= 2) return;
  const g = 4;
  // 左 / 右 / 上 / 下 1px 原图边缘延拓至 4px Gutter（在已有垫边区内部安全绘出，零跨格重叠）
  ctx.drawImage(img, 0, 0, 1, ih, dx - g, dy, g, ATLAS_DRAW_SIZE);
  ctx.drawImage(img, iw - 1, 0, 1, ih, dx + ATLAS_DRAW_SIZE, dy, g, ATLAS_DRAW_SIZE);
  ctx.drawImage(img, 0, 0, iw, 1, dx, dy - g, ATLAS_DRAW_SIZE, g);
  ctx.drawImage(img, 0, ih - 1, iw, 1, dx, dy + ATLAS_DRAW_SIZE, ATLAS_DRAW_SIZE, g);
}

/**
 * 加载并管理房屋外墙彩色粉笔画 2048×1024 POT 图集材质库（支持无 DOM Node 单测并防异步销毁泄漏）。
 */
export function createChalkMuralLibrary(anisotropy = 1): ChalkMuralLibrary {
  const maxAniso = Math.min(4, Math.max(1, anisotropy));
  const textures: THREE.Texture[] = [];
  const atlasMaterial = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: null,
    transparent: true,
    opacity: 0,
    visible: false,
    roughness: 0.96,
    metalness: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const canUseCanvasAtlas =
    typeof document !== 'undefined' && typeof document.createElement === 'function';
  let atlasCanvas: HTMLCanvasElement | null = null;
  let atlasCtx: CanvasRenderingContext2D | null = null;
  let atlasTex: THREE.CanvasTexture | null = null;

  if (canUseCanvasAtlas) {
    atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = ATLAS_WIDTH;
    atlasCanvas.height = ATLAS_HEIGHT;
    atlasCtx = atlasCanvas.getContext?.('2d') ?? null;
    if (atlasCtx) {
      atlasCtx.clearRect(0, 0, ATLAS_WIDTH, ATLAS_HEIGHT);
      atlasTex = new THREE.CanvasTexture(atlasCanvas);
      atlasTex.colorSpace = THREE.SRGBColorSpace;
      atlasTex.anisotropy = maxAniso;
      atlasTex.wrapS = THREE.ClampToEdgeWrapping;
      atlasTex.wrapT = THREE.ClampToEdgeWrapping;
      atlasTex.generateMipmaps = true;
      atlasTex.minFilter = THREE.LinearMipmapLinearFilter;
      atlasTex.needsUpdate = true;
      textures.push(atlasTex);
      atlasMaterial.map = atlasTex;
    }
  }

  const extraMaterials = new Set<THREE.MeshStandardMaterial>([atlasMaterial]);
  const entries: ChalkMuralEntry[] = CHALK_MURAL_SPECS.map((spec, idx) => {
    const mat = atlasTex
      ? atlasMaterial
      : new THREE.MeshStandardMaterial({
          color: '#ffffff',
          map: null,
          transparent: true,
          opacity: 0,
          visible: false,
          roughness: 0.96,
          metalness: 0,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
    extraMaterials.add(mat);
    return {
      id: spec.id,
      material: mat,
      aspect: spec.aspect,
      wide: spec.wide,
      uvRect: computeAtlasUvRect(idx),
    };
  });

  let disposed = false;
  let ready: Promise<void>;

  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    const imagePromises = ensureChalkMuralImagePromises();
    const loadPromises = CHALK_MURAL_SPECS.map((spec, idx) =>
      (imagePromises.get(spec.id) ?? Promise.resolve(null)).then((img) => {
        if (!img || disposed) return;
        if (atlasCtx && atlasTex) {
          const col = idx % ATLAS_COLS;
          const row = Math.floor(idx / ATLAS_COLS);
          const dx = col * ATLAS_CELL_W + ATLAS_PAD_X;
          const dy = row * ATLAS_CELL_H + ATLAS_PAD_Y;
          blitChalkSlotWithGutter(atlasCtx, img, dx, dy);
          atlasTex.needsUpdate = true;
          atlasMaterial.opacity = 0.97;
          atlasMaterial.visible = true;
          atlasMaterial.needsUpdate = true;
        } else {
          const tex = new THREE.Texture(img);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = maxAniso;
          tex.wrapS = THREE.ClampToEdgeWrapping;
          tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.needsUpdate = true;
          textures.push(tex);

          const mat = entries[idx].material;
          mat.map = tex;
          mat.opacity = 0.97;
          mat.visible = true;
          mat.needsUpdate = true;
          if (!atlasMaterial.map) {
            atlasMaterial.map = tex;
            atlasMaterial.opacity = 0.97;
            atlasMaterial.visible = true;
            atlasMaterial.needsUpdate = true;
          }
        }
      }),
    );
    ready = Promise.all(loadPromises).then(() => undefined);
  } else {
    ready = Promise.resolve();
  }

  return {
    entries,
    textures,
    atlasMaterial,
    ready,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      for (const tex of textures) tex.dispose();
      textures.length = 0;
      for (const mat of extraMaterials) mat.dispose();
    },
  };
}

export interface SegmentMuralPair<T> {
  /** 对应 houseZList[0]（较小局部 -Z，玩家后经过的前方房屋）与 houseZList[1]（较大局部 +Z，玩家先经过的后方房屋） */
  readonly left: readonly [T | undefined, T | undefined];
  readonly right: readonly [T | undefined, T | undefined];
}

function hashRand(seed: number): number {
  let t = (seed | 0) + 0x6d2b79f5;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pickBalancedCandidate<T extends { readonly id: string }>(
  pool: readonly T[],
  counts: Map<string, number>,
  seed: number,
): T {
  let minCount = Infinity;
  for (const item of pool) {
    const count = counts.get(item.id) ?? 0;
    if (count < minCount) minCount = count;
  }
  const leastUsed = pool.filter((item) => (counts.get(item.id) ?? 0) === minCount);
  const chosen = leastUsed[Math.floor(hashRand(seed) * leastUsed.length) % leastUsed.length];
  counts.set(chosen.id, (counts.get(chosen.id) ?? 0) + 1);
  return chosen;
}

/**
 * 为全部循环街道段一次性规划环形防重粉笔画分配（沿 +Z → -Z 真实行进顺序）：
 * 当壁画种类 >= 6 时，数学上保证同侧前后相邻、左侧隔一栋及正/斜对门均不重复（含跨段与首尾循环接缝）。
 */
export function planStreetMuralRing<T extends { readonly id: string }>(
  entries: readonly T[],
  segmentCount: number,
  runSeed: number,
): SegmentMuralPair<T>[] {
  if (segmentCount <= 0) return [];
  if (entries.length === 0) {
    return Array.from({ length: segmentCount }, () => ({
      left: [undefined, undefined] as const,
      right: [undefined, undefined] as const,
    }));
  }

  const totalPerSide = segmentCount * 2;
  const leftRing: Array<T | undefined> = Array(totalPerSide).fill(undefined);
  const rightRing: Array<T | undefined> = Array(totalPerSide).fill(undefined);
  const counts = new Map<string, number>();

  for (let k = 0; k < totalPerSide; k++) {
    const stepSeed = runSeed * 977 + k * 53 + 17;
    if (entries.length >= 6) {
      const hardAvoid = new Set<string>();
      for (const offset of [-1, 1, -2, 2]) {
        const neighbor = leftRing[(k + offset + totalPerSide) % totalPerSide];
        if (neighbor) hardAvoid.add(neighbor.id);
      }
      const pool = entries.filter((e) => !hardAvoid.has(e.id));
      leftRing[k] = pickBalancedCandidate(pool.length ? pool : entries, counts, stepSeed);
    } else {
      const prev = leftRing[(k - 1 + totalPerSide) % totalPerSide]?.id;
      const next = leftRing[(k + 1) % totalPerSide]?.id;
      const pool = entries.filter((e) => e.id !== prev && e.id !== next);
      const fallback = entries.filter((e) => e.id !== prev);
      leftRing[k] = pickBalancedCandidate(
        pool.length ? pool : fallback.length ? fallback : entries,
        counts,
        stepSeed,
      );
    }
  }

  for (let k = 0; k < totalPerSide; k++) {
    const stepSeed = runSeed * 977 + k * 59 + 409;
    if (entries.length >= 6) {
      const hardAvoid = new Set<string>();
      for (const offset of [-1, 1]) {
        const sideNeighbor = rightRing[(k + offset + totalPerSide) % totalPerSide];
        if (sideNeighbor) hardAvoid.add(sideNeighbor.id);
        const diagLeft = leftRing[(k + offset + totalPerSide) % totalPerSide];
        if (diagLeft) hardAvoid.add(diagLeft.id);
      }
      const oppositeLeft = leftRing[k];
      if (oppositeLeft) hardAvoid.add(oppositeLeft.id);

      const hardPool = entries.filter((e) => !hardAvoid.has(e.id));
      const softAvoid = new Set(hardAvoid);
      for (const offset of [-2, 2]) {
        const skipNeighbor = rightRing[(k + offset + totalPerSide) % totalPerSide];
        if (skipNeighbor) softAvoid.add(skipNeighbor.id);
      }
      const softPool = entries.filter((e) => !softAvoid.has(e.id));
      const candidates = softPool.length ? softPool : hardPool.length ? hardPool : entries;
      rightRing[k] = pickBalancedCandidate(candidates, counts, stepSeed);
    } else {
      const prev = rightRing[(k - 1 + totalPerSide) % totalPerSide]?.id;
      const next = rightRing[(k + 1) % totalPerSide]?.id;
      const opp = leftRing[k]?.id;
      const strictPool = entries.filter((e) => e.id !== prev && e.id !== next && e.id !== opp);
      const adjPool = entries.filter((e) => e.id !== prev && e.id !== next);
      const prevPool = entries.filter((e) => e.id !== prev);
      rightRing[k] = pickBalancedCandidate(
        strictPool.length
          ? strictPool
          : adjPool.length
            ? adjPool
            : prevPool.length
              ? prevPool
              : entries,
        counts,
        stepSeed,
      );
    }
  }

  return Array.from({ length: segmentCount }, (_, segIdx) => ({
    left: [leftRing[segIdx * 2 + 1], leftRing[segIdx * 2]] as const,
    right: [rightRing[segIdx * 2 + 1], rightRing[segIdx * 2]] as const,
  }));
}
