import * as THREE from 'three';

/** 全局夜间街灯近距暖光强度（由游戏时钟与过场特写动态驱动，共享同一 Uniform 与着色器缓存） */
export const NIGHT_RIM_UNIFORM = { value: 0 };

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export interface BakedMeshPart {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

export interface BakeSceneOptions {
  targetHeight: number;
  rotateY?: number;
  zOffset?: number;
  maxAnisotropy?: number;
  roughnessFloor?: number;
  metalnessCap?: number;
}

export interface BakedSceneResult {
  parts: BakedMeshPart[];
  box: THREE.Box3;
  size: THREE.Vector3;
  scale: number;
}

/**
 * 将静态 GLB 场景的所有子网格一次性烘焙到统一的 1:1 游戏米制角色空间：
 * - 脚底精准贴地 y = 0、水平居中 (x = 0, z = zOffset)、支持绕 Y 轴对齐朝向；
 * - 烘焙后 SkinnedMesh 与根骨骼均位于单位变换空间，彻底消除父级缩放矩阵导致的蒙皮/挂件畸变。
 */
export function bakeSceneToNormalizedParts(
  sceneRoot: THREE.Object3D,
  options: BakeSceneOptions,
): BakedSceneResult {
  sceneRoot.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(sceneRoot);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const scale = rawSize.y > 1e-4 ? options.targetHeight / rawSize.y : 1;
  const rotY = options.rotateY ?? 0;
  const zOffset = options.zOffset ?? 0;

  // normMat = T(0, 0, zOffset) * S(scale) * Ry(rotY) * T(-cx, -minY, -cz)
  const mTranslateToOrigin = new THREE.Matrix4().makeTranslation(
    -rawCenter.x,
    -rawBox.min.y,
    -rawCenter.z,
  );
  const mRotate = new THREE.Matrix4().makeRotationY(rotY);
  const mScale = new THREE.Matrix4().makeScale(scale, scale, scale);
  const mOffset = new THREE.Matrix4().makeTranslation(0, 0, zOffset);

  const normMat = new THREE.Matrix4()
    .multiply(mOffset)
    .multiply(mScale)
    .multiply(mRotate)
    .multiply(mTranslateToOrigin);

  const aniso = Math.max(1, Math.min(options.maxAnisotropy ?? 4, 4));
  const roughnessFloor = options.roughnessFloor ?? 0.8;
  const metalnessCap = options.metalnessCap ?? 0.15;

  const parts: BakedMeshPart[] = [];
  const bakedBox = new THREE.Box3();
  const fullMat = new THREE.Matrix4();

  sceneRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.geometry) return;
    const geom = obj.geometry.clone();
    fullMat.copy(normMat).multiply(obj.matrixWorld);
    geom.applyMatrix4(fullMat);
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    if (geom.boundingBox) {
      bakedBox.union(geom.boundingBox);
    }

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (mat.map) {
        mat.map.colorSpace = THREE.SRGBColorSpace;
        mat.map.anisotropy = aniso;
      }
      if (mat.normalMap) mat.normalMap.anisotropy = aniso;
      if (mat.roughnessMap) mat.roughnessMap.anisotropy = aniso;
      mat.roughness = Math.max(mat.roughness, roughnessFloor);
      mat.metalness = Math.min(mat.metalness, metalnessCap);
      if (!mat.userData?.hasCustomShader && !mat.userData?.nightRimAttached) {
        mat.userData.nightRimAttached = true;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uNightRim = NIGHT_RIM_UNIFORM;
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vFishyWorldPos;')
            .replace(
              '#include <project_vertex>',
              [
                'vec4 fishyWp = vec4(transformed, 1.0);',
                '#ifdef USE_INSTANCING',
                '  fishyWp = instanceMatrix * fishyWp;',
                '#endif',
                'vFishyWorldPos = (modelMatrix * fishyWp).xyz;',
                '#include <project_vertex>',
              ].join('\n'),
            );
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uNightRim;\nvarying vec3 vFishyWorldPos;')
            .replace(
              '#include <opaque_fragment>',
              [
                'if (uNightRim > 0.001) {',
                '  float nearLampZ = floor((vFishyWorldPos.z - 6.8) / 14.4 + 0.5) * 14.4 + 6.8;',
                '  vec3 nearLampPos = vec3((vFishyWorldPos.x >= 0.0 ? 1.0 : -1.0) * 5.42, 3.51, nearLampZ);',
                '  float lampAtt = pow(clamp(1.0 - length(nearLampPos - vFishyWorldPos) / 6.2, 0.0, 1.0), 2.0);',
                '  float nightStrength = clamp(uNightRim, 0.0, 1.0);',
                '  float backLift = (0.115 + 0.055 * clamp(normal.y * 0.5 + 0.5, 0.0, 1.0)) * nightStrength;',
                '  outgoingLight += vec3(1.0, 0.80, 0.50) * (lampAtt * 0.25 * nightStrength + backLift);',
                '}',
                '#include <opaque_fragment>',
              ].join('\n'),
            );
        };
        mat.customProgramCacheKey = () => 'fishy-night-lamp-v5';
      }
      mat.needsUpdate = true;
    }

    parts.push({
      name: obj.name || 'Part',
      geometry: geom,
      material: obj.material,
    });
  });

  const size = new THREE.Vector3();
  bakedBox.getSize(size);
  return { parts, box: bakedBox, size, scale };
}

/**
 * 将 N 根骨骼的权重数组压缩取前 4 大非零项并归一化写入 `skinIndex` / `skinWeight` 缓冲。
 */
function writeTop4SkinWeights(
  outIndices: Uint16Array,
  outWeights: Float32Array,
  vertexIndex: number,
  weights: readonly number[],
): void {
  let i0 = 0;
  let i1 = 0;
  let i2 = 0;
  let i3 = 0;
  let w0 = 0;
  let w1 = 0;
  let w2 = 0;
  let w3 = 0;

  for (let b = 0; b < weights.length; b++) {
    const w = weights[b];
    if (w <= 1e-5) continue;
    if (w > w0) {
      w3 = w2;
      i3 = i2;
      w2 = w1;
      i2 = i1;
      w1 = w0;
      i1 = i0;
      w0 = w;
      i0 = b;
    } else if (w > w1) {
      w3 = w2;
      i3 = i2;
      w2 = w1;
      i2 = i1;
      w1 = w;
      i1 = b;
    } else if (w > w2) {
      w3 = w2;
      i3 = i2;
      w2 = w;
      i2 = b;
    } else if (w > w3) {
      w3 = w;
      i3 = b;
    }
  }

  const sum = w0 + w1 + w2 + w3;
  const base = vertexIndex * 4;
  if (sum <= 1e-6) {
    outIndices[base] = 0;
    outIndices[base + 1] = 0;
    outIndices[base + 2] = 0;
    outIndices[base + 3] = 0;
    outWeights[base] = 1;
    outWeights[base + 1] = 0;
    outWeights[base + 2] = 0;
    outWeights[base + 3] = 0;
    return;
  }

  const inv = 1 / sum;
  outIndices[base] = i0;
  outIndices[base + 1] = i1;
  outIndices[base + 2] = i2;
  outIndices[base + 3] = i3;
  outWeights[base] = w0 * inv;
  outWeights[base + 1] = w1 * inv;
  outWeights[base + 2] = w2 * inv;
  outWeights[base + 3] = w3 * inv;
}

// ═════════════════════════════════════════════════════════════════════════════
//  一、人形商贩 7 骨 GPU 硬件蒙皮绑定（共享几何体，多实例零显存膨胀）
// ═════════════════════════════════════════════════════════════════════════════

export interface HumanoidAutoRigConfig {
  /** 游戏内统一站立高度（米） */
  targetHeight: number;
  /** 肩关节 X 偏置（归一化空间正值，左右对称） */
  shoulderX: number;
  /** 肩关节 Y 高度（米） */
  shoulderY: number;
  /** 肩关节 Z 微调（米） */
  shoulderZ: number;
  /** 腋下分界线在手掌高度 (ny=0.32) 的 |x| 坐标（精准落在腋下空白通道内） */
  armSplitBotX: number;
  /** 腋下分界线在肩峰高度 (ny=0.68) 的 |x| 坐标 */
  armSplitTopX: number;
  /** 腋下过渡带半宽（米） */
  armFeather: number;
  /** 颈部过渡起止归一化高度 ny */
  neckY0: number;
  neckY1: number;
  /** 髋关节腿部 X 偏置（归一化空间正值） */
  legX: number;
  /** 腿部枢轴 Y 高度（米） */
  legPivotY: number;
  /** 双腿权重淡出区间 ny（小腿以下 100% 独立迈步，向上平滑融入骨盆防围裙拉裂） */
  legFadeY0: number;
  legFadeY1: number;
  /** 右手掌握持点（归一化世界坐标，用于直接挂在 rightArm 骨骼上） */
  rightHandWorld: readonly [number, number, number];
}

export interface HumanoidBoneSet {
  pelvis: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  leftArm: THREE.Bone;
  rightArm: THREE.Bone;
  leftLeg: THREE.Bone;
  rightLeg: THREE.Bone;
  /** 肘部以下小臂+手掌（挂在大臂骨下，默认零旋转 = 直臂） */
  leftForearm: THREE.Bone;
  rightForearm: THREE.Bone;
  /** 肘弯体积保持过渡骨（与小臂并列挂在大臂下，大角度屈肘时取半角并微外推防 LBS 塌陷） */
  leftElbow: THREE.Bone;
  rightElbow: THREE.Bone;
  /** 膝关节小腿骨骼（挂在大腿下，用于奔跑与巡街自然屈膝步态） */
  leftShin: THREE.Bone;
  rightShin: THREE.Bone;
}

export interface HumanoidAutoRigPrototype {
  parts: BakedMeshPart[];
  height: number;
  hipY: number;
  spineY: number;
  neckY: number;
  config: HumanoidAutoRigConfig;
  /** 自动实测的归一化空间真实右手掌心坐标 */
  rightHandWorld: THREE.Vector3;
  /** 右手掌相对 rightArm 骨骼原点的本地偏移（米） */
  rightHandLocal: THREE.Vector3;
  /** 右肘相对 rightArm 骨骼原点的本地偏移（米，左臂取 X 镜像） */
  rightElbowLocal: THREE.Vector3;
}

export interface HumanoidAutoRigInstance {
  group: THREE.Group;
  bones: HumanoidBoneSet;
  meshes: THREE.SkinnedMesh[];
  skeleton: THREE.Skeleton;
  rightHandLocal: THREE.Vector3;
  rightElbowLocal: THREE.Vector3;
}

interface ArmSegmentSide {
  /** 分割截止高度 ny：其下按拓扑连通性归属，其上回退空间权重 */
  cut: number;
  /** 焊接顶点是否属于该侧手臂连通块 */
  mark: Uint8Array;
}

interface ArmSegmentation {
  /** 每个 part 的顶点 -> 焊接顶点 id（区域外为 -1） */
  widOf: Int32Array[];
  right: ArmSegmentSide | null;
  left: ArmSegmentSide | null;
}

/**
 * 基于网格拓扑连通性的手臂分割（根治指尖/拇指/裤腿混合权重导致的「尖刺」拉丝）：
 * - 按 0.1mm 量化坐标焊接 UV 接缝重复顶点，只在 |x|>0.06、ny∈[0.08,0.70] 的侧身区域内建立邻接；
 * - 由高到低尝试截止高度，从前臂最外侧顶点泛洪：若连通块不触及腿部 (minNy>0.18) 且规模合理，
 *   即判定为与躯干分离的完整「前臂-手掌-五指」，整块 100% 归属手臂骨骼；
 * - 截止高度以下不在连通块内的顶点（围裙、裤腿、肚腩）手臂权重强制归零。
 */
function segmentHumanoidArms(parts: readonly BakedMeshPart[], H: number): ArmSegmentation {
  const Q = 1e-4;
  const K = 40000;
  const HALF = 20000;
  const keyMap = new Map<number, number>();
  const wx: number[] = [];
  const wy: number[] = [];

  const widOf = parts.map((part) => {
    const pos = part.geometry.getAttribute('position');
    const n = pos ? pos.count : 0;
    const w = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = y / H;
      if (ny < 0.08 || ny > 0.7 || Math.abs(x) < 0.06) continue;
      const key =
        Math.round(x / Q) + HALF + (Math.round(y / Q) + HALF) * K + (Math.round(z / Q) + HALF) * K * K;
      let id = keyMap.get(key);
      if (id === undefined) {
        id = wx.length;
        keyMap.set(key, id);
        wx.push(x);
        wy.push(ny);
      }
      w[i] = id;
    }
    return w;
  });

  const N = wx.length;
  const ea: number[] = [];
  const eb: number[] = [];
  parts.forEach((part, pi) => {
    const w = widOf[pi];
    const idx = part.geometry.getIndex();
    const tc = idx ? idx.count : w.length;
    for (let t = 0; t + 2 < tc; t += 3) {
      const a = w[idx ? idx.getX(t) : t];
      const b = w[idx ? idx.getX(t + 1) : t + 1];
      const c = w[idx ? idx.getX(t + 2) : t + 2];
      if (a >= 0 && b >= 0) {
        ea.push(a);
        eb.push(b);
      }
      if (b >= 0 && c >= 0) {
        ea.push(b);
        eb.push(c);
      }
      if (a >= 0 && c >= 0) {
        ea.push(a);
        eb.push(c);
      }
    }
  });

  // CSR 邻接表
  const off = new Int32Array(N + 1);
  for (let e = 0; e < ea.length; e++) {
    off[ea[e] + 1]++;
    off[eb[e] + 1]++;
  }
  for (let i = 0; i < N; i++) off[i + 1] += off[i];
  const fill = off.slice(0, N);
  const nbr = new Int32Array(ea.length * 2);
  for (let e = 0; e < ea.length; e++) {
    nbr[fill[ea[e]]++] = eb[e];
    nbr[fill[eb[e]]++] = ea[e];
  }

  const solveSide = (s: 1 | -1): ArmSegmentSide | null => {
    let sideCount = 0;
    for (let i = 0; i < N; i++) if (wx[i] * s > 0) sideCount++;
    // 自上而下取「手臂仍与躯干分离」的最高截止高度 = 腋窝顶点正下方，整条上臂连袖子内侧一并归属手臂
    for (let cut = 0.68; cut >= 0.399; cut -= 0.01) {
      let seed = -1;
      let best = -1;
      const seedTop = Math.min(0.46, cut);
      for (let i = 0; i < N; i++) {
        if (wy[i] < 0.28 || wy[i] > seedTop) continue;
        const sx = wx[i] * s;
        if (sx > best) {
          best = sx;
          seed = i;
        }
      }
      if (seed < 0) continue;
      const mark = new Uint8Array(N);
      const stack = [seed];
      mark[seed] = 1;
      let count = 0;
      let minNy = Infinity;
      while (stack.length > 0) {
        const v = stack.pop()!;
        count++;
        if (wy[v] < minNy) minNy = wy[v];
        for (let k = off[v]; k < off[v + 1]; k++) {
          const u = nbr[k];
          if (!mark[u] && wx[u] * s > 0.06 && wy[u] < cut) {
            mark[u] = 1;
            stack.push(u);
          }
        }
      }
      if (minNy > 0.18 && count > 60 && count < sideCount * 0.5) {
        return { cut, mark };
      }
    }
    return null;
  };

  return { widOf, right: solveSide(1), left: solveSide(-1) };
}

/**
 * 为静态人形商贩 GLB 一次性烘焙归一化空间并写入 7 骨蒙皮权重：
 * 0:Pelvis, 1:Spine, 2:Head, 3:LeftArm(-X), 4:RightArm(+X), 5:LeftLeg(-X), 6:RightLeg(+X)
 */
export function createHumanoidAutoRigPrototype(
  sceneRoot: THREE.Object3D,
  config: HumanoidAutoRigConfig,
  maxAnisotropy = 4,
): HumanoidAutoRigPrototype {
  const baked = bakeSceneToNormalizedParts(sceneRoot, {
    targetHeight: config.targetHeight,
    rotateY: 0,
    zOffset: 0,
    maxAnisotropy,
    roughnessFloor: 0.82,
    metalnessCap: 0.15,
  });

  const H = Math.max(0.5, baked.size.y);
  const hipY = H * 0.34;
  const spineY = H * 0.48;
  const neckY = H * ((config.neckY0 + config.neckY1) * 0.5);

  const tmpW = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  // 肘部高度取肩关节与手掌正中点（auntie 约 1.07m），上下 ±6.2cm 经肘过渡骨平滑折弯，不扯动大臂花袖中段
  const handRestY = config.rightHandWorld[1];
  const elbowY = handRestY + 0.5 * (config.shoulderY - handRestY);
  // 同步收集所有右手臂高权重顶点，用于自动精测真实手掌心坐标（零悬空、零脱离）
  const rArmPtsX: number[] = [];
  const rArmPtsY: number[] = [];
  const rArmPtsZ: number[] = [];
  let minRightHandY = Infinity;

  const seg = segmentHumanoidArms(baked.parts, H);

  for (let pi = 0; pi < baked.parts.length; pi++) {
    const part = baked.parts[pi];
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    const wid = seg.widOf[pi];
    const count = pos.count;
    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = y / H;

      // 1. 头部权重（包含头巾/草帽/厨师帽，100% 独立转向不拉扯肩膀）
      const wHead = smoothstep(config.neckY0, config.neckY1, ny);

      // 2. 左右臂权重（严格沿实测腋下空白通道斜切，下界降至指尖下方 0.22..0.265 确保五指 100% 完整跟手绝不拉丝，
      //    同时在头颈/草帽高度严格清零防扯帽檐）
      const tArm = clamp01((ny - 0.32) / (0.56 - 0.32));
      const splitX = config.armSplitBotX + (config.armSplitTopX - config.armSplitBotX) * tArm;
      const armMaskX = smoothstep(
        splitX - config.armFeather,
        splitX + config.armFeather,
        Math.abs(x),
      );
      const armMaskY =
        smoothstep(0.22, 0.265, ny) *
        (1 - smoothstep(0.66, 0.735, ny)) *
        (1 - wHead);
      const wSpatialArm = armMaskX * armMaskY;
      // 拓扑分割优先：截止高度以下，连通块内整块 = 1（五指/拇指完整跟手），块外 = 0（围裙/裤腿不再被拽出尖刺）
      const side = x >= 0 ? seg.right : seg.left;
      let wArm = wSpatialArm;
      let inArmComp = false;
      if (side) {
        const id = wid[i];
        inArmComp = id >= 0 && side.mark[id] === 1;
        const wSeg = inArmComp ? 1 : 0;
        // 连通块内恒为 1（整条手臂连袖子内侧刚性跟随）；块外在截止高度附近适度放宽平滑回空间权重，柔化举臂肩腋折痕
        const blend = inArmComp ? 0 : smoothstep(side.cut - 0.075, side.cut + 0.02, ny);
        wArm = wSeg + (wSpatialArm - wSeg) * blend;
      }
      const wLeftArm = x < 0 ? wArm : 0;
      const wRightArm = x >= 0 ? wArm : 0;

      // 3. 左右腿权重（小腿以下 100% 分离迈步，进入围裙/裤裆柔和过渡回骨盆防撕裂）
      const wLegY = (1 - smoothstep(config.legFadeY0, config.legFadeY1, ny)) * (1 - wArm);
      const rightSide = smoothstep(-0.026, 0.026, x);
      const wLeftLeg = wLegY * (1 - rightSide);
      const wRightLeg = wLegY * rightSide;

      // 4. 其余归属骨盆与脊柱（上半身微扭肩前倾）
      let limbSum = wHead + wLeftArm + wRightArm + wLeftLeg + wRightLeg;
      let headVal = wHead;
      let lArmVal = wLeftArm;
      let rArmVal = wRightArm;
      let lLegVal = wLeftLeg;
      let rLegVal = wRightLeg;
      if (limbSum > 1) {
        const s = 1 / limbSum;
        headVal *= s;
        lArmVal *= s;
        rArmVal *= s;
        lLegVal *= s;
        rLegVal *= s;
        limbSum = 1;
      }

      if (seg.right ? inArmComp && x >= 0 : rArmVal > 0.85) {
        rArmPtsX.push(x);
        rArmPtsY.push(y);
        rArmPtsZ.push(z);
        if (y < minRightHandY) minRightHandY = y;
      }

      const wTorso = Math.max(0, 1 - limbSum);
      const spineMix = smoothstep(0.32, 0.54, ny);
      const wSpine = wTorso * spineMix;
      const wPelvis = wTorso * (1 - spineMix);
      // 二次 Bernstein 基函数将手臂平滑分为 大臂 / 肘过渡 / 小臂（肘弯圆润饱满且不扭曲大臂袖筒）
      const elbowU = clamp01((y - (elbowY - 0.062)) / 0.124);
      const wUpperArm = elbowU * elbowU;
      const wElbowBend = 2 * elbowU * (1 - elbowU);
      const wForeArm = (1 - elbowU) * (1 - elbowU);

      const kneeSplit = smoothstep(0.13, 0.22, ny);
      tmpW[0] = wPelvis;
      tmpW[1] = wSpine;
      tmpW[2] = headVal;
      tmpW[3] = lArmVal * wUpperArm;
      tmpW[4] = rArmVal * wUpperArm;
      tmpW[5] = lLegVal * kneeSplit;
      tmpW[6] = rLegVal * kneeSplit;
      tmpW[7] = lArmVal * wForeArm;
      tmpW[8] = rArmVal * wForeArm;
      tmpW[9] = lArmVal * wElbowBend;
      tmpW[10] = rArmVal * wElbowBend;
      tmpW[11] = lLegVal * (1 - kneeSplit);
      tmpW[12] = rLegVal * (1 - kneeSplit);
      writeTop4SkinWeights(skinIndices, skinWeights, i, tmpW);
    }

    part.geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    part.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  }

  // 自动统计右手臂最末端 14cm 范围（手掌/握拳区）的精确三维质心，并向掌心内侧微嵌 1.5cm 杜绝木柄脱手
  let handSumX = 0;
  let handSumY = 0;
  let handSumZ = 0;
  let handCount = 0;
  if (Number.isFinite(minRightHandY)) {
    const handBandMaxY = minRightHandY + 0.14;
    for (let k = 0; k < rArmPtsY.length; k++) {
      if (rArmPtsY[k] <= handBandMaxY) {
        handSumX += rArmPtsX[k];
        handSumY += rArmPtsY[k];
        handSumZ += rArmPtsZ[k];
        handCount++;
      }
    }
  }

  const rightHandWorld =
    handCount > 12
      ? new THREE.Vector3(
          handSumX / handCount - 0.01,
          handSumY / handCount + 0.01,
          handSumZ / handCount,
        )
      : new THREE.Vector3(
          config.rightHandWorld[0],
          config.rightHandWorld[1],
          config.rightHandWorld[2],
        );

  const rightHandLocal = new THREE.Vector3(
    rightHandWorld.x - config.shoulderX,
    rightHandWorld.y - config.shoulderY,
    rightHandWorld.z - config.shoulderZ,
  );
  const elbowT = clamp01((config.shoulderY - elbowY) / Math.max(0.05, config.shoulderY - rightHandWorld.y));
  const rightElbowLocal = rightHandLocal.clone().multiplyScalar(elbowT);

  return {
    parts: baked.parts,
    height: H,
    hipY,
    spineY,
    neckY,
    config,
    rightHandWorld,
    rightHandLocal,
    rightElbowLocal,
  };
}

/**
 * 基于缓存的商贩蒙皮原型实例化一个独立可驱动骨骼的 SkinnedMesh 角色（100% 共享底层 GPU 顶点缓冲与贴图）。
 */
export function instantiateHumanoidAutoRig(
  proto: HumanoidAutoRigPrototype,
): HumanoidAutoRigInstance {
  const { config, hipY, spineY, neckY } = proto;
  const group = new THREE.Group();

  const pelvis = new THREE.Bone();
  pelvis.name = 'Pelvis';
  pelvis.position.set(0, hipY, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, spineY - hipY, 0);
  pelvis.add(spine);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, neckY - spineY, 0);
  spine.add(head);

  const leftArm = new THREE.Bone();
  leftArm.name = 'LeftArm';
  leftArm.position.set(-config.shoulderX, config.shoulderY - spineY, config.shoulderZ);
  spine.add(leftArm);

  const rightArm = new THREE.Bone();
  rightArm.name = 'RightArm';
  rightArm.position.set(config.shoulderX, config.shoulderY - spineY, config.shoulderZ);
  spine.add(rightArm);

  const leftLeg = new THREE.Bone();
  leftLeg.name = 'LeftLeg';
  leftLeg.position.set(-config.legX, config.legPivotY - hipY, 0);
  pelvis.add(leftLeg);

  const rightLeg = new THREE.Bone();
  rightLeg.name = 'RightLeg';
  rightLeg.position.set(config.legX, config.legPivotY - hipY, 0);
  pelvis.add(rightLeg);

  const kneeOffsetY = -(config.legPivotY - proto.height * 0.175);
  const leftShin = new THREE.Bone();
  leftShin.name = 'LeftShin';
  leftShin.position.set(0, kneeOffsetY, 0);
  leftLeg.add(leftShin);

  const rightShin = new THREE.Bone();
  rightShin.name = 'RightShin';
  rightShin.position.set(0, kneeOffsetY, 0);
  rightLeg.add(rightShin);

  const elbow = proto.rightElbowLocal;
  const leftForearm = new THREE.Bone();
  leftForearm.name = 'LeftForearm';
  leftForearm.position.set(-elbow.x, elbow.y, elbow.z);
  leftArm.add(leftForearm);

  const rightForearm = new THREE.Bone();
  rightForearm.name = 'RightForearm';
  rightForearm.position.copy(elbow);
  rightArm.add(rightForearm);

  const leftElbow = new THREE.Bone();
  leftElbow.name = 'LeftElbow';
  leftElbow.position.set(-elbow.x, elbow.y, elbow.z);
  leftArm.add(leftElbow);

  const rightElbow = new THREE.Bone();
  rightElbow.name = 'RightElbow';
  rightElbow.position.copy(elbow);
  rightArm.add(rightElbow);

  group.add(pelvis);
  // 必须在构造 Skeleton 之前更新骨骼层级矩阵，确保 boneInverses 精确等于休止姿态逆矩阵（零拉伸偏移）
  group.updateMatrixWorld(true);

  const boneArray = [
    pelvis,
    spine,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftForearm,
    rightForearm,
    leftElbow,
    rightElbow,
    leftShin,
    rightShin,
  ];
  const skeleton = new THREE.Skeleton(boneArray);
  skeleton.calculateInverses();

  const meshes: THREE.SkinnedMesh[] = [];
  for (const part of proto.parts) {
    const skinned = new THREE.SkinnedMesh(part.geometry, part.material);
    skinned.name = part.name;
    // 骨骼动画形变超出静姿包围球时防止被视锥误裁切
    skinned.frustumCulled = false;
    skinned.castShadow = false;
    skinned.receiveShadow = true;
    group.add(skinned);
    meshes.push(skinned);
  }

  // 在原点单位矩阵下统一绑定骨架，零偏移零缩放误差
  group.updateMatrixWorld(true);
  const identityBind = new THREE.Matrix4();
  for (const skinned of meshes) {
    skinned.bind(skeleton, identityBind);
  }

  return {
    group,
    bones: {
      pelvis,
      spine,
      head,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      leftForearm,
      rightForearm,
      leftElbow,
      rightElbow,
      leftShin,
      rightShin,
    },
    meshes,
    skeleton,
    rightHandLocal: proto.rightHandLocal.clone(),
    rightElbowLocal: proto.rightElbowLocal.clone(),
  };
}

// ═════════════════════════════════════════════════════════════════════════════
//  二、四足胖橘猫 9 骨 GPU 硬件蒙皮绑定（四肢奔跑 + 双节摇尾 + 转头 + 蛇身收拢）
// ═════════════════════════════════════════════════════════════════════════════

export interface QuadrupedCatBoneSet {
  pelvis: THREE.Bone;
  spine: THREE.Bone;
  head: THREE.Bone;
  tailBase: THREE.Bone;
  tailTip: THREE.Bone;
  fl: THREE.Bone;
  fr: THREE.Bone;
  bl: THREE.Bone;
  br: THREE.Bone;
}

export interface QuadrupedCatAutoRigPrototype {
  parts: BakedMeshPart[];
  height: number;
  /** 嘴叼鲜鱼相对 head 骨骼原点的本地坐标 */
  mouthLocal: THREE.Vector3;
  pelvisRestY: number;
  earZ: number;
  headPivotY: number;
  headPivotZ: number;
  tailBasePos: THREE.Vector3;
  tailTipLocalZ: number;
}

interface CatAnatomyMetrics {
  nMinZ: number;
  nMaxZ: number;
  earZ: number;
  soleMidZ: number;
  soleMaxZ: number;
  backTopY: number;
  neckEndZ: number;
  tailStartZ: number;
  tailBaseY: number;
}

/**
 * 统计归一化网格各部位顶点包络，为不同体型的猫咪（胖橘/暹罗/黑猫/英短）测定解剖地标。
 */
function measureCatAnatomy(parts: readonly BakedMeshPart[]): CatAnatomyMetrics {
  let nMinZ = Infinity;
  let nMaxZ = -Infinity;
  let earZSum = 0;
  let earCnt = 0;
  let soleMinZ = Infinity;
  let soleMaxZ = -Infinity;
  let soleCnt = 0;

  for (const part of parts) {
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z < nMinZ) nMinZ = z;
      if (z > nMaxZ) nMaxZ = z;
      if (y > 1.16) {
        earZSum += z;
        earCnt++;
      }
      if (y <= 0.035) {
        if (z < soleMinZ) soleMinZ = z;
        if (z > soleMaxZ) soleMaxZ = z;
        soleCnt++;
      }
    }
  }

  if (!Number.isFinite(nMinZ)) nMinZ = -0.70;
  if (!Number.isFinite(nMaxZ)) nMaxZ = 0.88;
  const earZ = earCnt > 0 ? earZSum / earCnt : -0.35;
  const effectiveSoleMinZ = soleCnt > 0 ? soleMinZ : -0.36;
  const effectiveSoleMaxZ = soleCnt > 0 ? soleMaxZ : 0.32;
  const soleMidZ = (effectiveSoleMinZ + effectiveSoleMaxZ) * 0.5;

  let backTopY = -Infinity;
  for (const part of parts) {
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z >= soleMidZ + 0.06 && z <= soleMidZ + 0.24 && y > backTopY) {
        backTopY = y;
      }
    }
  }
  if (!(backTopY > 0)) backTopY = 0.72;

  // 自耳根向 +Z 扫描，找到后脑勺顶线落回背脊高度的颈窝终点
  let neckEndZ = earZ + 0.26;
  for (let zb = earZ + 0.08; zb <= soleMidZ + 0.14; zb += 0.025) {
    let sliceMaxY = -Infinity;
    for (const part of parts) {
      const pos = part.geometry.getAttribute('position');
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (z >= zb && z < zb + 0.035 && y > sliceMaxY) sliceMaxY = y;
      }
    }
    if (sliceMaxY > -1e8 && sliceMaxY <= backTopY + 0.045) {
      neckEndZ = zb;
      break;
    }
  }

  // 自后脚掌后端向 +Z 扫描，定位脱离躯干臀部且截面收窄的真实尾根
  let tailStartZ = Math.max(0.42, effectiveSoleMaxZ + 0.04);
  for (let zb = effectiveSoleMaxZ + 0.01; zb <= nMaxZ - 0.08; zb += 0.025) {
    let sliceMinY = Infinity;
    let sliceMaxAbsX = 0;
    let cnt = 0;
    for (const part of parts) {
      const pos = part.geometry.getAttribute('position');
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        if (z >= zb && z < zb + 0.04) {
          cnt++;
          if (y < sliceMinY) sliceMinY = y;
          const ax = Math.abs(x);
          if (ax > sliceMaxAbsX) sliceMaxAbsX = ax;
        }
      }
    }
    if (cnt > 5 && sliceMinY > 0.15 && sliceMaxAbsX < 0.23) {
      tailStartZ = zb;
      break;
    }
  }

  let tailYSum = 0;
  let tailYCnt = 0;
  for (const part of parts) {
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (z >= tailStartZ && z <= tailStartZ + 0.08) {
        tailYSum += y;
        tailYCnt++;
      }
    }
  }
  const tailBaseY = tailYCnt > 0 ? tailYSum / tailYCnt : 0.49;

  return {
    nMinZ,
    nMaxZ,
    earZ,
    soleMidZ,
    soleMaxZ: effectiveSoleMaxZ,
    backTopY,
    neckEndZ,
    tailStartZ,
    tailBaseY,
  };
}

export interface QuadrupedCatAutoRigInstance {
  group: THREE.Group;
  bones: QuadrupedCatBoneSet;
  meshes: THREE.SkinnedMesh[];
  skeleton: THREE.Skeleton;
  clonedMaterials: THREE.Material[];
  mouthLocal: THREE.Vector3;
  pelvisRestY: number;
}

/**
 * 为新胖橘猫静态 GLB（原始头朝 +Z、高 0.908、长 1.146）烘焙归一化（头朝 -Z、高 1.24m、四爪居中）
 * 并写入 9 骨平滑权重：
 * 0:Pelvis, 1:Spine, 2:Head, 3:TailBase, 4:TailTip, 5:FL, 6:FR, 7:BL, 8:BR
 */
export function createQuadrupedCatAutoRigPrototype(
  sceneRoot: THREE.Object3D,
  maxAnisotropy = 4,
): QuadrupedCatAutoRigPrototype {
  // 翻转 180° 让猫头朝游戏前进方向 -Z、尾巴朝 +Z；zOffset=+0.10 让四爪重心与脚底接触影对齐
  const baked = bakeSceneToNormalizedParts(sceneRoot, {
    targetHeight: 1.24,
    rotateY: Math.PI,
    zOffset: 0.10,
    maxAnisotropy,
    roughnessFloor: 0.78,
    metalnessCap: 0.12,
  });

  const H = Math.max(0.5, baked.size.y);
  const anatomy = measureCatAnatomy(baked.parts);
  const { nMinZ, nMaxZ, earZ, soleMidZ, soleMaxZ, backTopY, neckEndZ, tailStartZ, tailBaseY } = anatomy;
  const tailCutZ = tailStartZ - 0.03;
  const tailSpan = Math.max(0.18, nMaxZ - tailCutZ);
  const chinFrontZ = earZ - 0.16;
  const neckFloorY = Math.max(0.62, backTopY - 0.08);
  const tmpW = [0, 0, 0, 0, 0, 0, 0, 0, 0];

  for (const part of baked.parts) {
    const pos = part.geometry.getAttribute('position');
    if (!pos) continue;
    const count = pos.count;
    const skinIndices = new Uint16Array(count * 4);
    const skinWeights = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      // 1. 双节尾巴（含后爪之后低垂蓬松大尾保护，零臀背牵连与后腿误绑）
      const tailZMask = smoothstep(tailCutZ - 0.03, tailCutZ + 0.05, z);
      const tailClearBehindFeet = smoothstep(soleMaxZ + 0.02, soleMaxZ + 0.10, z);
      const tailSideAndHeight =
        (1 - smoothstep(0.16, 0.26, Math.abs(x))) * smoothstep(0.18, 0.28, y);
      const wTailTotal = tailZMask * Math.max(tailSideAndHeight, tailClearBehindFeet);
      const tipMix = smoothstep(tailCutZ + tailSpan * 0.34, tailCutZ + tailSpan * 0.68, z);
      const wTailTip = wTailTotal * tipMix;
      const wTailBase = wTailTotal * (1 - tipMix);

      // 2. 大圆头（纵向颈后硬截断 + 下巴至颈背倾斜底面，保证 z >= neckEndZ 猫背 100% 稳定不跟转）
      const backGate = 1 - smoothstep(neckEndZ - 0.13, neckEndZ - 0.01, z);
      const uZ = clamp01((z - chinFrontZ) / Math.max(0.12, neckEndZ - chinFrontZ));
      const chinFloorY = 0.55 + (neckFloorY - 0.55) * uZ;
      const underGate = smoothstep(chinFloorY - 0.045, chinFloorY + 0.065, y);
      const wHead = backGate * underGate * (1 - wTailTotal);

      // 3. 四条小短腿（保持掌底到小腿高度梯度不变，确保步态贴地稳定，并彻底排除后爪之后的蓬松尾尖）
      const wLegY =
        (1 - smoothstep(0.18, 0.35, y)) *
        (1 - wHead) *
        (1 - wTailTotal) *
        (1 - tailClearBehindFeet);
      const frontMask = 1 - smoothstep(soleMidZ - 0.07, soleMidZ + 0.07, z);
      const rightMask = smoothstep(-0.032, 0.032, x);
      const wFL = wLegY * frontMask * (1 - rightMask);
      const wFR = wLegY * frontMask * rightMask;
      const wBL = wLegY * (1 - frontMask) * (1 - rightMask);
      const wBR = wLegY * (1 - frontMask) * rightMask;

      // 4. 其余归属躯干（前胸 spine / 后腰 pelvis）
      let limbSum = wTailBase + wTailTip + wHead + wFL + wFR + wBL + wBR;
      let tailBaseVal = wTailBase;
      let tailTipVal = wTailTip;
      let headVal = wHead;
      let flVal = wFL;
      let frVal = wFR;
      let blVal = wBL;
      let brVal = wBR;
      if (limbSum > 1) {
        const s = 1 / limbSum;
        tailBaseVal *= s;
        tailTipVal *= s;
        headVal *= s;
        flVal *= s;
        frVal *= s;
        blVal *= s;
        brVal *= s;
        limbSum = 1;
      }

      const wTorso = Math.max(0, 1 - limbSum);
      const spineMix = 1 - smoothstep(soleMidZ - 0.15, soleMidZ + 0.15, z);
      const wSpine = wTorso * spineMix;
      const wPelvis = wTorso * (1 - spineMix);

      tmpW[0] = wPelvis;
      tmpW[1] = wSpine;
      tmpW[2] = headVal;
      tmpW[3] = tailBaseVal;
      tmpW[4] = tailTipVal;
      tmpW[5] = flVal;
      tmpW[6] = frVal;
      tmpW[7] = blVal;
      tmpW[8] = brVal;
      writeTop4SkinWeights(skinIndices, skinWeights, i, tmpW);
    }

    part.geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    part.geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
  }

  const headPivotZ = earZ + 0.09;
  const headPivotY = Math.max(0.63, Math.min(0.74, backTopY - 0.16));
  const mouthWorldZ = Math.min(-0.66, nMinZ + 0.025);
  const mouthLocal = new THREE.Vector3(0, 0.66 - headPivotY, mouthWorldZ - headPivotZ);
  const tailBasePos = new THREE.Vector3(0, tailBaseY, tailCutZ + 0.02);
  const tailTipLocalZ = Math.max(0.16, tailSpan * 0.48);

  return {
    parts: baked.parts,
    height: H,
    mouthLocal,
    pelvisRestY: 0.45,
    earZ,
    headPivotY,
    headPivotZ,
    tailBasePos,
    tailTipLocalZ,
  };
}

/**
 * 实例化新胖橘猫独立 SkinnedMesh 与 9 根可驱动骨骼（默认克隆材质供白色闪电变白泛电光）。
 */
export function instantiateQuadrupedCatAutoRig(
  proto: QuadrupedCatAutoRigPrototype,
  cloneMaterials = true,
): QuadrupedCatAutoRigInstance {
  const group = new THREE.Group();

  const pelvis = new THREE.Bone();
  pelvis.name = 'Pelvis';
  pelvis.position.set(0, proto.pelvisRestY, 0);

  const spine = new THREE.Bone();
  spine.name = 'Spine';
  spine.position.set(0, 0.08, -0.12); // 世界 (0, 0.53, -0.12)
  pelvis.add(spine);

  const head = new THREE.Bone();
  head.name = 'Head';
  head.position.set(0, proto.headPivotY - 0.53, proto.headPivotZ - (-0.12));
  spine.add(head);

  const tailBase = new THREE.Bone();
  tailBase.name = 'TailBase';
  tailBase.position.set(0, proto.tailBasePos.y - proto.pelvisRestY, proto.tailBasePos.z);
  pelvis.add(tailBase);

  const tailTip = new THREE.Bone();
  tailTip.name = 'TailTip';
  tailTip.position.set(0, 0.02, proto.tailTipLocalZ);
  tailBase.add(tailTip);

  const fl = new THREE.Bone();
  fl.name = 'FrontLeftLeg';
  fl.position.set(-0.15, -0.19, -0.16); // 世界 (-0.15, 0.34, -0.28)
  spine.add(fl);

  const fr = new THREE.Bone();
  fr.name = 'FrontRightLeg';
  fr.position.set(0.15, -0.19, -0.16); // 世界 (+0.15, 0.34, -0.28)
  spine.add(fr);

  const bl = new THREE.Bone();
  bl.name = 'BackLeftLeg';
  bl.position.set(-0.16, -0.11, 0.27); // 世界 (-0.16, 0.34, +0.27)
  pelvis.add(bl);

  const br = new THREE.Bone();
  br.name = 'BackRightLeg';
  br.position.set(0.16, -0.11, 0.27); // 世界 (+0.16, 0.34, +0.27)
  pelvis.add(br);

  group.add(pelvis);
  // 必须在构造 Skeleton 之前更新骨骼层级矩阵，确保 boneInverses 精确等于休止姿态逆矩阵
  group.updateMatrixWorld(true);

  const boneArray = [pelvis, spine, head, tailBase, tailTip, fl, fr, bl, br];
  const skeleton = new THREE.Skeleton(boneArray);
  skeleton.calculateInverses();

  const clonedMaterials: THREE.Material[] = [];
  const meshes: THREE.SkinnedMesh[] = [];

  for (const part of proto.parts) {
    let mat: THREE.Material | THREE.Material[] = part.material;
    if (cloneMaterials) {
      if (Array.isArray(part.material)) {
        mat = part.material.map((m) => {
          const c = m.clone();
          clonedMaterials.push(c);
          return c;
        });
      } else {
        const c = part.material.clone();
        clonedMaterials.push(c);
        mat = c;
      }
    }
    const skinned = new THREE.SkinnedMesh(part.geometry, mat);
    skinned.name = part.name;
    skinned.frustumCulled = false;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    group.add(skinned);
    meshes.push(skinned);
  }

  group.updateMatrixWorld(true);
  const identityBind = new THREE.Matrix4();
  for (const skinned of meshes) {
    skinned.bind(skeleton, identityBind);
  }

  return {
    group,
    bones: { pelvis, spine, head, tailBase, tailTip, fl, fr, bl, br },
    meshes,
    skeleton,
    clonedMaterials,
    mouthLocal: proto.mouthLocal.clone(),
    pelvisRestY: proto.pelvisRestY,
  };
}

const MATERIAL_TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
] as const;

/** 释放单个材质及其附着的 PBR 贴图显存资源（幂等去重纹理）。 */
export function disposeMaterialWithTextures(
  mat: THREE.Material | THREE.Material[] | null | undefined,
  seenTextures = new Set<THREE.Texture>(),
  seenMaterials = new Set<THREE.Material>(),
): void {
  if (!mat) return;
  const list = Array.isArray(mat) ? mat : [mat];
  for (const item of list) {
    if (!item || seenMaterials.has(item)) continue;
    seenMaterials.add(item);
    const record = item as unknown as Record<string, unknown>;
    for (const slot of MATERIAL_TEXTURE_SLOTS) {
      const tex = record[slot];
      if (tex instanceof THREE.Texture && !seenTextures.has(tex)) {
        seenTextures.add(tex);
        tex.dispose();
      }
    }
    item.dispose();
  }
}

/** 释放已烘焙原型分片数组关联的全部几何体、材质与纹理资源。 */
export function disposeBakedMeshParts(parts: readonly BakedMeshPart[]): void {
  const seenTextures = new Set<THREE.Texture>();
  const seenMaterials = new Set<THREE.Material>();
  for (const part of parts) {
    part.geometry.dispose();
    disposeMaterialWithTextures(part.material, seenTextures, seenMaterials);
  }
}

/** 递归释放静态 GLB 原型节点树中的所有网格几何、材质与贴图。 */
export function disposeObjectWithMaterials(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  const seenTextures = new Set<THREE.Texture>();
  const seenMaterials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.geometry?.dispose();
    disposeMaterialWithTextures(obj.material, seenTextures, seenMaterials);
  });
}
