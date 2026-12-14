import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export { FIRST_STALL_GOLDEN_CHANCE, STALL_PLAN_BATCH_SIZE, StallPlanQueue } from './stall-plan-queue.ts';
      export { ALL_LEVELS, ENDLESS_LEVEL_CONFIG, getLevelConfig } from './levels.ts';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const { FIRST_STALL_GOLDEN_CHANCE, STALL_PLAN_BATCH_SIZE, StallPlanQueue, ALL_LEVELS, ENDLESS_LEVEL_CONFIG, getLevelConfig } =
  await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

function makeMulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('STALL_PLAN_BATCH_SIZE 为 20，每次开局前精确算出 20 个上场摊位并维持 20 个预计算待补队列', () => {
  assert.equal(STALL_PLAN_BATCH_SIZE, 20);
  const queue = new StallPlanQueue();
  const cfg = getLevelConfig(2);

  const firstBatch = queue.prepareRun({
    level: cfg.level,
    isTutorial: cfg.isTutorial,
    basePattern: cfg.stallPattern,
  });

  assert.equal(firstBatch.length, 20, '开局前必须算出首批 20 个摊位');
  assert.equal(queue.size, 20, '开局前队列内应同时预计算好后续 20 个待补随机摊位');
  for (let i = 0; i < 20; i++) {
    assert.equal(firstBatch[i].seq, i);
  }
  const queued = queue.peekAll();
  for (let i = 0; i < 20; i++) {
    assert.equal(queued[i].seq, 20 + i);
  }
});

test('同一关多次开局生成不同的随机商贩顺序', () => {
  const queue = new StallPlanQueue();
  const cfg = getLevelConfig(4);
  const signatures = new Set();

  for (let run = 0; run < 12; run++) {
    const batch = queue.prepareRun({
      level: cfg.level,
      isTutorial: cfg.isTutorial,
      basePattern: cfg.stallPattern,
      rng: makeMulberry32(1000 + run * 7919),
    });
    signatures.add(batch.map((item) => `${item.kind}:${item.side}`).join('|'));
  }

  assert.ok(signatures.size >= 10, `12 次开局应产出高度随机不同的商贩顺序，实际唯一数=${signatures.size}`);
});

test('前面消失回收一个、后面严格按队头补上一个并在队尾补算保持 20 个储备', () => {
  const queue = new StallPlanQueue();
  const cfg = getLevelConfig(6);
  const spec = {
    level: cfg.level,
    isTutorial: cfg.isTutorial,
    basePattern: cfg.stallPattern,
    rng: makeMulberry32(20261213),
  };

  queue.prepareRun(spec);
  assert.equal(queue.size, 20);

  let expectedNextSeq = 20;
  for (let step = 0; step < 120; step++) {
    const prevHead = queue.peekAll()[0];
    const consumed = queue.consume(spec);

    assert.deepEqual(consumed, prevHead, `第 ${step} 次消失补位取出的应严格是当时预计算队头`);
    assert.equal(consumed.seq, expectedNextSeq);
    expectedNextSeq++;
    assert.equal(queue.size, 20, `第 ${step} 次补位后队列尾部应立刻补算维持满额 20 个`);

    const allQueued = queue.peekAll();
    assert.equal(allQueued[allQueued.length - 1].seq, expectedNextSeq + 19);
  }
});

test('全 10 关与无限模式大样本随机序列均满足鱼摊间隔、不连重错摊与左右均衡硬约束', () => {
  const configs = [...ALL_LEVELS, ENDLESS_LEVEL_CONFIG];
  const queue = new StallPlanQueue();

  for (const cfg of configs) {
    const rng = makeMulberry32(991 + cfg.level * 131);
    const spec = {
      level: cfg.level,
      isTutorial: cfg.isTutorial,
      basePattern: cfg.stallPattern,
      rng,
    };

    const sequence = [...queue.prepareRun(spec)];
    while (sequence.length < 400) {
      sequence.push(queue.consume(spec));
    }

    if (cfg.isTutorial) {
      assert.equal(sequence[0].kind, 'fish', '第 1 关首摊必须保底鱼摊以保证开局实操引导');
      assert.equal(sequence[0].side, 'left');
    }

    const counts = { fish: 0, fruit: 0, veggie: 0, bakery: 0 };
    let fishStreak = 0;
    let nonFishStreak = 0;
    let sameSideStreak = 0;
    let prevSide = null;
    let prevNonFish = null;
    const maxNonFishAllowed = cfg.level >= 1 && cfg.level <= 2 ? 2 : 3;

    for (let i = 0; i < sequence.length; i++) {
      const item = sequence[i];
      counts[item.kind] += 1;

      if (item.kind === 'fish') {
        fishStreak += 1;
        nonFishStreak = 0;
        assert.ok(fishStreak <= 2, `Lv.${cfg.level} 不应连续超过 2 个鱼摊 (seq=${item.seq})`);
      } else {
        nonFishStreak += 1;
        fishStreak = 0;
        assert.ok(
          nonFishStreak <= maxNonFishAllowed,
          `Lv.${cfg.level} 不应连续超过 ${maxNonFishAllowed} 个非鱼摊 (seq=${item.seq}, actual=${nonFishStreak})`,
        );
        if (prevNonFish !== null) {
          assert.notEqual(
            item.kind,
            prevNonFish,
            `Lv.${cfg.level} 相邻两次非鱼摊不应连续同品类 (${item.kind} @ seq=${item.seq})`,
          );
        }
        prevNonFish = item.kind;
      }

      if (prevSide === item.side) {
        sameSideStreak += 1;
      } else {
        sameSideStreak = 1;
        prevSide = item.side;
      }
      assert.ok(sameSideStreak <= 2, `Lv.${cfg.level} 同一侧不应连续排超过 2 个摊位 (seq=${item.seq})`);
    }

    assert.ok(counts.fish >= 100, `Lv.${cfg.level} 应维持足够鱼摊供应`);
    assert.ok(counts.fruit >= 20 && counts.veggie >= 20 && counts.bakery >= 20, `Lv.${cfg.level} 四类商贩均应随机覆盖`);
  }
});

test('所有关卡与无限模式首摊必为鱼摊，且独立具备约 10% 金鱼概率，第 2 摊起仍保持随机', () => {
  assert.equal(FIRST_STALL_GOLDEN_CHANCE, 0.1);
  const configs = [...ALL_LEVELS, ENDLESS_LEVEL_CONFIG];
  const queue = new StallPlanQueue();
  const runsPerConfig = 400;
  let totalRuns = 0;
  let totalGoldenFirst = 0;

  for (const cfg of configs) {
    const firstSides = new Set();
    const secondKinds = new Set();

    for (let r = 0; r < runsPerConfig; r++) {
      totalRuns += 1;
      const rng = makeMulberry32(70001 + cfg.level * 1009 + r * 37);
      const batch = queue.prepareRun({
        level: cfg.level,
        isTutorial: cfg.isTutorial,
        basePattern: cfg.stallPattern,
        rng,
      });

      assert.equal(batch[0].seq, 0);
      assert.equal(batch[0].kind, 'fish', `Lv.${cfg.level} run=${r} 首摊必须为鱼摊`);
      if (batch[0].firstStallGolden) totalGoldenFirst += 1;
      firstSides.add(batch[0].side);

      for (const item of batch.slice(1)) {
        secondKinds.add(item.kind);
      }
    }

    if (cfg.isTutorial) {
      assert.deepEqual([...firstSides], ['left'], '第 1 关教学关首摊保持左侧固定引导位');
    } else {
      assert.equal(firstSides.size, 2, `Lv.${cfg.level} 非教学关首摊左右侧均应随机覆盖`);
    }
    assert.equal(secondKinds.size, 4, `Lv.${cfg.level} 第 2 摊及后续应保持 4 类商贩随机`);
  }

  const goldenRate = totalGoldenFirst / totalRuns;
  assert.ok(
    goldenRate >= 0.085 && goldenRate <= 0.115,
    `大样本(${totalRuns}次)首摊金鱼比例应稳定围绕 10%，实际=${(goldenRate * 100).toFixed(2)}% (${totalGoldenFirst}/${totalRuns})`,
  );
});
