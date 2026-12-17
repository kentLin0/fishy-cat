import * as THREE from 'three';
import { getUiStage } from './display/ui-stage';
import { GeometryTracker, type MaterialLibrary, type VendorRig } from './geometry';
import type { StallKind } from './types';
import type { MouthItem } from './run-loot';
import { HUD_PARTS } from './ui/hud-art';
import { resolveVendorGlbId } from './vendor-glb';

export type ChaserProp = 'orange' | 'leaf' | MouthItem;
export interface ChaserView { kind: StallKind; rig: VendorRig; prop?: ChaserProp; attachment?: THREE.Group }

/** 骨架属于实例；几何体、材质和贴图仍由原型/几何库管理。 */
export function releaseVendorRig(rig: VendorRig): void {
  rig.root.removeFromParent();
  if (!rig.isGlbBacked) return;
  const skeletons = new Set<THREE.Skeleton>();
  rig.root.traverse(node => { if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton); });
  for (const skeleton of skeletons) skeleton.dispose();
}

/** 只有镜头里的人借用骨架；全部实例复用同一套 GLB 蒙皮几何与贴图，禁止回退球体人或隐身。 */
export class ChaserVisuals {
  private readonly geo = new GeometryTracker();
  private readonly views: ChaserView[] = [];
  private readonly free: Record<StallKind, ChaserView[]> = { fish: [], fruit: [], veggie: [], bakery: [] };
  private readonly freeProps: Record<ChaserProp, THREE.Group[]> = { orange: [], leaf: [], bread: [], fish: [], gold: [] };
  constructor(private readonly scene: THREE.Scene, private readonly mats: MaterialLibrary,
    private readonly build: (geo: GeometryTracker, kind: StallKind) => VendorRig) {}

  borrow(kind: StallKind): ChaserView {
    let view = this.free[kind].pop();
    if (!view) {
      view = { kind, rig: this.build(this.geo, kind) };
      this.views.push(view);
    }
    view.rig.root.visible = true;
    if (view.rig.shadowMeshes) {
      for (const mesh of view.rig.shadowMeshes) mesh.visible = true;
    }
    this.scene.add(view.rig.root);
    return view;
  }
  release(view: ChaserView): void {
    this.attach(view, undefined);
    view.rig.root.removeFromParent();
    view.rig.root.rotation.set(0, 0, 0);
    this.free[view.kind].push(view);
  }
  hasPendingUpgrade(): boolean {
    for (const view of this.views) {
      const wantId = resolveVendorGlbId(view.kind, false);
      if (!view.rig.isGlbBacked || view.rig.glbId !== wantId) {
        return true;
      }
      if (!view.rig.hasGlbBroom) {
        return true;
      }
    }
    return false;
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
      root.style.cssText = 'position:absolute;left:50%;bottom:calc(var(--stage-safe-bottom-logic, 0px) + 8px);transform:translateX(-50%);overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;color:#fff6dc;font:700 29px/1 Fredoka,system-ui,sans-serif;font-variant-numeric:tabular-nums;';
      const grid = document.createElement('div');
      grid.style.position = 'relative'; root.append(grid); stage.layer('hud').append(root);
      this.root = root; this.grid = grid;
    }
    const root = this.root, grid = this.grid;
    const logicW = stage.logical.logicW;
    const cellW = 148, cellH = 48;
    const maxCols = Math.min(4, Math.max(2, Math.floor((logicW * 0.65) / cellW)));
    const maxRows = 2;
    const sortedMeters = this.meters.slice(0, this.used).sort((a, b) => a - b);
    let cols = Math.min(sortedMeters.length, maxCols);
    let visibleCount = Math.min(sortedMeters.length, cols * maxRows);
    let rows = Math.ceil(visibleCount / Math.max(1, cols));
    let gridW = cols * cellW;
    let centerXLogic = logicW * 0.5;
    let extraBottomOffset = 0;

    if (stage.logical.orientation === 'landscape') {
      const stageRect = stage.stage.getBoundingClientRect();
      const stageScale = stageRect.width > 0 ? stageRect.width / Math.max(1, logicW) : Math.max(0.05, stage.logical.scale);
      const toLogicRange = (el: HTMLElement): [number, number] | null => {
        const r = el.getBoundingClientRect();
        if (r.width <= 2 || r.height <= 2) return null;
        return [(r.left - stageRect.left) / stageScale, (r.right - stageRect.left) / stageScale];
      };
      let leftBound = 32;
      let rightBound = logicW - 32;
      const hint = stage.stage.querySelector<HTMLElement>('.controls-hint:not(.hidden)');
      const hintRange = hint ? toLogicRange(hint) : null;
      if (hintRange && hintRange[1] < logicW * 0.45) {
        leftBound = Math.max(leftBound, hintRange[1] + 18);
      }
      stage.stage.querySelectorAll<HTMLElement>('[data-qa^="touch-"]').forEach((btn) => {
        if (btn.closest('.is-hidden, .hidden')) return;
        const r = toLogicRange(btn);
        if (!r) return;
        if (r[1] < logicW * 0.48) leftBound = Math.max(leftBound, r[1] + 18);
        else if (r[0] > logicW * 0.52) rightBound = Math.min(rightBound, r[0] - 18);
      });

      const wallDropBar = stage.stage.querySelector<HTMLElement>('.electric-wall-drop-bar:not(.hidden)');
      const dropRange = wallDropBar ? toLogicRange(wallDropBar) : null;
      if (dropRange && dropRange[1] > dropRange[0]) {
        const dropLeftEdge = dropRange[0];
        const dropRightEdge = dropRange[1];
        const rightAvail = Math.max(0, rightBound - (dropRightEdge + 18));
        const leftAvail = Math.max(0, (dropLeftEdge - 18) - leftBound);
        const fitRightCols = Math.min(sortedMeters.length, maxCols, Math.floor(rightAvail / cellW));
        const fitLeftCols = Math.min(sortedMeters.length, maxCols, Math.floor(leftAvail / cellW));
        if (fitRightCols >= 1 || fitLeftCols >= 1) {
          const preferRight = fitRightCols >= fitLeftCols;
          cols = preferRight ? fitRightCols : fitLeftCols;
          visibleCount = Math.min(sortedMeters.length, cols * maxRows);
          rows = Math.ceil(visibleCount / cols);
          gridW = cols * cellW;
          centerXLogic = preferRight
            ? Math.min(rightBound - gridW * 0.5, dropRightEdge + 18 + gridW * 0.5)
            : Math.max(leftBound + gridW * 0.5, dropLeftEdge - 18 - gridW * 0.5);
        } else {
          const availCenterW = Math.max(cellW, rightBound - leftBound);
          cols = Math.max(1, Math.min(sortedMeters.length, maxCols, Math.floor(availCenterW / cellW)));
          visibleCount = Math.min(sortedMeters.length, cols * maxRows);
          rows = Math.ceil(visibleCount / cols);
          gridW = cols * cellW;
          centerXLogic = Math.max(leftBound + gridW * 0.5, Math.min(rightBound - gridW * 0.5, logicW * 0.5));
          extraBottomOffset = 76;
        }
      } else {
        const availCenterW = Math.max(cellW, rightBound - leftBound);
        cols = Math.max(1, Math.min(sortedMeters.length, maxCols, Math.floor(availCenterW / cellW)));
        visibleCount = Math.min(sortedMeters.length, cols * maxRows);
        rows = Math.ceil(visibleCount / cols);
        gridW = cols * cellW;
        centerXLogic = Math.max(leftBound + gridW * 0.5, Math.min(rightBound - gridW * 0.5, logicW * 0.5));
      }
    }
    root.style.display = ''; root.style.width = `${gridW}px`;
    root.style.left = `${Math.round(centerXLogic)}px`;
    const bottomPad = 8 + extraBottomOffset;
    const hasSafeBottomVar = stage.stage.style.getPropertyValue('--stage-safe-bottom-logic').trim() !== '';
    root.style.bottom = hasSafeBottomVar
      ? `calc(var(--stage-safe-bottom-logic, 0px) + ${bottomPad}px)`
      : `${-Math.round(stage.logical.offsetY / Math.max(0.05, stage.logical.scale)) + bottomPad}px`;
    root.style.height = `${rows * cellH}px`; root.style.overflowY = 'hidden';
    root.style.pointerEvents = 'none';
    grid.style.height = `${rows * cellH}px`;
    for (let i = 0; i < visibleCount; i++) {
      let cell = this.cells[i];
      if (!cell) {
        const node = document.createElement('span');
        node.style.cssText = 'position:absolute;display:flex;align-items:center;justify-content:center;gap:5px;box-sizing:border-box;width:142px;height:42px;border:2px solid #f5d59e;border-radius:26px;background:#643c28ed;box-shadow:0 2px 0 #44291c;';
        const arrow = document.createElement('img'); arrow.src = HUD_PARTS.arrowUp; arrow.alt = ''; arrow.draggable = false;
        arrow.style.cssText = 'width:33px;height:32px;object-fit:contain;transform:rotate(180deg)';
        const text = document.createTextNode(''); node.append(arrow, text); grid.append(node);
        cell = this.cells[i] = { node, text };
      }
      const rowIdx = Math.floor(i / cols);
      const colIdx = i % cols;
      const itemsInRow = Math.min(cols, visibleCount - rowIdx * cols);
      const rowOffsetX = Math.round(((cols - itemsInRow) * cellW) * 0.5);
      cell.node.style.display = 'flex'; cell.node.style.left = `${rowOffsetX + colIdx * cellW + 3}px`;
      cell.node.style.top = `${rowIdx * cellH + 3}px`;
      const value = `${sortedMeters[i]} m`; if (cell.text.data !== value) cell.text.data = value;
    }
    for (let i = visibleCount; i < this.cells.length; i++) this.cells[i].node.style.display = 'none';
  }
  hide(): void { if (this.root && this.root.style.display !== 'none') this.root.style.display = 'none'; }
  dispose(): void { this.root?.remove(); this.root = undefined; this.grid = undefined; this.cells.length = this.meters.length = 0; this.used = 0; }
}
