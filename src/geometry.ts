import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CatGait, CatPawRig } from './cat-gait';
import type { ProceduralTextureSet } from './textures';
import type { StallKind, WallSide } from './types';
import type { HumanoidBoneSet } from './auto-rig';
import { MarketProps } from './market-props';

/** 街道与玩法共享几何尺寸（视觉与碰撞统一数据源） */
export const WORLD_METRICS = {
  SEGMENT_LENGTH: 36,
  SEGMENT_COUNT: 7, // 竖屏墙头加速时，新铺的整段街景也在远裁面之外。
  ROAD_HALF_WIDTH: 3.1,
  SIDEWALK_INNER_X: 3.24,
  SIDEWALK_OUTER_X: 6.02,
  STALL_CENTER_X: 4.55,
  STALL_TABLE_TOP_Y: 1.0,
  WALL_CENTER_X: 6.58,
  WALL_WIDTH: 1.06,
  WALL_CAP_WIDTH: 1.34,
  WALL_TOP_Y: 2.15,
  WALL_BAR_SPACING: 1.8,
  WALL_BAR_HEIGHT: 1.04,
  GROUND_BOUND_X: 5.55,
} as const;

/**
 * 暖奶油粘土绘本风柔方连续曲面构造器。
 * 局部原点为体块中心，w/h/d 为完整尺寸，曲率 e ∈ (0, 1]。
 * 细分按体块尺寸自适应：大体块保持圆润轮廓，小点缀（眼睛、花朵、腮红）减少面数。
 */
export function softVolume(w: number, h: number, d: number, e = 0.82, detail?: number): THREE.BufferGeometry {
  const size = Math.max(w, h, d);
  const widthSegments = detail ?? (size >= 1.1 ? 24 : size >= 0.45 ? 18 : 12);
  const g = new THREE.SphereGeometry(1, widthSegments, Math.max(6, Math.round(widthSegments * 0.75)));
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const s = (v: number, power: number) => Math.sign(v) * Math.abs(v) ** power;
  const rx = w / 2;
  const ry = h / 2;
  const rz = d / 2;
  const power = 2 / e;
  const normal = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const x = s(p.getX(i), e);
    const y = s(p.getY(i), e);
    const z = s(p.getZ(i), e);
    p.setXYZ(i, x * rx, y * ry, z * rz);
    normal
      .set(s(x, power - 1) / rx, s(y, power - 1) / ry, s(z, power - 1) / rz)
      .normalize();
    n.setXYZ(i, normal.x, normal.y, normal.z);
  }
  p.needsUpdate = true;
  n.needsUpdate = true;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export interface MaterialLibrary {
  road: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  curb: THREE.MeshStandardMaterial;
  yardGrass: THREE.MeshStandardMaterial;
  whiteWall: THREE.MeshStandardMaterial;
  wallTile: THREE.MeshStandardMaterial;
  houseWall: THREE.MeshStandardMaterial;
  houseBase: THREE.MeshStandardMaterial;
  houseTrim: THREE.MeshStandardMaterial;
  roofTile: THREE.MeshStandardMaterial;
  roofRidge: THREE.MeshStandardMaterial;
  windowWood: THREE.MeshStandardMaterial;
  windowPane: THREE.MeshStandardMaterial;
  lanternGlow: THREE.MeshStandardMaterial;
  buntingRed: THREE.MeshStandardMaterial;
  buntingGold: THREE.MeshStandardMaterial;
  buntingTeal: THREE.MeshStandardMaterial;
  treeTrunk: THREE.MeshStandardMaterial;
  treeCanopy: Record<'dark' | 'mid' | 'light' | 'blossom' | 'blossomLight', THREE.MeshStandardMaterial>;
  fenceWood: THREE.MeshStandardMaterial;
  canopyDark: THREE.MeshStandardMaterial;
  canopyMid: THREE.MeshStandardMaterial;
  canopyLight: THREE.MeshStandardMaterial;
  canopyBlossom: THREE.MeshStandardMaterial;
  canopyBlossomLight: THREE.MeshStandardMaterial;
  cloud: THREE.MeshStandardMaterial;
  pebble: THREE.MeshStandardMaterial;
  flowerPink: THREE.MeshStandardMaterial;
  flowerYellow: THREE.MeshStandardMaterial;
  flowerCream: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  awningRed: THREE.MeshStandardMaterial;
  awningBlue: THREE.MeshStandardMaterial;
  awningOrange: THREE.MeshStandardMaterial;
  awningGreen: THREE.MeshStandardMaterial;
  awningBrown: THREE.MeshStandardMaterial;
  basinRim: THREE.MeshStandardMaterial;
  iceBed: THREE.MeshStandardMaterial;
  fishBlue: THREE.MeshStandardMaterial;
  fishGold: THREE.MeshStandardMaterial;
  fruitRed: THREE.MeshStandardMaterial;
  fruitOrange: THREE.MeshStandardMaterial;
  fruitPurple: THREE.MeshStandardMaterial;
  veggieLeaf: THREE.MeshStandardMaterial;
  veggieCarrot: THREE.MeshStandardMaterial;
  breadCrust: THREE.MeshStandardMaterial;
  breadLight: THREE.MeshStandardMaterial;
  catOrange: THREE.MeshStandardMaterial;
  catStripe: THREE.MeshStandardMaterial;
  catCream: THREE.MeshStandardMaterial;
  catPink: THREE.MeshStandardMaterial;
  cheekBlush: THREE.MeshStandardMaterial;
  eyeDark: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  shirtWhite: THREE.MeshStandardMaterial;
  apronBlue: THREE.MeshStandardMaterial;
  apronTeal: THREE.MeshStandardMaterial;
  apronOrange: THREE.MeshStandardMaterial;
  apronBrown: THREE.MeshStandardMaterial;
  hatDark: THREE.MeshStandardMaterial;
  strawHat: THREE.MeshStandardMaterial;
  broomStraw: THREE.MeshStandardMaterial;
  alertRed: THREE.MeshStandardMaterial;
  starGold: THREE.MeshStandardMaterial;
  fenceRailDark: THREE.MeshStandardMaterial;
  fenceCapBright: THREE.MeshStandardMaterial;
  lightningCore: THREE.MeshBasicMaterial;
  lightningGlow: THREE.MeshBasicMaterial;
  boostTrail: THREE.MeshBasicMaterial;
  baitRing: THREE.MeshBasicMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  /** 招牌与椭圆面包按品类共享几何体和顶点色材质，由材质库统一释放。 */
  createMarketMesh(kind: StallKind | 'loaf'): THREE.Mesh;
  marketProps: MarketProps;
  /** 灌木、果蔬等装饰材质共用的风摆时间。 */
  windTime: { value: number };
  dispose(): void;
}

/** 装饰用叶色材质按世界高度风摆，街树使用独立的静态材质。 */
function applyCanopySway(material: THREE.MeshStandardMaterial, windTime: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        [
          '#include <begin_vertex>',
          'vec4 swayWorld = modelMatrix * vec4(transformed, 1.0);',
          'float swayH = clamp((swayWorld.y - 1.8) / 3.2, 0.0, 1.0);',
          'transformed.x += sin(uWindTime * 1.35 + swayWorld.z * 0.32 + swayWorld.x * 0.11) * 0.055 * swayH;',
          'transformed.z += cos(uWindTime * 1.05 + swayWorld.x * 0.27) * 0.03 * swayH;',
        ].join('\n'),
      );
  };
  material.customProgramCacheKey = () => 'cat-canopy-sway-v1';
}

export function createMaterialLibrary(textures: ProceduralTextureSet): MaterialLibrary {
  const mat = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(params);
  const lib: Omit<MaterialLibrary, 'dispose' | 'windTime' | 'treeCanopy' | 'createMarketMesh' | 'marketProps'> = {
    road: mat({ map: textures.road, roughness: 0.94, metalness: 0 }),
    sidewalk: mat({ map: textures.sidewalk, roughness: 0.92, metalness: 0 }),
    curb: mat({ color: '#d8cfb6', roughness: 0.9, metalness: 0 }),
    yardGrass: mat({ map: textures.yardGrass, roughness: 0.95, metalness: 0 }),
    whiteWall: mat({ map: textures.whiteWall, roughness: 0.88, metalness: 0 }),
    wallTile: mat({ map: textures.wallTile, roughness: 0.78, metalness: 0.02 }),
    houseWall: mat({ color: '#faf5e7', roughness: 0.88, metalness: 0 }),
    houseBase: mat({ color: '#bdb5a1', roughness: 0.92, metalness: 0 }),
    houseTrim: mat({ color: '#f3ebd6', roughness: 0.85, metalness: 0 }),
    roofTile: mat({ map: textures.roofTile, roughness: 0.8, metalness: 0.02 }),
    roofRidge: mat({ color: '#a25140', roughness: 0.76, metalness: 0.02 }),
    windowWood: mat({ color: '#9c6e46', roughness: 0.78, metalness: 0 }),
    windowPane: mat({ color: '#f5dc9e', roughness: 0.38, metalness: 0.02, emissive: '#664a1a', emissiveIntensity: 0.16 }),
    lanternGlow: mat({ color: '#fff5d8', roughness: 0.35, metalness: 0.02, emissive: '#ffcf6b', emissiveIntensity: 0.25 }),
    buntingRed: mat({ color: '#eb7460', roughness: 0.78, metalness: 0 }),
    buntingGold: mat({ color: '#f6c854', roughness: 0.78, metalness: 0 }),
    buntingTeal: mat({ color: '#5faec9', roughness: 0.78, metalness: 0 }),
    treeTrunk: mat({ color: '#9c6b3d', roughness: 0.86, metalness: 0 }),
    fenceWood: mat({ color: '#c89b65', roughness: 0.86, metalness: 0 }),
    canopyDark: mat({ color: '#538834', roughness: 0.9, metalness: 0 }),
    canopyMid: mat({ color: '#78af42', roughness: 0.88, metalness: 0 }),
    canopyLight: mat({ color: '#9cd058', roughness: 0.86, metalness: 0 }),
    canopyBlossom: mat({ color: '#eba7ae', roughness: 0.88, metalness: 0 }),
    canopyBlossomLight: mat({ color: '#f9d2d6', roughness: 0.86, metalness: 0 }),
    cloud: mat({ color: '#fbf9f0', roughness: 0.94, metalness: 0 }),
    pebble: mat({ color: '#cec4aa', roughness: 0.9, metalness: 0 }),
    flowerPink: mat({ color: '#f2aeb4', roughness: 0.85, metalness: 0 }),
    flowerYellow: mat({ color: '#fbe073', roughness: 0.85, metalness: 0 }),
    flowerCream: mat({ color: '#fff9ea', roughness: 0.85, metalness: 0 }),
    wood: mat({ map: textures.wood, roughness: 0.8, metalness: 0 }),
    awningRed: mat({ map: textures.awningRed, roughness: 0.9, metalness: 0 }),
    awningBlue: mat({ map: textures.awningBlue, roughness: 0.9, metalness: 0 }),
    awningOrange: mat({ map: textures.awningOrange, roughness: 0.9, metalness: 0 }),
    awningGreen: mat({ map: textures.awningGreen, roughness: 0.9, metalness: 0 }),
    awningBrown: mat({ map: textures.awningBrown, roughness: 0.9, metalness: 0 }),
    basinRim: mat({ color: '#a77447', roughness: 0.78, metalness: 0 }),
    iceBed: mat({ color: '#d8eef4', roughness: 0.34, metalness: 0.04 }),
    fishBlue: mat({ color: '#619ec2', roughness: 0.44, metalness: 0.1 }),
    fishGold: mat({ color: '#ffc345', roughness: 0.40, metalness: 0.16, emissive: '#ad650c', emissiveIntensity: 0.16 }),
    fruitRed: mat({ color: '#df5a4c', roughness: 0.52, metalness: 0.02 }),
    fruitOrange: mat({ color: '#f29b38', roughness: 0.56, metalness: 0.02 }),
    fruitPurple: mat({ color: '#845ea3', roughness: 0.54, metalness: 0.04 }),
    veggieLeaf: mat({ color: '#78be4b', roughness: 0.82, metalness: 0 }),
    veggieCarrot: mat({ color: '#ee7c34', roughness: 0.72, metalness: 0 }),
    breadCrust: mat({ color: '#d78f42', roughness: 0.84, metalness: 0 }),
    breadLight: mat({ color: '#f3d596', roughness: 0.88, metalness: 0 }),
    catOrange: mat({ color: '#eb9a4a', roughness: 0.86, metalness: 0 }),
    catStripe: mat({ color: '#c47032', roughness: 0.88, metalness: 0 }),
    catCream: mat({ color: '#fbf6e8', roughness: 0.88, metalness: 0 }),
    catPink: mat({ color: '#f0a3a8', roughness: 0.74, metalness: 0 }),
    cheekBlush: mat({ color: '#f4a8a4', roughness: 0.84, metalness: 0 }),
    eyeDark: mat({ color: '#3b332f', roughness: 0.5, metalness: 0 }),
    skin: mat({ color: '#edc59e', roughness: 0.78, metalness: 0 }),
    shirtWhite: mat({ color: '#faf6ec', roughness: 0.9, metalness: 0 }),
    apronBlue: mat({ color: '#5c8ca6', roughness: 0.9, metalness: 0 }),
    apronTeal: mat({ color: '#64926c', roughness: 0.9, metalness: 0 }),
    apronOrange: mat({ color: '#df8848', roughness: 0.9, metalness: 0 }),
    apronBrown: mat({ color: '#916847', roughness: 0.9, metalness: 0 }),
    hatDark: mat({ color: '#485d6c', roughness: 0.88, metalness: 0 }),
    strawHat: mat({ color: '#e4be6e', roughness: 0.9, metalness: 0 }),
    broomStraw: mat({ color: '#ddb667', roughness: 0.92, metalness: 0 }),
    alertRed: mat({ color: '#e55447', roughness: 0.44, metalness: 0, emissive: '#6e1912', emissiveIntensity: 0.35 }),
    starGold: mat({ color: '#ffd354', roughness: 0.36, metalness: 0.06, emissive: '#9c6c0e', emissiveIntensity: 0.38 }),
    fenceRailDark: mat({ color: '#4f5f6b', roughness: 0.4, metalness: 0.54 }),
    fenceCapBright: mat({ color: '#dde6ee', roughness: 0.26, metalness: 0.64 }),
    lightningCore: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.98, depthWrite: false }),
    lightningGlow: new THREE.MeshBasicMaterial({
      color: '#8ee8ff',
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
    boostTrail: new THREE.MeshBasicMaterial({
      color: '#fffdf5',
      map: textures.boostTrail,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
    baitRing: new THREE.MeshBasicMaterial({ color: '#f7c954', transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }),
    contactShadow: new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    }),
  };

  const treeCanopy = {
    dark: lib.canopyDark.clone(), mid: lib.canopyMid.clone(), light: lib.canopyLight.clone(),
    blossom: lib.canopyBlossom.clone(), blossomLight: lib.canopyBlossomLight.clone(),
  };
  const windTime = { value: 0 };
  for (const canopy of [lib.canopyDark, lib.canopyMid, lib.canopyLight, lib.canopyBlossom, lib.canopyBlossomLight]) {
    applyCanopySway(canopy, windTime);
  }

  const all = [...Object.values(lib), ...Object.values(treeCanopy)];
  const marketMaterial = mat({ vertexColors: true, roughness: 0.82 });
  const marketGeometries = new Map<StallKind | 'loaf', THREE.BufferGeometry>();
  const propGeo = new GeometryTracker();
  const marketProps = new MarketProps(kind => {
    switch (kind) {
      case 'fish': case 'gold': return createFallbackFish(library, propGeo, kind === 'gold');
      case 'bread': return library.createMarketMesh('loaf');
      case 'orange': return createFruitItemMesh(library, propGeo, 1);
      case 'celery': return createVeggieItemMesh(library, propGeo, 0);
      case 'leaf': return new THREE.Mesh(propGeo.track(softVolume(0.48, 0.68, 0.1)), lib.veggieLeaf);
    }
  });
  const library: MaterialLibrary = {
    ...lib,
    treeCanopy,
    marketProps,
    windTime,
    createMarketMesh(kind) {
      let geometry = marketGeometries.get(kind);
      if (!geometry) {
        geometry = kind === 'loaf' ? createLoafGeometry() : createStallSignGeometry(kind);
        marketGeometries.set(kind, geometry);
      }
      return new THREE.Mesh(geometry, marketMaterial);
    },
    dispose() {
      marketProps.dispose();
      propGeo.dispose();
      for (const g of marketGeometries.values()) g.dispose();
      marketGeometries.clear();
      marketMaterial.dispose();
      for (const m of all) m.dispose();
    },
  };
  return library;
}

export class GeometryTracker {
  private readonly list = new Set<THREE.BufferGeometry>();
  track<T extends THREE.BufferGeometry>(g: T): T {
    this.list.add(g);
    return g;
  }
  /** 释放已被合并、不再有网格引用的几何体 */
  release(g: THREE.BufferGeometry): void {
    if (this.list.delete(g)) g.dispose();
  }
  get size(): number {
    return this.list.size;
  }
  dispose(): void {
    for (const g of this.list) g.dispose();
    this.list.clear();
  }
}

/** 合并前统一几何体格式：只保留 position / normal / uv，统一为带索引、无分组 */
function normalizeForMerge(source: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const position = source.getAttribute('position');
  g.setAttribute('position', position.clone());
  const normal = source.getAttribute('normal');
  if (normal) {
    g.setAttribute('normal', normal.clone());
  } else {
    g.computeVertexNormals();
  }
  const uv = source.getAttribute('uv');
  g.setAttribute('uv', uv ? uv.clone() : new THREE.Float32BufferAttribute(new Float32Array(position.count * 2), 2));
  if (source.index) {
    g.setIndex(source.index.clone());
  } else {
    const index = position.count > 65535 ? new Uint32Array(position.count) : new Uint16Array(position.count);
    for (let i = 0; i < position.count; i++) index[i] = i;
    g.setIndex(new THREE.BufferAttribute(index, 1));
  }
  g.applyMatrix4(matrix);
  if (matrix.determinant() < 0) {
    const idx = g.index!;
    for (let i = 0; i + 2 < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
  }
  return g;
}

/**
 * 把 root 下的静态不透明网格按「材质 + 投射/接收阴影」合并成少量网格，降低主渲染与阴影两遍的绘制调用。
 * keep 内的子树（会动的鱼盆、鱼等）以及实例化、透明网格保持原样。返回合并掉的网格数量。
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  geo: GeometryTracker,
  keep: ReadonlySet<THREE.Object3D> = new Set(),
): number {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relative = new THREE.Matrix4();
  const buckets = new Map<
    string,
    { material: THREE.Material; cast: boolean; receive: boolean; parts: THREE.BufferGeometry[] }
  >();
  const victims: THREE.Mesh[] = [];
  const consumed = new Set<THREE.BufferGeometry>();

  const visit = (obj: THREE.Object3D): void => {
    if (keep.has(obj)) return;
    const mesh = obj as THREE.Mesh;
    if (
      mesh.isMesh &&
      !(obj as THREE.InstancedMesh).isInstancedMesh &&
      mesh.visible &&
      mesh.children.length === 0 &&
      !Array.isArray(mesh.material)
    ) {
      const material = mesh.material as THREE.Material;
      if (!material.transparent) {
        const key = `${material.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { material, cast: mesh.castShadow, receive: mesh.receiveShadow, parts: [] };
          buckets.set(key, bucket);
        }
        relative.multiplyMatrices(rootInverse, mesh.matrixWorld);
        bucket.parts.push(normalizeForMerge(mesh.geometry, relative));
        victims.push(mesh);
        consumed.add(mesh.geometry);
      }
    }
    for (const child of obj.children) visit(child);
  };
  visit(root);
  if (victims.length < 2) {
    for (const bucket of buckets.values()) for (const part of bucket.parts) part.dispose();
    return 0;
  }

  for (const mesh of victims) mesh.removeFromParent();
  for (const bucket of buckets.values()) {
    const merged = mergeGeometries(bucket.parts, false);
    for (const part of bucket.parts) part.dispose();
    if (!merged) throw new Error('mergeStaticMeshes: 几何体属性不一致，无法合并');
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo.track(merged), bucket.material);
    mesh.castShadow = bucket.cast;
    mesh.receiveShadow = bucket.receive;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    root.add(mesh);
  }

  // 清理合并后留下的空分组
  const prune = (obj: THREE.Object3D): void => {
    for (const child of [...obj.children]) {
      prune(child);
      if (child.type === 'Group' && child.children.length === 0 && !keep.has(child)) child.removeFromParent();
    }
  };
  prune(root);

  const stillUsed = new Set<THREE.BufferGeometry>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) stillUsed.add(mesh.geometry);
  });
  for (const g of consumed) {
    if (!stillUsed.has(g)) geo.release(g);
  }
  return victims.length;
}

export function enableShadows(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

export function createContactShadowMesh(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  w: number,
  d: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo.track(new THREE.PlaneGeometry(w, d)), mats.contactShadow);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function createFallbackFish(mats: MaterialLibrary, geo: GeometryTracker, gold: boolean): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = gold ? mats.fishGold : mats.fishBlue;
  const body = new THREE.Mesh(geo.track(softVolume(0.22, 0.25, 0.6, 0.88)), bodyMat);
  g.add(body);

  const belly = new THREE.Mesh(geo.track(softVolume(0.15, 0.15, 0.44, 0.9)), mats.catCream);
  belly.position.set(0, -0.05, 0.02);
  g.add(belly);

  const tail = new THREE.Mesh(geo.track(new THREE.ConeGeometry(0.14, 0.22, 5)), bodyMat);
  tail.rotation.x = Math.PI / 2;
  tail.scale.set(0.36, 1, 1);
  tail.position.set(0, 0, -0.35);
  g.add(tail);

  const eyeGeo = geo.track(new THREE.SphereGeometry(0.03, 8, 8));
  const eyeL = new THREE.Mesh(eyeGeo, mats.eyeDark);
  eyeL.position.set(-0.085, 0.04, 0.18);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.085;
  g.add(eyeL, eyeR);

  // 鱼身 + 鱼尾、鱼肚、鱼眼按材质合并为 3 个网格（整条鱼仍可整体移动、翻转）
  mergeStaticMeshes(g, geo);
  return g;
}

/** 保留动画挂点，回收摊位或切换嘴里物品时只切换两条鱼的可见性。 */
function createFishVariants(mats: MaterialLibrary, auraWidth: number) {
  const blue = mats.marketProps.create('fish', 0.76);
  const gold = mats.marketProps.create('gold', 0.76);
  gold.add(mats.marketProps.createGoldAura(auraWidth));
  gold.visible = false;
  return {
    root: new THREE.Group().add(blue, gold),
    setGoldenFish(golden: boolean) {
      blue.visible = !golden;
      gold.visible = golden;
    },
  };
}

export type MouthItem = 'fish' | 'gold' | 'bread' | null;

/** 两种猫共用口部道具。头部挂点由各模型提供，缩放和摆动仍可沿用原叼鱼动画。 */
export function createMouthItems(
  mats: MaterialLibrary,
  parent: THREE.Object3D,
  position: [number, number, number],
  scale: number,
): Pick<CatRig, 'mouthFish' | 'mouthBread' | 'setMouthItem'> {
  const { root: mouthFish, setGoldenFish } = createFishVariants(mats, 1.12);
  const mouthBread = mats.marketProps.create('bread', 1.16);
  for (const item of [mouthFish, mouthBread]) {
    item.position.set(...position);
    item.rotation.y = Math.PI / 2;
    item.visible = false;
    parent.add(item);
  }
  mouthFish.scale.setScalar(scale);
  // 俯拍追尾视角下需适度前探、微仰角度并放大尺寸，确保金黄面包两端清晰露出脸颊外侧不被猫头遮挡
  mouthBread.scale.setScalar(scale * 0.96);
  mouthBread.position.y += 0.02;
  mouthBread.position.z -= 0.14;
  mouthBread.rotation.set(0.22, Math.PI / 2, 0);
  enableShadows(mouthFish, true, true);
  enableShadows(mouthBread, true, true);
  return {
    mouthFish,
    mouthBread,
    setMouthItem(item) {
      const showFish = item === 'fish' || item === 'gold';
      if (showFish) setGoldenFish(item === 'gold');
      mouthFish.visible = showFish;
      mouthBread.visible = item === 'bread';
    },
  };
}

export interface SnakeCoatState {
  primary: THREE.Color;
  secondary: THREE.Color;
  accent: THREE.Color;
  tip: THREE.Color;
  emissive: THREE.Color;
  emissiveIntensity: number;
  hasStripes: boolean;
  hasBelly: boolean;
  darkTail: boolean;
}

export interface CatPoseMetrics {
  spineRestZ: readonly number[];
  spineRestY: readonly number[];
  headRestY: number;
  headRestZ: number;
  tailRestY: number;
  tailRestZ: number;
  legY: number;
  frontLegZ: number;
  backLegZ: number;
  legX: number;
  stunOffsetY: number;
}

export interface GlbCatAnimParams {
  gait?: CatGait;
  dt: number;
  mode: 'idle' | 'run' | 'stunned' | 'caught' | 'inspect';
  speed: number;
  airborne: boolean;
  reducedMotion: boolean;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  earBack: number;
  earFlop: number;
  snakeMorph: number;
  lightningLevel: number;
  catZ: number;
  weaveAmp: number;
  /** 动态嘴巴张合度：0 = 完全闭合，1 = 喵叫大张嘴 */
  mouthOpen?: number;
}

export interface CatRig {
  catId: string;
  paws: CatPawRig;
  /** 是否由外部 GLB 骨骼模型驱动（如 01-柚子 Blender 立体五官模型） */
  isGlbBacked?: boolean;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  spineSegments: THREE.Group[];
  headGroup: THREE.Group;
  ears: THREE.Group[];
  /** 眼球节点（眨眼动画按 Y 轴压扁） */
  eyes: THREE.Object3D[];
  tailRoot: THREE.Group;
  tailSegments: THREE.Group[];
  /** 尾巴各节静止俯仰角（叠加二级动画时作为基准） */
  tailRestRotX: number[];
  /** 上墙穿防盗网时替换分节身体的连续蛇身 */
  snakeBody: SnakeBody;
  legs: { fl: THREE.Group; fr: THREE.Group; bl: THREE.Group; br: THREE.Group };
  mouthFish: THREE.Group;
  mouthBread: THREE.Group;
  /** 互斥切换嘴中道具，null 清空。新建或替换模型时默认空嘴。 */
  setMouthItem(item: MouthItem): void;
  stunGroup: THREE.Group;
  boostTrail: THREE.Group;
  boostTrailMat: THREE.MeshBasicMaterial;
  lightningGroup: THREE.Group;
  lightningBolts: THREE.Group[];
  shadowDisc: THREE.Mesh;
  pose: CatPoseMetrics;
  /** 按闪电充能程度 (0..1) 实时更新猫咪所有毛色与蛇身发光，并返回当前蛇身色彩快照 */
  applyLightning: (lt: number) => SnakeCoatState;
  /** GLB 骨骼角色专属动画混合与上墙蛇形过渡驱动 */
  updateGlbAnimation?: (params: GlbCatAnimParams) => void;
  /** 动态控制主角嘴巴张合度（0 = 闭合微笑，1 = 喵叫大张口） */
  setMouthOpen?: (open: number) => void;
  /** 动画片式触电 X 光透视猫骨闪烁（intensity > 0 激活，0 无损还原材质） */
  setElectrocute?: (intensity: number, phase: number, reduceFlashing?: boolean) => void;
  disposeCoat: () => void;
}

/** 猫咪脊柱关键点：地面胖圆短身 ↔ 防盗网蛇形修长身（分节身体与连续蛇身共用） */
export const CAT_SPINE = {
  restZ: [-0.32, -0.14, 0.04, 0.22, 0.38],
  snakeZ: [-0.58, -0.22, 0.14, 0.5, 0.86],
  restY: [0.52, 0.53, 0.53, 0.52, 0.51],
  snakeY: 0.37,
  /** 相邻体节的正弦相位差 */
  phaseStep: 1.05,
} as const;

/** 在 5 个脊柱关键点之间线性插值，两端按端部斜率外推 */
function sampleSpine(values: readonly number[], f: number): number {
  const last = values.length - 1;
  if (f <= 0) return values[0] + (values[1] - values[0]) * f;
  if (f >= last) return values[last] + (values[last] - values[last - 1]) * (f - last);
  const i = Math.floor(f);
  return values[i] + (values[i + 1] - values[i]) * (f - i);
}

const SNAKE_RINGS = 54;
const SNAKE_SIDES = 16;
/** 从头骨内部平滑延伸到细长尾尖：f ∈ [-0.82, 7.4]，完整覆盖约 1.6 个防盗网竖杆间距 */
const SNAKE_F_MIN = -0.82;
const SNAKE_F_MAX = 7.4;
const SNAKE_RX = 0.205;
const SNAKE_RY = 0.18;
/** 身体虎纹 + 尾段环纹的位置（沿身长 0..1） */
const SNAKE_STRIPES = [0.2, 0.3, 0.4, 0.5, 0.61, 0.72] as const;
const SNAKE_WEAVE_K = Math.PI / WORLD_METRICS.WALL_BAR_SPACING;

/**
 * 精准绕防盗网竖杆的 S 形横向偏移（世界坐标 Z 对齐竖杆位置 0.9 + k * 1.8）：
 * 在每根竖杆处 cos(θ) = ±1（一左一右绕开铁柱），在两杆正中间 cos(θ) = 0（丝滑斜穿）。
 */
export function snakeWeaveX(worldZ: number, amp: number): number {
  const theta = (worldZ - WORLD_METRICS.WALL_BAR_SPACING * 0.5) * SNAKE_WEAVE_K;
  return Math.cos(theta) * amp;
}

/** 绕杆 S 形曲线的斜率 dx/dz，用于驱动猫头顺着曲线自然摆头 */
export function snakeWeaveDxDz(worldZ: number, amp: number): number {
  const theta = (worldZ - WORLD_METRICS.WALL_BAR_SPACING * 0.5) * SNAKE_WEAVE_K;
  return -Math.sin(theta) * SNAKE_WEAVE_K * amp;
}

/**
 * 连续蛇身：上墙穿防盗网时替换一节节的身体、尾巴与四肢，彻底消除「一串珠子」观感。
 * 沿防盗网 S 形绕杆曲线实时重算的高平滑椭圆截面管体（固定拓扑、原地更新顶点，无每帧分配）；
 * 前端圆收嵌进后脑、后段渐细成带奶油白尾尖的柔韧尾巴，顶点色随闪电毛色一起变白发光。
 */
export class SnakeBody {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly positions: THREE.BufferAttribute;
  private readonly normals: THREE.BufferAttribute;
  private readonly colors: THREE.BufferAttribute;
  private readonly cosA = new Float32Array(SNAKE_SIDES);
  private readonly sinA = new Float32Array(SNAKE_SIDES);
  private readonly p = new THREE.Vector3();
  private readonly pa = new THREE.Vector3();
  private readonly pb = new THREE.Vector3();
  private readonly t = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor(geo: GeometryTracker) {
    const count = SNAKE_RINGS * SNAKE_SIDES;
    const g = new THREE.BufferGeometry();
    this.positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.normals = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.positions);
    g.setAttribute('normal', this.normals);
    g.setAttribute('color', this.colors);
    const index: number[] = [];
    for (let k = 0; k < SNAKE_RINGS - 1; k++) {
      for (let j = 0; j < SNAKE_SIDES; j++) {
        const a = k * SNAKE_SIDES + j;
        const b = k * SNAKE_SIDES + ((j + 1) % SNAKE_SIDES);
        const c = (k + 1) * SNAKE_SIDES + j;
        const d = (k + 1) * SNAKE_SIDES + ((j + 1) % SNAKE_SIDES);
        index.push(a, b, c, b, d, c);
      }
    }
    g.setIndex(index);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0.55), 2.8);
    for (let j = 0; j < SNAKE_SIDES; j++) {
      const angle = (j / SNAKE_SIDES) * Math.PI * 2;
      this.cosA[j] = Math.cos(angle);
      this.sinA[j] = Math.sin(angle);
    }
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0 });
    this.mesh = new THREE.Mesh(geo.track(g), this.material);
    this.mesh.visible = false;
  }

  /** 截面粗细轮廓：前端圆收进头骨、颈部微收、躯干饱满、后半段丝滑收细成尾巴并圆润封口 */
  private static profile(u: number): number {
    const front = Math.sqrt(Math.max(0, 1 - (1 - Math.min(1, u / 0.075)) ** 2));
    const neck = 1 - 0.08 * Math.exp(-(((u - 0.11) / 0.045) ** 2));
    const belly = 1 + 0.08 * Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.08) / 0.52)));
    const taper = 1 - 0.78 * THREE.MathUtils.smoothstep(u, 0.5, 0.97);
    const tipCap = Math.sqrt(Math.max(0, 1 - (Math.max(0, u - 0.96) / 0.04) ** 2));
    return front * neck * belly * taper * tipCap;
  }

  private spine(
    f: number,
    morph: number,
    worldZ: number,
    weaveAmp: number,
    out: THREE.Vector3,
  ): THREE.Vector3 {
    const z = THREE.MathUtils.lerp(sampleSpine(CAT_SPINE.restZ, f), sampleSpine(CAT_SPINE.snakeZ, f), morph);
    // 前端平滑抬升衔接猫头高度（0.46），中后段稳稳贴在青瓦上方
    const neckLift = (1 - THREE.MathUtils.smoothstep(f, -0.82, 0.45)) * 0.095;
    const y = THREE.MathUtils.lerp(sampleSpine(CAT_SPINE.restY, f), CAT_SPINE.snakeY + neckLift, morph);
    const x = snakeWeaveX(worldZ + z, weaveAmp);
    return out.set(x, y, z);
  }

  /**
   * 按当前蛇形程度与世界 Z 重算整条连续蛇身。grow 0..1 控制粗细（从身体内部平滑长出），
   * coat 提供当前猫咪（可能已变白发光的）毛色与花纹风格。
   */
  update(
    morph: number,
    worldZ: number,
    weaveAmp: number,
    grow: number,
    coat: SnakeCoatState,
  ): void {
    if (grow <= 0.01) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const rx = SNAKE_RX * grow;
    const ry = SNAKE_RY * grow;
    const rAvg = (rx + ry) * 0.5;
    const pos = this.positions.array as Float32Array;
    const nor = this.normals.array as Float32Array;
    const col = this.colors.array as Float32Array;
    const span = SNAKE_F_MAX - SNAKE_F_MIN;
    const h = 0.02;
    for (let k = 0; k < SNAKE_RINGS; k++) {
      const u = k / (SNAKE_RINGS - 1);
      const f = SNAKE_F_MIN + span * u;
      this.spine(f, morph, worldZ, weaveAmp, this.p);
      this.spine(f - h, morph, worldZ, weaveAmp, this.pa);
      this.spine(f + h, morph, worldZ, weaveAmp, this.pb);
      this.t.subVectors(this.pb, this.pa);
      const dsdf = this.t.length() / (2 * h);
      this.t.normalize();
      // 截面坐标系：B 水平侧向（up × T），N = T × B 大致朝上
      this.b.set(this.t.z, 0, -this.t.x).normalize();
      this.n.crossVectors(this.t, this.b);
      const prof = SnakeBody.profile(u);
      const dProf = (SnakeBody.profile(Math.min(1, u + 0.004)) - SnakeBody.profile(Math.max(0, u - 0.004))) / 0.008;
      const slope = (dProf * rAvg) / Math.max(1e-4, dsdf * span);
      let stripe = 0;
      if (coat.hasStripes) {
        for (const center of SNAKE_STRIPES) stripe = Math.max(stripe, 1 - Math.abs(u - center) / 0.028);
        stripe = THREE.MathUtils.smoothstep(stripe, 0.2, 0.78);
      }
      // 尾尖或暹罗后尾段平滑渐变
      const tailFade = coat.darkTail
        ? THREE.MathUtils.smoothstep(u, 0.56, 0.88)
        : THREE.MathUtils.smoothstep(u, 0.83, 0.93);
      for (let j = 0; j < SNAKE_SIDES; j++) {
        const cs = this.cosA[j];
        const sn = this.sinA[j];
        const o = (k * SNAKE_SIDES + j) * 3;
        const ox = rx * prof * cs;
        const oy = ry * prof * sn;
        pos[o] = this.p.x + this.b.x * ox + this.n.x * oy;
        pos[o + 1] = this.p.y + this.b.y * ox + this.n.y * oy;
        pos[o + 2] = this.p.z + this.b.z * ox + this.n.z * oy;
        // 椭圆截面法线，再按粗细变化率向前 / 后倾斜，两端封口处光照圆润
        this.v
          .set(0, 0, 0)
          .addScaledVector(this.b, cs * ry)
          .addScaledVector(this.n, sn * rx)
          .normalize()
          .addScaledVector(this.t, -slope)
          .normalize();
        nor[o] = this.v.x;
        nor[o + 1] = this.v.y;
        nor[o + 2] = this.v.z;
        const belly = coat.hasBelly ? THREE.MathUtils.clamp((-sn - 0.28) / 0.44, 0, 1) : 0;
        const top = THREE.MathUtils.clamp((sn - 0.02) / 0.34, 0, 1);
        this.c.copy(coat.primary);
        if (coat.hasStripes) {
          this.c.lerp(coat.secondary, stripe * top * (1 - tailFade));
        }
        if (belly > 0) {
          this.c.lerp(coat.accent, belly * (coat.darkTail ? 1 - tailFade : 1));
        }
        if (tailFade > 0) {
          this.c.lerp(coat.tip, tailFade);
        }
        col[o] = this.c.r;
        col[o + 1] = this.c.g;
        col[o + 2] = this.c.b;
      }
    }
    this.positions.needsUpdate = true;
    this.normals.needsUpdate = true;
    this.colors.needsUpdate = true;
    this.material.emissive.copy(coat.emissive);
    this.material.emissiveIntensity = coat.emissiveIntensity;
  }

  dispose(): void {
    this.material.dispose();
  }
}

/** 创建一段细锐锯齿状 3D 闪电弧（细圆柱 + 首尾收尖 + 拐点发光珠，避免生硬方条感） */
export function createLightningBoltMesh(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  points: Array<[number, number, number]>,
  thickness = 0.024,
): THREE.Group {
  const bolt = new THREE.Group();
  const up = new THREE.Vector3(0, 1, 0);
  const segGeo = geo.track(new THREE.CylinderGeometry(0.5, 0.5, 1, 6));
  const jointGeo = geo.track(new THREE.SphereGeometry(0.5, 6, 6));
  const segCount = points.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = new THREE.Vector3(points[i][0], points[i][1], points[i][2]);
    const b = new THREE.Vector3(points[i + 1][0], points[i + 1][1], points[i + 1][2]);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.001) continue;
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
    // 首尾段收细，中段饱满
    const taper = i === 0 || i === segCount - 1 ? 0.65 : 1;
    const r = thickness * taper;

    const core = new THREE.Mesh(segGeo, mats.lightningCore);
    core.position.copy(mid);
    core.quaternion.copy(quat);
    core.scale.set(r, len * 1.02, r);

    const glow = new THREE.Mesh(segGeo, mats.lightningGlow);
    glow.position.copy(mid);
    glow.quaternion.copy(quat);
    glow.scale.set(r * 2.5, len * 1.04, r * 2.5);

    bolt.add(glow, core);

    if (i > 0) {
      const joint = new THREE.Mesh(jointGeo, mats.lightningCore);
      joint.position.copy(a);
      joint.scale.setScalar(r * 1.15);
      bolt.add(joint);
    }
  }
  return bolt;
}

// 五只猫咪精细化建模已独立迁至 src/cat-models.ts（createDetailedCatModel）

export interface VendorRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  angryBrows: THREE.Group;
  alertMark: THREE.Group;
  /** 巡街路人肩上的扁担与两只鱼筐（随步伐上下颠、左右晃）；摊贩为 null */
  carry: THREE.Group | null;
  /** 是否已升级为高保真 GLB 商贩模型 */
  isGlbBacked?: boolean;
  /** 当前使用的 GLB 角色标识 */
  glbId?: string;
  /** 手持武器是否已升级为 3D 扫把 GLB */
  hasGlbBroom?: boolean;
  /** 头顶「!」感叹号基准 Y 高度 */
  alertBaseY?: number;
  /** 巡街扁担基准 Y 高度 */
  carryBaseY?: number;
  /** 巡街挑担时右臂骨骼欧拉角（左臂取 Y/Z 镜像），双掌恰好托握在扁担上 */
  /** 挑担时扶扁担那条手臂（leftArm，-X 侧）的大臂/肘过渡/小臂三骨姿态（脊柱本地空间） */
  carryArmPose?: {
    upper: THREE.Quaternion;
    elbow: THREE.Quaternion;
    elbowPos: THREE.Vector3;
    elbowScale: THREE.Vector3;
    fore: THREE.Quaternion;
  };
  /** 持扫把右手枢轴基准 Y 高度 */
  armBaseY?: number;
  /** 高面数 GLB 网格列表（用于按相机距离动态切换 castShadow，兼顾阴影观感与核显帧率） */
  shadowMeshes?: THREE.Mesh[];
  /** 程序化 GPU 蒙皮骨骼句柄（驱动真实双臂摆动、右手连臂高举扫把、双腿迈步与转头） */
  bones?: HumanoidBoneSet;
}

/**
 * 构建柔圆哑光粘土风商贩（正面为 +Z，脚底精准落 y = 0）。
 */
export function createVendorModel(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  variant: 0 | 1,
  patrol = false,
  stallKind: StallKind = 'fish',
): VendorRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  root.add(createContactShadowMesh(mats, geo, 1.45, 1.45));

  const legGeo = geo.track(softVolume(0.24, 0.42, 0.24, 0.86));
  const shoeGeo = geo.track(softVolume(0.28, 0.14, 0.38, 0.86));
  const makeLeg = (x: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.46, 0);
    const leg = new THREE.Mesh(legGeo, mats.hatDark);
    leg.position.set(0, -0.2, 0);
    const shoe = new THREE.Mesh(shoeGeo, mats.windowWood);
    shoe.position.set(0, -0.39, 0.04);
    pivot.add(leg, shoe);
    bodyGroup.add(pivot);
    return pivot;
  };
  const leftLeg = makeLeg(-0.2);
  const rightLeg = makeLeg(0.2);

  const torso = new THREE.Mesh(geo.track(softVolume(0.88, 0.78, 0.6, 0.86)), mats.shirtWhite);
  torso.position.set(0, 0.84, 0);
  bodyGroup.add(torso);

  const apronMat = patrol
    ? variant === 0
      ? mats.apronBlue
      : mats.apronTeal
    : stallKind === 'fruit'
      ? mats.apronOrange
      : stallKind === 'veggie'
        ? mats.apronTeal
        : stallKind === 'bakery'
          ? mats.apronBrown
          : variant === 0
            ? mats.apronBlue
            : mats.apronTeal;
  const apron = new THREE.Mesh(geo.track(softVolume(0.75, 0.64, 0.34, 0.88)), apronMat);
  apron.position.set(0, 0.78, 0.17);
  bodyGroup.add(apron);

  const head = new THREE.Mesh(geo.track(softVolume(0.84, 0.74, 0.76, 0.84)), mats.skin);
  head.position.set(0, 1.56, 0);
  bodyGroup.add(head);

  // 豆豆眼 + 暖腮红
  const eyeGeo = geo.track(softVolume(0.08, 0.1, 0.05, 0.92));
  const eyeL = new THREE.Mesh(eyeGeo, mats.eyeDark);
  eyeL.position.set(-0.17, 1.58, 0.37);
  const eyeR = new THREE.Mesh(eyeGeo, mats.eyeDark);
  eyeR.position.set(0.17, 1.58, 0.37);
  bodyGroup.add(eyeL, eyeR);

  const blushGeo = geo.track(softVolume(0.13, 0.08, 0.05, 0.92));
  for (const s of [-1, 1] as const) {
    const blush = new THREE.Mesh(blushGeo, mats.cheekBlush);
    blush.position.set(s * 0.26, 1.49, 0.34);
    bodyGroup.add(blush);
  }

  // 生气粗眉（追击时显示）
  const angryBrows = new THREE.Group();
  const browGeo = geo.track(new THREE.BoxGeometry(0.19, 0.055, 0.06));
  const browL = new THREE.Mesh(browGeo, mats.eyeDark);
  browL.position.set(-0.17, 1.68, 0.38);
  browL.rotation.z = -0.35;
  const browR = new THREE.Mesh(browGeo, mats.eyeDark);
  browR.position.set(0.17, 1.68, 0.38);
  browR.rotation.z = 0.35;
  angryBrows.add(browL, browR);
  angryBrows.visible = false;
  bodyGroup.add(angryBrows);

  // 帽子（巡街商贩戴宽草帽，摊贩戴布帽）
  let carry: THREE.Group | null = null;
  if (patrol) {
    const brim = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.7, 0.76, 0.08, 18)), mats.strawHat);
    brim.position.set(0, 1.9, 0);
    const crown = new THREE.Mesh(geo.track(new THREE.ConeGeometry(0.46, 0.32, 18)), mats.strawHat);
    crown.position.set(0, 2.08, 0);
    bodyGroup.add(brim, crown);

    // 扁担挑筐整体挂在肩部支点上，走路时随步伐颠簸摇晃
    carry = new THREE.Group();
    carry.position.set(0, 1.24, -0.05);
    const pole = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.045, 0.045, 2.35, 8)), mats.wood);
    pole.rotation.z = Math.PI / 2;
    carry.add(pole);
    for (const s of [-1, 1] as const) {
      const rope = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6)), mats.broomStraw);
      rope.position.set(s * 1.05, -0.28, 0);
      const basket = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.32, 0.24, 0.36, 14)), mats.basinRim);
      basket.position.set(s * 1.05, -0.68, 0);
      const fish = mats.marketProps.create(s > 0 ? 'gold' : 'fish', 0.76);
      fish.scale.setScalar(0.75);
      fish.position.set(s * 1.05, -0.49, 0);
      fish.rotation.y = s * 0.7;
      carry.add(rope, basket, fish);
    }
    bodyGroup.add(carry);
  } else if (stallKind === 'bakery') {
    // 面包师专属蓬松奶油白厨师帽
    const band = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.36, 0.38, 0.2, 14)), mats.shirtWhite);
    band.position.set(0, 1.96, -0.02);
    const puff = new THREE.Mesh(geo.track(softVolume(0.72, 0.42, 0.7, 0.92)), mats.shirtWhite);
    puff.position.set(0, 2.2, -0.02);
    bodyGroup.add(band, puff);
  } else {
    const capMat =
      stallKind === 'fruit'
        ? mats.fruitOrange
        : stallKind === 'veggie'
          ? mats.veggieLeaf
          : variant === 0
            ? mats.hatDark
            : mats.roofRidge;
    const cap = new THREE.Mesh(geo.track(softVolume(0.8, 0.3, 0.78, 0.84)), capMat);
    cap.position.set(0, 1.92, -0.02);
    const capKnob = new THREE.Mesh(geo.track(softVolume(0.15, 0.11, 0.15, 0.92)), mats.catCream);
    capKnob.position.set(0, 2.09, -0.02);
    bodyGroup.add(cap, capKnob);
  }

  const armGeo = geo.track(softVolume(0.22, 0.48, 0.22, 0.86));
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.49, 1.1, 0);
  const leftArmMesh = new THREE.Mesh(armGeo, mats.shirtWhite);
  leftArmMesh.position.set(0, -0.18, 0);
  leftArm.add(leftArmMesh);
  bodyGroup.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.49, 1.1, 0);
  const rightArmMesh = new THREE.Mesh(armGeo, mats.shirtWhite);
  rightArmMesh.position.set(0, -0.18, 0);
  rightArm.add(rightArmMesh);

  if (!patrol) {
    const broom = new THREE.Group();
    broom.position.set(0.05, -0.34, 0.16);
    broom.rotation.x = 0.55;
    const handle = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.036, 0.036, 1.45, 8)), mats.wood);
    handle.position.set(0, 0.25, 0);
    const headBroom = new THREE.Mesh(geo.track(new THREE.ConeGeometry(0.22, 0.36, 10)), mats.broomStraw);
    headBroom.position.set(0, 0.98, 0);
    broom.add(handle, headBroom);
    rightArm.add(broom);
  }
  bodyGroup.add(rightArm);

  const alertMark = new THREE.Group();
  alertMark.position.set(0, 2.58, 0);
  alertMark.visible = false;
  const bar = new THREE.Mesh(geo.track(softVolume(0.17, 0.48, 0.17, 0.78)), mats.alertRed);
  bar.position.set(0, 0.22, 0);
  const dot = new THREE.Mesh(geo.track(softVolume(0.17, 0.17, 0.17, 0.9)), mats.alertRed);
  dot.position.set(0, -0.14, 0);
  alertMark.add(bar, dot);
  root.add(alertMark);

  enableShadows(bodyGroup, true, true);
  enableShadows(alertMark, false, false);

  return { root, bodyGroup, leftLeg, rightLeg, leftArm, rightArm, angryBrows, alertMark, carry };
}

export interface SpilledFishSlot {
  mesh: THREE.Group;
  restPos: THREE.Vector3;
  restRotY: number;
  restRotZ: number;
  landOffsetX: number;
  landOffsetZ: number;
}

export interface FishStallRig {
  kind: StallKind;
  root: THREE.Group;
  basinGroup: THREE.Group;
  basinOriginX: number;
  basinOriginY: number;
  stolenFish: THREE.Group;
  /** 更新可叼走的大鱼颜色；非鱼摊调用也安全。 */
  setGoldenFish(golden: boolean): void;
  spilledFish: SpilledFishSlot[];
  baitRing: THREE.Mesh;
}

/** 构造精致粘土水果（0=红苹果 1=金橙 2=紫葡萄串 3=蜜桃） */
function createFruitItemMesh(mats: MaterialLibrary, geo: GeometryTracker, index: number): THREE.Group {
  const g = new THREE.Group();
  if (index === 0) {
    // 红苹果 + 嫩绿小叶
    const apple = new THREE.Mesh(geo.track(softVolume(0.38, 0.34, 0.38, 0.92)), mats.fruitRed);
    const stem = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.02, 0.025, 0.12, 6)), mats.treeTrunk);
    stem.position.set(0, 0.2, 0);
    const leaf = new THREE.Mesh(geo.track(softVolume(0.16, 0.05, 0.1, 0.88)), mats.veggieLeaf);
    leaf.position.set(0.08, 0.21, 0);
    leaf.rotation.z = 0.35;
    g.add(apple, stem, leaf);
  } else if (index === 1) {
    // 金黄大橙子
    const orange = new THREE.Mesh(geo.track(softVolume(0.36, 0.34, 0.36, 0.94)), mats.fruitOrange);
    const tip = new THREE.Mesh(geo.track(softVolume(0.09, 0.05, 0.09, 0.9)), mats.veggieLeaf);
    tip.position.set(0, 0.18, 0);
    g.add(orange, tip);
  } else if (index === 2) {
    // 紫葡萄串
    const berryGeo = geo.track(softVolume(0.16, 0.16, 0.16, 0.94));
    const offsets: Array<[number, number, number]> = [
      [0, 0.08, -0.08],
      [-0.09, 0.04, 0.02],
      [0.09, 0.04, 0.02],
      [0, -0.02, 0.12],
      [0, 0.12, 0.04],
    ];
    for (const [x, y, z] of offsets) {
      const b = new THREE.Mesh(berryGeo, mats.fruitPurple);
      b.position.set(x, y, z);
      g.add(b);
    }
    const stem = new THREE.Mesh(geo.track(softVolume(0.14, 0.06, 0.1, 0.9)), mats.veggieLeaf);
    stem.position.set(0, 0.17, -0.1);
    g.add(stem);
  } else {
    // 奶油蜜桃
    const peach = new THREE.Mesh(geo.track(softVolume(0.36, 0.34, 0.36, 0.9)), mats.canopyBlossom);
    const leaf = new THREE.Mesh(geo.track(softVolume(0.14, 0.05, 0.09, 0.88)), mats.veggieLeaf);
    leaf.position.set(-0.08, 0.18, 0);
    leaf.rotation.z = -0.35;
    g.add(peach, leaf);
  }
  mergeStaticMeshes(g, geo);
  return g;
}

/** 构造精致粘土蔬菜（0=圆白菜 1=带缨胡萝卜 2=紫茄子 3=红番茄） */
function createVeggieItemMesh(mats: MaterialLibrary, geo: GeometryTracker, index: number): THREE.Group {
  const g = new THREE.Group();
  if (index === 0) {
    // 嫩绿圆白菜
    const core = new THREE.Mesh(geo.track(softVolume(0.42, 0.36, 0.42, 0.9)), mats.veggieLeaf);
    const inner = new THREE.Mesh(geo.track(softVolume(0.28, 0.28, 0.28, 0.92)), mats.canopyLight);
    inner.position.set(0, 0.1, 0);
    g.add(core, inner);
  } else if (index === 1) {
    // 带绿缨橙胡萝卜
    const root = new THREE.Mesh(geo.track(new THREE.ConeGeometry(0.13, 0.56, 10)), mats.veggieCarrot);
    root.rotation.x = Math.PI / 2;
    const tuft1 = new THREE.Mesh(geo.track(softVolume(0.16, 0.12, 0.18, 0.88)), mats.veggieLeaf);
    tuft1.position.set(0, 0.03, -0.32);
    g.add(root, tuft1);
  } else if (index === 2) {
    // 亮紫胖茄子
    const body = new THREE.Mesh(geo.track(softVolume(0.24, 0.24, 0.52, 0.88)), mats.fruitPurple);
    const cap = new THREE.Mesh(geo.track(softVolume(0.18, 0.14, 0.16, 0.88)), mats.canopyDark);
    cap.position.set(0, 0.04, -0.24);
    g.add(body, cap);
  } else {
    // 饱满红番茄
    const tomato = new THREE.Mesh(geo.track(softVolume(0.36, 0.28, 0.36, 0.92)), mats.fruitRed);
    const calyx = new THREE.Mesh(geo.track(softVolume(0.16, 0.06, 0.16, 0.88)), mats.canopyDark);
    calyx.position.set(0, 0.15, 0);
    g.add(tomato, calyx);
  }
  mergeStaticMeshes(g, geo);
  return g;
}

/** 小道具直接把颜色烘入顶点，保留索引和光照法线，每个成品只需一次绘制。 */
function tintMarketPart(g: THREE.BufferGeometry, tint: string): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  const color = new THREE.Color(tint);
  const count = g.getAttribute('position').count;
  const rgb = new THREE.Uint8BufferAttribute(new Uint8Array(count * 3), 3, true);
  for (let i = 0; i < count; i++) rgb.setXYZ(i, color.r, color.g, color.b);
  g.setAttribute('color', rgb);
  return g;
}

function bakeMarketParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('摊位道具几何合并失败');
  merged.computeBoundingSphere();
  return merged;
}

/** 长轴沿 Z、割纹朝上；货盘、猫嘴和三角招牌使用同一种椭圆面包。 */
function createLoafGeometry(): THREE.BufferGeometry {
  const parts = [tintMarketPart(softVolume(0.29, 0.23, 0.68, 0.9, 14), '#c77a36')];
  for (const z of [-0.17, 0, 0.17]) {
    const score = softVolume(0.19, 0.038, 0.062, 0.94, 8);
    score.rotateY(0.48).translate(0, z === 0 ? 0.112 : 0.097, z);
    parts.push(tintMarketPart(score, '#ffe3a0'));
  }
  return bakeMarketParts(parts);
}

/** 牌面位于 XY 平面，浮雕朝 +Z。深色框留出连续外轮廓，俯视也能辨认品类。 */
function createStallSignGeometry(kind: StallKind): THREE.BufferGeometry {
  const profiles = {
    fish:   { sides: 4, radius: 0.68, angle: 0,           rim: '#285a70' },
    fruit:  { sides: 24, radius: 0.57, angle: 0,          rim: '#903f36' },
    veggie: { sides: 4, radius: 0.72, angle: Math.PI / 4, rim: '#426140' },
    bakery: { sides: 3, radius: 0.81, angle: 0,           rim: '#86512f' },
  } satisfies Record<StallKind, { sides: number; radius: number; angle: number; rim: string }>;
  const { sides, radius, angle, rim } = profiles[kind];
  const rimGeo = new THREE.CylinderGeometry(radius, radius, 0.10, sides).rotateX(-Math.PI / 2).rotateZ(angle);
  const faceGeo = rimGeo.clone().scale(0.87, 0.87, 0.45).translate(0, 0, 0.044);
  const parts = [tintMarketPart(rimGeo, rim), tintMarketPart(faceGeo, '#fff0c9')];
  const oval = (w: number, h: number, d: number, x: number, y: number, z: number, tilt: number, color: string) => {
    const g = softVolume(w, h, d, 0.92, 10).rotateZ(tilt).translate(x, y, z);
    parts.push(tintMarketPart(g, color));
  };

  switch (kind) {
    case 'fish': {
      const tail = new THREE.CylinderGeometry(0.16, 0.16, 0.08, 3);
      tail.rotateX(-Math.PI / 2).rotateZ(-Math.PI / 2).translate(-0.27, 0, 0.095);
      parts.push(tintMarketPart(tail, '#367b96'));
      oval(0.51, 0.29, 0.16, 0.055, 0, 0.10, 0.06, '#4b9fbb');
      oval(0.055, 0.055, 0.035, 0.20, 0.035, 0.164, 0, '#273f48');
      break;
    }
    case 'fruit': {
      // 车削剖面在梗部收出凹窝，果肩宽、果底窄。
      const profile = [[0, -0.24], [0.12, -0.25], [0.22, -0.13], [0.27, 0.06], [0.24, 0.16], [0.14, 0.20], [0, 0.14]];
      const apple = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 16);
      parts.push(tintMarketPart(apple.scale(1, 1, 0.58).translate(0, -0.035, 0.096), '#d74938'));
      oval(0.049, 0.17, 0.05, 0.018, 0.19, 0.11, -0.24, '#754626');
      oval(0.19, 0.086, 0.054, 0.11, 0.23, 0.12, 0.45, '#477c3f');
      break;
    }
    case 'veggie': {
      // 三根浅绿叶柄从同一束根处散开，每根顶端各有深绿色的小叶。
      for (const side of [-1, 0, 1]) {
        const dx = side * 0.135;
        oval(0.09, 0.52, 0.085, dx * 0.55, -0.06, 0.10, -side * 0.27, '#87b756');
        oval(0.15, 0.22, 0.08, dx, 0.20, 0.12, -side * 0.45, '#38704b');
        oval(0.11, 0.17, 0.07, dx + 0.055, 0.14, 0.14, -0.65, '#58934e');
      }
      break;
    }
    case 'bakery': {
      const loaf = createLoafGeometry();
      loaf.rotateY(Math.PI / 2).rotateX(Math.PI / 2).rotateZ(0.13).translate(0, -0.095, 0.10);
      parts.push(loaf);
      break;
    }
  }
  return bakeMarketParts(parts);
}

/** 构造精致粘土面包（0=烤法棍 1=牛角可颂 2=圆胖餐包 3=奶黄吐司） */
function createBakeryItemMesh(mats: MaterialLibrary, geo: GeometryTracker, index: number): THREE.Group {
  const g = new THREE.Group();
  if (index === 0) {
    return mats.marketProps.create('bread', 0.68);
  } else if (index === 1) {
    // 弧形牛角可颂
    const mid = new THREE.Mesh(geo.track(softVolume(0.28, 0.22, 0.28, 0.9)), mats.breadCrust);
    const tipL = new THREE.Mesh(geo.track(softVolume(0.18, 0.15, 0.22, 0.9)), mats.breadCrust);
    tipL.position.set(-0.18, -0.02, 0.08);
    tipL.rotation.y = 0.55;
    const tipR = new THREE.Mesh(geo.track(softVolume(0.18, 0.15, 0.22, 0.9)), mats.breadCrust);
    tipR.position.set(0.18, -0.02, 0.08);
    tipR.rotation.y = -0.55;
    g.add(mid, tipL, tipR);
  } else if (index === 2) {
    // 圆胖奶油餐包
    const bun = new THREE.Mesh(geo.track(softVolume(0.4, 0.28, 0.4, 0.9)), mats.breadCrust);
    const glaze = new THREE.Mesh(geo.track(softVolume(0.26, 0.09, 0.26, 0.92)), mats.breadLight);
    glaze.position.set(0, 0.12, 0);
    g.add(bun, glaze);
  } else {
    // 奶黄吐司块
    const crust = new THREE.Mesh(geo.track(softVolume(0.36, 0.3, 0.34, 0.72)), mats.breadCrust);
    const crumb = new THREE.Mesh(geo.track(softVolume(0.3, 0.24, 0.37, 0.78)), mats.breadLight);
    g.add(crust, crumb);
  }
  mergeStaticMeshes(g, geo);
  return g;
}

/**
 * 构建暖奶油绘本风市井商户摊位（支持鱼摊 / 水果摊 / 蔬菜摊 / 面包摊）：
 * 木桌（顶面 y = 1.0）、专属条纹布棚、带立体徽章的小木牌、可倾覆货盘与对应商品。
 * 中央鱼是可叼走的单件商品，金鱼光晕与商品共用挂点。
 */
export function createFishStallModel(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  side: 'left' | 'right',
  variant: 0 | 1,
  kind: StallKind = 'fish',
): FishStallRig {
  const root = new THREE.Group();
  const inward = side === 'left' ? 1 : -1;

  root.add(createContactShadowMesh(mats, geo, 2.5, 3.6));

  // 木桌四腿 + 厚实圆润桌面（顶面严格在 y = 1.0）
  const legGeo = geo.track(new THREE.CylinderGeometry(0.085, 0.095, 0.86, 10));
  for (const dx of [-0.66, 0.66]) {
    for (const dz of [-1.22, 1.22]) {
      const leg = new THREE.Mesh(legGeo, mats.wood);
      leg.position.set(dx, 0.43, dz);
      root.add(leg);
    }
  }
  const tableTop = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.7, 0.14, 2.94)), mats.wood);
  tableTop.position.set(0, 0.93, 0);
  root.add(tableTop);

  // 鱼摊的牌柱靠棚内侧立，让真实追尾视角看得到货盘里的鱼头和鱼尾。
  const signX = inward * (kind === 'fish' ? -0.26 : 0.74);
  const signY = kind === 'fish' ? 3.04 : 2.80;
  const signPost = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.045, 0.055, signY - 1.13, 8)), mats.fenceWood);
  signPost.position.set(signX, (signY + 0.86) / 2, 1.12);
  root.add(signPost);

  // 桌旁小木筐装饰（移至桌尾靠墙角，完整腾出 +Z 侧给立体商贩站立零穿模）
  const crate = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.32, 0.26, 0.44, 14)), mats.basinRim);
  crate.position.set(-inward * 0.52, 0.22, -1.62);
  root.add(crate);

  // 棚架立柱（偏围墙侧，给前排货盘让出俯视视野）
  const poleGeo = geo.track(new THREE.CylinderGeometry(0.06, 0.065, 2.55, 10));
  for (const dz of [-1.26, 1.26]) {
    const backPole = new THREE.Mesh(poleGeo, mats.wood);
    backPole.position.set(-inward * 0.74, 1.275, dz);
    const frontPole = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.055, 0.06, 2.25, 10)), mats.wood);
    frontPole.position.set(inward * 0.26, 1.125, dz);
    root.add(backPole, frontPole);
  }

  // 按商户种类匹配专属条纹布棚
  const awningMat =
    kind === 'fish'
      ? variant === 0
        ? mats.awningRed
        : mats.awningBlue
      : kind === 'fruit'
        ? mats.awningOrange
        : kind === 'veggie'
          ? mats.awningGreen
          : mats.awningBrown;
  const awning = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.56, 0.11, 3.28)), awningMat);
  awning.position.set(-inward * 0.25, 2.48, 0);
  awning.rotation.z = -inward * 0.22;
  root.add(awning);

  const scallopGeo = geo.track(softVolume(0.18, 0.16, 0.34, 0.9));
  for (let i = -4; i <= 4; i++) {
    const sc = new THREE.Mesh(scallopGeo, mats.houseTrim);
    sc.position.set(inward * 0.48, 2.28, i * 0.36);
    root.add(sc);
  }

  // 可倾覆货盘（鱼摊为冰床木鱼盆；水果/蔬菜为浅木果菜篮；面包为原木衬布托盘）
  const frontX = inward * 0.52;
  const basinOriginY = 1.1;
  const basinGroup = new THREE.Group();
  basinGroup.position.set(frontX, basinOriginY, 0);
  if (kind === 'bakery') {
    const tray = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.24, 0.12, 1.56)), mats.wood);
    const cloth = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.08, 0.04, 1.38)), mats.houseTrim);
    cloth.position.set(0, 0.07, 0);
    basinGroup.add(tray, cloth);
  } else {
    const basin = new THREE.Mesh(
      geo.track(new THREE.CylinderGeometry(0.78, 0.64, 0.22, 18)),
      kind === 'fish' ? mats.basinRim : mats.fenceWood,
    );
    const linerMat = kind === 'fish' ? mats.iceBed : kind === 'fruit' ? mats.breadLight : mats.houseTrim;
    const liner = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.68, 0.68, 0.07, 18)), linerMat);
    liner.position.set(0, 0.09, 0);
    basinGroup.add(basin, liner);
  }
  root.add(basinGroup);

  let stolenFish: THREE.Group;
  let setGoldenFish: FishStallRig['setGoldenFish'] = () => {};
  let spilledFish: SpilledFishSlot[];

  if (kind === 'fish') {
    // 中央大鱼可偷，盆边的两条蓝鱼随货盘滑落。
    ({ root: stolenFish, setGoldenFish } = createFishVariants(mats, 1.62));
    stolenFish.scale.setScalar(1.38);
    stolenFish.position.set(frontX + 0.12 * inward, 1.38, 0.02);
    stolenFish.rotation.y = 0.55 + inward * 0.35;
    stolenFish.rotation.z = 0.36;
    root.add(stolenFish);

    const spillSpecs = [
      { fx: -0.14, fy: 0.0, fz: -0.26, rotY: -0.45 + inward * 0.35, rotZ: 0.36, landX: inward * 1.85, landZ: -0.58 },
      { fx: -0.1, fy: 0.02, fz: 0.28, rotY: -0.35 + inward * 0.35, rotZ: 0.34, landX: inward * 2.15, landZ: 0.52 },
    ];
    spilledFish = spillSpecs.map((sp) => {
      const mesh = mats.marketProps.create('fish', 0.76);
      mesh.scale.setScalar(1.24);
      const restPos = new THREE.Vector3(frontX + sp.fx, 1.32 + sp.fy, sp.fz);
      mesh.position.copy(restPos);
      mesh.rotation.y = sp.rotY;
      mesh.rotation.z = sp.rotZ;
      root.add(mesh);
      return {
        mesh,
        restPos,
        restRotY: sp.rotY,
        restRotZ: sp.rotZ,
        landOffsetX: sp.landX,
        landOffsetZ: sp.landZ,
      };
    });
  } else {
    // 水果 / 蔬菜 / 面包摊：没有可叼走的鱼，4 件立体商品在误踩时全部随盘滚落满地
    stolenFish = new THREE.Group();
    stolenFish.visible = false;
    root.add(stolenFish);

    const itemSpecs = [
      { fx: 0.16 * inward, fy: 0.04, fz: -0.28, rotY: 0.35, rotZ: 0.12, landX: inward * 1.9, landZ: -0.78 },
      { fx: -0.16 * inward, fy: 0.02, fz: 0.3, rotY: -0.55, rotZ: -0.1, landX: inward * 2.2, landZ: 0.68 },
      { fx: -0.14 * inward, fy: 0.04, fz: -0.22, rotY: 0.9, rotZ: 0.14, landX: inward * 1.55, landZ: -0.22 },
      { fx: 0.18 * inward, fy: 0.02, fz: 0.24, rotY: -0.25, rotZ: -0.08, landX: inward * 2.45, landZ: 0.18 },
    ];
    spilledFish = itemSpecs.map((sp, idx) => {
      let mesh: THREE.Group;
      if (kind === 'fruit') {
        mesh = idx === 1 ? mats.marketProps.create('orange', 0.36) : createFruitItemMesh(mats, geo, idx);
      } else if (kind === 'veggie' && (idx === 0 || idx === 2)) {
        const produce = idx === 0 ? mats.marketProps.create('celery', 0.68) : mats.marketProps.create('leaf', 0.49);
        produce.rotation.x = -1.25;
        mesh = new THREE.Group().add(produce);
      } else {
        mesh = kind === 'veggie' ? createVeggieItemMesh(mats, geo, idx) : createBakeryItemMesh(mats, geo, idx);
      }
      mesh.scale.setScalar(1.18);
      const restPos = new THREE.Vector3(frontX + sp.fx, 1.33 + sp.fy, sp.fz);
      mesh.position.copy(restPos);
      mesh.rotation.y = sp.rotY;
      mesh.rotation.z = sp.rotZ;
      root.add(mesh);
      return {
        mesh,
        restPos,
        restRotY: sp.rotY,
        restRotZ: sp.rotZ,
        landOffsetX: sp.landX,
        landOffsetZ: sp.landZ,
      };
    });
  }

  // 摊前地面柔和提示环（仅鱼摊显示，一眼区别鱼摊与其他商户）
  const baitRing = new THREE.Mesh(geo.track(new THREE.RingGeometry(0.68, 0.92, 26)), mats.baitRing);
  baitRing.rotation.x = -Math.PI / 2;
  baitRing.position.set(inward * 1.25, 0.03, 0);
  baitRing.visible = false;
  root.add(baitRing);

  enableShadows(root, true, true);
  baitRing.castShadow = false;
  baitRing.receiveShadow = false;

  // 桌面、棚架、檐边、牌柱与木筐按材质合并；会翻倒的货盘与商品保持独立。
  const keepDynamic = new Set<THREE.Object3D>([basinGroup, stolenFish, ...spilledFish.map((s) => s.mesh)]);
  mergeStaticMeshes(root, geo, keepDynamic);

  // 合并后再挂共享招牌，避免每个摊位复制顶点或丢失浮雕顶点色。
  const sign = mats.createMarketMesh(kind);
  sign.name = `stall-sign-${kind}`;
  sign.position.set(signX + inward * 0.02, signY, 1.18);
  sign.rotation.set(-0.66, inward * 0.28, 0, 'YXZ');
  sign.updateMatrix();
  sign.matrixAutoUpdate = false;
  root.add(sign);

  return { kind, root, basinGroup, basinOriginX: frontX, basinOriginY, stolenFish, setGoldenFish, spilledFish, baitRing };
}

/**
 * 墙上每个上箭头对应一座红白横栏，顶部黄牌供玩家提前辨认。
 */
export function createWallObstacleModel(mats: MaterialLibrary, geo: GeometryTracker): THREE.Group {
  const root = new THREE.Group();

  // 两侧底座立柱，跨骑在白墙顶帽上
  const postGeo = geo.track(new THREE.CylinderGeometry(0.08, 0.1, 1.28, 10));
  for (const sx of [-0.62, 0.62]) {
    const post = new THREE.Mesh(postGeo, mats.wood);
    post.position.set(sx, 0.64, 0);
    root.add(post);
  }

  // 红白相间警示横杠（上下两根，极高对比度）
  const barSegGeo = geo.track(new THREE.BoxGeometry(0.32, 0.2, 0.24));
  for (const y of [0.58, 1.02]) {
    for (let i = 0; i < 5; i++) {
      const x = -0.64 + i * 0.32;
      const mat = i % 2 === 0 ? mats.alertRed : mats.shirtWhite;
      const seg = new THREE.Mesh(barSegGeo, mat);
      seg.position.set(x, y, 0);
      root.add(seg);
    }
  }

  // 顶部亮黄警示三角牌 + 红色感叹号
  const signBoard = new THREE.Mesh(geo.track(new THREE.ConeGeometry(0.46, 0.68, 3)), mats.starGold);
  signBoard.position.set(0, 1.54, 0);
  signBoard.rotation.y = Math.PI / 6;
  root.add(signBoard);

  const exclBar = new THREE.Mesh(geo.track(softVolume(0.11, 0.28, 0.14, 0.8)), mats.alertRed);
  exclBar.position.set(0, 1.62, 0.16);
  const exclDot = new THREE.Mesh(geo.track(softVolume(0.11, 0.11, 0.14, 0.9)), mats.alertRed);
  exclDot.position.set(0, 1.4, 0.16);
  root.add(exclBar, exclDot);

  enableShadows(root, true, true);
  mergeStaticMeshes(root, geo);
  return root;
}

/**
 * 构建飘浮在天际的软糯奶油白云（参考《绵绵牧场》天空云朵，不投射硬影）。
 */
export function createCloudMesh(mats: MaterialLibrary, geo: GeometryTracker, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0, 0.18, 0, 2.4, 1.35, 1.65],
    [-1.1, -0.05, 0.1, 1.6, 1.0, 1.3],
    [1.15, -0.08, -0.05, 1.55, 0.98, 1.25],
    [0.25, 0.48, -0.1, 1.45, 1.05, 1.2],
  ];
  for (const [x, y, z, w, h, d] of puffs) {
    const m = new THREE.Mesh(geo.track(softVolume(w, h, d, 0.94)), mats.cloud);
    m.position.set(x, y, z);
    g.add(m);
  }
  enableShadows(g, false, false);
  mergeStaticMeshes(g, geo);
  g.scale.setScalar(scale);
  return g;
}

/**
 * 多球体蓬松粘土树冠（橄榄嫩绿、苔藓深绿与柔春樱粉树种）：
 * 树干修长挺拔、树冠紧凑饱满（最大水平半径 ≤ 1.28m），与围墙防盗网和房屋保持充足净空不遮挡视线。
 */
function createTreeMesh(mats: MaterialLibrary, geo: GeometryTracker, seed: number): THREE.Group {
  const g = new THREE.Group();
  const crownBaseY = 2.35 + (seed % 3) * 0.32;
  // 中央叶团的底部比冠层基准高 0.36m，让整个干顶截面嵌入叶团。
  const trunkH = crownBaseY + 0.65;
  const trunk = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.19, 0.32, trunkH, 12)), mats.treeTrunk);
  trunk.position.set(0, trunkH * 0.5, 0);
  const rootFlange = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.32, 0.46, 0.24, 12)), mats.treeTrunk);
  rootFlange.position.set(0, 0.12, 0);
  g.add(trunk, rootFlange);

  const isBlossom = seed % 5 === 3;
  const crown = mats.treeCanopy;
  const topMat = isBlossom ? crown.blossomLight : seed % 2 === 0 ? crown.light : crown.mid;
  const midMat = isBlossom ? crown.blossom : crown.mid;
  const baseMat = isBlossom ? crown.blossom : crown.dark;

  const lobes: Array<[number, number, number, number, THREE.MeshStandardMaterial]> = [
    [0, crownBaseY + 1.15, 0, 1.72, topMat],
    [-0.56, crownBaseY + 0.78, 0.32, 1.22, midMat],
    [0.58, crownBaseY + 0.84, -0.26, 1.26, topMat],
    [0.18, crownBaseY + 0.56, 0.58, 1.14, baseMat],
    [-0.28, crownBaseY + 0.64, -0.56, 1.18, baseMat],
    [0.12, crownBaseY + 1.56, -0.08, 1.04, topMat],
  ];
  for (const [lx, ly, lz, s, mat] of lobes) {
    const lobe = new THREE.Mesh(geo.track(softVolume(s, s * 0.92, s, 0.92)), mat);
    lobe.position.set(lx, ly, lz);
    g.add(lobe);
  }

  g.rotation.y = (seed * 1.17) % (Math.PI * 2);
  return g;
}

/** 圆润矮灌木花丛（点缀院落草地，半径 ≤ 0.6m 不贴墙不贴房） */
function createBushCluster(mats: MaterialLibrary, geo: GeometryTracker, seed: number): THREE.Group {
  const g = new THREE.Group();
  const specs: Array<[number, number, number, number, THREE.MeshStandardMaterial]> = [
    [0, 0.3, 0, 0.8, mats.canopyMid],
    [-0.36, 0.22, 0.18, 0.56, mats.canopyDark],
    [0.34, 0.24, -0.16, 0.58, mats.canopyLight],
  ];
  for (const [x, y, z, s, mat] of specs) {
    const m = new THREE.Mesh(geo.track(softVolume(s, s * 0.78, s, 0.92)), mat);
    m.position.set(x, y, z);
    g.add(m);
  }
  // 灌木旁点缀 2 朵小碎花
  const flowerMats = [mats.flowerCream, mats.flowerYellow, mats.flowerPink];
  const flowerGeo = geo.track(softVolume(0.15, 0.09, 0.15, 0.92));
  for (let i = 0; i < 2; i++) {
    const fl = new THREE.Mesh(flowerGeo, flowerMats[(seed + i) % flowerMats.length]);
    fl.position.set((i === 0 ? -0.38 : 0.4), 0.09, i === 0 ? 0.36 : -0.3);
    g.add(fl);
  }
  return g;
}

/** 迷你院落木栅栏（呼应《绵绵牧场》草坡木围栏） */
function createWoodenFence(mats: MaterialLibrary, geo: GeometryTracker, length = 5.4): THREE.Group {
  const g = new THREE.Group();
  const postCount = 4;
  const postGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.065, 0.85, 8));
  for (let i = 0; i < postCount; i++) {
    const z = -length / 2 + (i / (postCount - 1)) * length;
    const post = new THREE.Mesh(postGeo, mats.fenceWood);
    post.position.set(0, 0.425, z);
    g.add(post);
  }
  const railGeo = geo.track(new THREE.BoxGeometry(0.08, 0.09, length + 0.12));
  for (const ry of [0.34, 0.66]) {
    const rail = new THREE.Mesh(railGeo, mats.fenceWood);
    rail.position.set(0, ry, 0);
    g.add(rail);
  }
  return g;
}

function createHouseMesh(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  side: 'left' | 'right',
  seed: number,
): THREE.Group {
  const g = new THREE.Group();
  const inward = side === 'left' ? 1 : -1;
  const width = 4.5 + (seed % 2) * 0.55;
  const depth = 6.2 + (seed % 3) * 0.65;
  const height = 4.1 + (seed % 3) * 0.75;

  // 暖石基座（y: 0 ~ 0.42）
  const base = new THREE.Mesh(geo.track(new THREE.BoxGeometry(width + 0.18, 0.42, depth + 0.18)), mats.houseBase);
  base.position.set(0, 0.21, 0);
  g.add(base);

  // 暖奶油白墙身（y: 0.42 ~ height + 0.42）
  const wall = new THREE.Mesh(geo.track(new THREE.BoxGeometry(width, height, depth)), mats.houseWall);
  wall.position.set(0, 0.42 + height / 2, 0);
  g.add(wall);

  // 双坡人字暖陶瓦顶
  const roofH = 1.68;
  const wallTopY = 0.42 + height;
  const roofDepth = depth + 0.7;
  const halfW = width * 0.5;
  const overhangX = 0.52;
  const slopeRun = halfW + overhangX;
  const slopeLen = Math.hypot(slopeRun, roofH);
  const slopeAngle = Math.atan2(roofH, slopeRun);

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfW, 0);
  gableShape.lineTo(halfW, 0);
  gableShape.lineTo(0, roofH - 0.04);
  gableShape.closePath();
  const gableGeo = geo.track(
    new THREE.ExtrudeGeometry(gableShape, { depth, bevelEnabled: false }),
  );
  gableGeo.translate(0, 0, -depth / 2);
  const gable = new THREE.Mesh(gableGeo, mats.houseWall);
  gable.position.set(0, wallTopY, 0);
  g.add(gable);

  const slabThickness = 0.18;
  const slopeGeo = geo.track(new THREE.BoxGeometry(slopeLen, slabThickness, roofDepth));
  for (const s of [-1, 1] as const) {
    const slope = new THREE.Mesh(slopeGeo, mats.roofTile);
    slope.position.set(s * (slopeRun * 0.5), wallTopY + roofH * 0.5 + 0.05, 0);
    slope.rotation.z = -s * slopeAngle;
    g.add(slope);
  }

  // 圆润屋脊梁 + 可爱小烟囱
  const ridge = new THREE.Mesh(
    geo.track(softVolume(0.36, 0.28, roofDepth + 0.1, 0.72)),
    mats.roofRidge,
  );
  ridge.position.set(0, wallTopY + roofH + 0.08, 0);
  g.add(ridge);

  if (seed % 2 === 0) {
    const chimney = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.56, 1.15, 0.56)), mats.houseWall);
    chimney.position.set(-inward * 0.75, wallTopY + roofH * 0.78, -depth * 0.22);
    const chimCap = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.68, 0.16, 0.68)), mats.roofRidge);
    chimCap.position.set(-inward * 0.75, wallTopY + roofH * 0.78 + 0.62, -depth * 0.22);
    g.add(chimney, chimCap);
  }

  // 朝向街道的暖木框窗 + 窗台小花箱
  const frameGeo = geo.track(new THREE.BoxGeometry(0.14, 1.05, 1.05));
  const paneGeo = geo.track(new THREE.BoxGeometry(0.06, 0.82, 0.82));
  const boxGeo = geo.track(new THREE.BoxGeometry(0.24, 0.2, 1.14));
  const bloomGeo = geo.track(softVolume(0.2, 0.16, 0.2, 0.9));
  const flowerMats = [mats.flowerPink, mats.flowerYellow, mats.flowerCream];
  for (const dz of [-depth * 0.24, depth * 0.24]) {
    const wx = inward * (width * 0.5 + 0.04);
    const wy = 0.42 + height * 0.65;
    const frame = new THREE.Mesh(frameGeo, mats.windowWood);
    frame.position.set(wx, wy, dz);
    const pane = new THREE.Mesh(paneGeo, mats.windowPane);
    pane.position.set(wx + inward * 0.055, wy, dz);
    const planter = new THREE.Mesh(boxGeo, mats.fenceWood);
    planter.position.set(wx + inward * 0.09, wy - 0.56, dz);
    g.add(frame, pane, planter);

    for (let f = -1; f <= 1; f++) {
      const bloom = new THREE.Mesh(bloomGeo, flowerMats[(seed + f + 3) % flowerMats.length]);
      bloom.position.set(wx + inward * 0.1, wy - 0.41, dz + f * 0.3);
      g.add(bloom);
    }
  }

  return g;
}

/**
 * 构建单段可循环复用的 3D 暖奶油绘本市井街道（长 SEGMENT_LENGTH = 36m）：
 * 中间暖沙土小路 → 两侧米砖商贩区 → 暖白灰泥围墙 → 墙后民房、多团粘土树、木栅栏与花丛。
 */
export function createStreetSegment(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  segmentIndex: number,
): THREE.Group {
  const L = WORLD_METRICS.SEGMENT_LENGTH;
  const g = new THREE.Group();

  // 1. 远景日光花草地基底（顶面严格在 y = -0.04）
  const yard = new THREE.Mesh(geo.track(new THREE.BoxGeometry(72, 0.2, L)), mats.yardGrass);
  yard.position.set(0, -0.14, 0);
  yard.receiveShadow = true;
  yard.castShadow = false;
  g.add(yard);

  // 2. 中间暖沙土小路（顶面严格在 y = 0.0，宽度 6.2m）
  const road = new THREE.Mesh(geo.track(new THREE.BoxGeometry(WORLD_METRICS.ROAD_HALF_WIDTH * 2, 0.08, L)), mats.road);
  road.position.set(0, -0.04, 0);
  road.receiveShadow = true;
  road.castShadow = false;
  g.add(road);

  const sidewalkW = WORLD_METRICS.SIDEWALK_OUTER_X - WORLD_METRICS.SIDEWALK_INNER_X;
  const sidewalkCenter = (WORLD_METRICS.SIDEWALK_INNER_X + WORLD_METRICS.SIDEWALK_OUTER_X) / 2;
  const wallH = WORLD_METRICS.WALL_TOP_Y - 0.14;

  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? -1 : 1;

    // 圆润暖米路缘石
    const curb = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.14, 0.11, L)), mats.curb);
    curb.position.set(sign * (WORLD_METRICS.ROAD_HALF_WIDTH + 0.07), 0.055, 0);
    curb.receiveShadow = true;
    curb.castShadow = true;
    g.add(curb);

    // 商贩区米砖地面
    const walk = new THREE.Mesh(geo.track(new THREE.BoxGeometry(sidewalkW, 0.08, L)), mats.sidewalk);
    walk.position.set(sign * sidewalkCenter, -0.04, 0);
    walk.receiveShadow = true;
    walk.castShadow = false;
    g.add(walk);

    // 白色围墙主墙体（暖奶油灰泥，底 y=0，顶 y=2.01）
    const wallBody = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(WORLD_METRICS.WALL_WIDTH, wallH, L)),
      mats.whiteWall,
    );
    wallBody.position.set(sign * WORLD_METRICS.WALL_CENTER_X, wallH / 2, 0);
    wallBody.castShadow = true;
    wallBody.receiveShadow = true;
    g.add(wallBody);

    // 围墙柔青压顶瓦片（y = 2.01 ~ 2.15，猫爪精准落 y = 2.15）
    const wallCap = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(WORLD_METRICS.WALL_CAP_WIDTH, 0.14, L)),
      mats.wallTile,
    );
    wallCap.position.set(sign * WORLD_METRICS.WALL_CENTER_X, wallH + 0.07, 0);
    wallCap.castShadow = true;
    wallCap.receiveShadow = true;
    g.add(wallCap);

    // 围墙正中一排竖杆防盗网（一根一根等距立起，供猫咪左右蛇形穿梭）
    const wallX = sign * WORLD_METRICS.WALL_CENTER_X;
    const baseRail = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(0.11, 0.05, L)),
      mats.fenceRailDark,
    );
    baseRail.position.set(wallX, WORLD_METRICS.WALL_TOP_Y + 0.025, 0);
    baseRail.castShadow = true;
    baseRail.receiveShadow = true;
    g.add(baseRail);

    const barSpacing = WORLD_METRICS.WALL_BAR_SPACING;
    const barH = WORLD_METRICS.WALL_BAR_HEIGHT;
    const barCount = Math.floor(L / barSpacing);
    const barGeo = geo.track(new THREE.CylinderGeometry(0.052, 0.058, barH, 8));
    const capGeo = geo.track(new THREE.SphereGeometry(0.072, 8, 8));
    const footGeo = geo.track(new THREE.BoxGeometry(0.14, 0.07, 0.14));

    const barInst = new THREE.InstancedMesh(barGeo, mats.fenceRailDark, barCount);
    const capInst = new THREE.InstancedMesh(capGeo, mats.fenceCapBright, barCount);
    const footInst = new THREE.InstancedMesh(footGeo, mats.fenceRailDark, barCount);
    const dummy = new THREE.Object3D();

    for (let k = 0; k < barCount; k++) {
      const bz = -L / 2 + barSpacing * 0.5 + k * barSpacing;
      dummy.position.set(wallX, WORLD_METRICS.WALL_TOP_Y + 0.04 + barH * 0.5, bz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barInst.setMatrixAt(k, dummy.matrix);

      dummy.position.set(wallX, WORLD_METRICS.WALL_TOP_Y + 0.04 + barH + 0.04, bz);
      dummy.scale.set(1, 1.32, 1);
      dummy.updateMatrix();
      capInst.setMatrixAt(k, dummy.matrix);

      dummy.position.set(wallX, WORLD_METRICS.WALL_TOP_Y + 0.055, bz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      footInst.setMatrixAt(k, dummy.matrix);
    }
    barInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    footInst.instanceMatrix.needsUpdate = true;
    barInst.castShadow = true;
    barInst.receiveShadow = true;
    capInst.castShadow = true;
    capInst.receiveShadow = false;
    footInst.castShadow = false;
    footInst.receiveShadow = true;
    g.add(barInst, capInst, footInst);

    // 墙垛柱
    const pillarGeo = geo.track(new THREE.BoxGeometry(WORLD_METRICS.WALL_WIDTH + 0.16, wallH - 0.02, 0.44));
    for (let pz = -L / 2 + 4.5; pz < L / 2; pz += 9) {
      const pillar = new THREE.Mesh(pillarGeo, mats.whiteWall);
      pillar.position.set(sign * WORLD_METRICS.WALL_CENTER_X, (wallH - 0.02) / 2, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      g.add(pillar);
    }

    // 围墙外侧花草院落：3 栋暖陶瓦民房（外移留出舒展庭院与房距）
    const houseZList = [-11.5, 0.5, 12.2];
    houseZList.forEach((hz, idx) => {
      const seed = segmentIndex * 7 + idx * 3 + (side === 'left' ? 1 : 2);
      const house = createHouseMesh(mats, geo, side, seed);
      house.position.set(sign * (11.45 + (seed % 2) * 0.55), 0, hz);
      enableShadows(house, true, true);
      g.add(house);
    });

    // 院落迷你木栅栏（落在相邻两房间隙正中，与房屋、围墙及灌木彻底分离）
    const fence = createWoodenFence(mats, geo, 3.4);
    fence.position.set(sign * 9.3, 0, -17.65);
    enableShadows(fence, true, true);
    g.add(fence);

    // 围墙外庭院空隙里的蓬松粘土树（远离围墙外沿 ≥1.1m 且位于两房空隙正中，零遮挡零穿模）
    const treeZList = [-5.5, 6.4, 17.2];
    treeZList.forEach((tz, t) => {
      const tree = createTreeMesh(mats, geo, segmentIndex * 5 + t * 3 + (side === 'left' ? 0 : 2));
      tree.position.set(sign * (t === 2 ? 13.6 : 9.8), 0, tz);
      enableShadows(tree, true, true);
      g.add(tree);
    });

    // 墙外与民房之间的草坪花带灌木（稳稳居中于 x=8.15，正对三栋民房门前，零穿模）
    const bushZList = [-11.5, 0.5, 12.2];
    bushZList.forEach((bz, b) => {
      const bush = createBushCluster(mats, geo, segmentIndex * 3 + b + (side === 'left' ? 0 : 1));
      bush.position.set(sign * 8.15, 0, bz);
      enableShadows(bush, true, true);
      g.add(bush);
    });
  }

  // 街巷上空跨街彩旗与暖色灯串（高悬于 y = 4.9~5.6m，远高于防盗网 3.19m，丰富天际线且零挡视野）
  const spanHalfX = 7.45;
  const anchorY = 5.55;
  const sagDip = 0.68;
  const poleGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.072, anchorY + 0.15, 6));
  const ropeSegGeo = geo.track(new THREE.BoxGeometry(1.18, 0.028, 0.028));
  const flagGeo = geo.track(new THREE.ConeGeometry(0.19, 0.36, 3));
  const bulbGeo = geo.track(new THREE.SphereGeometry(0.125, 8, 8));
  const flagMats = [mats.buntingRed, mats.buntingGold, mats.buntingTeal];

  for (const [spanIdx, zPos] of [-9.5, 8.5].entries()) {
    for (const sign of [-1, 1] as const) {
      const pole = new THREE.Mesh(poleGeo, mats.fenceWood);
      pole.position.set(sign * spanHalfX, (anchorY + 0.15) * 0.5, zPos);
      pole.castShadow = false;
      pole.receiveShadow = false;
      g.add(pole);
    }

    const ropeSteps = 14;
    for (let s = 0; s < ropeSteps; s++) {
      const t0 = s / ropeSteps;
      const t1 = (s + 1) / ropeSteps;
      const x0 = THREE.MathUtils.lerp(-spanHalfX, spanHalfX, t0);
      const x1 = THREE.MathUtils.lerp(-spanHalfX, spanHalfX, t1);
      const y0 = anchorY - 4 * sagDip * t0 * (1 - t0);
      const y1 = anchorY - 4 * sagDip * t1 * (1 - t1);
      const seg = new THREE.Mesh(ropeSegGeo, mats.windowWood);
      seg.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, zPos);
      seg.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      seg.castShadow = false;
      seg.receiveShadow = false;
      g.add(seg);
    }

    const itemCount = 11;
    for (let k = 1; k < itemCount; k++) {
      const t = k / itemCount;
      const ix = THREE.MathUtils.lerp(-spanHalfX, spanHalfX, t);
      const iy = anchorY - 4 * sagDip * t * (1 - t);
      if (k % 2 === 1) {
        const flag = new THREE.Mesh(flagGeo, flagMats[(k + spanIdx + segmentIndex) % flagMats.length]);
        flag.position.set(ix, iy - 0.19, zPos);
        flag.rotation.x = Math.PI;
        flag.scale.set(1, 1, 0.25);
        flag.castShadow = false;
        flag.receiveShadow = false;
        g.add(flag);
      } else {
        const bulb = new THREE.Mesh(bulbGeo, mats.lanternGlow);
        bulb.position.set(ix, iy - 0.11, zPos);
        bulb.castShadow = false;
        bulb.receiveShadow = false;
        g.add(bulb);
      }
    }
  }

  // 整段街景（地面、围墙、民房、树、栅栏、花丛、上空彩旗与灯串）全部静止：按材质 + 阴影标记合并，
  // 防盗网三组 InstancedMesh 保持实例化。每段合并后保持极低绘制批次。
  mergeStaticMeshes(g, geo);
  return g;
}

export interface FinaleCatDoorRig {
  root: THREE.Group;
  glowHalo: THREE.Mesh;
  floorGlow: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  floorGlowMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function createSoftPortalGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.04, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 253, 244, 0.92)');
  grad.addColorStop(0.58, 'rgba(255, 248, 224, 0.42)');
  grad.addColorStop(1, 'rgba(255, 248, 224, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 第 10 关终章「死胡同墙壁 + 散发柔和白光的圆拱猫洞」：
 * 横贯整条街巷并与两侧白墙、防盗网无缝闭合，中央圆拱猫洞透出温暖纯净的白色亮光。
 */
export function createFinaleCatDoorModel(mats: MaterialLibrary, geo: GeometryTracker): FinaleCatDoorRig {
  const root = new THREE.Group();
  root.visible = false;

  const wallW = WORLD_METRICS.WALL_CENTER_X * 2 + 2.4;
  const wallH = 3.75;
  const wallDepth = 0.92;
  const doorHalfW = 0.86;
  const doorStraightH = 1.08;
  const doorArchR = doorHalfW;

  // 带中央圆拱猫洞开口的死胡同实体白墙
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-wallW * 0.5, 0);
  wallShape.lineTo(-doorHalfW, 0);
  wallShape.lineTo(-doorHalfW, doorStraightH);
  wallShape.absarc(0, doorStraightH, doorArchR, Math.PI, 0, true);
  wallShape.lineTo(doorHalfW, 0);
  wallShape.lineTo(wallW * 0.5, 0);
  wallShape.lineTo(wallW * 0.5, wallH);
  wallShape.lineTo(-wallW * 0.5, wallH);
  wallShape.closePath();

  const wallGeo = geo.track(
    new THREE.ExtrudeGeometry(wallShape, { depth: wallDepth, bevelEnabled: false, curveSegments: 24 }),
  );
  wallGeo.translate(0, 0, -wallDepth * 0.5);
  const wallMesh = new THREE.Mesh(wallGeo, mats.whiteWall);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  root.add(wallMesh);

  // 墙顶柔青压顶瓦片 + 齐整防盗网栏杆（与左右街墙统一）
  const coping = new THREE.Mesh(
    geo.track(new THREE.BoxGeometry(wallW + 0.2, 0.2, wallDepth + 0.16)),
    mats.wallTile,
  );
  coping.position.set(0, wallH + 0.08, 0);
  coping.castShadow = true;
  coping.receiveShadow = true;
  root.add(coping);

  const barH = 0.85;
  const barGeo = geo.track(new THREE.CylinderGeometry(0.048, 0.052, barH, 8));
  const capGeo = geo.track(new THREE.SphereGeometry(0.068, 8, 8));
  for (let bx = -wallW * 0.45; bx <= wallW * 0.45 + 0.01; bx += 0.92) {
    const bar = new THREE.Mesh(barGeo, mats.fenceRailDark);
    bar.position.set(bx, wallH + 0.18 + barH * 0.5, 0);
    const cap = new THREE.Mesh(capGeo, mats.fenceCapBright);
    cap.position.set(bx, wallH + 0.18 + barH + 0.04, 0);
    root.add(bar, cap);
  }

  // 猫洞外沿暖木圆润门框 + 顶部俏皮一对小猫耳门楣
  const frameOuter = new THREE.Shape();
  const framePad = 0.16;
  frameOuter.moveTo(-(doorHalfW + framePad), 0);
  frameOuter.lineTo(-(doorHalfW + framePad), doorStraightH);
  frameOuter.absarc(0, doorStraightH, doorArchR + framePad, Math.PI, 0, true);
  frameOuter.lineTo(doorHalfW + framePad, 0);
  frameOuter.lineTo(doorHalfW, 0);
  frameOuter.lineTo(doorHalfW, doorStraightH);
  frameOuter.absarc(0, doorStraightH, doorArchR, 0, Math.PI, false);
  frameOuter.lineTo(-doorHalfW, 0);
  frameOuter.closePath();

  const frameGeo = geo.track(
    new THREE.ExtrudeGeometry(frameOuter, { depth: 0.14, bevelEnabled: false, curveSegments: 24 }),
  );
  const frameMesh = new THREE.Mesh(frameGeo, mats.wood);
  frameMesh.position.set(0, 0, wallDepth * 0.5 - 0.02);
  frameMesh.castShadow = true;
  root.add(frameMesh);

  // 猫洞顶左右一对暖木小猫耳装饰
  const earGeo = geo.track(new THREE.ConeGeometry(0.24, 0.44, 12));
  for (const s of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeo, mats.wood);
    ear.position.set(s * 0.62, doorStraightH + doorArchR + 0.06, wallDepth * 0.5 + 0.04);
    ear.rotation.z = -s * 0.34;
    ear.scale.set(1, 1, 0.42);
    root.add(ear);
  }

  // 猫洞内部纯白高亮自发光通道（从洞口望进去是纯净耀眼的暖白色亮光！）
  const coreShape = new THREE.Shape();
  coreShape.moveTo(-doorHalfW - 0.04, 0);
  coreShape.lineTo(-doorHalfW - 0.04, doorStraightH);
  coreShape.absarc(0, doorStraightH, doorArchR + 0.04, Math.PI, 0, true);
  coreShape.lineTo(doorHalfW + 0.04, 0);
  coreShape.closePath();
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const coreMesh = new THREE.Mesh(geo.track(new THREE.ShapeGeometry(coreShape, 24)), coreMat);
  coreMesh.position.set(0, 0, -wallDepth * 0.35);
  root.add(coreMesh);

  // 猫洞内壁也铺纯白发光过渡衬里，防止侧面看到暗灰厚度
  const innerLinerMat = new THREE.MeshBasicMaterial({ color: '#fffdf4', side: THREE.BackSide });
  const innerLiner = new THREE.Mesh(
    geo.track(new THREE.CylinderGeometry(doorArchR + 0.01, doorArchR + 0.01, wallDepth + 0.08, 24, 1, true, 0, Math.PI)),
    innerLinerMat,
  );
  innerLiner.rotation.x = Math.PI * 0.5;
  innerLiner.rotation.z = Math.PI * 0.5;
  innerLiner.position.set(0, doorStraightH, 0);
  root.add(innerLiner);

  // 洞口溢出的柔和暖白光晕 + 地面白色柔光光毯
  const glowTex = createSoftPortalGlowTexture();
  const haloMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: '#fffef8',
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  // 光晕轻微内嵌在木质猫耳门框后方，既透出柔白圣光又完整保留可爱圆拱猫耳门框轮廓
  const glowHalo = new THREE.Mesh(geo.track(new THREE.PlaneGeometry(3.3, 3.0)), haloMat);
  glowHalo.position.set(0, 1.18, wallDepth * 0.5 - 0.08);
  root.add(glowHalo);

  const floorGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: '#fffdf2',
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const floorGlow = new THREE.Mesh(geo.track(new THREE.PlaneGeometry(4.6, 5.4)), floorGlowMat);
  floorGlow.rotation.x = -Math.PI * 0.5;
  floorGlow.position.set(0, 0.04, wallDepth * 0.5 + 2.2);
  root.add(floorGlow);

  // 墙根两侧装点暖阳灌木与小花，与两侧街景自然融合
  for (const s of [-1, 1] as const) {
    const bush = createBushCluster(mats, geo, s < 0 ? 11 : 14);
    bush.position.set(s * 3.1, 0, wallDepth * 0.5 + 0.55);
    enableShadows(bush, true, true);
    root.add(bush);
  }

  // 墙后暖色草坡遮挡远方地平线，强化死胡同归宿感
  const backdrop = new THREE.Mesh(geo.track(new THREE.BoxGeometry(wallW + 6, wallH + 0.5, 0.4)), mats.houseWall);
  backdrop.position.set(0, (wallH + 0.5) * 0.5, -wallDepth * 0.5 - 0.35);
  root.add(backdrop);

  return {
    root,
    glowHalo,
    floorGlow,
    haloMat,
    floorGlowMat,
    dispose: () => {
      coreMat.dispose();
      innerLinerMat.dispose();
      haloMat.dispose();
      floorGlowMat.dispose();
      glowTex.dispose();
    },
  };
}

/**
 * 围墙栏杆头蓝色高压电流系统：
 * - 单次实例化绘制整排通电侧栏杆头电晕球 + 相邻栏杆头间双层蓝白高压锯齿电弧；
 * - 精准对准街景栏杆头世界坐标 (sign * WALL_CENTER_X, 3.27, n * 1.8 + 0.9)，零每帧分配。
 */
export class WallElectricArcSystem {
  readonly root = new THREE.Group();
  private readonly postCount = 56;
  private readonly segsPerSpan = 3;
  private readonly arcsPerSpan = 2;
  private readonly capGlowInst: THREE.InstancedMesh;
  private readonly capCoreInst: THREE.InstancedMesh;
  private readonly arcGlowInst: THREE.InstancedMesh;
  private readonly arcCoreInst: THREE.InstancedMesh;
  private readonly capGlowMat: THREE.MeshBasicMaterial;
  private readonly capCoreMat: THREE.MeshBasicMaterial;
  private readonly arcGlowMat: THREE.MeshBasicMaterial;
  private readonly arcCoreMat: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly posA = new THREE.Vector3();
  private readonly posB = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.root.visible = false;
    const capGeo = new THREE.SphereGeometry(1, 10, 8);
    const segGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
    this.geometries.push(capGeo, segGeo);

    this.capGlowMat = new THREE.MeshBasicMaterial({
      color: '#18ccff',
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.capCoreMat = new THREE.MeshBasicMaterial({
      color: '#ebfcff',
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.arcGlowMat = new THREE.MeshBasicMaterial({
      color: '#00b4ff',
      transparent: true,
      opacity: 0.66,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.arcCoreMat = new THREE.MeshBasicMaterial({
      color: '#f2feff',
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });

    const segCount = (this.postCount - 1) * this.arcsPerSpan * this.segsPerSpan;
    this.capGlowInst = new THREE.InstancedMesh(capGeo, this.capGlowMat, this.postCount);
    this.capCoreInst = new THREE.InstancedMesh(capGeo, this.capCoreMat, this.postCount);
    this.arcGlowInst = new THREE.InstancedMesh(segGeo, this.arcGlowMat, segCount);
    this.arcCoreInst = new THREE.InstancedMesh(segGeo, this.arcCoreMat, segCount);

    for (const inst of [this.capGlowInst, this.capCoreInst, this.arcGlowInst, this.arcCoreInst]) {
      inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      inst.frustumCulled = false;
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.renderOrder = 6;
      this.root.add(inst);
    }
  }

  update(side: WallSide, cameraAnchorZ: number, time: number, reducedMotion: boolean): void {
    if (side === 'none') {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;

    const sign = side === 'left' ? -1 : 1;
    const wallX = sign * WORLD_METRICS.WALL_CENTER_X;
    const capY = WORLD_METRICS.WALL_TOP_Y + 0.04 + WORLD_METRICS.WALL_BAR_HEIGHT + 0.04;
    const spacing = WORLD_METRICS.WALL_BAR_SPACING;
    const halfSpan = spacing * 0.5;
    const nStart = Math.floor((cameraAnchorZ - 88 - halfSpan) / spacing);

    const pulseTick = reducedMotion ? Math.floor(time * 4) : Math.floor(time * 24);
    const pulse = 1 + (reducedMotion ? 0.06 : 0.16) * Math.sin(time * 26);
    this.capGlowMat.opacity = 0.48 + 0.22 * Math.abs(Math.sin(time * 21));
    this.arcGlowMat.opacity = 0.54 + 0.24 * Math.abs(Math.cos(time * 25));

    const hash = (seed: number): number => {
      const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return (s - Math.floor(s)) * 2 - 1;
    };

    for (let k = 0; k < this.postCount; k++) {
      const n = nStart + k;
      const z = n * spacing + halfSpan;
      const glowR = 0.19 * pulse * (0.9 + 0.18 * hash(n * 19 + pulseTick));
      this.pos.set(wallX, capY, z);
      this.quat.identity();

      this.scale.setScalar(glowR);
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.capGlowInst.setMatrixAt(k, this.mat4);

      this.scale.setScalar(0.098 * (0.92 + 0.12 * hash(n * 7 + pulseTick)));
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.capCoreInst.setMatrixAt(k, this.mat4);
    }

    let arcSegIdx = 0;
    const jitterAmp = reducedMotion ? 0.07 : 0.17;
    for (let k = 0; k < this.postCount - 1; k++) {
      const n = nStart + k;
      const z0 = n * spacing + halfSpan;
      const z1 = z0 + spacing;

      for (let arc = 0; arc < this.arcsPerSpan; arc++) {
        const amp = arc === 0 ? jitterAmp : jitterAmp * 1.35;
        const yOff = arc === 0 ? 0.02 : -0.04;
        for (let s = 0; s < this.segsPerSpan; s++) {
          const t0 = s / this.segsPerSpan;
          const t1 = (s + 1) / this.segsPerSpan;
          if (s === 0) {
            this.posA.set(wallX, capY, z0);
          } else {
            const seedA = n * 131 + arc * 37 + s * 13 + pulseTick * 17;
            this.posA.set(wallX + hash(seedA) * amp, capY + yOff + hash(seedA + 3) * amp * 0.72, THREE.MathUtils.lerp(z0, z1, t0));
          }
          if (s === this.segsPerSpan - 1) {
            this.posB.set(wallX, capY, z1);
          } else {
            const seedB = n * 131 + arc * 37 + (s + 1) * 13 + pulseTick * 17;
            this.posB.set(wallX + hash(seedB) * amp, capY + yOff + hash(seedB + 3) * amp * 0.72, THREE.MathUtils.lerp(z0, z1, t1));
          }

          this.dir.subVectors(this.posB, this.posA);
          const len = Math.max(0.001, this.dir.length());
          this.mid.addVectors(this.posA, this.posB).multiplyScalar(0.5);
          this.quat.setFromUnitVectors(this.up, this.dir.divideScalar(len));

          const glowR = arc === 0 ? 0.074 : 0.048;
          const coreR = arc === 0 ? 0.026 : 0.017;

          this.scale.set(glowR, len * 1.04, glowR);
          this.mat4.compose(this.mid, this.quat, this.scale);
          this.arcGlowInst.setMatrixAt(arcSegIdx, this.mat4);

          this.scale.set(coreR, len * 1.03, coreR);
          this.mat4.compose(this.mid, this.quat, this.scale);
          this.arcCoreInst.setMatrixAt(arcSegIdx, this.mat4);
          arcSegIdx++;
        }
      }
    }

    this.capGlowInst.instanceMatrix.needsUpdate = true;
    this.capCoreInst.instanceMatrix.needsUpdate = true;
    this.arcGlowInst.instanceMatrix.needsUpdate = true;
    this.arcCoreInst.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.capGlowMat.dispose();
    this.capCoreMat.dispose();
    this.arcGlowMat.dispose();
    this.arcCoreMat.dispose();
  }
}

/**
 * 嘴满引发民愤时的贴地仇恨吸引范围光环：
 * - 按 `uWallClipX` 柔和裁剪于街道两道白墙内侧，绝不穿出围墙外；
 * - 边缘流动虚线精确对应 `outrageAggroRadius` 真实吸引距离。
 */
export class OutrageAggroRing {
  readonly root = new THREE.Group();
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private alpha = 0;

  constructor() {
    this.root.visible = false;
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: 10 },
        uCatX: { value: 0 },
        uWallClipX: { value: WORLD_METRICS.WALL_CENTER_X - 0.56 },
        uAlpha: { value: 0 },
        uReduced: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vLocal;
        uniform float uRadius;
        void main() {
          vLocal = position.xy * (uRadius * 2.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vLocal;
        uniform float uTime;
        uniform float uRadius;
        uniform float uCatX;
        uniform float uWallClipX;
        uniform float uAlpha;
        uniform float uReduced;

        void main() {
          float dist = length(vLocal);
          float rn = dist / max(0.001, uRadius);
          if (rn > 1.02) discard;

          float worldX = uCatX + vLocal.x;
          float wallMask = 1.0 - smoothstep(uWallClipX - 0.38, uWallClipX, abs(worldX));
          if (wallMask <= 0.002) discard;

          float edgeMask = 1.0 - smoothstep(0.992, 1.01, rn);
          float ang = atan(vLocal.y, vLocal.x);
          float spin = uReduced > 0.5 ? 0.0 : uTime * 2.8;
          float dash = smoothstep(-0.08, 0.16, sin(ang * 24.0 + spin));
          float ringBand = smoothstep(0.918, 0.946, rn) * (1.0 - smoothstep(0.990, 1.008, rn));
          float outerGlow = exp(-pow((rn - 0.968) / 0.055, 2.0)) * 0.25 * edgeMask;

          float pulse = 0.0;
          if (uReduced < 0.5) {
            float w1 = fract(rn - uTime * 0.62);
            float w2 = fract(rn - uTime * 0.62 + 0.5);
            float p1 = exp(-pow((w1 - 0.14) / 0.09, 2.0));
            float p2 = exp(-pow((w2 - 0.14) / 0.09, 2.0));
            pulse = (p1 + p2 * 0.62) * 0.13 * smoothstep(0.08, 0.24, rn) * (1.0 - smoothstep(0.88, 1.0, rn));
          }

          float fill = (0.04 + 0.055 * rn * rn) * edgeMask;
          float rimAlpha = ringBand * mix(0.3, 0.92, dash);
          float a = (fill + pulse + outerGlow + rimAlpha) * wallMask * uAlpha;
          vec3 col = mix(vec3(0.96, 0.25, 0.17), vec3(1.0, 0.44, 0.24), clamp(ringBand * 1.4, 0.0, 1.0));
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.78));
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.root.add(this.mesh);
  }

  update(
    active: boolean,
    catX: number,
    catZ: number,
    radius: number,
    time: number,
    dt: number,
    reducedMotion: boolean,
  ): void {
    const target = active ? 1 : 0;
    const rate = active ? 11 : 14;
    const step = dt >= 1 ? 1 : -Math.expm1(-dt * rate);
    this.alpha += (target - this.alpha) * step;
    if (!active && this.alpha < 0.005) {
      this.alpha = 0;
      this.root.visible = false;
      return;
    }

    const r = Math.max(4, radius);
    this.root.visible = true;
    this.mesh.position.set(catX, 0.032, catZ);
    this.mesh.scale.set(r * 2, r * 2, 1);

    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uRadius.value = r;
    u.uCatX.value = catX;
    u.uAlpha.value = this.alpha;
    u.uReduced.value = reducedMotion ? 1 : 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
