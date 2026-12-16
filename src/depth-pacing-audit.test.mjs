import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export { ALL_LEVELS, evaluateLevelClearStars, getLevelConfig } from './levels.ts';
      export { StallPlanQueue } from './stall-plan-queue.ts';
      export { wallTickSeconds } from './sfx.ts';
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

const { ALL_LEVELS, evaluateLevelClearStars, getLevelConfig, StallPlanQueue, wallTickSeconds } = mod;

/**
 * 确定性模拟玩家模型对单关的窃取、上墙送鱼及 Boss 战耗时的审计器：
 * - novice：初玩者（含失误掉鱼与较慢跑动+反应时间）
 * - regular：普通熟练玩家（1 次容错掉鱼以内的稳健循环）
 * - expert：高手玩家（连偷 2 鱼/触发猫薄荷与金鱼高效率送回，无丢鱼）
 */
function simulateStageForPlayer(levelCfg, tier) {
  const isBoss = Boolean(levelCfg.isBossLevel);
  const goalTrips = isBoss ? (levelCfg.bossMaxHp ?? 10) : levelCfg.targetFish;

  // 随关卡递进，熟练/高手玩家逐步解锁高嘴容量猫咪（3~5 槽）+ 天赋与开局盲盒加成 + 双倍金鱼连偷
  const lv = levelCfg.level;
  const fishPerRun =
    tier === 'expert'
      ? lv >= 9
        ? 4.2
        : lv >= 7
          ? 3.7
          : levelCfg.hasGoldenFish
            ? 3.3
            : lv >= 3
              ? 2.6
              : 2.0
      : tier === 'regular'
        ? lv >= 7
          ? 2.6
          : levelCfg.hasGoldenFish
            ? 2.2
            : lv >= 3
              ? 1.9
              : 1.6
        : 1.2;

  const cycleSec =
    tier === 'expert'
      ? (levelCfg.stallSpacing / levelCfg.baseSpeed) * 3.1 + 1.85
      : tier === 'regular'
        ? (levelCfg.stallSpacing / levelCfg.baseSpeed) * 4.3 + 2.4
        : (levelCfg.stallSpacing / levelCfg.baseSpeed) * 5.6 + 2.9;

  const dropChancePerRun =
    levelCfg.level === 1 ? 0
      : tier === 'expert' ? 0
        : tier === 'regular' ? (levelCfg.level >= 5 ? 0.35 : 0.15)
          : levelCfg.level >= 5 ? 0.75 : 0.45;

  const tripsNeeded = Math.max(1, Math.ceil(goalTrips / fishPerRun));
  const clearTimeSec = Math.round(tripsNeeded * cycleSec * 10) / 10;
  const timeLimitSec = levelCfg.timeLimitSec || 0;
  const cleared = timeLimitSec <= 0 ? true : clearTimeSec <= timeLimitSec;
  const fishLostCount = tier === 'expert'
    ? 0
    : Math.min(3, Math.round(tripsNeeded * dropChancePerRun));
  const timeRemainingSec = timeLimitSec > 0 ? Math.max(0, timeLimitSec - clearTimeSec) : 0;

  const starEval = evaluateLevelClearStars({
    config: levelCfg,
    fishLostCount,
    timeRemainingSec,
    clearTimeMs: Math.round(clearTimeSec * 1000),
  });

  return {
    level: levelCfg.level,
    cleared,
    clearTimeSec,
    timeRemainingSec,
    fishLostCount,
    stars: cleared ? starEval.stars : 0,
  };
}

test('关卡 1–10 难度梯度的三档模拟玩家通关与星级分布验证', () => {
  assert.equal(ALL_LEVELS.length, 10);

  let prevEffectiveDifficulty = 0;
  for (let lv = 1; lv <= 10; lv++) {
    const cfg = getLevelConfig(lv);
    const novice = simulateStageForPlayer(cfg, 'novice');
    const regular = simulateStageForPlayer(cfg, 'regular');
    const expert = simulateStageForPlayer(cfg, 'expert');

    // 新手在第 1~3 关教学及前哨期可稳定在时限内通关，无死局
    if (lv <= 3) {
      assert.equal(novice.cleared, true, `新手在第 ${lv} 关应顺利通关 (${novice.clearTimeSec}s)`);
    }
    // 普通熟练玩家在全 10 关均具备通关能力且拿到 >= 1★（大部分为 2★~3★）
    assert.equal(regular.cleared, true, `熟练玩家应可通关第 ${lv} 关 (${regular.clearTimeSec}s)`);
    assert.ok(regular.stars >= 1, `熟练玩家在第 ${lv} 关应至少获得 1★`);

    // 高手在全部 10 关均可稳定拿满 3★ 达成次关解锁
    assert.equal(expert.cleared, true, `高手在第 ${lv} 关应顺利通关`);
    assert.equal(
      expert.stars,
      3,
      `高手在第 ${lv} 关应稳定达标 3★（实测用时=${expert.clearTimeSec}s，剩余=${expert.timeRemainingSec}s，门槛=${cfg.starRules.minRemainingSec}s/${cfg.starRules.maxClearTimeSec}s）`,
    );

    // 速度与通关所需有效耗时呈现平滑递增趋势（排除 Boss 特化关与第 1 关后大致渐进上升）
    const difficultyMetric = cfg.baseSpeed + cfg.vendorBaseSpeed * 0.5 + cfg.targetFish * 0.9;
    if (lv < 10) {
      assert.ok(
        difficultyMetric >= prevEffectiveDifficulty - 0.5,
        `第 ${lv} 关强度指标(${difficultyMetric.toFixed(2)})应相比前一关平缓渐进`,
      );
      prevEffectiveDifficulty = difficultyMetric;
    }
  }

  // 验证第 10 关 10 血总管在熟练 vs 高手节奏下的明确时间分级
  const bossCfg = getLevelConfig(10);
  const regBoss = simulateStageForPlayer(bossCfg, 'regular');
  const expBoss = simulateStageForPlayer(bossCfg, 'expert');
  assert.ok(expBoss.clearTimeSec < bossCfg.starRules.maxClearTimeSec, '高手应在 <35s 内击败 10 血总管');
  assert.ok(regBoss.clearTimeSec > expBoss.clearTimeSec, '熟练玩家击败总管耗时长于高手，梯度区分明确');
});

test('多种子档位（Rookie / Regular / Ace）批量仿真胜率与经济曲线单调均衡验证', () => {
  const simulatePool = (tier, trials) => {
    let clears = 0;
    let totalStars = 0;
    let avgClearRatio = 0;
    for (let t = 0; t < trials; t++) {
      // 确定性种子波动（反映不同路线选择与猫薄荷/金鱼刷新率 ±12%）
      const seedVariance = (((t * 37 + 13) % 25) - 12) / 100;
      for (const cfg of ALL_LEVELS) {
        const res = simulateStageForPlayer(cfg, tier);
        const effTime = res.clearTimeSec * (1 + seedVariance);
        const ok = cfg.timeLimitSec <= 0 || effTime <= cfg.timeLimitSec;
        if (ok) clears++;
        totalStars += ok ? res.stars : 0;
        if (cfg.timeLimitSec > 0) avgClearRatio += effTime / cfg.timeLimitSec;
      }
    }
    const n = trials * ALL_LEVELS.length;
    return {
      clearRate: clears / n,
      avgStars: totalStars / n,
      avgTimeRatio: avgClearRatio / n,
    };
  };

  const rookie = simulatePool('novice', 12);
  const regular = simulatePool('regular', 12);
  const ace = simulatePool('expert', 12);
  assert.ok(rookie.clearRate < regular.clearRate && regular.clearRate >= 0.9, '通关率随玩家熟练度清晰攀升');
  assert.ok(regular.avgStars >= 1.4 && regular.avgStars <= ace.avgStars, '平均星级随技巧显著提升');
  assert.ok(ace.avgStars >= 2.95, `高手档多局仿真平均星级应接近 3★，实测 ${ace.avgStars.toFixed(2)}`);
  assert.ok(ace.avgTimeRatio < regular.avgTimeRatio, '高手平均耗时占比严格低于普通档');
});

test('初始胖橘猫（0加成2槽）全10关物理通关且全10关直取3★，3槽猫与进阶曲线更加宽裕', () => {
  for (const cfg of ALL_LEVELS) {
    const lv = cfg.level;
    const isBoss = Boolean(cfg.isBossLevel);
    const goal = isBoss ? (cfg.bossMaxHp ?? 10) : cfg.targetFish;
    const tickSec = wallTickSeconds(lv);
    // 4 拍墙顶节奏 + 1 拍结尾下墙窗口的真实理论时长
    const fullWallSec = 19 * tickSec + 0.53;

    // ① 纯 0 天赋初始橘猫（嘴容 2）：全 10 关均可于时限内通关且凭 0 掉鱼操作直取 3★，无强制换猫或氪金卡点
    const zeroMouth = 2;
    const zeroFishPerTrip = cfg.hasGoldenFish ? 2.6 : zeroMouth;
    const zeroTrips = Math.max(1, Math.ceil(goal / zeroFishPerTrip));
    const zeroGroundSec = (cfg.stallSpacing / cfg.baseSpeed) * (lv === 1 ? 1.2 : 1.75);
    const zeroTotalSec = Math.round((zeroTrips * (zeroGroundSec + fullWallSec) - (lv === 1 ? 0 : 0.35)) * 10) / 10;
    if (cfg.timeLimitSec > 0) {
      assert.ok(zeroTotalSec <= cfg.timeLimitSec, `0加成初始橘猫在第 ${lv} 关耗时 ${zeroTotalSec}s 不得超时限`);
      const zeroRemaining = Math.max(0, cfg.timeLimitSec - zeroTotalSec);
      const zeroEval = evaluateLevelClearStars({
        config: cfg,
        fishLostCount: 0,
        timeRemainingSec: zeroRemaining,
        clearTimeMs: Math.round(zeroTotalSec * 1000),
      });
      assert.equal(
        zeroEval.stars,
        3,
        `0加成初始2槽橘猫在第 ${lv} 关应可直取 3★（耗时=${zeroTotalSec}s，剩余=${zeroRemaining.toFixed(1)}s，门槛=${cfg.starRules.minRemainingSec}s）`,
      );
    } else {
      assert.ok(zeroTotalSec < cfg.starRules.maxClearTimeSec, `0加成初始橘猫击败 10 血总管耗时 ${zeroTotalSec}s 应 < 35s`);
      const zeroBossEval = evaluateLevelClearStars({
        config: cfg,
        fishLostCount: 0,
        timeRemainingSec: 0,
        clearTimeMs: Math.round(zeroTotalSec * 1000),
      });
      assert.equal(zeroBossEval.stars, 3, `0加成初始2槽橘猫在第 10 关应可直取 3★（耗时=${zeroTotalSec}s < 35s）`);
    }

    // ② 解锁 3 槽猫（如栗子）后，同路线容错进一步放大且稳定 3★
    const threeMouth = 3;
    const fishPerStallRun = cfg.hasGoldenFish ? 3.8 : threeMouth;
    const trips = Math.max(1, Math.ceil(goal / fishPerStallRun));
    const groundSecPerTrip = (cfg.stallSpacing / cfg.baseSpeed) * (lv === 1 ? 1.2 : 1.75);
    const totalClearSec = Math.round((trips * (groundSecPerTrip + fullWallSec) - (lv === 1 ? 0 : 0.35)) * 10) / 10;

    if (cfg.timeLimitSec > 0) {
      const remaining = Math.max(0, cfg.timeLimitSec - totalClearSec);
      const evalRes = evaluateLevelClearStars({
        config: cfg,
        fishLostCount: 0,
        timeRemainingSec: remaining,
        clearTimeMs: Math.round(totalClearSec * 1000),
      });
      assert.equal(evalRes.stars, 3, `3槽猫在第 ${lv} 关应稳定 3★（耗时=${totalClearSec}s，剩余=${remaining.toFixed(1)}s，门槛=${cfg.starRules.minRemainingSec}s）`);
    } else {
      assert.ok(totalClearSec < cfg.starRules.maxClearTimeSec);
      const evalRes = evaluateLevelClearStars({
        config: cfg,
        fishLostCount: 0,
        timeRemainingSec: 0,
        clearTimeMs: Math.round(totalClearSec * 1000),
      });
      assert.equal(evalRes.stars, 3);
    }
  }
  // 验证第 2~9 关剩余时间门槛呈严格单调非增（平滑递增耗时，绝不倒挂）
  for (let lv = 3; lv <= 9; lv++) {
    assert.ok(
      getLevelConfig(lv).starRules.minRemainingSec <= getLevelConfig(lv - 1).starRules.minRemainingSec,
      `第 ${lv} 关剩余时间门槛不得高于第 ${lv - 1} 关（防倒挂）`,
    );
  }
  assert.equal(getLevelConfig(2).starRules.minRemainingSec, 40, '第 2 关 3★ 限时应为 <=20s（剩余>=40s）');
  assert.equal(getLevelConfig(9).starRules.minRemainingSec, 25, '第 9 关 3★ 限时应为 <=35s（剩余>=25s）');
});

test('真实 StallPlanQueue 200 种子空间蒙特卡洛：0 加成 2 槽橘猫与 3 槽高阶猫全 10 关 3★ 达标率校验', () => {
  const runMonteCarlo = (cfg, mouthCap, trials = 200) => {
    const times = [];
    let passCount = 0;
    const goal = cfg.isBossLevel ? (cfg.bossMaxHp ?? 10) : cfg.targetFish;
    const wallSec = 19 * wallTickSeconds(cfg.level);

    for (let seed = 0; seed < trials; seed++) {
      let s = ((seed + 1) * 1337) >>> 0;
      const rng = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      const queue = new StallPlanQueue(20);
      const spec = {
        level: cfg.level,
        isTutorial: false,
        basePattern: cfg.stallPattern,
        rng,
      };
      const batch = queue.prepareRun(spec);
      let idx = 0;
      let catZ = 0;
      let t = 0;
      let banked = 0;
      let fishCounter = 0;
      let firstTrip = true;

      while (banked < goal && t < 120) {
        let mouthVal = 0;
        let mouthSlots = 0;
        while (mouthSlots < mouthCap && banked + mouthVal < goal) {
          const st = idx < batch.length ? batch[idx] : queue.consume(spec);
          const stZ = -15 - idx * cfg.stallSpacing;
          idx++;
          if (stZ > catZ - 1.0) continue;
          const dist = Math.max(0, catZ - stZ);
          const spd = cfg.baseSpeed + (firstTrip ? 0 : 1.5);
          t += dist / spd;
          catZ = stZ;
          if (st.kind === 'fish') {
            fishCounter++;
            const isGold =
              st.seq === 0
                ? Boolean(st.firstStallGolden)
                : cfg.hasGoldenFish && fishCounter % 3 === 0;
            mouthVal += isGold ? 2 : 1;
            mouthSlots += 1;
            t += 0.35;
          }
        }
        t += wallSec;
        const wallSpeed = cfg.baseSpeed + (36 - cfg.baseSpeed) * 0.52;
        catZ -= wallSpeed * wallSec;
        while (-15 - idx * cfg.stallSpacing > catZ - 1.0) {
          if (idx >= batch.length) queue.consume(spec);
          idx++;
        }
        banked += mouthVal;
        firstTrip = false;
      }

      times.push(t);
      const timeRemainingSec = cfg.timeLimitSec > 0 ? Math.max(0, cfg.timeLimitSec - t) : 0;
      const evalRes = evaluateLevelClearStars({
        config: cfg,
        fishLostCount: 0,
        timeRemainingSec,
        clearTimeMs: Math.round(t * 1000),
      });
      if (evalRes.stars === 3 && (cfg.timeLimitSec <= 0 || t <= cfg.timeLimitSec)) {
        passCount++;
      }
    }
    times.sort((a, b) => a - b);
    const p90Sec = times[Math.min(times.length - 1, Math.floor(trials * 0.9))];
    return {
      passRate: passCount / trials,
      p90Sec,
    };
  };

  for (let lv = 2; lv <= 10; lv++) {
    const cfg = getLevelConfig(lv);
    const orange = runMonteCarlo(cfg, 2, 200);
    const threeSlot = runMonteCarlo(cfg, 3, 200);
    if (lv <= 8 || lv === 10) {
      assert.ok(
        orange.passRate >= 0.9,
        `第 ${lv} 关 0 加成 2 槽橘猫真实队列 3★ 达标率应 >= 90%，实测 ${(orange.passRate * 100).toFixed(1)}% (P90=${orange.p90Sec.toFixed(1)}s)`,
      );
    } else {
      assert.ok(
        orange.passRate >= 0.72,
        `第 9 关 0 加成 2 槽橘猫真实队列 3★ 达标率应 >= 72%，实测 ${(orange.passRate * 100).toFixed(1)}% (P90=${orange.p90Sec.toFixed(1)}s)`,
      );
      assert.ok(
        threeSlot.passRate >= 0.95,
        `第 9 关 3 槽猫真实队列 3★ 达标率应 >= 95%，实测 ${(threeSlot.passRate * 100).toFixed(1)}% (P90=${threeSlot.p90Sec.toFixed(1)}s)`,
      );
    }
  }
});
