import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export { ALL_LEVELS, evaluateLevelClearStars, getLevelConfig } from './levels.ts';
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

const { ALL_LEVELS, evaluateLevelClearStars, getLevelConfig } = mod;

/**
 * 确定性模拟玩家模型对单关的窃取、上墙送鱼及 Boss 战耗时的审计器：
 * - novice：初玩者（含失误掉鱼与较慢跑动+反应时间）
 * - regular：普通熟练玩家（1 次容错掉鱼以内的稳健循环）
 * - expert：高手玩家（连偷 2 鱼/触发猫薄荷与金鱼高效率送回，无丢鱼）
 */
function simulateStageForPlayer(levelCfg, tier) {
  const isBoss = Boolean(levelCfg.isBossLevel);
  const goalTrips = isBoss ? (levelCfg.bossMaxHp ?? 10) : levelCfg.targetFish;

  const fishPerRun =
    tier === 'expert' ? (levelCfg.hasGoldenFish ? 2.1 : 1.75)
      : tier === 'regular' ? (levelCfg.hasGoldenFish ? 1.55 : 1.25)
        : 1.05;

  const cycleSec =
    tier === 'expert' ? (levelCfg.stallSpacing / levelCfg.baseSpeed) * 3.1 + 1.85
      : tier === 'regular' ? (levelCfg.stallSpacing / levelCfg.baseSpeed) * 4.3 + 2.4
        : (levelCfg.stallSpacing / levelCfg.baseSpeed) * 6.0 + 3.2;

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
  assert.ok(expBoss.clearTimeSec < bossCfg.starRules.maxClearTimeSec, '高手应在 <40s 内击败 10 血总管');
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
