// 由本地 Vite 页面导入。在独立游戏实例中逐帧输入和取样，调用者负责保存图像。
import * as THREE from 'three';
import { CatGoingOutGame } from '../src/game.ts';
import { WORLD_METRICS } from '../src/geometry.ts';
import { initUiStage } from '../src/display/ui-stage.ts';
import { preloadYuziGlb } from '../src/yuzi-glb.ts';
import config from '../configs/game.json';

const hz = 60;
const keys = { left: 'wallLeft', right: 'wallRight', up: 'wallUp', down: 'dropWall' };
const labels = ['左前', '右前', '左后', '右后'];
const top = WORLD_METRICS.WALL_TOP_Y;
const round = n => Math.round(n * 100000) / 100000;

// 以绑定姿势的四个掌区选择真实顶点。脚底取蒙皮后最低点；中心取贴近掌底的同一批顶点。
function makePawProbe(cat) {
  const patches = labels.map(() => []);
  cat.root.traverse(node => {
    if (!node.isSkinnedMesh) return;
    const pos = node.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > 0.13) continue;
      const side = Number(pos.getX(i) > 0);
      const end = Number(pos.getZ(i) > 0);
      patches[2 * end + side].push({ node, i, y });
    }
  });
  const point = new THREE.Vector3();
  const bounds = patches.map(p => {
    if (!p.length) throw new Error('找不到柚子掌底蒙皮顶点');
    return Math.min(...p.map(v => v.y)) + 0.018;
  });
  return supportY => patches.map((patch, k) => {
    let low = Infinity, x = 0, y = 0, z = 0, count = 0;
    for (const v of patch) {
      v.node.getVertexPosition(v.i, point).applyMatrix4(v.node.matrixWorld);
      low = Math.min(low, point.y);
      if (v.y <= bounds[k]) { count++; x += point.x; y += point.y; z += point.z; }
    }
    return { paw: labels[k], gap: round(low - supportY), center: [x, y, z].map(n => round(n / count)), points: patch.length };
  });
}

export async function createWallGaitTake({ width = 960, height = 540, level = 5, enterWall = level === 5 } = {}) {
  const surface = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: surface, antialias: true });
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (!(await preloadYuziGlb(anisotropy))) throw new Error('柚子 GLB 加载失败');

  let join = false, buttons = [], tick = -120;
  const noop = () => false;
  const input = new Proxy({ platform: 'pc', horizontal: () => 0, wasPressed: action => join && action === 'jumpWall', presses: () => buttons }, {
    get: (object, key) => object[key] ?? noop,
  });
  const stage = document.getElementById('ui-stage') ? null : initUiStage(document.body);
  const scene = new THREE.Scene();
  const chase = new THREE.PerspectiveCamera(46, width / height, 0.25, 220);
  const game = new CatGoingOutGame(scene, chase, config, input, { onToast() {}, onHudUpdate() {} }, { initialCatId: 'yuzi', maxAnisotropy: anisotropy });
  game.setHostMuted(true);
  await game.preloadMarketProps(anisotropy);
  game.startRun(level);
  if (!game.cat.isGlbBacked || game.getActiveCatId() !== 'yuzi') throw new Error('实录实例未安装柚子蒙皮');
  const pawProbe = makePawProbe(game.cat);
  for (let i = 0; i < 300 && game.startCountdownTimer > 0; i++) game.update(1 / hz);
  if (game.startCountdownTimer > 0) throw new Error('关卡倒数未结束');
  // 实例静音，仅替换音频时钟的时间源；输入队列、判定、速度、位移、动画、镜头都从 update 运行。
  game.audio.wallTime = eventTime => eventTime === undefined ? tick / hz : eventTime / 1000;
  const camera = chase.clone();
  const target = new THREE.Vector3();
  const final = document.createElement('canvas');
  final.width = width;
  final.height = height;
  const ctx = final.getContext('2d');
  const hits = [];
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER);

  let previousY = game.catY;
  let dropping = false;
  function step() {
    tick++;
    buttons = [];
    previousY = game.catY;
    const run = game.wallRun;
    const cursor = run?.cursor;
    const note = run?.notes[cursor];
    const press = note && tick === Math.round(note.time * hz);
    if (press) buttons.push({ action: keys[note.key], time: tick / hz * 1000 });
    join = tick === 0 && enterWall;
    game.update(1 / hz);
    if (game.phase !== 'playing' || game.stunned || game.caught) throw new Error(`第 ${tick} 帧脱离预定跑动流程`);
    if (press && note.key === 'down') {
      if (cursor !== run.notes.length - 1 || game.onWall || game.wallRun) throw new Error(`第 ${tick} 帧末拍下墙失败`);
      dropping = true;
    } else if ((join || run) && !game.onWall) {
      throw new Error(`第 ${tick} 帧未进入或提前离开墙头`);
    } else if (press && run.cursor !== cursor + 1) {
      throw new Error(`第 ${tick} 帧未命中 ${note.key}`);
    }
    if (press) hits.push({ tick, key: note.key });
    if (!game.transitionActive) dropping = false;
  }

  function movementLabel(lift) {
    if (dropping) return '末拍下墙';
    if (!game.onWall) return game.guideTimeScale < 1 ? `首关教学 · ${game.guideTimeScale.toFixed(1)} 倍` : '地面常速';
    if (game.transitionActive) return '跃上墙顶';
    const last = hits.at(-1);
    if (!last) return '墙头起步';
    if (last.key === 'up' && last.tick === tick) return '起跳';
    if (lift > 0.01) return game.catY >= previousY ? '跳栏 · 上升' : '跳栏 · 下落';
    if (last.key === 'up') return '落地续跑';
    return last.key === 'left' ? '命中左移' : '命中右移';
  }

  function frame({ pixels = true, chaseHud = false } = {}) {
    scene.updateMatrixWorld(true);
    const support = game.onWall ? top : 0;
    const paws = pawProbe(support);
    if (game.gait?.sample) {
      ['fl', 'fr', 'bl', 'br'].forEach((key, i) => {
        const offset = new THREE.Vector3();
        game.gait.sample(key, offset);
        paws[i].gaitOffset = offset.toArray().map(round);
      });
    }
    const lift = Math.max(0, game.catY - support);
    const state = { tick, time: tick / hz, phase: game.phase, wall: game.wallSide, guide: game.guideState.step, timeScale: game.guideTimeScale, x: round(game.catX), y: round(game.catY), z: round(game.catZ), speed: round(game.speed), boost: game.wallBoost, combo: game.wallCombo, morph: round(game.snakeMorph), jumpAt: game.wallRun?.jumpAt ?? null, hurdles: game.wallObstacles.filter(o => o.active).map(o => ({ visible: o.mesh.visible, time: o.contactTime, passed: o.hit, dz: round(o.z - game.catZ) })), paws };
    if (!pixels) return { state };
    if (chaseHud) {
      // 此页由测试独占。留住渲染面当帧像素，让宿主在同一固定帧读取真实 DOM 节拍条。
      renderer.setViewport(0, 0, width, height);
      renderer.render(scene, chase);
      ctx.drawImage(surface, 0, 0);
      if (!final.isConnected) {
        final.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none';
        document.body.prepend(final);
      }
      return { state };
    }
    // 近景沿当前追尾镜头的水平朝向，绕向街道一侧并降低仰角。原机位另在同帧右上角绘制。
    const rear = Math.atan2(chase.position.x - game.catX, chase.position.z - game.catZ) + 0.83;
    const distance = 3.0 + lift * 0.45;
    target.set(game.catX, game.catY + 0.57 - lift * 0.17, game.catZ + 0.03);
    camera.copy(chase);
    camera.position.set(target.x + Math.sin(rear) * distance, target.y + distance * 0.28, target.z + Math.cos(rear) * distance);
    camera.fov = 37;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    renderer.setViewport(0, 0, width, height);
    renderer.render(scene, camera);
    ctx.drawImage(surface, 0, 0);
    const w = Math.round(width * 0.22), h = Math.round(w * height / width), margin = 10;
    renderer.setViewport(0, 0, w, h);
    renderer.shadowMap.autoUpdate = false;
    renderer.render(scene, chase);
    renderer.shadowMap.autoUpdate = true;
    ctx.fillStyle = '#fff';
    ctx.fillRect(width - w - margin - 2, margin - 2, w + 4, h + 4);
    ctx.drawImage(surface, 0, height - h, w, h, width - w - margin, margin, w, h);
    const tag = movementLabel(lift);
    ctx.font = '600 19px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(26,29,30,0.83)';
    ctx.fillRect(12, 12, ctx.measureText(tag).width + 24, 35);
    ctx.fillStyle = '#fff';
    ctx.fillText(tag, 24, 36);
    ctx.font = '600 13px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(26,29,30,0.77)';
    ctx.fillRect(width - w - margin, margin + h - 21, 70, 21);
    ctx.fillStyle = '#fff';
    ctx.fillText('原追尾镜头', width - w - margin + 3, margin + h - 6);
    return { state, image: final.toDataURL('image/jpeg', 0.96).split(',')[1] };
  }
  return { step, frame, hits, gpu, dispose() { final.remove(); game.dispose(); stage?.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };
}
