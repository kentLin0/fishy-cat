import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CatGait, CatPawRig } from './cat-gait';
import type { ProceduralTextureSet } from './textures';
import type { StallKind, WallSide } from './types';
import type { HumanoidBoneSet } from './auto-rig';
import { MarketProps } from './market-props';
import {
  createChalkMuralLibrary,
  planStreetMuralRing,
  type ChalkMuralEntry,
  type ChalkMuralLibrary,
} from './chalk-murals';

/** 街道与玩法共享几何尺寸（视觉与碰撞统一数据源） */
export const WORLD_METRICS = {
  SEGMENT_LENGTH: 28.8,
  SEGMENT_COUNT: 9, // 竖屏墙头加速时，新铺的整段街景也在远裁面之外（9 * 28.8 = 259.2m）。
  ROAD_HALF_WIDTH: 3.1,
  SIDEWALK_INNER_X: 3.24,
  SIDEWALK_OUTER_X: 6.02,
  STALL_CENTER_X: 4.55,
  STALL_TABLE_TOP_Y: 1.0,
  WALL_CENTER_X: 6.58,
  WALL_WIDTH: 1.06,
  WALL_CAP_WIDTH: 1.34,
  WALL_TOP_Y: 3.01,
  WALL_BAR_SPACING: 1.2,
  WALL_BAR_HEIGHT: 0.54,
  GROUND_BOUND_X: 5.55,
} as const;

/**
 * 暖奶油粘土绘本风柔方连续曲面构造器。
 * 局部原点为体块中心，w/h/d 为完整尺寸，曲率 e ∈ (0, 1]。
 * 细分按体块尺寸自适应：大体块保持圆润轮廓，小点缀（眼睛、花朵、腮红）减少面数。
 */
export function softVolume(w: number, h: number, d: number, e = 0.82, detail?: number): THREE.BufferGeometry {
  const size = Math.max(w, h, d);
  const widthSegments = detail ?? (size >= 1.1 ? 16 : size >= 0.45 ? 12 : 8);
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

/**
 * 为树冠、灌木及外林椭圆体写入基于局部高度与法线朝向的顶点 AO（底荫深、顶冠暖亮），
 * 随静态合批自动乘算材质贴图，零额外 Draw Call 赋予立体绘本蓬松感。
 */
function applyCanopyVertexAo(geom: THREE.BufferGeometry, bottomShade = 0.58): THREE.BufferGeometry {
  const pos = geom.getAttribute('position');
  const norm = geom.getAttribute('normal');
  if (!pos || !norm) return geom;
  geom.computeBoundingBox();
  const box = geom.boundingBox;
  const minY = box ? box.min.y : -1;
  const spanY = box ? Math.max(0.01, box.max.y - box.min.y) : 2;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const h = THREE.MathUtils.clamp((pos.getY(i) - minY) / spanY, 0, 1);
    const up = THREE.MathUtils.clamp(norm.getY(i) * 0.5 + 0.5, 0, 1);
    const shade = THREE.MathUtils.lerp(bottomShade, 1.08, h * 0.58 + up * 0.42);
    // 顶部受光微偏暖黄绿，底部阴影微沉稳冷青绿
    colors[i * 3] = shade * THREE.MathUtils.lerp(0.92, 1.03, h);
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade * THREE.MathUtils.lerp(1.02, 0.90, h);
  }
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geom;
}

export interface MaterialLibrary {
  streetSurface: THREE.MeshStandardMaterial;
  curb: THREE.MeshStandardMaterial;
  yardGrass: THREE.MeshStandardMaterial;
  whiteWall: THREE.MeshStandardMaterial;
  houseWall: THREE.MeshStandardMaterial;
  houseWallCream: THREE.MeshStandardMaterial;
  houseBase: THREE.MeshStandardMaterial;
  houseTrim: THREE.MeshStandardMaterial;
  roofTile: THREE.MeshStandardMaterial;
  roofTileTeal: THREE.MeshStandardMaterial;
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
  awningAtlas: THREE.MeshStandardMaterial;
  basinRim: THREE.MeshStandardMaterial;
  iceBed: THREE.MeshStandardMaterial;
  fishBlue: THREE.MeshStandardMaterial;
  fishGold: THREE.MeshStandardMaterial;
  fruitRed: THREE.MeshStandardMaterial;
  fruitOrange: THREE.MeshStandardMaterial;
  fruitPurple: THREE.MeshStandardMaterial;
  veggieLeaf: THREE.MeshStandardMaterial;
  veggieLight: THREE.MeshStandardMaterial;
  veggieDark: THREE.MeshStandardMaterial;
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
  alertOutline: THREE.MeshBasicMaterial;
  groundMossShadow: THREE.MeshStandardMaterial;
  wallStoneAo: THREE.MeshStandardMaterial;
  starGold: THREE.MeshStandardMaterial;
  fenceRailDark: THREE.MeshStandardMaterial;
  fenceCapBright: THREE.MeshStandardMaterial;
  clayPalette: THREE.MeshStandardMaterial;
  canopyPalette: THREE.MeshStandardMaterial;
  treeCanopyPalette: THREE.MeshStandardMaterial;
  woodPalette: THREE.MeshStandardMaterial;
  stonePalette: THREE.MeshStandardMaterial;
  roofPalette: THREE.MeshStandardMaterial;
  glowWarmPalette: THREE.MeshStandardMaterial;
  nightLampPool: THREE.MeshBasicMaterial;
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
  /** 房屋外墙彩色粉笔画壁画材质库。 */
  chalkMurals: ChalkMuralLibrary;
  /** 仅为真正需要暖阳高光/金属反射的 7 个材质挂载环境贴图，避免全屏哑光地表/墙壁执行昂贵 IBL 片元分支。 */
  applyEnvironmentMap(envMap: THREE.Texture | null, intensity?: number): void;
  dispose(): void;
}

export function createMaterialLibrary(textures: ProceduralTextureSet, anisotropy = 1): MaterialLibrary {
  const chalkMurals = createChalkMuralLibrary(Math.min(4, anisotropy));
  const mat = (params: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(params);
  const lib: Omit<
    MaterialLibrary,
    | 'dispose'
    | 'applyEnvironmentMap'
    | 'windTime'
    | 'treeCanopy'
    | 'clayPalette'
    | 'canopyPalette'
    | 'treeCanopyPalette'
    | 'woodPalette'
    | 'stonePalette'
    | 'roofPalette'
    | 'glowWarmPalette'
    | 'createMarketMesh'
    | 'marketProps'
    | 'chalkMurals'
  > = {
    streetSurface: mat({ map: textures.streetSurfaceAtlas, roughness: 0.9, metalness: 0 }),
    curb: mat({ color: '#e4dfd0', map: textures.whiteWall, roughness: 0.88, metalness: 0 }),
    yardGrass: mat({ map: textures.yardGrass, roughness: 0.94, metalness: 0 }),
    whiteWall: mat({ map: textures.whiteWall, roughness: 0.88, metalness: 0 }),
    houseWall: mat({ color: '#ffffff', map: textures.whiteWall, roughness: 0.88, metalness: 0 }),
    houseWallCream: mat({ color: '#fbf0d7', map: textures.whiteWall, roughness: 0.88, metalness: 0 }),
    houseBase: mat({ color: '#bdb5a1', roughness: 0.92, metalness: 0 }),
    houseTrim: mat({ color: '#f3ebd6', roughness: 0.85, metalness: 0 }),
    roofTile: mat({ color: '#e0785f', map: textures.roofTileGray, roughness: 0.8, metalness: 0.02 }),
    roofTileTeal: mat({ color: '#72a0a3', map: textures.roofTileGray, roughness: 0.8, metalness: 0.02 }),
    roofRidge: mat({ color: '#923326', map: textures.roofTileGray, roughness: 0.76, metalness: 0.02 }),
    windowWood: mat({ color: '#9c6e46', roughness: 0.78, metalness: 0 }),
    windowPane: mat({ color: '#f5dc9e', roughness: 0.38, metalness: 0.02, emissive: '#664a1a', emissiveIntensity: 0.16 }),
    lanternGlow: mat({ color: '#fff5d8', roughness: 0.35, metalness: 0.02, emissive: '#ffcf6b', emissiveIntensity: 0.25 }),
    buntingRed: mat({ color: '#eb7460', roughness: 0.78, metalness: 0 }),
    buntingGold: mat({ color: '#f6c854', roughness: 0.78, metalness: 0 }),
    buntingTeal: mat({ color: '#5faec9', roughness: 0.78, metalness: 0 }),
    treeTrunk: mat({ color: '#9c6b3d', roughness: 0.86, metalness: 0 }),
    fenceWood: mat({ color: '#c89b65', roughness: 0.86, metalness: 0 }),
    canopyDark: mat({ color: '#538834', map: textures.foliagePainterly, roughness: 0.94, metalness: 0 }),
    canopyMid: mat({ color: '#78af42', map: textures.foliagePainterly, roughness: 0.94, metalness: 0 }),
    canopyLight: mat({ color: '#9cd058', map: textures.foliagePainterly, roughness: 0.92, metalness: 0 }),
    canopyBlossom: mat({ color: '#eba7ae', roughness: 0.92, metalness: 0 }),
    canopyBlossomLight: mat({ color: '#f9d2d6', roughness: 0.9, metalness: 0 }),
    cloud: mat({ color: '#fbf9f0', roughness: 0.94, metalness: 0 }),
    pebble: mat({ color: '#cec4aa', roughness: 0.9, metalness: 0 }),
    flowerPink: mat({ color: '#f2aeb4', roughness: 0.85, metalness: 0 }),
    flowerYellow: mat({ color: '#fbe073', roughness: 0.85, metalness: 0 }),
    flowerCream: mat({ color: '#fff9ea', roughness: 0.85, metalness: 0 }),
    wood: mat({ map: textures.wood, roughness: 0.8, metalness: 0 }),
    awningAtlas: mat({ map: textures.awningAtlas, roughness: 0.9, metalness: 0 }),
    basinRim: mat({ color: '#a77447', roughness: 0.78, metalness: 0 }),
    iceBed: mat({ color: '#d8eef4', roughness: 0.34, metalness: 0.04 }),
    fishBlue: mat({ color: '#619ec2', roughness: 0.44, metalness: 0.1 }),
    fishGold: mat({ color: '#ffc345', roughness: 0.40, metalness: 0.16, emissive: '#ad650c', emissiveIntensity: 0.16 }),
    fruitRed: mat({ color: '#df5a4c', roughness: 0.52, metalness: 0.02 }),
    fruitOrange: mat({ color: '#f29b38', roughness: 0.56, metalness: 0.02 }),
    fruitPurple: mat({ color: '#845ea3', roughness: 0.54, metalness: 0.04 }),
    veggieLeaf: mat({ color: '#78be4b', roughness: 0.82, metalness: 0 }),
    veggieLight: mat({ color: '#9cd058', roughness: 0.88, metalness: 0 }),
    veggieDark: mat({ color: '#538834', roughness: 0.88, metalness: 0 }),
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
    alertOutline: new THREE.MeshBasicMaterial({ color: '#fffbf0', side: THREE.BackSide }),
    groundMossShadow: mat({ color: '#3b601c', roughness: 0.96, metalness: 0 }),
    wallStoneAo: mat({ color: '#afa088', roughness: 0.96, metalness: 0 }),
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
      opacity: 0.90,
      depthWrite: false,
    }),
    nightLampPool: new THREE.MeshBasicMaterial({
      color: '#ffbd58',
      map: textures.warmGlowHalo,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };

  const treeCanopy = {
    dark: lib.canopyDark.clone(), mid: lib.canopyMid.clone(), light: lib.canopyLight.clone(),
    blossom: lib.canopyBlossom.clone(), blossomLight: lib.canopyBlossomLight.clone(),
  };
  for (const m of Object.values(treeCanopy)) {
    m.userData.bakeGroup = 'treeCanopy';
  }
  for (const m of [
    lib.canopyDark,
    lib.canopyMid,
    lib.canopyLight,
    lib.canopyBlossom,
    lib.canopyBlossomLight,
  ]) {
    m.userData.bakeGroup = 'canopy';
  }
  lib.wood.userData.bakeGroup = 'wood';
  lib.basinRim.userData.bakeGroup = 'wood';
  lib.treeTrunk.userData.bakeGroup = 'wood';
  lib.fenceWood.userData.bakeGroup = 'wood';
  lib.windowWood.userData.bakeGroup = 'wood';
  lib.curb.userData.bakeGroup = 'stone';
  lib.whiteWall.userData.bakeGroup = 'stone';
  lib.houseWall.userData.bakeGroup = 'stone';
  lib.houseWallCream.userData.bakeGroup = 'stone';
  lib.houseTrim.userData.bakeGroup = 'stone';
  lib.roofTile.userData.bakeGroup = 'roof';
  lib.roofTileTeal.userData.bakeGroup = 'roof';
  lib.roofRidge.userData.bakeGroup = 'roof';
  lib.windowPane.userData.bakeGroup = 'glowWarm';
  lib.lanternGlow.userData.bakeGroup = 'glowWarm';

  const clayPalette = mat({ color: '#ffffff', roughness: 0.82, metalness: 0.02, vertexColors: true });
  const canopyPalette = mat({
    color: '#ffffff',
    map: textures.foliagePainterly,
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
  });
  const treeCanopyPalette = mat({
    color: '#ffffff',
    map: textures.foliagePainterly,
    roughness: 0.94,
    metalness: 0,
    vertexColors: true,
  });
  const woodPalette = mat({ color: '#ffffff', map: textures.wood, roughness: 0.84, metalness: 0, vertexColors: true });
  const stonePalette = mat({ color: '#ffffff', map: textures.whiteWall, roughness: 0.9, metalness: 0, vertexColors: true });
  const roofPalette = mat({ color: '#ffffff', map: textures.roofTileGray, roughness: 0.79, metalness: 0.02, vertexColors: true });
  const glowWarmPalette = mat({
    color: '#ffffff',
    roughness: 0.36,
    metalness: 0.02,
    emissive: '#e8b354',
    emissiveIntensity: 0.22,
    vertexColors: true,
  });
  const windTime = { value: 0 };

  const all = [
    ...Object.values(lib),
    ...Object.values(treeCanopy),
    clayPalette,
    canopyPalette,
    treeCanopyPalette,
    woodPalette,
    stonePalette,
    roofPalette,
    glowWarmPalette,
  ];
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
  const specularEnvMaterials: THREE.MeshStandardMaterial[] = [
    lib.iceBed,
    lib.fishBlue,
    lib.fishGold,
    lib.fenceRailDark,
    lib.fenceCapBright,
    lib.windowPane,
    lib.starGold,
  ];
  const library: MaterialLibrary = {
    ...lib,
    treeCanopy,
    clayPalette,
    canopyPalette,
    treeCanopyPalette,
    woodPalette,
    stonePalette,
    roofPalette,
    glowWarmPalette,
    marketProps,
    windTime,
    chalkMurals,
    applyEnvironmentMap(envMap, intensity = 0.42) {
      for (const m of specularEnvMaterials) {
        if (m.envMap !== envMap || m.envMapIntensity !== intensity) {
          m.envMap = envMap;
          m.envMapIntensity = intensity;
          m.needsUpdate = true;
        }
      }
    },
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
      chalkMurals.dispose();
      for (const m of all) m.dispose();
    },
  };
  return library;
}

export class GeometryTracker {
  private readonly list = new Set<THREE.BufferGeometry>();
  private readonly sharedMap = new Map<string, THREE.BufferGeometry>();
  private readonly sharedSet = new Set<THREE.BufferGeometry>();
  private readonly templateMap = new Map<string, THREE.Group>();

  track<T extends THREE.BufferGeometry>(g: T): T {
    this.list.add(g);
    return g;
  }

  /** 按键名复用同一份 BufferGeometry；合并器清理临时几何体时不会提前销毁共享原型 */
  shared<T extends THREE.BufferGeometry>(key: string, create: () => T): T {
    const existing = this.sharedMap.get(key);
    if (existing) return existing as T;
    const created = this.track(create());
    this.sharedMap.set(key, created);
    this.sharedSet.add(created);
    return created;
  }

  /** 按键名缓存整组静态装配（含合批后结构）并浅克隆复用相同几何与材质，避免重复 mergeStaticMeshes 膨胀 GPU 缓冲池 */
  sharedTemplate(key: string, create: () => THREE.Group): THREE.Group {
    let proto = this.templateMap.get(key);
    if (!proto) {
      proto = create();
      proto.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          this.sharedSet.add(mesh.geometry);
        }
      });
      this.templateMap.set(key, proto);
    }
    return proto.clone(true);
  }

  /** 释放已被合并、不再有网格引用的几何体（共享池几何体留待 dispose 时统一清理） */
  release(g: THREE.BufferGeometry): void {
    if (this.sharedSet.has(g)) return;
    if (this.list.delete(g)) g.dispose();
  }
  get size(): number {
    return this.list.size;
  }
  dispose(): void {
    for (const g of this.list) g.dispose();
    this.list.clear();
    this.sharedMap.clear();
    this.sharedSet.clear();
    this.templateMap.clear();
  }
}

/** 合并前统一几何体格式：保留 position / normal / uv，并按需烘焙顶点色（线性空间） */
function normalizeForMerge(
  source: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  bakeColor?: THREE.Color,
  useVertexColors = false,
): THREE.BufferGeometry {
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
  if (useVertexColors) {
    const count = position.count;
    const colors = new Float32Array(count * 3);
    const tintR = bakeColor ? bakeColor.r : 1;
    const tintG = bakeColor ? bakeColor.g : 1;
    const tintB = bakeColor ? bakeColor.b : 1;
    const srcColor = source.getAttribute('color');
    if (srcColor) {
      for (let i = 0; i < count; i++) {
        colors[i * 3] = srcColor.getX(i) * tintR;
        colors[i * 3 + 1] = srcColor.getY(i) * tintG;
        colors[i * 3 + 2] = srcColor.getZ(i) * tintB;
      }
    } else {
      for (let i = 0; i < count; i++) {
        colors[i * 3] = tintR;
        colors[i * 3 + 1] = tintG;
        colors[i * 3 + 2] = tintB;
      }
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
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

function canBakeMatteToPalette(material: THREE.Material): material is THREE.MeshStandardMaterial {
  if (!(material instanceof THREE.MeshStandardMaterial)) return false;
  if (
    material.transparent ||
    material.map ||
    material.bumpMap ||
    material.normalMap ||
    material.alphaMap ||
    material.roughnessMap ||
    material.metalnessMap ||
    material.aoMap ||
    material.emissiveMap
  ) {
    return false;
  }
  if (material.userData?.hasCustomShader) return false;
  if (material.roughness < 0.50 || material.metalness > 0.12) return false;
  return (
    material.emissiveIntensity === 0 ||
    (material.emissive.r === 0 && material.emissive.g === 0 && material.emissive.b === 0)
  );
}

function canBakeSwayToPalette(material: THREE.Material): material is THREE.MeshStandardMaterial {
  if (!(material instanceof THREE.MeshStandardMaterial)) return false;
  if (
    material.transparent ||
    material.map ||
    material.bumpMap ||
    material.normalMap ||
    material.alphaMap ||
    material.roughnessMap ||
    material.metalnessMap ||
    material.aoMap ||
    material.emissiveMap
  ) {
    return false;
  }
  if (!material.userData?.hasCustomShader) return false;
  return (
    material.emissiveIntensity === 0 ||
    (material.emissive.r === 0 && material.emissive.g === 0 && material.emissive.b === 0)
  );
}

/**
 * 把 root 下的静态不透明网格按「材质 + 投射/接收阴影」合并成少量网格，降低主渲染与阴影两遍的绘制调用；
 * 传入 paletteMaterial 时会把纯色哑光静态网格自动烘焙为顶点色合并到同一材质下。
 * 传入 swayPaletteMaterial 时会把带风摆自定义着色的纯色叶丛合并到同一风摆顶点色材质下。
 */
export function mergeStaticMeshes(
  root: THREE.Object3D,
  geo: GeometryTracker,
  keep: ReadonlySet<THREE.Object3D> = new Set(),
  paletteMaterial?: THREE.MeshStandardMaterial,
  swayPaletteMaterial?: THREE.MeshStandardMaterial,
  bakeGroupPalettes?: Readonly<Record<string, THREE.MeshStandardMaterial>>,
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
        let bakedPalette: THREE.MeshStandardMaterial | null = null;
        const bakeGroup = material.userData?.bakeGroup as string | undefined;
        if (bakeGroup && bakeGroupPalettes?.[bakeGroup] && material instanceof THREE.MeshStandardMaterial) {
          bakedPalette = bakeGroupPalettes[bakeGroup];
        } else if (paletteMaterial && (material === paletteMaterial || canBakeMatteToPalette(material))) {
          bakedPalette = paletteMaterial;
        } else if (
          swayPaletteMaterial &&
          (material === swayPaletteMaterial || canBakeSwayToPalette(material))
        ) {
          bakedPalette = swayPaletteMaterial;
        }
        const targetMat = bakedPalette ?? material;
        const useVertexColors = Boolean(bakedPalette) || Boolean((targetMat as THREE.MeshStandardMaterial).vertexColors);
        const bakeColor =
          bakedPalette && material instanceof THREE.MeshStandardMaterial ? material.color : undefined;
        const key = `${targetMat.uuid}|${mesh.castShadow ? 1 : 0}|${mesh.receiveShadow ? 1 : 0}`;
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = { material: targetMat, cast: mesh.castShadow, receive: mesh.receiveShadow, parts: [] };
          buckets.set(key, bucket);
        }
        relative.multiplyMatrices(rootInverse, mesh.matrixWorld);
        bucket.parts.push(normalizeForMerge(mesh.geometry, relative, bakeColor, useVertexColors));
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
      child.castShadow = child.userData.noCastShadow ? false : cast;
      child.receiveShadow =
        child.userData.noCastShadow && child.userData.noReceiveShadow ? false : receive;
    }
  });
}

export function createContactShadowMesh(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  w: number,
  d: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    geo.shared('contact-shadow:1x1', () => new THREE.PlaneGeometry(1, 1)),
    mats.contactShadow,
  );
  mesh.scale.set(w, d, 1);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  mesh.userData.noCastShadow = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** 生成映射至 3 合 1 水平街道地表 POT 图集（2048×512，3 槽 × 640px，含左右 16px Gutter）指定槽位的共享 BoxGeometry。 */
export function createStreetSurfaceBox(
  geo: GeometryTracker,
  w: number,
  h: number,
  d: number,
  slot: 0 | 1 | 2,
  repeatV: number,
): THREE.BufferGeometry {
  const key = `street-box:${w}:${h}:${d}:${slot}:${repeatV}`;
  return geo.shared(key, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.getAttribute('uv');
    const uMin = (slot * 640 + 16) / 2048;
    const uMax = (slot * 640 + 624) / 2048;
    const uSpan = uMax - uMin;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uMin + uv.getX(i) * uSpan, uv.getY(i) * repeatV);
    }
    uv.needsUpdate = true;
    return g;
  });
}

/** 生成映射至 5 色布棚 POT 图集（128×1024，5 条 192px 色带，含上下 16px Gutter）指定纵向色带的共享 BoxGeometry。 */
export function createAwningBoxGeometry(
  geo: GeometryTracker,
  w: number,
  h: number,
  d: number,
  bandIndex: number,
): THREE.BufferGeometry {
  const key = `awning:${w}:${h}:${d}:${bandIndex}`;
  return geo.shared(key, () => {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.getAttribute('uv');
    const vMin = 1 - (bandIndex * 192 + 176) / 1024;
    const vMax = 1 - (bandIndex * 192 + 16) / 1024;
    const vSpan = vMax - vMin;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 2, vMin + uv.getY(i) * vSpan);
    }
    uv.needsUpdate = true;
    return g;
  });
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

  // 将鱼肚与鱼眼等哑光部件烘焙入 clayPalette，保留鱼身材质反光/闪金质地
  mergeStaticMeshes(g, geo, undefined, mats.clayPalette);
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
  idleKneadL?: number;
  idleKneadR?: number;
  idleBodyRoll?: number;
  idleTailFlick?: number;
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
 * 精准绕防盗网竖杆的 S 形横向偏移（世界坐标 Z 对齐竖杆位置 (n + 0.5) * WALL_BAR_SPACING）：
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
  /** 骨骼休止位置快照（用于特写单腿跺脚等直接偏移骨骼位置后的精确复位） */
  boneRest?: {
    pelvisPos: THREE.Vector3;
    leftLegPos: THREE.Vector3;
    rightLegPos: THREE.Vector3;
  };
  /** 脚下接触阴影圆片（按视距同步显隐，不影响 root.visible 业务态） */
  contactShadow?: THREE.Mesh;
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

  const contactShadow = createContactShadowMesh(mats, geo, 1.45, 1.45);
  root.add(contactShadow);

  const legGeo = geo.shared('vendor:leg', () => softVolume(0.24, 0.42, 0.24, 0.86));
  const shoeGeo = geo.shared('vendor:shoe', () => softVolume(0.28, 0.14, 0.38, 0.86));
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

  const torso = new THREE.Mesh(geo.shared('vendor:torso', () => softVolume(0.88, 0.78, 0.6, 0.86)), mats.shirtWhite);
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
  const apron = new THREE.Mesh(geo.shared('vendor:apron', () => softVolume(0.75, 0.64, 0.34, 0.88)), apronMat);
  apron.position.set(0, 0.78, 0.17);
  bodyGroup.add(apron);

  const head = new THREE.Mesh(geo.shared('vendor:head', () => softVolume(0.84, 0.74, 0.76, 0.84)), mats.skin);
  head.position.set(0, 1.56, 0);
  bodyGroup.add(head);

  // 豆豆眼 + 暖腮红
  const eyeGeo = geo.shared('vendor:eye', () => softVolume(0.08, 0.1, 0.05, 0.92));
  const eyeL = new THREE.Mesh(eyeGeo, mats.eyeDark);
  eyeL.position.set(-0.17, 1.58, 0.37);
  const eyeR = new THREE.Mesh(eyeGeo, mats.eyeDark);
  eyeR.position.set(0.17, 1.58, 0.37);
  bodyGroup.add(eyeL, eyeR);

  const blushGeo = geo.shared('vendor:blush', () => softVolume(0.13, 0.08, 0.05, 0.92));
  for (const s of [-1, 1] as const) {
    const blush = new THREE.Mesh(blushGeo, mats.cheekBlush);
    blush.position.set(s * 0.26, 1.49, 0.34);
    bodyGroup.add(blush);
  }

  // 生气粗眉（追击时显示）
  const angryBrows = new THREE.Group();
  const browGeo = geo.shared('vendor:brow', () => new THREE.BoxGeometry(0.19, 0.055, 0.06));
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
    const brim = new THREE.Mesh(geo.shared('vendor:straw-brim', () => new THREE.CylinderGeometry(0.7, 0.76, 0.08, 18)), mats.strawHat);
    brim.position.set(0, 1.9, 0);
    const crown = new THREE.Mesh(geo.shared('vendor:straw-crown', () => new THREE.ConeGeometry(0.46, 0.32, 18)), mats.strawHat);
    crown.position.set(0, 2.08, 0);
    bodyGroup.add(brim, crown);

    // 扁担挑筐整体挂在肩部支点上，走路时随步伐颠簸摇晃
    carry = new THREE.Group();
    carry.position.set(0, 1.24, -0.05);
    const pole = new THREE.Mesh(geo.shared('vendor:carry-pole', () => new THREE.CylinderGeometry(0.045, 0.045, 2.35, 8)), mats.wood);
    pole.rotation.z = Math.PI / 2;
    carry.add(pole);
    for (const s of [-1, 1] as const) {
      const rope = new THREE.Mesh(geo.shared('vendor:carry-rope', () => new THREE.CylinderGeometry(0.018, 0.018, 0.56, 6)), mats.broomStraw);
      rope.position.set(s * 1.05, -0.28, 0);
      const basket = new THREE.Mesh(geo.shared('vendor:carry-basket', () => new THREE.CylinderGeometry(0.32, 0.24, 0.36, 14)), mats.basinRim);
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
    const band = new THREE.Mesh(geo.shared('vendor:chef-band', () => new THREE.CylinderGeometry(0.36, 0.38, 0.2, 14)), mats.shirtWhite);
    band.position.set(0, 1.96, -0.02);
    const puff = new THREE.Mesh(geo.shared('vendor:chef-puff', () => softVolume(0.72, 0.42, 0.7, 0.92)), mats.shirtWhite);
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
    const cap = new THREE.Mesh(geo.shared('vendor:cap', () => softVolume(0.8, 0.3, 0.78, 0.84)), capMat);
    cap.position.set(0, 1.92, -0.02);
    const capKnob = new THREE.Mesh(geo.shared('vendor:cap-knob', () => softVolume(0.15, 0.11, 0.15, 0.92)), mats.catCream);
    capKnob.position.set(0, 2.09, -0.02);
    bodyGroup.add(cap, capKnob);
  }

  const armGeo = geo.shared('vendor:arm', () => softVolume(0.22, 0.48, 0.22, 0.86));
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
    const handle = new THREE.Mesh(geo.shared('vendor:broom-handle', () => new THREE.CylinderGeometry(0.036, 0.036, 1.45, 8)), mats.wood);
    handle.position.set(0, 0.25, 0);
    const headBroom = new THREE.Mesh(geo.shared('vendor:broom-head', () => new THREE.ConeGeometry(0.22, 0.36, 10)), mats.broomStraw);
    headBroom.position.set(0, 0.98, 0);
    broom.add(handle, headBroom);
    rightArm.add(broom);
  }
  bodyGroup.add(rightArm);

  const alertMark = new THREE.Group();
  alertMark.position.set(0.28, 2.64, 0);
  alertMark.rotation.z = -0.14;
  alertMark.scale.setScalar(0.68);
  alertMark.visible = false;
  const bar = new THREE.Mesh(geo.shared('vendor:alert-bar', () => new THREE.CylinderGeometry(0.115, 0.06, 0.44, 12)), mats.alertRed);
  bar.position.set(0, 0.36, 0);
  const dot = new THREE.Mesh(geo.shared('vendor:alert-dot', () => new THREE.SphereGeometry(0.092, 12, 12)), mats.alertRed);
  dot.position.set(0, -0.05, 0);
  const barRim = new THREE.Mesh(geo.shared('vendor:alert-bar-rim', () => new THREE.CylinderGeometry(0.145, 0.09, 0.5, 12)), mats.alertOutline);
  barRim.position.set(0, 0.36, 0);
  const dotRim = new THREE.Mesh(geo.shared('vendor:alert-dot-rim', () => new THREE.SphereGeometry(0.122, 12, 12)), mats.alertOutline);
  dotRim.position.set(0, -0.05, 0);
  alertMark.add(barRim, dotRim, bar, dot);
  root.add(alertMark);

  enableShadows(bodyGroup, true, true);
  enableShadows(alertMark, false, false);

  return { root, bodyGroup, leftLeg, rightLeg, leftArm, rightArm, angryBrows, alertMark, carry, contactShadow };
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
  staticSpilledGroup?: THREE.Group;
  setSpilledVisualMode(spilled: boolean): void;
  baitRing: THREE.Mesh;
}

/** 构造精致粘土水果（0=红苹果 1=金橙 2=紫葡萄串 3=蜜桃） */
function createFruitItemMesh(mats: MaterialLibrary, geo: GeometryTracker, index: number): THREE.Group {
  return geo.sharedTemplate(`item:fruit:${index}`, () => {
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
      const peach = new THREE.Mesh(geo.track(softVolume(0.36, 0.34, 0.36, 0.9)), mats.flowerPink);
      const leaf = new THREE.Mesh(geo.track(softVolume(0.14, 0.05, 0.09, 0.88)), mats.veggieLeaf);
      leaf.position.set(-0.08, 0.18, 0);
      leaf.rotation.z = -0.35;
      g.add(peach, leaf);
    }
    mergeStaticMeshes(g, geo, undefined, mats.clayPalette);
    return g;
  });
}

/** 构造精致粘土蔬菜（0=圆白菜 1=带缨胡萝卜 2=紫茄子 3=红番茄） */
function createVeggieItemMesh(mats: MaterialLibrary, geo: GeometryTracker, index: number): THREE.Group {
  return geo.sharedTemplate(`item:veggie:${index}`, () => {
    const g = new THREE.Group();
    if (index === 0) {
      // 嫩绿圆白菜
      const core = new THREE.Mesh(geo.track(softVolume(0.42, 0.36, 0.42, 0.9)), mats.veggieLeaf);
      const inner = new THREE.Mesh(geo.track(softVolume(0.28, 0.28, 0.28, 0.92)), mats.veggieLight);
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
      const cap = new THREE.Mesh(geo.track(softVolume(0.18, 0.14, 0.16, 0.88)), mats.veggieDark);
      cap.position.set(0, 0.04, -0.24);
      g.add(body, cap);
    } else {
      // 饱满红番茄
      const tomato = new THREE.Mesh(geo.track(softVolume(0.36, 0.28, 0.36, 0.92)), mats.fruitRed);
      const calyx = new THREE.Mesh(geo.track(softVolume(0.16, 0.06, 0.16, 0.88)), mats.veggieDark);
      calyx.position.set(0, 0.15, 0);
      g.add(tomato, calyx);
    }
    mergeStaticMeshes(g, geo, undefined, mats.clayPalette);
    return g;
  });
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
  if (index === 0) {
    return mats.marketProps.create('bread', 0.68);
  }
  return geo.sharedTemplate(`item:bakery:${index}`, () => {
    const g = new THREE.Group();
    if (index === 1) {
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
    mergeStaticMeshes(g, geo, undefined, mats.clayPalette);
    return g;
  });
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

  // 静态摊位木架、顶棚与花边按 (side, variant, kind) 模板化复用，零重复缓冲体
  const staticShell = geo.sharedTemplate(`stall-shell:${side}:${variant}:${kind}`, () => {
    const shell = new THREE.Group();
    const legGeo = geo.track(new THREE.CylinderGeometry(0.085, 0.095, 0.86, 10));
    for (const dx of [-0.66, 0.66]) {
      for (const dz of [-1.22, 1.22]) {
        const leg = new THREE.Mesh(legGeo, mats.wood);
        leg.position.set(dx, 0.43, dz);
        shell.add(leg);
      }
    }
    const tableTop = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.7, 0.14, 2.94)), mats.wood);
    tableTop.position.set(0, 0.93, 0);
    shell.add(tableTop);

    const signX = inward * (kind === 'fish' ? -0.26 : 0.74);
    const signY = kind === 'fish' ? 3.04 : 2.80;
    const signPost = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.045, 0.055, signY - 1.13, 8)), mats.fenceWood);
    signPost.position.set(signX, (signY + 0.86) / 2, 1.12);
    shell.add(signPost);

    const crate = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.32, 0.26, 0.44, 14)), mats.basinRim);
    crate.position.set(-inward * 0.52, 0.22, -1.62);
    shell.add(crate);

    const poleGeo = geo.track(new THREE.CylinderGeometry(0.06, 0.065, 2.55, 10));
    const frontPoleGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.06, 2.25, 10));
    for (const dz of [-1.26, 1.26]) {
      const backPole = new THREE.Mesh(poleGeo, mats.wood);
      backPole.position.set(-inward * 0.74, 1.275, dz);
      const frontPole = new THREE.Mesh(frontPoleGeo, mats.wood);
      frontPole.position.set(inward * 0.26, 1.125, dz);
      shell.add(backPole, frontPole);
    }

    const awningBand =
      kind === 'fish'
        ? variant === 0
          ? 0
          : 1
        : kind === 'fruit'
          ? 2
          : kind === 'veggie'
            ? 3
            : 4;
    const awning = new THREE.Mesh(createAwningBoxGeometry(geo, 1.56, 0.11, 3.28, awningBand), mats.awningAtlas);
    awning.position.set(-inward * 0.25, 2.48, 0);
    awning.rotation.z = -inward * 0.22;
    shell.add(awning);

    const scallopGeo = geo.track(softVolume(0.18, 0.16, 0.34, 0.9));
    for (let i = -4; i <= 4; i++) {
      const sc = new THREE.Mesh(scallopGeo, mats.shirtWhite);
      sc.position.set(inward * 0.48, 2.28, i * 0.36);
      sc.userData.noCastShadow = true;
      shell.add(sc);
    }
    const sign = mats.createMarketMesh(kind);
    sign.name = `stall-sign-${kind}`;
    sign.position.set(signX + inward * 0.02, signY, 1.18);
    sign.rotation.set(-0.66, inward * 0.28, 0, 'YXZ');
    sign.userData.noCastShadow = true;
    shell.add(sign);
    enableShadows(shell, true, true);
    mergeStaticMeshes(shell, geo, undefined, mats.clayPalette, mats.canopyPalette, {
      canopy: mats.canopyPalette,
      treeCanopy: mats.treeCanopyPalette,
      wood: mats.woodPalette,
      stone: mats.stonePalette,
      roof: mats.roofPalette,
    });
    return shell;
  });
  root.add(staticShell);

  // 可倾覆货盘（鱼摊为冰床木鱼盆；水果/蔬菜为浅木果菜篮；面包为原木衬布托盘，按品类模板合批与复用；正处大棚与摊桌影内免投射自身影）
  const frontX = inward * 0.52;
  const basinOriginY = 1.1;
  const basinGroup = geo.sharedTemplate(`stall-basin:${kind}`, () => {
    const bg = new THREE.Group();
    if (kind === 'bakery') {
      const tray = new THREE.Mesh(geo.shared('stall:bakery-tray', () => new THREE.BoxGeometry(1.24, 0.12, 1.56)), mats.wood);
      const cloth = new THREE.Mesh(geo.shared('stall:bakery-cloth', () => new THREE.BoxGeometry(1.08, 0.04, 1.38)), mats.shirtWhite);
      cloth.position.set(0, 0.07, 0);
      bg.add(tray, cloth);
    } else {
      const basin = new THREE.Mesh(
        geo.shared('stall:basin-rim', () => new THREE.CylinderGeometry(0.78, 0.64, 0.22, 18)),
        kind === 'fish' ? mats.basinRim : mats.fenceWood,
      );
      const linerMat = kind === 'fish' ? mats.iceBed : kind === 'fruit' ? mats.breadLight : mats.shirtWhite;
      const liner = new THREE.Mesh(geo.shared('stall:basin-liner', () => new THREE.CylinderGeometry(0.68, 0.68, 0.07, 18)), linerMat);
      liner.position.set(0, 0.09, 0);
      bg.add(basin, liner);
    }
    enableShadows(bg, false, true);
    mergeStaticMeshes(bg, geo, undefined, mats.clayPalette, mats.canopyPalette, {
      canopy: mats.canopyPalette,
      wood: mats.woodPalette,
      stone: mats.stonePalette,
      roof: mats.roofPalette,
    });
    bg.traverse((n) => {
      if (n instanceof THREE.Mesh) {
        n.userData.noCastShadow = true;
        n.castShadow = false;
      }
    });
    return bg;
  });
  basinGroup.position.set(frontX, basinOriginY, 0);
  root.add(basinGroup);

  let stolenFish: THREE.Group;
  let setGoldenFish: FishStallRig['setGoldenFish'] = () => {};
  let spilledFish: SpilledFishSlot[];
  let staticSpilledGroup: THREE.Group | undefined;
  const staticCoveredMeshes: THREE.Group[] = [];
  const dynamicMarketMeshes: THREE.Group[] = [];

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
      dynamicMarketMeshes.push(mesh);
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
    // 水果 / 蔬菜 / 面包摊：没有可叼走的鱼，4 件立体商品在误踩时全部随盘滚落满地；静止态将纯程序化商品合批以大幅降低 Draw Calls
    stolenFish = new THREE.Group();
    stolenFish.visible = false;
    root.add(stolenFish);

    const itemSpecs = [
      { fx: 0.16 * inward, fy: 0.04, fz: -0.28, rotY: 0.35, rotZ: 0.12, landX: inward * 1.9, landZ: -0.78 },
      { fx: -0.16 * inward, fy: 0.02, fz: 0.3, rotY: -0.55, rotZ: -0.1, landX: inward * 2.2, landZ: 0.68 },
      { fx: -0.14 * inward, fy: 0.04, fz: -0.22, rotY: 0.9, rotZ: 0.14, landX: inward * 1.55, landZ: -0.22 },
      { fx: 0.18 * inward, fy: 0.02, fz: 0.24, rotY: -0.25, rotZ: -0.08, landX: inward * 2.45, landZ: 0.18 },
    ];
    const isProceduralStaticSlot = (idx: number): boolean => {
      if (kind === 'fruit') return idx !== 1;
      if (kind === 'veggie') return idx !== 0 && idx !== 2;
      return idx !== 0; // bakery
    };
    const buildProceduralSlotMesh = (idx: number): THREE.Group =>
      kind === 'fruit'
        ? createFruitItemMesh(mats, geo, idx)
        : kind === 'veggie'
          ? createVeggieItemMesh(mats, geo, idx)
          : createBakeryItemMesh(mats, geo, idx);

    staticSpilledGroup = geo.sharedTemplate(`stall-static-props:${side}:${kind}`, () => {
      const grp = new THREE.Group();
      itemSpecs.forEach((sp, idx) => {
        if (!isProceduralStaticSlot(idx)) return;
        const cloneMesh = buildProceduralSlotMesh(idx).clone(true);
        cloneMesh.scale.setScalar(1.18);
        cloneMesh.position.set(frontX + sp.fx, 1.33 + sp.fy, sp.fz);
        cloneMesh.rotation.y = sp.rotY;
        cloneMesh.rotation.z = sp.rotZ;
        cloneMesh.traverse((n) => {
          if (n instanceof THREE.Mesh) {
            n.userData.noCastShadow = true;
            n.castShadow = false;
            n.receiveShadow = true;
          }
        });
        grp.add(cloneMesh);
      });
      mergeStaticMeshes(grp, geo, undefined, mats.clayPalette, mats.canopyPalette, {
        canopy: mats.canopyPalette,
        wood: mats.woodPalette,
        stone: mats.stonePalette,
        roof: mats.roofPalette,
      });
      grp.traverse((n) => {
        if (n instanceof THREE.Mesh) {
          n.userData.noCastShadow = true;
          n.castShadow = false;
          n.receiveShadow = true;
        }
      });
      return grp;
    });
    staticSpilledGroup.userData.noCastShadow = true;
    root.add(staticSpilledGroup);

    spilledFish = itemSpecs.map((sp, idx) => {
      let mesh: THREE.Group;
      const proceduralStatic = isProceduralStaticSlot(idx);
      if (kind === 'fruit' && idx === 1) {
        mesh = mats.marketProps.create('orange', 0.36);
      } else if (kind === 'veggie' && (idx === 0 || idx === 2)) {
        const produce = idx === 0 ? mats.marketProps.create('celery', 0.68) : mats.marketProps.create('leaf', 0.49);
        produce.rotation.x = -1.25;
        mesh = new THREE.Group().add(produce);
      } else if (kind === 'bakery' && idx === 0) {
        mesh = mats.marketProps.create('bread', 0.68);
      } else {
        mesh = buildProceduralSlotMesh(idx);
      }
      mesh.scale.setScalar(1.18);
      const restPos = new THREE.Vector3(frontX + sp.fx, 1.33 + sp.fy, sp.fz);
      mesh.position.copy(restPos);
      mesh.rotation.y = sp.rotY;
      mesh.rotation.z = sp.rotZ;
      root.add(mesh);
      if (proceduralStatic) {
        staticCoveredMeshes.push(mesh);
      } else {
        dynamicMarketMeshes.push(mesh);
      }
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

  const setSpilledVisualMode = (spilled: boolean): void => {
    root.userData.spilledVisualMode = spilled;
    if (staticSpilledGroup) {
      staticSpilledGroup.visible = !spilled;
    }
    for (const slotMesh of staticCoveredMeshes) {
      slotMesh.visible = spilled;
    }
    for (const slotMesh of dynamicMarketMeshes) {
      slotMesh.visible = true;
    }
  };

  // 摊前地面柔和提示环（仅鱼摊显示，一眼区别鱼摊与其他商户）
  const baitRing = new THREE.Mesh(geo.shared('stall:bait-ring', () => new THREE.RingGeometry(0.68, 0.92, 26)), mats.baitRing);
  baitRing.rotation.x = -Math.PI / 2;
  baitRing.position.set(inward * 1.25, 0.03, 0);
  baitRing.visible = false;
  root.add(baitRing);

  enableShadows(stolenFish, true, true);
  for (const s of spilledFish) {
    enableShadows(s.mesh, true, true);
  }
  baitRing.castShadow = false;
  baitRing.receiveShadow = false;
  // 桌面上方动态商品小零件免除实时太阳投射阴影（摊台主体与棚顶已投射大影），且打标 noCastShadow 防止距离循环重开阴影
  const disableDynamicShadow = (obj: THREE.Object3D): void => {
    obj.traverse((n) => {
      if (n instanceof THREE.Mesh) {
        n.userData.noCastShadow = true;
        n.castShadow = false;
      }
    });
  };
  disableDynamicShadow(stolenFish);
  for (const s of spilledFish) {
    disableDynamicShadow(s.mesh);
  }
  setSpilledVisualMode(false);

  // staticShell 已自带合并静态网格（含招牌与棚顶）并挂载模板阴影，仅保留会翻倒的货盘等动态节点独立
  // 预采集需按距离动态开关太阳阴影的静态/翻倒部件，免去游玩时逐帧递归 traverse
  const stallShadowCasters: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (
      mesh.isMesh &&
      mesh !== baitRing &&
      mesh.material !== mats.contactShadow &&
      !mesh.name.startsWith('stall-sign-') &&
      !mesh.userData?.noCastShadow
    ) {
      stallShadowCasters.push(mesh);
    }
  });
  root.userData.shadowCasters = stallShadowCasters;

  return {
    kind,
    root,
    basinGroup,
    basinOriginX: frontX,
    basinOriginY,
    stolenFish,
    setGoldenFish,
    spilledFish,
    staticSpilledGroup,
    setSpilledVisualMode,
    baitRing,
  };
}

/**
 * 墙上每个上箭头对应一座红白横栏，顶部黄牌供玩家提前辨认。
 */
export function createWallObstacleModel(mats: MaterialLibrary, geo: GeometryTracker): THREE.Group {
  return geo.sharedTemplate('prop:wall-obstacle', () => {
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
    mergeStaticMeshes(root, geo, undefined, mats.clayPalette, mats.canopyPalette, {
      canopy: mats.canopyPalette,
      treeCanopy: mats.treeCanopyPalette,
      wood: mats.woodPalette,
      stone: mats.stonePalette,
    });
    return root;
  });
}

/**
 * 构建飘浮在天际的软糯奶油白云（参考《绵绵牧场》天空云朵，不投射硬影）。
 */
export function createCloudMesh(mats: MaterialLibrary, geo: GeometryTracker, scale = 1): THREE.Group {
  const g = geo.sharedTemplate('prop:cloud', () => {
    const cloudGroup = new THREE.Group();
    const puffs: Array<[number, number, number, number, number, number]> = [
      [0, 0.18, 0, 2.4, 1.35, 1.65],
      [-1.1, -0.05, 0.1, 1.6, 1.0, 1.3],
      [1.15, -0.08, -0.05, 1.55, 0.98, 1.25],
      [0.25, 0.48, -0.1, 1.45, 1.05, 1.2],
    ];
    for (const [x, y, z, w, h, d] of puffs) {
      const m = new THREE.Mesh(geo.track(softVolume(w, h, d, 0.94)), mats.cloud);
      m.position.set(x, y, z);
      cloudGroup.add(m);
    }
    enableShadows(cloudGroup, false, false);
    mergeStaticMeshes(cloudGroup, geo);
    return cloudGroup;
  });
  g.scale.setScalar(scale);
  return g;
}

/**
 * 多层斜叠有机簇叶树（橄榄嫩绿、苔藓深绿与柔春樱粉树种）：
 * 微曲 12 段树干、外伸枝桠搭配 10 簇圆润水彩叶冠，既丰满立体又单批次合批。
 */
function createTreeMesh(mats: MaterialLibrary, geo: GeometryTracker, seed: number): THREE.Group {
  const g = new THREE.Group();
  const crownBaseY = 2.32 + (seed % 3) * 0.28;
  const lowTrunkH = crownBaseY * 0.56;
  const upTrunkH = crownBaseY * 0.54 + 0.52;

  const trunkLow = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.23, 0.34, lowTrunkH, 8)), mats.treeTrunk);
  trunkLow.position.set(0, lowTrunkH * 0.5, 0);
  trunkLow.rotation.z = 0.055;

  const trunkUp = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.16, 0.23, upTrunkH, 8)), mats.treeTrunk);
  trunkUp.position.set(-0.04, lowTrunkH + upTrunkH * 0.45, 0.02);
  trunkUp.rotation.z = -0.075;

  const rootFlange = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.32, 0.48, 0.24, 8)), mats.treeTrunk);
  rootFlange.position.set(0, 0.12, 0);

  // 三向主枝伸入不同层次叶簇中
  const branchGeo = geo.track(new THREE.CylinderGeometry(0.068, 0.12, 0.98, 6));
  const brLeft = new THREE.Mesh(branchGeo, mats.treeTrunk);
  brLeft.position.set(-0.36, crownBaseY + 0.28, 0.18);
  brLeft.rotation.set(0.22, 0, 0.68);
  const brRight = new THREE.Mesh(branchGeo, mats.treeTrunk);
  brRight.position.set(0.38, crownBaseY + 0.34, -0.15);
  brRight.rotation.set(-0.18, 0, -0.66);
  const brBack = new THREE.Mesh(branchGeo, mats.treeTrunk);
  brBack.position.set(0.06, crownBaseY + 0.42, -0.34);
  brBack.rotation.set(-0.62, 0, -0.12);

  // 柔和贴地暗草基座 + 太阳侧向浓荫，自动烘焙合批进静态壳且稳稳将树木扎根草地
  const groundShadow = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(1.18, 1.38, 0.018, 10)), mats.groundMossShadow);
  groundShadow.position.set(0.18, 0.009, 0.24);
  groundShadow.scale.set(1.14, 1, 1.24);
  groundShadow.userData.noCastShadow = true;
  g.add(groundShadow, rootFlange, trunkLow, trunkUp, brLeft, brRight, brBack);

  const isBlossom = seed % 5 === 3;
  const crown = mats.treeCanopy;
  const topMat = isBlossom ? crown.blossomLight : seed % 2 === 0 ? crown.light : crown.mid;
  const midMat = isBlossom ? crown.blossom : crown.mid;
  const baseMat = isBlossom ? crown.blossom : crown.dark;

  // [x, y, z, scaleW, flatH, tiltX, tiltZ, mat] — 7 簇饱满斜叠水彩叶冠（降面提速同时保持圆润剪影）
  const clusters: Array<[number, number, number, number, number, number, number, THREE.MeshStandardMaterial]> = [
    [-0.62, crownBaseY + 0.48, 0.34, 1.28, 0.68, 0.12, 0.16, baseMat],
    [0.62, crownBaseY + 0.50, -0.24, 1.24, 0.68, -0.1, -0.18, baseMat],
    [0.02, crownBaseY + 0.48, -0.52, 1.22, 0.66, -0.16, 0.06, baseMat],
    [-0.44, crownBaseY + 0.96, -0.12, 1.32, 0.72, -0.08, 0.14, midMat],
    [0.44, crownBaseY + 0.98, 0.24, 1.28, 0.70, 0.1, -0.12, midMat],
    [0.0, crownBaseY + 0.90, 0.38, 1.22, 0.66, 0.14, 0.04, midMat],
    [0.02, crownBaseY + 1.44, 0.02, 1.18, 0.68, 0.04, -0.06, topMat],
  ];
  for (const [lx, ly, lz, sw, fh, tx, tz, mat] of clusters) {
    const lobe = new THREE.Mesh(
      geo.track(applyCanopyVertexAo(softVolume(sw, sw * fh, sw * 0.88, 0.84, 8), 0.54)),
      mat,
    );
    lobe.position.set(lx, ly, lz);
    lobe.rotation.set(tx, 0, tz);
    g.add(lobe);
  }

  g.rotation.y = (seed * 1.17) % (Math.PI * 2);
  return g;
}

/** 圆润矮灌木花丛（点缀院落草地，扁平错落有机簇型并带贴地暗苔投影） */
function createBushCluster(mats: MaterialLibrary, geo: GeometryTracker, seed: number): THREE.Group {
  const g = new THREE.Group();
  const shadow = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.76, 0.96, 0.016, 12)), mats.groundMossShadow);
  shadow.position.set(0.08, 0.008, 0.14);
  shadow.scale.set(1.12, 1, 1.2);
  shadow.userData.noCastShadow = true;
  g.add(shadow);
  const specs: Array<[number, number, number, number, THREE.MeshStandardMaterial]> = [
    [0, 0.24, 0, 0.86, mats.canopyMid],
    [-0.42, 0.19, 0.22, 0.62, mats.canopyDark],
    [-0.26, 0.17, -0.36, 0.56, mats.canopyDark],
    [0.38, 0.22, -0.18, 0.60, mats.canopyLight],
    [0.24, 0.34, 0.28, 0.46, mats.canopyLight],
    [0.05, 0.42, 0.02, 0.46, mats.canopyLight],
  ];
  for (const [x, y, z, s, mat] of specs) {
    const m = new THREE.Mesh(geo.track(applyCanopyVertexAo(softVolume(s, s * 0.66, s * 0.94, 0.82, 7), 0.54)), mat);
    m.position.set(x, y, z);
    g.add(m);
  }
  // 灌木旁错落点缀 3 朵绘本小碎花
  const flowerMats = [mats.flowerCream, mats.flowerYellow, mats.flowerPink];
  const flowerGeo = geo.track(softVolume(0.15, 0.09, 0.15, 0.92, 6));
  const flowerPos: Array<[number, number]> = [
    [-0.40, 0.38],
    [0.42, -0.28],
    [-0.12, -0.44],
  ];
  for (let i = 0; i < flowerPos.length; i++) {
    const fl = new THREE.Mesh(flowerGeo, flowerMats[(seed + i) % flowerMats.length]);
    fl.position.set(flowerPos[i][0], 0.09, flowerPos[i][1]);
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
  muralEntry?: ChalkMuralEntry,
): THREE.Group {
  const g = new THREE.Group();
  const inward = side === 'left' ? 1 : -1;
  const width = 4.5 + (seed % 2) * 0.55;
  const depth = 6.2 + (seed % 3) * 0.65;
  const height = 4.1 + (seed % 3) * 0.75;

  const wallMat = seed % 3 === 1 ? mats.houseWallCream : mats.houseWall;
  const roofMat = seed % 3 === 2 ? mats.roofTileTeal : mats.roofTile;

  // 暖石基座（y: 0 ~ 0.42）+ 贴地暗苔 AO 边裙消除建筑悬浮感
  const base = new THREE.Mesh(geo.track(new THREE.BoxGeometry(width + 0.18, 0.42, depth + 0.18)), mats.houseBase);
  base.position.set(0, 0.21, 0);
  base.userData.noCastShadow = true;
  const aoSkirt = new THREE.Mesh(
    geo.track(new THREE.BoxGeometry(width + 0.68, 0.022, depth + 0.68)),
    mats.groundMossShadow,
  );
  aoSkirt.position.set(0, 0.011, 0);
  aoSkirt.userData.noCastShadow = true;
  g.add(aoSkirt, base);

  // 暖奶油/暖蜜黄墙身（y: 0.42 ~ height + 0.42）+ 仅在左右挑檐外侧加窄 AO 压条（消除前后山墙水平灰线）
  const wall = new THREE.Mesh(geo.track(new THREE.BoxGeometry(width, height, depth)), wallMat);
  wall.position.set(0, 0.42 + height / 2, 0);
  const sideEaveAoGeo = geo.track(new THREE.BoxGeometry(0.08, 0.10, depth + 0.02));
  for (const sx of [-1, 1] as const) {
    const sideEaveAo = new THREE.Mesh(sideEaveAoGeo, mats.wallStoneAo);
    sideEaveAo.position.set(sx * (width * 0.5 - 0.015), 0.42 + height - 0.05, 0);
    sideEaveAo.userData.noCastShadow = true;
    g.add(sideEaveAo);
  }
  g.add(wall);

  // 为无壁画的背面山墙（-Z 侧）居中增设暖木框亮窗与立体窗楣，避免 Lv.10 开场反向回拍时两侧民房出现无窗大白板
  const backWinY = 0.42 + height * 0.62;
  const backWinZ = -depth * 0.5 - 0.02;
  const backFrame = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.05, 1.05, 0.14)), mats.windowWood);
  backFrame.position.set(0, backWinY, backWinZ);
  const backPane = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.82, 0.82, 0.06)), mats.windowPane);
  backPane.position.set(0, backWinY, backWinZ - 0.055);
  backPane.userData.noCastShadow = true;
  backPane.userData.noReceiveShadow = true;
  const backLintel = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.22, 0.12, 0.22)), mats.windowWood);
  backLintel.position.set(0, backWinY + 0.56, backWinZ - 0.04);
  const backBox = new THREE.Mesh(geo.track(new THREE.BoxGeometry(1.14, 0.2, 0.24)), mats.fenceWood);
  backBox.position.set(0, backWinY - 0.56, backWinZ - 0.06);
  g.add(backFrame, backPane, backLintel, backBox);

  // 双坡人字暖陶瓦/柔青瓦顶（屋顶斜板与山墙严格同斜率并沿斜线自然挑檐，消除任何悬空缝隙）
  const roofH = 1.68;
  const wallTopY = 0.42 + height;
  const roofDepth = depth + 0.7;
  const halfW = width * 0.5;
  const overhangX = 0.52;
  const slopeAngle = Math.atan2(roofH, halfW);
  const cosA = Math.cos(slopeAngle);
  const sinA = Math.sin(slopeAngle);
  const totalRun = halfW + overhangX;
  const totalDrop = totalRun * (roofH / halfW);
  const ridgeExtend = 0.14;
  const slopeLen = Math.hypot(totalRun, totalDrop) + ridgeExtend;

  const gableShape = new THREE.Shape();
  gableShape.moveTo(-halfW, 0);
  gableShape.lineTo(halfW, 0);
  gableShape.lineTo(0, roofH - 0.02);
  gableShape.closePath();
  const gableGeo = geo.track(
    new THREE.ExtrudeGeometry(gableShape, { depth, bevelEnabled: false }),
  );
  gableGeo.translate(0, 0, -depth / 2);
  // 将三角形山墙 UV 归一化并锁定采样 whiteWall 顶部奶油灰泥区，消除世界米数 UV 错踩底部石脚带导致的水平接缝
  const gablePos = gableGeo.getAttribute('position');
  const gableUv = gableGeo.getAttribute('uv');
  if (gablePos && gableUv) {
    for (let i = 0; i < gablePos.count; i++) {
      const gx = gablePos.getX(i);
      const gy = gablePos.getY(i);
      const gu = (gx + halfW) / Math.max(0.01, width);
      const gv = 0.72 + THREE.MathUtils.clamp(gy / Math.max(0.01, roofH), 0, 1) * 0.26;
      gableUv.setXY(i, gu, gv);
    }
    gableUv.needsUpdate = true;
  }
  const gable = new THREE.Mesh(gableGeo, wallMat);
  gable.position.set(0, wallTopY - 0.008, 0);
  g.add(gable);

  const slabThickness = 0.2;
  const normalOffset = slabThickness * 0.5 - 0.035;
  const slopeGeo = geo.track(new THREE.BoxGeometry(slopeLen, slabThickness, roofDepth));
  for (const s of [-1, 1] as const) {
    const slope = new THREE.Mesh(slopeGeo, roofMat);
    const midAlongX = s * (totalRun * 0.5 - ridgeExtend * 0.5 * cosA);
    const midAlongY = wallTopY + roofH - totalDrop * 0.5 + ridgeExtend * 0.5 * sinA;
    slope.position.set(
      midAlongX + s * sinA * normalOffset,
      midAlongY + cosA * normalOffset,
      0,
    );
    slope.rotation.z = -s * slopeAngle;
    g.add(slope);
  }

  // 等截面圆筒陶瓦屋脊梁 + 前后瓦当封檐（彻底消除原椭圆鼓包补丁）
  const ridgeGeo = geo.track(new THREE.CylinderGeometry(0.145, 0.145, roofDepth + 0.14, 10));
  ridgeGeo.rotateX(Math.PI / 2);
  const ridge = new THREE.Mesh(ridgeGeo, mats.roofRidge);
  ridge.position.set(0, wallTopY + roofH + 0.055, 0);
  ridge.scale.set(1.22, 0.86, 1);
  g.add(ridge);
  const endCapGeo = geo.track(new THREE.BoxGeometry(0.32, 0.18, 0.07));
  for (const ez of [-(roofDepth * 0.5 + 0.045), roofDepth * 0.5 + 0.045]) {
    const cap = new THREE.Mesh(endCapGeo, mats.roofRidge);
    cap.position.set(0, wallTopY + roofH + 0.045, ez);
    g.add(cap);
  }

  if (seed % 2 === 0) {
    const chimney = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.56, 1.15, 0.56)), mats.houseWall);
    chimney.position.set(-inward * 0.75, wallTopY + roofH * 0.78, -depth * 0.22);
    const chimCap = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.68, 0.16, 0.68)), mats.roofRidge);
    chimCap.position.set(-inward * 0.75, wallTopY + roofH * 0.78 + 0.62, -depth * 0.22);
    g.add(chimney, chimCap);
  }

  // 朝向街道的暖木框窗 + 立体窗楣 + 窗台小花箱
  const frameGeo = geo.track(new THREE.BoxGeometry(0.14, 1.05, 1.05));
  const paneGeo = geo.track(new THREE.BoxGeometry(0.06, 0.82, 0.82));
  const lintelGeo = geo.track(new THREE.BoxGeometry(0.22, 0.12, 1.22));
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
    pane.userData.noCastShadow = true;
    pane.userData.noReceiveShadow = true;
    const lintel = new THREE.Mesh(lintelGeo, mats.windowWood);
    lintel.position.set(wx + inward * 0.04, wy + 0.56, dz);
    const planter = new THREE.Mesh(boxGeo, mats.fenceWood);
    planter.position.set(wx + inward * 0.09, wy - 0.56, dz);
    g.add(frame, pane, lintel, planter);

    for (let f = -1; f <= 1; f++) {
      const bloom = new THREE.Mesh(bloomGeo, flowerMats[(seed + f + 3) % flowerMats.length]);
      bloom.position.set(wx + inward * 0.1, wy - 0.41, dz + f * 0.3);
      bloom.userData.noCastShadow = true;
      g.add(bloom);
    }
  }

  // 一楼墙面点缀小条纹布篷（复用 5 色布棚图集，增强巷陌烟火气，绝不伸出房屋庭院范围）
  const winAwningGeo = createAwningBoxGeometry(geo, 0.68, 0.08, 1.38, seed % 4);
  const strutGeo = geo.track(new THREE.BoxGeometry(0.06, 0.06, 0.52));
  const awningZ = seed % 2 === 0 ? -depth * 0.24 : depth * 0.24;
  const awningWx = inward * (width * 0.5 + 0.3);
  const winAwning = new THREE.Mesh(winAwningGeo, mats.awningAtlas);
  winAwning.position.set(awningWx, 2.24, awningZ);
  winAwning.rotation.z = -inward * 0.34;
  winAwning.userData.noCastShadow = true;
  g.add(winAwning);
  for (const sOff of [-0.56, 0.56]) {
    const strut = new THREE.Mesh(strutGeo, mats.windowWood);
    strut.position.set(inward * (width * 0.5 + 0.2), 2.04, awningZ + sOff);
    strut.rotation.y = Math.PI / 2;
    g.add(strut);
  }

  // 墙角外挑小木招幌与暖光圆灯笼（隔栋错落挂起，增添暖阳市井剪影）
  if (seed % 2 === 1) {
    const beamLen = 0.62;
    const bracket = new THREE.Mesh(geo.track(new THREE.BoxGeometry(beamLen, 0.08, 0.08)), mats.windowWood);
    const cornerZ = -depth * 0.38;
    const wallEdgeX = inward * (width * 0.5);
    bracket.position.set(wallEdgeX + inward * (beamLen * 0.48), 3.16, cornerZ);
    const plaque = new THREE.Mesh(
      geo.track(softVolume(0.08, 0.44, 0.3, 0.7)),
      seed % 4 === 1 ? mats.buntingGold : mats.buntingTeal,
    );
    plaque.position.set(wallEdgeX + inward * (beamLen * 0.72), 2.84, cornerZ);
    plaque.userData.noCastShadow = true;
    const lanternX = wallEdgeX + inward * (beamLen * 0.35);
    const lanternCord = new THREE.Mesh(
      geo.track(new THREE.CylinderGeometry(0.014, 0.014, 0.34, 5)),
      mats.windowWood,
    );
    lanternCord.position.set(lanternX, 2.98, cornerZ);
    const lanternCapGeo = geo.track(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 8));
    const lanternCapTop = new THREE.Mesh(lanternCapGeo, mats.windowWood);
    lanternCapTop.position.set(lanternX, 2.82, cornerZ);
    const lanternCapBot = new THREE.Mesh(lanternCapGeo, mats.windowWood);
    lanternCapBot.position.set(lanternX, 2.38, cornerZ);
    const lantern = new THREE.Mesh(geo.track(softVolume(0.2, 0.42, 0.2, 0.86)), mats.lanternGlow);
    lantern.position.set(lanternX, 2.6, cornerZ);
    lantern.userData.noCastShadow = true;
    lantern.userData.noReceiveShadow = true;
    lantern.castShadow = false;
    lantern.receiveShadow = false;
    g.add(bracket, plaque, lanternCord, lanternCapTop, lanternCapBot, lantern);
  }

  // 房屋墙根多变配饰（木桶 / 暖陶绿植盆栽 / 双层木货箱按 seed 轮换，均附带零耗贴地 AO 衬垫，打破漂浮与全街同款复制感）
  const propVariant = seed % 3;
  const px = inward * (width * 0.5 + 0.34);
  const pz = seed % 2 === 0 ? depth * 0.05 : -depth * 0.06;
  if (propVariant === 0) {
    const propAo = new THREE.Mesh(
      geo.track(new THREE.CylinderGeometry(0.36, 0.42, 0.016, 10)),
      mats.groundMossShadow,
    );
    propAo.position.set(px, 0.008, pz);
    propAo.userData.noCastShadow = true;
    propAo.castShadow = false;
    propAo.receiveShadow = true;
    const barrelH = 0.58;
    const barrel = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.24, 0.21, barrelH, 10)), mats.wood);
    barrel.position.set(px, barrelH * 0.5, pz);
    const hoopGeo = geo.track(new THREE.CylinderGeometry(0.248, 0.248, 0.055, 10));
    const hoopLow = new THREE.Mesh(hoopGeo, mats.hatDark);
    hoopLow.position.set(px, 0.16, pz);
    hoopLow.userData.noCastShadow = true;
    const hoopHigh = new THREE.Mesh(hoopGeo, mats.hatDark);
    hoopHigh.position.set(px, 0.44, pz);
    hoopHigh.userData.noCastShadow = true;
    g.add(propAo, barrel, hoopLow, hoopHigh);
  } else if (propVariant === 1) {
    const propAo = new THREE.Mesh(
      geo.track(new THREE.CylinderGeometry(0.36, 0.42, 0.016, 10)),
      mats.groundMossShadow,
    );
    propAo.position.set(px, 0.008, pz);
    propAo.userData.noCastShadow = true;
    propAo.castShadow = false;
    propAo.receiveShadow = true;
    const pot = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.27, 0.19, 0.36, 10)), mats.roofRidge);
    pot.position.set(px, 0.18, pz);
    const shrub = new THREE.Mesh(geo.track(softVolume(0.56, 0.46, 0.56, 0.88)), mats.canopyMid);
    shrub.position.set(px, 0.52, pz);
    shrub.userData.noCastShadow = true;
    const bloom = new THREE.Mesh(geo.track(softVolume(0.16, 0.12, 0.16, 0.9)), mats.flowerYellow);
    bloom.position.set(px + inward * 0.12, 0.68, pz + 0.1);
    bloom.userData.noCastShadow = true;
    g.add(propAo, pot, shrub, bloom);
  } else {
    const propAo = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(0.74, 0.016, 0.84)),
      mats.groundMossShadow,
    );
    propAo.position.set(px, 0.008, pz);
    propAo.userData.noCastShadow = true;
    propAo.castShadow = false;
    propAo.receiveShadow = true;
    const crateLow = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.52, 0.36, 0.62)), mats.fenceWood);
    crateLow.position.set(px, 0.18, pz);
    const crateTop = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.38, 0.28, 0.42)), mats.wood);
    crateTop.position.set(px, 0.5, pz - 0.04);
    crateTop.rotation.y = 0.24;
    g.add(propAo, crateLow, crateTop);
  }

  // 仅贴于玩家可见的无窗户侧面山墙（+Z 面），彻底去掉有窗户墙面贴画并放大铺满整面矩形墙体
  if (muralEntry) {
    const wallAvailW = width - 0.12;
    const wallAvailH = height - 0.12;
    let w = wallAvailW;
    let h = w / muralEntry.aspect;
    if (h > wallAvailH) {
      h = wallAvailH;
      w = h * muralEntry.aspect;
    }
    w = Math.min(wallAvailW, Math.max(w, Math.min(wallAvailW, h * muralEntry.aspect * 1.15)));
    h = Math.min(wallAvailH, Math.max(h, Math.min(wallAvailH, (w / muralEntry.aspect) * 1.15)));

    const frameThickness = 0.065;
    const frameDepth = 0.036;
    const frameZ = depth * 0.5 + 0.016;
    const frameCenterY = 0.42 + height * 0.5;
    const muralBacking = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(w + frameThickness * 2.6, h + frameThickness * 2.6, 0.014)),
      mats.houseTrim,
    );
    muralBacking.position.set(0, frameCenterY, depth * 0.5 + 0.008);
    g.add(muralBacking);
    const frameTop = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(w + frameThickness * 2, frameThickness, frameDepth)),
      mats.windowWood,
    );
    frameTop.position.set(0, frameCenterY + h * 0.5 + frameThickness * 0.35, frameZ);
    const frameBot = frameTop.clone();
    frameBot.position.y = frameCenterY - h * 0.5 - frameThickness * 0.35;
    const frameLeft = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(frameThickness, h + frameThickness * 1.5, frameDepth)),
      mats.windowWood,
    );
    frameLeft.position.set(-w * 0.5 - frameThickness * 0.35, frameCenterY, frameZ);
    const frameRight = frameLeft.clone();
    frameRight.position.x = w * 0.5 + frameThickness * 0.35;
    g.add(frameTop, frameBot, frameLeft, frameRight);

    const decalGeo = geo.track(new THREE.PlaneGeometry(w, h));
    const uvAttr = decalGeo.getAttribute('uv');
    const { u0, v0, u1, v1 } = muralEntry.uvRect;
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, u0 + uvAttr.getX(i) * (u1 - u0), v0 + uvAttr.getY(i) * (v1 - v0));
    }
    uvAttr.needsUpdate = true;
    const decal = new THREE.Mesh(decalGeo, mats.chalkMurals.atlasMaterial);
    decal.position.set(0, frameCenterY, depth * 0.5 + 0.026);
    decal.userData.noCastShadow = true;
    decal.userData.isMuralDecal = true;
    decal.castShadow = false;
    decal.receiveShadow = true;
    g.add(decal);
  }

  return g;
}

/**
 * 构建单段可循环复用的 3D 暖奶油绘本市井街道（长 SEGMENT_LENGTH = 28.8m）：
 * 中间暖沙土小路 → 两侧米砖商贩区 → 暖白灰泥围墙 → 墙后民房、稀疏粘土树、木栅栏与花丛。
 */
export function createStreetSegment(
  mats: MaterialLibrary,
  geo: GeometryTracker,
  segmentIndex: number,
  muralRunSeed = 0,
): THREE.Group {
  const L = WORLD_METRICS.SEGMENT_LENGTH;
  const g = new THREE.Group();

  // 1. 远景日光花草地基底（108m 宽幅封死相机俯视最左上/最右上视锥切角，零露虚空且降低片元阴影负担）
  const yard = new THREE.Mesh(geo.track(new THREE.BoxGeometry(108, 0.2, L)), mats.yardGrass);
  yard.position.set(0, -0.14, 0);
  yard.receiveShadow = true;
  yard.castShadow = false;
  g.add(yard);

  // 2. 中间暖沙土小路（顶面严格在 y = 0.0，宽度 6.2m，接入 streetSurfaceAtlas Slot 0）
  const road = new THREE.Mesh(
    createStreetSurfaceBox(geo, WORLD_METRICS.ROAD_HALF_WIDTH * 2, 0.08, L, 0, 2),
    mats.streetSurface,
  );
  road.position.set(0, -0.04, 0);
  road.receiveShadow = true;
  road.castShadow = false;
  g.add(road);

  const sidewalkOuterVisual = WORLD_METRICS.SIDEWALK_OUTER_X + 0.12;
  const sidewalkW = sidewalkOuterVisual - WORLD_METRICS.SIDEWALK_INNER_X;
  const sidewalkCenter = (WORLD_METRICS.SIDEWALK_INNER_X + sidewalkOuterVisual) / 2;
  const wallH = WORLD_METRICS.WALL_TOP_Y - 0.14;
  const muralEntries = mats.chalkMurals.entries;
  const muralRing = planStreetMuralRing(muralEntries, WORLD_METRICS.SEGMENT_COUNT, muralRunSeed);
  const normSegIdx =
    ((segmentIndex % WORLD_METRICS.SEGMENT_COUNT) + WORLD_METRICS.SEGMENT_COUNT) %
    WORLD_METRICS.SEGMENT_COUNT;
  const segMurals = muralRing[normSegIdx];
  const treeSlots: ReadonlyArray<{ left: 'inner' | 'cross' | null; right: 'inner' | 'cross' | null }> = [
    { left: null, right: 'inner' },
    { left: 'cross', right: 'inner' },
    { left: 'inner', right: null },
    { left: null, right: 'cross' },
    { left: 'inner', right: 'cross' },
    { left: null, right: 'inner' },
    { left: 'cross', right: null },
    { left: null, right: 'inner' },
    { left: 'inner', right: null },
  ];
  const segTreeSlot = treeSlots[((segmentIndex % treeSlots.length) + treeSlots.length) % treeSlots.length];

  const nightGlowParts: THREE.BufferGeometry[] = [];
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? -1 : 1;

    // 圆润暖米路缘石
    const curb = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.14, 0.11, L)), mats.curb);
    curb.position.set(sign * (WORLD_METRICS.ROAD_HALF_WIDTH + 0.07), 0.055, 0);
    curb.receiveShadow = true;
    curb.castShadow = false;
    g.add(curb);

    // 商贩区米砖地面（接入 streetSurfaceAtlas Slot 1）
    const walk = new THREE.Mesh(createStreetSurfaceBox(geo, sidewalkW, 0.08, L, 1, 5), mats.streetSurface);
    walk.position.set(sign * sidewalkCenter, -0.04, 0);
    walk.receiveShadow = true;
    walk.castShadow = false;
    g.add(walk);

    // 白色围墙主墙体（暖奶油灰泥，底 y=0，顶 y=2.87）
    const wallBody = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(WORLD_METRICS.WALL_WIDTH, wallH, L)),
      mats.whiteWall,
    );
    wallBody.position.set(sign * WORLD_METRICS.WALL_CENTER_X, wallH / 2, 0);
    wallBody.castShadow = true;
    wallBody.receiveShadow = true;
    g.add(wallBody);

    // 围墙内外墙脚接触 AO 边裙：人行道侧使用暖石缝暗褐（避免亮绿切条），草地侧保留青苔柔阴影，零额外 Draw Call 合批
    const innerAo = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(0.18, 0.012, L)),
      mats.wallStoneAo,
    );
    innerAo.position.set(sign * (WORLD_METRICS.WALL_CENTER_X - WORLD_METRICS.WALL_WIDTH * 0.5 - 0.04), 0.006, 0);
    innerAo.userData.noCastShadow = true;
    innerAo.castShadow = false;
    innerAo.receiveShadow = true;
    const outerAo = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(0.38, 0.02, L)),
      mats.groundMossShadow,
    );
    outerAo.position.set(sign * (WORLD_METRICS.WALL_CENTER_X + WORLD_METRICS.WALL_WIDTH * 0.5 + 0.12), -0.029, 0);
    outerAo.userData.noCastShadow = true;
    outerAo.castShadow = false;
    outerAo.receiveShadow = true;
    g.add(innerAo, outerAo);

    // 围墙柔青压顶瓦片（y = 2.87 ~ 3.01，接入 streetSurfaceAtlas Slot 2，由主墙体统一承担投射阴影）
    const wallCap = new THREE.Mesh(
      createStreetSurfaceBox(geo, WORLD_METRICS.WALL_CAP_WIDTH, 0.14, L, 2, 8),
      mats.streetSurface,
    );
    wallCap.position.set(sign * WORLD_METRICS.WALL_CENTER_X, wallH + 0.07, 0);
    wallCap.castShadow = false;
    wallCap.receiveShadow = true;
    g.add(wallCap);

    // 围墙墙垛坐标对齐后保留（防盗网底座横梁已合并入 barInst 共享几何体零独立 DrawCall）
    const wallX = sign * WORLD_METRICS.WALL_CENTER_X;

    // 墙垛柱
    const pillarGeo = geo.track(new THREE.BoxGeometry(WORLD_METRICS.WALL_WIDTH + 0.16, wallH - 0.02, 0.44));
    const pillarStep = L / 4;
    for (let pz = -L / 2 + pillarStep * 0.5; pz < L / 2; pz += pillarStep) {
      const pillar = new THREE.Mesh(pillarGeo, mats.whiteWall);
      pillar.position.set(sign * WORLD_METRICS.WALL_CENTER_X, (wallH - 0.02) / 2, pz);
      pillar.castShadow = false;
      pillar.userData.noCastShadow = true;
      pillar.receiveShadow = true;
      g.add(pillar);
    }

    // 围墙外侧花草院落：2 栋暖陶瓦民房（中心距 14.4m，仅在无窗户侧面山墙 +Z 贴装环形防重彩色粉笔画）
    const houseZList = side === 'left' ? [-7.8, 6.6] : [-6.4, 8.0];
    houseZList.forEach((hz, idx) => {
      const seed = segmentIndex * 7 + idx * 3 + (side === 'left' ? 1 : 2);
      const muralEntry = segMurals[side][idx as 0 | 1];
      const house = createHouseMesh(mats, geo, side, seed, muralEntry);
      const houseWidth = 4.5 + (seed % 2) * 0.55;
      const houseDepth = 6.2 + (seed % 3) * 0.65;
      const houseHeight = 4.1 + (seed % 3) * 0.75;
      const houseX = sign * (11.45 + (seed % 2) * 0.55);
      house.position.set(houseX, 0, hz);
      enableShadows(house, true, true);
      g.add(house);
      const winGlow = new THREE.PlaneGeometry(3.0, 2.2);
      winGlow.rotateX(-Math.PI / 2);
      winGlow.translate(sign * 8.35, 0.028, hz);
      nightGlowParts.push(winGlow);

      // 朝街与背面亮窗正下方外墙映暖光贴片（半圆向下柔渐隐，0 额外 Draw Call 并入 nightGlowParts）
      const makeWallSplashGeo = (): THREE.PlaneGeometry => {
        const pg = new THREE.PlaneGeometry(1.9, 1.35);
        const pUv = pg.getAttribute('uv');
        pUv.setXY(0, 0, 0.5);
        pUv.setXY(1, 1, 0.5);
        pUv.setXY(2, 0, 0.0);
        pUv.setXY(3, 1, 0.0);
        pUv.needsUpdate = true;
        return pg;
      };
      const frontSplash = makeWallSplashGeo();
      frontSplash.rotateY(side === 'left' ? Math.PI / 2 : -Math.PI / 2);
      frontSplash.translate(houseX - sign * (houseWidth * 0.5 + 0.025), 1.45, hz);
      nightGlowParts.push(frontSplash);

      const backSplash = makeWallSplashGeo();
      backSplash.rotateY(Math.PI);
      backSplash.translate(houseX, 0.42 + houseHeight * 0.62 - 0.68, hz - houseDepth * 0.5 - 0.025);
      nightGlowParts.push(backSplash);
    });

    // 本段管辖的两个庭院空隙中心（段内 inner 与前端跨段 cross），树与栅栏互斥避让、零穿模
    const innerGapZ = side === 'left' ? -0.6 : 0.8;
    const crossGapZ = side === 'left' ? -15.0 : -13.6;
    const treeSlot = segTreeSlot[side];

    // 院落迷你木栅栏（自动落在无树的宽阔空隙，与房屋、围墙及树木彻底分离）
    const fence = createWoodenFence(mats, geo, 3.0);
    const fenceZ = treeSlot === 'cross' ? innerGapZ : crossGapZ;
    fence.position.set(sign * 9.3, 0, fenceZ);
    enableShadows(fence, true, true);
    g.add(fence);

    // 围墙外庭院空隙里的稀疏粘土树（略微外移 x = ±10.15 留出呼吸净空，零穿模少挡画）
    if (treeSlot) {
      const tz = (treeSlot === 'inner' ? innerGapZ : crossGapZ) + 1.2;
      const treeSeed = segmentIndex * 7 + (side === 'left' ? 1 : 2);
      const tree = createTreeMesh(mats, geo, treeSeed);
      tree.position.set(sign * 10.15, 0, tz);
      enableShadows(tree, true, true);
      g.add(tree);
    }

    // 墙外与民房之间的草坪花带灌木（对齐两栋民房门前，仅在空出且无树/无栅栏的段内空隙隔段点缀 1 簇矮花丛）
    const bushZList =
      treeSlot === null && segmentIndex % 2 === (side === 'left' ? 0 : 1)
        ? [houseZList[0], innerGapZ, houseZList[1]]
        : [houseZList[0], houseZList[1]];
    bushZList.forEach((bz, b) => {
      const bush = createBushCluster(mats, geo, segmentIndex * 3 + b + (side === 'left' ? 0 : 1));
      bush.position.set(sign * 8.15, 0, bz);
      enableShadows(bush, false, true);
      g.add(bush);
    });

    // 庭院草坪点缀扁圆暖石踏步板（丰富院外地面微观层次，随静态段合批 0 额外 Draw Call）
    const stepStoneGeo = geo.track(new THREE.CylinderGeometry(0.42, 0.48, 0.032, 8));
    for (let stIdx = 0; stIdx < 2; stIdx++) {
      const stone = new THREE.Mesh(stepStoneGeo, mats.houseBase);
      stone.position.set(
        sign * (7.95 + ((segmentIndex + stIdx) % 2) * 0.55),
        -0.026,
        houseZList[stIdx] + (stIdx === 0 ? -2.25 : 2.25),
      );
      stone.scale.set(1, 1, 1.24);
      stone.rotation.y = (segmentIndex + stIdx) * 0.7;
      stone.userData.noCastShadow = true;
      stone.castShadow = false;
      stone.receiveShadow = true;
      g.add(stone);
    }

    // 邻街后排边界矮石墙与起伏林带（免投影，随本段 0 额外 Draw Call 自动合批，营造外围街廓纵深）
    const outerWall = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.65, 1.35, L)), mats.houseBase);
    outerWall.position.set(sign * 16.8, 0.65, 0);
    outerWall.castShadow = false;
    outerWall.receiveShadow = true;
    g.add(outerWall);

    const outerShadowStrip = new THREE.Mesh(geo.track(new THREE.BoxGeometry(3.8, 0.02, L)), mats.groundMossShadow);
    outerShadowStrip.position.set(sign * 18.9, 0.01, 0);
    outerShadowStrip.userData.noCastShadow = true;
    outerShadowStrip.castShadow = false;
    outerShadowStrip.receiveShadow = true;
    g.add(outerShadowStrip);

    for (let k = 0; k < 4; k++) {
      const gz = -L * 0.38 + k * (L * 0.25) + ((segmentIndex + k) % 2) * 0.8;
      const gRad = 2.15 + ((segmentIndex + k * 3) % 3) * 0.45;
      const bx = sign * (18.4 + (k % 2) * 1.25);
      const subSpecs: Array<[number, number, number, number, THREE.MeshStandardMaterial]> = [
        [0, gRad * 0.32, 0, gRad, mats.canopyDark],
        [sign * gRad * 0.46, gRad * 0.48, gRad * 0.32, gRad * 0.74, mats.canopyMid],
        [-sign * gRad * 0.28, gRad * 0.58, -gRad * 0.34, gRad * 0.62, mats.canopyLight],
      ];
      for (const [ox, oy, oz, r, mMat] of subSpecs) {
        const lobe = new THREE.Mesh(
          geo.track(applyCanopyVertexAo(softVolume(r, r * 0.7, r * 1.04, 0.82, 8), 0.50)),
          mMat,
        );
        lobe.position.set(bx + ox, oy, gz + oz);
        lobe.castShadow = false;
        lobe.receiveShadow = true;
        g.add(lobe);
      }
    }

    // 院外空隙矮碎石丛与野花，打破直线草坪单调感（免投影合批进静态段）
    const yardFlora = createBushCluster(mats, geo, segmentIndex * 5 + (side === 'left' ? 2 : 7));
    yardFlora.scale.setScalar(0.86);
    yardFlora.position.set(sign * 14.3, -0.02, innerGapZ);
    const yardStone = new THREE.Mesh(geo.track(softVolume(0.46, 0.24, 0.38, 0.82, 8)), mats.pebble);
    yardStone.position.set(sign * 13.7, 0.08, innerGapZ + 0.55);
    yardStone.userData.noCastShadow = true;
    yardStone.castShadow = false;
    yardStone.receiveShadow = true;
    enableShadows(yardFlora, false, true);
    g.add(yardFlora, yardStone);
  }

  // 街巷上空跨街彩旗与暖色灯串（收进独立 buntingGroup，便于首页避让近景杆且各自合批为极低批次）
  const buntingGroup = new THREE.Group();
  const spanHalfX = 7.45;
  const anchorY = 7.25;
  const sagDip = 0.36;
  const poleGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.072, anchorY + 0.15, 6));
  const ropeSegGeo = geo.track(new THREE.BoxGeometry(1.18, 0.028, 0.028));
  const flagGeo = geo.track(new THREE.ConeGeometry(0.21, 0.38, 4));
  const bulbGeo = geo.track(new THREE.SphereGeometry(0.125, 8, 8));
  const flagMats = [mats.buntingRed, mats.buntingGold, mats.buntingTeal];

  const lampAoGeo = geo.track(new THREE.CylinderGeometry(0.24, 0.27, 0.014, 10));
  const lampBaseGeo = geo.track(new THREE.CylinderGeometry(0.115, 0.165, 0.14, 8));
  const lampCollarGeo = geo.track(new THREE.CylinderGeometry(0.08, 0.115, 0.16, 8));
  const lampPostGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.075, 2.92, 6));
  const lampArmGeo = geo.track(new THREE.BoxGeometry(0.62, 0.06, 0.06));
  const lampCapGeo = geo.track(new THREE.ConeGeometry(0.22, 0.16, 6));
  const lampBulbGeo = geo.track(new THREE.SphereGeometry(0.15, 8, 8));

  for (const [spanIdx, zPos] of [-L * 0.25 - 0.4, L * 0.25 - 0.4].entries()) {
    // 两侧围墙内侧路缘铸铁弯臂街灯柱（灯顶完整低于 WALL_TOP_Y 3.01m 避免墙头奔跑横穿） + 八角法兰底座 + 贴地暖石 AO 圆盘 + 暖光玻璃球
    for (const sign of [-1, 1] as const) {
      const lampAo = new THREE.Mesh(lampAoGeo, mats.wallStoneAo);
      lampAo.position.set(sign * 5.86, 0.007, zPos);
      lampAo.userData.noCastShadow = true;
      lampAo.castShadow = false;
      lampAo.receiveShadow = true;
      const lampBase = new THREE.Mesh(lampBaseGeo, mats.hatDark);
      lampBase.position.set(sign * 5.86, 0.07, zPos);
      lampBase.userData.noCastShadow = true;
      lampBase.castShadow = false;
      lampBase.receiveShadow = true;
      const lampCollar = new THREE.Mesh(lampCollarGeo, mats.hatDark);
      lampCollar.position.set(sign * 5.86, 0.21, zPos);
      lampCollar.userData.noCastShadow = true;
      lampCollar.castShadow = false;
      lampCollar.receiveShadow = true;
      const lampPost = new THREE.Mesh(lampPostGeo, mats.hatDark);
      lampPost.position.set(sign * 5.86, 1.46, zPos);
      lampPost.userData.noCastShadow = true;
      lampPost.castShadow = false;
      lampPost.receiveShadow = true;
      const lampArm = new THREE.Mesh(lampArmGeo, mats.hatDark);
      lampArm.position.set(sign * 5.62, 2.91, zPos);
      lampArm.userData.noCastShadow = true;
      lampArm.castShadow = false;
      lampArm.receiveShadow = true;
      const lampCap = new THREE.Mesh(lampCapGeo, mats.hatDark);
      lampCap.position.set(sign * 5.42, 2.89, zPos);
      lampCap.userData.noCastShadow = true;
      lampCap.castShadow = false;
      lampCap.receiveShadow = true;
      const lampBulb = new THREE.Mesh(lampBulbGeo, mats.lanternGlow);
      lampBulb.position.set(sign * 5.40, 2.66, zPos);
      lampBulb.userData.noCastShadow = true;
      lampBulb.userData.noReceiveShadow = true;
      lampBulb.castShadow = false;
      lampBulb.receiveShadow = false;
      g.add(lampAo, lampBase, lampCollar, lampPost, lampArm, lampCap, lampBulb);

      // 路灯灯头柔光竖向与水平光晕（并入 nightGlowParts，0 额外 Draw Call，灯头与地面光圈一体连贯）
      const headHalo = new THREE.PlaneGeometry(1.12, 1.12);
      headHalo.rotateX(-0.72);
      headHalo.translate(sign * 5.40, 2.66, zPos);
      nightGlowParts.push(headHalo);
    }

    // 黄昏/紫夜两侧人行道灯柱正下方暖光晕斑 + 邻近白墙脚向上渐隐映墙漫射（随 nightGlowParts 合批，0 额外 Draw Call）
    for (const px of [-5.05, 5.05] as const) {
      const pool = new THREE.PlaneGeometry(2.5, 3.0);
      pool.rotateX(-Math.PI / 2);
      pool.translate(px, 0.028, zPos);
      nightGlowParts.push(pool);

      const sideSign = Math.sign(px);
      const wallSplash = new THREE.PlaneGeometry(2.6, 1.12);
      const uv = wallSplash.getAttribute('uv');
      // 将半圆光晕中心(v=0.5)对齐墙底、顶部(v=1.0)向上消隐至零，严密衔接地面灯池
      uv.setXY(0, 0, 1.0);
      uv.setXY(1, 1, 1.0);
      uv.setXY(2, 0, 0.5);
      uv.setXY(3, 1, 0.5);
      uv.needsUpdate = true;
      wallSplash.rotateY(sideSign < 0 ? Math.PI / 2 : -Math.PI / 2);
      wallSplash.translate(
        sideSign * (WORLD_METRICS.WALL_CENTER_X - WORLD_METRICS.WALL_WIDTH * 0.5 - 0.022),
        0.56,
        zPos,
      );
      nightGlowParts.push(wallSplash);
    }
    for (const sign of [-1, 1] as const) {
      const pole = new THREE.Mesh(poleGeo, mats.fenceWood);
      pole.position.set(sign * spanHalfX, (anchorY + 0.15) * 0.5, zPos);
      pole.castShadow = false;
      pole.receiveShadow = false;
      buntingGroup.add(pole);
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
      buntingGroup.add(seg);
    }

    const itemCount = 11;
    for (let k = 1; k < itemCount; k++) {
      const t = k / itemCount;
      const ix = THREE.MathUtils.lerp(-spanHalfX, spanHalfX, t);
      const iy = anchorY - 4 * sagDip * t * (1 - t);
      if (k % 2 === 1) {
        const flag = new THREE.Mesh(flagGeo, flagMats[(k + spanIdx + segmentIndex) % flagMats.length]);
        flag.position.set(ix, iy - 0.19, zPos);
        flag.rotation.set(Math.PI, Math.PI * 0.25, 0);
        flag.scale.set(1, 1, 0.08);
        flag.castShadow = false;
        flag.receiveShadow = false;
        buntingGroup.add(flag);
      } else {
        const bulb = new THREE.Mesh(bulbGeo, mats.lanternGlow);
        bulb.position.set(ix, iy - 0.11, zPos);
        bulb.castShadow = false;
        bulb.receiveShadow = false;
        buntingGroup.add(bulb);
      }
    }
  }

  // 双侧防盗网竖杆与底座同属 fenceRailDark，合并为 1 个几何体与 capInst 共 2 个 InstancedMesh（5 边管体降面 ~50%，剪影一致）
  const barSpacing = WORLD_METRICS.WALL_BAR_SPACING;
  const barH = WORLD_METRICS.WALL_BAR_HEIGHT;
  const barCount = Math.round(L / barSpacing);
  const totalBars = barCount * 2;
  const barWithFootGeo = geo.shared(`seg:fence-bar-v3:${barH}:${barSpacing}`, () => {
    const barPartGeo = new THREE.CylinderGeometry(0.048, 0.054, barH, 5, 1, true);
    barPartGeo.translate(0, 0.04 + barH * 0.5, 0);
    const footPartGeo = new THREE.BoxGeometry(0.13, 0.06, 0.13);
    footPartGeo.translate(0, 0.05, 0);
    const railPartGeo = new THREE.BoxGeometry(0.11, 0.05, barSpacing + 0.01);
    railPartGeo.translate(0, 0.025, 0);
    const merged = mergeGeometries([barPartGeo, footPartGeo, railPartGeo], false);
    barPartGeo.dispose();
    footPartGeo.dispose();
    railPartGeo.dispose();
    if (!merged) {
      throw new Error('createStreetSegment: 防盗网竖杆与底座几何体合并失败');
    }
    return merged;
  });
  const capGeo = geo.shared('seg:fence-cap-v2', () => new THREE.SphereGeometry(0.062, 5, 4));

  const barInst = new THREE.InstancedMesh(barWithFootGeo, mats.fenceRailDark, totalBars);
  const capInst = new THREE.InstancedMesh(capGeo, mats.fenceCapBright, totalBars);
  const dummy = new THREE.Object3D();

  for (const [sideIdx, sign] of ([-1, 1] as const).entries()) {
    // 护栏柱移至墙盖外侧沿 (±6.92m)，让内侧宽敞青瓦跑道稳妥供猫咪疾驰，彻底消除踩刺穿模
    const wallX = sign * (WORLD_METRICS.WALL_CENTER_X + 0.34);
    for (let k = 0; k < barCount; k++) {
      const instIdx = sideIdx * barCount + k;
      const bz = -L / 2 + barSpacing * 0.5 + k * barSpacing;
      dummy.position.set(wallX, WORLD_METRICS.WALL_TOP_Y, bz);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      barInst.setMatrixAt(instIdx, dummy.matrix);

      dummy.position.set(wallX, WORLD_METRICS.WALL_TOP_Y + 0.04 + barH + 0.035, bz);
      dummy.scale.set(1, 1.15, 1);
      dummy.updateMatrix();
      capInst.setMatrixAt(instIdx, dummy.matrix);
    }
  }
  barInst.instanceMatrix.needsUpdate = true;
  capInst.instanceMatrix.needsUpdate = true;
  barInst.castShadow = false;
  barInst.receiveShadow = true;
  capInst.castShadow = false;
  capInst.receiveShadow = false;
  g.add(barInst, capInst);

  // 整段街景主体与上空挂旗分别静态合批：按纹理组自动烘焙顶点色，保最低绘制批次与纹理细节
  mergeStaticMeshes(g, geo, undefined, mats.clayPalette, mats.canopyPalette, {
    canopy: mats.canopyPalette,
    treeCanopy: mats.treeCanopyPalette,
    wood: mats.woodPalette,
    stone: mats.stonePalette,
    roof: mats.roofPalette,
    glowWarm: mats.glowWarmPalette,
  });
  mergeStaticMeshes(buntingGroup, geo, undefined, mats.clayPalette, undefined, {
    glowWarm: mats.glowWarmPalette,
  });
  g.add(buntingGroup);
  g.userData.buntingGroup = buntingGroup;

  if (nightGlowParts.length > 0) {
    const mergedGlowGeo = mergeGeometries(nightGlowParts, false);
    for (const part of nightGlowParts) part.dispose();
    if (mergedGlowGeo) {
      geo.track(mergedGlowGeo);
      const nightGlowMesh = new THREE.Mesh(mergedGlowGeo, mats.nightLampPool);
      nightGlowMesh.castShadow = false;
      nightGlowMesh.receiveShadow = false;
      nightGlowMesh.renderOrder = 3;
      nightGlowMesh.visible = false;
      g.add(nightGlowMesh);
      g.userData.nightGlowMesh = nightGlowMesh;
    }
  }

  // 将全段 4 栋房屋的透明粉笔画贴片合并为单一图集 DrawCall（4 -> 1）
  g.updateMatrixWorld(true);
  const gInv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const muralRel = new THREE.Matrix4();
  const muralVictims: THREE.Mesh[] = [];
  const muralParts: THREE.BufferGeometry[] = [];
  g.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.userData?.isMuralDecal === true) {
      muralRel.multiplyMatrices(gInv, m.matrixWorld);
      muralParts.push(normalizeForMerge(m.geometry, muralRel));
      muralVictims.push(m);
    }
  });
  const muralDecals: THREE.Object3D[] = [];
  if (muralParts.length > 0) {
    const mergedMuralGeo = mergeGeometries(muralParts, false);
    for (const p of muralParts) p.dispose();
    if (mergedMuralGeo) {
      for (const v of muralVictims) {
        v.removeFromParent();
        geo.release(v.geometry);
      }
      mergedMuralGeo.computeBoundingBox();
      mergedMuralGeo.computeBoundingSphere();
      const mergedMural = new THREE.Mesh(geo.track(mergedMuralGeo), mats.chalkMurals.atlasMaterial);
      mergedMural.castShadow = false;
      mergedMural.receiveShadow = true;
      mergedMural.userData.noCastShadow = true;
      mergedMural.userData.isMuralDecal = true;
      mergedMural.matrixAutoUpdate = false;
      mergedMural.updateMatrix();
      g.add(mergedMural);
      muralDecals.push(mergedMural);
    }
  }

  const shadowCasters: THREE.Object3D[] = [];
  g.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.castShadow) shadowCasters.push(mesh);
  });
  g.userData.fenceInsts = [barInst, capInst];
  g.userData.fencesVisible = true;
  g.userData.shadowCasters = shadowCasters;
  g.userData.muralDecals = muralDecals;
  g.userData.shadowEnabled = true;
  g.userData.muralsVisible = true;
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
 * 为第 10 关终章死胡同石墙生成可无缝循环的「暖米色粗砌大石块」贴图与法线凹凸贴图，
 * 对齐 ending-family.mp4 首帧特征：高明度低饱和风化暖米灰褐大块乱石、深暖褐灰石缝、粗凿蜂窝点与星点浅灰白地衣斑。
 */
function createFinaleStoneWallTextures(): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  let seed = 0x51a7f319;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 深暖褐灰石缝底色（凹凸图底色为低凹深灰）
  ctx.fillStyle = '#3d3529';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#1c1c1c';
  bCtx.fillRect(0, 0, size, size);

  const stonePalette = ['#e2d5bc', '#d5c6aa', '#c9baa0', '#dfd2b8', '#bfb198', '#e6dac4'];
  const rowWeights = [0.22, 0.12, 0.21, 0.14, 0.18, 0.13];
  const rowCounts = [3, 5, 4, 6, 3, 5];
  const rowHeights = rowWeights.map((w) => w * size);
  const gap = 6.2;

  const drawSingleStone = (x: number, y: number, w: number, h: number, baseHex: string, sSeed: number): void => {
    let ls = sSeed >>> 0;
    const lrand = (): number => {
      ls = (ls * 1664525 + 1013904223) >>> 0;
      return ls / 4294967296;
    };
    const jit = (amp: number): number => (lrand() - 0.5) * 2 * amp;

    const sx = x + gap * 0.5;
    const sy = y + gap * 0.5;
    const sw = Math.max(14, w - gap);
    const sh = Math.max(12, h - gap);
    const rad = Math.min(2.5, sw * 0.08, sh * 0.1);

    const pts: Array<[number, number]> = [
      [sx + rad, sy + jit(4.2)],
      [sx + sw * 0.34, sy + jit(4.2)],
      [sx + sw * 0.68, sy + jit(4.2)],
      [sx + sw - rad, sy + jit(4.2)],
      [sx + sw + jit(4.2), sy + rad],
      [sx + sw + jit(4.2), sy + sh * 0.36],
      [sx + sw + jit(4.2), sy + sh * 0.68],
      [sx + sw - rad, sy + sh - rad + jit(2.4)],
      [sx + sw * 0.72, sy + sh + jit(4.2)],
      [sx + sw * 0.48, sy + sh + jit(4.2)],
      [sx + sw * 0.22, sy + sh + jit(4.2)],
      [sx + rad, sy + sh + jit(4.2)],
      [sx + jit(4.2), sy + sh - rad],
      [sx + jit(4.2), sy + sh * 0.66],
      [sx + jit(4.2), sy + sh * 0.34],
      [sx + jit(4.2), sy + rad],
    ];

    const traceRoughStone = (c: CanvasRenderingContext2D): void => {
      c.beginPath();
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        c.lineTo(pts[i][0], pts[i][1]);
      }
      c.closePath();
    };

    // 主体风化暖米灰褐大石面与上受光下背阴微渐变
    traceRoughStone(ctx);
    ctx.fillStyle = baseHex;
    ctx.fill();

    ctx.save();
    traceRoughStone(ctx);
    ctx.clip();

    const grad = ctx.createLinearGradient(sx, sy, sx + sw * 0.2, sy + sh);
    grad.addColorStop(0, 'rgba(255, 250, 236, 0.22)');
    grad.addColorStop(0.55, 'rgba(255, 250, 236, 0.0)');
    grad.addColorStop(1, 'rgba(58, 46, 32, 0.20)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx - 6, sy - 6, sw + 12, sh + 12);

    // 18~28 个细密深浅不一的风化小坑点与粗凿短刻痕
    const pits = 18 + Math.floor(lrand() * 11);
    const pitSpecs: Array<{ px: number; py: number; prx: number; pry: number; rot: number; dark: boolean }> = [];
    for (let p = 0; p < pits; p++) {
      const px = sx + 5 + lrand() * Math.max(4, sw - 10);
      const py = sy + 5 + lrand() * Math.max(4, sh - 10);
      const prx = 0.8 + lrand() * 2.2;
      const pry = 0.65 + lrand() * 1.65;
      const rot = lrand() * Math.PI;
      const dark = lrand() > 0.26;
      pitSpecs.push({ px, py, prx, pry, rot, dark });
      ctx.fillStyle = dark ? 'rgba(72, 58, 40, 0.34)' : 'rgba(255, 248, 232, 0.28)';
      ctx.beginPath();
      ctx.ellipse(px, py, prx, pry, rot, 0, Math.PI * 2);
      ctx.fill();
      if (p % 5 === 0) {
        ctx.strokeStyle = 'rgba(68, 56, 38, 0.24)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(px - prx * 1.6, py + (lrand() - 0.5) * 3);
        ctx.lineTo(px + prx * 1.8, py + (lrand() - 0.5) * 3);
        ctx.stroke();
      }
    }

    // 成片星点状浅灰白地衣小花斑（4~6 个重叠小圆）
    const lichenSpecs: Array<{ lx: number; ly: number; lr: number }[]> = [];
    if (lrand() < 0.42) {
      const clusters = 1 + (lrand() < 0.45 ? 1 : 0);
      for (let c = 0; c < clusters; c++) {
        const cx = sx + 14 + lrand() * Math.max(6, sw - 28);
        const cy = sy + 10 + lrand() * Math.max(6, sh - 20);
        const dots = 4 + Math.floor(lrand() * 3);
        const clusterDots: Array<{ lx: number; ly: number; lr: number }> = [];
        ctx.fillStyle = 'rgba(236, 236, 228, 0.72)';
        ctx.beginPath();
        for (let d = 0; d < dots; d++) {
          const lx = cx + (lrand() - 0.5) * 11;
          const ly = cy + (lrand() - 0.5) * 8;
          const lr = 1.6 + lrand() * 2.5;
          clusterDots.push({ lx, ly, lr });
          ctx.moveTo(lx + lr, ly);
          ctx.arc(lx, ly, lr, 0, Math.PI * 2);
        }
        ctx.fill();
        lichenSpecs.push(clusterDots);
      }
    }

    // 粗凿受光上棱与阴影底棱
    ctx.strokeStyle = 'rgba(255, 250, 236, 0.30)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx + 3, sy + sh - 5);
    ctx.lineTo(sx + 3, sy + 3);
    ctx.lineTo(sx + sw - 5, sy + 3);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(42, 34, 22, 0.42)';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(sx + sw - 2, sy + 5);
    ctx.lineTo(sx + sw - 2, sy + sh - 2);
    ctx.lineTo(sx + 5, sy + sh - 2);
    ctx.stroke();

    ctx.restore();

    // 配套灰度凹凸图：同步石块凹凸、粗凿孔洞与地衣微凸起
    const elev = 178 + Math.floor(lrand() * 52);
    bCtx.save();
    traceRoughStone(bCtx);
    bCtx.fillStyle = `rgb(${elev},${elev},${elev})`;
    bCtx.fill();
    bCtx.clip();

    const bGrad = bCtx.createLinearGradient(sx, sy, sx + sw, sy + sh);
    bGrad.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    bGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(sx - 6, sy - 6, sw + 12, sh + 12);

    for (const pit of pitSpecs) {
      bCtx.fillStyle = pit.dark ? 'rgba(54, 54, 54, 0.56)' : 'rgba(235, 235, 235, 0.32)';
      bCtx.beginPath();
      bCtx.ellipse(pit.px, pit.py, pit.prx, pit.pry, pit.rot, 0, Math.PI * 2);
      bCtx.fill();
    }
    for (const cl of lichenSpecs) {
      bCtx.fillStyle = 'rgba(242, 242, 242, 0.35)';
      bCtx.beginPath();
      for (const dot of cl) {
        bCtx.moveTo(dot.lx + dot.lr, dot.ly);
        bCtx.arc(dot.lx, dot.ly, dot.lr, 0, Math.PI * 2);
      }
      bCtx.fill();
    }
    bCtx.restore();
  };

  let curY = 0;
  for (let r = 0; r < rowHeights.length; r++) {
    const rh = rowHeights[r];
    const targetCount = rowCounts[r];
    const widths: number[] = [];
    let sumW = 0;
    for (let c = 0; c < targetCount; c++) {
      const w = 0.55 + rand() * 0.90;
      widths.push(w);
      sumW += w;
    }
    const rowShift = ((r * 149) % 210) + 22;
    let curX = -rowShift;
    for (let c = 0; c < targetCount; c++) {
      const sw = (widths[c] / sumW) * size;
      const hex = stonePalette[Math.floor(rand() * stonePalette.length)];
      const sSeed = Math.floor(rand() * 0x7fffffff);
      // 跨越左/右接缝时镜像补齐，保证 RepeatWrapping 无接缝循环
      drawSingleStone(curX, curY, sw, rh, hex, sSeed);
      if (curX < 0) drawSingleStone(curX + size, curY, sw, rh, hex, sSeed);
      if (curX + sw > size) drawSingleStone(curX - size, curY, sw, rh, hex, sSeed);

      // 石缝细碎绘制暗橄榄绿青苔小簇
      if (rand() < 0.42) {
        const mx = ((curX + sw * (0.2 + rand() * 0.6)) % size + size) % size;
        const my = (curY + rh - 1.5) % size;
        ctx.fillStyle = rand() > 0.45 ? '#4d5c28' : '#3f4d20';
        for (let k = 0; k < 5; k++) {
          const ox = mx + (k - 2) * 2.8 + (rand() - 0.5) * 2.2;
          const oy = my + (rand() - 0.5) * 2.8;
          const mr = 1.6 + rand() * 1.9;
          ctx.beginPath();
          ctx.arc(ox, oy, mr, 0, Math.PI * 2);
          ctx.fill();
          if (oy > size - 4) {
            ctx.beginPath();
            ctx.arc(ox, oy - size, mr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      curX += sw;
    }
    curY += rh;
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, bumpMap };
}

/**
 * 为方形石洞四块整石框、压顶石及院门石阶生成「完全无砖格线」的整块粗凿浅暖米石灰岩贴图与凹凸贴图。
 */
function createFinaleStoneSlabTextures(): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;

  let seed = 0x73c91a45;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  ctx.fillStyle = '#dfd2b7';
  ctx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#b8b8b8';
  bCtx.fillRect(0, 0, w, h);

  // 大尺度风化明暗斑与岩层纹理过渡
  for (let i = 0; i < 24; i++) {
    const px = rand() * w;
    const py = rand() * h;
    const rx = 28 + rand() * 72;
    const ry = 14 + rand() * 34;
    const light = rand() > 0.48;
    for (const ox of [-w, 0, w]) {
      const grad = ctx.createRadialGradient(px + ox, py, 2, px + ox, py, rx);
      grad.addColorStop(0, light ? 'rgba(246, 239, 222, 0.24)' : 'rgba(138, 120, 94, 0.22)');
      grad.addColorStop(1, 'rgba(223, 210, 183, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px + ox, py, rx, ry, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
      ctx.fill();

      bCtx.fillStyle = light ? 'rgba(218, 218, 218, 0.16)' : 'rgba(128, 128, 128, 0.16)';
      bCtx.beginPath();
      bCtx.ellipse(px + ox, py, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // 2~3 条自然石材微裂纹
  const crackCount = 3;
  for (let c = 0; c < crackCount; c++) {
    let cx = 42 + rand() * (w - 84);
    let cy = 24 + rand() * (h - 48);
    const pts: Array<[number, number]> = [[cx, cy]];
    const segs = 6 + Math.floor(rand() * 5);
    const dir = c % 2 === 0 ? 1 : -1;
    for (let s = 0; s < segs; s++) {
      cx += (14 + rand() * 20) * dir;
      cy += (rand() - 0.5) * 18;
      pts.push([cx, cy]);
    }
    ctx.strokeStyle = 'rgba(72, 60, 44, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0], pts[s][1]);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 248, 232, 0.24)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1] + 1.4);
    for (let s = 1; s < pts.length; s++) ctx.lineTo(pts[s][0], pts[s][1] + 1.4);
    ctx.stroke();

    bCtx.strokeStyle = 'rgba(42, 42, 42, 0.65)';
    bCtx.lineWidth = 2.1;
    bCtx.beginPath();
    bCtx.moveTo(pts[0][0], pts[0][1]);
    for (let s = 1; s < pts.length; s++) bCtx.lineTo(pts[s][0], pts[s][1]);
    bCtx.stroke();
  }

  // 细密粗凿蜂窝坑洞（仿首帧石门楣、门柱的风化孔蚀）
  for (let p = 0; p < 165; p++) {
    const px = rand() * w;
    const py = rand() * h;
    const prx = 0.9 + rand() * 3.1;
    const pry = 0.7 + rand() * 2.2;
    const rot = rand() * Math.PI;
    const isDeep = rand() > 0.34;
    ctx.fillStyle = isDeep ? 'rgba(76, 62, 44, 0.34)' : 'rgba(252, 246, 230, 0.30)';
    ctx.beginPath();
    ctx.ellipse(px, py, prx, pry, rot, 0, Math.PI * 2);
    ctx.fill();

    bCtx.fillStyle = isDeep ? 'rgba(66, 66, 66, 0.56)' : 'rgba(232, 232, 232, 0.32)';
    bCtx.beginPath();
    bCtx.ellipse(px, py, prx, pry, rot, 0, Math.PI * 2);
    bCtx.fill();
  }

  // 少量淡灰白地衣小花斑
  for (let c = 0; c < 4; c++) {
    const lx = 24 + rand() * (w - 48);
    const ly = 20 + rand() * (h - 40);
    ctx.fillStyle = 'rgba(236, 236, 228, 0.64)';
    ctx.beginPath();
    for (let d = 0; d < 5; d++) {
      const dx = lx + (rand() - 0.5) * 14;
      const dy = ly + (rand() - 0.5) * 10;
      const dr = 1.6 + rand() * 2.4;
      ctx.moveTo(dx + dr, dy);
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, bumpMap };
}

/** 按世界坐标 (cx, cy, cz) 与法线方向连续投影 BufferGeometry 的 UV，彻底消除一体/拼接墙面的砖缝错位 */
function setBoxWorldUv(
  geom: THREE.BufferGeometry,
  cx: number,
  cy: number,
  cz: number,
  tileMeters = 3.1,
): THREE.BufferGeometry {
  const pos = geom.getAttribute('position');
  const norm = geom.getAttribute('normal');
  const uv = geom.getAttribute('uv');
  if (!pos || !norm || !uv) return geom;
  for (let i = 0; i < pos.count; i++) {
    const wx = cx + pos.getX(i);
    const wy = cy + pos.getY(i);
    const wz = cz + pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const nz = Math.abs(norm.getZ(i));
    if (nz > 0.5) {
      uv.setXY(i, wx / tileMeters, wy / tileMeters);
    } else if (nx > 0.5) {
      uv.setXY(i, wz / tileMeters, wy / tileMeters);
    } else {
      uv.setXY(i, wx / tileMeters, wz / tileMeters);
    }
  }
  uv.needsUpdate = true;
  return geom;
}

/** 按 BoxGeometry 各面实际物理尺寸平铺 UV，防止整石板材质在不同宽高零件上被拉伸 */
function setBoxUvScale(
  geom: THREE.BoxGeometry,
  w: number,
  h: number,
  d: number,
  tileMeters = 2.4,
): THREE.BoxGeometry {
  const uv = geom.getAttribute('uv');
  if (!uv) return geom;
  const faceDims: Array<[number, number]> = [
    [d, h], // +X
    [d, h], // -X
    [w, d], // +Y
    [w, d], // -Y
    [w, h], // +Z
    [w, h], // -Z
  ];
  for (let face = 0; face < 6; face++) {
    const [fw, fh] = faceDims[face];
    const su = Math.max(0.18, fw / tileMeters);
    const sv = Math.max(0.12, fh / tileMeters);
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  return geom;
}

/**
 * 第 10 关终章「暖米粗砌老石墙 + 四块粗凿石板方形石洞」：
 * 1:1 复刻彩蛋视频 ending-family.mp4 首帧石墙石洞视觉特征——
 * 连续无接缝的暖米灰褐大块乱石墙、四块无砖缝粗凿整石板围合的漆黑方形暗洞、贴地枯叶野草青苔，以及右侧风化浅灰绿旧木院门。
 */
export function createFinaleCatDoorModel(mats: MaterialLibrary, geo: GeometryTracker): FinaleCatDoorRig {
  const root = new THREE.Group();
  root.visible = false;

  const wallW = WORLD_METRICS.WALL_CENTER_X * 2 + 2.4;
  const wallH = 4.65;
  const wallDepth = 1.08;
  const doorHalfW = 0.72;
  const sillH = 0.11;
  const doorH = 1.28;
  const lintelBottomY = sillH + doorH;

  const { colorMap: stoneColorTex, bumpMap: stoneBumpTex } = createFinaleStoneWallTextures();
  const { colorMap: slabColorTex, bumpMap: slabBumpTex } = createFinaleStoneSlabTextures();
  const stoneWallMat = new THREE.MeshStandardMaterial({
    map: stoneColorTex,
    bumpMap: stoneBumpTex,
    bumpScale: 0.18,
    roughness: 0.94,
    metalness: 0,
  });
  const stoneSlabMat = new THREE.MeshStandardMaterial({
    map: slabColorTex,
    bumpMap: slabBumpTex,
    bumpScale: 0.18,
    roughness: 0.93,
    metalness: 0,
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide });
  const innerLinerMat = new THREE.MeshBasicMaterial({ color: '#fffdf4', side: THREE.DoubleSide });
  const backdropMat = new THREE.MeshBasicMaterial({ color: '#1b1611' });
  const mossMat = new THREE.MeshStandardMaterial({ color: '#4d5c28', roughness: 0.95, metalness: 0 });
  const leafMatA = new THREE.MeshStandardMaterial({ color: '#a87444', roughness: 0.9, metalness: 0 });
  const leafMatB = new THREE.MeshStandardMaterial({ color: '#8a582e', roughness: 0.92, metalness: 0 });

  // 1. 一体化粗砌老石墙主体（Single Shape + ExtrudeGeometry 挖出方形洞口，彻底消灭正面上方 1px 拼接竖缝）
  const wallShape = new THREE.Shape();
  wallShape.moveTo(-wallW * 0.5, 0);
  wallShape.lineTo(-doorHalfW, 0);
  wallShape.lineTo(-doorHalfW, lintelBottomY);
  wallShape.lineTo(doorHalfW, lintelBottomY);
  wallShape.lineTo(doorHalfW, 0);
  wallShape.lineTo(wallW * 0.5, 0);
  wallShape.lineTo(wallW * 0.5, wallH);
  wallShape.lineTo(-wallW * 0.5, wallH);
  wallShape.closePath();

  const wallGeo = geo.track(
    new THREE.ExtrudeGeometry(wallShape, { depth: wallDepth, bevelEnabled: false }),
  );
  wallGeo.translate(0, 0, -wallDepth * 0.5);
  setBoxWorldUv(wallGeo, 0, 0, 0, 3.1);
  const wallMesh = new THREE.Mesh(wallGeo, stoneWallMat);
  wallMesh.castShadow = true;
  wallMesh.receiveShadow = true;
  root.add(wallMesh);

  // 2. 墙顶错落厚石压顶条（采用整石板材质，无现代青瓦）
  const capCount = 9;
  const capStep = (wallW * 0.98) / capCount;
  for (let i = 0; i < capCount; i++) {
    const cw = capStep * (0.94 + ((i * 7) % 3) * 0.03);
    const ch = 0.22 + ((i * 5) % 4) * 0.022;
    const cd = wallDepth + 0.14;
    const capGeo = geo.track(setBoxUvScale(new THREE.BoxGeometry(cw, ch, cd), cw, ch, cd, 2.4));
    const cap = new THREE.Mesh(capGeo, stoneSlabMat);
    cap.position.set(
      -wallW * 0.49 + capStep * (i + 0.5),
      wallH + ch * 0.44,
      ((i % 3) - 1) * 0.018,
    );
    cap.castShadow = true;
    cap.receiveShadow = true;
    root.add(cap);
  }

  // 3. 方形石洞四块厚重粗凿整石框（stoneSlabMat 无砖格）：顶部横石门楣 + 左右竖石门柱 + 底部平石门槛
  const lintelW = 2.28;
  const lintelH = 0.42;
  const lintelD = 0.46;
  const lintelGeo = geo.track(
    setBoxUvScale(new THREE.BoxGeometry(lintelW, lintelH, lintelD), lintelW, lintelH, lintelD, 2.4),
  );
  const lintel = new THREE.Mesh(lintelGeo, stoneSlabMat);
  lintel.position.set(0, lintelBottomY + 0.19, wallDepth * 0.5 - 0.04);
  lintel.rotation.z = -0.008;
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  root.add(lintel);

  const jambW = 0.40;
  const jambH = doorH + 0.06;
  const jambD = 0.44;
  for (const s of [-1, 1] as const) {
    const jambGeo = geo.track(
      setBoxUvScale(new THREE.BoxGeometry(jambW, jambH, jambD), jambW, jambH, jambD, 2.4),
    );
    const jamb = new THREE.Mesh(jambGeo, stoneSlabMat);
    jamb.position.set(s * (doorHalfW + 0.19), sillH + doorH * 0.5, wallDepth * 0.5 - 0.05);
    jamb.rotation.z = s * 0.01;
    jamb.castShadow = true;
    jamb.receiveShadow = true;
    root.add(jamb);
  }

  const sillW = 1.94;
  const sillBoxH = 0.13;
  const sillD = 0.56;
  const sillGeo = geo.track(
    setBoxUvScale(new THREE.BoxGeometry(sillW, sillBoxH, sillD), sillW, sillBoxH, sillD, 2.4),
  );
  const sill = new THREE.Mesh(sillGeo, stoneSlabMat);
  sill.position.set(0, 0.065, wallDepth * 0.5 + 0.02);
  sill.castShadow = true;
  sill.receiveShadow = true;
  root.add(sill);

  // 4. 方形石洞内部纯暖白高亮自发光通道（从石洞望进去是一片通透耀眼的暖白色亮光，猫走入后不会穿帮）
  const zFront = wallDepth * 0.5 - 0.18;
  const zBack = -1.25;
  const tunnelDepth = zFront - zBack;
  const zMid = (zFront + zBack) * 0.5;

  const glowBottom = new THREE.Mesh(
    geo.track(new THREE.BoxGeometry(doorHalfW * 2 + 0.14, 0.04, tunnelDepth)),
    innerLinerMat,
  );
  glowBottom.position.set(0, 0.115, zMid);
  root.add(glowBottom);

  const glowTop = new THREE.Mesh(
    geo.track(new THREE.BoxGeometry(doorHalfW * 2 + 0.16, 0.04, tunnelDepth)),
    innerLinerMat,
  );
  glowTop.position.set(0, lintelBottomY + 0.02, zMid);
  root.add(glowTop);

  for (const s of [-1, 1] as const) {
    const glowSide = new THREE.Mesh(
      geo.track(new THREE.BoxGeometry(0.04, doorH + 0.1, tunnelDepth)),
      innerLinerMat,
    );
    glowSide.position.set(s * (doorHalfW + 0.02), sillH + doorH * 0.5, zMid);
    root.add(glowSide);
  }

  const coreMesh = new THREE.Mesh(
    geo.track(new THREE.PlaneGeometry(doorHalfW * 2 + 0.24, doorH + 0.28)),
    coreMat,
  );
  coreMesh.position.set(0, sillH + doorH * 0.5, zBack + 0.02);
  root.add(coreMesh);

  // 5. 石洞周边贴缝细碎青苔（仅在门楣左上接缝与门柱脚底夹缝，无悬空块）、低矮野草与贴地散落枯叶
  const mossSpotGeo = geo.track(new THREE.SphereGeometry(0.11, 7, 6));
  const mossSpots: Array<[number, number, number, number]> = [
    [-0.86, lintelBottomY + 0.05, wallDepth * 0.5 + 0.13, 0.72],
    [-0.58, lintelBottomY + lintelH - 0.02, wallDepth * 0.5 + 0.12, 0.85],
    [-0.44, lintelBottomY + lintelH - 0.01, wallDepth * 0.5 + 0.13, 0.65],
    [-1.02, 0.065, wallDepth * 0.5 + 0.18, 0.82],
    [-1.16, 0.055, wallDepth * 0.5 + 0.21, 0.92],
    [-1.34, 0.052, wallDepth * 0.5 + 0.19, 0.70],
    [1.02, 0.065, wallDepth * 0.5 + 0.18, 0.78],
    [1.16, 0.055, wallDepth * 0.5 + 0.21, 0.66],
  ];
  for (const [mx, my, mz, ms] of mossSpots) {
    const m = new THREE.Mesh(mossSpotGeo, mossMat);
    m.position.set(mx, my, mz);
    m.scale.set(ms * 1.15, ms * 0.38, ms * 0.75);
    root.add(m);
  }

  const grassBladeGeo = geo.track(new THREE.ConeGeometry(0.044, 0.21, 5));
  const grassClusters: Array<[number, number, number]> = [
    [-1.26, wallDepth * 0.5 + 0.34, 0.92],
    [-1.88, wallDepth * 0.5 + 0.42, 0.84],
    [1.24, wallDepth * 0.5 + 0.36, 0.88],
    [2.16, wallDepth * 0.5 + 0.44, 0.82],
    [3.18, wallDepth * 0.5 + 0.38, 1.04],
  ];
  for (let gi = 0; gi < grassClusters.length; gi++) {
    const [gx, gz, gs] = grassClusters[gi];
    for (let b = 0; b < 5; b++) {
      const blade = new THREE.Mesh(grassBladeGeo, b % 2 === 0 ? mats.canopyMid : mats.canopyLight);
      const ang = (b / 5) * Math.PI * 2 + gi * 0.7;
      blade.position.set(gx + Math.cos(ang) * 0.065, 0.095 * gs, gz + Math.sin(ang) * 0.065);
      blade.rotation.set(Math.sin(ang) * 0.28, ang, Math.cos(ang) * 0.28);
      blade.scale.setScalar(gs);
      blade.castShadow = false;
      blade.userData.noCastShadow = true;
      root.add(blade);
    }
  }

  const leafGeo = geo.track(new THREE.CylinderGeometry(0.082, 0.082, 0.012, 6));
  const leaves: Array<[number, number, number, number]> = [
    [-1.54, wallDepth * 0.5 + 0.56, 0.4, 1.08],
    [-1.12, wallDepth * 0.5 + 0.86, 1.2, 0.90],
    [-0.96, wallDepth * 0.5 + 1.38, 2.1, 1.00],
    [-1.68, wallDepth * 0.5 + 1.15, 0.8, 0.85],
    [-2.04, wallDepth * 0.5 + 0.78, 2.6, 1.04],
    [0.98, wallDepth * 0.5 + 0.52, 0.9, 1.05],
    [1.36, wallDepth * 0.5 + 0.74, 1.7, 1.12],
    [1.18, wallDepth * 0.5 + 1.26, 2.5, 0.95],
    [1.76, wallDepth * 0.5 + 0.96, 0.3, 1.18],
    [2.08, wallDepth * 0.5 + 0.62, 1.4, 0.88],
    [2.32, wallDepth * 0.5 + 1.18, 2.9, 1.08],
    [2.72, wallDepth * 0.5 + 0.82, 0.6, 0.96],
    [1.56, wallDepth * 0.5 + 0.44, 1.9, 0.84],
    [-0.42, wallDepth * 0.5 + 0.54, 1.3, 0.82],
    [0.36, wallDepth * 0.5 + 0.76, 2.4, 0.86],
  ];
  for (let li = 0; li < leaves.length; li++) {
    const [lx, lz, lrot, lscale] = leaves[li];
    const leaf = new THREE.Mesh(leafGeo, li % 2 === 0 ? leafMatA : leafMatB);
    leaf.position.set(lx, 0.015, lz);
    leaf.rotation.set(0.06, lrot, -0.05);
    leaf.scale.set(1.3 * lscale, 1, 0.72 * lscale);
    root.add(leaf);
  }

  // 6. 洞口溢出的柔和暖白散射光晕 + 地面白色柔光光毯（让方形石洞向外散出明亮光晕并完整保留四块石板框轮廓）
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
  const glowHalo = new THREE.Mesh(geo.track(new THREE.PlaneGeometry(3.2, 2.85)), haloMat);
  glowHalo.position.set(0, sillH + doorH * 0.52, wallDepth * 0.5 + 0.18);
  glowHalo.visible = true;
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
  floorGlow.visible = true;
  root.add(floorGlow);

  // 7. 远端两侧墙角灌木过渡 + 极深处暗色遮蔽背板
  for (const s of [-1, 1] as const) {
    const bush = createBushCluster(mats, geo, s < 0 ? 11 : 14);
    bush.position.set(s * 5.45, 0, wallDepth * 0.5 + 0.58);
    enableShadows(bush, true, true);
    root.add(bush);
  }

  const backdrop = new THREE.Mesh(
    geo.track(new THREE.BoxGeometry(wallW + 6, wallH + 0.8, 0.42)),
    backdropMat,
  );
  backdrop.position.set(0, (wallH + 0.8) * 0.5, -wallDepth * 0.5 - 2.35);
  root.add(backdrop);

  return {
    root,
    glowHalo,
    floorGlow,
    haloMat,
    floorGlowMat,
    dispose: () => {
      stoneColorTex.dispose();
      stoneBumpTex.dispose();
      slabColorTex.dispose();
      slabBumpTex.dispose();
      glowTex.dispose();
      stoneWallMat.dispose();
      stoneSlabMat.dispose();
      coreMat.dispose();
      innerLinerMat.dispose();
      backdropMat.dispose();
      mossMat.dispose();
      leafMatA.dispose();
      leafMatB.dispose();
      haloMat.dispose();
      floorGlowMat.dispose();
    },
  };
}

/**
 * 围墙栏杆头蓝色高压电流系统：
 * - 单次实例化绘制整排通电侧栏杆头电晕球 + 相邻栏杆头间双层蓝白高压锯齿电弧；
 * - 精准对准街景栏杆头世界坐标 (sign * WALL_CENTER_X, WALL_TOP_Y + 0.04 + WALL_BAR_HEIGHT + 0.035, (n + 0.5) * WALL_BAR_SPACING)，零每帧分配。
 */
export class WallElectricArcSystem {
  readonly root = new THREE.Group();
  private readonly postCount = 84;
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
    const wallX = sign * (WORLD_METRICS.WALL_CENTER_X + 0.34);
    const capY = WORLD_METRICS.WALL_TOP_Y + 0.04 + WORLD_METRICS.WALL_BAR_HEIGHT + 0.035;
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
      const glowR = 0.165 * pulse * (0.9 + 0.18 * hash(n * 19 + pulseTick));
      this.pos.set(wallX, capY, z);
      this.quat.identity();

      this.scale.setScalar(glowR);
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.capGlowInst.setMatrixAt(k, this.mat4);

      this.scale.setScalar(0.088 * (0.92 + 0.12 * hash(n * 7 + pulseTick)));
      this.mat4.compose(this.pos, this.quat, this.scale);
      this.capCoreInst.setMatrixAt(k, this.mat4);
    }

    let arcSegIdx = 0;
    const jitterAmp = reducedMotion ? 0.055 : 0.135;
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

export interface CatLightningArcParams {
  active: boolean;
  catId: string;
  intensity: number;
  snakeMorph: number;
  catZ: number;
  weaveAmp: number;
  onWall: boolean;
  time: number;
  reducedMotion: boolean;
  cameraPos: THREE.Vector3;
}

interface CatLightningPalette {
  core: string;
  glow: string;
  additive: boolean;
  glowAlpha: number;
}

const CAT_LIGHTNING_PALETTES: Record<string, CatLightningPalette> = {
  yuzi: { core: '#ffffff', glow: '#ff5500', additive: true, glowAlpha: 0.74 },
  lizi: { core: '#fff7e0', glow: '#d96a14', additive: true, glowAlpha: 0.72 },
  fantuan: { core: '#110c1e', glow: '#8c52ff', additive: false, glowAlpha: 0.68 },
  yuyuan: { core: '#ffffff', glow: '#087dff', additive: true, glowAlpha: 0.76 },
  yunduo: { core: '#ffffff', glow: '#1ac8ff', additive: true, glowAlpha: 0.78 },
};

function arcHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

const CAT_ARC_VERT_SHADER = /* glsl */ `
attribute float aStrength;
varying vec2 vUv;
varying float vStrength;

void main() {
  vUv = uv;
  vStrength = aStrength;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const CAT_ARC_FRAG_SHADER = /* glsl */ `
uniform vec3 uCoreColor;
uniform vec3 uGlowColor;
uniform float uGlowAlpha;
uniform float uDark;
varying vec2 vUv;
varying float vStrength;

void main() {
  float d = abs(vUv.x - 0.5) * 2.0;
  float endFade = smoothstep(0.0, 0.075, vUv.y) * (1.0 - smoothstep(0.925, 1.0, vUv.y));
  float coreMask = exp(-pow(d / (uDark > 0.5 ? 0.22 : 0.16), uDark > 0.5 ? 2.0 : 2.2));
  float glowMask = exp(-pow(d / (uDark > 0.5 ? 0.56 : 0.52), 1.85)) * (1.0 - smoothstep(0.76, 1.0, d));

  vec3 col = mix(uGlowColor, uCoreColor, coreMask);
  float alpha = uDark > 0.5
    ? max(coreMask * 0.96, glowMask * uGlowAlpha) * vStrength * endFade
    : (coreMask * 1.15 + glowMask * uGlowAlpha) * vStrength * endFade;
  alpha = clamp(alpha, 0.0, 1.0);

  if (alpha < 0.008) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * 猫咪加速连续相机对齐电弧丝带系统（单个动态 BufferGeometry + 柔边高斯羽化 ShaderMaterial，零每帧 GC）：
 * - 连续折点共用面向相机的丝带顶点（消灭圆柱截断面与硬边荧光管），针尖白炽细芯 + 空气指数羽化外晕；
 * - 3 条 14 段主螺旋锯齿电弧 + 2 条 10 段外侧辅弧 + 至多 6 条 3 段尖梢分叉 + 上墙期间铁柱/青瓦跳弧；
 * - 黑雷采用深紫核心 NormalBlending 保证强日照地面极高辨识度，完整适配护眼减闪烁模式。
 */
export interface HumanoidShadowProxySlot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scaleXZ: number;
  scaleY: number;
}

/**
 * 集中实例化人形阴影代理池（1 个约 64 面的轻量合并椭球轮廓，单个 InstancedMesh 覆盖全部视距内高面 GLB 商贩与追兵）：
 * - Main Pass 仅设 colorWrite = false、depthWrite = false（极低着色代价，几乎隐形无遮挡）；
 * - Shadow Pass 投射完整贴地人形斜影，彻底消除 7~12 只高面 SkinnedMesh 在阴影通道重复光栅化 6.7 万个蒙皮三角面。
 */
export class CharacterShadowProxyPool {
  readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly capacity: number;
  private readonly lastSlotData: Float32Array;
  private prevActive = 0;
  private overflowWarned = false;

  constructor(capacity = 32) {
    this.capacity = Math.max(1, capacity);
    this.lastSlotData = new Float32Array(this.capacity * 6);
    const torso = softVolume(0.76, 0.94, 0.56, 0.85, 6);
    torso.translate(0, 0.98, 0);
    const legs = softVolume(0.56, 0.62, 0.44, 0.82, 6);
    legs.translate(0, 0.31, 0);
    const head = softVolume(0.66, 0.60, 0.62, 0.85, 6);
    head.translate(0, 1.66, 0);
    const merged = mergeGeometries([torso, legs, head], false);
    torso.dispose();
    legs.dispose();
    head.dispose();
    this.geometry = merged ?? new THREE.BoxGeometry(0.72, 1.85, 0.55).translate(0, 0.925, 0);
    this.material = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      transparent: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    this.mesh.name = 'char-shadow-proxy-pool';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < this.capacity; i++) {
      this.mesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  updateFromSlots(slots: readonly HumanoidShadowProxySlot[], count: number): void {
    if (count > this.capacity && !this.overflowWarned) {
      this.overflowWarned = true;
      console.warn(`[CharacterShadowProxyPool] 角色阴影代理数(${count})超出池上限(${this.capacity})，超额阴影已裁剪`);
    }
    const active = Math.min(this.capacity, Math.max(0, count));
    if (active === 0) {
      if (this.mesh.visible || this.mesh.count !== 0 || this.prevActive !== 0) {
        for (let i = 0; i < this.prevActive; i++) {
          this.mesh.setMatrixAt(i, this.zeroMatrix);
        }
        this.prevActive = 0;
        this.mesh.count = 0;
        this.mesh.visible = false;
        this.mesh.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    let dirty = active !== this.prevActive;
    for (let i = 0; i < active; i++) {
      const s = slots[i];
      const base = i * 6;
      const changed =
        i >= this.prevActive ||
        Math.abs(this.lastSlotData[base] - s.x) > 1e-4 ||
        Math.abs(this.lastSlotData[base + 1] - s.y) > 1e-4 ||
        Math.abs(this.lastSlotData[base + 2] - s.z) > 1e-4 ||
        Math.abs(this.lastSlotData[base + 3] - s.yaw) > 1e-4 ||
        Math.abs(this.lastSlotData[base + 4] - s.scaleXZ) > 1e-4 ||
        Math.abs(this.lastSlotData[base + 5] - s.scaleY) > 1e-4;
      if (!changed) continue;
      dirty = true;
      this.lastSlotData[base] = s.x;
      this.lastSlotData[base + 1] = s.y;
      this.lastSlotData[base + 2] = s.z;
      this.lastSlotData[base + 3] = s.yaw;
      this.lastSlotData[base + 4] = s.scaleXZ;
      this.lastSlotData[base + 5] = s.scaleY;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.set(s.scaleXZ, s.scaleY, s.scaleXZ);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    for (let i = active; i < this.prevActive; i++) {
      this.mesh.setMatrixAt(i, this.zeroMatrix);
    }
    this.prevActive = active;
    this.mesh.count = active;
    this.mesh.visible = true;
    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export class CatLightningArcSystem {
  readonly root = new THREE.Group();
  private readonly maxVerts = 260;
  private readonly maxTris = 210;
  private readonly maxIndices = 210 * 3;
  private readonly geometry: THREE.BufferGeometry;
  private readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly strengths: Float32Array;
  private readonly indices: Uint16Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly uvAttr: THREE.BufferAttribute;
  private readonly strengthAttr: THREE.BufferAttribute;
  private readonly indexAttr: THREE.BufferAttribute;

  private readonly uCoreColor = new THREE.Color('#ffffff');
  private readonly uGlowColor = new THREE.Color('#ff5500');
  private readonly localCamPos = new THREE.Vector3(0, 5, 5);
  private readonly spine = new THREE.Vector3();
  private readonly strikeStart = new THREE.Vector3();
  private readonly strikeEnd = new THREE.Vector3();
  private readonly tangent = new THREE.Vector3();
  private readonly prevDir = new THREE.Vector3();
  private readonly nextDir = new THREE.Vector3();
  private readonly viewDir = new THREE.Vector3();
  private readonly sideVec = new THREE.Vector3();
  private readonly fallbackUp = new THREE.Vector3(0, 1, 0);
  private readonly fallbackRight = new THREE.Vector3(1, 0, 0);
  private readonly chainPts: THREE.Vector3[] = Array.from({ length: 16 }, () => new THREE.Vector3());
  private readonly branchPts: THREE.Vector3[] = Array.from({ length: 4 }, () => new THREE.Vector3());

  private vertCursor = 0;
  private indexCursor = 0;

  constructor() {
    this.root.visible = false;

    this.positions = new Float32Array(this.maxVerts * 3);
    this.uvs = new Float32Array(this.maxVerts * 2);
    this.strengths = new Float32Array(this.maxVerts);
    this.indices = new Uint16Array(this.maxIndices);

    this.posAttr = new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage);
    this.uvAttr = new THREE.BufferAttribute(this.uvs, 2).setUsage(THREE.DynamicDrawUsage);
    this.strengthAttr = new THREE.BufferAttribute(this.strengths, 1).setUsage(THREE.DynamicDrawUsage);
    this.indexAttr = new THREE.BufferAttribute(this.indices, 1).setUsage(THREE.DynamicDrawUsage);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('uv', this.uvAttr);
    this.geometry.setAttribute('aStrength', this.strengthAttr);
    this.geometry.setIndex(this.indexAttr);
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.ShaderMaterial({
      vertexShader: CAT_ARC_VERT_SHADER,
      fragmentShader: CAT_ARC_FRAG_SHADER,
      uniforms: {
        uCoreColor: { value: this.uCoreColor },
        uGlowColor: { value: this.uGlowColor },
        uGlowAlpha: { value: 0.74 },
        uDark: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 8;
    this.root.add(this.mesh);
  }

  private sampleSpinePoint(z: number, m: number, catZ: number, weaveAmp: number, out: THREE.Vector3): void {
    const sx = m > 0.01 ? snakeWeaveX(catZ + z, weaveAmp) * m : 0;
    const neckLift = (1 - THREE.MathUtils.smoothstep(z, -0.85, 0.25)) * 0.085 * m;
    const sy = THREE.MathUtils.lerp(0.46, 0.38, m) + neckLift;
    out.set(sx, sy, z);
  }

  private emitRibbonChain(
    pts: THREE.Vector3[],
    count: number,
    halfWidthStart: number,
    halfWidthMid: number,
    halfWidthEnd: number,
    strength: number,
  ): void {
    if (count < 2) return;
    const neededVerts = count * 2;
    const neededIndices = (count - 1) * 6;
    if (this.vertCursor + neededVerts > this.maxVerts || this.indexCursor + neededIndices > this.maxIndices) {
      return;
    }

    const baseVert = this.vertCursor;
    for (let i = 0; i < count; i++) {
      const p = pts[i];
      const v = i / (count - 1);

      if (i === 0) {
        this.tangent.subVectors(pts[1], p);
      } else if (i === count - 1) {
        this.tangent.subVectors(p, pts[count - 2]);
      } else {
        this.prevDir.subVectors(p, pts[i - 1]);
        this.nextDir.subVectors(pts[i + 1], p);
        if (this.prevDir.lengthSq() > 1e-8) this.prevDir.normalize();
        if (this.nextDir.lengthSq() > 1e-8) this.nextDir.normalize();
        this.tangent.addVectors(this.prevDir, this.nextDir);
        if (this.tangent.lengthSq() < 1e-6) {
          this.tangent.subVectors(pts[i + 1], pts[i - 1]);
        }
      }
      if (this.tangent.lengthSq() < 1e-8) {
        this.tangent.set(0, 0, 1);
      } else {
        this.tangent.normalize();
      }

      this.viewDir.subVectors(this.localCamPos, p);
      if (this.viewDir.lengthSq() < 1e-8) {
        this.viewDir.set(0, 1, 1);
      }
      this.viewDir.normalize();

      this.sideVec.crossVectors(this.tangent, this.viewDir);
      if (this.sideVec.lengthSq() < 1e-6) {
        this.sideVec.crossVectors(this.tangent, this.fallbackUp);
        if (this.sideVec.lengthSq() < 1e-6) {
          this.sideVec.crossVectors(this.tangent, this.fallbackRight);
        }
      }
      this.sideVec.normalize();

      const hw =
        v <= 0.5
          ? THREE.MathUtils.lerp(halfWidthStart, halfWidthMid, v * 2)
          : THREE.MathUtils.lerp(halfWidthMid, halfWidthEnd, (v - 0.5) * 2);

      const leftIdx = this.vertCursor;
      const rightIdx = this.vertCursor + 1;

      const lx = p.x - this.sideVec.x * hw;
      const ly = p.y - this.sideVec.y * hw;
      const lz = p.z - this.sideVec.z * hw;
      const rx = p.x + this.sideVec.x * hw;
      const ry = p.y + this.sideVec.y * hw;
      const rz = p.z + this.sideVec.z * hw;

      const lp3 = leftIdx * 3;
      this.positions[lp3] = lx;
      this.positions[lp3 + 1] = ly;
      this.positions[lp3 + 2] = lz;
      const rp3 = rightIdx * 3;
      this.positions[rp3] = rx;
      this.positions[rp3 + 1] = ry;
      this.positions[rp3 + 2] = rz;

      const lp2 = leftIdx * 2;
      this.uvs[lp2] = 0;
      this.uvs[lp2 + 1] = v;
      const rp2 = rightIdx * 2;
      this.uvs[rp2] = 1;
      this.uvs[rp2 + 1] = v;

      this.strengths[leftIdx] = strength;
      this.strengths[rightIdx] = strength;

      this.vertCursor += 2;

      if (i > 0) {
        const v0 = baseVert + (i - 1) * 2;
        const v1 = v0 + 1;
        const v2 = baseVert + i * 2;
        const v3 = v2 + 1;
        this.indices[this.indexCursor++] = v0;
        this.indices[this.indexCursor++] = v1;
        this.indices[this.indexCursor++] = v2;
        this.indices[this.indexCursor++] = v1;
        this.indices[this.indexCursor++] = v3;
        this.indices[this.indexCursor++] = v2;
      }
    }
  }

  update(p: CatLightningArcParams): void {
    if (!p.active || p.intensity <= 0.02) {
      this.root.visible = false;
      this.geometry.setDrawRange(0, 0);
      return;
    }
    this.root.visible = true;
    this.root.updateWorldMatrix(true, false);
    this.localCamPos.copy(p.cameraPos);
    this.root.worldToLocal(this.localCamPos);

    const lt = Math.max(0, Math.min(1, p.intensity));
    const m = Math.max(0, Math.min(1, p.snakeMorph));
    const pal = CAT_LIGHTNING_PALETTES[p.catId] ?? CAT_LIGHTNING_PALETTES.yuzi;
    const blending = pal.additive ? THREE.AdditiveBlending : THREE.NormalBlending;

    this.uCoreColor.set(pal.core);
    this.uGlowColor.set(pal.glow);
    const breath = p.reducedMotion ? 0.04 : 0.12 * Math.abs(Math.cos(p.time * 24));
    this.material.uniforms.uGlowAlpha.value = Math.min(0.92, pal.glowAlpha + breath);
    this.material.uniforms.uDark.value = pal.additive ? 0.0 : 1.0;
    if (this.material.blending !== blending) {
      this.material.blending = blending;
      this.material.needsUpdate = true;
    }

    const pulseTick = p.reducedMotion ? Math.floor(p.time * 5) : Math.floor(p.time * 24);
    const zStart = THREE.MathUtils.lerp(-0.54, -0.74, m);
    const zEnd = THREE.MathUtils.lerp(0.82, 1.92 + lt * 0.65, m);
    const jitterAmp = (p.reducedMotion ? 0.055 : 0.13) * (0.75 + lt * 0.48);

    this.vertCursor = 0;
    this.indexCursor = 0;

    // 1. 贴身螺旋锯齿主电弧（至多 3 条 × 14 段）与空气尖梢分叉枝（至多 6 条 × 3 段）
    const mainCount = lt > 0.72 ? 3 : lt > 0.42 ? 2 : 1;
    const mainSegs = 14;
    const branchMax = lt > 0.74 ? 6 : lt > 0.52 ? 4 : 0;
    let branchCount = 0;

    for (let arc = 0; arc < mainCount; arc++) {
      const baseAngle = arc * ((Math.PI * 2) / 3) + p.time * (p.reducedMotion ? 0.9 : 3.2);
      for (let i = 0; i <= mainSegs; i++) {
        const u = i / mainSegs;
        const z = THREE.MathUtils.lerp(zStart, zEnd, u);
        this.sampleSpinePoint(z, m, p.catZ, p.weaveAmp, this.spine);

        const wrapR = (0.20 + 0.08 * Math.sin(u * Math.PI)) * THREE.MathUtils.lerp(1.22, 1, m);
        const theta = baseAngle + u * Math.PI * 2.35;
        const env = Math.sin(u * Math.PI);
        const macroSeed = arc * 97 + Math.floor(i / 2) * 19 + pulseTick * 31;
        const microSeed = arc * 131 + i * 29 + pulseTick * 47;
        const jx =
          (arcHash(macroSeed) * 0.62 + arcHash(microSeed) * 0.45) * jitterAmp * (0.22 + 0.78 * env);
        const jy =
          (arcHash(macroSeed + 7) * 0.62 + arcHash(microSeed + 11) * 0.45) * jitterAmp * (0.22 + 0.78 * env);
        this.chainPts[i].set(
          this.spine.x + Math.cos(theta) * wrapR + jx,
          Math.max(0.08, this.spine.y + 0.06 + Math.sin(theta) * wrapR * 0.78 + jy),
          z + arcHash(microSeed + 3) * 0.035 * env,
        );
      }

      const mainStrength = Math.min(1.0, 0.85 + lt * 0.15);
      this.emitRibbonChain(this.chainPts, mainSegs + 1, 0.022, 0.044, 0.016, mainStrength);

      for (let i = 3; i <= mainSegs - 3; i += 2) {
        if (branchCount >= branchMax) break;
        const bSeed = arc * 211 + i * 43 + pulseTick * 19;
        if (arcHash(bSeed) <= -0.1) continue;
        branchCount++;

        const p0 = this.chainPts[i];
        this.sampleSpinePoint(p0.z, m, p.catZ, p.weaveAmp, this.spine);
        const signX = Math.sign(p0.x - this.spine.x) || (arcHash(bSeed + 1) >= 0 ? 1 : -1);
        const outX = signX * (0.16 + Math.abs(arcHash(bSeed + 2)) * 0.18);
        const outY = 0.08 + Math.abs(arcHash(bSeed + 3)) * 0.17;
        const outZ = 0.16 + Math.abs(arcHash(bSeed + 4)) * 0.15;

        this.branchPts[0].copy(p0);
        this.branchPts[1].set(
          p0.x + outX * 0.34 + arcHash(bSeed + 5) * 0.055,
          Math.max(0.06, p0.y + outY * 0.38 + arcHash(bSeed + 6) * 0.045),
          p0.z + outZ * 0.33,
        );
        this.branchPts[2].set(
          p0.x + outX * 0.68 + arcHash(bSeed + 7) * 0.06,
          Math.max(0.06, p0.y + outY * 0.72 + arcHash(bSeed + 8) * 0.05),
          p0.z + outZ * 0.68,
        );
        this.branchPts[3].set(
          p0.x + outX,
          Math.max(0.05, p0.y + outY),
          p0.z + outZ,
        );
        this.emitRibbonChain(this.branchPts, 4, 0.022, 0.014, 0.005, 0.88);
      }
    }

    // 2. 2 条纤细外层高速拖曳辅弧（至多 2 条 × 10 段）
    if (lt > 0.38) {
      const subCount = lt > 0.66 ? 2 : 1;
      const subSegs = 10;
      for (let sub = 0; sub < subCount; sub++) {
        const subAngle = (sub === 0 ? 0.65 : -2.25) - p.time * (p.reducedMotion ? 0.7 : 2.6);
        for (let i = 0; i <= subSegs; i++) {
          const u = i / subSegs;
          const z = THREE.MathUtils.lerp(zStart + 0.12, zEnd + 0.36, u);
          this.sampleSpinePoint(z, m, p.catZ, p.weaveAmp, this.spine);
          const wrapR = (0.27 + 0.10 * u) * THREE.MathUtils.lerp(1.2, 1, m);
          const theta = subAngle + u * 2.8;
          const seed = (sub + 5) * 113 + i * 23 + pulseTick * 29;
          const env = Math.sin(u * Math.PI);
          this.chainPts[i].set(
            this.spine.x + Math.cos(theta) * wrapR + arcHash(seed) * jitterAmp * (0.4 + 0.75 * env),
            Math.max(
              0.08,
              this.spine.y + 0.08 + Math.sin(theta) * wrapR * 0.72 + arcHash(seed + 9) * jitterAmp * (0.35 + 0.7 * env),
            ),
            z + arcHash(seed + 13) * 0.03 * env,
          );
        }
        this.emitRibbonChain(this.chainPts, subSegs + 1, 0.014, 0.028, 0.01, 0.82);
      }
    }

    // 3. 上墙期间劈向防盗网最近铁柱与身侧青瓦的短促跳弧（至多 2 条 × 6 段）
    if (p.onWall && lt > 0.34) {
      const spacing = WORLD_METRICS.WALL_BAR_SPACING;
      const halfSpan = spacing * 0.5;
      const strikeSegs = 6;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const flashGate = p.reducedMotion || (pulseTick + sIdx * 2) % 3 !== 2;
        if (!flashGate) continue;
        const barLocalZ = Math.round((p.catZ + sIdx * 0.65 - halfSpan) / spacing) * spacing + halfSpan - p.catZ;
        if (barLocalZ < -0.85 || barLocalZ > 1.55) continue;

        const srcZ = THREE.MathUtils.clamp(
          barLocalZ - 0.12 + arcHash(pulseTick + sIdx * 11) * 0.18,
          zStart + 0.1,
          zEnd - 0.1,
        );
        this.sampleSpinePoint(srcZ, m, p.catZ, p.weaveAmp, this.strikeStart);
        this.strikeStart.y += 0.08;
        if (sIdx === 0) {
          const barTopLocalY = 0.04 + WORLD_METRICS.WALL_BAR_HEIGHT + 0.035;
          this.strikeEnd.set(
            0,
            barTopLocalY * (0.62 + Math.abs(arcHash(pulseTick + 31)) * 0.38),
            barLocalZ,
          );
        } else {
          const sideX = (arcHash(pulseTick + 41) >= 0 ? 1 : -1) * 0.34;
          this.strikeEnd.set(this.strikeStart.x + sideX, 0.05, srcZ + 0.22);
        }

        for (let i = 0; i <= strikeSegs; i++) {
          const u = i / strikeSegs;
          this.chainPts[i].lerpVectors(this.strikeStart, this.strikeEnd, u);
          if (i > 0 && i < strikeSegs) {
            const jSeed = sIdx * 163 + i * 31 + pulseTick * 43;
            this.chainPts[i].x += arcHash(jSeed) * 0.085;
            this.chainPts[i].y += arcHash(jSeed + 4) * 0.075;
            this.chainPts[i].z += arcHash(jSeed + 8) * 0.065;
          }
        }
        this.emitRibbonChain(this.chainPts, strikeSegs + 1, 0.024, 0.032, 0.014, 0.92);
      }
    }

    this.posAttr.needsUpdate = true;
    this.uvAttr.needsUpdate = true;
    this.strengthAttr.needsUpdate = true;
    this.indexAttr.needsUpdate = true;
    this.geometry.setDrawRange(0, this.indexCursor);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
