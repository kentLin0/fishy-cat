import * as THREE from 'three';

/**
 * 动画片风格 3D 透视通电猫骨架：
 * - depthTest: false + 高 renderOrder，使猫咪外壳在 X 光剪影闪烁时清晰透视内部发光白骨；
 * - 包含圆颅猫头骨、双尖三角耳骨、深黑眼眶、打颤锯齿牙、弓背脊椎、5 对弧形肋骨、
 *   外张关节腿骨与直竖炸尾骨，以及缠绕猫身的 3 条电蓝高压电弧。
 */
export class CatSkeletonRig {
  readonly root: THREE.Group;
  private readonly shakeGroup: THREE.Group;
  private readonly jawGroup: THREE.Group;
  private readonly bolts: THREE.Group[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly boneMat: THREE.MeshBasicMaterial;
  private readonly boltGlowMat: THREE.MeshBasicMaterial;

  constructor() {
    this.root = new THREE.Group();
    this.root.visible = false;
    this.shakeGroup = new THREE.Group();
    this.root.add(this.shakeGroup);

    const track = <T extends { dispose(): void }>(obj: T): T => {
      this.disposables.push(obj);
      return obj;
    };

    this.boneMat = track(
      new THREE.MeshBasicMaterial({
        color: '#f2feff',
        transparent: true,
        opacity: 0.96,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const socketMat = track(
      new THREE.MeshBasicMaterial({
        color: '#061428',
        transparent: true,
        opacity: 0.96,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const eyeSparkMat = track(
      new THREE.MeshBasicMaterial({
        color: '#46dcff',
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const boltCoreMat = track(
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.96,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.boltGlowMat = track(
      new THREE.MeshBasicMaterial({
        color: '#1dc8ff',
        transparent: true,
        opacity: 0.56,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );

    const addBoneMesh = (
      parent: THREE.Object3D,
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      renderOrder = 20,
    ): THREE.Mesh => {
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = renderOrder;
      parent.add(m);
      return m;
    };

    const sphereGeo = track(new THREE.SphereGeometry(1, 10, 8));
    const cylGeo = track(new THREE.CylinderGeometry(1, 1, 1, 8));
    const boxGeo = track(new THREE.BoxGeometry(1, 1, 1));
    const ribArcGeo = track(new THREE.TorusGeometry(0.185, 0.022, 6, 12, Math.PI * 1.12));

    // 在两点之间构建标准卡通鼓包骨节（中间细骨杆 + 两端球关节）
    const addLimbBone = (
      parent: THREE.Object3D,
      a: [number, number, number],
      b: [number, number, number],
      shaftR = 0.024,
      knobR = 0.038,
    ): void => {
      const va = new THREE.Vector3(a[0], a[1], a[2]);
      const vb = new THREE.Vector3(b[0], b[1], b[2]);
      const dir = new THREE.Vector3().subVectors(vb, va);
      const len = dir.length();
      if (len < 0.001) return;
      const mid = new THREE.Vector3().addVectors(va, vb).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());

      const shaft = addBoneMesh(parent, cylGeo, this.boneMat);
      shaft.position.copy(mid);
      shaft.quaternion.copy(quat);
      shaft.scale.set(shaftR, len, shaftR);

      for (const p of [va, vb]) {
        const knob = addBoneMesh(parent, sphereGeo, this.boneMat);
        knob.position.copy(p);
        knob.scale.setScalar(knobR);
      }
    };

    // ── 1. 大圆卡通猫头骨 + 尖耳骨 + 深黑大眼眶 + 打颤咬牙 ──
    const skullGroup = new THREE.Group();
    skullGroup.position.set(0, 0.78, -0.34);
    this.shakeGroup.add(skullGroup);

    const cranium = addBoneMesh(skullGroup, sphereGeo, this.boneMat);
    cranium.scale.set(0.225, 0.195, 0.21);

    // 尖耳骨轮廓（猫耳识别特征）
    for (const side of [-1, 1] as const) {
      addLimbBone(skullGroup, [side * 0.08, 0.14, 0.01], [side * 0.21, 0.31, -0.01], 0.019, 0.024);
      addLimbBone(skullGroup, [side * 0.21, 0.31, -0.01], [side * 0.20, 0.08, -0.02], 0.019, 0.024);
    }

    // 两个大圆黑眼眶 + 电蓝闪瞳点
    for (const side of [-1, 1] as const) {
      const sock = addBoneMesh(skullGroup, sphereGeo, socketMat, 21);
      sock.position.set(side * 0.092, 0.01, -0.17);
      sock.scale.set(0.068, 0.072, 0.036);

      const spark = addBoneMesh(skullGroup, sphereGeo, eyeSparkMat, 22);
      spark.position.set(side * 0.092, 0.012, -0.20);
      spark.scale.setScalar(0.022);
    }

    // 倒三角鼻骨孔
    const noseHole = addBoneMesh(skullGroup, boxGeo, socketMat, 21);
    noseHole.position.set(0, -0.055, -0.205);
    noseHole.scale.set(0.042, 0.036, 0.03);
    noseHole.rotation.z = Math.PI * 0.25;

    // 咬紧打颤的下颌骨与卡通白牙
    this.jawGroup = new THREE.Group();
    this.jawGroup.position.set(0, -0.115, -0.09);
    skullGroup.add(this.jawGroup);
    const jawBone = addBoneMesh(this.jawGroup, sphereGeo, this.boneMat);
    jawBone.scale.set(0.14, 0.055, 0.13);
    for (let t = -2; t <= 2; t++) {
      const tooth = addBoneMesh(this.jawGroup, boxGeo, this.boneMat, 21);
      tooth.position.set(t * 0.036, 0.034, -0.11);
      tooth.scale.set(0.022, 0.034, 0.02);
    }

    // ── 2. 颈椎、受惊弓起脊椎与 5 对标志性卡通肋骨 ──
    addLimbBone(this.shakeGroup, [0, 0.65, -0.27], [0, 0.56, -0.18], 0.028, 0.04);
    const spinePts: Array<[number, number, number]> = [
      [0, 0.56, -0.18],
      [0, 0.585, -0.05],
      [0, 0.59, 0.08],
      [0, 0.565, 0.21],
      [0, 0.515, 0.34],
    ];
    for (let i = 0; i < spinePts.length - 1; i++) {
      addLimbBone(this.shakeGroup, spinePts[i], spinePts[i + 1], 0.03, 0.042);
    }

    // 5 对弧形肋骨左右包住胸腔，在后上方追尾视角极其醒目
    for (let r = 0; r < 5; r++) {
      const z = -0.14 + r * 0.105;
      const archY = 0.56 - Math.abs(r - 2) * 0.012;
      const ribScale = r === 0 || r === 4 ? 0.86 : 1.05;
      for (const side of [-1, 1] as const) {
        const rib = addBoneMesh(this.shakeGroup, ribArcGeo, this.boneMat);
        rib.position.set(side * 0.02, archY - 0.15 * ribScale, z);
        rib.rotation.set(0, side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5, side * 0.48);
        rib.scale.set(ribScale, ribScale, ribScale);
      }
    }

    // 骨盆横骨
    addLimbBone(this.shakeGroup, [-0.14, 0.48, 0.34], [0.14, 0.48, 0.34], 0.03, 0.044);

    // ── 3. 四肢外张腿骨与爪骨（抽筋僵直感） ──
    const limbSpecs: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [
      [[-0.14, 0.48, -0.20], [-0.25, 0.24, -0.25], [-0.24, 0.04, -0.32]],
      [[0.14, 0.48, -0.20], [0.25, 0.24, -0.25], [0.24, 0.04, -0.32]],
      [[-0.14, 0.46, 0.32], [-0.27, 0.22, 0.35], [-0.26, 0.04, 0.27]],
      [[0.14, 0.46, 0.32], [0.27, 0.22, 0.35], [0.26, 0.04, 0.27]],
    ];
    for (const [hip, knee, paw] of limbSpecs) {
      addLimbBone(this.shakeGroup, hip, knee, 0.026, 0.042);
      addLimbBone(this.shakeGroup, knee, paw, 0.023, 0.038);
      for (const toeDx of [-0.045, 0, 0.045]) {
        addLimbBone(this.shakeGroup, paw, [paw[0] + toeDx, 0.02, paw[2] - 0.07], 0.013, 0.018);
      }
    }

    // ── 4. 吓炸直竖的锯齿尾骨（4 节） ──
    const tailPts: Array<[number, number, number]> = [
      [0, 0.51, 0.36],
      [0.04, 0.64, 0.48],
      [-0.04, 0.80, 0.57],
      [0.03, 0.96, 0.65],
      [-0.02, 1.09, 0.71],
    ];
    for (let i = 0; i < tailPts.length - 1; i++) {
      addLimbBone(this.shakeGroup, tailPts[i], tailPts[i + 1], 0.02 - i * 0.002, 0.032 - i * 0.004);
    }

    // ── 5. 缠绕猫身的外周锯齿电蓝高压电弧（3 组） ──
    const boltPaths: Array<Array<[number, number, number]>> = [
      [[-0.36, 0.34, -0.38], [-0.46, 0.72, -0.05], [-0.28, 0.98, 0.22], [-0.38, 0.56, 0.56]],
      [[0.36, 0.38, -0.34], [0.46, 0.76, 0.02], [0.26, 0.96, 0.30], [0.36, 0.52, 0.58]],
      [[-0.24, 1.06, -0.22], [0.16, 1.12, 0.08], [-0.18, 1.02, 0.38], [0.18, 1.15, 0.66]],
    ];
    const up = new THREE.Vector3(0, 1, 0);
    for (const pts of boltPaths) {
      const bolt = new THREE.Group();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = new THREE.Vector3(...pts[i]);
        const b = new THREE.Vector3(...pts[i + 1]);
        const dir = new THREE.Vector3().subVectors(b, a);
        const len = dir.length();
        const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());

        const core = addBoneMesh(bolt, cylGeo, boltCoreMat, 22);
        core.position.copy(mid);
        core.quaternion.copy(quat);
        core.scale.set(0.018, len * 1.04, 0.018);

        const glow = addBoneMesh(bolt, cylGeo, this.boltGlowMat, 21);
        glow.position.copy(mid);
        glow.quaternion.copy(quat);
        glow.scale.set(0.056, len * 1.06, 0.056);
      }
      this.shakeGroup.add(bolt);
      this.bolts.push(bolt);
    }
  }

  setActive(active: boolean, phase: number, reduceFlashing = false): void {
    this.root.visible = active;
    if (!active) return;
    if (reduceFlashing) {
      // 减少闪烁模式：禁止高频频闪与锯齿抽搐，改为柔和稳态青蓝呼吸
      this.shakeGroup.position.set(0, Math.sin(phase * 4.5) * 0.008, 0);
      this.shakeGroup.rotation.z = Math.sin(phase * 4.0) * 0.025;
      this.jawGroup.position.y = -0.115;
      this.boltGlowMat.opacity = 0.46 + Math.abs(Math.sin(phase * 3.5)) * 0.12;
      for (const bolt of this.bolts) {
        bolt.visible = true;
        bolt.scale.setScalar(0.95);
        bolt.rotation.y = 0;
      }
      return;
    }
    // 28Hz 动画片高频触电抽搐与牙齿打颤
    this.shakeGroup.position.set(
      Math.sin(phase * 145) * 0.036,
      Math.cos(phase * 172) * 0.026,
      Math.sin(phase * 118) * 0.022,
    );
    this.shakeGroup.rotation.z = Math.sin(phase * 130) * 0.09;
    this.jawGroup.position.y = -0.115 + Math.sin(phase * 195) * 0.022;
    const pulse = 0.88 + Math.abs(Math.sin(phase * 72)) * 0.24;
    this.boltGlowMat.opacity = 0.42 + Math.abs(Math.sin(phase * 85)) * 0.36;
    for (let i = 0; i < this.bolts.length; i++) {
      const bolt = this.bolts[i];
      bolt.visible = Math.sin(phase * (68 + i * 23) + i * 1.9) > -0.45;
      bolt.scale.setScalar(pulse);
      bolt.rotation.y = Math.sin(phase * 52 + i * 2.1) * 0.28;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

interface SavedMatSnapshot {
  mat: THREE.MeshStandardMaterial;
  color: THREE.Color;
  emissive: THREE.Color;
  emissiveIntensity: number;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
}

const SHOCK_SILHOUETTE_COLOR = new THREE.Color('#061428');
const SHOCK_SILHOUETTE_EMISSIVE = new THREE.Color('#007be6');
const SHOCK_FLASH_COLOR = new THREE.Color('#9eeeff');
const SHOCK_FLASH_EMISSIVE = new THREE.Color('#34d5ff');

/**
 * 统一驱动猫模型外壳（GLB 与程序化模型共用）在触电时的动画片 X 光透视闪烁效果，
 * 并在触电结束时 100% 无损还原全部材质参数。
 */
export class ElectrocuteCoatController {
  private readonly entries: SavedMatSnapshot[];
  private active = false;

  constructor(materials: Iterable<THREE.Material>, exclude?: Set<THREE.Material>) {
    this.entries = [];
    const seen = new Set<THREE.Material>();
    for (const mat of materials) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      if (exclude?.has(mat) || seen.has(mat)) continue;
      seen.add(mat);
      this.entries.push({
        mat,
        color: mat.color.clone(),
        emissive: mat.emissive.clone(),
        emissiveIntensity: mat.emissiveIntensity,
        transparent: mat.transparent,
        opacity: mat.opacity,
        depthWrite: mat.depthWrite,
      });
    }
  }

  apply(intensity: number, phase: number, skeleton: CatSkeletonRig, reduceFlashing = false): void {
    const on = intensity > 0.01;
    skeleton.setActive(on, phase, reduceFlashing);

    if (!on) {
      if (!this.active) return;
      this.active = false;
      for (const e of this.entries) {
        e.mat.color.copy(e.color);
        e.mat.emissive.copy(e.emissive);
        e.mat.emissiveIntensity = e.emissiveIntensity;
        const transChanged = e.mat.transparent !== e.transparent;
        e.mat.transparent = e.transparent;
        e.mat.opacity = e.opacity;
        e.mat.depthWrite = e.depthWrite;
        if (transChanged) e.mat.needsUpdate = true;
      }
      return;
    }

    const justStarted = !this.active;
    this.active = true;
    const isFlash = !reduceFlashing && Math.sin(phase * 26 * Math.PI) > 0.35;
    for (const e of this.entries) {
      const transChanged = !e.mat.transparent;
      e.mat.transparent = true;
      e.mat.depthWrite = false;
      if (isFlash) {
        e.mat.color.copy(SHOCK_FLASH_COLOR);
        e.mat.emissive.copy(SHOCK_FLASH_EMISSIVE);
        e.mat.emissiveIntensity = 1.45;
        e.mat.opacity = 0.62;
      } else {
        e.mat.color.copy(SHOCK_SILHOUETTE_COLOR);
        e.mat.emissive.copy(SHOCK_SILHOUETTE_EMISSIVE);
        e.mat.emissiveIntensity = reduceFlashing ? 0.42 : 0.48;
        e.mat.opacity = reduceFlashing ? 0.46 : 0.38;
      }
      if (justStarted || transChanged) e.mat.needsUpdate = true;
    }
  }
}
