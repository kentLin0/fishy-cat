// 在本地 Vite 游戏页面导入并调用 runMarketChecks()；独立世界、手动步进，不写玩家存档。
import * as THREE from 'three';
import { CatGoingOutGame } from '../src/game.ts';
import { WALL_WINDOW } from '../src/sfx.ts';
import config from '../configs/game.json';

export function runMarketChecks() {
  let axis = 0, wallet = 0, cleared = 0, failures = 0;
  const credits = [], wins = [], deliveries = [];
  let lastHud, deliveryInFlight = false;
  const results = [];
  const verify = (ok, name) => { if (!ok) throw new Error(name); results.push(name); };
  const idle = () => false;
  let clock = 0;
  const pending = [];
  const input = new Proxy({
    platform: 'pc', horizontal: () => axis, presses: () => pending,
    wasPressed: action => pending.some(p => p.action === action),
    queuePress: action => pending.push({ action, time: clock * 1000 }),
  }, { get: (obj, key) => obj[key] ?? idle });
  const camera = new THREE.PerspectiveCamera(48, 0.75, 0.1, 250);
  const g = new CatGoingOutGame(new THREE.Scene(), camera, config, input, {
    onToast() {},
    onHudUpdate(hud) {
      lastHud = hud;
      if (hud.bankDelivery) deliveries.push(hud.bankDelivery);
    },
    onFishEarned(delta, score, mode, level) { wallet += delta; credits.push([delta, score, mode, level]); },
    onLevelCleared(level, score, ms) { cleared++; wins.push({ level, score, ms }); },
    isBankDeliveryInFlight: () => deliveryInFlight,
    onRunFinished() { failures++; },
  });
  g.setHostMuted(true);
  const frame = () => g.update(1 / 60, clock * 1000);
  const frames = n => { for (let i = 0; i < n; i++) frame(); };
  const until = (pred, max) => { for (let i = 0; i < max && !pred(); i++) frame(); return pred(); };
  const start = level => { axis = 0; g.returnToTitle(); g.startRun(level); until(() => g.startCountdownTimer <= 0, 180); };
  const snap = () => g.getProbeSnapshot(720, 960, 1).game;
  try {
    start(1); axis = -1;
    verify(until(() => g.guideState.step === 'chain_choice', 400), '首关实际靠左偷鱼后出现双路线引导');
    axis = 1;
    verify(until(() => g.fishStolen === 2, 420) && snap().levelFishEaten === 2 && snap().chasingCount === 2, '不碰跳墙键也能在第二摊连偷并招来两名追兵');
    verify(wallet === 0 && g.phase === 'playing' && snap().bankedFish === 0 && lastHud.carriedFish === 2, '地面连偷只增加嘴里的鱼，未送回、未过关、未入账');
    // 橘猫嘴里最多同时叼 2 件食物（鱼或面包）：叼满 2 件后经过鱼摊不再起跳、不再偷到第三条。
    const fullStall = g.stalls.find(s => s.kind === 'fish' && s.intact);
    const fullSpilled = g.spilledStalls;
    g.catX = fullStall.side === 'left' ? -3.2 : 3.2; g.catZ = fullStall.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.loot.count === 2 && g.fishStolen === 2 && g.spilledStalls === fullSpilled && g.tableLeapStage === 'none', '嘴里叼满 2 件食物后经过鱼摊不再起跳');
    axis = 0;
    // 只缩短测试等待，保留游戏的超时、入账与排行榜上报路径。
    verify(snap().timeLimitSec === 60, '首关限时为 60 秒');
    g.timeRemaining = 0.05; g.elapsedMs = 59950; g.update(0.1); frames(60);
    verify(g.phase === 'gameover' && g.caughtKind === 'timeout' && cleared === 0 && failures === 1 && Math.abs(g.elapsedMs - 60000) < 0.1, '地面偷够鱼但一条未送回，60 秒到点失败');
    verify(wallet === 2 && credits.length === 1 && credits[0].join() === '2,2,stage,1', '超时结算只入账一次，嘴里保住的鱼照常计入钱包');

    start(2);
    const fish = g.stalls.find(s => s.kind === 'fish');
    const bread = g.stalls.find(s => s.kind === 'bakery');
    g.completeTableFishSnatch(fish); g.completeTableFishSnatch(bread);
    const collision = (c, wall = false) => {
      g.guideState.active = false; g.onWall = wall; g.wallSide = wall ? 'right' : 'none'; g.catX = wall ? 5.45 : 0; g.catY = wall ? 3 : 0;
      g.transitionActive = false; g.tableLeapStage = 'none'; g.chaserHitGrace = 0;
      c.x = g.catX; c.z = g.catZ; c.age = 10; c.mode = 'pursuit'; g.updateChasers(0.016);
    };
    const first = g.chasers[0], second = g.chasers[1];
    // 两人同时够得着猫，第一人拿回栈顶，第二人保留自己的仇恨。
    second.mode = 'pursuit'; second.x = 5.45; second.z = g.catZ; second.age = 10;
    collision(first, true);
    verify(first.recoveredItem === 'bread' && first.mode === 'settled' && second.mode === 'pursuit' && g.activeChaserCount === 1 && g.loot.top === 'fish', '重叠抓捕仅扣一件：第一人拿面包退出，第二人仍追');
    verify(g.hate === config.hatePerFish * 0.65 && g.onWall && !g.stunned, '墙上丢面包只移除一人的仇恨');
    collision(second, true);
    verify(second.recoveredItem === 'fish' && second.mode === 'settled' && !g.loot.count && g.onWall && !g.stunned && g.phase === 'playing', '墙上丢普通鱼，商贩带鱼停步，猫仍在墙上');
    g.chaserHitGrace = 0; g.updateChasers(0.016);
    verify(g.hate === 0 && g.activeChaserCount === 0 && g.phase === 'playing', '最后一名退出后仇恨归零，停下的人不能再抓猫');
    const thirdStall = g.stalls.find(s => s.kind === 'fish' && s.intact);
    g.provokeStall(thirdStall); collision(g.chasers.at(-1), true);
    verify(g.phase === 'gameover' && failures === 2 && wallet === 2, '空嘴被另一名追兵抓到才死亡');
    start(5);
    const golden = g.stalls.find(s => s.isGoldenFish);
    g.completeTableFishSnatch(golden);
    const [angry, partner] = g.chasers;
    verify(angry !== partner && angry.view.rig !== partner.view.rig && angry.z !== partner.z && g.activeChaserCount === 2 && g.loot.count === 1 && g.fishStolen === 1, '同摊两位老板各从原位起追，金鱼只叼走一件');
    g.updateChasers(0.46);
    angry.x = g.catX; angry.z = g.catZ + 1; angry.anger = 1;
    partner.x = g.catX; partner.z = g.catZ + 4;
    g.provokeStall(g.stalls.find(s => s.kind === 'fruit'));
    verify(g.chasers.length === 3 && g.produceThrows[0]?.target === angry && g.loot.fishValue === 2, '两位鱼摊老板中只有较近的一位被滚橙瞄准');
    partner.x = 0; partner.z = g.catZ; partner.age = 10; // 二人同帧都够得着；保护窗只允许一次抢回。
    collision(angry); g.updateProduceThrows(1, g.chaserVisuals);
    verify(angry.mode === 'settled' && angry.recoveredItem === 'gold' && angry.anger === 0 && partner.mode === 'pursuit' && g.activeChaserCount === 1 && !g.loot.count && g.loot.fishValue === 0, '金鱼一次扣两条，仅退出一人；同摊另一人仍追，飞行中的橙子不能重新激怒已退出者');
    collision(partner);
    verify(g.phase === 'gameover' && g.caughtKind === 'vendor', '同摊第二位老板仍能独立抓住空嘴的猫');
    start(2); g.loot.push('bread'); g.loot.push('gold');
    g.timeRemaining = 0.01; g.update(0.02);
    verify(g.phase === 'gameover' && g.caughtKind === 'timeout' && wallet === 4, '超时只持金鱼与面包仍失败：金鱼计二、面包计零');

    // 水果摊与蔬菜摊不占食物槽位；嘴里叼满 2 件食物（鱼或面包）才禁上鱼摊/面包摊，被抢回或电晕掉食物后立刻恢复可上桌。
    start(2);
    const veg1 = g.stalls.find(s => s.kind === 'veggie' && s.intact);
    const fruit1 = g.stalls.find(s => s.kind === 'fruit' && s.intact);
    g.catX = veg1.side === 'left' ? -3.2 : 3.2; g.catZ = veg1.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '空嘴先上蔬菜摊');
    g.completeTableFishSnatch(veg1);
    g.catX = fruit1.side === 'left' ? -3.2 : 3.2; g.catZ = fruit1.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '接着上水果摊也不限制次数');
    g.completeTableFishSnatch(fruit1);
    const foodFish = g.stalls.find(s => s.kind === 'fish' && s.intact);
    const foodBread = g.stalls.find(s => s.kind === 'bakery' && s.intact);
    g.catX = foodFish.side === 'left' ? -3.2 : 3.2; g.catZ = foodFish.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '跳过多次蔬果摊后仍可正常上鱼摊');
    g.completeTableFishSnatch(foodFish);
    g.completeTableFishSnatch(foodBread);
    verify(g.loot.count === 2, '此时嘴里已叼满 1 鱼 + 1 面包');
    const blockedFish = g.stalls.find(s => s.kind === 'fish' && s.intact);
    const blockedBread = g.stalls.find(s => s.kind === 'bakery' && s.intact);
    const allowedFruit = g.stalls.find(s => s.kind === 'fruit' && s.intact);
    for (const s of [blockedFish, blockedBread]) {
      g.catX = s.side === 'left' ? -3.2 : 3.2; g.catZ = s.z; g.transitionActive = false; g.tableLeapStage = 'none';
      frame();
      verify(s.intact && g.tableLeapStage === 'none', `叼满 2 件食物后经过 ${s.kind} 不再起跳`);
    }
    g.catX = allowedFruit.side === 'left' ? -3.2 : 3.2; g.catZ = allowedFruit.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '嘴里叼满 2 件食物时仍可上水果摊扔橙子');
    g.tableLeapStage = 'none';
    // 被商贩抢回面包后（takeChaserHit），无需上墙即可继续上鱼摊
    g.takeChaserHit();
    verify(g.loot.count === 1, '被追击商贩拿走面包后嘴里剩 1 件');
    g.catX = blockedFish.side === 'left' ? -3.2 : 3.2; g.catZ = blockedFish.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '食物被抢回后无需上墙即可继续上鱼摊');
    g.completeTableFishSnatch(blockedFish);
    verify(g.loot.count === 2, '再次叼满 2 件食物');
    // 触电被电晕也会掉落顶部食物并腾出槽位
    g.triggerWallElectrocution('left');
    verify(g.loot.count === 1 && g.electrocuted === true, '触电被电晕后掉落嘴里最后 1 件食物');
    g.electrocuted = false; g.stunned = false;
    g.catX = blockedBread.side === 'left' ? -3.2 : 3.2; g.catZ = blockedBread.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '触电掉鱼后无需上墙即可继续上食物摊');
    // 其他猫（如栗子上限 3 件）同样按嘴里食物数量判断
    g.setCat('lizi', false);
    g.completeTableFishSnatch(blockedBread);
    const extraFish = g.stalls.find(s => s.kind === 'fish' && s.intact);
    g.catX = extraFish.side === 'left' ? -3.2 : 3.2; g.catZ = extraFish.z; g.transitionActive = false; g.tableLeapStage = 'none';
    frame();
    verify(g.tableLeapStage === 'up', '切换到栗子（上限 3 件）在持有 2 件时仍可继续上桌');
    g.setCat('yuzi', false);

    // 固定外部音频时钟，通过逐帧输入队列运行真实移动、横栏、追兵和离墙流程。
    g.audio.wallTime = stamp => stamp === undefined ? clock : stamp / 1000;
    const actions = { left: 'wallLeft', right: 'wallRight', up: 'wallUp', down: 'dropWall' };
    const stepAt = (time, action) => {
      clock = time;
      if (action) input.queuePress(action);
      frame();
      pending.length = 0;
    };
    const playTo = (time, action) => {
      while (clock + 1 / 60 < time - 1e-8) stepAt(clock + 1 / 60);
      stepAt(time, action);
    };
    const enter = () => {
      stepAt(0, 'jumpWall');
      if (!g.wallRun) throw new Error('上墙输入未开启谱面');
      return g.wallRun.notes;
    };
    const hit = note => playTo(note.time, actions[note.key]);
    let previousSpacing = Infinity;
    for (let level = 0; level <= 10; level++) {
      if (level) start(level);
      else { g.returnToTitle(); g.startEndlessRun(); until(() => g.startCountdownTimer <= 0, 180); }
      g.loot.push('fish');
      const notes = enter();
      const spacing = notes[1].time - notes[0].time;
      verify(level < 2 || spacing < previousSpacing, `第 ${level} 关相邻箭头间隔符合关卡速度`);
      previousSpacing = spacing;
      const bars = g.wallObstacles.filter(o => o.active);
      const ups = notes.filter(n => n.key === 'up');
      verify(bars.length === ups.length && ups.every(n => bars.some(o => o.mesh.visible && o.side === g.wallSide && Math.abs(o.contactTime - n.time - 0.34) < 1e-6)), `${level || '无限'}关横栏与谱面逐一同步`);
      notes.slice(0, -1).forEach(hit);
      verify(g.wallCombo === notes.length - 1 && g.wallBoost, `${level || '无限'}关踩拍连击、跨栏、加速`);
      hit(notes.at(-1));
      verify(!g.onWall && !g.stunned && !g.wallRun && until(() => !g.transitionActive && g.catY === 0, 45), `${level || '无限'}关按中末拍平稳落地`);
      verify(snap().bankedFish === 1 && snap().carriedFish === 0, `${level || '无限'}关按中末拍都存鱼`);
    }

    start(10);
    const patterns = new Set();
    for (let visit = 0; visit < 4; visit++) {
      const notes = enter();
      verify(notes.length >= 5 && notes.at(-1).key === 'down' && notes.slice(0, -1).every(n => n.key !== 'down'), `第 ${visit + 1} 套谱面至少五箭且只有末拍下墙`);
      patterns.add(notes.map(n => n.key).join(','));
      notes.forEach(hit);
      verify(!g.stunned && !g.onWall && until(() => !g.transitionActive, 45) && snap().bankedFish === 0 && g.phase === 'playing', `第 ${visit + 1} 次空嘴上墙打完一轮后退出，不计送鱼`);
    }
    verify(patterns.size === 4, '连续上墙轮换四套谱面');

    start(10);
    for (let visit = 0; visit < 2; visit++) {
      enter().forEach(hit);
      until(() => !g.transitionActive, 45);
    }
    g.loot.push('fish');
    const doubleJump = enter();
    const jumpBars = g.wallObstacles.filter(o => o.active);
    const firstUp = doubleJump.findIndex(n => n.key === 'up');
    const secondUp = doubleJump.findIndex((n, i) => n.key === 'up' && i > firstUp);
    doubleJump.slice(0, firstUp).forEach(hit);
    playTo(doubleJump[firstUp].time - 1 / 60);
    const beforeLag = clock;
    for (const note of doubleJump.slice(firstUp, secondUp + 1)) {
      pending.push({ action: actions[note.key], time: note.time * 1000 });
    }
    clock = doubleJump[secondUp].time + 0.35;
    g.update(clock - beforeLag, clock * 1000);
    pending.length = 0;
    verify(g.onWall && !g.stunned && jumpBars.length === 2 && jumpBars.every(o => o.hit), '双跳谱两次 ↑ 与其间按键同帧消费，两条真实横栏都按各自起跳时刻越过');
    doubleJump.slice(secondUp + 1).forEach(hit);
    verify(!g.onWall && !g.stunned && snap().bankedFish === 1 && !snap().carriedFish, '长帧双跳结束后仍可命中末拍送回鱼');

    const finalBeat = () => {
      start(10);
      g.loot.push('fish');
      const notes = enter();
      if (notes.map(n => n.key).join(',') !== [...patterns][0]) throw new Error('重开未恢复首谱');
      notes.slice(0, -1).forEach(hit);
      return notes.at(-1).time;
    };
    for (const offset of [-WALL_WINDOW, 0, WALL_WINDOW]) {
      playTo(finalBeat() + offset, 'dropWall');
      verify(!g.onWall && !g.stunned && !g.wallRun, `窗口内 ${Math.round(offset * 1000)} 毫秒按中末拍正常下墙`);
    }
    const missed = finalBeat();
    playTo(missed + WALL_WINDOW);
    verify(g.onWall && !g.stunned, '末拍窗口包含晚按边界');
    playTo(missed + WALL_WINDOW + 0.001);
    verify(!g.onWall && g.stunned && !g.wallRun && until(() => g.catY === 0, 45) && g.stunned && snap().bankedFish === 0 && g.loot.top === 'fish', '漏按末拍自动落地眩晕，嘴里的鱼仍可下次再送');
    const early = finalBeat();
    playTo(early - WALL_WINDOW - 0.001, 'dropWall');
    verify(!g.onWall && g.stunned && !g.wallRun && snap().bankedFish === 0 && g.loot.top === 'fish', '早于末拍窗口下墙会晕，未送回也不扣鱼');
    start(2); g.loot.push('fish'); enter(); playTo(0.05, 'dropWall');
    verify(!g.onWall && g.stunned, '刚离地便主动下墙同样眩晕');
    start(2); g.loot.push('fish'); const wrong = enter(); playTo(wrong[0].time, 'wallRight');
    verify(!g.onWall && g.stunned && !snap().bankedFish && g.loot.top === 'fish', '按错方向眩晕，未计送鱼');
    start(2); g.loot.push('fish'); const skip = enter(); hit(skip[0]); playTo(skip[1].time + WALL_WINDOW + 0.001);
    verify(g.onWall && !g.wallBoost && !g.wallCombo, '漏左右拍失去加速，继续留在墙上');
    playTo(skip.find(n => n.key === 'up').time + 0.35);
    verify(!g.onWall && g.stunned && g.wallObstacles.every(o => !o.mesh.visible) && !snap().bankedFish && g.loot.top === 'fish', '漏跳真实横栏，跌落眩晕并清场，鱼仍在嘴里');

    start(5);
    g.completeTableFishSnatch(g.stalls.find(s => s.kind === 'fish' && !s.isGoldenFish));
    const chaser = g.chasers[0];
    chaser.mode = 'pursuit'; chaser.age = 10;
    enter();
    chaser.x = g.catX; chaser.z = g.catZ + 6;
    const initialGap = chaser.z - g.catZ;
    playTo(0.3);
    verify(chaser.mode === 'pursuit' && chaser.z - g.catZ < initialGap, '准备口令期间商贩按自身速度追近，不固定距离');

    // 同一批鱼的原摊主全程保持追击。只将追兵放到队尾以便重现两个独立的落地抓捕。
    start(5);
    g.completeTableFishSnatch(g.stalls.find(s => s.isGoldenFish));
    g.completeTableFishSnatch(g.stalls.find(s => s.kind === 'bakery'));
    const pursuers = g.chasers.slice();
    pursuers.forEach((c, i) => { c.mode = 'pursuit'; c.z = g.catZ + 55 + i * 3; });
    const originalHate = g.hate;
    const walletBeforeBank = wallet, deliveriesBeforeBank = deliveries.length;
    enter().forEach(hit);
    verify(lastHud.bankedFish === 2 && lastHud.carriedFish === 0 && g.loot.top === 'bread' && wallet === walletBeforeBank, '未达标时整条金鱼送回，面包留在嘴里，暂未入账');
    verify(g.activeChaserCount === pursuers.length && pursuers.every(c => g.chasers.includes(c) && c.mode === 'pursuit') && g.hate === originalHate, '存鱼不清除本批原摊主、追击状态或仇恨');
    until(() => !g.transitionActive, 45);
    const delivery = deliveries.at(-1);
    verify(deliveries.length === deliveriesBeforeBank + 1 && delivery.count === 2 && delivery.total === 2 && Number.isFinite(delivery.originX) && Number.isFinite(delivery.originY), '送回金鱼只触发一次从猫嘴飞入篮子的两条鱼提示');
    collision(pursuers[0]);
    verify(pursuers[0].mode === 'settled' && pursuers[0].recoveredItem === 'bread' && g.phase === 'playing' && snap().bankedFish === 2 && !g.loot.count && g.activeChaserCount === pursuers.length - 1, '首次抓捕以最后一块面包抵挡，仅该追兵退出，已存鱼安全');
    collision(pursuers[1]);
    verify(g.phase === 'gameover' && g.caughtKind === 'vendor' && wallet === walletBeforeBank + 2, '空嘴再次被抓立即结束，仅已存金鱼入账');

    start(6);
    g.loot.push('fish'); enter().forEach(hit);
    until(() => !g.transitionActive, 45);
    g.loot.push('gold'); g.loot.push('bread'); g.timeRemaining = 0.008; g.elapsedMs = 59992;
    frame(); frames(4);
    verify(g.phase === 'gameover' && snap().bankedFish === 1 && snap().carriedFish === 2 && credits.at(-1).join() === '3,3,stage,6', '超时入账等于篮中与嘴里的净鱼，面包不入账');

    const walletBeforeWin = wallet, creditsBeforeWin = credits.length;
    start(2); g.loot.push('gold');
    const victory = enter(); victory.slice(0, -1).forEach(hit);
    const last = victory.at(-1); playTo(last.time - 1/60);
    g.timeRemaining = 0.02; g.elapsedMs = 59980;
    hit(last);
    const lockedTime = g.elapsedMs, clearBeforeLanding = cleared;
    verify(lastHud.bankedFish === 2 && !g.onWall && !g.stunned && g.transitionActive && g.catY > 0, '截止前按中目标末拍锁定成功，保留实际下墙弧线');
    frames(8);
    verify(g.phase === 'playing' && g.elapsedMs === lockedTime && g.catY > 0, '下墙途中跨过截止时间，停表且不会改判失败');
    verify(until(() => g.phase === 'levelclear', 100) && g.catY === 0 && cleared === clearBeforeLanding + 1 && Math.abs(wins.at(-1).ms - lockedTime) <= 1, '本次下墙落地便通关，速通成绩等于末拍锁定用时');
    frames(180);
    verify(wallet === walletBeforeWin + 2 && credits.length === creditsBeforeWin + 1 && cleared === clearBeforeLanding + 1 && credits.at(-1).join() === '2,2,stage,2', '庆祝与停留均不重复结算');
    for (const offsetMs of [-1, 0, 1]) {
      start(2); g.loot.push('gold');
      const notes = enter(); notes.slice(0, -1).forEach(hit);
      const deadline = Math.round(notes.at(-1).time * 1000);
      playTo((deadline - 20) / 1000);
      g.timeRemaining = 0.02; g.elapsedMs = 59980;
      clock = (deadline + 30) / 1000;
      pending.push({ action: 'dropWall', time: deadline + offsetMs });
      g.update(0.05, deadline + 30);
      pending.length = 0;
      frames(55);
      const expectedWin = offsetMs <= 0;
      verify(expectedWin ? g.phase === 'levelclear' && g.clearTimeMs === 60000 + offsetMs && g.loot.bankedFish === 2
        : g.phase === 'gameover' && g.caughtKind === 'timeout' && g.loot.bankedFish === 0 && g.loot.fishValue === 2,
        `归零的长帧内，用按键时刻判定截止${offsetMs}毫秒的末拍`);
    }
    g.restartRun();
    verify(snap().bankedFish === 0 && snap().carriedFish === 0 && !g.levelClearPending && g.phase === 'playing', '重玩清空鱼篮、嘴里物品和待结算状态');

    const lighting = () => {
      const lights = [];
      g.scene.traverseVisible(o => { if (o.isLight) lights.push([o.uuid, o.intensity]); });
      return lights;
    };
    let baseLights;
    for (const flightFrames of [0, 24, 60]) {
      start(10);
      baseLights = lighting();
      for (let i = 0; i < 7; i++) g.loot.push('fish');
      deliveryInFlight = flightFrames > 0;
      enter().forEach(hit);
      const locked = g.elapsedMs;
      frames(flightFrames);
      verify(!g.finaleCutsceneActive, `飞鱼未齐或尚未落稳时不切走终章 HUD（飞行 ${flightFrames} 帧）`);
      deliveryInFlight = false;
      until(() => !g.transitionActive, 25);
      frames(2);
      verify(g.finaleCutsceneActive && g.elapsedMs === locked, `末条飞鱼到齐且落稳后两帧内进猫洞，成绩不动（飞行 ${flightFrames} 帧）`);
      verify(lighting().map(([id]) => id).join() === baseLights.map(([id]) => id).join(), '进洞不会新增灯光触发全场材质重新编译');
    }
    frames(100);
    g.returnToTitle();
    verify(JSON.stringify(lighting()) === JSON.stringify(baseLights), '回到首页后所有场景灯恢复过场前的亮度');
    return results;
  } finally { g.dispose(); }
}

// 检查异步到达前已存在的摊位，以及之后新建、复用的玩法挂点。
export async function runMarketModelChecks() {
  const results = [];
  const check = (value, name) => { if (!value) throw new Error(name); results.push(name); };
  const input = new Proxy({}, { get: () => () => false });
  const game = new CatGoingOutGame(new THREE.Scene(), new THREE.PerspectiveCamera(), config, input, {
    onToast() {}, onHudUpdate() {},
  });
  const visibleProps = root => {
    const names = [];
    root.traverseVisible(node => { if (node.name.startsWith('glb-')) names.push(node.name.slice(4)); });
    return names;
  };
  try {
    game.setHostMuted(true);
    game.startRun(5);
    const stall = kind => game.stalls.find(s => s.kind === kind);
    const fish = stall('fish'), bread = stall('bakery');
    const auraCount = root => { let n = 0; root.traverseVisible(o => { if (o.name === 'gold-fish-aura') n++; }); return n; };
    await game.preloadMarketProps(4);
    for (const [kind, items] of Object.entries({ fruit: ['orange'], veggie: ['celery', 'leaf'], bakery: ['bread'] })) {
      const names = visibleProps(stall(kind).stallRig.root);
      check(items.every(item => names.includes(item)), `${kind} 货盘上的成品已加载`);
    }
    let post;
    for (const golden of [false, true, false, true]) {
      game.fishStallSpawnCounter = golden ? 2 : 0;
      game.placeStall(fish, fish.z);
      const active = visibleProps(fish.stallRig.stolenFish);
      check(active.join() === (golden ? 'gold' : 'fish') && auraCount(fish.stallRig.root) === Number(golden), `同一摊位只展示${golden ? '带光晕的金鱼' : '不发光的蓝鱼'}`);
      check(fish.vendorRig.root.visible && fish.vendorRig.root.parent === game.scene && (golden ? fish.partner?.vendorRig.root.parent === game.scene && (!post || fish.partner === post) : !fish.partner && !post?.vendorRig.root.parent), `同一摊位复用后只保留${golden ? '两位' : '一位'}在场老板`);
      if (golden) post = fish.partner;
    }
    game.completeTableFishSnatch(fish);
    const [owner, mate] = game.chasers, old = [fish.vendorRig, post.vendorRig];
    const { preloadCoreVendorGlbs } = await import('../src/vendor-glb.ts');
    await preloadCoreVendorGlbs(4);
    while (game.upgradeVendorsToGlb(1)) { /* 生产热加载每次最多换一人。 */ }
    check([owner, mate].every((c, i) => c.view.rig === c.visualHome.vendorRig && c.view.rig.isGlbBacked && c.view.rig.root.position.z === c.z && (old[i] === c.view.rig || !old[i].root.parent)), '双老板热加载保留各自的模型、位置和追击身份');
    game.updateMouthFish(0.4);
    check(!auraCount(fish.stallRig.root) && visibleProps(game.cat.mouthFish).join() === 'gold' && auraCount(game.cat.mouthFish) === 1 && game.loot.fishValue === 2, '桌面光晕随偷取消失，嘴里只有一件带光金鱼，计两条');
    game.completeTableFishSnatch(bread);
    game.updateMouthFish(0.4);
    check(visibleProps(game.cat.mouthBread).join() === 'bread' && !game.cat.mouthFish.visible, '叼面包时隐藏金鱼');
    const target = game.chasers[0];
    target.x = game.catX; target.z = game.catZ + 1; target.mode = 'pursuit';
    for (const [kind, prop] of [['fruit', 'orange'], ['veggie', 'leaf']]) {
      game.provokeStall(stall(kind));
      const shot = game.produceThrows.at(-1);
      check(shot?.target === target && visibleProps(shot.mesh).join() === prop, `${kind} 触发实物投掷`);
      game.updateProduceThrows(1, game.chaserVisuals);
      game.showChaser(target, game.chaserVisuals, 0.016);
      check(visibleProps(target.view.attachment).join() === prop, `${prop} 命中后显示在追兵身上`);
    }
    target.mode = 'pursuit'; target.age = 10; target.z = game.catZ; target.x = game.catX;
    game.transitionActive = false; game.tableLeapStage = 'none'; game.chaserHitGrace = 0;
    game.updateChasers(0.016);
    game.showChaser(target, game.chaserVisuals, 0.016);
    game.updateMouthFish(0.4);
    check(visibleProps(target.view.attachment).join() === 'bread' && visibleProps(game.cat.mouthFish).join() === 'gold', '抓捕后面包转到摊主，猫重新叼着金鱼');
    game.placeStall(fish, game.catZ - 50, false);
    check(!owner.visualHome && !mate.visualHome && !post.vendorRig.root.parent && !auraCount(fish.stallRig.root) && game.chasers.includes(mate), '金鱼摊回收为普通摊：两人解除外观借用，旧追兵未被删除');
    game.returnToTitle(); game.startEndlessRun();
    check(!game.chasers.length && !game.chaserAtStall.size && !game.loot.count && !auraCount(game.cat.mouthFish) && game.stalls.every(s => Boolean(s.partner) === s.isGoldenFish), '重开无限模式清除旧追兵、嘴上光晕，按新摊位重新分配老板');
    game.returnToTitle(); game.startRun(1);
    check(game.stalls.every(s => !s.partner && !auraCount(s.stallRig.root)) && !post.vendorRig.root.parent, '无限返回普通关：所有金鱼光晕和第二位老板均已离场');
    game.returnToTitle(); game.startRun(10);
    const finalGold = game.stalls.find(s => s.isGoldenFish);
    game.completeTableFishSnatch(finalGold); game.restartRun();
    check(!game.chasers.length && !game.loot.count && finalGold.intact && finalGold.partner?.vendorRig.root.visible && auraCount(finalGold.stallRig.root) === 1, '原关重开：金鱼和两位岗位恢复，不继承旧追兵、货物');
    game.debugTriggerLevelClear(10);
    for (let frame = 0; frame < 60 && !game.finaleCutsceneActive; frame++) game.update(1 / 60);
    check(game.finaleCutsceneActive && !finalGold.vendorRig.root.visible && !finalGold.partner.vendorRig.root.visible && !auraCount(finalGold.stallRig.root), '终章过场同时清除两位老板与桌面光晕');
    return results;
  } finally { game.dispose(); }
}
