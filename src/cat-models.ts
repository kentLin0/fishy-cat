import * as THREE from 'three';
import { getCatDefinition, getCatLightningColor, type CatId } from './cats';
import { createCatTextureBundle } from './cat-textures';
import { CatPawRig } from './cat-gait';
import { CatSkeletonRig, ElectrocuteCoatController } from './cat-skeleton';
import { createYuziGlbCatRig } from './yuzi-glb';
import {
  GeometryTracker,
  SnakeBody,
  createContactShadowMesh,
  createMouthItems,
  createLightningBoltMesh,
  enableShadows,
  softVolume,
  type CatPoseMetrics,
  type CatRig,
  type MaterialLibrary,
  type SnakeCoatState,
} from './geometry';

const LIGHTNING_WHITE = new THREE.Color('#fafdff');
const LIGHTNING_STRIPE_WHITE = new THREE.Color('#e8f6ff');

interface LightningMatEntry {
  mat: THREE.MeshStandardMaterial;
  base: THREE.Color;
  target: THREE.Color;
  emissiveScale: number;
  baseEmissive: THREE.Color;
  baseEmissiveIntensity: number;
}

interface CatAnatomySpec {
  /** 一体化雕塑躯干尺寸与形态控制 */
  torso: {
    length: number;
    width: number;
    height: number;
    centerY: number;
    centerZ: number;
    bellySag: number;
    waistPinch: number;
    chestBroad: number;
    rumpRound: number;
  };
  /** 颈部（连接胸前与头部，消除头身断层） */
  neck: {
    radiusTop: number;
    radiusBottom: number;
    height: number;
    y: number;
    z: number;
    tiltX: number;
  };
  /** 雕塑头骨尺寸与脸型特征（正面朝 -Z） */
  head: {
    w: number;
    h: number;
    d: number;
    cheekPuff: number;
    chinTaper: number;
    foreheadDoming: number;
    muzzleWidth: number;
    muzzleHeight: number;
    muzzleDepth: number;
    muzzleY: number;
    muzzleZ: number;
    muzzleTone: 'accent' | 'primary' | 'secondary';
    noseSize: [number, number, number];
    noseY: number;
    noseZ: number;
    mouthKind: 'happy-open' | 'smirk-mole' | 'calm-w' | 'tiny-o' | 'gentle-smile';
    whiskerColor: string;
    whiskerLen: number;
  };
  /** 嵌入贴合式立体眼球与薄弧眼睑 */
  eyes: {
    x: number;
    y: number;
    z: number;
    rx: number;
    ry: number;
    bulge: number;
    yawOut: number;
    droopLid: number;
    lashColor: string;
  };
  /** 柔圆立体耳廓 */
  ears: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    depth: number;
    tiltZ: number;
    yawY: number;
    outerTone: 'primary' | 'secondary';
  };
  /** 平滑曲线四肢与三趾小梅花爪（脚底精确落于 y = 0） */
  legs: {
    pivotY: number;
    frontZ: number;
    backZ: number;
    x: number;
    topRadius: number;
    ankleRadius: number;
    pawWidth: number;
    pawHeight: number;
    pawDepth: number;
    upperTone: 'primary' | 'siamese-gradient';
    pawTone: 'accent' | 'primary' | 'secondary';
  };
  /** 三段深度重叠平滑尾（优雅后伸再微翘弧度，告别糖葫芦） */
  tail: {
    y: number;
    z: number;
    segments: Array<{
      length: number;
      rStart: number;
      rEnd: number;
      rotX: number;
      tone: 'primary' | 'secondary' | 'accent' | 'tail-map';
      plume: number;
    }>;
  };
  shadowSize: [number, number];
  mouthFishPos: [number, number, number];
  pose: CatPoseMetrics;
}

/**
 * 面向 -Z 的光滑微凸椭圆穹顶眼珠（标准正交平面 UV，高占比水润虹膜居中不畸变）。
 */
function createEyeDomeGeometry(rx: number, ry: number, bulge: number, rings = 8, segs = 24): THREE.BufferGeometry {
  const positions: number[] = [0, 0, -bulge];
  const normals: number[] = [0, 0, -1];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let r = 1; r <= rings; r++) {
    const frac = r / rings;
    const z = -bulge * Math.sqrt(Math.max(0, 1 - frac * frac * 0.96));
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = rx * frac * ca;
      const y = ry * frac * sa;
      positions.push(x, y, z);

      const nx = (frac * ca) / Math.max(0.01, rx);
      const ny = (frac * sa) / Math.max(0.01, ry);
      const nz = -Math.sqrt(Math.max(0.08, 1 - frac * frac * 0.85)) / Math.max(0.01, bulge);
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);

      uvs.push(0.5 - (x / (2 * rx)) * 0.96, 0.5 + (y / (2 * ry)) * 0.96);
    }
  }

  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  for (let r = 1; r < rings; r++) {
    const row0 = 1 + (r - 1) * segs;
    const row1 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = row0 + s;
      const b = row0 + next;
      const c = row1 + s;
      const d = row1 + next;
      indices.push(a, b, d, a, d, c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 紧贴眼球前穹顶的柔和薄弧上眼睑 / 细眼线（无香肠块厚重感）：
 * fracTop ∈ (0, 0.9) 控制眼睑向下覆盖眼球的比例。
 */
function createEyelidShellGeometry(
  rx: number,
  ry: number,
  bulge: number,
  coverFrac: number,
  extraThick = 0.014,
): THREE.BufferGeometry {
  const cols = 16;
  const rows = 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yBottom = ry * (1 - coverFrac * 1.92);
  const yTop = ry * 1.08;

  for (let r = 0; r <= rows; r++) {
    const tv = r / rows;
    const y = THREE.MathUtils.lerp(yBottom, yTop, tv);
    const ny = THREE.MathUtils.clamp(y / (ry * 1.08), -0.96, 0.96);
    const spanX = rx * 1.07 * Math.sqrt(Math.max(0.02, 1 - ny * ny));
    for (let c = 0; c <= cols; c++) {
      const tu = c / cols;
      const x = THREE.MathUtils.lerp(-spanX, spanX, tu);
      const nx = x / (rx * 1.08);
      const rad2 = Math.min(0.95, nx * nx + ny * ny);
      // 下缘略微厚实圆收，整体紧裹眼球表面外侧
      const archCurve = Math.sin(tu * Math.PI) * 0.014 * (1 - tv);
      const z = -(bulge + extraThick) * Math.sqrt(Math.max(0.04, 1 - rad2)) - archCurve;
      positions.push(x, y + archCurve * 0.35, z);
      uvs.push(tu, tv);
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + 1;
      const d = (r + 1) * (cols + 1) + c;
      const e = d + 1;
      // 面向 -Z（绕序 a-d-b, b-d-e）
      indices.push(a, d, b, b, d, e);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 一体化高平滑雕塑躯干（彻底消除旧版 5 节分体造成的毛毛虫节段感）：
 * 沿 Z 轴从胸前 (-L/2) 平滑放样至臀后 (+L/2)，自然雕出肩胸、腰线、圆腹与丰满圆臀，
 * UV 环绕身周：u=0.5 朝正背 +Y，u=0/1 朝正腹 -Y，v=0 胸前，v=1 臀后。
 */
function createSculptedTorsoGeometry(spec: CatAnatomySpec['torso']): THREE.BufferGeometry {
  const rings = 26;
  const sides = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const halfL = spec.length * 0.5;
  const baseRx = spec.width * 0.5;
  const baseRy = spec.height * 0.5;

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 = 胸前 (-Z), 1 = 臀后 (+Z)
    const z = THREE.MathUtils.lerp(-halfL, halfL, t);

    // 柔和半球端面封口（彻底圆润无小尖角：胸前饱满，臀后圆润）
    const endFront = t < 0.18 ? Math.sqrt(Math.max(0, 1 - (1 - t / 0.18) ** 2)) : 1;
    const endBack = t > 0.8 ? Math.sqrt(Math.max(0, 1 - ((t - 0.8) / 0.2) ** 2)) : 1;
    const cap = Math.max(0.008, endFront * endBack);

    // 自然猫体纵剖面曲线：肩胸饱满、中腰微收（或胖猫浑圆鼓起）、后臀圆翘
    const chestBoost = 1 + spec.chestBroad * Math.exp(-(((t - 0.24) / 0.18) ** 2));
    const waistFactor = 1 - spec.waistPinch * Math.exp(-(((t - 0.54) / 0.19) ** 2));
    const rumpBoost = 1 + spec.rumpRound * Math.exp(-(((t - 0.77) / 0.16) ** 2));

    const rx = baseRx * cap * chestBoost * waistFactor * rumpBoost;
    const ry = baseRy * cap * (1 + spec.chestBroad * 0.55 * Math.exp(-(((t - 0.26) / 0.2) ** 2))) * (1 - spec.waistPinch * 0.6 * Math.exp(-(((t - 0.54) / 0.2) ** 2))) * (1 + spec.rumpRound * 0.6 * Math.exp(-(((t - 0.78) / 0.16) ** 2)));

    // 脊线微弓 + 圆腹下垂
    const centerY =
      Math.sin(t * Math.PI) * 0.025 -
      spec.bellySag * Math.sin(t * Math.PI) * 0.35 +
      (1 - t) * 0.015;

    for (let s = 0; s <= sides; s++) {
      const u = s / sides; // 0 = 腹底 -Y, 0.25 = -X, 0.5 = 脊背 +Y, 0.75 = +X, 1 = 腹底 -Y
      const angle = u * Math.PI * 2;
      const sx = -Math.sin(angle);
      const sy = -Math.cos(angle);
      // 腹底略鼓柔圆，背部柔平饱满
      const bellyExtra = sy < 0 ? 1 + spec.bellySag * (-sy) * Math.sin(t * Math.PI) : 1;
      const x = sx * rx;
      const y = centerY + sy * ry * bellyExtra;
      positions.push(x, y, z);
      uvs.push(u, t);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * (sides + 1) + s;
      const b = a + 1;
      const c = (r + 1) * (sides + 1) + s;
      const d = c + 1;
      // 外法线绕序
      indices.push(a, c, b, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 一体化雕塑猫头骨（彻底去掉拼接丸子腮帮子，直接通过连续参数曲面雕出发腮/桃子脸/瓜子脸）：
 * 沿用 Three.js SphereGeometry 的 UV 约定（u=0.75 对应正脸 -Z，无缝衔接 createHeadTexture）。
 */
function createSculptedHeadGeometry(spec: CatAnatomySpec['head']): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 36, 26);
  const pos = g.attributes.position;
  const rx = spec.w * 0.5;
  const ry = spec.h * 0.5;
  const rz = spec.d * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);

    // 柔方微鼓基础形态（比硬球体更有粘土手办圆润轮廓）
    const sx = Math.sign(ux) * Math.pow(Math.abs(ux), 0.92);
    const sy = Math.sign(uy) * Math.pow(Math.abs(uy), 0.92);
    const sz = Math.sign(uz) * Math.pow(Math.abs(uz), 0.93);

    // 下半脸自然发腮膨出（主要在 y ∈ [-0.55, 0.08]，侧面与前侧顺滑饱满）
    const cheekBand = Math.exp(-(((uy + 0.24) / 0.36) ** 2));
    const frontBias = 0.65 + 0.35 * THREE.MathUtils.clamp(-uz, 0, 1);
    const cheekScale = 1 + spec.cheekPuff * cheekBand * frontBias;

    // 瓜子脸下巴收窄（如 04 栗子、02 饭团）
    const chinFactor = uy < -0.1 ? 1 - spec.chinTaper * Math.pow((-uy - 0.1) / 0.9, 1.35) : 1;

    // 头顶微收柔和 dome
    const topTaper = uy > 0.25 ? 1 - spec.foreheadDoming * Math.pow((uy - 0.25) / 0.75, 1.5) : 1;

    // 眼窝微轻内凹（让大眼睛更自然镶嵌在脸部曲面上）
    const eyeSocketL = Math.exp(-(((ux + 0.38) / 0.22) ** 2 + ((uy - 0.08) / 0.22) ** 2)) * THREE.MathUtils.clamp(-uz - 0.45, 0, 1);
    const eyeSocketR = Math.exp(-(((ux - 0.38) / 0.22) ** 2 + ((uy - 0.08) / 0.22) ** 2)) * THREE.MathUtils.clamp(-uz - 0.45, 0, 1);
    const socketPush = (eyeSocketL + eyeSocketR) * 0.045;

    const x = sx * rx * cheekScale * chinFactor * topTaper;
    const y = sy * ry * (1 + (uy > 0 ? spec.foreheadDoming * 0.12 : 0));
    const z = sz * rz * (1 + cheekBand * spec.cheekPuff * 0.18) + socketPush;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 柔圆立体猫耳廓雕塑（圆润耳尖、厚实圆背、内凹耳窝，彻底告别尖锐圆锥纸筒感）。
 */
function createSculptedEarGeometry(w: number, h: number, d: number, inner = false): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(0.5, 1, 18, 8);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i); // -0.5 .. +0.5
    const z = pos.getZ(i);
    const t = y + 0.5; // 0 = 耳根, 1 = 耳尖

    // 耳尖柔和圆顶收束 + 耳侧自然圆润弧线（w / d 为完整宽深）
    const ringRadius = Math.max(0.001, 0.5 * (1 - t));
    const ux = THREE.MathUtils.clamp(x / ringRadius, -1, 1); // [-1, 1]
    const uz = THREE.MathUtils.clamp(z / ringRadius, -1, 1); // [-1, 1]

    const widthCurve = Math.pow(Math.max(0.03, 1 - Math.pow(t, 1.5)), 0.65) * (1 + Math.sin(t * Math.PI) * 0.14);
    const depthCurve = Math.pow(Math.max(0.05, 1 - Math.pow(t, 1.4)), 0.72);

    let nx = ux * (w * 0.5) * widthCurve;
    let nz = uz * (d * 0.5) * depthCurve;

    // 耳前侧（-Z）略微内凹成耳窝，耳背（+Z）圆润外凸
    if (!inner && nz < 0) {
      nz *= 0.42;
      nz += Math.sin(t * Math.PI) * d * 0.08;
    }
    if (inner) {
      nz *= 0.24;
      nx *= 0.92;
    }

    const ny = (t - 0.04 * Math.pow(t, 3)) * h;
    nz -= t * t * d * 0.1;
    pos.setXYZ(i, nx, ny, nz);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 弯曲流线雕塑毛簇（根部圆润嵌入、中段饱满、尖端自然微翘收束）：
 * 用于饭团偏分黑刘海/呆毛、云朵波浪刘海/狮鬃围脖/耳毛簇/大羽毛扇尾。
 */
function createCurvedTuftGeometry(
  length: number,
  radius: number,
  bendX: number,
  bendZ: number,
  flattenZ = 0.72,
  rings = 9,
  segs = 10,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    const profile =
      t === 0
        ? 0.34
        : t === 1
          ? 0.02
          : Math.pow(Math.sin(t * Math.PI), 0.58) * (1 - t * 0.18);
    const cx = bendX * t * t;
    const cy = length * t;
    const cz = bendZ * t * t;

    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const rx = radius * profile;
      const rz = radius * flattenZ * profile;
      positions.push(cx + Math.cos(a) * rx, cy, cz + Math.sin(a) * rz);
      uvs.push(s / segs, t);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = r * segs + s;
      const b = r * segs + next;
      const c = (r + 1) * segs + s;
      const d = (r + 1) * segs + next;
      indices.push(a, c, b, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 平滑渐细小猫腿（从大腿根自然圆收至脚踝，底端正好衔接梅花小爪，告别僵硬香肠管）。
 */
function createSculptedLegGeometry(
  topRadius: number,
  ankleRadius: number,
  height: number,
  isBack: boolean,
): THREE.BufferGeometry {
  const rings = 12;
  const segs = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings; // 0 = 大腿根圆顶（自然埋入躯干内部），1 = 脚踝（y = -height）
    const y = THREE.MathUtils.lerp(0.075, -height, t);
    const topCap = t < 0.2 ? Math.sqrt(Math.max(0.01, 1 - (1 - t / 0.2) ** 2)) : 1;
    const bottomCap = t === 1 ? 0.78 : 1;
    const muscle = isBack ? 1 + 0.22 * Math.exp(-(((t - 0.32) / 0.22) ** 2)) : 1 + 0.06 * Math.exp(-(((t - 0.28) / 0.24) ** 2));
    const rad = THREE.MathUtils.lerp(topRadius, ankleRadius, Math.pow(t, 0.85)) * muscle * topCap * bottomCap;
    // 后腿膝部微向后弯，猫腿自然优雅
    const zShift = isBack ? Math.sin(t * Math.PI) * 0.032 : -Math.sin(t * Math.PI) * 0.01;

    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = zShift + Math.sin(a) * rad * (isBack && t < 0.55 ? 1.15 : 1.04);
      positions.push(x, y, z);
      // v=1 对应腿顶（y=0），v=0 对应脚踝（对齐 createSiameseLegTexture 渐变方向）
      uvs.push(u, 1 - t);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s;
      const b = a + 1;
      const c = (r + 1) * (segs + 1) + s;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * 平滑圆润尾巴段（两端半球柔和过渡，深度套接相邻尾节，彻底消除糖葫芦圆球拼接感）。
 */
function createSmoothTailSegmentGeometry(
  rStart: number,
  rEnd: number,
  length: number,
  isTip: boolean,
  vStart: number,
  vEnd: number,
): THREE.BufferGeometry {
  const rings = 12;
  const segs = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const t = r / rings;
    // 从 -0.05 深度嵌套进上一节，尾部延伸至 length
    const z = THREE.MathUtils.lerp(-0.045, length, t);
    let rad = THREE.MathUtils.lerp(rStart, rEnd, t);
    if (r === 0) rad *= 0.88;
    if (isTip && t > 0.72) {
      const k = (t - 0.72) / 0.28;
      rad *= Math.sqrt(Math.max(0.002, 1 - k * k));
    }
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const a = u * Math.PI * 2;
      positions.push(Math.cos(a) * rad, Math.sin(a) * rad, z);
      uvs.push(u, THREE.MathUtils.lerp(vStart, vEnd, t));
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * (segs + 1) + s;
      const b = a + 1;
      const c = (r + 1) * (segs + 1) + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** 精致圆管猫嘴线（W 形甜美微翘微笑） */
function createCatMouthCurve(
  width: number,
  dip: number,
  outerLift: number,
  thickness: number,
): THREE.TubeGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-width, outerLift, 0.016),
    new THREE.Vector3(-width * 0.5, -dip, 0.004),
    new THREE.Vector3(0, dip * 0.42, -0.004),
    new THREE.Vector3(width * 0.5, -dip, 0.004),
    new THREE.Vector3(width, outerLift, 0.016),
  ]);
  return new THREE.TubeGeometry(curve, 18, thickness, 7, false);
}

/** 五只猫咪各自独有的精细解剖学参数（严格对照用户五张正/侧/背三视图） */
const CAT_SPECS: Record<CatId, CatAnatomySpec> = {
  // ── 01 柚子：圆滚短腿元气胖橘，桃子脸微发腮、琥珀大圆眼、张嘴露粉舌、虎斑粗翘尾 ──
  yuzi: {
    torso: {
      length: 1.06,
      width: 0.72,
      height: 0.58,
      centerY: 0.5,
      centerZ: 0.04,
      bellySag: 0.14,
      waistPinch: 0.02,
      chestBroad: 0.06,
      rumpRound: 0.1,
    },
    neck: { radiusTop: 0.24, radiusBottom: 0.29, height: 0.24, y: 0.65, z: -0.36, tiltX: 0.24 },
    head: {
      w: 0.82,
      h: 0.69,
      d: 0.73,
      cheekPuff: 0.14,
      chinTaper: 0.05,
      foreheadDoming: 0.08,
      muzzleWidth: 0.36,
      muzzleHeight: 0.19,
      muzzleDepth: 0.2,
      muzzleY: -0.1,
      muzzleZ: -0.31,
      muzzleTone: 'accent',
      noseSize: [0.085, 0.06, 0.06],
      noseY: -0.052,
      noseZ: -0.4,
      mouthKind: 'happy-open',
      whiskerColor: '#fff9ed',
      whiskerLen: 0.22,
    },
    eyes: {
      x: 0.165,
      y: 0.058,
      z: -0.315,
      rx: 0.105,
      ry: 0.11,
      bulge: 0.058,
      yawOut: 0.24,
      droopLid: 0.13,
      lashColor: '#5c2d10',
    },
    ears: {
      x: 0.25,
      y: 0.23,
      z: -0.01,
      width: 0.28,
      height: 0.3,
      depth: 0.17,
      tiltZ: 0.24,
      yawY: 0.18,
      outerTone: 'primary',
    },
    legs: {
      pivotY: 0.31,
      frontZ: -0.32,
      backZ: 0.34,
      x: 0.2,
      topRadius: 0.105,
      ankleRadius: 0.078,
      pawWidth: 0.19,
      pawHeight: 0.095,
      pawDepth: 0.22,
      upperTone: 'primary',
      pawTone: 'accent',
    },
    tail: {
      y: 0.56,
      z: 0.5,
      segments: [
        { length: 0.3, rStart: 0.095, rEnd: 0.09, rotX: 0.14, tone: 'tail-map', plume: 0 },
        { length: 0.29, rStart: 0.09, rEnd: 0.086, rotX: -0.38, tone: 'tail-map', plume: 0 },
        { length: 0.24, rStart: 0.086, rEnd: 0.078, rotX: -0.34, tone: 'tail-map', plume: 0 },
      ],
    },
    shadowSize: [1.46, 1.76],
    mouthFishPos: [0, -0.08, -0.55],
    pose: {
      spineRestZ: [0.04],
      spineRestY: [0.5],
      headRestY: 0.82,
      headRestZ: -0.5,
      tailRestY: 0.56,
      tailRestZ: 0.51,
      legY: 0.31,
      frontLegZ: -0.32,
      backLegZ: 0.34,
      legX: 0.2,
      stunOffsetY: 0.72,
    },
  },

  // ── 02 饭团：修长矫健黑白奶牛猫，右偏分酷刘海、后脑呆毛、V 领白胸兜、翠绿大眼、嘴角黑痣 ──
  fantuan: {
    torso: {
      length: 1.18,
      width: 0.54,
      height: 0.46,
      centerY: 0.58,
      centerZ: 0.06,
      bellySag: 0.04,
      waistPinch: 0.11,
      chestBroad: 0.09,
      rumpRound: 0.07,
    },
    neck: { radiusTop: 0.17, radiusBottom: 0.21, height: 0.28, y: 0.76, z: -0.4, tiltX: 0.18 },
    head: {
      w: 0.76,
      h: 0.64,
      d: 0.66,
      cheekPuff: 0.08,
      chinTaper: 0.14,
      foreheadDoming: 0.07,
      muzzleWidth: 0.32,
      muzzleHeight: 0.16,
      muzzleDepth: 0.18,
      muzzleY: -0.1,
      muzzleZ: -0.28,
      muzzleTone: 'accent',
      noseSize: [0.072, 0.052, 0.055],
      noseY: -0.054,
      noseZ: -0.365,
      mouthKind: 'smirk-mole',
      whiskerColor: '#f4f2ec',
      whiskerLen: 0.24,
    },
    eyes: {
      x: 0.155,
      y: 0.042,
      z: -0.285,
      rx: 0.104,
      ry: 0.106,
      bulge: 0.054,
      yawOut: 0.25,
      droopLid: 0.15,
      lashColor: '#12141a',
    },
    ears: {
      x: 0.24,
      y: 0.22,
      z: -0.01,
      width: 0.27,
      height: 0.34,
      depth: 0.16,
      tiltZ: 0.22,
      yawY: 0.16,
      outerTone: 'primary',
    },
    legs: {
      pivotY: 0.45,
      frontZ: -0.38,
      backZ: 0.42,
      x: 0.155,
      topRadius: 0.078,
      ankleRadius: 0.055,
      pawWidth: 0.145,
      pawHeight: 0.08,
      pawDepth: 0.185,
      upperTone: 'primary',
      pawTone: 'accent',
    },
    tail: {
      y: 0.62,
      z: 0.58,
      segments: [
        { length: 0.34, rStart: 0.068, rEnd: 0.062, rotX: 0.24, tone: 'primary', plume: 0 },
        { length: 0.34, rStart: 0.062, rEnd: 0.054, rotX: -0.34, tone: 'primary', plume: 0 },
        { length: 0.28, rStart: 0.054, rEnd: 0.044, rotX: -0.52, tone: 'primary', plume: 0 },
      ],
    },
    shadowSize: [1.34, 1.84],
    mouthFishPos: [0, -0.08, -0.51],
    pose: {
      spineRestZ: [0.06],
      spineRestY: [0.58],
      headRestY: 0.96,
      headRestZ: -0.52,
      tailRestY: 0.62,
      tailRestZ: 0.59,
      legY: 0.45,
      frontLegZ: -0.38,
      backLegZ: 0.42,
      legX: 0.155,
      stunOffsetY: 0.74,
    },
  },

  // ── 03 芋圆：超胖圆桶蓝灰英短，浑圆发腮大包子脸、半眯淡定琥珀金眼、短圆小耳与粗短尾 ──
  yuyuan: {
    torso: {
      length: 1.12,
      width: 0.92,
      height: 0.72,
      centerY: 0.53,
      centerZ: 0.05,
      bellySag: 0.22,
      waistPinch: -0.05,
      chestBroad: 0.06,
      rumpRound: 0.14,
    },
    neck: { radiusTop: 0.32, radiusBottom: 0.37, height: 0.2, y: 0.63, z: -0.36, tiltX: 0.22 },
    head: {
      w: 0.92,
      h: 0.76,
      d: 0.78,
      cheekPuff: 0.25,
      chinTaper: -0.04,
      foreheadDoming: 0.12,
      muzzleWidth: 0.4,
      muzzleHeight: 0.2,
      muzzleDepth: 0.19,
      muzzleY: -0.1,
      muzzleZ: -0.33,
      muzzleTone: 'primary',
      noseSize: [0.086, 0.06, 0.06],
      noseY: -0.046,
      noseZ: -0.425,
      mouthKind: 'calm-w',
      whiskerColor: '#dad6e6',
      whiskerLen: 0.2,
    },
    eyes: {
      x: 0.185,
      y: 0.055,
      z: -0.338,
      rx: 0.104,
      ry: 0.098,
      bulge: 0.056,
      yawOut: 0.22,
      droopLid: 0.44, // 标志性淡定半眯眼皮
      lashColor: '#565268',
    },
    ears: {
      x: 0.3,
      y: 0.26,
      z: -0.01,
      width: 0.24,
      height: 0.23,
      depth: 0.15,
      tiltZ: 0.28,
      yawY: 0.2,
      outerTone: 'primary',
    },
    legs: {
      pivotY: 0.27,
      frontZ: -0.32,
      backZ: 0.36,
      x: 0.255,
      topRadius: 0.125,
      ankleRadius: 0.102,
      pawWidth: 0.22,
      pawHeight: 0.095,
      pawDepth: 0.24,
      upperTone: 'primary',
      pawTone: 'primary',
    },
    tail: {
      y: 0.56,
      z: 0.55,
      segments: [
        { length: 0.23, rStart: 0.11, rEnd: 0.104, rotX: 0.18, tone: 'primary', plume: 0 },
        { length: 0.21, rStart: 0.104, rEnd: 0.096, rotX: -0.18, tone: 'primary', plume: 0 },
        { length: 0.17, rStart: 0.096, rEnd: 0.082, rotX: -0.22, tone: 'primary', plume: 0 },
      ],
    },
    shadowSize: [1.66, 1.88],
    mouthFishPos: [0, -0.09, -0.58],
    pose: {
      spineRestZ: [0.05],
      spineRestY: [0.53],
      headRestY: 0.78,
      headRestZ: -0.51,
      tailRestY: 0.56,
      tailRestZ: 0.56,
      legY: 0.27,
      frontLegZ: -0.32,
      backLegZ: 0.36,
      legX: 0.255,
      stunOffsetY: 0.78,
    },
  },

  // ── 04 栗子：优雅纤瘦重点色暹罗，超大深棕尖耳、亮天蓝宝眼、小 O 嘴、焦糖渐变大长腿 ──
  lizi: {
    torso: {
      length: 1.12,
      width: 0.44,
      height: 0.39,
      centerY: 0.58,
      centerZ: 0.06,
      bellySag: 0.01,
      waistPinch: 0.14,
      chestBroad: 0.08,
      rumpRound: 0.06,
    },
    neck: { radiusTop: 0.125, radiusBottom: 0.16, height: 0.32, y: 0.78, z: -0.39, tiltX: 0.16 },
    head: {
      w: 0.66,
      h: 0.58,
      d: 0.6,
      cheekPuff: 0.02,
      chinTaper: 0.22,
      foreheadDoming: 0.1,
      muzzleWidth: 0.25,
      muzzleHeight: 0.14,
      muzzleDepth: 0.17,
      muzzleY: -0.1,
      muzzleZ: -0.255,
      muzzleTone: 'secondary',
      noseSize: [0.064, 0.048, 0.05],
      noseY: -0.052,
      noseZ: -0.34,
      mouthKind: 'tiny-o',
      whiskerColor: '#efe1cc',
      whiskerLen: 0.22,
    },
    eyes: {
      x: 0.142,
      y: 0.036,
      z: -0.255,
      rx: 0.104,
      ry: 0.106,
      bulge: 0.052,
      yawOut: 0.26,
      droopLid: 0.12,
      lashColor: '#24140e',
    },
    ears: {
      x: 0.24,
      y: 0.2,
      z: -0.01,
      width: 0.31,
      height: 0.44, // 标志性大尖耳
      depth: 0.15,
      tiltZ: 0.36,
      yawY: 0.2,
      outerTone: 'secondary',
    },
    legs: {
      pivotY: 0.49,
      frontZ: -0.36,
      backZ: 0.42,
      x: 0.13,
      topRadius: 0.064,
      ankleRadius: 0.044,
      pawWidth: 0.125,
      pawHeight: 0.072,
      pawDepth: 0.165,
      upperTone: 'siamese-gradient',
      pawTone: 'secondary',
    },
    tail: {
      y: 0.63,
      z: 0.57,
      segments: [
        { length: 0.36, rStart: 0.052, rEnd: 0.046, rotX: 0.22, tone: 'tail-map', plume: 0 },
        { length: 0.36, rStart: 0.046, rEnd: 0.04, rotX: -0.32, tone: 'tail-map', plume: 0 },
        { length: 0.3, rStart: 0.04, rEnd: 0.032, rotX: -0.44, tone: 'tail-map', plume: 0 },
      ],
    },
    shadowSize: [1.2, 1.84],
    mouthFishPos: [0, -0.08, -0.49],
    pose: {
      spineRestZ: [0.06],
      spineRestY: [0.58],
      headRestY: 0.99,
      headRestZ: -0.5,
      tailRestY: 0.63,
      tailRestZ: 0.58,
      legY: 0.49,
      frontLegZ: -0.36,
      backLegZ: 0.42,
      legX: 0.13,
      stunOffsetY: 0.78,
    },
  },

  // ── 05 云朵（隐藏建模，不列入猫舍）：蓬松纯白长毛猫、波浪卷刘海、狮鬃大围脖、大羽毛扇尾、翠绿杏眼 ──
  yunduo: {
    torso: {
      length: 1.14,
      width: 0.72,
      height: 0.58,
      centerY: 0.56,
      centerZ: 0.05,
      bellySag: 0.12,
      waistPinch: 0.02,
      chestBroad: 0.14,
      rumpRound: 0.11,
    },
    neck: { radiusTop: 0.25, radiusBottom: 0.32, height: 0.26, y: 0.73, z: -0.38, tiltX: 0.2 },
    head: {
      w: 0.8,
      h: 0.68,
      d: 0.7,
      cheekPuff: 0.14,
      chinTaper: 0.08,
      foreheadDoming: 0.08,
      muzzleWidth: 0.33,
      muzzleHeight: 0.17,
      muzzleDepth: 0.19,
      muzzleY: -0.1,
      muzzleZ: -0.3,
      muzzleTone: 'accent',
      noseSize: [0.075, 0.054, 0.056],
      noseY: -0.054,
      noseZ: -0.385,
      mouthKind: 'gentle-smile',
      whiskerColor: '#e7dfd4',
      whiskerLen: 0.23,
    },
    eyes: {
      x: 0.16,
      y: 0.048,
      z: -0.305,
      rx: 0.104,
      ry: 0.102,
      bulge: 0.054,
      yawOut: 0.24,
      droopLid: 0.15,
      lashColor: '#4a433d',
    },
    ears: {
      x: 0.25,
      y: 0.23,
      z: -0.01,
      width: 0.28,
      height: 0.33,
      depth: 0.16,
      tiltZ: 0.25,
      yawY: 0.18,
      outerTone: 'primary',
    },
    legs: {
      pivotY: 0.38,
      frontZ: -0.35,
      backZ: 0.39,
      x: 0.2,
      topRadius: 0.104,
      ankleRadius: 0.082,
      pawWidth: 0.185,
      pawHeight: 0.09,
      pawDepth: 0.215,
      upperTone: 'primary',
      pawTone: 'accent',
    },
    tail: {
      y: 0.62,
      z: 0.55,
      segments: [
        { length: 0.33, rStart: 0.108, rEnd: 0.122, rotX: 0.12, tone: 'primary', plume: 1 },
        { length: 0.33, rStart: 0.122, rEnd: 0.128, rotX: -0.44, tone: 'primary', plume: 1.25 },
        { length: 0.29, rStart: 0.128, rEnd: 0.095, rotX: -0.52, tone: 'accent', plume: 1.05 },
      ],
    },
    shadowSize: [1.56, 1.88],
    mouthFishPos: [0, -0.08, -0.54],
    pose: {
      spineRestZ: [0.05],
      spineRestY: [0.56],
      headRestY: 0.9,
      headRestZ: -0.5,
      tailRestY: 0.62,
      tailRestZ: 0.56,
      legY: 0.38,
      frontLegZ: -0.35,
      backLegZ: 0.39,
      legX: 0.2,
      stunOffsetY: 0.76,
    },
  },
};

/**
 * 构建五只精细化猫咪模型之一（正面朝 -Z，四爪底面精准落在 y = 0）：
 * - 一体化雕塑躯干（消除毛毛虫节段）+ 雕塑无接缝猫头骨（自然发腮/瓜子脸）
 * - 嵌入式水润高占比虹膜眼珠 + 紧贴薄弧眼睑 + 柔圆立体耳廓
 * - 各自专属配件（饭团偏分酷刘海/呆毛/嘴角痣、云朵波浪刘海/双层狮鬃大围脖/大羽毛扇尾、
 *   柚子虎斑环纹与元气粉舌笑、栗子大尖耳与焦糖重点色渐变腿、芋圆半眯金眼蓝灰大圆团）
 * - 全部兼容上墙防盗网连续蛇形变身与高速变白闪电特效，并拥有完整自释放机制。
 */
export function createDetailedCatModel(catId: CatId, mats: MaterialLibrary): CatRig {
  if (catId === 'yuzi' || catId === 'lizi' || catId === 'fantuan' || catId === 'yuyuan') {
    const glbRig = createYuziGlbCatRig(mats, catId);
    if (glbRig) return glbRig;
  }
  const def = getCatDefinition(catId);
  const spec = CAT_SPECS[catId];
  const pal = def.palette;

  const geo = new GeometryTracker();
  const textures = createCatTextureBundle(catId);
  const ownedMaterials: THREE.Material[] = [];
  const lightningEntries: LightningMatEntry[] = [];

  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // 纯白长毛猫云朵加极轻暖白自发光，保证在阴影面同样洁白蓬松不发脏灰
  const softWhiteEmissive = catId === 'yunduo' ? '#f5efe6' : '#000000';
  const softWhiteEmitInt = catId === 'yunduo' ? 0.14 : 0;

  const makeCoatMat = (
    colorHex: string,
    map: THREE.Texture | null,
    targetHex: THREE.Color,
    emissiveScale = 1,
    roughness = 0.85,
  ): THREE.MeshStandardMaterial => {
    const m = trackMat(
      new THREE.MeshStandardMaterial({
        color: colorHex,
        map: map ?? undefined,
        roughness,
        metalness: 0.02,
        emissive: softWhiteEmissive,
        emissiveIntensity: softWhiteEmitInt,
      }),
    );
    lightningEntries.push({
      mat: m,
      base: new THREE.Color(colorHex),
      target: targetHex,
      emissiveScale,
      baseEmissive: new THREE.Color(softWhiteEmissive),
      baseEmissiveIntensity: softWhiteEmitInt,
    });
    return m;
  };

  // 角色独享材质表（热切换与闪电变白零串色）
  const headMat = makeCoatMat('#ffffff', textures.headMap, LIGHTNING_WHITE, 1.0, 0.86);
  const bodyMat = makeCoatMat('#ffffff', textures.bodyMap, LIGHTNING_WHITE, 1.0, 0.86);
  const primaryFurMat = makeCoatMat('#ffffff', textures.furPrimary, LIGHTNING_WHITE, 1.0, 0.86);
  const secondaryFurMat = makeCoatMat('#ffffff', textures.furSecondary, LIGHTNING_STRIPE_WHITE, 0.9, 0.86);
  const accentMat = makeCoatMat(pal.accent, null, LIGHTNING_WHITE, 0.88, 0.88);
  const tailCoatMat = textures.tailMap
    ? makeCoatMat('#ffffff', textures.tailMap, LIGHTNING_WHITE, 0.95, 0.86)
    : primaryFurMat;
  const siameseLegMat = textures.legPointMap
    ? makeCoatMat('#ffffff', textures.legPointMap, LIGHTNING_WHITE, 0.95, 0.84)
    : primaryFurMat;
  const innerEarMat = makeCoatMat(pal.innerEar, null, LIGHTNING_STRIPE_WHITE, 0.72, 0.88);
  const noseMat = makeCoatMat(pal.nose, null, LIGHTNING_STRIPE_WHITE, 0.45, 0.52);

  // 眼睑与毛发同色（贴合脸部，彻底消除违和黑框）
  const lidBaseHex =
    catId === 'lizi'
      ? '#44281d'
      : catId === 'fantuan'
        ? '#20232b'
        : catId === 'yuyuan'
          ? '#8b879d'
          : catId === 'yunduo'
            ? '#f7f3ec'
            : '#df7d27';
  const eyelidMat = makeCoatMat(lidBaseHex, null, LIGHTNING_WHITE, 0.85, 0.86);

  const lashMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.eyes.lashColor, roughness: 0.65, metalness: 0 }),
  );
  const mouthDarkMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#4c1d22', roughness: 0.75, metalness: 0 }),
  );
  const tongueMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f07b8a', roughness: 0.58, metalness: 0 }),
  );
  const whiskerMat = trackMat(
    new THREE.MeshStandardMaterial({ color: spec.head.whiskerColor, roughness: 0.5, metalness: 0.04 }),
  );
  const eyeLeftMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.eyeLeft,
      roughness: 0.14,
      metalness: 0.05,
    }),
  );
  const eyeRightMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.eyeRight,
      roughness: 0.14,
      metalness: 0.05,
    }),
  );
  const boostTrailMat = trackMat(mats.boostTrail.clone());

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skeleton = new CatSkeletonRig();
  bodyGroup.add(skeleton.root);
  const electrocuteExclude = new Set<THREE.Material>([boostTrailMat]);

  const shadowDisc = createContactShadowMesh(mats, geo, spec.shadowSize[0], spec.shadowSize[1]);
  root.add(shadowDisc);

  // ── 1. 一体化雕塑躯干（放在 spineSegments[0]，地面丝滑圆润，上墙丝滑隐去交接连续蛇身） ──
  const torsoSeg = new THREE.Group();
  torsoSeg.position.set(0, spec.torso.centerY, spec.torso.centerZ);
  const torsoMesh = new THREE.Mesh(geo.track(createSculptedTorsoGeometry(spec.torso)), bodyMat);
  torsoSeg.add(torsoMesh);

  // 柔和颈部平滑过渡（挂在 torsoSeg 内，变形为蛇身时一并平滑收起）
  const neckMesh = new THREE.Mesh(
    geo.track(new THREE.CylinderGeometry(spec.neck.radiusTop, spec.neck.radiusBottom, spec.neck.height, 18)),
    catId === 'fantuan' ? primaryFurMat : bodyMat,
  );
  neckMesh.position.set(0, spec.neck.y - spec.torso.centerY, spec.neck.z - spec.torso.centerZ);
  neckMesh.rotation.x = spec.neck.tiltX;
  torsoSeg.add(neckMesh);

  // 02 饭团：胸口柔和贴体小白绒毛簇（顺着 UV 白 V 领自然增加蓬松层次，绝不突兀）
  if (catId === 'fantuan') {
    const chestFluffGeo = geo.track(createCurvedTuftGeometry(0.18, 0.075, 0, -0.03, 0.65, 7, 8));
    const centerFluff = new THREE.Mesh(chestFluffGeo, accentMat);
    centerFluff.position.set(0, 0.06, -spec.torso.length * 0.44);
    centerFluff.rotation.x = Math.PI - 0.25;
    torsoSeg.add(centerFluff);
    for (const s of [-1, 1] as const) {
      const sideFluff = new THREE.Mesh(chestFluffGeo, accentMat);
      sideFluff.position.set(s * 0.09, 0.09, -spec.torso.length * 0.42);
      sideFluff.rotation.set(Math.PI - 0.2, 0, s * 0.25);
      sideFluff.scale.setScalar(0.8);
      torsoSeg.add(sideFluff);
    }
  }

  // 05 云朵：标志性双层环颈狮鬃大围脖 + 柔和披肩长毛层次
  if (catId === 'yunduo') {
    const ruffRingGeo = geo.track(createCurvedTuftGeometry(0.32, 0.12, 0, -0.05, 0.72, 8, 10));
    // 前胸主围脖（5 缕自然向下微微外扬）
    const frontRuffs: Array<{ x: number; y: number; z: number; rx: number; rz: number; sc: number }> = [
      { x: 0, y: 0.16, z: -0.45, rx: Math.PI - 0.18, rz: 0, sc: 1.18 },
      { x: -0.15, y: 0.18, z: -0.41, rx: Math.PI - 0.14, rz: -0.28, sc: 1.04 },
      { x: 0.15, y: 0.18, z: -0.41, rx: Math.PI - 0.14, rz: 0.28, sc: 1.04 },
      { x: -0.27, y: 0.19, z: -0.32, rx: Math.PI - 0.1, rz: -0.48, sc: 0.94 },
      { x: 0.27, y: 0.19, z: -0.32, rx: Math.PI - 0.1, rz: 0.48, sc: 0.94 },
    ];
    for (const rf of frontRuffs) {
      const tuft = new THREE.Mesh(ruffRingGeo, accentMat);
      tuft.position.set(rf.x, rf.y, rf.z);
      tuft.rotation.set(rf.rx, 0, rf.rz);
      tuft.scale.setScalar(rf.sc);
      torsoSeg.add(tuft);
    }
    // 颈后与肩背顺滑长毛披风（让侧面与背面同样蓬松华丽）
    const capeGeo = geo.track(createCurvedTuftGeometry(0.34, 0.13, 0, 0.08, 0.65, 8, 10));
    for (const s of [-1, 0, 1] as const) {
      const cape = new THREE.Mesh(capeGeo, primaryFurMat);
      cape.position.set(s * 0.22, 0.2, -0.22);
      cape.rotation.set(1.18, s * 0.35, -s * 0.3);
      cape.scale.setScalar(s === 0 ? 1.1 : 0.96);
      torsoSeg.add(cape);
    }
    // 两侧柔软长毛下摆裙毛（沿着体侧平滑贴身垂落）
    const skirtGeo = geo.track(createCurvedTuftGeometry(0.28, 0.11, 0, 0.09, 0.62, 7, 8));
    for (const s of [-1, 1] as const) {
      for (const zPos of [-0.08, 0.18]) {
        const skirt = new THREE.Mesh(skirtGeo, primaryFurMat);
        skirt.position.set(s * 0.34, -0.02, zPos);
        skirt.rotation.set(Math.PI - 0.45, 0, s * 0.22);
        torsoSeg.add(skirt);
      }
    }
  }

  bodyGroup.add(torsoSeg);
  const spineSegments: THREE.Group[] = [torsoSeg];

  // ── 2. 连续蛇身（上墙穿防盗网时替换躯干、四肢与尾巴） ──
  const snakeBody = new SnakeBody(geo);
  bodyGroup.add(snakeBody.mesh);

  // ── 3. 一体化雕塑头部（自然发腮/瓜子脸，彻底无丸子拼接缝） ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, spec.pose.headRestY, spec.pose.headRestZ);
  bodyGroup.add(headGroup);

  const headMesh = new THREE.Mesh(geo.track(createSculptedHeadGeometry(spec.head)), headMat);
  headGroup.add(headMesh);

  // 饱满柔和双瓣猫吻垫（嘴套）
  const muzzleMat =
    spec.head.muzzleTone === 'accent'
      ? accentMat
      : spec.head.muzzleTone === 'secondary'
        ? secondaryFurMat
        : primaryFurMat;
  const padGeo = geo.track(
    softVolume(
      spec.head.muzzleWidth * 0.56,
      spec.head.muzzleHeight * 0.88,
      spec.head.muzzleDepth * 0.88,
      0.88,
      16,
    ),
  );
  for (const s of [-1, 1] as const) {
    const pad = new THREE.Mesh(padGeo, muzzleMat);
    pad.position.set(s * spec.head.muzzleWidth * 0.24, spec.head.muzzleY - 0.004, spec.head.muzzleZ);
    headGroup.add(pad);
  }
  // 柔和下巴衬托
  const chinMesh = new THREE.Mesh(
    geo.track(
      softVolume(
        spec.head.muzzleWidth * 0.54,
        spec.head.muzzleHeight * 0.56,
        spec.head.muzzleDepth * 0.72,
        0.9,
        14,
      ),
    ),
    muzzleMat,
  );
  chinMesh.position.set(0, spec.head.muzzleY - spec.head.muzzleHeight * 0.42, spec.head.muzzleZ + 0.032);
  headGroup.add(chinMesh);

  // 精致圆润三角小鼻头
  const nose = new THREE.Mesh(
    geo.track(softVolume(spec.head.noseSize[0], spec.head.noseSize[1], spec.head.noseSize[2], 0.84, 14)),
    noseMat,
  );
  nose.position.set(0, spec.head.noseY, spec.head.noseZ);
  headGroup.add(nose);

  // ── 角色专属表情嘴巴 ──
  const mouthZ = spec.head.noseZ + 0.008;
  let dynamicMouthGroup: THREE.Group | null = null;
  if (spec.head.mouthKind === 'happy-open') {
    // 01 柚子：默认甜美闭合微笑上唇，仅在喵叫/吃鱼时动态展开口腔与小粉舌
    const smileLine = new THREE.Mesh(geo.track(createCatMouthCurve(0.115, 0.022, 0.012, 0.009)), lashMat);
    smileLine.position.set(0, spec.head.noseY - 0.048, mouthZ - 0.005);
    headGroup.add(smileLine);

    dynamicMouthGroup = new THREE.Group();
    dynamicMouthGroup.position.set(0, spec.head.noseY - 0.052, mouthZ);
    dynamicMouthGroup.visible = false;
    dynamicMouthGroup.scale.set(1, 0.02, 1);

    const cavity = new THREE.Mesh(geo.track(softVolume(0.14, 0.11, 0.075, 0.88, 14)), mouthDarkMat);
    cavity.position.set(0, -0.036, 0.014);
    dynamicMouthGroup.add(cavity);

    const tongue = new THREE.Mesh(geo.track(softVolume(0.095, 0.052, 0.068, 0.9, 12)), tongueMat);
    tongue.position.set(0, -0.06, -0.004);
    tongue.rotation.x = 0.25;
    dynamicMouthGroup.add(tongue);
    headGroup.add(dynamicMouthGroup);
  } else if (spec.head.mouthKind === 'smirk-mole') {
    // 02 饭团：自信微翘纤细猫嘴 + 右嘴角小黑痣
    const smile = new THREE.Mesh(geo.track(createCatMouthCurve(0.115, 0.02, 0.022, 0.008)), lashMat);
    smile.position.set(0, spec.head.noseY - 0.046, mouthZ - 0.002);
    headGroup.add(smile);

    const mole = new THREE.Mesh(geo.track(new THREE.SphereGeometry(0.014, 10, 8)), lashMat);
    mole.position.set(0.145, spec.head.noseY - 0.036, mouthZ + 0.026);
    headGroup.add(mole);
  } else if (spec.head.mouthKind === 'calm-w') {
    // 03 芋圆：温厚淡定纤细 ω 嘴线
    const calm = new THREE.Mesh(geo.track(createCatMouthCurve(0.11, 0.024, 0.005, 0.0085)), lashMat);
    calm.position.set(0, spec.head.noseY - 0.05, mouthZ - 0.004);
    headGroup.add(calm);
  } else if (spec.head.mouthKind === 'tiny-o') {
    // 04 栗子：精致娇小惊讶小 O 嘴
    const oOuter = new THREE.Mesh(geo.track(new THREE.TorusGeometry(0.026, 0.007, 8, 16)), lashMat);
    oOuter.position.set(0, spec.head.noseY - 0.064, mouthZ + 0.002);
    const oInner = new THREE.Mesh(geo.track(new THREE.SphereGeometry(0.024, 10, 8)), tongueMat);
    oInner.scale.set(1, 1.05, 0.5);
    oInner.position.set(0, spec.head.noseY - 0.064, mouthZ + 0.009);
    headGroup.add(oOuter, oInner);
  } else {
    // 05 云朵：柔甜粉嫩小微笑嘴
    const smile = new THREE.Mesh(geo.track(createCatMouthCurve(0.105, 0.018, 0.016, 0.008)), noseMat);
    smile.position.set(0, spec.head.noseY - 0.046, mouthZ - 0.003);
    headGroup.add(smile);
  }

  // ── 4. 嵌入式水润高占比虹膜眼珠 + 紧贴薄弧眼睑（侧面零浮空、眼神温柔自然不压眉） ──
  const eyeDomeGeo = geo.track(createEyeDomeGeometry(spec.eyes.rx, spec.eyes.ry, spec.eyes.bulge));
  const hasHeavyLid = spec.eyes.droopLid >= 0.25;
  const lidShellGeo = hasHeavyLid
    ? geo.track(createEyelidShellGeometry(spec.eyes.rx, spec.eyes.ry, spec.eyes.bulge, spec.eyes.droopLid))
    : null;
  // 顺着眼球上圆弧自然走线的纤细温柔睫毛（告别生硬倒八字）
  const lashYMid = hasHeavyLid
    ? spec.eyes.ry * (1 - spec.eyes.droopLid * 1.92) + 0.01
    : spec.eyes.ry * 0.94;
  const lashYEdge = hasHeavyLid ? lashYMid - 0.012 : spec.eyes.ry * 0.42;
  const lashArcCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-spec.eyes.rx * 0.92, lashYEdge, -spec.eyes.bulge * 0.32),
    new THREE.Vector3(-spec.eyes.rx * 0.48, THREE.MathUtils.lerp(lashYEdge, lashYMid, 0.8), -spec.eyes.bulge * 0.88),
    new THREE.Vector3(0, lashYMid, -spec.eyes.bulge - 0.012),
    new THREE.Vector3(spec.eyes.rx * 0.48, THREE.MathUtils.lerp(lashYEdge, lashYMid, 0.8), -spec.eyes.bulge * 0.88),
    new THREE.Vector3(spec.eyes.rx * 0.92, lashYEdge, -spec.eyes.bulge * 0.32),
  ]);
  const lashArcGeo = geo.track(new THREE.TubeGeometry(lashArcCurve, 16, 0.006, 6, false));

  const eyes: THREE.Object3D[] = [];
  for (const side of [-1, 1] as const) {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * spec.eyes.x, spec.eyes.y, spec.eyes.z);
    // 顺着头骨前曲面外偏角度，确保从正面和侧面看眼珠都稳稳嵌在眼窝里
    eyeGroup.rotation.y = -side * spec.eyes.yawOut;

    const irisDome = new THREE.Mesh(eyeDomeGeo, side < 0 ? eyeLeftMat : eyeRightMat);
    eyeGroup.add(irisDome);

    if (lidShellGeo) {
      const upperLid = new THREE.Mesh(lidShellGeo, eyelidMat);
      eyeGroup.add(upperLid);
    }

    const lash = new THREE.Mesh(lashArcGeo, lashMat);
    eyeGroup.add(lash);

    headGroup.add(eyeGroup);
    eyes.push(eyeGroup);
  }

  // ── 5. 精致纤细小胡须（左右各三根） ──
  const whiskerGeo = geo.track(new THREE.CylinderGeometry(0.0045, 0.0025, spec.head.whiskerLen, 5));
  whiskerGeo.rotateZ(Math.PI / 2);
  const whiskerBaseX = spec.head.w * 0.39;
  for (const s of [-1, 1] as const) {
    for (let w = 0; w < 3; w++) {
      const whisker = new THREE.Mesh(whiskerGeo, whiskerMat);
      whisker.position.set(s * whiskerBaseX, spec.head.muzzleY + 0.015 - w * 0.036, spec.head.muzzleZ + 0.05);
      whisker.rotation.y = s * (0.28 + w * 0.06);
      whisker.rotation.z = s * (0.14 - w * 0.13);
      headGroup.add(whisker);
    }
  }

  // ── 6. 角色专属头部发型 / 颊毛精细雕塑 ──
  if (catId === 'fantuan') {
    // 02 饭团：标志性右偏分蓬松黑斜刘海（自然斜掠覆盖左额角）+ 后脑呆毛
    const bangsGroup = new THREE.Group();
    bangsGroup.position.set(-0.02, 0.25, -0.2);
    const bangSpecs: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      len: number;
      rad: number;
      bx: number;
      bz: number;
    }> = [
      { pos: [0.08, 0.03, -0.02], rot: [-0.26, 0.18, 1.08], len: 0.36, rad: 0.088, bx: -0.07, bz: -0.08 },
      { pos: [0.02, 0.06, 0.01], rot: [-0.18, 0.1, 0.88], len: 0.32, rad: 0.078, bx: -0.05, bz: -0.06 },
      { pos: [-0.08, 0.05, -0.01], rot: [-0.3, -0.1, 1.24], len: 0.28, rad: 0.068, bx: -0.05, bz: -0.07 },
      { pos: [0.14, 0.02, 0.04], rot: [-0.1, 0.26, 0.62], len: 0.22, rad: 0.058, bx: -0.03, bz: -0.03 },
    ];
    for (const b of bangSpecs) {
      const m = new THREE.Mesh(geo.track(createCurvedTuftGeometry(b.len, b.rad, b.bx, b.bz, 0.62)), secondaryFurMat);
      m.position.set(b.pos[0], b.pos[1], b.pos[2]);
      m.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
      bangsGroup.add(m);
    }
    headGroup.add(bangsGroup);

    // 头顶偏后一撮俏皮小呆毛（三视图背面清晰可见）
    for (const s of [-1, 0, 1] as const) {
      const cowlick = new THREE.Mesh(
        geo.track(createCurvedTuftGeometry(0.18 - Math.abs(s) * 0.03, 0.048, s * 0.03, 0.04, 0.68)),
        secondaryFurMat,
      );
      cowlick.position.set(s * 0.045, 0.28, 0.06);
      cowlick.rotation.set(-0.28, 0, -s * 0.26);
      headGroup.add(cowlick);
    }
  } else if (catId === 'yunduo') {
    // 05 云朵：额顶优雅 S 形波浪白刘海 + 柔和顺贴下垂的长毛颊缘（自然蓬松，绝不水平横插！）
    const waveGroup = new THREE.Group();
    waveGroup.position.set(0.02, 0.24, -0.22);
    const waveSpecs: Array<{
      pos: [number, number, number];
      rot: [number, number, number];
      len: number;
      rad: number;
      bx: number;
      bz: number;
    }> = [
      { pos: [-0.04, 0.02, -0.02], rot: [-0.28, -0.15, -1.02], len: 0.35, rad: 0.088, bx: 0.08, bz: -0.08 },
      { pos: [0.02, 0.06, 0.02], rot: [-0.15, 0.05, -0.78], len: 0.3, rad: 0.076, bx: 0.06, bz: -0.05 },
      { pos: [-0.12, 0.01, -0.01], rot: [-0.22, -0.25, -0.62], len: 0.22, rad: 0.06, bx: 0.04, bz: -0.05 },
    ];
    for (const w of waveSpecs) {
      const m = new THREE.Mesh(geo.track(createCurvedTuftGeometry(w.len, w.rad, w.bx, w.bz, 0.68)), accentMat);
      m.position.set(w.pos[0], w.pos[1], w.pos[2]);
      m.rotation.set(w.rot[0], w.rot[1], w.rot[2]);
      waveGroup.add(m);
    }
    headGroup.add(waveGroup);

    // 顺着脸颊两侧微微垂落的柔软白绒毛簇（自然包出温柔心形长毛脸轮廓）
    const cheekFurGeo = geo.track(createCurvedTuftGeometry(0.24, 0.082, 0, -0.02, 0.66, 7, 8));
    for (const s of [-1, 1] as const) {
      const upperCheek = new THREE.Mesh(cheekFurGeo, primaryFurMat);
      upperCheek.position.set(s * 0.32, -0.02, -0.08);
      upperCheek.rotation.set(Math.PI - 0.16, s * 0.24, s * 0.42);
      headGroup.add(upperCheek);

      const lowerCheek = new THREE.Mesh(cheekFurGeo, accentMat);
      lowerCheek.position.set(s * 0.27, -0.14, -0.1);
      lowerCheek.rotation.set(Math.PI - 0.1, s * 0.18, s * 0.26);
      lowerCheek.scale.setScalar(0.88);
      headGroup.add(lowerCheek);
    }
  }

  // ── 7. 柔圆立体猫耳廓（高速蛇形冲刺时顺势后压） ──
  const earOuterMat = spec.ears.outerTone === 'secondary' ? secondaryFurMat : primaryFurMat;
  const earOuterGeo = geo.track(createSculptedEarGeometry(spec.ears.width, spec.ears.height, spec.ears.depth, false));
  const earInnerGeo = geo.track(
    createSculptedEarGeometry(spec.ears.width * 0.62, spec.ears.height * 0.72, spec.ears.depth * 0.5, true),
  );
  const ears: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Group();
    ear.position.set(side * spec.ears.x, spec.ears.y, spec.ears.z);
    ear.rotation.z = -side * spec.ears.tiltZ;
    ear.rotation.y = side * spec.ears.yawY;
    const outer = new THREE.Mesh(earOuterGeo, earOuterMat);
    const inner = new THREE.Mesh(earInnerGeo, innerEarMat);
    inner.position.set(0, spec.ears.height * 0.06, -spec.ears.depth * 0.24);
    ear.add(outer, inner);

    if (catId === 'yunduo') {
      const earTuft = new THREE.Mesh(
        geo.track(createCurvedTuftGeometry(0.16, 0.044, side * 0.03, -0.02, 0.65)),
        accentMat,
      );
      earTuft.position.set(-side * 0.04, 0.08, -0.04);
      earTuft.rotation.set(-0.22, 0, -side * 0.55);
      ear.add(earTuft);
    }

    headGroup.add(ear);
    ears.push(ear);
  }

  // ── 9. 平滑曲线四肢与圆润三趾梅花爪（脚底严格落在 y = 0） ──
  const legUpperMat = spec.legs.upperTone === 'siamese-gradient' ? siameseLegMat : primaryFurMat;
  const pawMat =
    spec.legs.pawTone === 'accent'
      ? accentMat
      : spec.legs.pawTone === 'secondary'
        ? secondaryFurMat
        : primaryFurMat;
  const legShaftHeight = Math.max(0.16, spec.legs.pivotY - spec.legs.pawHeight * 0.52);
  const frontLegGeo = geo.track(
    createSculptedLegGeometry(spec.legs.topRadius, spec.legs.ankleRadius, legShaftHeight, false),
  );
  const backLegGeo = geo.track(
    createSculptedLegGeometry(spec.legs.topRadius * 1.12, spec.legs.ankleRadius, legShaftHeight, true),
  );
  const pawBaseGeo = geo.track(
    softVolume(spec.legs.pawWidth, spec.legs.pawHeight, spec.legs.pawDepth, 0.88, 14),
  );
  const toeGeo = geo.track(
    softVolume(spec.legs.pawWidth * 0.34, spec.legs.pawHeight * 0.78, spec.legs.pawDepth * 0.42, 0.9, 10),
  );

  const buildLeg = (x: number, z: number, isBack: boolean): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, spec.legs.pivotY, z);

    const upper = new THREE.Mesh(isBack ? backLegGeo : frontLegGeo, legUpperMat);
    pivot.add(upper);

    const pawY = -spec.legs.pivotY + spec.legs.pawHeight * 0.5;
    const paw = new THREE.Mesh(pawBaseGeo, pawMat);
    paw.position.set(0, pawY, -0.02);
    pivot.add(paw);

    for (const tx of [-1, 0, 1] as const) {
      const toe = new THREE.Mesh(toeGeo, pawMat);
      toe.position.set(
        tx * spec.legs.pawWidth * 0.28,
        pawY - spec.legs.pawHeight * 0.08,
        -spec.legs.pawDepth * 0.43 - (tx === 0 ? 0.014 : 0),
      );
      pivot.add(toe);
    }

    bodyGroup.add(pivot);
    return pivot;
  };

  const legs = {
    fl: buildLeg(-spec.legs.x, spec.legs.frontZ, false),
    fr: buildLeg(spec.legs.x, spec.legs.frontZ, false),
    bl: buildLeg(-spec.legs.x * 1.04, spec.legs.backZ, true),
    br: buildLeg(spec.legs.x * 1.04, spec.legs.backZ, true),
  };

  // ── 10. 三段深度重叠平滑弧形尾（优雅后伸再微翘，彻底告别糖葫芦） ──
  const tailRoot = new THREE.Group();
  tailRoot.position.set(0, spec.tail.y, spec.tail.z);
  bodyGroup.add(tailRoot);

  const tailSegments: THREE.Group[] = [];
  let tailParent: THREE.Object3D = tailRoot;
  const totalTailLen = spec.tail.segments.reduce((acc, s) => acc + s.length, 0) || 1;
  let accLen = 0;

  for (let i = 0; i < spec.tail.segments.length; i++) {
    const ts = spec.tail.segments[i];
    const seg = new THREE.Group();
    if (i > 0) {
      // 略微内缩衔接，彻底消除旋转弯折时的缝隙
      seg.position.set(0, 0, spec.tail.segments[i - 1].length * 0.9);
    }
    seg.rotation.x = ts.rotX;

    const vStart = accLen / totalTailLen;
    accLen += ts.length;
    const vEnd = accLen / totalTailLen;

    const segMat =
      ts.tone === 'tail-map'
        ? tailCoatMat
        : ts.tone === 'accent'
          ? accentMat
          : ts.tone === 'secondary'
            ? secondaryFurMat
            : primaryFurMat;

    const segMesh = new THREE.Mesh(
      geo.track(
        createSmoothTailSegmentGeometry(
          ts.rStart,
          ts.rEnd,
          ts.length,
          i === spec.tail.segments.length - 1,
          vStart,
          vEnd,
        ),
      ),
      segMat,
    );
    seg.add(segMesh);

    // 05 云朵：大羽毛扇华丽蓬松白长尾羽簇
    if (ts.plume > 0) {
      const plumeGeo = geo.track(
        createCurvedTuftGeometry(ts.length * 1.05, ts.rStart * 0.92 * ts.plume, 0, 0.08, 0.62, 7, 8),
      );
      for (const side of [-1, 0, 1] as const) {
        const plume = new THREE.Mesh(plumeGeo, i === 2 ? accentMat : primaryFurMat);
        plume.position.set(side * ts.rStart * 0.42, side === 0 ? ts.rStart * 0.35 : -0.02, ts.length * 0.16);
        plume.rotation.set(Math.PI * 0.44, side * 0.22, -side * 0.3);
        seg.add(plume);
      }
    }

    tailParent.add(seg);
    tailParent = seg;
    tailSegments.push(seg);
  }

  // ── 11. 眩晕金星环、闪电光轨尾迹与 3D 锯齿闪电电弧 ──
  const stunGroup = new THREE.Group();
  stunGroup.position.set(0, spec.pose.headRestY + spec.pose.stunOffsetY, spec.pose.headRestZ + 0.08);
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

  enableShadows(bodyGroup, true, true);
  enableShadows(stunGroup, false, false);
  enableShadows(boostTrail, false, false);
  enableShadows(lightningGroup, false, false);

  // 预分配蛇身与闪电颜色缓存（零每帧 GC）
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
    const whiten = Math.pow(lt, 0.85);
    const emitInt = lt * lt * (catId === 'fantuan' ? 0.25 : 1.15);
    tmpEmissive.copy(lightningColor);

    for (const entry of lightningEntries) {
      entry.mat.color.copy(entry.base).lerp(lightningColor, whiten);
      if (lt > 0.01) {
        entry.mat.emissive.copy(entry.baseEmissive).lerp(tmpEmissive, Math.min(1, lt * 1.4));
        entry.mat.emissiveIntensity = Math.max(entry.baseEmissiveIntensity, emitInt * entry.emissiveScale);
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

  const mouthItems = createMouthItems(mats, headGroup, spec.mouthFishPos, 1.26);
  const electrocuteCoat = new ElectrocuteCoatController(ownedMaterials, electrocuteExclude);
  return {
    catId,
    root,
    bodyGroup,
    spineSegments,
    headGroup,
    ears,
    eyes,
    tailRoot,
    tailSegments,
    tailRestRotX: spec.tail.segments.map((s) => s.rotX),
    snakeBody,
    legs,
    paws: new CatPawRig(bodyGroup, legs, {
      fl: new THREE.Vector3(legs.fl.position.x, 0, spec.legs.frontZ - 0.02),
      fr: new THREE.Vector3(legs.fr.position.x, 0, spec.legs.frontZ - 0.02),
      bl: new THREE.Vector3(legs.bl.position.x, 0, spec.legs.backZ - 0.02),
      br: new THREE.Vector3(legs.br.position.x, 0, spec.legs.backZ - 0.02),
    }),
    ...mouthItems,
    stunGroup,
    boostTrail,
    boostTrailMat,
    lightningGroup,
    lightningBolts,
    shadowDisc,
    pose: spec.pose,
    applyLightning,
    setElectrocute: (intensity, phase, reduceFlashing) => electrocuteCoat.apply(intensity, phase, skeleton, reduceFlashing),
    setMouthOpen: dynamicMouthGroup
      ? (rawOpen: number) => {
          const open = Math.max(0, Math.min(1, Number.isFinite(rawOpen) ? rawOpen : 0));
          dynamicMouthGroup!.visible = open >= 0.05;
          dynamicMouthGroup!.scale.set(0.86 + open * 0.14, Math.max(0.02, open), 0.7 + open * 0.3);
        }
      : undefined,
    disposeCoat() {
      skeleton.dispose();
      snakeBody.dispose();
      textures.dispose();
      for (const m of ownedMaterials) m.dispose();
      geo.dispose();
    },
  };
}
