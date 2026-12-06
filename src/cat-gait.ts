import * as THREE from 'three';

const TAU = Math.PI * 2;
const feet = ['fl', 'fr', 'bl', 'br'] as const;
type Foot = (typeof feet)[number];
// 对角小跑，后掌比同一对的前掌略早着地。
const phaseOffset = { fl: 0, fr: 0.5, bl: 0.55, br: 0.05 };

/** 角色实移驱动同一个步相。爪子着地时向后扫过的距离与地面通过的距离相等。 */
export class CatGait {
  phase = 0;
  air = 0;
  private length = 1;
  private side = 0;
  private forward = 1;

  reset(): void {
    this.phase = this.air = this.side = 0;
    this.length = this.forward = 1;
  }

  advance(dx: number, dz: number, dt: number, yaw: number, flightRemaining: number): void {
    if (dt <= 0) return;
    // 在接触前伸脚；跳跃刚结束时四足已经能支撑身体。
    const landing = THREE.MathUtils.smoothstep(flightRemaining, 0, 0.18);
    this.air = Math.min(landing, THREE.MathUtils.damp(this.air, landing, 20, dt));
    const distance = Math.hypot(dx, dz);
    if (distance < 0.00001) return;
    const speed = distance / dt;
    const cyclesPerSecond = Math.min(speed / 1.05, 1.75 + speed * 0.115, 4.1);
    this.length = speed / cyclesPerSecond;
    this.phase += TAU * distance / this.length;
    if (flightRemaining > 0 && flightRemaining < 0.38) {
      // 在空中逐渐对准下一次对角落掌；贴地前保留随实际位移推进的步频。
      const stanceCenter = 0.5 * this.reach / this.length;
      const atLanding = this.phase / TAU + flightRemaining * cyclesPerSecond;
      const delta = stanceCenter - atLanding;
      this.phase += TAU * (delta - Math.round(delta)) * -Math.expm1(-16 * this.air * dt);
    }
    this.side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / distance;
    this.forward = -(dz * Math.cos(yaw) + dx * Math.sin(yaw)) / distance;
  }

  private get reach(): number { return Math.min(0.48, this.length * 0.48); }

  sample(foot: Foot, out: THREE.Vector3): void {
    const t = THREE.MathUtils.euclideanModulo(this.phase / TAU + phaseOffset[foot], 1);
    const reach = this.reach;
    const stance = reach / this.length;
    let back: number, lift = 0;
    if (t < stance) {
      back = this.length * t - reach / 2;
    } else {
      const swing = (t - stance) / (1 - stance);
      const toeOff = Math.max(0, 1 - swing / 0.13);
      const touchDown = Math.max(0, 1 - (1 - swing) / 0.13);
      // 离地和着地时保持相同的后扫速度，只有抬起的爪子才向前收。
      back = reach * (0.5 - swing * swing * (3 - 2 * swing))
        + (this.length - reach) * (swing * toeOff ** 2 - (1 - swing) * touchDown ** 2);
      const arc = Math.sin(Math.PI * swing);
      lift = 0.14 * (0.66 + 0.34 * arc) * 1.05 * arc ** 2 / (0.05 + arc ** 2);
    }
    const front = foot === 'fl' || foot === 'fr';
    out.set(-this.side * back * (1 - this.air),
      THREE.MathUtils.lerp(lift, front ? 0.10 : 0.13, this.air),
      THREE.MathUtils.lerp(this.forward * back, front ? -0.11 : 0.13, this.air));
  }
}

/** 将脚底目标换算到腿骨的父空间，抵消躯干起伏和转弯倾斜；只更新用到的骨骼链。 */
export class CatPawRig {
  private posed = false;
  private readonly paws;
  private readonly offset = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly localSole = new THREE.Vector3();
  private readonly facing = new THREE.Matrix4();
  private readonly parents = new Map<THREE.Object3D, THREE.Matrix4>();

  constructor(private readonly body: THREE.Group, legs: Record<Foot, THREE.Object3D>, soles: Record<Foot, THREE.Vector3>) {
    this.paws = feet.map(foot => {
      const leg = legs[foot];
      const parent = leg.parent!;
      this.parents.set(parent, new THREE.Matrix4());
      const local = leg.worldToLocal(body.localToWorld(soles[foot].clone()));
      return { foot, leg, parent, sole: soles[foot], local, rest: leg.position.clone() };
    });
  }

  reset(): void {
    if (!this.posed) return;
    this.posed = false;
    for (const paw of this.paws) {
      paw.leg.position.copy(paw.rest);
      paw.leg.rotation.set(0, 0, 0);
    }
  }

  pose(gait: CatGait, weight: number): void {
    this.posed = true;
    const root = this.body.parent!;
    root.updateWorldMatrix(true, false);
    this.facing.makeRotationY(this.body.rotation.y).premultiply(root.matrixWorld);
    for (const [parent, transform] of this.parents) {
      parent.updateWorldMatrix(true, false);
      transform.copy(parent.matrixWorld).invert().multiply(this.facing);
    }
    for (const paw of this.paws) {
      gait.sample(paw.foot, this.offset);
      const pitch = -Math.atan2(this.offset.z, -paw.local.y);
      const roll = Math.atan2(this.offset.x, -paw.local.y);
      paw.leg.rotation.set(pitch * weight, 0, roll * weight);
      this.target.copy(paw.sole).add(this.offset);
      // 脚掌有厚度，滚向脚趾或脚跟时让接触边缘贴住墙瓦。
      this.target.y += 0.008 + 0.050 * Math.abs(Math.sin(pitch)) + 0.035 * Math.abs(Math.sin(roll));
      this.target.applyMatrix4(this.parents.get(paw.parent)!);
      this.localSole.copy(paw.local).applyQuaternion(paw.leg.quaternion);
      this.target.sub(this.localSole).sub(paw.rest).clampLength(0, 0.22);
      paw.leg.position.copy(paw.rest).addScaledVector(this.target, weight);
    }
  }
}
