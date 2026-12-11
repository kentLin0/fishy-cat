import * as THREE from 'three';
import { GeometryTracker, WORLD_METRICS, softVolume, type MaterialLibrary, type VendorRig } from './geometry';
import { STAGE_MECHANIC_TUNING } from './stage-mechanics';

export interface StageMechanicMaterials {
  potClay: THREE.MeshStandardMaterial;
  potSoil: THREE.MeshStandardMaterial;
  catnipLeaf: THREE.MeshStandardMaterial;
  catnipAura: THREE.MeshBasicMaterial;
  netRope: THREE.MeshStandardMaterial;
  netWeight: THREE.MeshStandardMaterial;
  netRingOuter: THREE.MeshBasicMaterial;
  netRingInner: THREE.MeshBasicMaterial;
  netRingFill: THREE.MeshBasicMaterial;
  ropeLine: THREE.MeshStandardMaterial;
  clothBlue: THREE.MeshStandardMaterial;
  clothOrange: THREE.MeshStandardMaterial;
  clothCream: THREE.MeshStandardMaterial;
  bossGold: THREE.MeshStandardMaterial;
  bossCrimson: THREE.MeshStandardMaterial;
  dispose(): void;
}

export function createStageMechanicMaterials(): StageMechanicMaterials {
  const created: THREE.Material[] = [];
  const track = <T extends THREE.Material>(m: T): T => {
    created.push(m);
    return m;
  };
  const mat = (p: THREE.MeshStandardMaterialParameters) => track(new THREE.MeshStandardMaterial(p));
  const basic = (p: THREE.MeshBasicMaterialParameters) => track(new THREE.MeshBasicMaterial(p));

  return {
    potClay: mat({ color: '#d47c4f', roughness: 0.78, metalness: 0.02 }),
    potSoil: mat({ color: '#5c4430', roughness: 0.95, metalness: 0 }),
    catnipLeaf: mat({
      color: '#4de883',
      roughness: 0.45,
      metalness: 0.05,
      emissive: '#1ea853',
      emissiveIntensity: 0.65,
    }),
    catnipAura: basic({
      color: '#5cff96',
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    netRope: mat({ color: '#d9be8b', roughness: 0.86, metalness: 0 }),
    netWeight: mat({ color: '#4c5763', roughness: 0.48, metalness: 0.35 }),
    netRingOuter: basic({
      color: '#ff4938',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    netRingInner: basic({
      color: '#ffd166',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    netRingFill: basic({
      color: '#ff4232',
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    ropeLine: mat({ color: '#efe6cf', roughness: 0.84, metalness: 0 }),
    clothBlue: mat({ color: '#79c2df', roughness: 0.86, metalness: 0 }),
    clothOrange: mat({ color: '#f29559', roughness: 0.84, metalness: 0 }),
    clothCream: mat({ color: '#fff4d8', roughness: 0.88, metalness: 0 }),
    bossGold: mat({
      color: '#ffd147',
      roughness: 0.28,
      metalness: 0.78,
      emissive: '#946200',
      emissiveIntensity: 0.28,
    }),
    bossCrimson: mat({
      color: '#d9382e',
      roughness: 0.58,
      metalness: 0.04,
      emissive: '#590d0a',
      emissiveIntensity: 0.25,
    }),
    dispose(): void {
      for (const m of created) m.dispose();
    },
  };
}

export interface CatnipPotRig {
  root: THREE.Group;
  leavesGroup: THREE.Group;
  auraRing: THREE.Mesh;
}

/** 创建暖陶土发光猫薄荷花盆（含底部高亮提示圈） */
export function createCatnipPotVisual(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): CatnipPotRig {
  const root = new THREE.Group();

  const potBody = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.42, 0.3, 0.44, 14)), mechMats.potClay);
  potBody.position.set(0, 0.22, 0);
  potBody.castShadow = true;
  potBody.receiveShadow = true;

  const potRim = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.46, 0.44, 0.1, 14)), mechMats.potClay);
  potRim.position.set(0, 0.44, 0);
  potRim.castShadow = true;

  const soil = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 12)), mechMats.potSoil);
  soil.position.set(0, 0.46, 0);
  root.add(potBody, potRim, soil);

  const leavesGroup = new THREE.Group();
  leavesGroup.position.set(0, 0.48, 0);
  const leafGeo = geo.track(softVolume(0.24, 0.42, 0.12, 0.88, 12));
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, mechMats.catnipLeaf);
    leaf.position.set(Math.cos(ang) * 0.2, 0.22, Math.sin(ang) * 0.2);
    leaf.rotation.set(Math.sin(ang) * 0.34, -ang, -Math.cos(ang) * 0.34);
    leaf.castShadow = true;
    leavesGroup.add(leaf);
  }
  const bud = new THREE.Mesh(geo.track(softVolume(0.24, 0.44, 0.24, 0.9, 12)), mechMats.catnipLeaf);
  bud.position.set(0, 0.34, 0);
  leavesGroup.add(bud);
  root.add(leavesGroup);

  const auraRing = new THREE.Mesh(geo.track(new THREE.RingGeometry(0.68, 0.9, 24)), mechMats.catnipAura);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.set(0, 0.03, 0);
  root.add(auraRing);

  return { root, leavesGroup, auraRing };
}

export interface NetCastRig {
  root: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  fillDisc: THREE.Mesh;
  netMesh: THREE.Group;
}

/** 创建描边式路面红圈预警与 3D 立体编织渔网 */
export function createNetCastVisual(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): NetCastRig {
  const root = new THREE.Group();

  const outerRing = new THREE.Mesh(geo.track(new THREE.RingGeometry(0.8, 1.02, 32)), mechMats.netRingOuter);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.03;
  outerRing.renderOrder = 3;

  const innerRing = new THREE.Mesh(geo.track(new THREE.RingGeometry(0.15, 0.32, 28)), mechMats.netRingInner);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.035;
  innerRing.renderOrder = 3;

  const fillDisc = new THREE.Mesh(geo.track(new THREE.CircleGeometry(0.92, 28)), mechMats.netRingFill);
  fillDisc.rotation.x = -Math.PI / 2;
  fillDisc.position.y = 0.025;
  fillDisc.renderOrder = 2;

  root.add(outerRing, innerRing, fillDisc);

  const netMesh = new THREE.Group();
  const strandGeo = geo.track(new THREE.CylinderGeometry(0.022, 0.022, 1.88, 6));
  const rimTorusGeo = geo.track(new THREE.TorusGeometry(0.92, 0.032, 6, 24));
  const rimTorus = new THREE.Mesh(rimTorusGeo, mechMats.netRope);
  rimTorus.rotation.x = Math.PI / 2;
  rimTorus.position.y = 0.08;
  netMesh.add(rimTorus);

  for (let i = -2; i <= 2; i++) {
    const off = i * 0.34;
    const lenFactor = Math.sqrt(Math.max(0.2, 1 - (off * off) / 0.96));
    const s1 = new THREE.Mesh(strandGeo, mechMats.netRope);
    s1.rotation.z = Math.PI / 2;
    s1.scale.set(1, lenFactor, 1);
    s1.position.set(0, 0.1 + (2 - Math.abs(i)) * 0.015, off);
    netMesh.add(s1);

    const s2 = new THREE.Mesh(strandGeo, mechMats.netRope);
    s2.rotation.x = Math.PI / 2;
    s2.scale.set(1, lenFactor, 1);
    s2.position.set(off, 0.1 + (2 - Math.abs(i)) * 0.015, 0);
    netMesh.add(s2);
  }

  const weightGeo = geo.track(softVolume(0.11, 0.09, 0.11, 0.9, 8));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const w = new THREE.Mesh(weightGeo, mechMats.netWeight);
    w.position.set(Math.cos(a) * 0.92, 0.06, Math.sin(a) * 0.92);
    netMesh.add(w);
  }
  netMesh.visible = false;
  root.add(netMesh);

  return { root, outerRing, innerRing, fillDisc, netMesh };
}

export interface ClotheslineRig {
  root: THREE.Group;
  obstacleGroup: THREE.Group;
  fishStrings: THREE.Group[];
}

/** 创建跨双侧白墙晾衣绳（带晾晒小鱼干与可选中间床单障碍） */
export function createClotheslineVisual(
  mats: MaterialLibrary,
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): ClotheslineRig {
  const root = new THREE.Group();
  const halfW = STAGE_MECHANIC_TUNING.CLOTHESLINE_HALF_W;
  const ropeY = STAGE_MECHANIC_TUNING.CLOTHESLINE_Y;
  const sag = STAGE_MECHANIC_TUNING.CLOTHESLINE_SAG;

  const poleGeo = geo.track(new THREE.CylinderGeometry(0.055, 0.07, 1.4, 8));
  for (const s of [-1, 1] as const) {
    const pole = new THREE.Mesh(poleGeo, mats.fenceWood);
    pole.position.set(s * halfW, WORLD_METRICS.WALL_TOP_Y + 0.68, 0);
    pole.castShadow = true;
    root.add(pole);
  }

  const segCount = 16;
  const segGeo = geo.track(new THREE.BoxGeometry(1, 0.042, 0.042));
  for (let i = 0; i < segCount; i++) {
    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    const x0 = THREE.MathUtils.lerp(-halfW, halfW, t0);
    const x1 = THREE.MathUtils.lerp(-halfW, halfW, t1);
    const y0 = ropeY - 4 * sag * t0 * (1 - t0);
    const y1 = ropeY - 4 * sag * t1 * (1 - t1);
    const seg = new THREE.Mesh(segGeo, mechMats.ropeLine);
    seg.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0);
    seg.scale.set(Math.hypot(x1 - x0, y1 - y0) * 1.03, 1, 1);
    seg.rotation.z = Math.atan2(y1 - y0, x1 - x0);
    root.add(seg);
  }

  // 两侧垂挂柔和印花布巾与晒干小鱼干串（远离道路中段，保留纯净走绳通道）
  const clothGeo = geo.track(new THREE.BoxGeometry(0.85, 0.72, 0.04));
  for (const [x, mat] of [
    [-4.95, mechMats.clothBlue],
    [4.95, mechMats.clothCream],
  ] as const) {
    const t = (x + halfW) / (2 * halfW);
    const anchorY = ropeY - 4 * sag * t * (1 - t);
    const sheet = new THREE.Mesh(clothGeo, mat);
    sheet.position.set(x, anchorY - 0.37, 0.02);
    sheet.rotation.x = 0.1;
    sheet.castShadow = true;
    root.add(sheet);
  }

  const fishStrings: THREE.Group[] = [];
  const dryFishGeo = geo.track(softVolume(0.14, 0.3, 0.08, 0.85, 8));
  for (const x of [-3.65, 3.65]) {
    const t = (x + halfW) / (2 * halfW);
    const anchorY = ropeY - 4 * sag * t * (1 - t);
    const fg = new THREE.Group();
    fg.position.set(x, anchorY, 0);
    for (let k = -1; k <= 1; k++) {
      const fish = new THREE.Mesh(dryFishGeo, mats.fishBlue);
      fish.position.set(k * 0.22, -0.22, 0);
      fg.add(fish);
    }
    root.add(fg);
    fishStrings.push(fg);
  }

  // 第 8 关起启用的绳上大床单障碍（处于中央 x = 0，高度醒目需 ↑ 翻越）
  const obstacleGroup = new THREE.Group();
  const centerY = ropeY - sag;
  const bar = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(0.045, 0.045, 2.25, 8)), mats.windowWood);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, centerY + 0.04, 0);
  const drape = new THREE.Mesh(geo.track(new THREE.BoxGeometry(2.05, 1.05, 0.14)), mechMats.clothOrange);
  drape.position.set(0, centerY - 0.42, 0);
  drape.castShadow = true;
  const stripe = new THREE.Mesh(geo.track(new THREE.BoxGeometry(2.06, 0.24, 0.16)), mechMats.clothCream);
  stripe.position.set(0, centerY - 0.25, 0);
  const warnRail = new THREE.Mesh(geo.track(new THREE.BoxGeometry(2.15, 0.14, 0.18)), mats.alertRed);
  warnRail.position.set(0, centerY + 0.12, 0);
  obstacleGroup.add(bar, drape, stripe, warnRail);
  obstacleGroup.visible = false;
  root.add(obstacleGroup);

  return { root, obstacleGroup, fishStrings };
}

/** 为总管 rig 装上大金链、红金围裙徽标、红头巾与霸气巨型扫帚标识 */
export function attachBossAccessories(
  rig: VendorRig,
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): void {
  const parent = rig.bones?.spine ?? rig.bodyGroup;
  const baseY = rig.bones?.spine ? 0.28 : 1.24;

  // 胸前粗大金项链 + 金鱼吊坠
  const chain = new THREE.Mesh(geo.track(new THREE.TorusGeometry(0.24, 0.036, 8, 20)), mechMats.bossGold);
  chain.rotation.x = Math.PI * 0.42;
  chain.position.set(0, baseY + 0.12, 0.18);

  const medallion = new THREE.Mesh(geo.track(softVolume(0.18, 0.2, 0.05, 0.85, 10)), mechMats.bossGold);
  medallion.position.set(0, baseY - 0.05, 0.34);

  // 红底金边霸气围裙胸徽
  const badge = new THREE.Mesh(geo.track(new THREE.BoxGeometry(0.32, 0.26, 0.05)), mechMats.bossCrimson);
  badge.position.set(0, baseY - 0.26, 0.31);

  parent.add(chain, medallion, badge);

  const headParent = rig.bones?.head ?? rig.bodyGroup;
  const headY = rig.bones?.head ? 0.24 : 1.72;
  const headband = new THREE.Mesh(geo.track(new THREE.TorusGeometry(0.26, 0.04, 8, 20)), mechMats.bossCrimson);
  headband.rotation.x = Math.PI * 0.52;
  headband.position.set(0, headY, 0.02);
  headParent.add(headband);
}

export interface FinaleBossBasinRig {
  root: THREE.Group;
  fishes: THREE.Mesh[];
}

/** 创建第 10 关终章总管扑空一头栽入的超大木鱼盆与双跳鱼 */
export function createFinaleBossBasinVisual(
  mats: MaterialLibrary,
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): FinaleBossBasinRig {
  const root = new THREE.Group();

  const tub = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(1.42, 1.14, 0.72, 20)), mats.wood);
  tub.position.set(0, 0.36, 0);
  tub.castShadow = true;
  tub.receiveShadow = true;

  const hoop = new THREE.Mesh(geo.track(new THREE.TorusGeometry(1.36, 0.045, 8, 22)), mechMats.bossGold);
  hoop.rotation.x = Math.PI / 2;
  hoop.position.set(0, 0.56, 0);

  const ice = new THREE.Mesh(geo.track(new THREE.CylinderGeometry(1.28, 1.28, 0.12, 18)), mats.iceBed);
  ice.position.set(0, 0.62, 0);
  root.add(tub, hoop, ice);

  const fishes: THREE.Mesh[] = [];
  const fishBodyGeo = geo.track(softVolume(0.28, 0.36, 0.74, 0.88, 12));
  for (const sx of [-0.52, 0.52]) {
    const fish = new THREE.Mesh(fishBodyGeo, mats.fishBlue);
    fish.position.set(sx, 0.8, 0.1);
    fish.rotation.z = sx * 0.4;
    root.add(fish);
    fishes.push(fish);
  }
  return { root, fishes };
}
