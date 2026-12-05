import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import yuziModelUrl from './assets/models/cat-orange-new.glb?url';
import {
  createQuadrupedCatAutoRigPrototype,
  instantiateQuadrupedCatAutoRig,
  type QuadrupedCatAutoRigPrototype,
} from './auto-rig';
import { getCatDefinition } from './cats';
import {
  GeometryTracker,
  SnakeBody,
  createContactShadowMesh,
  createFishMesh,
  createLightningBoltMesh,
  enableShadows,
  snakeWeaveX,
  type CatPoseMetrics,
  type CatRig,
  type GlbCatAnimParams,
  type MaterialLibrary,
  type SnakeCoatState,
} from './geometry';

const LIGHTNING_WARM_GLOW = new THREE.Color('#fff4d6');
const LIGHTNING_GLOW_BLUE = new THREE.Color('#d2f4ff');
const LIGHTNING_EMISSIVE_WHITE = new THREE.Color('#ffffff');
const WHITE_COLOR = new THREE.Color('#ffffff');

interface GlbLightningMatEntry {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  emissiveScale: number;
}

let cachedPrototype: QuadrupedCatAutoRigPrototype | null = null;
let loadPromise: Promise<boolean> | null = null;

/**
 * 预加载高保真胖橘猫 GLB 并完成一次性 9 骨 GPU 自动蒙皮烘焙
 * （全生命周期只解码缓存一次；加载失败则优雅回退程序化橘猫，绝不阻塞启动）。
 */
export function preloadYuziGlb(maxAnisotropy = 4): Promise<boolean> {
  if (cachedPrototype) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  loader.setDRACOLoader(draco);

  loadPromise = loader
    .loadAsync(yuziModelUrl)
    .then((gltf: GLTF) => {
      cachedPrototype = createQuadrupedCatAutoRigPrototype(gltf.scene, maxAnisotropy);
      draco.dispose();
      return true;
    })
    .catch((err) => {
      console.warn('[YuziGLB] 加载新胖橘猫 GLB 失败，自动回退程序化模型：', err);
      draco.dispose();
      loadPromise = null;
      return false;
    });

  return loadPromise;
}

export function isYuziGlbReady(): boolean {
  return cachedPrototype !== null;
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
 * - 嘴叼鲜鱼直接挂在 `Head` 骨骼嘴角位置精准随动；
 * - 上白墙防盗网时各向同性收拢躯干/四肢/尾巴，保留圆滚滚大猫头无缝衔接白色闪电连续蛇身。
 */
export function createYuziGlbCatRig(mats: MaterialLibrary): CatRig | null {
  if (!cachedPrototype) return null;

  const def = getCatDefinition('yuzi');
  const pal = def.palette;
  const geo = new GeometryTracker();
  const clonedMaterials: THREE.Material[] = [];
  const lightningMats: GlbLightningMatEntry[] = [];

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // ── 1. 柔焦脚底接触阴影 ──
  const shadowDisc = createContactShadowMesh(mats, geo, 1.38, 1.72);
  shadowDisc.position.set(0, 0.025, 0.02);
  root.add(shadowDisc);

  // ── 2. 上墙防盗网连续蛇身（与虎斑/白色闪电充能无缝联动） ──
  const snakeBody = new SnakeBody(geo);
  bodyGroup.add(snakeBody.mesh);

  // ── 3. 实例化 9 骨 GPU 蒙皮胖橘猫 ──
  const rigged = instantiateQuadrupedCatAutoRig(cachedPrototype, true);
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

  // ── 4. 嘴叼金色/蓝色鲜鱼直接挂在 Head 骨骼嘴角正前方 ──
  const mouthAnchor = new THREE.Group();
  mouthAnchor.position.copy(rigged.mouthLocal);
  head.add(mouthAnchor);

  const mouthFish = createFishMesh(mats, geo, true);
  mouthFish.scale.setScalar(1.22);
  mouthFish.rotation.y = Math.PI / 2;
  mouthFish.position.set(0, -0.02, -0.04);
  mouthFish.visible = false;
  enableShadows(mouthFish, true, true);
  mouthAnchor.add(mouthFish);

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
  const boltTemplates: Array<Array<[number, number, number]>> = [
    [
      [-0.24, 0.62, -0.52],
      [-0.52, 0.78, 0.05],
      [-0.28, 0.56, 0.62],
      [-0.56, 0.74, 1.35],
      [-0.22, 0.48, 2.08],
    ],
    [
      [0.24, 0.62, -0.48],
      [0.54, 0.82, 0.12],
      [0.26, 0.58, 0.72],
      [0.58, 0.76, 1.44],
      [0.24, 0.5, 2.15],
    ],
    [
      [0, 0.88, -0.42],
      [-0.22, 1.04, 0.18],
      [0.24, 0.92, 0.82],
      [-0.18, 0.98, 1.48],
      [0.12, 0.74, 2.18],
    ],
    [
      [-0.3, 0.46, -0.18],
      [0.28, 0.56, 0.42],
      [-0.26, 0.46, 1.08],
      [0.32, 0.54, 1.78],
    ],
  ];
  const lightningBolts: THREE.Group[] = [];
  for (const pts of boltTemplates) {
    const bolt = createLightningBoltMesh(mats, geo, pts, 0.024);
    lightningGroup.add(bolt);
    lightningBolts.push(bolt);
  }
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
      const runRate = p.airborne
        ? 4.2
        : Math.max(8.5, Math.min(22, 7.6 + p.speed * 0.62));
      runPhase += dt * runRate * animScale;

      const targetRun = p.mode === 'run' && m < 0.35 ? 1 : 0;
      runBlend = THREE.MathUtils.lerp(runBlend, targetRun, Math.min(1, dt * 12));

      // 四肢奔跑迈步（前脚略错峰、前后反相模拟欢快猫咪小跑；起跳时前伸后蹬）
      const strideFL = p.airborne ? 0.44 : Math.sin(runPhase) * 0.62;
      const strideFR = p.airborne ? 0.34 : Math.sin(runPhase + 0.85) * 0.62;
      const strideBL = p.airborne ? -0.48 : Math.sin(runPhase + Math.PI) * 0.60;
      const strideBR = p.airborne ? -0.38 : Math.sin(runPhase + Math.PI + 0.85) * 0.60;

      fl.rotation.x = strideFL * runBlend;
      fr.rotation.x = strideFR * runBlend;
      bl.rotation.x = strideBL * runBlend;
      br.rotation.x = strideBR * runBlend;

      // 躯干呼吸起伏与奔跑拱背弹性
      const runBounce = p.airborne ? 0.03 : Math.abs(Math.sin(runPhase)) * 0.055;
      const idleBreath = Math.sin(idlePhase * 3.1) * 0.015;
      pelvis.position.set(
        0,
        rigged.pelvisRestY +
          (1 - m) * THREE.MathUtils.lerp(idleBreath, runBounce, runBlend),
        0,
      );
      pelvis.rotation.set(
        THREE.MathUtils.lerp(0, p.airborne ? -0.10 : Math.cos(runPhase) * 0.06, runBlend) * (1 - m),
        0,
        THREE.MathUtils.lerp(0, Math.sin(runPhase) * 0.04, runBlend) * (1 - m),
      );
      spine.rotation.set(
        THREE.MathUtils.lerp(Math.sin(idlePhase * 3.1) * 0.025, Math.cos(runPhase) * 0.09, runBlend) * (1 - m),
        0,
        0,
      );

      // 双节 S 形摇尾（眩晕/被抓时夹尾轻抖，平时悠闲 S 形摆尾，冲刺时高扬快摆）
      const tailDown = p.mode === 'stunned' || p.mode === 'caught';
      if (tailDown) {
        tailBase.rotation.set(0.42, Math.sin(idlePhase * 14) * 0.12, 0);
        tailTip.rotation.set(0.28, Math.sin(idlePhase * 14 - 0.8) * 0.16, 0);
      } else {
        const idleTY1 = Math.sin(idlePhase * 2.8) * 0.34;
        const idleTY2 = Math.sin(idlePhase * 2.8 - 0.85) * 0.42;
        const runTY1 = Math.sin(runPhase * 0.65) * 0.44;
        const runTY2 = Math.sin(runPhase * 0.65 - 0.9) * 0.52;
        const idleTX1 = -0.18 + Math.sin(idlePhase * 1.9) * 0.06;
        const runTX1 = -0.24 + Math.sin(runPhase * 1.3) * 0.10;
        tailBase.rotation.set(
          THREE.MathUtils.lerp(idleTX1, runTX1, runBlend),
          THREE.MathUtils.lerp(idleTY1, runTY1, runBlend),
          0,
        );
        tailTip.rotation.set(
          -0.08 + Math.sin(runPhase * 1.3 - 0.7) * 0.07 * runBlend,
          THREE.MathUtils.lerp(idleTY2, runTY2, runBlend),
          0,
        );
      }

      // 头部转向 + 吃鱼/喵叫可爱仰头咀嚼动作
      const meowNod = -mouthOpenLevel * 0.16;
      const earTilt = (p.earBack + p.earFlop) * 0.08;
      head.rotation.set(
        p.headPitch + meowNod + earTilt,
        p.headYaw,
        p.headRoll,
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
    // 反向补偿嘴叼鲜鱼的缩放，确保金鱼/蓝鱼保持饱满自然尺寸
    mouthAnchor.scale.setScalar(1 / headCompScale);

    const headZ = THREE.MathUtils.lerp(YUZI_GLB_POSE.headRestZ, -0.92, m);
    const headX = m > 0.001 ? snakeWeaveX(p.catZ + headZ, p.weaveAmp) : 0;
    glbWrapper.position.set(
      headX,
      THREE.MathUtils.lerp(0, -0.14, m),
      THREE.MathUtils.lerp(0, -0.84, m),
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

  const applyLightning = (rawLt: number): SnakeCoatState => {
    const lt = Math.max(0, Math.min(1, rawLt));
    const whiten = Math.pow(lt, 1.25);
    const emitInt = Math.pow(lt, 1.9) * 1.15;
    if (lt < 0.5) {
      tmpEmissive.copy(LIGHTNING_WARM_GLOW).lerp(LIGHTNING_GLOW_BLUE, lt / 0.5);
    } else {
      tmpEmissive.copy(LIGHTNING_GLOW_BLUE).lerp(LIGHTNING_EMISSIVE_WHITE, (lt - 0.5) / 0.5);
    }

    for (const entry of lightningMats) {
      entry.mat.color.copy(entry.baseColor).lerp(WHITE_COLOR, whiten * 0.35);
      if (emitInt > 0.004) {
        entry.mat.emissive.copy(entry.baseEmissive).lerp(tmpEmissive, Math.min(1, lt * 1.15));
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity + emitInt * entry.emissiveScale;
      } else {
        entry.mat.emissive.copy(entry.baseEmissive);
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
      }
    }

    snakeState.primary.copy(snakeBasePrimary).lerp(WHITE_COLOR, whiten);
    snakeState.secondary
      .copy(snakeBaseSecondary)
      .lerp(LIGHTNING_GLOW_BLUE, whiten * 0.65)
      .lerp(WHITE_COLOR, whiten * 0.55);
    snakeState.accent.copy(snakeBaseAccent).lerp(WHITE_COLOR, whiten);
    snakeState.tip.copy(snakeBaseTip).lerp(WHITE_COLOR, whiten);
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
    catId: 'yuzi',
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
    mouthFish,
    stunGroup,
    boostTrail,
    boostTrailMat,
    lightningGroup,
    lightningBolts,
    shadowDisc,
    pose: YUZI_GLB_POSE,
    applyLightning,
    updateGlbAnimation,
    setMouthOpen,
    disposeCoat: () => {
      geo.dispose();
      for (const m of clonedMaterials) m.dispose();
    },
  };
}
