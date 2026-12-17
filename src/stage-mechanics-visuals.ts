import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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
  netTrailDot: THREE.MeshBasicMaterial;
  ropeLine: THREE.MeshStandardMaterial;
  clothBlue: THREE.MeshStandardMaterial;
  clothOrange: THREE.MeshStandardMaterial;
  clothCream: THREE.MeshStandardMaterial;
  bossGold: THREE.MeshStandardMaterial;
  bossCrimson: THREE.MeshStandardMaterial;
  bossLaneFill: THREE.MeshBasicMaterial;
  bossLaneEdge: THREE.MeshBasicMaterial;
  bossWaveCore: THREE.MeshBasicMaterial;
  bossWaveGlow: THREE.MeshBasicMaterial;
  bossWaveWall: THREE.MeshBasicMaterial;
  dispose(): void;
}

function makeMechTex(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  repeatY = 1,
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatY > 1) {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export function createStageMechanicMaterials(): StageMechanicMaterials {
  const created: THREE.Material[] = [];
  const createdTex: THREE.Texture[] = [];
  const track = <T extends THREE.Material>(m: T): T => {
    created.push(m);
    return m;
  };
  const trackTex = (t: THREE.CanvasTexture | null): THREE.CanvasTexture | undefined => {
    if (!t) return undefined;
    createdTex.push(t);
    return t;
  };
  const mat = (p: THREE.MeshStandardMaterialParameters) => track(new THREE.MeshStandardMaterial(p));
  const basic = (p: THREE.MeshBasicMaterialParameters) => track(new THREE.MeshBasicMaterial(p));

  const netTargetMap = trackTex(
    makeMechTex(128, (ctx, s) => {
      const cx = s * 0.5;
      const grad = ctx.createRadialGradient(cx, cx, 4, cx, cx, cx * 0.96);
      grad.addColorStop(0, 'rgba(255, 86, 62, 0.14)');
      grad.addColorStop(0.65, 'rgba(255, 72, 52, 0.34)');
      grad.addColorStop(0.88, 'rgba(255, 62, 46, 0.88)');
      grad.addColorStop(1, 'rgba(255, 62, 46, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      // 双重非纯色警示纹：深棕红描底 + 奶油亮黄高对比粗虚线环 + 中心十字与45°交叉靶标（色弱可瞬认）
      ctx.strokeStyle = 'rgba(62, 20, 14, 0.65)';
      ctx.lineWidth = 9;
      ctx.setLineDash([14, 9]);
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.81, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 246, 196, 0.96)';
      ctx.lineWidth = 6;
      ctx.setLineDash([14, 9]);
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.81, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = 'rgba(62, 20, 14, 0.55)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.50, 0, Math.PI * 2);
      ctx.moveTo(cx - cx * 0.44, cx - cx * 0.44);
      ctx.lineTo(cx + cx * 0.44, cx + cx * 0.44);
      ctx.moveTo(cx + cx * 0.44, cx - cx * 0.44);
      ctx.lineTo(cx - cx * 0.44, cx + cx * 0.44);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 236, 152, 0.86)';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.50, 0, Math.PI * 2);
      ctx.moveTo(cx - cx * 0.44, cx - cx * 0.44);
      ctx.lineTo(cx + cx * 0.44, cx + cx * 0.44);
      ctx.moveTo(cx + cx * 0.44, cx - cx * 0.44);
      ctx.lineTo(cx - cx * 0.44, cx + cx * 0.44);
      ctx.stroke();
    }),
  );

  const bossLaneMap = trackTex(
    makeMechTex(
      128,
      (ctx, s) => {
        const edgeGrad = ctx.createLinearGradient(0, 0, s, 0);
        edgeGrad.addColorStop(0, 'rgba(255, 206, 92, 0.94)');
        edgeGrad.addColorStop(0.12, 'rgba(220, 32, 34, 0.88)');
        edgeGrad.addColorStop(0.5, 'rgba(196, 22, 28, 0.82)');
        edgeGrad.addColorStop(0.88, 'rgba(220, 32, 34, 0.88)');
        edgeGrad.addColorStop(1, 'rgba(255, 206, 92, 0.94)');
        ctx.fillStyle = edgeGrad;
        ctx.fillRect(0, 0, s, s);
        // 两侧 45° 高对比警示斑马纹边带 + 中路亮暖白金双 V 前冲红毯指引
        ctx.fillStyle = 'rgba(72, 10, 8, 0.84)';
        for (let y = -16; y < s + 16; y += 20) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(13, y - 10);
          ctx.lineTo(13, y);
          ctx.lineTo(0, y + 10);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(s, y);
          ctx.lineTo(s - 13, y - 10);
          ctx.lineTo(s - 13, y);
          ctx.lineTo(s, y + 10);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(255, 232, 138, 0.95)';
        ctx.lineWidth = 6.5;
        for (const y of [22, 86]) {
          ctx.beginPath();
          ctx.moveTo(s * 0.24, y + 18);
          ctx.lineTo(s * 0.5, y);
          ctx.lineTo(s * 0.76, y + 18);
          ctx.stroke();
        }
      },
      5,
    ),
  );

  const waveGlowMap = trackTex(
    makeMechTex(128, (ctx, s) => {
      const cx = s * 0.5;
      const grad = ctx.createRadialGradient(cx, cx, cx * 0.48, cx, cx, cx * 0.99);
      grad.addColorStop(0, 'rgba(255, 224, 118, 0)');
      grad.addColorStop(0.45, 'rgba(255, 194, 86, 0.34)');
      grad.addColorStop(0.76, 'rgba(255, 126, 56, 0.68)');
      grad.addColorStop(0.92, 'rgba(255, 92, 46, 0.36)');
      grad.addColorStop(1, 'rgba(255, 72, 36, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      // 绘本手绘暖金涟漪环（柔边宽弧 + 错落星尘笔触，告别生硬锐角红环）
      ctx.strokeStyle = 'rgba(255, 246, 198, 0.72)';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.83, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([7, 9]);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(255, 232, 162, 0.64)';
      ctx.beginPath();
      ctx.arc(cx, cx, cx * 0.68, 0.25, Math.PI * 2 + 0.25);
      ctx.stroke();
      ctx.setLineDash([]);
    }),
  );

  const waveWallMap = trackTex(
    makeMechTex(128, (ctx, s) => {
      const grad = ctx.createLinearGradient(0, 0, 0, s);
      grad.addColorStop(0, 'rgba(255, 134, 62, 0)');
      grad.addColorStop(0.42, 'rgba(255, 118, 54, 0.32)');
      grad.addColorStop(0.82, 'rgba(255, 206, 98, 0.7)');
      grad.addColorStop(1, 'rgba(255, 245, 198, 0.9)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = 'rgba(255, 246, 198, 0.28)';
      for (let x = 6; x < s; x += 22) {
        ctx.fillRect(x, s * 0.28, 6, s * 0.72);
      }
    }),
  );

  const applyStreetWallClip = (m: THREE.MeshBasicMaterial, halfWidth = 4.15): THREE.MeshBasicMaterial => {
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vStreetWorldX;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvStreetWorldX = (modelMatrix * vec4(transformed, 1.0)).x;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vStreetWorldX;')
        .replace(
          '#include <dithering_fragment>',
          `if (abs(vStreetWorldX) > ${halfWidth.toFixed(2)}) discard;\nfloat wallEdgeGlow = smoothstep(${halfWidth.toFixed(2)}, ${(halfWidth - 1.0).toFixed(2)}, abs(vStreetWorldX));\ngl_FragColor.a *= wallEdgeGlow;\n#include <dithering_fragment>`,
        );
    };
    m.customProgramCacheKey = () => `street-wall-clip-${halfWidth.toFixed(2)}`;
    return m;
  };

  const bossWaveCore = applyStreetWallClip(
    basic({
      color: '#ff7838',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  const bossWaveGlow = applyStreetWallClip(
    basic({
      color: '#ffffff',
      map: waveGlowMap,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  const bossWaveWall = applyStreetWallClip(
    basic({
      color: '#ffffff',
      map: waveWallMap,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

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
    }),
    netRope: mat({ color: '#d9be8b', roughness: 0.86, metalness: 0 }),
    netWeight: mat({ color: '#4c5763', roughness: 0.48, metalness: 0.35 }),
    netRingOuter: basic({
      color: '#ff4938',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    netRingInner: basic({
      color: '#ffd166',
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
    netRingFill: basic({
      color: '#ffffff',
      map: netTargetMap,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    netTrailDot: basic({
      color: '#ffae38',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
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
    bossLaneFill: basic({
      color: '#ffffff',
      map: bossLaneMap,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    }),
    bossLaneEdge: basic({
      color: '#ff5638',
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    }),
    bossWaveCore,
    bossWaveGlow,
    bossWaveWall,
    dispose(): void {
      for (const m of created) m.dispose();
      for (const t of createdTex) t.dispose();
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

  const potBody = new THREE.Mesh(geo.shared('mech:catnip-pot-body', () => new THREE.CylinderGeometry(0.42, 0.3, 0.44, 14)), mechMats.potClay);
  potBody.position.set(0, 0.22, 0);
  potBody.castShadow = true;
  potBody.receiveShadow = true;

  const potRim = new THREE.Mesh(geo.shared('mech:catnip-pot-rim', () => new THREE.CylinderGeometry(0.46, 0.44, 0.1, 14)), mechMats.potClay);
  potRim.position.set(0, 0.44, 0);
  potRim.castShadow = false;
  potRim.userData.noCastShadow = true;

  const soil = new THREE.Mesh(geo.shared('mech:catnip-soil', () => new THREE.CylinderGeometry(0.4, 0.4, 0.05, 12)), mechMats.potSoil);
  soil.position.set(0, 0.46, 0);
  root.add(potBody, potRim, soil);

  const leavesGroup = new THREE.Group();
  leavesGroup.position.set(0, 0.48, 0);
  const leafGeo = geo.shared('mech:catnip-leaf', () => softVolume(0.24, 0.42, 0.12, 0.88, 12));
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const leaf = new THREE.Mesh(leafGeo, mechMats.catnipLeaf);
    leaf.position.set(Math.cos(ang) * 0.2, 0.22, Math.sin(ang) * 0.2);
    leaf.rotation.set(Math.sin(ang) * 0.34, -ang, -Math.cos(ang) * 0.34);
    leaf.castShadow = false;
    leaf.userData.noCastShadow = true;
    leavesGroup.add(leaf);
  }
  const bud = new THREE.Mesh(geo.shared('mech:catnip-bud', () => softVolume(0.24, 0.44, 0.24, 0.9, 12)), mechMats.catnipLeaf);
  bud.position.set(0, 0.34, 0);
  leavesGroup.add(bud);
  root.add(leavesGroup);

  const auraRing = new THREE.Mesh(geo.shared('mech:catnip-aura', () => new THREE.RingGeometry(0.68, 0.9, 24)), mechMats.catnipAura);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.set(0, 0.03, 0);
  root.add(auraRing);

  return { root, leavesGroup, auraRing };
}

export interface NetCastRig {
  root: THREE.Group;
  groundGroup: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  fillDisc: THREE.Mesh;
  netMesh: THREE.Group;
  flyingNet: THREE.Group;
  arcDots: THREE.Mesh[];
}

function buildNetStrandBundle(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
  rimMat: THREE.Material,
): THREE.Group {
  const bundle = new THREE.Group();
  const rimTorus = new THREE.Mesh(geo.shared('mech:net-rim-torus', () => new THREE.TorusGeometry(0.92, 0.04, 7, 24)), rimMat);
  rimTorus.rotation.x = Math.PI / 2;
  rimTorus.position.y = 0.08;
  bundle.add(rimTorus);

  // 合批 10 根交叉网绳 + 6 枚铅坠并全局跨实例复用，彻底消除场上多飞网的重复 BufferGeometry
  const mergedStrands = geo.shared('mech:net-strands-merged', () => {
    const strandProto = new THREE.CylinderGeometry(0.024, 0.024, 1.88, 6);
    const strandParts: THREE.BufferGeometry[] = [];
    const mat4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const euler = new THREE.Euler();

    for (let i = -2; i <= 2; i++) {
      const off = i * 0.34;
      const lenFactor = Math.sqrt(Math.max(0.2, 1 - (off * off) / 0.96));
      const y = 0.1 + (2 - Math.abs(i)) * 0.015;

      const p1 = strandProto.clone();
      euler.set(0, 0, Math.PI / 2);
      quat.setFromEuler(euler);
      pos.set(0, y, off);
      scl.set(1, lenFactor, 1);
      mat4.compose(pos, quat, scl);
      p1.applyMatrix4(mat4);
      strandParts.push(p1);

      const p2 = strandProto.clone();
      euler.set(Math.PI / 2, 0, 0);
      quat.setFromEuler(euler);
      pos.set(off, y, 0);
      scl.set(1, lenFactor, 1);
      mat4.compose(pos, quat, scl);
      p2.applyMatrix4(mat4);
      strandParts.push(p2);
    }
    strandProto.dispose();
    const merged = mergeGeometries(strandParts, false);
    for (const p of strandParts) p.dispose();
    return merged ?? new THREE.BufferGeometry();
  });
  bundle.add(new THREE.Mesh(mergedStrands, mechMats.netRope));

  const mergedWeights = geo.shared('mech:net-weights-merged', () => {
    const weightProto = softVolume(0.12, 0.1, 0.12, 0.9, 8);
    const weightParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const wp = weightProto.clone();
      wp.translate(Math.cos(a) * 0.92, 0.06, Math.sin(a) * 0.92);
      weightParts.push(wp);
    }
    weightProto.dispose();
    const merged = mergeGeometries(weightParts, false);
    for (const p of weightParts) p.dispose();
    return merged ?? new THREE.BufferGeometry();
  });
  bundle.add(new THREE.Mesh(mergedWeights, mechMats.netWeight));

  return bundle;
}

/** 创建描边式路面红圈预警、高空抛投飞网实体与抛物线轨迹光点 */
export function createNetCastVisual(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): NetCastRig {
  const root = new THREE.Group();
  const groundGroup = new THREE.Group();

  const outerRing = new THREE.Mesh(geo.shared('mech:net-outer-ring', () => new THREE.RingGeometry(0.84, 1.02, 36)), mechMats.netRingOuter);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.032;
  outerRing.renderOrder = 3;

  const innerRing = new THREE.Mesh(geo.shared('mech:net-inner-ring', () => new THREE.RingGeometry(0.15, 0.32, 32)), mechMats.netRingInner);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.038;
  innerRing.renderOrder = 3;

  const fillDisc = new THREE.Mesh(geo.shared('mech:net-fill-disc', () => new THREE.CircleGeometry(0.95, 32)), mechMats.netRingFill);
  fillDisc.rotation.x = -Math.PI / 2;
  fillDisc.position.y = 0.025;
  fillDisc.renderOrder = 2;

  const netMesh = buildNetStrandBundle(mechMats, geo, mechMats.netRope);
  netMesh.visible = false;
  groundGroup.add(outerRing, innerRing, fillDisc, netMesh);
  root.add(groundGroup);

  const flyingNet = buildNetStrandBundle(mechMats, geo, mechMats.netRingInner);
  const flyHalo = new THREE.Mesh(geo.shared('mech:net-fly-halo', () => new THREE.TorusGeometry(0.98, 0.055, 7, 24)), mechMats.netRingOuter);
  flyHalo.rotation.x = Math.PI / 2;
  flyHalo.position.y = 0.08;
  flyingNet.add(flyHalo);
  flyingNet.visible = false;
  root.add(flyingNet);

  const arcDotGeo = geo.shared('mech:net-arc-dot', () => new THREE.SphereGeometry(0.18, 10, 10));
  const arcDots: THREE.Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const dot = new THREE.Mesh(arcDotGeo, mechMats.netTrailDot);
    dot.visible = false;
    dot.renderOrder = 4;
    root.add(dot);
    arcDots.push(dot);
  }

  return { root, groundGroup, outerRing, innerRing, fillDisc, netMesh, flyingNet, arcDots };
}

export interface BossChargeLaneRig {
  root: THREE.Group;
  fill: THREE.Mesh;
  chevrons: THREE.Group[];
}

/** 技能 1：总管蛮牛直线冲锋红色箭头预警跑道带 */
export function createBossChargeLaneVisual(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): BossChargeLaneRig {
  const root = new THREE.Group();
  const width = 2.85;
  const len = 26;

  const fill = new THREE.Mesh(geo.shared('mech:boss-lane-fill', () => new THREE.PlaneGeometry(width, len)), mechMats.bossLaneFill);
  fill.rotation.x = -Math.PI / 2;
  fill.position.set(0, 0.04, -len * 0.5 + 3.0);
  fill.renderOrder = 3;
  root.add(fill);

  const railGeo = geo.shared('mech:boss-lane-rail', () => new THREE.PlaneGeometry(0.16, len));
  for (const sx of [-1, 1] as const) {
    const rail = new THREE.Mesh(railGeo, mechMats.bossLaneEdge);
    rail.rotation.x = -Math.PI / 2;
    rail.position.set(sx * (width * 0.5 - 0.08), 0.045, -len * 0.5 + 3.0);
    rail.renderOrder = 4;
    root.add(rail);
  }

  const wingGeo = geo.shared('mech:boss-lane-wing', () => new THREE.BoxGeometry(1.18, 0.04, 0.24));
  const chevrons: THREE.Group[] = [];
  for (let i = 0; i < 5; i++) {
    const ch = new THREE.Group();
    const lWing = new THREE.Mesh(wingGeo, mechMats.bossLaneEdge);
    lWing.position.set(-0.42, 0.06, 0.34);
    lWing.rotation.y = 0.56;
    const rWing = new THREE.Mesh(wingGeo, mechMats.bossLaneEdge);
    rWing.position.set(0.42, 0.06, 0.34);
    rWing.rotation.y = -0.56;
    ch.add(lWing, rWing);
    ch.position.set(0, 0, 1.5 - i * 5.2);
    root.add(ch);
    chevrons.push(ch);
  }

  root.visible = false;
  return { root, fill, chevrons };
}

export interface BossShockwaveRig {
  root: THREE.Group;
  torus: THREE.Mesh;
  innerRing: THREE.Mesh;
  waveWall: THREE.Mesh;
  chargeAura: THREE.Mesh;
  wallWarnLeft: THREE.Mesh;
  wallWarnRight: THREE.Mesh;
}

/** 技能 3：总管霸王跺地 3D 立体拱起冲击波墙 + 地面震波光环 + 蓄力聚能圈 + 震墙闪红警条 */
export function createBossShockwaveVisual(
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): BossShockwaveRig {
  const root = new THREE.Group();

  const torus = new THREE.Mesh(geo.shared('mech:boss-wave-torus', () => new THREE.TorusGeometry(1, 0.075, 8, 40)), mechMats.bossWaveCore);
  torus.rotation.x = Math.PI / 2;
  torus.position.y = 0.16;
  torus.renderOrder = 5;

  const innerRing = new THREE.Mesh(geo.shared('mech:boss-wave-inner', () => new THREE.RingGeometry(0.68, 1.0, 40)), mechMats.bossWaveGlow);
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.06;
  innerRing.renderOrder = 4;

  const waveWall = new THREE.Mesh(
    geo.shared('mech:boss-wave-wall', () => new THREE.CylinderGeometry(0.95, 1.04, 0.42, 32, 1, true)),
    mechMats.bossWaveWall,
  );
  waveWall.position.y = 0.22;
  waveWall.renderOrder = 6;
  waveWall.visible = false;

  const chargeAura = new THREE.Mesh(geo.shared('mech:boss-wave-aura', () => new THREE.CircleGeometry(1.45, 36)), mechMats.bossWaveGlow);
  chargeAura.rotation.x = -Math.PI / 2;
  chargeAura.position.y = 0.05;
  chargeAura.visible = false;

  const wallWarnGeo = geo.shared('mech:boss-wall-warn', () => new THREE.BoxGeometry(WORLD_METRICS.WALL_CAP_WIDTH + 0.14, 0.24, 34));
  const wallWarnLeft = new THREE.Mesh(wallWarnGeo, mechMats.bossWaveCore);
  wallWarnLeft.position.set(-WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y + 0.14, 0);
  wallWarnLeft.visible = false;
  const wallWarnRight = new THREE.Mesh(wallWarnGeo, mechMats.bossWaveCore);
  wallWarnRight.position.set(WORLD_METRICS.WALL_CENTER_X, WORLD_METRICS.WALL_TOP_Y + 0.14, 0);
  wallWarnRight.visible = false;

  root.add(torus, innerRing, waveWall, chargeAura, wallWarnLeft, wallWarnRight);
  torus.visible = false;
  innerRing.visible = false;
  return { root, torus, innerRing, waveWall, chargeAura, wallWarnLeft, wallWarnRight };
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

  const poleGeo = geo.shared('mech:clothesline-pole', () => new THREE.CylinderGeometry(0.055, 0.07, 1.4, 8));
  for (const s of [-1, 1] as const) {
    const pole = new THREE.Mesh(poleGeo, mats.fenceWood);
    pole.position.set(s * halfW, WORLD_METRICS.WALL_TOP_Y + 0.68, 0);
    pole.castShadow = true;
    root.add(pole);
  }

  const segCount = 16;
  const segGeo = geo.shared('mech:clothesline-seg', () => new THREE.BoxGeometry(1, 0.042, 0.042));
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
  const clothGeo = geo.shared('mech:clothesline-cloth', () => new THREE.BoxGeometry(0.85, 0.72, 0.04));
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
  const dryFishGeo = geo.shared('mech:clothesline-dryfish', () => softVolume(0.14, 0.3, 0.08, 0.85, 8));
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
  const bar = new THREE.Mesh(geo.shared('mech:clothesline-obs-bar', () => new THREE.CylinderGeometry(0.045, 0.045, 2.25, 8)), mats.windowWood);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, centerY + 0.04, 0);
  const drape = new THREE.Mesh(geo.shared('mech:clothesline-obs-drape', () => new THREE.BoxGeometry(2.05, 1.05, 0.14)), mechMats.clothOrange);
  drape.position.set(0, centerY - 0.42, 0);
  drape.castShadow = true;
  const stripe = new THREE.Mesh(geo.shared('mech:clothesline-obs-stripe', () => new THREE.BoxGeometry(2.06, 0.24, 0.16)), mechMats.clothCream);
  stripe.position.set(0, centerY - 0.25, 0);
  const warnRail = new THREE.Mesh(geo.shared('mech:clothesline-obs-warn', () => new THREE.BoxGeometry(2.15, 0.14, 0.18)), mats.alertRed);
  warnRail.position.set(0, centerY + 0.12, 0);
  obstacleGroup.add(bar, drape, stripe, warnRail);
  obstacleGroup.visible = false;
  root.add(obstacleGroup);

  return { root, obstacleGroup, fishStrings };
}

/** 为程序化后备总管 rig 装上金链、围裙徽标与头巾；高精度 GLB 商贩保留原生胡须与围裙细节不穿模遮脸 */
export function attachBossAccessories(
  rig: VendorRig,
  mechMats: StageMechanicMaterials,
  geo: GeometryTracker,
): void {
  if (rig.isGlbBacked) {
    return;
  }
  const parent = rig.bones?.spine ?? rig.bodyGroup;
  const baseY = rig.bones?.spine ? 0.28 : 1.24;

  // 胸前粗大金项链 + 金鱼吊坠
  const chain = new THREE.Mesh(geo.shared('mech:boss-chain', () => new THREE.TorusGeometry(0.24, 0.036, 8, 20)), mechMats.bossGold);
  chain.rotation.x = Math.PI * 0.42;
  chain.position.set(0, baseY + 0.12, 0.18);

  const medallion = new THREE.Mesh(geo.shared('mech:boss-medallion', () => softVolume(0.18, 0.2, 0.05, 0.85, 10)), mechMats.bossGold);
  medallion.position.set(0, baseY - 0.05, 0.34);

  // 红底金边霸气围裙胸徽
  const badge = new THREE.Mesh(geo.shared('mech:boss-badge', () => new THREE.BoxGeometry(0.32, 0.26, 0.05)), mechMats.bossCrimson);
  badge.position.set(0, baseY - 0.26, 0.31);

  parent.add(chain, medallion, badge);

  const headParent = rig.bones?.head ?? rig.bodyGroup;
  const headY = rig.bones?.head ? 0.24 : 1.72;
  const headband = new THREE.Mesh(geo.shared('mech:boss-headband', () => new THREE.TorusGeometry(0.26, 0.04, 8, 20)), mechMats.bossCrimson);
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

  const tub = new THREE.Mesh(geo.shared('mech:finale-basin-tub', () => new THREE.CylinderGeometry(1.42, 1.14, 0.72, 20)), mats.wood);
  tub.position.set(0, 0.36, 0);
  tub.castShadow = true;
  tub.receiveShadow = true;

  const hoop = new THREE.Mesh(geo.shared('mech:finale-basin-hoop', () => new THREE.TorusGeometry(1.36, 0.045, 8, 22)), mechMats.bossGold);
  hoop.rotation.x = Math.PI / 2;
  hoop.position.set(0, 0.56, 0);

  const ice = new THREE.Mesh(geo.shared('mech:finale-basin-ice', () => new THREE.CylinderGeometry(1.28, 1.28, 0.12, 18)), mats.iceBed);
  ice.position.set(0, 0.62, 0);
  root.add(tub, hoop, ice);

  const fishes: THREE.Mesh[] = [];
  const fishBodyGeo = geo.shared('mech:finale-basin-fish', () => softVolume(0.28, 0.36, 0.74, 0.88, 12));
  for (const sx of [-0.52, 0.52]) {
    const fish = new THREE.Mesh(fishBodyGeo, mats.fishBlue);
    fish.position.set(sx, 0.8, 0.1);
    fish.rotation.z = sx * 0.4;
    root.add(fish);
    fishes.push(fish);
  }
  return { root, fishes };
}
