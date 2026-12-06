// 在 Vite 测试页调用。隔离匀速直跑，让同一套真实追尾相机、骨骼和道具在不同帧间隔下取样。
import * as THREE from 'three';
import config from '../configs/game.json';
import { CatGoingOutGame } from '../src/game.ts';
import { WORLD_METRICS } from '../src/geometry.ts';
import { preloadYuziGlb } from '../src/yuzi-glb.ts';

export async function measureChaseMotion() {
  const width = 1920, height = 1080;
  const camera = new THREE.PerspectiveCamera(46, width / height, 0.25, 220);
  const input = new Proxy({ presses: () => [] }, { get: (target, key) => target[key] ?? (() => false) });
  await preloadYuziGlb(1);
  const g = new CatGoingOutGame(new THREE.Scene(), camera, config, input, { onToast() {}, onHudUpdate() {} }, { initialCatId: 'yuzi' });
  g.setHostMuted(true);
  const pixels = p => {
    const v = p.clone().project(camera);
    return new THREE.Vector2((v.x + 1) * width / 2, (1 - v.y) * height / 2);
  };
  const span = (arr, coord) => Math.max(...arr.map(p => p[coord])) - Math.min(...arr.map(p => p[coord]));
  const metrics = arr => ({ x: +span(arr, 'x').toFixed(3), y: +span(arr, 'y').toFixed(3) });
  const results = [];
  try {
    await g.preloadMarketProps(1);
    if (!g.cat.isGlbBacked) throw new Error('没有加载柚子骨骼');
    g.startRun(2);
    g.completeTableFishSnatch(g.stalls.find(s => s.kind === 'fish'));
    const headBone = g.cat.root.getObjectByName('Head');
    const model = g.cat.mouthFish.getObjectByName('glb-fish');
    const vertex = new THREE.Vector3();
    const fishEnd = new THREE.Vector3(-Infinity, 0, 0);
    g.cat.root.updateMatrixWorld(true);
    model.traverse(node => {
      if (!node.isMesh) return;
      const positions = node.geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        vertex.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
        if (vertex.x > fishEnd.x) fishEnd.copy(vertex);
      }
    });
    if (!Number.isFinite(fishEnd.x)) throw new Error('缺少蓝鱼模型顶点');
    model.worldToLocal(fishEnd);
    const intervalsByCadence = {
      fixed: [1 / 60],
      mixed: [...Array(6).fill(1 / 120), 0.05, 0.05, 0.05],
      fast: [1 / 120],
    };
    for (const wall of [false, true]) {
      for (const [cadence, intervals] of Object.entries(intervalsByCadence)) {
        g.transitionActive = false;
        g.tableLeapStage = 'none';
        g.titleIntroTimer = g.titleYawBlend = g.catYaw = g.catRoll = 0;
        g.gait.reset();
        g.onWall = wall;
        g.speed = 11;
        g.catX = wall ? -WORLD_METRICS.WALL_CENTER_X : -WORLD_METRICS.GROUND_BOUND_X;
        g.prevCatY = g.catY = wall ? WORLD_METRICS.WALL_TOP_Y : 0;
        g.cameraAnchorZ = g.catZ = 0;
        g.cat.root.position.set(g.catX, g.catY, g.catZ);
        g.updateCamera(1);
        g.shake.reset();
        const root = [], fish = [], head = [], curb = [];
        let t = 0;
        for (let i = 0; t < 4; i++) {
          const dt = intervals[i % intervals.length];
          t += dt;
          g.catZ -= g.speed * dt;
          g.cameraAnchorZ = g.catZ;
          g.idleTime += dt;
          g.animateCatRunning(dt);
          g.updateCatMouth(dt);
          g.updateCamera(dt, -g.speed * dt);
          if (t < 2) continue;
          camera.updateMatrixWorld();
          g.cat.root.updateMatrixWorld(true);
          const origin = pixels(g.cat.root.position);
          root.push(origin);
          // 静态直路边线在猫所在纵向截面上的投影，消除路沿纹理向后流动这个预期运动。
          curb.push(pixels(new THREE.Vector3(g.catX - 0.5, g.catY, g.catZ)));
          head.push(pixels(headBone.getWorldPosition(new THREE.Vector3())).sub(origin));
          fish.push(pixels(model.localToWorld(fishEnd.clone())).sub(origin));
        }
        const measured = { wall, cadence, root: metrics(root), curb: metrics(curb), head: metrics(head), fish: metrics(fish) };
        if (!(Math.max(measured.root.x, measured.root.y, measured.curb.x, measured.curb.y) <= 0.1)) {
          throw new Error(`匀速直跑构图漂移：${JSON.stringify(measured)}`);
        }
        if (!(Math.max(measured.fish.x, measured.fish.y) <= 3)) {
          throw new Error(`直跑时衔鱼端点摆动过大：${JSON.stringify(measured)}`);
        }
        results.push(measured);
      }
    }
    return results;
  } finally { g.dispose(); }
}
