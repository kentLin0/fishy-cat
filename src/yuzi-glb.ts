import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadGltfWithRetry } from './glb-loader-retry';
import yuziModelUrl from './assets/models/cat-orange-new.glb?url';
import siameseModelUrl from './assets/models/cat-siamese.glb?url';
import britishModelUrl from './assets/models/cat-british.glb?url';
import blackModelUrl from './assets/models/cat-black.glb?url';
import cloudModelUrl from './assets/models/cat-cloud.glb?url';
import {
  createQuadrupedCatAutoRigPrototype,
  disposeBakedMeshParts,
  instantiateQuadrupedCatAutoRig,
  type QuadrupedCatAutoRigPrototype,
} from './auto-rig';
import { getCatDefinition, getCatLightningColor, type CatId } from './cats';
import { CatPawRig } from './cat-gait';
import { CatSkeletonRig, ElectrocuteCoatController } from './cat-skeleton';
import {
  GeometryTracker,
  SnakeBody,
  createContactShadowMesh,
  createMouthItems,
  enableShadows,
  snakeWeaveX,
  type CatPoseMetrics,
  type CatRig,
  type GlbCatAnimParams,
  type MaterialLibrary,
  type SnakeCoatState,
} from './geometry';

interface GlbLightningMatEntry {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  emissiveScale: number;
}

type GlbCatId = CatId;
const modelUrls: Record<GlbCatId, string> = {
  yuzi: yuziModelUrl,
  lizi: siameseModelUrl,
  fantuan: blackModelUrl,
  yuyuan: britishModelUrl,
  yunduo: cloudModelUrl,
};
const prototypes = new Map<GlbCatId, QuadrupedCatAutoRigPrototype>();
const loadPromises = new Map<GlbCatId, Promise<boolean>>();

let sharedCatGltfLoader: GLTFLoader | null = null;
function getCatGltfLoader(): GLTFLoader {
  if (!sharedCatGltfLoader) {
    sharedCatGltfLoader = new GLTFLoader();
  }
  return sharedCatGltfLoader;
}

/** 缓存每只猫的自动蒙皮模型；加载失败时使用程序化角色。 */
export function preloadCatGlb(id: GlbCatId, maxAnisotropy = 4): Promise<boolean> {
  if (prototypes.has(id)) return Promise.resolve(true);
  const pending = loadPromises.get(id);
  if (pending) return pending;
  const promise = loadGltfWithRetry(getCatGltfLoader(), modelUrls[id])
    .then(async (gltf: GLTF) => {
      if (typeof window !== 'undefined') {
        await new Promise<void>((r) => window.setTimeout(r, 0));
      }
      prototypes.set(id, createQuadrupedCatAutoRigPrototype(gltf.scene.clone(true), maxAnisotropy));
      if (typeof window !== 'undefined') {
        await new Promise<void>((r) => window.setTimeout(r, 0));
      }
      return true;
    })
    .catch((err) => {
      console.warn(`[CatGLB] ${id} 加载失败，使用程序化模型：`, err);
      loadPromises.delete(id);
      return false;
    });
  loadPromises.set(id, promise);
  return promise;
}

export function preloadYuziGlb(maxAnisotropy = 4): Promise<boolean> {
  return preloadCatGlb('yuzi', maxAnisotropy);
}

export function isCatGlbReady(id: CatId): boolean {
  return prototypes.has(id as GlbCatId);
}

export function isCatGlbLoading(id: CatId): boolean {
  return !prototypes.has(id as GlbCatId) && loadPromises.has(id as GlbCatId);
}

/**
 * 确保指定猫咪 GLB 模型就绪（如未加载则按需发起加载）；
 * 若超时仍未完成则安全返回 false 以退回程序化精模，绝不阻塞或呈现空白。
 */
export function ensureCatGlbReady(
  id: CatId,
  maxAnisotropy = 4,
  timeoutMs = 8000,
): Promise<boolean> {
  const glbId = id as GlbCatId;
  if (prototypes.has(glbId)) return Promise.resolve(true);

  const loadTask = preloadCatGlb(glbId, maxAnisotropy);
  if (timeoutMs <= 0) return loadTask;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(prototypes.has(glbId));
    }, timeoutMs);
    void loadTask.then(
      (ok) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ok);
      },
      () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(false);
      },
    );
  });
}

export function isYuziGlbReady(): boolean {
  return isCatGlbReady('yuzi');
}

/** 释放全部已缓存猫咪 GLB 自动蒙皮原型的几何体、材质与贴图显存，并清空原型缓存表。 */
export function clearCatGlbPrototypeCache(): void {
  for (const proto of prototypes.values()) {
    disposeBakedMeshParts(proto.parts);
  }
  prototypes.clear();
  loadPromises.clear();
  sharedCatGltfLoader = null;
}

const YUZI_GLB_POSE: CatPoseMetrics = {
  spineRestZ: [0.0],
  spineRestY: [0.46],
  headRestY: 0.80,
  headRestZ: -0.34,
  tailRestY: 0.50,
  tailRestZ: 0.44,
  legY: 0.34,
  frontLegZ: -0.28,
  backLegZ: 0.27,
  legX: 0.155,
  stunOffsetY: 0.62,
};

/**
 * 基于缓存的 9 骨自动蒙皮胖橘猫构建独立 `CatRig`：
 * - 四肢真实奔跑迈步 + 空中前伸后蹬跃起姿态 + 脊柱弹性拱背；
 * - 双节尾巴自然 S 形摇摆（待机悠闲晃尾、冲刺后扬平衡、眩晕/被抓夹尾微抖）；
 * - 独立头部转动（偷鱼回眸、看摊歪头、吃鱼/喵叫可爱仰头咀嚼挤压）；
 * - 嘴叼的鱼和面包共用 `Head` 骨骼上的嘴角挂点；
 * - 上白墙防盗网时各向同性收拢躯干/四肢/尾巴，保留圆滚滚大猫头无缝衔接白色闪电连续蛇身。
 */
export function createYuziGlbCatRig(mats: MaterialLibrary, catId: GlbCatId = 'yuzi'): CatRig | null {
  const prototype = prototypes.get(catId);
  if (!prototype) return null;

  const def = getCatDefinition(catId);
  const pal = def.palette;
  const geo = new GeometryTracker();
  const clonedMaterials: THREE.Material[] = [];
  const lightningMats: GlbLightningMatEntry[] = [];

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skeleton = new CatSkeletonRig();
  bodyGroup.add(skeleton.root);

  // ── 1. 柔焦脚底接触阴影 ──
  const shadowDisc = createContactShadowMesh(mats, geo, 1.38, 1.72);
  shadowDisc.position.set(0, 0.025, 0.02);
  root.add(shadowDisc);

  // ── 2. 上墙防盗网连续蛇身（与虎斑/白色闪电充能无缝联动） ──
  const snakeBody = new SnakeBody(geo);
  bodyGroup.add(snakeBody.mesh);

  // ── 3. 实例化 9 骨 GPU 蒙皮胖橘猫 ──
  const rigged = instantiateQuadrupedCatAutoRig(prototype, true);
  clonedMaterials.push(...rigged.clonedMaterials);

  for (const m of rigged.clonedMaterials) {
    if (m instanceof THREE.MeshStandardMaterial) {
      lightningMats.push({
        mat: m,
        baseColor: m.color.clone(),
        baseEmissive: m.emissive.clone(),
        baseEmissiveIntensity: m.emissiveIntensity,
        emissiveScale: 1.0,
      });
    }
  }

  const glbWrapper = new THREE.Group();
  glbWrapper.add(rigged.group);
  bodyGroup.add(glbWrapper);

  const { pelvis, spine, head, tailBase, tailTip, fl, fr, bl, br } = rigged.bones;
  const legBones = [fl, fr, bl, br];
  const flRestPos = fl.position.clone();
  const frRestPos = fr.position.clone();

  // ── 4. 头骨驱动的嘴角挂点（蓝鱼、金鱼、面包） ──
  const mouthAnchor = new THREE.Group();
  mouthAnchor.position.copy(rigged.mouthLocal);
  head.add(mouthAnchor);

  const mouthItems = createMouthItems(mats, mouthAnchor, [0, -0.02, -0.04], 1.22);

  // ── 5. 眩晕金星环、闪电光轨尾迹与 3D 锯齿电弧 ──
  const stunGroup = new THREE.Group();
  stunGroup.position.set(
    0,
    YUZI_GLB_POSE.headRestY + YUZI_GLB_POSE.stunOffsetY,
    YUZI_GLB_POSE.headRestZ + 0.04,
  );
  stunGroup.visible = false;
  const starGeo = geo.track(new THREE.OctahedronGeometry(0.13, 0));
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, mats.starGold);
    star.position.set(Math.cos(angle) * 0.48, 0, Math.sin(angle) * 0.48);
    star.scale.set(1, 0.55, 1);
    stunGroup.add(star);
  }
  const halo = new THREE.Mesh(geo.track(new THREE.TorusGeometry(0.48, 0.025, 8, 24)), mats.starGold);
  halo.rotation.x = Math.PI / 2;
  stunGroup.add(halo);
  root.add(stunGroup);

  const boostTrailMat = mats.boostTrail.clone();
  clonedMaterials.push(boostTrailMat);
  const electrocuteExclude = new Set<THREE.Material>([boostTrailMat]);
  const electrocuteCoat = new ElectrocuteCoatController(clonedMaterials, electrocuteExclude);
  const boostTrail = new THREE.Group();
  boostTrail.position.set(0, 0.44, 1.35);
  boostTrail.visible = false;
  const ribbonGeo = geo.track(new THREE.PlaneGeometry(0.32, 2.8));
  for (const offset of [-0.28, 0, 0.28]) {
    const ribbon = new THREE.Mesh(ribbonGeo, boostTrailMat);
    ribbon.rotation.x = -Math.PI / 2;
    ribbon.position.set(offset, 0, Math.abs(offset) * 0.75);
    boostTrail.add(ribbon);
  }
  root.add(boostTrail);

  const lightningGroup = new THREE.Group();
  lightningGroup.visible = false;
  const lightningBolts: THREE.Group[] = [];
  root.add(lightningGroup);

  enableShadows(stunGroup, false, false);
  enableShadows(boostTrail, false, false);
  enableShadows(lightningGroup, false, false);

  // ── 6. 9 骨实时程序化骨骼动画控制器 ──
  let runPhase = 0;
  let idlePhase = 0;
  let runBlend = 0;
  let mouthOpenLevel = 0;

  const setMouthOpen = (rawOpen: number): void => {
    mouthOpenLevel = Math.max(0, Math.min(1, Number.isFinite(rawOpen) ? rawOpen : 0));
  };

  const updateGlbAnimation = (p: GlbCatAnimParams): void => {
    if (p.mouthOpen !== undefined) {
      setMouthOpen(p.mouthOpen);
    }
    const dt = Math.min(0.05, Math.max(0, p.dt));
    const m = Math.max(0, Math.min(1, p.snakeMorph));

    // 1. 推进动画时钟与模式过渡权重
    if (p.mode === 'inspect') {
      runBlend = 0;
      pelvis.position.set(0, rigged.pelvisRestY, 0);
      pelvis.rotation.set(0, 0, 0);
      spine.rotation.set(0, 0, 0);
      head.rotation.set(0, 0, 0);
      tailBase.rotation.set(-0.14, 0.14, 0);
      tailTip.rotation.set(-0.08, 0.18, 0);
      for (const leg of legBones) {
        leg.rotation.set(0, 0, 0);
      }
    } else {
      const animScale = p.reducedMotion ? 0.25 : 1;
      idlePhase += dt * animScale;
      runPhase = p.gait?.phase ?? runPhase;
      const air = p.gait?.air ?? 0;
      const targetRun = p.mode === 'run' ? 1 - THREE.MathUtils.smoothstep(m, 0.05, 0.4) : 0;
      runBlend = THREE.MathUtils.damp(runBlend, targetRun, 12, dt);

      // 减少动态效果只降低附加起伏，四肢与身体始终共用实际位移的步相。
      const strideWeight = runBlend * (1 - m) * (1 - air) * (p.reducedMotion ? 0.5 : 1);
      const stridePitch = Math.cos(runPhase) * 0.025 * strideWeight;
      const strideRoll = Math.sin(runPhase) * 0.017 * strideWeight;
      const runBounce = THREE.MathUtils.lerp(0.005 * (1 - Math.cos(2 * runPhase)), 0.012, air) * (p.reducedMotion ? 0.5 : 1);
      const idleBreath = Math.sin(idlePhase * 2.4) * 0.012;
      pelvis.position.set(
        0,
        rigged.pelvisRestY +
          (1 - m) * THREE.MathUtils.lerp(idleBreath, runBounce, runBlend),
        0,
      );
      pelvis.rotation.set(
        stridePitch - 0.10 * air * runBlend * (1 - m),
        0,
        strideRoll + (p.idleBodyRoll ?? 0) * (1 - runBlend) * (1 - m),
      );
      // 胸背随髋部反向伸展，头颈吸收落脚的余振；转向、跃起和咀嚼仍由各自姿态驱动。
      spine.rotation.set(Math.sin(idlePhase * 2.4) * 0.014 * (1 - runBlend) * (1 - m) - stridePitch * 0.65, 0, 0);

      // 双节 S 形摇尾（眩晕/被抓时夹尾轻抖，平时悠闲 S 形摆尾，冲刺时高扬快摆）
      const tailDown = p.mode === 'stunned' || p.mode === 'caught';
      if (tailDown) {
        tailBase.rotation.set(0.42, Math.sin(idlePhase * 14) * 0.12, 0);
        tailTip.rotation.set(0.28, Math.sin(idlePhase * 14 - 0.8) * 0.16, 0);
      } else {
        const flick = (p.idleTailFlick ?? 0) * (1 - runBlend);
        const idleTY1 = Math.sin(idlePhase * 2.15) * 0.26;
        const idleTY2 = Math.sin(idlePhase * 2.15 - 0.95) * 0.36 + flick * 0.22;
        const runTY1 = Math.sin(runPhase * 0.65) * 0.44;
        const runTY2 = Math.sin(runPhase * 0.65 - 0.9) * 0.52;
        const idleTX1 = -0.16 + Math.sin(idlePhase * 1.45) * 0.045 - Math.abs(flick) * 0.10;
        const runTX1 = -0.24 + Math.sin(runPhase * 1.3) * 0.10;
        tailBase.rotation.set(
          THREE.MathUtils.lerp(idleTX1, runTX1, runBlend),
          THREE.MathUtils.lerp(idleTY1, runTY1, runBlend),
          0,
        );
        tailTip.rotation.set(
          -0.08 - Math.abs(flick) * 0.12 + Math.sin(runPhase * 1.3 - 0.7) * 0.07 * runBlend,
          THREE.MathUtils.lerp(idleTY2, runTY2, runBlend),
          0,
        );
      }

      if (p.mode === 'idle' && runBlend < 0.02) {
        const kL = Math.max(0, Math.min(1, p.idleKneadL ?? 0)) * (1 - m);
        const kR = Math.max(0, Math.min(1, p.idleKneadR ?? 0)) * (1 - m);
        fl.position.set(flRestPos.x, flRestPos.y + kL * 0.048, flRestPos.z);
        fl.rotation.set(-kL * 0.20, 0, 0);
        fr.position.set(frRestPos.x, frRestPos.y + kR * 0.048, frRestPos.z);
        fr.rotation.set(-kR * 0.20, 0, 0);
      }

      // 头部转向 + 吃鱼/喵叫可爱仰头咀嚼动作
      const meowNod = -mouthOpenLevel * 0.16;
      const earTilt = (p.earBack + p.earFlop) * 0.08;
      head.rotation.set(
        p.headPitch + meowNod + earTilt - stridePitch * 0.35,
        p.headYaw,
        p.headRoll - strideRoll * 0.8,
      );
    }

    // 2. 上墙变身白色闪电连续蛇身：收拢四肢/尾巴/躯干藏入蛇颈，只留零畸变圆滚滚大猫头无缝对接
    const legKeep = Math.max(0.0005, 1 - THREE.MathUtils.smoothstep(m, 0.04, 0.36));
    for (const leg of legBones) {
      leg.scale.setScalar(legKeep);
    }
    tailBase.scale.setScalar(legKeep);

    const torsoKeep = THREE.MathUtils.lerp(1, 0.24, m);
    const headVisualScale = THREE.MathUtils.lerp(1, 0.88, m);
    pelvis.scale.setScalar(torsoKeep);

    const headCompScale = headVisualScale / Math.max(0.1, torsoKeep);
    // 喵叫/吃鱼时叠加轻微可爱脸颊弹性伸缩（仅地面生效，蛇形时保持严格各向同性零畸变）
    const chewStretch = mouthOpenLevel * (1 - m);
    head.scale.set(
      headCompScale * (1 + chewStretch * 0.055),
      headCompScale * (1 - chewStretch * 0.035),
      headCompScale * (1 + chewStretch * 0.035),
    );
    // 口部道具沿用同一挂点，抵消头骨局部放大。
    mouthAnchor.scale.setScalar(1 / headCompScale);

    const headZ = THREE.MathUtils.lerp(YUZI_GLB_POSE.headRestZ, -0.92, m);
    const headX = m > 0.001 ? snakeWeaveX(p.catZ + headZ, p.weaveAmp) : 0;
    const snakeTargetZ = -0.84 - (0.88 * (prototype.earZ - (-0.295)) - 0.64 * (prototype.headPivotZ - (-0.205)));
    glbWrapper.position.set(
      headX,
      THREE.MathUtils.lerp(0, -0.14, m),
      THREE.MathUtils.lerp(0, snakeTargetZ, m),
    );
    glbWrapper.scale.setScalar(1);
  };

  // ── 7. 白色闪电变白与自发光特效（同时驱动连续蛇身毛色） ──
  const snakeBasePrimary = new THREE.Color(pal.primary);
  const snakeBaseSecondary = new THREE.Color(pal.secondary);
  const snakeBaseAccent = new THREE.Color(pal.accent);
  const snakeBaseTip = new THREE.Color(pal.snakeTip);
  const snakeState: SnakeCoatState = {
    primary: snakeBasePrimary.clone(),
    secondary: snakeBaseSecondary.clone(),
    accent: snakeBaseAccent.clone(),
    tip: snakeBaseTip.clone(),
    emissive: new THREE.Color('#000000'),
    emissiveIntensity: 0,
    hasStripes: pal.snakeHasStripes,
    hasBelly: pal.snakeHasBelly,
    darkTail: pal.snakeDarkTail,
  };
  const tmpEmissive = new THREE.Color();
  const lightningColor = new THREE.Color(getCatLightningColor(catId));

  const applyLightning = (rawLt: number): SnakeCoatState => {
    const lt = Math.max(0, Math.min(1, rawLt));
    const whiten = Math.pow(lt, 1.25);
    const emitInt =
      Math.pow(lt, 1.9) * (catId === 'fantuan' ? 0.25 : catId === 'yunduo' ? 0.55 : 1.15);
    tmpEmissive.copy(lightningColor);

    for (const entry of lightningMats) {
      entry.mat.color.copy(entry.baseColor).lerp(lightningColor, whiten * 0.65);
      if (emitInt > 0.004) {
        entry.mat.emissive.copy(entry.baseEmissive).lerp(tmpEmissive, Math.min(1, lt * 1.15));
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity + emitInt * entry.emissiveScale;
      } else {
        entry.mat.emissive.copy(entry.baseEmissive);
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
      }
    }

    snakeState.primary.copy(snakeBasePrimary).lerp(lightningColor, whiten);
    snakeState.secondary.copy(snakeBaseSecondary).lerp(lightningColor, whiten);
    snakeState.accent.copy(snakeBaseAccent).lerp(lightningColor, whiten);
    snakeState.tip.copy(snakeBaseTip).lerp(lightningColor, whiten);
    snakeState.emissive.copy(tmpEmissive);
    snakeState.emissiveIntensity = emitInt;
    return snakeState;
  };

  // 供通用 CatRig 接口兼容的占位节点
  const dummyHead = new THREE.Group();
  const dummyTail = new THREE.Group();
  const dummyLegs = {
    fl: new THREE.Group(),
    fr: new THREE.Group(),
    bl: new THREE.Group(),
    br: new THREE.Group(),
  };

  return {
    catId,
    isGlbBacked: true,
    root,
    bodyGroup,
    spineSegments: [],
    headGroup: dummyHead,
    ears: [],
    eyes: [],
    tailRoot: dummyTail,
    tailSegments: [],
    tailRestRotX: [],
    snakeBody,
    legs: dummyLegs,
    // 生产网格归一化后，四块肉垫底面顶点的中心。
    paws: new CatPawRig(bodyGroup, { fl, fr, bl, br }, {
      fl: new THREE.Vector3(-0.170093, 0, -0.349649),
      fr: new THREE.Vector3(0.175952, 0.000382, -0.346009),
      bl: new THREE.Vector3(-0.185544, 0.002387, 0.300542),
      br: new THREE.Vector3(0.171247, 0.002482, 0.304858),
    }),
    ...mouthItems,
    stunGroup,
    boostTrail,
    boostTrailMat,
    lightningGroup,
    lightningBolts,
    shadowDisc,
    pose: YUZI_GLB_POSE,
    applyLightning,
    setElectrocute: (intensity, phase, reduceFlashing) => electrocuteCoat.apply(intensity, phase, skeleton, reduceFlashing),
    updateGlbAnimation,
    setMouthOpen,
    disposeCoat: () => {
      skeleton.dispose();
      geo.dispose();
      for (const m of clonedMaterials) m.dispose();
    },
  };
}
