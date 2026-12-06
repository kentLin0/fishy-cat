import * as THREE from 'three';
import { getUiStage } from './display/ui-stage';
import { GeometryTracker, type MaterialLibrary, type VendorRig } from './geometry';
import type { StallKind } from './types';
import type { MouthItem } from './run-loot';
import { HUD_PARTS } from './ui/hud-art';

export type ChaserProp = 'orange' | 'leaf' | MouthItem;
export interface ChaserView { kind: StallKind; rig: VendorRig; lightweight?: boolean; prop?: ChaserProp; attachment?: THREE.Group }

/** 骨架属于实例；几何体、材质和贴图仍由原型/几何库管理。 */
export function releaseVendorRig(rig: VendorRig): void {
  rig.root.removeFromParent();
  if (!rig.isGlbBacked) return;
  const skeletons = new Set<THREE.Skeleton>();
  rig.root.traverse(node => { if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton); });
  for (const skeleton of skeletons) skeleton.dispose();
}

/** 只有镜头里的人借用骨架。空闲骨架离开场景树，不参加矩阵更新或阴影绘制。 */
export class ChaserVisuals {
  private readonly geo = new GeometryTracker();
  private readonly views: ChaserView[] = [];
  private readonly fullCount: Record<StallKind, number> = { fish: 0, fruit: 0, veggie: 0, bakery: 0 };
  private readonly lightSpare: Partial<Record<StallKind, ChaserView>> = {};
  private crowdGeometry?: THREE.SphereGeometry;
  private readonly free: Record<StallKind, ChaserView[]> = { fish: [], fruit: [], veggie: [], bakery: [] };
  private readonly freeProps: Record<ChaserProp, THREE.Group[]> = { orange: [], leaf: [], bread: [], fish: [], gold: [] };
  constructor(private readonly scene: THREE.Scene, private readonly mats: MaterialLibrary,
    private readonly build: (geo: GeometryTracker, kind: StallKind) => VendorRig) {}

  borrow(kind: StallKind): ChaserView {
    let view = this.free[kind].pop();
    if (!view && this.fullCount[kind] < 3) {
      view = { kind, rig: this.build(this.geo, kind) };
      this.fullCount[kind]++; this.views.push(view);
    }
    if (!view) {
      // 同一摊种最多三套额外高模。极端同屏人潮仍逐人可见可碰撞，但不额外分配蒙皮/贴图/阴影。
      view = this.lightSpare[kind] ?? { kind, rig: this.makeCrowdRig(kind), lightweight: true };
      delete this.lightSpare[kind];
    }
    this.scene.add(view.rig.root);
    return view;
  }
  release(view: ChaserView): void {
    this.attach(view, undefined);
    view.rig.root.removeFromParent();
    view.rig.root.rotation.set(0, 0, 0);
    if (view.lightweight) this.lightSpare[view.kind] ??= view;
    else this.free[view.kind].push(view);
  }
  private makeCrowdRig(kind: StallKind): VendorRig {
    const shape = this.crowdGeometry ??= this.geo.track(new THREE.SphereGeometry(1, 10, 8));
    const root = new THREE.Group(), bodyGroup = new THREE.Group(); root.add(bodyGroup);
    const m = this.mats;
    const shirt = kind === 'fruit' ? m.apronOrange : kind === 'veggie' ? m.apronTeal : kind === 'bakery' ? m.apronBrown : m.apronBlue;
    const part = (group: THREE.Group, mat: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
      const mesh = new THREE.Mesh(shape, mat); mesh.position.set(x, y, z); mesh.scale.set(w, h, d); group.add(mesh);
    };
    part(bodyGroup, shirt, 0, 0.89, 0, 0.43, 0.49, 0.3);
    part(bodyGroup, m.skin, 0, 1.58, 0, 0.41, 0.35, 0.37);
    part(bodyGroup, kind === 'bakery' ? m.shirtWhite : shirt, 0, 1.91, 0, 0.46, 0.16, 0.41);
    for (const x of [-0.15, 0.15]) part(bodyGroup, m.eyeDark, x, 1.59, 0.34, 0.044, 0.05, 0.028);
    const limb = (x: number, y: number, mat: THREE.Material) => {
      const g = new THREE.Group(); g.position.set(x, y, 0); bodyGroup.add(g);
      part(g, mat, 0, -0.22, 0, 0.12, 0.25, 0.14); return g;
    };
    const leftLeg = limb(-0.18, 0.47, m.hatDark), rightLeg = limb(0.18, 0.47, m.hatDark);
    const leftArm = limb(-0.44, 1.22, m.shirtWhite), rightArm = limb(0.44, 1.22, m.shirtWhite);
    part(rightArm, m.wood, 0.03, -0.32, 0.42, 0.032, 0.036, 0.64);
    part(rightArm, m.broomStraw, 0.03, -0.32, 1.0, 0.18, 0.09, 0.22);
    const angryBrows = new THREE.Group(), alertMark = new THREE.Group(); root.add(alertMark);
    part(alertMark, m.alertRed, 0, 0.13, 0, 0.078, 0.22, 0.078);
    part(alertMark, m.alertRed, 0, -0.17, 0, 0.078, 0.078, 0.078);
    return { root, bodyGroup, leftLeg, rightLeg, leftArm, rightArm, angryBrows, alertMark, carry: null };
  }
  borrowProp(kind: ChaserProp): THREE.Group {
    const lengths = { orange: 0.54, leaf: 0.68, bread: 0.68, fish: 0.72, gold: 0.72 };
    const prop = this.freeProps[kind].pop() ?? this.mats.marketProps.create(kind, lengths[kind]);
    prop.position.set(0, 0, 0);
    prop.rotation.set(0, kind === 'leaf' || kind === 'orange' ? 0 : Math.PI / 2, 0);
    prop.scale.setScalar(1);
    return prop;
  }
  releaseProp(kind: ChaserProp, prop: THREE.Group): void {
    prop.removeFromParent();
    this.freeProps[kind].push(prop);
  }
  attach(view: ChaserView, kind: ChaserProp | undefined): void {
    if (view.prop === kind) return;
    if (view.prop && view.attachment) this.releaseProp(view.prop, view.attachment);
    view.prop = kind;
    view.attachment = kind ? this.borrowProp(kind) : undefined;
    if (!view.attachment) return;
    const obj = view.attachment;
    if (kind === 'orange') {
      view.rig.root.add(obj);
      obj.position.set(0.14, 0.26, 0.18);
    } else {
      // GLB 和程序角色均已归一到约 2.1 米，+Z 是脸的正前方。
      view.rig.bodyGroup.add(obj);
      obj.position.set(0, kind === 'leaf' ? 1.72 : 1.43, kind === 'leaf' ? 0.37 : 0.41);
    }
  }
  upgradeRigs(upgrade: (rig: VendorRig, kind: StallKind, geo: GeometryTracker) => VendorRig | undefined, budget: number): number {
    let count = 0;
    for (const view of this.views) {
      if (count >= budget) break;
      const rig = upgrade(view.rig, view.kind, this.geo);
      if (!rig) continue;
      const prop = view.prop;
      this.attach(view, undefined); view.rig = rig; this.attach(view, prop);
      count++;
    }
    return count;
  }
  dispose(): void {
    for (const view of this.views) releaseVendorRig(view.rig);
    this.geo.dispose();
  }
}

/** 一人一箭头；无限局人数多时可滚动，视窗只保留数行节点，不随累计人数堆 DOM。 */
export class ChaserMarkers {
  private root?: HTMLElement;
  private grid?: HTMLElement;
  private readonly cells: { node: HTMLElement; text: Text }[] = [];
  private readonly meters: number[] = [];
  private used = 0;
  begin(): void { this.used = 0; }
  add(distance: number): void { this.meters[this.used++] = Math.round(distance); }
  draw(): void {
    if (!this.used) { this.hide(); return; }
    const stage = getUiStage();
    if (!this.root || !this.grid) {
      const root = document.createElement('div');
      root.dataset.role = 'offscreen-chasers';
      root.style.cssText = 'position:absolute;left:50%;bottom:8%;transform:translateX(-50%);overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;color:#fff6dc;font:700 29px/1 Fredoka,system-ui,sans-serif;font-variant-numeric:tabular-nums;';
      const grid = document.createElement('div');
      grid.style.position = 'relative'; root.append(grid); stage.layer('hud').append(root);
      this.root = root; this.grid = grid;
    }
    const root = this.root, grid = this.grid;
    const cellW = 148, cellH = 48;
    const cols = Math.min(this.used, Math.max(2, Math.floor(stage.logical.logicW * 0.65 / cellW)));
    const rows = Math.ceil(this.used / cols), lines = Math.min(3, rows);
    root.style.display = ''; root.style.width = `${cols * cellW + (rows > lines ? 12 : 0)}px`;
    root.style.height = `${lines * cellH}px`; root.style.overflowY = rows > lines ? 'auto' : 'hidden';
    root.style.pointerEvents = rows > lines ? 'auto' : 'none';
    grid.style.height = `${rows * cellH}px`;
    const start = Math.min(rows - lines, Math.floor(root.scrollTop / cellH)) * cols;
    const n = Math.min((lines + 1) * cols, this.used - start);
    for (let i = 0; i < n; i++) {
      let cell = this.cells[i];
      if (!cell) {
        const node = document.createElement('span');
        node.style.cssText = 'position:absolute;display:flex;align-items:center;justify-content:center;gap:5px;box-sizing:border-box;width:142px;height:42px;border:2px solid #f5d59e;border-radius:26px;background:#643c28ed;box-shadow:0 2px 0 #44291c;';
        const arrow = document.createElement('img'); arrow.src = HUD_PARTS.arrowUp; arrow.alt = ''; arrow.draggable = false;
        arrow.style.cssText = 'width:33px;height:32px;object-fit:contain;transform:rotate(180deg)';
        const text = document.createTextNode(''); node.append(arrow, text); grid.append(node);
        cell = this.cells[i] = { node, text };
      }
      const slot = start + i;
      cell.node.style.display = 'flex'; cell.node.style.left = `${(slot % cols) * cellW + 3}px`;
      cell.node.style.top = `${Math.floor(slot / cols) * cellH + 3}px`;
      const value = `${this.meters[slot]} m`; if (cell.text.data !== value) cell.text.data = value;
    }
    for (let i = n; i < this.cells.length; i++) this.cells[i].node.style.display = 'none';
  }
  hide(): void { if (this.root && this.root.style.display !== 'none') this.root.style.display = 'none'; }
  dispose(): void { this.root?.remove(); this.root = undefined; this.grid = undefined; this.cells.length = this.meters.length = 0; this.used = 0; }
}
