import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents:
      "export { PlayerProgression } from './progression.ts'; export { CAT_DEFINITIONS } from './cats.ts'; export { ACHIEVEMENTS } from './achievements.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { PlayerProgression, CAT_DEFINITIONS, ACHIEVEMENTS } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
assert.equal(CAT_DEFINITIONS.yuyuan.price, 100);
assert.equal(CAT_DEFINITIONS.fantuan.price, 50);
assert.equal(CAT_DEFINITIONS.fantuan.stealCapacity, 4);

const localKey = 'craft_cat_going_out_progress_v2';
const legacyKey = 'craft_cat_going_out_progress_v1';
const oldLocal = { fishBalance: 50, totalFishEarned: 100, fishSpent: 50, unlockedCats: ['yuzi', 'yuyuan'] };
const oldCloud = { fish_balance: 50, total_fish: 100, fish_spent: 50, unlocked_cats: 'yuzi,yuyuan' };

function setup({ local, legacy, cloud, writes = [] } = {}) {
  const storage = new Map();
  if (local) storage.set(localKey, JSON.stringify(local));
  if (legacy) storage.set(legacyKey, JSON.stringify(legacy));
  globalThis.window = { localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } };
  const saved = [];
  const adapter = {
    disposed: false,
    setDebounceMs() {},
    async loadCloud() { return cloud ? { result: 'OK', source: 'cloud', fields: cloud, updatedAt: 7 } : { result: 'NOT_FOUND' }; },
    async setFields(fields, options) { saved.push({ fields, options }); return writes.shift() ?? { result: 'OK', source: 'cloud' }; },
    async flush() { return { result: 'OK', source: 'cloud' }; },
    dispose() { this.disposed = true; },
  };
  const bridge = {
    createCloudSave: () => adapter,
    whenReady: async () => {},
    isReady: () => true,
    onStateChange: () => () => {},
  };
  return { progress: new PlayerProgression(bridge), storage, saved };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
function wallet(progress, spent, balance, total = spent + balance) {
  const state = progress.getState();
  assert.deepEqual([state.fishSpent, state.fishBalance, state.totalFishEarned], [spent, balance, total]);
}

test('本地、云端和合并保留历史 50 鱼花费', async () => {
  for (const options of [{ local: oldLocal }, { cloud: oldCloud }, { local: oldLocal, cloud: oldCloud }, { local: oldLocal, cloud: { total_fish: 100, fish_balance: 100, fish_spent: 0, unlocked_cats: 'yuzi' } }]) {
    const { progress } = setup(options);
    if (options.local) wallet(progress, 50, 50);
    await settle();
    wallet(progress, 50, 50);
    assert.equal(progress.isUnlocked('yuyuan'), true);
    progress.dispose();
  }
});

test('显式花费低于历史价格或为零时也保留记录', async () => {
  for (const spent of [0, 30]) {
    const local = { ...oldLocal, fishSpent: spent, fishBalance: 100 - spent };
    const cloud = { ...oldCloud, fish_spent: spent, fish_balance: 100 - spent };
    const { progress } = setup({ local, cloud });
    wallet(progress, spent, 100 - spent);
    await settle();
    wallet(progress, spent, 100 - spent);
    progress.dispose();
  }
});

test('缺少花费字段的鲜鱼及积分存档根据余额和历史价格恢复', async () => {
  const cases = [
    { local: { ...oldLocal, fishSpent: undefined } },
    { cloud: { ...oldCloud, fish_spent: undefined } },
    { legacy: { pointsBalance: 500, totalPointsEarned: 1000, unlockedCats: ['yuzi', 'yuyuan'] } },
    { cloud: { points_balance: 500, total_points: 1000, unlocked_cats: 'yuzi,yuyuan' } },
    { local: { fishBalance: 50, unlockedCats: ['yuzi', 'yuyuan'] } },
  ];
  for (const options of cases) {
    const { progress } = setup(options);
    await settle();
    wallet(progress, 50, 50);
    progress.dispose();
  }
  const { progress } = setup({ local: { fishBalance: 50, totalFishEarned: 150, unlockedCats: ['yuzi', 'yuyuan'] } });
  wallet(progress, 100, 50);
  await settle();
  wallet(progress, 100, 50);
  progress.dispose();
});

test('旧积分存档保留明确的历史花费', async () => {
  for (const options of [
    { legacy: { pointsSpent: 300, pointsBalance: 700, totalPointsEarned: 1000, unlockedCats: ['yuzi', 'yuyuan'] } },
    { cloud: { points_spent: 300, points_balance: 700, total_points: 1000, unlocked_cats: 'yuzi,yuyuan' } },
  ]) {
    const { progress } = setup(options);
    await settle();
    wallet(progress, 30, 70);
    progress.dispose();
  }
});

test('不同设备各自兑换角色时合并历史花费', async () => {
  const { progress } = setup({
    local: oldLocal,
    cloud: { total_fish: 100, fish_balance: 80, fish_spent: 20, unlocked_cats: 'yuzi,lizi' },
  });
  await settle();
  wallet(progress, 70, 30, 100);
  assert.equal(progress.isUnlocked('lizi'), true);
  assert.equal(progress.isUnlocked('yuyuan'), true);
  progress.dispose();
});

test('不同设备的历史花费低于旧价格时不凭价格补扣', async () => {
  const { progress } = setup({
    local: { ...oldLocal, fishSpent: 30, fishBalance: 70 },
    cloud: { total_fish: 100, fish_balance: 100, fish_spent: 0, unlocked_cats: 'yuzi,lizi' },
  });
  await settle();
  wallet(progress, 30, 70, 100);
  assert.equal(progress.isUnlocked('lizi'), true);
  progress.dispose();
});

test('云端写入冲突后合并并重试，保留历史价格', async () => {
  const { progress, saved, storage } = setup({
    local: oldLocal,
    writes: [{ result: 'CONFLICT', source: 'cloud', fields: oldCloud, updatedAt: 42 }],
  });
  await settle();
  await settle();
  wallet(progress, 50, 50);
  assert.equal(saved.length, 2);
  assert.equal(saved[1].options.ifMatchTimestamp, 42);
  assert.equal(saved[1].fields.fish_spent, 50);
  assert.equal(saved[1].fields.fish_balance, 50);
  assert.equal(JSON.parse(storage.get(localKey)).fishSpent, 50);
  progress.dispose();
});

test('饭团 50 鱼兑换、出战、存档恢复与旧黑炭存档平滑迁移', async () => {
  const { progress, storage } = setup({ local: { fishBalance: 50, totalFishEarned: 50, fishSpent: 0, unlockedCats: ['yuzi'] } });
  await settle();
  assert.deepEqual(progress.redeemCat('fantuan'), { ok: true, catId: 'fantuan' });
  wallet(progress, 50, 0);
  assert.equal(progress.getState().selectedCat, 'fantuan');
  const savedLocal = JSON.parse(storage.get(localKey));
  progress.dispose();
  const restored = setup({ local: savedLocal }).progress;
  await settle();
  assert.equal(restored.isUnlocked('fantuan'), true);
  assert.equal(restored.getState().selectedCat, 'fantuan');
  wallet(restored, 50, 0);
  restored.dispose();

  // 旧存档中已拥有/出战 heitan 时自动迁移至 fantuan
  const migrated = setup({
    local: { fishBalance: 10, totalFishEarned: 60, fishSpent: 50, unlockedCats: ['yuzi', 'heitan'], selectedCat: 'heitan' },
  }).progress;
  await settle();
  assert.equal(migrated.isUnlocked('fantuan'), true);
  assert.equal(migrated.getState().selectedCat, 'fantuan');
  wallet(migrated, 50, 10);
  migrated.dispose();
});

test('新兑换按当前 100 鱼价格扣费并保存', async () => {
  const { progress, saved } = setup({ local: { fishBalance: 99, totalFishEarned: 99, fishSpent: 0, unlockedCats: ['yuzi'] } });
  await settle();
  assert.deepEqual(progress.redeemCat('yuyuan'), { ok: false, reason: 'insufficient_fish', needed: 1, catId: 'yuyuan' });
  progress.recordSettledFish(1, 1, 1);
  assert.deepEqual(progress.redeemCat('yuyuan'), { ok: true, catId: 'yuyuan' });
  wallet(progress, 100, 0);
  await settle();
  assert.equal(saved.at(-1).fields.fish_spent, 100);
  assert.equal(saved.at(-1).fields.fish_balance, 0);
  progress.dispose();
});

test('五只猫拥有差异化被动特长与合法数值', () => {
  assert.equal(CAT_DEFINITIONS.yuzi.perk.wallWindowBonusMs, 0);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.laneSpeedMul, 1);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.wallSpeedCapMul, 1);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.perfectDashBonusSec, 0);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.stunDurationMul, 1);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.peddlerPushMul, 1);
  assert.equal(CAT_DEFINITIONS.yuzi.perk.labelZh, '特爱吃鱼');

  assert.equal(CAT_DEFINITIONS.lizi.perk.wallWindowBonusMs, 20);
  assert.equal(CAT_DEFINITIONS.lizi.perk.laneSpeedMul, 1.15);

  assert.equal(CAT_DEFINITIONS.fantuan.perk.wallWindowBonusMs, 20);
  assert.equal(CAT_DEFINITIONS.fantuan.perk.wallSpeedCapMul, 1.12);
  assert.equal(CAT_DEFINITIONS.fantuan.perk.perfectDashBonusSec, 0.5);

  assert.equal(CAT_DEFINITIONS.yuyuan.perk.wallWindowBonusMs, 20);
  assert.equal(CAT_DEFINITIONS.yuyuan.perk.stunDurationMul, 0.7);
  assert.equal(CAT_DEFINITIONS.yuyuan.perk.peddlerPushMul, 0.55);

  assert.equal(CAT_DEFINITIONS.yunduo.perk.wallWindowBonusMs, 30);
  assert.equal(CAT_DEFINITIONS.yunduo.perk.laneSpeedMul, 1.15);
  assert.equal(CAT_DEFINITIONS.yunduo.perk.wallSpeedCapMul, 1.15);
  assert.equal(CAT_DEFINITIONS.yunduo.perk.perfectDashBonusSec, 0.5);
  assert.equal(CAT_DEFINITIONS.yunduo.perk.stunDurationMul, 0.65);
  assert.equal(CAT_DEFINITIONS.yunduo.perk.peddlerPushMul, 0.55);

  for (const id of ['yuzi', 'lizi', 'fantuan', 'yuyuan', 'yunduo']) {
    assert.ok(CAT_DEFINITIONS[id].perk.labelZh.length > 0);
    assert.ok(CAT_DEFINITIONS[id].perk.labelEn.length > 0);
  }
});

test('连送赏金入账钱包、成就解锁去重并持久化到本地缓存', async () => {
  const { progress, storage } = setup({ local: { fishBalance: 5, totalFishEarned: 5, fishSpent: 0, unlockedCats: ['yuzi'] } });
  await settle();
  progress.recordBonusWalletFish(2);
  wallet(progress, 0, 7);
  assert.equal(progress.getState().bestFish, 0);

  assert.equal(progress.hasAchievement('big_haul'), false);
  assert.equal(progress.unlockAchievement('big_haul'), true);
  assert.equal(progress.unlockAchievement('big_haul'), false);
  assert.equal(progress.hasAchievement('big_haul'), true);
  const rawAch = JSON.parse(storage.get('fishy_hajimi_achievements_v1'));
  assert.deepEqual(rawAch, ['big_haul']);
  progress.dispose();
});

test('集齐全部 9 项成就自动免费解锁 05 云朵 (yunduo)，未满成就无法购买', async () => {
  assert.equal(CAT_DEFINITIONS.yunduo.price, 0);
  assert.equal(CAT_DEFINITIONS.yunduo.unlockByAllAchievements, true);
  assert.equal(CAT_DEFINITIONS.yunduo.stealCapacity, 4);

  const { progress } = setup({ local: { fishBalance: 999, totalFishEarned: 999, fishSpent: 0, unlockedCats: ['yuzi'] } });
  await settle();
  assert.deepEqual(progress.redeemCat('yunduo'), { ok: false, reason: 'not_for_sale', catId: 'yunduo' });
  assert.equal(progress.isUnlocked('yunduo'), false);

  const allIds = ACHIEVEMENTS.map((a) => a.id);
  assert.equal(allIds.length, 9);
  for (let i = 0; i < allIds.length - 1; i++) {
    progress.unlockAchievement(allIds[i]);
    assert.equal(progress.isUnlocked('yunduo'), false);
  }
  progress.unlockAchievement(allIds[allIds.length - 1]);
  assert.equal(progress.isUnlocked('yunduo'), true);
  wallet(progress, 0, 999);
  assert.equal(progress.selectCat('yunduo'), true);
  assert.equal(progress.getState().selectedCat, 'yunduo');
  progress.dispose();
});

test('关卡最高星级记录、取高合并及本地与云端往返同步，兼容缺省字段旧存档', async () => {
  const { progress, storage, saved } = setup({
    local: { fishBalance: 0, totalFishEarned: 0, fishSpent: 0, highestLevelCleared: 2, levelBestStars: { 1: 2 } },
    cloud: { fish_balance: 0, total_fish: 0, fish_spent: 0, highest_level: 2, level_best_stars: '1:1,2:3' },
  });
  await settle();
  assert.deepEqual(progress.getState().levelBestStars, { 1: 2, 2: 3 });

  progress.recordLevelCleared(1, 1, 18000, 3);
  progress.recordLevelCleared(2, 2, 25000, 1);
  assert.deepEqual(progress.getState().levelBestStars, { 1: 3, 2: 3 });
  await settle();
  const savedLocal = JSON.parse(storage.get(localKey));
  assert.deepEqual(savedLocal.levelBestStars, { 1: 3, 2: 3 });
  assert.equal(saved.at(-1).fields.level_best_stars, '1:3,2:3');
  progress.dispose();

  const legacyFree = setup({
    local: { fishBalance: 10, totalFishEarned: 10, fishSpent: 0, highestLevelCleared: 1 },
  }).progress;
  await settle();
  assert.deepEqual(legacyFree.getState().levelBestStars, {});
  legacyFree.dispose();
});

test('3★解锁下一关：1~2★通关记星级但不解锁下关，第10关及老存档不倒退', async () => {
  const { progress } = setup({ local: { fishBalance: 0, totalFishEarned: 0, fishSpent: 0 } });
  await settle();

  // 第 1 关 3★ 解锁第 2 关
  progress.recordLevelCleared(1, 1, 12000, 3);
  assert.equal(progress.getState().highestLevelCleared, 1);
  assert.equal(progress.isLevelUnlocked(2), true);
  assert.equal(progress.getState().currentLevel, 2);

  // 第 2 关先拿 1★，再拿 2★：保留成绩但第 3 关保持锁定，currentLevel 留在第 2 关
  progress.recordLevelCleared(2, 2, 42000, 1);
  assert.equal(progress.getState().highestLevelCleared, 1);
  assert.equal(progress.getState().levelBestStars[2], 1);
  assert.equal(progress.getState().levelBestTimesMs[2], 42000);
  assert.equal(progress.isLevelUnlocked(3), false);
  assert.equal(progress.getState().currentLevel, 2);

  progress.recordLevelCleared(2, 2, 31000, 2);
  assert.equal(progress.getState().highestLevelCleared, 1);
  assert.equal(progress.getState().levelBestStars[2], 2);
  assert.equal(progress.getState().levelBestTimesMs[2], 31000);
  assert.equal(progress.isLevelUnlocked(3), false);
  assert.equal(progress.getState().currentLevel, 2);

  // 第 2 关拿满 3★ 后才解锁第 3 关
  progress.recordLevelCleared(2, 2, 21000, 3);
  assert.equal(progress.getState().highestLevelCleared, 2);
  assert.equal(progress.getState().levelBestStars[2], 3);
  assert.equal(progress.isLevelUnlocked(3), true);
  assert.equal(progress.getState().currentLevel, 3);
  progress.dispose();

  // 老存档（已通第 5 关、缺省星级）不倒退；第 6 关需 3★ 才开第 7 关
  const legacyTimes = {};
  for (let i = 1; i <= 9; i++) legacyTimes[i] = 20000;
  const { progress: legacyProg } = setup({
    local: {
      fishBalance: 20,
      totalFishEarned: 20,
      fishSpent: 0,
      highestLevelCleared: 5,
      levelBestTimesMs: legacyTimes,
    },
  });
  await settle();
  for (let lv = 1; lv <= 6; lv++) {
    assert.equal(legacyProg.isLevelUnlocked(lv), true, `老存档第 ${lv} 关应保持解锁`);
  }
  assert.equal(legacyProg.isLevelUnlocked(7), false);

  legacyProg.recordLevelCleared(6, 4, 41000, 2);
  assert.equal(legacyProg.getState().highestLevelCleared, 5);
  assert.equal(legacyProg.isLevelUnlocked(7), false);

  legacyProg.recordLevelCleared(6, 4, 34000, 3);
  assert.equal(legacyProg.getState().highestLevelCleared, 6);
  assert.equal(legacyProg.isLevelUnlocked(7), true);

  // 第 10 关 1★ 通关仍计入通关及 10 关总速通时长
  legacyProg.recordLevelCleared(10, 0, 88000, 1);
  assert.equal(legacyProg.getState().highestLevelCleared, 10);
  assert.equal(legacyProg.getState().levelBestStars[10], 1);
  assert.equal(legacyProg.getState().bestTotalClearMs, 9 * 20000 + 88000);
  legacyProg.dispose();
});
