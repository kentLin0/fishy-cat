import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export * from './stage-mechanics.ts';
      export { wallChartPhrase, wallTickSeconds } from './sfx.ts';
      export { computeLevelClearStars, evaluateLevelClearStars, getLevelConfig, ENDLESS_LEVEL_CONFIG } from './levels.ts';
      export { evalBroomSwat } from './game.ts';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  loader: {
    '.ts': 'ts',
    '.glb': 'text',
    '.webp': 'text',
    '.png': 'text',
    '.jpg': 'text',
    '.m4a': 'text',
    '.mp3': 'text',
    '.wav': 'text',
    '.css': 'empty',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const mod = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const {
  STAGE_MECHANIC_TUNING,
  resolveStageMechanics,
  isEndlessBossWindow,
  computeEndlessBossSpawnLayout,
  computeEndlessBossPursuitSpeed,
  stepCatnipState,
  resolveBossAttackKind,
  isBossSkillSuperArmorState,
  isBossSkillInvincibleState,
  shouldSpawnStage10Boss,
  createSpringQuakeState,
  impulseSpringQuake,
  stepSpringQuake,
  wallChartPhrase,
  wallTickSeconds,
  computeLevelClearStars,
  evaluateLevelClearStars,
  getLevelConfig,
  evalBroomSwat,
} = mod;

test('关卡 1–10 机制解锁矩阵精确对齐策划节奏', () => {
  for (const lv of [1, 2]) {
    const m = resolveStageMechanics('stage', lv, 0);
    assert.equal(m.catnip, false);
    assert.equal(m.clothesline, false);
    assert.equal(m.vendorNet, false);
    assert.equal(m.bossAvailable, false);
    assert.equal(m.duskNightMarket, false);
  }

  const lv3 = resolveStageMechanics('stage', 3, 10);
  assert.equal(lv3.catnip, true);
  assert.equal(lv3.catnipBeforeTwinPatrol, false);
  assert.equal(lv3.clothesline, false);

  for (const lv of [4, 5]) {
    const m = resolveStageMechanics('stage', lv, 10);
    assert.equal(m.catnip, true);
    assert.equal(m.catnipBeforeTwinPatrol, true);
    assert.equal(m.clothesline, false);
  }

  const lv6 = resolveStageMechanics('stage', 6, 10);
  assert.equal(lv6.catnip, true);
  assert.equal(lv6.clothesline, true);
  assert.equal(lv6.clotheslineObstacle, false);
  assert.equal(lv6.vendorNet, false);

  const lv7 = resolveStageMechanics('stage', 7, 10);
  assert.equal(lv7.clothesline, true);
  assert.equal(lv7.clotheslineObstacle, false);
  assert.equal(lv7.vendorNet, true);

  const lv8 = resolveStageMechanics('stage', 8, 10);
  assert.equal(lv8.clothesline, true);
  assert.equal(lv8.clotheslineObstacle, true);
  assert.equal(lv8.vendorNet, true);

  const lv9 = resolveStageMechanics('stage', 9, 10);
  assert.equal(lv9.clotheslineObstacle, true);
  assert.equal(lv9.vendorNet, true);
  assert.equal(lv9.bossAvailable, false);
  assert.equal(lv9.duskNightMarket, false);

  const lv10 = resolveStageMechanics('stage', 10, 10);
  assert.equal(lv10.catnip, true);
  assert.equal(lv10.clothesline, true);
  assert.equal(lv10.clotheslineObstacle, true);
  assert.equal(lv10.vendorNet, true);
  assert.equal(lv10.bossAvailable, true);
  assert.equal(lv10.duskNightMarket, true);
});

test('无限模式 30s / 40s / 60s / 85s / 90s 阶段事件解锁与 40s 起总管持续追击', () => {
  assert.equal(STAGE_MECHANIC_TUNING.ENDLESS_BOSS_START_SEC, 40);
  assert.equal(isEndlessBossWindow(39.9), false);
  assert.equal(isEndlessBossWindow(40.0), true);
  assert.equal(isEndlessBossWindow(150.0), true);
  assert.equal(isEndlessBossWindow(240.0), true);

  assert.deepEqual(
    {
      catnip: resolveStageMechanics('endless', 0, 29.9).catnip,
      bossAvailable: resolveStageMechanics('endless', 0, 29.9).bossAvailable,
      stage: resolveStageMechanics('endless', 0, 29.9).endlessStage,
    },
    { catnip: false, bossAvailable: false, stage: 0 },
  );

  const at30 = resolveStageMechanics('endless', 0, 30);
  assert.equal(at30.catnip, true);
  assert.equal(at30.bossAvailable, false);
  assert.equal(at30.clothesline, false);
  assert.equal(at30.endlessStage, 1);

  const at399 = resolveStageMechanics('endless', 0, 39.9);
  assert.equal(at399.bossAvailable, false);
  assert.equal(at399.endlessStage, 1);

  const at40 = resolveStageMechanics('endless', 0, 40);
  assert.equal(at40.catnip, true);
  assert.equal(at40.bossAvailable, true);
  assert.equal(at40.clothesline, false);
  assert.equal(at40.endlessStage, 2);

  const at60 = resolveStageMechanics('endless', 0, 60);
  assert.equal(at60.bossAvailable, true);
  assert.equal(at60.clothesline, true);
  assert.equal(at60.clotheslineObstacle, false);
  assert.equal(at60.endlessStage, 3);

  const at85 = resolveStageMechanics('endless', 0, 85);
  assert.equal(at85.bossAvailable, true);
  assert.equal(at85.clotheslineObstacle, true);
  assert.equal(at85.vendorNet, false);
  assert.equal(at85.endlessStage, 3);

  const at90 = resolveStageMechanics('endless', 0, 90);
  assert.equal(at90.bossAvailable, true);
  assert.equal(at90.vendorNet, true);
  assert.equal(at90.endlessStage, 4);

  const at150 = resolveStageMechanics('endless', 0, 150);
  assert.equal(at150.bossAvailable, true);
  assert.equal(at150.endlessStage, 4);
});

test('无限模式 40s 三连重踏物理震动：三记波形清晰分离且递增', () => {
  assert.ok(
    STAGE_MECHANIC_TUNING.ENDLESS_BOSS_SPAWN_DELAY_SEC >
      STAGE_MECHANIC_TUNING.ENDLESS_BOSS_QUAKE_INTERVAL_SEC * 2 + 0.4,
    '第 3 记震地后需保留 >0.4s 余波窗口再现身，避免体感骤然突脸',
  );
  const q = createSpringQuakeState();
  const interval = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_QUAKE_INTERVAL_SEC;
  const impulses = [
    { at: 0, vy: -16.5, vpitch: -1.3 },
    { at: interval, vy: -20.5, vpitch: -1.65 },
    { at: interval * 2, vy: -24.5, vpitch: -2.02 },
  ];
  const wavePeaks = [];
  const dt = 1 / 60;
  let nextIdx = 0;
  let currentWindowMinY = 0;
  for (let frame = 0; frame < 140; frame++) {
    const t = frame * dt;
    if (nextIdx < impulses.length && t >= impulses[nextIdx].at - 1e-6) {
      if (nextIdx > 0) wavePeaks.push(Math.abs(currentWindowMinY));
      currentWindowMinY = 0;
      q.y *= 0.22;
      q.vy = 0;
      q.pitch *= 0.22;
      q.vpitch = 0;
      impulseSpringQuake(q, impulses[nextIdx].vy, impulses[nextIdx].vpitch);
      nextIdx++;
    }
    stepSpringQuake(q, dt);
    if (q.y < currentWindowMinY) currentWindowMinY = q.y;
  }
  wavePeaks.push(Math.abs(currentWindowMinY));
  assert.equal(wavePeaks.length, 3);
  assert.ok(wavePeaks[0] > 0.3, `第 1 记下沉震幅应显著 > 0.3，实际 ${wavePeaks[0]}`);
  assert.ok(wavePeaks[1] > wavePeaks[0], `第 2 记震幅应大于第 1 记 (${wavePeaks[1]} > ${wavePeaks[0]})`);
  assert.ok(wavePeaks[2] > wavePeaks[1], `第 3 记震幅应大于第 2 记 (${wavePeaks[2]} > ${wavePeaks[1]})`);
});

test('无限模式 40s 总管底端出生布局：横屏与手机竖屏均严格置于画面最下方之外', () => {
  const desktop = computeEndlessBossSpawnLayout(0);
  const mobile = computeEndlessBossSpawnLayout(1);

  assert.ok(desktop.spawnOffsetZ >= 11, `横屏出生距需 >= 11m，实际 ${desktop.spawnOffsetZ}`);
  assert.ok(mobile.spawnOffsetZ >= 15, `手机竖屏出生距需 >= 15m，实际 ${mobile.spawnOffsetZ}`);
  assert.ok(desktop.holdGapZ >= 5 && desktop.holdGapZ < desktop.spawnOffsetZ);
  assert.ok(mobile.holdGapZ >= 7 && mobile.holdGapZ < mobile.spawnOffsetZ);
  assert.ok(mobile.dustOffsetZ > desktop.dustOffsetZ);
});

test('无限模式 40s 总管入场与渐进追击仿真：先在最底端亮相且前 8 秒不贴背秒杀', () => {
  for (const portraitFactor of [0, 1]) {
    const layout = computeEndlessBossSpawnLayout(portraitFactor);
    const catBaseSpeed = 14.5; // 对应无限模式 40s 时含加成的地面基准速度
    let catZ = -500;
    let bossZ = catZ + layout.spawnOffsetZ;
    let entryRemainingSec = STAGE_MECHANIC_TUNING.ENDLESS_BOSS_ENTRY_DURATION_SEC;
    let pursuitElapsedSec = 0;
    let pursuitRamp = 0;
    const dt = 1 / 60;

    let minGapDuringEntry = Infinity;
    let minGapFirst8s = Infinity;
    let catchTimeSec = null;

    for (let step = 1; step <= Math.round(24 / dt); step++) {
      const t = step * dt;
      catZ -= catBaseSpeed * dt;
      if (entryRemainingSec > 0) {
        entryRemainingSec = Math.max(0, entryRemainingSec - dt);
      } else {
        pursuitElapsedSec += dt;
      }
      pursuitRamp = Math.min(1, pursuitRamp + dt / 1.4);

      const gapZ = bossZ - catZ;
      const speed = computeEndlessBossPursuitSpeed({
        catGroundBaseSpeed: catBaseSpeed,
        catCurrentSpeed: catBaseSpeed,
        gapZ,
        holdGapZ: layout.holdGapZ,
        rubberBandThresholdZ: layout.rubberBandThresholdZ,
        entryRemainingSec,
        pursuitElapsedSec,
        pursuitRamp,
        stunned: false,
      });
      const targetZ = entryRemainingSec > 0 ? catZ + layout.holdGapZ : catZ;
      const dz = targetZ - bossZ;
      const move = Math.min(Math.abs(dz), speed * dt);
      bossZ += Math.sign(dz) * move;

      const nextGap = bossZ - catZ;
      if (t <= STAGE_MECHANIC_TUNING.ENDLESS_BOSS_ENTRY_DURATION_SEC) {
        minGapDuringEntry = Math.min(minGapDuringEntry, nextGap);
      }
      if (t <= 8.0) {
        minGapFirst8s = Math.min(minGapFirst8s, nextGap);
      }
      if (catchTimeSec === null && nextGap <= STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS) {
        catchTimeSec = t;
      }
    }

    assert.ok(
      minGapDuringEntry >= layout.holdGapZ - 0.5,
      `portraitFactor=${portraitFactor} 入场期最小间距 ${minGapDuringEntry} 过小`,
    );
    assert.ok(
      minGapFirst8s > STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS + 0.3,
      `portraitFactor=${portraitFactor} 前 8s 最小间距 ${minGapFirst8s} 过近，不应一出现即死`,
    );
    assert.ok(
      catchTimeSec !== null && catchTimeSec >= 8.5 && catchTimeSec <= 20,
      `portraitFactor=${portraitFactor} 全程不应对应在 8.5~20s 内逐步逼近并施加抓捕压迫，实际 ${catchTimeSec}s`,
    );
  }
});

test('猫薄荷状态机：地面进入 0.8s 摇晃（无减速），墙头到期安全清零不猝死', () => {
  assert.equal(STAGE_MECHANIC_TUNING.CATNIP_GROGGY_DURATION_SEC, 0.8);
  assert.equal(STAGE_MECHANIC_TUNING.CATNIP_GROGGY_SPEED_MULT, 1.0);
  const groundState = { frenzyTimer: STAGE_MECHANIC_TUNING.CATNIP_DURATION_SEC, groggyTimer: 0 };
  const mid = stepCatnipState(groundState, 2.5, false);
  assert.equal(mid.endedFrenzy, false);
  assert.equal(mid.enteredGroggy, false);
  assert.equal(groundState.frenzyTimer, 1.5);

  const endGround = stepCatnipState(groundState, 2.0, false);
  assert.equal(endGround.endedFrenzy, true);
  assert.equal(endGround.enteredGroggy, true);
  assert.equal(groundState.frenzyTimer, 0);
  assert.equal(groundState.groggyTimer, STAGE_MECHANIC_TUNING.CATNIP_GROGGY_DURATION_SEC);

  const afterGroggy = stepCatnipState(groundState, 1.2, false);
  assert.equal(afterGroggy.enteredGroggy, false);
  assert.equal(groundState.groggyTimer, 0);

  const wallState = { frenzyTimer: 0.4, groggyTimer: 0 };
  const endOnWall = stepCatnipState(wallState, 0.5, true);
  assert.equal(endOnWall.endedFrenzy, true);
  assert.equal(endOnWall.enteredGroggy, false);
  assert.equal(wallState.groggyTimer, 0);

  // 猫薄荷防无限连吃不变量：大间距 + 足够拾取冷却
  assert.ok(STAGE_MECHANIC_TUNING.CATNIP_SPAWN_SPACING >= 150, '猫薄荷刷新间距应 >= 150m 避免同屏密布');
  const maxSingleFrenzyRunM =
    getLevelConfig(10).baseSpeed * STAGE_MECHANIC_TUNING.CATNIP_SPEED_MULT * STAGE_MECHANIC_TUNING.CATNIP_DURATION_SEC;
  assert.ok(
    STAGE_MECHANIC_TUNING.CATNIP_SPAWN_SPACING > maxSingleFrenzyRunM * 2,
    '猫薄荷间距必须明显超过最高关单次 4 秒狂奔距离的 2 倍，杜绝连续无敌',
  );
  assert.ok(
    STAGE_MECHANIC_TUNING.CATNIP_PICKUP_COOLDOWN_SEC >=
      STAGE_MECHANIC_TUNING.CATNIP_DURATION_SEC + STAGE_MECHANIC_TUNING.CATNIP_GROGGY_DURATION_SEC + 6,
    '猫薄荷冷却时长须覆盖狂奔+迷糊并预留至少 6 秒常规紧张跑酷',
  );
});

test('鱼市总管三招切换与第 10 关终极 Boss 配置阈值判定', () => {
  assert.equal(STAGE_MECHANIC_TUNING.CATNIP_SPEED_MULT, 1.95);
  assert.equal(STAGE_MECHANIC_TUNING.CATNIP_SMASH_RADIUS, 2.0);
  assert.equal(STAGE_MECHANIC_TUNING.NET_RADIUS_NORMAL, 2.7);
  assert.equal(STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS, 3.62);
  assert.equal(STAGE_MECHANIC_TUNING.NET_RADIUS_BOSS_Z, 3.35);
  assert.equal(STAGE_MECHANIC_TUNING.BOSS_SCALE, 1.6);
  assert.equal(STAGE_MECHANIC_TUNING.BOSS_MAX_HP, 10);
  assert.equal(STAGE_MECHANIC_TUNING.BOSS_BASE_SPEED_BONUS, 0.65);
  assert.equal(STAGE_MECHANIC_TUNING.BOSS_CATCH_RADIUS, 1.95);
  assert.ok(STAGE_MECHANIC_TUNING.BOSS_BASE_SPEED_BONUS > 0, '总管基础速度必须高于普通商贩');
  assert.equal(resolveBossAttackKind(0, false), 'net');
  assert.equal(resolveBossAttackKind(1, false), 'charge');
  assert.equal(resolveBossAttackKind(2, false), 'wall_slam');
  assert.equal(resolveBossAttackKind(0, true), 'wall_slam');
  assert.equal(resolveBossAttackKind(1, true), 'net');

  assert.equal(shouldSpawnStage10Boss(9, 20, 15, 5, 6), false);
  assert.equal(shouldSpawnStage10Boss(10, 0.2, 0, 0, 0), false);
  assert.equal(shouldSpawnStage10Boss(10, 0.4, 0, 0, 0), true);
  assert.equal(shouldSpawnStage10Boss(10, 5.0, 0, 0, 0), true);

  const lv10 = getLevelConfig(10);
  assert.equal(lv10.isBossLevel, true);
  assert.equal(lv10.bossMaxHp, 10);
  assert.equal(lv10.timeLimitSec, 0);
  assert.equal(lv10.targetFish, 0);
  assert.equal(lv10.patrolCount, 0);
  assert.equal(lv10.doublePatrolLane, false);
});

test('stepSpringQuake 产生多波正负衰减余波并最终静止回零', () => {
  const q = createSpringQuakeState();
  impulseSpringQuake(q, -14.0, -0.45);
  let minY = 0;
  let maxY = 0;
  let signChanges = 0;
  let prevSign = 0;
  for (let i = 0; i < 180; i++) {
    stepSpringQuake(q, 1 / 60);
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
    const s = q.y > 0.005 ? 1 : q.y < -0.005 ? -1 : 0;
    if (s !== 0 && prevSign !== 0 && s !== prevSign) signChanges++;
    if (s !== 0) prevSign = s;
  }
  assert.ok(minY < -0.1, `应产生明显向下顿挫波谷，实际 minY=${minY}`);
  assert.ok(maxY > 0.05, `应产生明显向上反弹余波，实际 maxY=${maxY}`);
  assert.ok(signChanges >= 3, `应包含多波交变余波，实际转向 ${signChanges} 次`);

  for (let i = 0; i < 180; i++) {
    stepSpringQuake(q, 1 / 60);
  }
  assert.equal(q.y, 0);
  assert.equal(q.vy, 0);
  assert.equal(q.pitch, 0);
});

test('关卡过关星级按思路 A 分关规则评定（第1关通关即3★，第2~10关按丢鱼与时间双达标）', () => {
  // 第 1 关教学关：无论丢鱼与剩余时间多少，过关固定满 3★
  const lv1Eval = evaluateLevelClearStars({
    config: getLevelConfig(1),
    fishLostCount: 5,
    timeRemainingSec: 1,
    clearTimeMs: 59_000,
  });
  assert.equal(lv1Eval.stars, 3);
  assert.equal(lv1Eval.tutorialAutoThreeStars, true);
  assert.deepEqual(lv1Eval.criteria, [true, true, true]);

  // 逐关阈值表核验：第 2~9 关 [丢鱼上限, 剩余时间阈值]（方案 B 硬核养成档：全程 0 掉鱼）
  const expectedRules = [
    [2, 0, 40],
    [3, 0, 34],
    [4, 0, 33],
    [5, 0, 31],
    [6, 0, 30],
    [7, 0, 28],
    [8, 0, 26],
    [9, 0, 25],
  ];
  for (const [lv, maxDrop, minRem] of expectedRules) {
    const cfg = getLevelConfig(lv);
    assert.equal(cfg.starRules.maxFishLost, maxDrop, `Lv.${lv} maxFishLost`);
    assert.equal(cfg.starRules.minRemainingSec, minRem, `Lv.${lv} minRemainingSec`);

    // 3★: 丢鱼达标 && 时间达标
    const r3 = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop, timeRemainingSec: minRem, clearTimeMs: 14_000 });
    assert.equal(r3.stars, 3);
    assert.deepEqual(r3.criteria, [true, true, true]);

    // 2★(缺时间): 丢鱼达标 && 时间未达标
    const r2TimeMiss = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop, timeRemainingSec: minRem - 0.1, clearTimeMs: 40_000 });
    assert.equal(r2TimeMiss.stars, 2);
    assert.deepEqual(r2TimeMiss.criteria, [true, true, false]);

    // 2★(丢鱼超限): 丢鱼超限 && 时间达标 -> criteria[1]=false, criteria[2]=true
    const r2DropMiss = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop + 1, timeRemainingSec: minRem, clearTimeMs: 14_000 });
    assert.equal(r2DropMiss.stars, 2);
    assert.deepEqual(r2DropMiss.criteria, [true, false, true]);

    // 1★: 两项均未达标
    const r1 = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop + 1, timeRemainingSec: minRem - 1, clearTimeMs: 45_000 });
    assert.equal(r1.stars, 1);
    assert.deepEqual(r1.criteria, [true, false, false]);
  }

  // 第 10 关 Boss（10 血）：全程 0 丢鱼且用时 < 35s
  const lv10 = getLevelConfig(10);
  assert.equal(lv10.starRules.maxFishLost, 0);
  assert.equal(lv10.starRules.maxClearTimeSec, 35);
  assert.deepEqual(
    evaluateLevelClearStars({ config: lv10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 34_999 }).criteria,
    [true, true, true],
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 34_999 }),
    3,
  );
  assert.deepEqual(
    evaluateLevelClearStars({ config: lv10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 35_000 }).criteria,
    [true, true, false],
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 35_000 }),
    2,
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 1, timeRemainingSec: 0, clearTimeMs: 30_000 }),
    2,
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 40_000 }),
    2,
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 1, timeRemainingSec: 0, clearTimeMs: 40_000 }),
    1,
  );
});

test('wallChartPhrase 跨街晾衣绳与床单障碍生成不变量', () => {
  const tickSec = wallTickSeconds(8);
  for (let i = 0; i < 40; i++) {
    const fromLeft = wallChartPhrase(i, tickSec, {
      clothesline: { fromSide: 'left', withObstacle: false },
    });
    assert.equal(fromLeft.length, 5);
    assert.equal(fromLeft[2].key, 'right');
    assert.equal(fromLeft[2].special, 'cross');
    assert.ok(
      typeof fromLeft[2].holdDuration === 'number' && fromLeft[2].holdDuration > 0,
      '无床单跨街音符必须携带正的长按时长 holdDuration',
    );
    assert.equal(fromLeft[3].special, undefined);
    assert.equal(fromLeft[4].key, 'down');

    const withSheet = wallChartPhrase(i, tickSec, {
      clothesline: { fromSide: 'right', withObstacle: true },
    });
    assert.equal(withSheet.length, 5);
    assert.equal(withSheet[2].key, 'left');
    assert.equal(withSheet[2].special, 'cross');
    assert.ok(
      typeof withSheet[2].holdDuration === 'number' && withSheet[2].holdDuration > 0,
      '带床单跨街音符必须携带正的长按时长 holdDuration',
    );
    assert.ok(
      withSheet[2].time + withSheet[2].holdDuration < withSheet[3].time,
      '带床单跨街长按条必须在第 4 拍 ↑ 前结束，给单手操作预留松手换手时间',
    );
    assert.equal(withSheet[3].key, 'up');
    assert.equal(withSheet[3].special, 'rope_up');
    assert.equal(withSheet[4].key, 'down');
    const head = withSheet.slice(0, 4).map((n) => n.key);
    assert.ok(!head.every((k) => k === head[0]), '即使跨绳也不应四连全同');
  }
});

test('evalBroomSwat 完整挥扫把周期从高举蓄力连续下劈到底且首尾零跳变', () => {
  const intensity = 1.2;
  const samples = [];
  for (let i = 0; i <= 40; i++) {
    samples.push(evalBroomSwat(i / 40, intensity));
  }
  const minArmX = Math.min(...samples.map((p) => p.armX));
  const maxArmX = Math.max(...samples.map((p) => p.armX));
  const maxSpineX = Math.max(...samples.map((p) => p.spineX));

  assert.ok(minArmX <= -2.0, `蓄力最高点 rightArm.x 应高举 <= -2.0 rad，实际 ${minArmX.toFixed(3)}`);
  assert.ok(maxArmX >= 0.15, `猛劈最低点 rightArm.x 应挥下 >= +0.15 rad，实际 ${maxArmX.toFixed(3)}`);
  assert.ok(maxArmX - minArmX >= 2.2, `完整挥劈总弧度应 >= 2.2 rad，实际 ${(maxArmX - minArmX).toFixed(3)}`);
  assert.ok(maxSpineX >= 0.35, `下劈瞬间脊柱应明显前倾助威 >= 0.35 rad，实际 ${maxSpineX.toFixed(3)}`);

  // 验证下劈过程（u ∈ [0.42, 0.64]）单调向下，不会卡在高举位
  const strikeStart = evalBroomSwat(0.42, intensity);
  const strikeMid = evalBroomSwat(0.53, intensity);
  const strikeHit = evalBroomSwat(0.64, intensity);
  assert.ok(strikeMid.armX > strikeStart.armX + 0.5, '下劈中段应显著往下挥落');
  assert.ok(strikeHit.armX > strikeMid.armX + 0.4, '下劈末段应继续劈至地面最低点');

  // 首尾闭环衔接（u=0 与 u=1 一致）
  assert.ok(Math.abs(samples[0].armX - samples[40].armX) < 1e-6, '周期端点必须无缝闭合');
});

test('总管全技能释放期（windup 与 strike）处于技能霸体态（不被打断施法），其余状态可正常击退', () => {
  assert.equal(isBossSkillSuperArmorState('windup'), true, '技能蓄力前摇 windup 必须保持霸体不被打断');
  assert.equal(isBossSkillSuperArmorState('strike'), true, '技能招式生效 strike 必须保持霸体不被打断');
  assert.equal(isBossSkillSuperArmorState('pursuit'), false, '普通追击 pursuit 应可被果蔬/猫薄荷击退');
  assert.equal(isBossSkillSuperArmorState('staggered'), false);
  assert.equal(isBossSkillSuperArmorState('inactive'), false);
  assert.equal(isBossSkillSuperArmorState('finale_splash'), false);
  assert.equal(isBossSkillInvincibleState, isBossSkillSuperArmorState, '兼容别名应指向同一霸体判定函数');
});
