import assert from 'node:assert/strict';
import path from 'node:path';
import { before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

let PlayerProgression;
let RewardedAdController;

let storageMap = new Map();
let throwOnSetItem = false;

function installBrowserShims() {
  const localStorageStub = {
    getItem(key) {
      return storageMap.has(key) ? storageMap.get(key) : null;
    },
    setItem(key, value) {
      if (throwOnSetItem) {
        throw new Error('QuotaExceededError: simulated storage write failure');
      }
      storageMap.set(String(key), String(value));
    },
    removeItem(key) {
      storageMap.delete(String(key));
    },
    clear() {
      storageMap.clear();
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: localStorageStub,
  });

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: localStorageStub,
      location: { search: '', hostname: 'localhost', protocol: 'http:' },
      addEventListener() {},
      removeEventListener() {},
    },
  });

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: 'zh-CN' },
  });
}

function createFakeBridge(showHandler) {
  let showCallCount = 0;
  let supported = true;

  const adAdapter = {
    async checkSupported() {
      return supported;
    },
    isSupported() {
      return supported;
    },
    onSupportChange() {
      return () => {};
    },
    async showRewardedVideo(sceneId) {
      showCallCount += 1;
      return showHandler(sceneId, showCallCount);
    },
    dispose() {},
  };

  const bridge = {
    target: '233',
    async init() {
      return { ready: true, sdkReady: true, mode: 'platform', playerName: 'Tester', playerId: 'u_1' };
    },
    async whenReady() {
      return { ready: true, sdkReady: true, mode: 'platform', playerName: 'Tester', playerId: 'u_1' };
    },
    isReady() {
      return true;
    },
    getPlayerId() {
      return 'u_1';
    },
    getPlayerName() {
      return 'Tester';
    },
    onStateChange() {
      return () => {};
    },
    connectPreview() {
      return Promise.resolve({ ready: true, sdkReady: true, mode: 'platform', playerName: 'Tester', playerId: 'u_1' });
    },
    createCloudSave() {
      return {
        disposed: false,
        setDebounceMs() {},
        async loadCloud() {
          return { result: 'empty', source: 'local', fields: {} };
        },
        async setFields() {
          return { result: 'noop', source: 'local' };
        },
        async flush() {
          return { result: 'noop', source: 'local' };
        },
        dispose() {
          this.disposed = true;
        },
      };
    },
    createLeaderboard() {
      return {
        preferNativeOverlay: false,
        async submitScore() {
          return false;
        },
        async openNativeLeaderboard() {
          return false;
        },
        async loadBoard() {
          return {
            boardId: 'test',
            topEntries: [],
            playerEntry: null,
            source: 'local_only',
            available: false,
          };
        },
        dispose() {},
      };
    },
    createRewardedAd() {
      return adAdapter;
    },
    dispose() {},
  };

  return {
    bridge,
    getShowCallCount: () => showCallCount,
    setSupported: (next) => {
      supported = next;
    },
  };
}

before(async () => {
  installBrowserShims();
  const bundled = await esbuild.build({
    stdin: {
      contents: `
        export { PlayerProgression } from './src/progression.ts';
        export { RewardedAdController } from './src/ad-rewards.ts';
      `,
      resolveDir: repoRoot,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
  });
  const code = bundled.outputFiles[0].text;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`);
  PlayerProgression = mod.PlayerProgression;
  RewardedAdController = mod.RewardedAdController;
});

beforeEach(() => {
  storageMap = new Map();
  throwOnSetItem = false;
  installBrowserShims();
});

describe('RewardedAdController & PlayerProgression 激励广告幂等与落盘安全', () => {
  it('非 rewarded 状态（closed / skipped / failed / unsupported）不加币且保留重试机会', async () => {
    const outcomes = [
      { rewarded: false, status: 'closed' },
      { rewarded: false, status: 'skipped' },
      { rewarded: false, status: 'failed' },
      { rewarded: false, status: 'unsupported' },
    ];
    let idx = 0;
    const { bridge, getShowCallCount } = createFakeBridge(async () => {
      const next = outcomes[idx];
      idx += 1;
      return next ?? { rewarded: true, status: 'rewarded' };
    });

    const progression = new PlayerProgression(bridge);
    const controller = new RewardedAdController(bridge, progression);
    const initialFish = progression.getState().fishBalance;
    const initialEarned = progression.getState().totalFishEarned;

    for (const expectedStatus of ['closed', 'skipped', 'failed', 'unsupported']) {
      const res = await controller.claimDoubleSettlementFish(1, 12);
      assert.equal(res.ok, false);
      assert.equal(res.status, expectedStatus);
      assert.equal(res.grantedFish, 0);
      assert.equal(progression.getState().fishBalance, initialFish);
      assert.equal(progression.getState().totalFishEarned, initialEarned);
      assert.equal(controller.hasClaimedDoubleFish(1), false);
    }

    // 上述均未发奖，随后完整观看同局双倍广告应可成功到账
    const successRes = await controller.claimDoubleSettlementFish(1, 12);
    assert.equal(successRes.ok, true);
    assert.equal(successRes.status, 'rewarded');
    assert.equal(successRes.grantedFish, 12);
    assert.equal(progression.getState().fishBalance, initialFish + 12);
    assert.equal(progression.getState().totalFishEarned, initialEarned + 12);
    assert.equal(getShowCallCount(), 5);

    controller.dispose();
    progression.dispose();
  });

  it('同一局重复触发双倍鲜鱼与复活续关保持严格幂等', async () => {
    const { bridge, getShowCallCount } = createFakeBridge(async () => ({
      rewarded: true,
      status: 'rewarded',
    }));

    const progression = new PlayerProgression(bridge);
    const controller = new RewardedAdController(bridge, progression);
    const initialFish = progression.getState().fishBalance;

    // 首次双倍成功
    const firstDouble = await controller.claimDoubleSettlementFish(7, 18);
    assert.equal(firstDouble.ok, true);
    assert.equal(firstDouble.grantedFish, 18);
    assert.equal(progression.getState().fishBalance, initialFish + 18);

    // 同一 runId 再次双倍被直接拦截
    const secondDouble = await controller.claimDoubleSettlementFish(7, 18);
    assert.equal(secondDouble.ok, false);
    assert.equal(secondDouble.status, 'already_claimed');
    assert.equal(secondDouble.grantedFish, 0);
    assert.equal(progression.getState().fishBalance, initialFish + 18);
    assert.equal(getShowCallCount(), 1);

    // 首次复活成功
    let reviveAppliedCount = 0;
    const firstRevive = await controller.claimRevive(7, () => {
      reviveAppliedCount += 1;
      return true;
    });
    assert.equal(firstRevive.ok, true);
    assert.equal(firstRevive.status, 'rewarded');
    assert.equal(reviveAppliedCount, 1);

    // 同一 runId 再次复活被直接拦截
    const secondRevive = await controller.claimRevive(7, () => {
      reviveAppliedCount += 1;
      return true;
    });
    assert.equal(secondRevive.ok, false);
    assert.equal(secondRevive.status, 'already_claimed');
    assert.equal(reviveAppliedCount, 1);
    assert.equal(getShowCallCount(), 2);

    controller.dispose();
    progression.dispose();
  });

  it('并发点击同一场景时会返回 busy，不重复拉起广告', async () => {
    let resolveAd;
    const { bridge, getShowCallCount } = createFakeBridge(
      () =>
        new Promise((resolve) => {
          resolveAd = resolve;
        }),
    );

    const progression = new PlayerProgression(bridge);
    const controller = new RewardedAdController(bridge, progression);
    const initialFish = progression.getState().fishBalance;

    const firstPending = controller.claimShopFishPack();
    const concurrentSecond = await controller.claimShopFishPack();

    assert.equal(concurrentSecond.ok, false);
    assert.equal(concurrentSecond.status, 'busy');
    assert.equal(getShowCallCount(), 1);

    resolveAd({ rewarded: true, status: 'rewarded' });
    const firstDone = await firstPending;
    assert.equal(firstDone.ok, true);
    assert.equal(firstDone.grantedFish, 10);
    assert.equal(progression.getState().fishBalance, initialFish + 10);

    controller.dispose();
    progression.dispose();
  });

  it('模拟页面刷新重建控制器后 runId = 1 不与旧会话账本碰撞', async () => {
    const { bridge, getShowCallCount } = createFakeBridge(async () => ({
      rewarded: true,
      status: 'rewarded',
    }));

    // 会话 A：对 runId = 1 领取双倍与复活
    const progA = new PlayerProgression(bridge);
    const ctrlA = new RewardedAdController(bridge, progA);
    const baseFishA = progA.getState().fishBalance;

    const doubleA = await ctrlA.claimDoubleSettlementFish(1, 9);
    const reviveA = await ctrlA.claimRevive(1, () => true);
    assert.equal(doubleA.ok, true);
    assert.equal(reviveA.ok, true);
    assert.equal(progA.getState().fishBalance, baseFishA + 9);
    ctrlA.dispose();
    progA.dispose();

    // 会话 B（沿用同一 storageMap 模拟页面刷新）：runId 重新从 1 开始
    const progB = new PlayerProgression(bridge);
    const ctrlB = new RewardedAdController(bridge, progB);
    assert.equal(progB.getState().fishBalance, baseFishA + 9);

    const doubleB = await ctrlB.claimDoubleSettlementFish(1, 14);
    const reviveB = await ctrlB.claimRevive(1, () => true);
    assert.equal(doubleB.ok, true);
    assert.equal(doubleB.status, 'rewarded');
    assert.equal(doubleB.grantedFish, 14);
    assert.equal(reviveB.ok, true);
    assert.equal(reviveB.status, 'rewarded');
    assert.equal(progB.getState().fishBalance, baseFishA + 9 + 14);
    assert.equal(getShowCallCount(), 4);

    ctrlB.dispose();
    progB.dispose();
  });

  it('localStorage.setItem 抛错时 grantAdRewardFish 返回 false 且余额不增长、状态回滚', async () => {
    const { bridge } = createFakeBridge(async () => ({
      rewarded: true,
      status: 'rewarded',
    }));

    const progression = new PlayerProgression(bridge);
    const controller = new RewardedAdController(bridge, progression);
    const initialFish = progression.getState().fishBalance;
    const initialEarned = progression.getState().totalFishEarned;

    throwOnSetItem = true;

    // 1. 直接验证 progression.grantAdRewardFish 回滚语义
    const directOk = progression.grantAdRewardFish('direct_fail_key', 25);
    assert.equal(directOk, false);
    assert.equal(progression.getState().fishBalance, initialFish);
    assert.equal(progression.getState().totalFishEarned, initialEarned);
    assert.equal(progression.hasGrantedAdReward('direct_fail_key'), false);

    // 2. 通过控制器验证广告已看但写盘失败时返回 persist_failed 且不加币
    const adFailRes = await controller.claimDoubleSettlementFish(9, 15);
    assert.equal(adFailRes.ok, false);
    assert.equal(adFailRes.status, 'persist_failed');
    assert.equal(adFailRes.grantedFish, 0);
    assert.equal(progression.getState().fishBalance, initialFish);
    assert.equal(progression.getState().totalFishEarned, initialEarned);
    assert.equal(controller.hasClaimedDoubleFish(9), false);

    // 3. 存储恢复后重试同局双倍可正常入账
    throwOnSetItem = false;
    const retryRes = await controller.claimDoubleSettlementFish(9, 15);
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.grantedFish, 15);
    assert.equal(progression.getState().fishBalance, initialFish + 15);
    assert.equal(progression.getState().totalFishEarned, initialEarned + 15);

    controller.dispose();
    progression.dispose();
  });
});
