// 在本地 Vite 页面导入 runProduceChecks()。独立世界 + 游戏时钟，不改主画面或存档。
import * as THREE from 'three';
import { CatGoingOutGame } from '../src/game.ts';
import config from '../configs/game.json';

export function runProduceChecks() {
  const results = [];
  const check = (ok, label) => { if (!ok) throw new Error(label); results.push(label); };
  const input = new Proxy({ platform: 'pc', horizontal: () => 0, consumeWallPresses: () => [] }, { get: (o, k) => o[k] ?? (() => false) });
  const g = new CatGoingOutGame(new THREE.Scene(), new THREE.PerspectiveCamera(52, 0.75, 0.1, 400), config, input, { onToast() {}, onHudUpdate() {} });
  g.setHostMuted(true);
  try {
    g.startRun(3);
    g.startCountdownTimer = 0; g.guideState.active = false; g.transitionActive = true;
    const originalBuilder = g.buildVendorRig.bind(g); let builds = 0;
    g.buildVendorRig = (...args) => { builds++; return originalBuilder(...args); };
    let observe = () => {};
    function tick(n = 1, speed = 0) {
      for (let i = 0; i < n; i++) {
        g.speed = speed; g.catZ -= speed * 0.01; g.cameraAnchorZ = g.catZ;
        g.updateCamera(1); g.updateChasers(0.01); observe();
      }
    }
    function spawn(kind, x, gap) {
      const s = g.stalls.find(s => s.kind === kind && !g.chaserAtStall.has(s));
      g.placeStall(s, g.catZ + gap - 2.08); s.intact = false;
      s.vendorX = x; s.vendorRig.root.position.x = x; g.provokeStall(s);
      return g.chasers.at(-1);
    }
    const far = spawn('fish', 0, 12);
    tick(45); check(far.mode === 'alert', '普通摊主 0.45 秒仍在惊觉');
    tick(); check(far.mode === 'pursuit', '普通摊主 0.46 秒起追');
    const near = spawn('fish', 0, 2.1), ahead = spawn('fish', 1, -1);
    tick(46);
    near.z = g.catZ + 2; far.z = g.catZ + 12; ahead.z = g.catZ - 0.4;
    const fruit = spawn('fruit', 4.8, 2.3);
    check(g.produceThrows.length === 1 && g.produceThrows[0].target === near, '滚橙选最近后方追兵，不选更近的前方商贩或新摊主');
    const oldHate = near.anger;
    tick(20, 12);
    check(near.mode === 'orange' && near.anger > oldHate && far.anger === 0, '橙子滚到脚下，只激怒被绊的追兵');
    const spinStart = near.yaw - near.modeTime * Math.PI * 3.8;
    let spinExit;
    observe = () => { if (!spinExit && near.mode === 'pursuit') spinExit = { outside: g.isVendorOffScreen(near), angle: near.yaw - spinStart }; };
    tick(49, 12);
    check(near.mode === 'orange' && near.yaw - spinStart > 5.5, '滚橙连续自旋，不闪现离场');
    tick(6, 12);
    check(fruit.mode === 'alert' && g.activeChaserCount === 3, '果摊 0.75 秒未抢先加入');
    tick(1, 12);
    check(fruit.mode === 'pursuit' && g.activeChaserCount === 4 && fruit.z >= Math.max(far.z, near.z, ahead.z), '果摊比普通摊晚 0.30 秒，从队尾起追');
    for (let i = 0; i < 240 && near.mode === 'orange'; i++) tick(1, 12);
    check(near.mode === 'pursuit' && spinExit?.outside && spinExit.angle >= Math.PI * 2, '至少转满 360 度且真正出屏后，橙子追兵恢复追击');
    observe = () => {};
    for (let i = 0; i < 260 && !near.view; i++) tick(1);
    check(!!near.view && near.mode === 'pursuit', '橙子追兵从屏外跑回镜头');
    check(builds === 0, '首偷、连续跳摊和原摊位回收前的重入镜头均复用原有模型');

    for (const catSide of [-1, 1]) {
      g.catX = catSide * 3.5;
      for (const c of g.chasers) { c.z = g.catZ + 20; c.x = 0; }
      near.z = g.catZ + 2; near.x = g.catX;
      const veggie = spawn('veggie', g.catX, 3);
      check(g.produceThrows.at(-1).target === near, `菜叶只向最近后方追兵飞去（猫在${catSide < 0 ? '左' : '右'}侧）`);
      tick(22, 11);
      check(near.mode === 'leaf' && near.exitSide === -catSide && !!near.view?.attachment && near.view.attachment.parent === near.view.rig.bodyGroup, '菜叶贴在脸前，反跑方向与猫相反');
      tick(53, 11); check(veggie.mode === 'alert', '菜摊 0.75 秒仍未起追');
      tick(1, 11); check(veggie.mode === 'pursuit', '菜摊 0.76 秒从队尾起追');
      for (let i = 0; i < 350 && near.mode === 'leaf'; i++) tick(1, 11);
      check(near.mode === 'pursuit' && Math.sign(near.x) === -catSide && g.isVendorOffScreen(near), '蒙脸追兵实际穿到对侧、出屏后恢复跟踪');
      for (let i = 0; i < 400 && !near.view; i++) tick();
      check(!!near.view && !near.view.attachment, '从对侧回归时菜叶已解开');
    }

    const held = near.visualHome;
    g.catX = 0; g.catZ = Math.min(...g.stalls.map(s => s.z)) - 58; g.cameraAnchorZ = g.catZ;
    for (const c of g.chasers) { c.z = g.catZ + 155; c.x = 0; }
    g.updateCamera(1); const before = g.activeChaserCount, slots = g.stalls.length;
    g.updateStallsAndChasers(0.01); tick(20);
    check(near.visualHome === undefined && held.intact && g.chasers.includes(near) && g.activeChaserCount === before && g.stalls.length === slots, '摊位循环回收并刷回新摊主，旧追兵身份和数量不变');
    check(g.chasers.every(c => !c.view), '所有远后方追兵都不占用追击模型');
    const marker = g.chaserMarkers.root;
    check(g.chaserMarkers.used === before && marker && marker.style.display !== 'none', '每个屏外追兵都有距离标记（超出视口的行可滚动）');
    const meters = g.chaserMarkers.meters[0], d1 = far.z - g.catZ, d2 = near.z - g.catZ, hate = g.hate;
    tick(65);
    check(g.chaserMarkers.meters[0] < meters && d2 - (near.z - g.catZ) > d1 - (far.z - g.catZ) && g.hate === hate, '远距米数实时缩短，滚橙追兵更快追近，仇恨没有消失');
    g.provokeStall(held); check(g.chasers.at(-1) !== near && g.chasers.includes(near), '同一摊位再次招惹可产生第二个独立追兵');
    const visuals = g.chaserVisuals, rigs = Array.from({ length: 8 }, () => visuals.borrow('fish'));
    check(rigs.filter(v => !v.lightweight).length === 3 && builds === 3, '同品类 8 人同屏只分配 3 套额外高模，其余用轻量替身');
    for (const v of rigs) visuals.release(v);
    check(visuals.free.fish.length === 3 && rigs.every(v => !v.rig.root.parent), '高模归池，空闲人物全部移出场景树');
    // 用已惹怒的轻量记录构造极长无限局，不为布置压力场景而创建 1000 个摊主模型。
    for (const c of g.chasers) { c.mode = 'pursuit'; c.z = g.catZ + 2000; }
    while (g.chasers.length < 1000) g.chasers.push({ ...near, z: g.catZ + 2000 + g.chasers.length, visualHome: undefined, view: undefined });
    g.activeChaserCount = g.chasers.length;
    const t0 = performance.now(); tick(120);
    const cost = (performance.now() - t0) / 120;
    check(builds === 3 && g.chasers.every(c => !c.view) && g.chaserMarkers.used === 1000 && g.chaserMarkers.cells.length < 100,
      `1000 名远追兵仍逐人计距、无在场模型、标记节点虚拟化；本机 120 步逻辑平均 ${cost.toFixed(2)} ms（非整帧率）`);
    g.resetChasers();
    check(!g.chasers.length && !g.chaserAtStall.size && g.activeChaserCount === 0 && !marker.isConnected && !g.chaserVisuals, '重开清理追踪、出借映射、模型池及箭头');
    return results;
  } finally { g.dispose(); }
}
