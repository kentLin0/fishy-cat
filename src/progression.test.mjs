import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: "export { PlayerProgression } from './progression.ts'; export { CAT_DEFINITIONS } from './cats.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { PlayerProgression, CAT_DEFINITIONS } = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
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

test('四只公开猫拥有差异化被动特长与合法数值', () => {
  assert.equal(CAT_DEFINITIONS.yuzi.perk.wallWindowBonusMs, 20);
  assert.equal(CAT_DEFINITIONS.lizi.perk.laneSpeedMul, 1.15);
  assert.equal(CAT_DEFINITIONS.fantuan.perk.wallSpeedCapMul, 1.12);
  assert.equal(CAT_DEFINITIONS.fantuan.perk.perfectDashBonusSec, 0.5);
  assert.equal(CAT_DEFINITIONS.yuyuan.perk.stunDurationMul, 0.7);
  assert.equal(CAT_DEFINITIONS.yuyuan.perk.peddlerPushMul, 0.55);
  for (const id of ['yuzi', 'lizi', 'fantuan', 'yuyuan']) {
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
