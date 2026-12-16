import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadGltfWithRetry } from './glb-loader-retry';
import vendorFishUrl from './assets/models/vendor-fish.glb?url';
import vendorFruitUrl from './assets/models/vendor-fruit.glb?url';
import vendorVeggieUrl from './assets/models/vendor-veggie.glb?url';
import vendorBakeryUrl from './assets/models/vendor-bakery.glb?url';
import vendorAuntieUrl from './assets/models/vendor-auntie.glb?url';
import vendorBossUrl from './assets/models/vendor-boss.glb?url';
import weaponBroomUrl from './assets/models/weapon-broom.glb?url';
import {
  createHumanoidAutoRigPrototype,
  disposeBakedMeshParts,
  disposeObjectWithMaterials,
  instantiateHumanoidAutoRig,
  type HumanoidAutoRigConfig,
  type HumanoidAutoRigPrototype,
} from './auto-rig';
import {
  GeometryTracker,
  createContactShadowMesh,
  enableShadows,
  type MaterialLibrary,
  type VendorRig,
} from './geometry';
import type { StallKind } from './types';
import { runPausedQueue, waitIfBackgroundPreloadPaused } from './ui/asset-preloader';

export type VendorGlbId = 'fish' | 'fruit' | 'veggie' | 'bakery' | 'auntie' | 'boss';

interface VendorSpec {
  url: string;
  /** 7 骨程序化 GPU 蒙皮配置（源自各角色三维剖面实测坐标） */
  rig: HumanoidAutoRigConfig;
  /** 巡街扁担肩部挂点世界高度（仅 auntie 使用） */
  carryY: number;
  /** 头顶红色「!」感叹号基准高度 */
  alertY: number;
}

const VENDOR_SPECS: Record<VendorGlbId, VendorSpec> = {
  fish: {
    url: vendorFishUrl,
    rig: {
      targetHeight: 2.06,
      shoulderX: 0.41,
      shoulderY: 1.35,
      shoulderZ: 0.0,
      armSplitBotX: 0.43,
      armSplitTopX: 0.33,
      armFeather: 0.014,
      neckY0: 0.71,
      neckY1: 0.785,
      legX: 0.18,
      legPivotY: 0.58,
      legFadeY0: 0.20,
      legFadeY1: 0.34,
      rightHandWorld: [0.54, 0.80, 0.05],
    },
    carryY: 1.32,
    alertY: 2.52,
  },
  fruit: {
    url: vendorFruitUrl,
    rig: {
      targetHeight: 2.10,
      shoulderX: 0.33,
      shoulderY: 1.39,
      shoulderZ: 0.0,
      armSplitBotX: 0.32,
      armSplitTopX: 0.20,
      armFeather: 0.014,
      neckY0: 0.72,
      neckY1: 0.78,
      legX: 0.15,
      legPivotY: 0.60,
      legFadeY0: 0.20,
      legFadeY1: 0.34,
      rightHandWorld: [0.43, 0.83, 0.05],
    },
    carryY: 1.32,
    alertY: 2.56,
  },
  veggie: {
    url: vendorVeggieUrl,
    rig: {
      targetHeight: 2.12,
      shoulderX: 0.33,
      shoulderY: 1.41,
      shoulderZ: 0.0,
      armSplitBotX: 0.325,
      armSplitTopX: 0.225,
      armFeather: 0.014,
      neckY0: 0.72,
      neckY1: 0.785,
      legX: 0.15,
      legPivotY: 0.60,
      legFadeY0: 0.20,
      legFadeY1: 0.34,
      rightHandWorld: [0.43, 0.85, 0.05],
    },
    carryY: 1.34,
    alertY: 2.58,
  },
  bakery: {
    url: vendorBakeryUrl,
    rig: {
      targetHeight: 2.14,
      shoulderX: 0.41,
      shoulderY: 1.41,
      shoulderZ: 0.0,
      armSplitBotX: 0.40,
      armSplitTopX: 0.33,
      armFeather: 0.014,
      neckY0: 0.71,
      neckY1: 0.78,
      legX: 0.17,
      legPivotY: 0.60,
      legFadeY0: 0.20,
      legFadeY1: 0.34,
      rightHandWorld: [0.51, 0.85, 0.05],
    },
    carryY: 1.32,
    alertY: 2.60,
  },
  auntie: {
    url: vendorAuntieUrl,
    rig: {
      targetHeight: 2.02,
      // 恢复真实肩峰高度（1.34m）并放柔肩袖过渡带，挑担屈肘时大臂顺着肩峰笔直斜下约 44°、花袖子不再弯折挤压
      shoulderX: 0.38,
      shoulderY: 1.34,
      shoulderZ: 0.0,
      armSplitBotX: 0.40,
      armSplitTopX: 0.29,
      armFeather: 0.065,
      neckY0: 0.71,
      neckY1: 0.785,
      legX: 0.17,
      legPivotY: 0.56,
      legFadeY0: 0.20,
      legFadeY1: 0.34,
      rightHandWorld: [0.50, 0.80, 0.05],
    },
    carryY: 1.40,
    alertY: 2.48,
  },
  boss: {
    url: vendorBossUrl,
    rig: {
      targetHeight: 2.08,
      shoulderX: 0.54,
      shoulderY: 1.34,
      shoulderZ: 0.0,
      armSplitBotX: 0.52,
      armSplitTopX: 0.45,
      armFeather: 0.056,
      neckY0: 0.69,
      neckY1: 0.75,
      legX: 0.28,
      legPivotY: 0.56,
      legFadeY0: 0.15,
      legFadeY1: 0.24,
      rightHandWorld: [0.74, 0.78, 0.07],
    },
    carryY: 1.34,
    alertY: 2.54,
  },
};

const ALL_VENDOR_IDS: readonly VendorGlbId[] = ['fish', 'fruit', 'veggie', 'bakery', 'auntie', 'boss'];

const hasRaf = typeof requestAnimationFrame === 'function';
function yieldFrames(frames = 1): Promise<void> {
  return new Promise((resolve) => {
    let left = Math.max(1, frames);
    const step = () => {
      left -= 1;
      if (left <= 0) {
        resolve();
        return;
      }
      if (hasRaf) requestAnimationFrame(step);
      else window.setTimeout(step, 16);
    };
    if (hasRaf) requestAnimationFrame(step);
    else window.setTimeout(step, 16);
  });
}

let vendorBakeQueue: Promise<void> = Promise.resolve();
function enqueueVendorBake<T>(task: () => T): Promise<T> {
  const run = vendorBakeQueue.then(async () => {
    await waitIfBackgroundPreloadPaused();
    await yieldFrames(1);
    await waitIfBackgroundPreloadPaused();
    const result = task();
    await yieldFrames(2);
    return result;
  });
  vendorBakeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** 挑担扶杆手的手腕绕小臂轴旋转角（70°：大拇指靠头、四指端正横跨扁担顶面） */
const CARRY_WRIST_TWIST = (70 * Math.PI) / 180;

interface PreparedBroomTemplate {
  prototype: THREE.Group;
}

const vendorCache = new Map<VendorGlbId, HumanoidAutoRigPrototype>();
const vendorPromises = new Map<VendorGlbId, Promise<boolean>>();
let broomCache: PreparedBroomTemplate | null = null;
let broomPromise: Promise<boolean> | null = null;

let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader;
  sharedLoader = new GLTFLoader();
  return sharedLoader;
}

/** 释放空闲中的模型加载器引用（可选清理钩子） */
export function disposeVendorGlbLoader(): void {
  sharedLoader = null;
}

/** 释放全部已缓存商贩/总管及扫把 GLB 原型的几何体、材质与贴图显存，并清空原型与 Promise 缓存。 */
export function clearVendorGlbPrototypeCache(): void {
  for (const proto of vendorCache.values()) {
    disposeBakedMeshParts(proto.parts);
  }
  vendorCache.clear();
  vendorPromises.clear();
  if (broomCache) {
    disposeObjectWithMaterials(broomCache.prototype);
    broomCache = null;
  }
  broomPromise = null;
  sharedLoader = null;
}

/**
 * 1 对 1 角色岗位映射（零撞脸、高辨识度）：
 * - 巡街挑担路人 -> 红头巾红围裙阿姨 (auntie)
 * - 鱼摊 -> 蓝头巾白鱼围裙卖鱼大叔 (fish)
 * - 水果摊 -> 大草帽暖黄围裙兜橙子小哥 (fruit)
 * - 蔬菜摊 -> 绿头巾绿围裙兜芹菜大叔 (veggie)
 * - 面包摊 -> 白厨师帽红领巾面包师大叔 (bakery)
 */
export function resolveVendorGlbId(stallKind: StallKind, patrol: boolean): VendorGlbId {
  if (patrol) return 'auntie';
  switch (stallKind) {
    case 'fruit':
      return 'fruit';
    case 'veggie':
      return 'veggie';
    case 'bakery':
      return 'bakery';
    case 'fish':
    default:
      return 'fish';
  }
}

function tuneGlbMaterials(root: THREE.Object3D, maxAnisotropy: number): void {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 4));
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = aniso;
      }
      if (mat.normalMap) mat.normalMap.anisotropy = aniso;
      if (mat.roughnessMap) mat.roughnessMap.anisotropy = aniso;
      mat.roughness = Math.max(mat.roughness, 0.82);
      mat.metalness = Math.min(mat.metalness, 0.15);
      mat.needsUpdate = true;
    }
  });
}

/**
 * 归一化扫把（兼容任意朝向/原点的 Tripo 导出）：
 * - 以包围盒最长轴为柄轴，沿轴切 20 片测截面宽度，宽的一端判定为刷头、细的一端为木柄；
 * - 用细柄切片的质心连线拉直「柄尾 -> 刷头」方向对齐 +Y（不再受偏心刷头的包围盒中心干扰）；
 * - 原点精确落在距柄尾 28% 处的木柄截面质心 = 手掌握持点，木柄轴线穿过掌心绝不脱手。
 */
function buildNormalizedBroomPrototype(gltf: GLTF, maxAnisotropy: number): PreparedBroomTemplate {
  const sceneRoot = gltf.scene;
  sceneRoot.updateMatrixWorld(true);
  tuneGlbMaterials(sceneRoot, maxAnisotropy);

  const pts: number[] = [];
  const v = new THREE.Vector3();
  sceneRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const pos = obj.geometry?.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
      pts.push(v.x, v.y, v.z);
    }
  });

  const box = new THREE.Box3().setFromObject(sceneRoot);
  const size = box.getSize(new THREE.Vector3());
  const ax = size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
  const o1 = (ax + 1) % 3;
  const o2 = (ax + 2) % 3;
  const lo = box.min.getComponent(ax);
  const len = Math.max(1e-4, size.getComponent(ax));

  const BINS = 20;
  const bins = Array.from({ length: BINS }, () => ({
    n: 0,
    s1: 0,
    s2: 0,
    min1: Infinity,
    max1: -Infinity,
    min2: Infinity,
    max2: -Infinity,
  }));
  const n = pts.length / 3;
  for (let i = 0; i < n; i++) {
    const t = (pts[i * 3 + ax] - lo) / len;
    const b = bins[Math.min(BINS - 1, Math.max(0, Math.floor(t * BINS)))];
    const a1 = pts[i * 3 + o1];
    const a2 = pts[i * 3 + o2];
    b.n++;
    b.s1 += a1;
    b.s2 += a2;
    if (a1 < b.min1) b.min1 = a1;
    if (a1 > b.max1) b.max1 = a1;
    if (a2 < b.min2) b.min2 = a2;
    if (a2 > b.max2) b.max2 = a2;
  }
  const spread = bins.map((b) => (b.n > 0 ? Math.max(b.max1 - b.min1, b.max2 - b.min2) : Infinity));
  const endSpread = (from: number, step: number) => {
    let s = 0;
    let c = 0;
    for (let k = 0; k < 3; k++) {
      const sp = spread[from + step * k];
      if (Number.isFinite(sp)) {
        s += sp;
        c++;
      }
    }
    return c > 0 ? s / c : 0;
  };
  // 刷头在宽的一端；handleStep 指向「柄尾 -> 刷头」的切片遍历方向
  const brushAtLow = endSpread(0, 1) > endSpread(BINS - 1, -1);
  const handleStart = brushAtLow ? BINS - 1 : 0;
  const handleStep = brushAtLow ? -1 : 1;

  const handleSpreads = spread.filter((s) => Number.isFinite(s)).sort((a, b) => a - b);
  const thin = handleSpreads[Math.floor(handleSpreads.length * 0.25)] ?? 0.05;
  // 从柄尾向刷头连续收集细柄切片（跳过最末端可能的柄头装饰）
  const handleBins: number[] = [];
  for (let k = 1; k < BINS - 1; k++) {
    const bi = handleStart + handleStep * k;
    if (bins[bi].n === 0 || spread[bi] > thin * 1.8) {
      if (handleBins.length > 0) break;
      continue;
    }
    handleBins.push(bi);
  }

  const binCenter = (bi: number) => {
    const b = bins[bi];
    const p = new THREE.Vector3();
    p.setComponent(ax, lo + ((bi + 0.5) / BINS) * len);
    p.setComponent(o1, b.s1 / b.n);
    p.setComponent(o2, b.s2 / b.n);
    return p;
  };

  const axisVec = new THREE.Vector3().setComponent(ax, brushAtLow ? -1 : 1);
  let shaftDir = axisVec.clone();
  let gripPt: THREE.Vector3;
  const handleEndT = brushAtLow ? 1 : 0;
  const gripT = handleEndT + (brushAtLow ? -0.28 : 0.28);
  if (handleBins.length >= 2) {
    const a = binCenter(handleBins[0]);
    const b = binCenter(handleBins[handleBins.length - 1]);
    shaftDir = new THREE.Vector3().subVectors(b, a).normalize();
    if (shaftDir.dot(axisVec) < 0.5) shaftDir.copy(axisVec);
    // 握持点 = 柄轴直线上 28% 处（沿柄质心连线插值，零偏心）
    const along = lo + gripT * len;
    const ta = a.getComponent(ax);
    const tb = b.getComponent(ax);
    const f = Math.abs(tb - ta) > 1e-5 ? (along - ta) / (tb - ta) : 0;
    gripPt = a.clone().lerp(b, f);
  } else {
    gripPt = box.getCenter(new THREE.Vector3());
    gripPt.setComponent(ax, lo + gripT * len);
  }

  const offset = new THREE.Group();
  offset.position.copy(gripPt).multiplyScalar(-1);
  offset.add(sceneRoot);

  const aligned = new THREE.Group();
  aligned.quaternion.setFromUnitVectors(shaftDir, new THREE.Vector3(0, 1, 0));
  aligned.add(offset);

  const targetLength = 1.56;
  const scaled = new THREE.Group();
  scaled.scale.setScalar(targetLength / len);
  scaled.add(aligned);

  const prototype = new THREE.Group();
  prototype.add(scaled);
  return { prototype };
}

function loadVendorOne(id: VendorGlbId, maxAnisotropy: number, urgent = false): Promise<boolean> {
  if (vendorCache.has(id)) return Promise.resolve(true);
  const existing = vendorPromises.get(id);
  if (existing) return existing;

  const spec = VENDOR_SPECS[id];
  const p = loadGltfWithRetry(getLoader(), spec.url)
    .then((gltf) => {
      if (urgent) {
        if (!vendorCache.has(id)) {
          vendorCache.set(id, createHumanoidAutoRigPrototype(gltf.scene, spec.rig, maxAnisotropy));
        }
        return true;
      }
      return enqueueVendorBake(() => {
        if (!vendorCache.has(id)) {
          vendorCache.set(id, createHumanoidAutoRigPrototype(gltf.scene, spec.rig, maxAnisotropy));
        }
        return true;
      });
    })
    .catch((err) => {
      console.warn(`[vendor-glb] 加载商贩 ${id} 失败，保留程序化模型兜底:`, err);
      return false;
    });
  vendorPromises.set(id, p);
  return p;
}

export function preloadBroomGlb(maxAnisotropy = 4): Promise<boolean> {
  if (broomCache) return Promise.resolve(true);
  if (broomPromise) return broomPromise;

  broomPromise = loadGltfWithRetry(getLoader(), weaponBroomUrl)
    .then((gltf) => {
      broomCache = buildNormalizedBroomPrototype(gltf, maxAnisotropy);
      return true;
    })
    .catch((err) => {
      console.warn('[vendor-glb] 加载扫把武器模型失败，保留程序化扫把兜底:', err);
      return false;
    });
  return broomPromise;
}

/**
 * 首屏核心并发预加载：同时拉取「卖鱼大叔 + 木柄扫把」并即刻烘焙大叔原型，大幅压缩冷启等待。
 */
export async function preloadCoreVendorGlbs(maxAnisotropy = 4): Promise<boolean> {
  const [fishOk, broomOk] = await Promise.all([
    loadVendorOne('fish', maxAnisotropy, true),
    preloadBroomGlb(maxAnisotropy),
  ]);
  return fishOk || broomOk;
}

/** 后备模型逐个下载、解码与烘焙骨架，错峰分帧让出主线程并在播放规则演示时暂停让路。 */
export async function preloadRemainingVendorGlbs(
  maxAnisotropy = 4,
  onAnyReady?: (id: VendorGlbId) => void,
  cancelled?: () => boolean,
): Promise<void> {
  for (const id of ALL_VENDOR_IDS) {
    await waitIfBackgroundPreloadPaused();
    if (cancelled?.()) return;
    if (id === 'fish') continue;
    if (await loadVendorOne(id, maxAnisotropy)) {
      onAnyReady?.(id);
      await yieldFrames(2);
    }
  }
}

export function getRequiredVendorIdsForRun(level: number, mode: 'stage' | 'endless'): VendorGlbId[] {
  const ids: VendorGlbId[] = ['fish', 'fruit', 'veggie', 'bakery'];
  if (mode === 'endless' || level >= 2) {
    ids.push('auntie');
  }
  if (mode === 'endless' || level >= 10) {
    ids.push('boss');
  }
  return ids;
}

export async function ensureVendorGlbsReady(
  ids: readonly VendorGlbId[],
  maxAnisotropy = 4,
  timeoutMs = 4200,
): Promise<void> {
  const pending = ids.filter((id) => !vendorCache.has(id));
  if (pending.length === 0) return;
  let timer = 0;
  try {
    await Promise.race([
      runPausedQueue(pending, 2, async (id) => {
        await loadVendorOne(id, maxAnisotropy);
      }),
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

export function isVendorGlbReady(id: VendorGlbId): boolean {
  return vendorCache.has(id);
}

export function isBroomGlbReady(): boolean {
  return broomCache !== null;
}

export function getLoadedVendorGlbIds(): VendorGlbId[] {
  return ALL_VENDOR_IDS.filter((id) => vendorCache.has(id));
}

/**
 * 基于缓存的 GPU 蒙皮原型实例化可活动骨骼的 VendorRig（同款角色 100% 共享底层顶点缓冲与贴图）：
 * - 支持真实双腿交替迈步、双臂自然摆动、整条右臂连袖子手掌一起高举挥扫把、扭肩转头；
 * - 3D 鱼纹扫把直接绑在 rightArm 骨骼手掌上，巡街扁担直接绑在 spine 骨骼双肩上。
 */
export function createGlbVendorRig(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  stallKind: StallKind,
  patrol: boolean,
  forcedId?: VendorGlbId,
): VendorRig | null {
  const desiredId = forcedId ?? resolveVendorGlbId(stallKind, patrol);
  let actualId: VendorGlbId | null = vendorCache.has(desiredId) ? desiredId : null;
  if (!actualId) {
    if (vendorCache.has('fish')) {
      actualId = 'fish';
    } else {
      for (const candidate of ALL_VENDOR_IDS) {
        if (vendorCache.has(candidate)) {
          actualId = candidate;
          break;
        }
      }
    }
  }
  if (!actualId) return null;
  const id = actualId;
  const proto = vendorCache.get(id)!;

  const spec = VENDOR_SPECS[id];
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // 柔和地面接触影（远处关闭昂贵阴影贴图投射时仍保留立体贴地感）
  const contactShadow = createContactShadowMesh(mats, geo, 1.48, 1.48);
  root.add(contactShadow);

  // 实例化独立 7 骨 SkinnedMesh（与同款商贩 100% 共享 GPU 顶点缓冲和贴图）
  const rigged = instantiateHumanoidAutoRig(proto);
  const shadowMeshes: THREE.Mesh[] = [...rigged.meshes];
  bodyGroup.add(rigged.group);

  // 兼容旧接口占位节点（实际动画通过 bones 驱动真实 GPU 蒙皮骨骼）
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const angryBrows = new THREE.Group();
  angryBrows.visible = false;
  bodyGroup.add(leftLeg, rightLeg, leftArm, rightArm, angryBrows);

  // 右手 3D 木柄鱼纹扫把直接绑定在 rightForearm 小臂骨骼下的手掌心位置，确保大幅举臂和屈肘时木柄与掌心同步、绝不脱手
  if (!patrol) {
    const broomMount = new THREE.Group();
    broomMount.position.copy(rigged.rightHandLocal).sub(rigged.rightElbowLocal);
    if (id === 'boss') {
      // 总管举臂朝向镜头时虎口掌心偏向模型 -X 内侧，将握点向虎口腔体微收避免切穿外侧弯曲四指
      broomMount.position.add(new THREE.Vector3(-0.038, -0.010, 0.010));
    }
    // 手臂休止垂下朝 -Y；令扫把绕 +X 前倾 1.48 rad，待机竖立微斜不穿摊位，追击大幅前劈充满张力
    broomMount.rotation.set(1.48, 0.08, -0.08);

    if (broomCache) {
      const broomClone = broomCache.prototype.clone(true);
      broomClone.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = true;
          shadowMeshes.push(obj);
        }
      });
      broomMount.add(broomClone);
    } else {
      const handle = new THREE.Mesh(
        geo.shared('vendor:broom-fallback-handle', () => new THREE.CylinderGeometry(0.036, 0.036, 1.45, 8)),
        mats.wood,
      );
      handle.position.set(0, 0.25, 0);
      const headBroom = new THREE.Mesh(
        geo.shared('vendor:broom-fallback-head', () => new THREE.ConeGeometry(0.22, 0.36, 10)),
        mats.broomStraw,
      );
      headBroom.position.set(0, 0.98, 0);
      broomMount.add(handle, headBroom);
    }
    rigged.bones.rightForearm.add(broomMount);
  }

  // 巡街红围裙阿姨（参考传统挑担姿态）：扁担横搁在双肩之上、紧贴脖子根部，
  // 画面左侧（-X）那只手屈肘向上、手腕向右旋 90° 使四指并排平行于扁担且掌心贴杆防穿模；
  // 肘部通过独立体积保持骨（leftElbow）分摊半角并沿外下方微外推，补足圆润饱满的手肘轮廓。
  let carry: THREE.Group | null = null;
  let carryLocalY = spec.carryY - proto.spineY;
  let carryArmPose: VendorRig['carryArmPose'];
  if (patrol) {
    const cfg = proto.config;
    const poleY = cfg.neckY0 * proto.height + 0.015 - proto.spineY;
    const S = new THREE.Vector3(-cfg.shoulderX, cfg.shoulderY - proto.spineY, cfg.shoulderZ);
    const handRest = proto.rightHandLocal.clone().setX(-proto.rightHandLocal.x);
    const elbowRest = proto.rightElbowLocal.clone().setX(-proto.rightElbowLocal.x);
    const L1 = elbowRest.length();
    const L2 = handRest.distanceTo(elbowRest);
    // 小臂近乎竖直向上、仅极微后仰，让四指从扁担顶面自然露出搭住木杆
    const foreDir = new THREE.Vector3(0.02, 0.994, -0.10).normalize();
    const handY = poleY + 0.025;
    const sinA = THREE.MathUtils.clamp((L2 * foreDir.y - (handY - S.y)) / Math.max(1e-3, L1), 0.25, 0.85);
    const cosA = Math.sqrt(1 - sinA * sinA);
    // 大臂自然斜向外下方伸出（前后基本不偏斜），肘部舒展在身侧且肘窝留出清晰弯折
    const upperDir = new THREE.Vector3(-cosA, -sinA, 0.06).normalize();
    const E = S.clone().addScaledVector(upperDir, L1);
    const upperRestDir = elbowRest.clone().normalize();
    const upperBase = new THREE.Quaternion().setFromUnitVectors(upperRestDir, upperDir);
    // 大臂不做轴向拧转，保持花袖子笔直顺滑无扭曲；70° 旋腕由肘部过渡骨与小臂各分摊一半，零塌陷
    const upper = upperBase.clone();
    const foreRest = new THREE.Vector3().subVectors(handRest, elbowRest).normalize();
    const foreDirLocalBase = foreDir.clone().applyQuaternion(upperBase.clone().invert());
    const totalTarget = upperBase
      .clone()
      .multiply(
        new THREE.Quaternion()
          .setFromUnitVectors(foreRest, foreDirLocalBase)
          .multiply(new THREE.Quaternion().setFromAxisAngle(foreRest, CARRY_WRIST_TWIST)),
      );
    const fore = upper.clone().invert().multiply(totalTarget);
    if (fore.w < 0) fore.set(-fore.x, -fore.y, -fore.z, -fore.w);
    // 肘部过渡骨取半角并仅作克制的圆润补偿，不拉扯袖口下摆
    const elbow = new THREE.Quaternion().slerp(fore, 0.5);
    const elbowOutWorld = new THREE.Vector3().subVectors(upperDir, foreDir).normalize();
    const elbowOutLocal = elbowOutWorld.applyQuaternion(upper.clone().invert());
    const elbowPos = elbowRest.clone().addScaledVector(elbowOutLocal, 0.015);
    const elbowScale = new THREE.Vector3(1.05, 1.05, 1.05);
    // 扁担紧贴掌心下前方，四指端正覆于杆顶、正面可见且零穿模
    const handPos = E.clone().addScaledVector(foreDir, L2);
    const poleZFinal = handPos.z + 0.016;
    carryArmPose = { upper, elbow, elbowPos, elbowScale, fore };
    carryLocalY = handPos.y - 0.025;
    carry = new THREE.Group();
    carry.position.set(0, carryLocalY, poleZFinal);
    const poleGeo = geo.shared('vendor:carry-pole', () => new THREE.CylinderGeometry(0.045, 0.045, 2.55, 8));
    const ropeGeo = geo.shared('vendor:carry-rope', () => new THREE.CylinderGeometry(0.018, 0.018, 0.58, 6));
    const basketGeo = geo.shared('vendor:carry-basket', () => new THREE.CylinderGeometry(0.32, 0.24, 0.36, 14));
    const pole = new THREE.Mesh(poleGeo, mats.wood);
    pole.rotation.z = Math.PI / 2;
    carry.add(pole);
    for (const s of [-1, 1] as const) {
      const rope = new THREE.Mesh(ropeGeo, mats.broomStraw);
      rope.position.set(s * 1.14, -0.29, 0);
      const basket = new THREE.Mesh(basketGeo, mats.basinRim);
      basket.position.set(s * 1.14, -0.68, 0);
      const fish = mats.marketProps.create(s > 0 ? 'gold' : 'fish', 0.76);
      fish.scale.setScalar(0.75);
      fish.position.set(s * 1.14, -0.49, 0);
      fish.rotation.y = s * 0.7;
      carry.add(rope, basket, fish);
    }
    enableShadows(carry, true, true);
    rigged.bones.spine.add(carry);
  }

  // 头顶醒目立体「!」惊觉感叹号（精巧比例 + 偏移侧上方避免挡头 + 360° 共心 BackSide 奶油白描边，合批复用几何体零实例冗余）
  const alertMark = new THREE.Group();
  alertMark.position.set(0.28, spec.alertY + 0.06, 0);
  alertMark.rotation.z = -0.14;
  alertMark.scale.setScalar(0.68);
  alertMark.visible = false;
  const alertCoreGeo = geo.shared('vendor:alert-core', () => {
    const bar = new THREE.CylinderGeometry(0.115, 0.06, 0.44, 12);
    bar.translate(0, 0.36, 0);
    const dot = new THREE.SphereGeometry(0.092, 12, 12);
    dot.translate(0, -0.05, 0);
    const merged = mergeGeometries([bar, dot], false);
    bar.dispose();
    dot.dispose();
    return merged ?? new THREE.CylinderGeometry(0.115, 0.06, 0.44, 12);
  });
  const alertRimGeo = geo.shared('vendor:alert-rim', () => {
    const barRim = new THREE.CylinderGeometry(0.145, 0.09, 0.5, 12);
    barRim.translate(0, 0.36, 0);
    const dotRim = new THREE.SphereGeometry(0.122, 12, 12);
    dotRim.translate(0, -0.05, 0);
    const merged = mergeGeometries([barRim, dotRim], false);
    barRim.dispose();
    dotRim.dispose();
    return merged ?? new THREE.CylinderGeometry(0.145, 0.09, 0.5, 12);
  });
  const alertCore = new THREE.Mesh(alertCoreGeo, mats.alertRed);
  const alertRim = new THREE.Mesh(alertRimGeo, mats.alertOutline);
  alertMark.add(alertRim, alertCore);
  enableShadows(alertMark, false, false);
  root.add(alertMark);

  return {
    root,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    angryBrows,
    alertMark,
    carry,
    isGlbBacked: true,
    glbId: id,
    hasGlbBroom: !patrol && broomCache !== null,
    alertBaseY: spec.alertY,
    carryBaseY: carryLocalY,
    carryArmPose,
    armBaseY: spec.rig.shoulderY,
    boneRest: {
      pelvisPos: rigged.bones.pelvis.position.clone(),
      leftLegPos: rigged.bones.leftLeg.position.clone(),
      rightLegPos: rigged.bones.rightLeg.position.clone(),
    },
    contactShadow,
    shadowMeshes,
    bones: rigged.bones,
  };
}
