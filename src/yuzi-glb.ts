import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import yuziModelUrl from './assets/models/yuzi.glb?url';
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

interface CachedYuziGltf {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

interface GlbLightningMatEntry {
  mat: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
  emissiveScale: number;
}

let cachedTemplate: CachedYuziGltf | null = null;
let loadPromise: Promise<boolean> | null = null;

/**
 * 预加载 01-柚子 Blender 立体五官 GLB 模型（全生命周期只加载并缓存一次；失败自动降级程序化模型，绝不阻塞启动）。
 */
export function preloadYuziGlb(maxAnisotropy = 4): Promise<boolean> {
  if (cachedTemplate) return Promise.resolve(true);
  if (loadPromise) return loadPromise;

  const loader = new GLTFLoader();
  loadPromise = loader
    .loadAsync(yuziModelUrl)
    .then((gltf: GLTF) => {
      const aniso = Math.max(1, Math.min(8, maxAnisotropy));
      gltf.scene.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            if (m.map) m.map.anisotropy = aniso;
            if (m.roughnessMap) m.roughnessMap.anisotropy = aniso;
          }
        }
      });
      cachedTemplate = {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
      };
      return true;
    })
    .catch((err) => {
      console.warn('[YuziGLB] 加载主角橘猫 GLB 失败，自动回退程序化模型：', err);
      loadPromise = null;
      return false;
    });

  return loadPromise;
}

export function isYuziGlbReady(): boolean {
  return cachedTemplate !== null;
}

const YUZI_GLB_POSE: CatPoseMetrics = {
  spineRestZ: [0.04],
  spineRestY: [0.49],
  headRestY: 0.86,
  headRestZ: -0.44,
  tailRestY: 0.56,
  tailRestZ: 0.45,
  legY: 0.34,
  frontLegZ: -0.28,
  backLegZ: 0.36,
  legX: 0.175,
  stunOffsetY: 0.58,
};

/**
 * 基于缓存的 `01-柚子-立体五官/柚子.glb` 克隆一个独立的 `CatRig` 实例：
 * - 完整保留立体五官、毛发 PBR 贴图、琥珀虹膜、角膜清漆高光与四爪粉肉垫；
 * - 驱动内置 `Idle` / `Trot` / `TailDown` 骨骼动画，并叠加世界空间抬头/回眸/吃鱼点头/耳朵后压；
 * - 嘴叼鲜鱼直接挂在内置 `MouthSocket` 骨骼上，随奔跑与啃鱼精准联动；
 * - 上白墙防盗网时各向同性收拢躯干与四肢/尾巴，保留真实立体猫头无缝衔接连续蛇身与「白色闪电」特效。
 */
export function createYuziGlbCatRig(mats: MaterialLibrary): CatRig | null {
  if (!cachedTemplate) return null;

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
  shadowDisc.position.set(0, 0.025, 0.04);
  root.add(shadowDisc);

  // ── 2. 上墙防盗网连续蛇身（与程序化橘猫共用同款虎斑蛇身与变白通道） ──
  const snakeBody = new SnakeBody(geo);
  bodyGroup.add(snakeBody.mesh);

  // ── 3. 独立克隆 GLB 骨骼场景与实例材质 ──
  const clonedScene = SkeletonUtils.clone(cachedTemplate.scene) as THREE.Group;
  const glbWrapper = new THREE.Group();
  glbWrapper.add(clonedScene);
  bodyGroup.add(glbWrapper);

  clonedScene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    // 骨骼网格动画与蛇形缩放时避免静姿包围球误裁切
    obj.frustumCulled = false;

    const name = obj.name || '';
    const isCoat = name.includes('Coat');
    const isCornea = name.includes('EyeCornea');
    const isLid = name.includes('LidUpper') || name.includes('LidLower');
    const isCatchlight = name.includes('Catchlight');
    const isPupil = name.includes('EyePupil');
    const isIris = name.includes('EyeIris');
    const isGlobe = name.includes('EyeGlobe');
    const isWhisker = name.includes('Whisker');

    obj.castShadow = isCoat;
    obj.receiveShadow = !isCornea && !isLid && !isCatchlight && !isWhisker;

    if (isCornea) obj.renderOrder = 2;
    else if (isLid) obj.renderOrder = 3;
    else if (isCatchlight) obj.renderOrder = 4;

    const cloneMat = (src: THREE.Material): THREE.Material => {
      const m = src.clone();
      clonedMaterials.push(m);
      if (isCornea || isLid) {
        m.depthWrite = false;
      }
      if (m instanceof THREE.MeshStandardMaterial) {
        // 瞳孔、角膜、高光点与眼珠虹膜保持原汁原味不漂白；毛发、眼睑、鼻嘴胡须随白色闪电充能泛电光白
        if (!isCornea && !isCatchlight && !isPupil && !isIris && !isGlobe) {
          lightningMats.push({
            mat: m,
            baseColor: m.color.clone(),
            baseEmissive: m.emissive.clone(),
            baseEmissiveIntensity: m.emissiveIntensity,
            emissiveScale: isCoat || isLid ? 1.0 : 0.65,
          });
        }
      }
      return m;
    };

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(cloneMat);
    } else if (obj.material) {
      obj.material = cloneMat(obj.material);
    }
  });

  // ── 4. 关键骨骼节点查找（同时兼容原始点号名与 Three.js GLTFLoader 去点号规范化名） ──
  const findBone = (name: string): THREE.Object3D | null =>
    clonedScene.getObjectByName(name) ??
    clonedScene.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) ??
    null;
  const pelvisBone = findBone('Pelvis');
  const headBone = findBone('Head');
  const earLBone = findBone('Ear.L');
  const earRBone = findBone('Ear.R');
  const mouthSocketBone = findBone('MouthSocket');
  const legRootBones = [
    findBone('ForeUpper.L'),
    findBone('ForeUpper.R'),
    findBone('HindUpper.L'),
    findBone('HindUpper.R'),
  ].filter((b): b is THREE.Object3D => b !== null);
  const tailRootBone = findBone('Tail1');
  const pelvisRestPos = pelvisBone ? pelvisBone.position.clone() : new THREE.Vector3();

  // ── 5. 嘴叼金色大鱼直接挂在内置 MouthSocket 骨骼上 ──
  const mouthAnchor = new THREE.Group();
  if (mouthSocketBone) {
    // MouthSocket 绑定朝向：本地 +Y 朝世界 -Z，本地 +Z 朝世界 +Y；绕 X 旋 +90° 对齐世界 (+X,+Y,+Z)
    mouthAnchor.rotation.x = Math.PI / 2;
    mouthSocketBone.add(mouthAnchor);
  } else {
    mouthAnchor.position.set(0, 0.74, -0.72);
    glbWrapper.add(mouthAnchor);
  }

  const mouthFish = createFishMesh(mats, geo, true);
  mouthFish.scale.setScalar(1.26);
  mouthFish.rotation.y = Math.PI / 2;
  mouthFish.position.set(0, -0.02, -0.05);
  mouthFish.visible = false;
  enableShadows(mouthFish, true, true);
  mouthAnchor.add(mouthFish);

  // ── 6. 眩晕金星环、闪电光轨尾迹与 3D 锯齿电弧 ──
  const stunGroup = new THREE.Group();
  stunGroup.position.set(0, YUZI_GLB_POSE.headRestY + YUZI_GLB_POSE.stunOffsetY, YUZI_GLB_POSE.headRestZ + 0.04);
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

  // ── 7. 内置骨骼动画混合器（Idle / Trot / TailDown） ──
  const mixer = new THREE.AnimationMixer(clonedScene);
  const clipByName = (name: string): THREE.AnimationClip | undefined =>
    cachedTemplate?.animations.find((c) => c.name === name);

  const idleClip = clipByName('Idle') ?? cachedTemplate.animations[0];
  const trotClip = clipByName('Trot') ?? idleClip;
  const tailDownClip = clipByName('TailDown') ?? idleClip;

  const idleAction = idleClip ? mixer.clipAction(idleClip) : null;
  const trotAction = trotClip ? mixer.clipAction(trotClip) : null;
  const tailDownAction = tailDownClip ? mixer.clipAction(tailDownClip) : null;

  let wIdle = 1;
  let wTrot = 0;
  let wTailDown = 0;

  if (idleAction) {
    idleAction.setEffectiveWeight(1);
    idleAction.play();
  }
  if (trotAction && trotAction !== idleAction) {
    trotAction.setEffectiveWeight(0);
    trotAction.play();
  }
  if (tailDownAction && tailDownAction !== idleAction && tailDownAction !== trotAction) {
    tailDownAction.setEffectiveWeight(0);
    tailDownAction.play();
  }
  mixer.update(0);

  // 预分配四元数/欧拉缓存（零每帧 GC）
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpWorldDeltaQ = new THREE.Quaternion();
  const tmpRelQ = new THREE.Quaternion();
  const tmpInvRelQ = new THREE.Quaternion();
  const tmpLocalDeltaQ = new THREE.Quaternion();

  // 记录叠加前骨骼本地四元数，确保每帧 mixer.update 前干净复原，绝不跨帧累积漂移
  const savedHeadQ = headBone ? headBone.quaternion.clone() : new THREE.Quaternion();
  const savedEarLQ = earLBone ? earLBone.quaternion.clone() : new THREE.Quaternion();
  const savedEarRQ = earRBone ? earRBone.quaternion.clone() : new THREE.Quaternion();
  let hasSavedDeltas = false;

  /**
   * 仅通过父链纯单位四元数乘积计算骨骼相对角色模型根的朝向（完全不受 bodyGroup 非均匀挤压缩放影响），
   * 再安全叠加模型空间偏航/俯仰/翻滚并强制归一化，杜绝四元数模长漂移。
   */
  const applyModelSpaceDeltaRotation = (
    bone: THREE.Object3D | null,
    pitch: number,
    yaw: number,
    roll: number,
  ): void => {
    if (!bone || (Math.abs(pitch) < 1e-4 && Math.abs(yaw) < 1e-4 && Math.abs(roll) < 1e-4)) return;
    tmpEuler.set(pitch, yaw, roll, 'YXZ');
    tmpWorldDeltaQ.setFromEuler(tmpEuler).normalize();

    tmpRelQ.identity();
    let cur: THREE.Object3D | null = bone;
    while (cur && cur !== clonedScene) {
      tmpRelQ.premultiply(cur.quaternion);
      cur = cur.parent;
    }
    tmpRelQ.normalize();
    tmpInvRelQ.copy(tmpRelQ).invert();

    // Q_local' = normalize(Q_local * (Q_rel^-1 * Delta_model * Q_rel))
    tmpLocalDeltaQ.copy(tmpInvRelQ).multiply(tmpWorldDeltaQ).multiply(tmpRelQ).normalize();
    bone.quaternion.multiply(tmpLocalDeltaQ).normalize();
  };

  const updateGlbAnimation = (p: GlbCatAnimParams): void => {
    const dt = Math.min(0.05, Math.max(0, p.dt));
    const m = Math.max(0, Math.min(1, p.snakeMorph));

    // 0. 复原上一帧叠加的局部旋转（防止无轨道或常值轨道骨骼跨帧累积）
    if (hasSavedDeltas) {
      if (headBone) headBone.quaternion.copy(savedHeadQ);
      if (earLBone) earLBone.quaternion.copy(savedEarLQ);
      if (earRBone) earRBone.quaternion.copy(savedEarRQ);
      hasSavedDeltas = false;
    }

    // 1. 平滑切换内置骨骼动画权重
    if (p.mode === 'inspect') {
      wIdle = 1;
      wTrot = 0;
      wTailDown = 0;
      if (idleAction) {
        idleAction.time = 0;
        idleAction.timeScale = 0;
        idleAction.setEffectiveWeight(1);
      }
      if (trotAction && trotAction !== idleAction) trotAction.setEffectiveWeight(0);
      if (tailDownAction && tailDownAction !== idleAction) tailDownAction.setEffectiveWeight(0);
      mixer.update(0);
    } else {
      const targetTailDown = p.mode === 'stunned' || p.mode === 'caught' ? 1 : 0;
      // 蛇形高速穿网时让骨骼切回平稳 Idle，避免腿部挥舞干扰颈部衔接
      const targetTrot = p.mode === 'run' && m < 0.35 ? 1 : 0;
      const targetIdle = targetTailDown === 0 && targetTrot === 0 ? 1 : 0;
      const blendRate = Math.min(1, dt * 11);

      wIdle = THREE.MathUtils.lerp(wIdle, targetIdle, blendRate);
      wTrot = THREE.MathUtils.lerp(wTrot, targetTrot, blendRate);
      wTailDown = THREE.MathUtils.lerp(wTailDown, targetTailDown, blendRate);
      const sum = wIdle + wTrot + wTailDown || 1;

      if (idleAction) {
        idleAction.timeScale = p.reducedMotion ? 0 : 1.0;
        idleAction.setEffectiveWeight(wIdle / sum);
      }
      if (trotAction && trotAction !== idleAction) {
        const runScale = p.airborne ? 0.55 : Math.max(0.9, Math.min(2.55, 0.85 + p.speed * 0.085));
        trotAction.timeScale = p.reducedMotion ? 0 : runScale;
        trotAction.setEffectiveWeight(wTrot / sum);
      }
      if (tailDownAction && tailDownAction !== idleAction) {
        tailDownAction.timeScale = p.reducedMotion ? 0 : 1.0;
        tailDownAction.setEffectiveWeight(wTailDown / sum);
      }
      mixer.update(dt);
    }

    // 2. 上墙蛇形过渡（m ∈ [0, 1]）：各向同性彻底收拢四肢/尾巴/躯干隐藏进蛇身，保留零畸变立体猫头精准对接蛇颈前端
    const legKeep = Math.max(0.0005, 1 - THREE.MathUtils.smoothstep(m, 0.04, 0.36));
    for (const leg of legRootBones) {
      leg.scale.setScalar(legKeep);
    }
    if (tailRootBone) {
      tailRootBone.scale.setScalar(legKeep);
    }

    const torsoKeep = THREE.MathUtils.lerp(1, 0.28, m);
    const headVisualScale = THREE.MathUtils.lerp(1, 0.88, m);
    if (pelvisBone) {
      pelvisBone.scale.setScalar(torsoKeep);
      pelvisBone.position.y = pelvisRestPos.y + THREE.MathUtils.lerp(0, 0.14, m);
    }
    if (headBone) {
      // 各向同性反向补偿缩放，保证头部、眼球、胡须与牙尖绝对零剪切畸变
      const headCompScale = headVisualScale / Math.max(0.1, torsoKeep);
      headBone.scale.setScalar(headCompScale);
      // 反向补偿 MouthSocket 上的鱼，保证嘴叼大鱼维持自然尺寸
      mouthAnchor.scale.setScalar(1 / headCompScale);
    }

    const headZ = THREE.MathUtils.lerp(YUZI_GLB_POSE.headRestZ, -0.92, m);
    const headX = m > 0.001 ? snakeWeaveX(p.catZ + headZ, p.weaveAmp) : 0;
    glbWrapper.position.set(
      headX,
      THREE.MathUtils.lerp(0, -0.24, m),
      THREE.MathUtils.lerp(0, -1.12, m),
    );
    glbWrapper.scale.setScalar(1);

    // 3. 在骨骼动画之上叠加实时头部回眸/吃鱼点头/转弯歪头与双耳后压动态（先存原始四元数供下帧复原）
    if (p.mode !== 'inspect') {
      if (headBone) savedHeadQ.copy(headBone.quaternion.normalize());
      if (earLBone) savedEarLQ.copy(earLBone.quaternion.normalize());
      if (earRBone) savedEarRQ.copy(earRBone.quaternion.normalize());
      hasSavedDeltas = true;

      applyModelSpaceDeltaRotation(headBone, p.headPitch, p.headYaw, p.headRoll);
      const earPitch = p.earBack + p.earFlop;
      if (Math.abs(earPitch) > 1e-3) {
        applyModelSpaceDeltaRotation(earLBone, earPitch, 0, -p.earBack * 0.25);
        applyModelSpaceDeltaRotation(earRBone, earPitch, 0, p.earBack * 0.25);
      }
    }
  };

  // ── 8. 白色闪电变白与自发光特效（同时驱动连续蛇身颜色） ──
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
      entry.mat.color.copy(entry.baseColor).lerp(WHITE_COLOR, whiten * 0.22);
      if (emitInt > 0.004) {
        entry.mat.emissive.copy(entry.baseEmissive).lerp(tmpEmissive, Math.min(1, lt * 1.15));
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity + emitInt * entry.emissiveScale;
      } else {
        entry.mat.emissive.copy(entry.baseEmissive);
        entry.mat.emissiveIntensity = entry.baseEmissiveIntensity;
      }
    }

    snakeState.primary.copy(snakeBasePrimary).lerp(WHITE_COLOR, whiten);
    snakeState.secondary.copy(snakeBaseSecondary).lerp(LIGHTNING_GLOW_BLUE, whiten * 0.65).lerp(WHITE_COLOR, whiten * 0.55);
    snakeState.accent.copy(snakeBaseAccent).lerp(WHITE_COLOR, whiten);
    snakeState.tip.copy(snakeBaseTip).lerp(WHITE_COLOR, whiten);
    snakeState.emissive.copy(tmpEmissive);
    snakeState.emissiveIntensity = emitInt;
    return snakeState;
  };

  // 供旧接口兼容的空占位节点（确保通用逻辑无需判空即可安全访问）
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
    disposeCoat: () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(clonedScene);
      geo.dispose();
      for (const m of clonedMaterials) m.dispose();
    },
  };
}
