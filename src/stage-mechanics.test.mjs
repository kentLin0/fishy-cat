import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export * from './stage-mechanics.ts';
      export { wallChartPhrase, wallTickSeconds } from './sfx.ts';
      export { computeLevelClearStars, evaluateLevelClearStars, getLevelConfig } from './levels.ts';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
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
  stepCatnipState,
  resolveBossAttackKind,
  shouldSpawnStage10Boss,
  createSpringQuakeState,
  impulseSpringQuake,
  stepSpringQuake,
  wallChartPhrase,
  wallTickSeconds,
  computeLevelClearStars,
  evaluateLevelClearStars,
  getLevelConfig,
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

test('无限模式 30s / 60s / 85s / 90s / 120s 阶段事件解锁与总管 90s 周期突袭窗口', () => {
  assert.deepEqual(
    {
      catnip: resolveStageMechanics('endless', 0, 29.9).catnip,
      stage: resolveStageMechanics('endless', 0, 29.9).endlessStage,
    },
    { catnip: false, stage: 0 },
  );

  const at30 = resolveStageMechanics('endless', 0, 30);
  assert.equal(at30.catnip, true);
  assert.equal(at30.clothesline, false);
  assert.equal(at30.endlessStage, 1);

  const at60 = resolveStageMechanics('endless', 0, 60);
  assert.equal(at60.clothesline, true);
  assert.equal(at60.clotheslineObstacle, false);
  assert.equal(at60.endlessStage, 2);

  const at85 = resolveStageMechanics('endless', 0, 85);
  assert.equal(at85.clotheslineObstacle, true);
  assert.equal(at85.vendorNet, false);

  const at90 = resolveStageMechanics('endless', 0, 90);
  assert.equal(at90.vendorNet, true);
  assert.equal(at90.bossAvailable, false);
  assert.equal(at90.endlessStage, 3);

  const at120 = resolveStageMechanics('endless', 0, 120);
  assert.equal(at120.endlessStage, 4);
  assert.equal(at120.bossAvailable, true);
  assert.equal(isEndlessBossWindow(141.9), true);
  assert.equal(isEndlessBossWindow(142.0), false);
  assert.equal(isEndlessBossWindow(210.0), true);
  assert.equal(isEndlessBossWindow(232.1), false);
});

test('猫薄荷状态机：地面进入 1.0s 迷糊，墙头到期安全清零不猝死', () => {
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

  // 逐关阈值表核验：第 2~9 关 [丢鱼上限, 剩余时间阈值]
  const expectedRules = [
    [2, 0, 44],
    [3, 0, 38],
    [4, 0, 36],
    [5, 1, 35],
    [6, 1, 33],
    [7, 1, 31],
    [8, 1, 29],
    [9, 1, 27],
  ];
  for (const [lv, maxDrop, minRem] of expectedRules) {
    const cfg = getLevelConfig(lv);
    assert.equal(cfg.starRules.maxFishLost, maxDrop, `Lv.${lv} maxFishLost`);
    assert.equal(cfg.starRules.minRemainingSec, minRem, `Lv.${lv} minRemainingSec`);

    // 3★: 丢鱼达标 && 时间达标
    const r3 = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop, timeRemainingSec: minRem, clearTimeMs: 20_000 });
    assert.equal(r3.stars, 3);
    assert.deepEqual(r3.criteria, [true, true, true]);

    // 2★(缺时间): 丢鱼达标 && 时间未达标
    const r2TimeMiss = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop, timeRemainingSec: minRem - 0.1, clearTimeMs: 40_000 });
    assert.equal(r2TimeMiss.stars, 2);
    assert.deepEqual(r2TimeMiss.criteria, [true, true, false]);

    // 2★(丢鱼超限): 丢鱼超限 && 时间达标 -> criteria[1]=false, criteria[2]=true
    const r2DropMiss = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop + 1, timeRemainingSec: minRem, clearTimeMs: 20_000 });
    assert.equal(r2DropMiss.stars, 2);
    assert.deepEqual(r2DropMiss.criteria, [true, false, true]);

    // 1★: 两项均未达标
    const r1 = evaluateLevelClearStars({ config: cfg, fishLostCount: maxDrop + 1, timeRemainingSec: minRem - 1, clearTimeMs: 45_000 });
    assert.equal(r1.stars, 1);
    assert.deepEqual(r1.criteria, [true, false, false]);
  }

  // 第 10 关 Boss：丢鱼 <= 1 且用时 <= 60s
  const lv10 = getLevelConfig(10);
  assert.equal(lv10.starRules.maxFishLost, 1);
  assert.equal(lv10.starRules.maxClearTimeSec, 60);
  assert.deepEqual(
    evaluateLevelClearStars({ config: lv10, fishLostCount: 1, timeRemainingSec: 0, clearTimeMs: 60_000 }).criteria,
    [true, true, true],
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 2, timeRemainingSec: 0, clearTimeMs: 55_000 }),
    2,
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 0, timeRemainingSec: 0, clearTimeMs: 65_000 }),
    2,
  );
  assert.equal(
    computeLevelClearStars({ level: 10, fishLostCount: 2, timeRemainingSec: 0, clearTimeMs: 70_000 }),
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
