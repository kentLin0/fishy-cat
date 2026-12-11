import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: "export { planStreetMuralRing } from './chalk-murals.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  loader: {
    '.ts': 'ts',
    '.webp': 'text',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const { planStreetMuralRing } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const MOCK_ENTRIES = ['yuzi', 'lizi', 'fantuan', 'yuyuan', 'yunduo', 'family'].map((id) => ({ id }));

test('6 款粉笔画在 9 段（共 36 栋）环形街景中 100 个随机种子均严格无相邻重复且覆盖全部画作', () => {
  const segmentCount = 9;
  const totalPerSide = segmentCount * 2;

  for (let runSeed = 0; runSeed < 100; runSeed++) {
    const plan = planStreetMuralRing(MOCK_ENTRIES, segmentCount, runSeed * 37 + 11);
    assert.equal(plan.length, segmentCount);

    const leftRing = [];
    const rightRing = [];
    const usedIds = new Set();

    for (let i = 0; i < segmentCount; i++) {
      const seg = plan[i];
      assert.ok(seg.left[0] && seg.left[1], `seed=${runSeed} seg=${i} 左侧存在未分配壁画`);
      assert.ok(seg.right[0] && seg.right[1], `seed=${runSeed} seg=${i} 右侧存在未分配壁画`);

      // 按真实空间行进顺序（+Z -> -Z）展开：先 idx=1，后 idx=0
      leftRing.push(seg.left[1].id, seg.left[0].id);
      rightRing.push(seg.right[1].id, seg.right[0].id);

      usedIds.add(seg.left[0].id);
      usedIds.add(seg.left[1].id);
      usedIds.add(seg.right[0].id);
      usedIds.add(seg.right[1].id);
    }

    assert.equal(usedIds.size, MOCK_ENTRIES.length, `seed=${runSeed} 未覆盖全部 6 款粉笔画`);

    for (let k = 0; k < totalPerSide; k++) {
      const next = (k + 1) % totalPerSide;
      const skip2 = (k + 2) % totalPerSide;
      const prev = (k - 1 + totalPerSide) % totalPerSide;

      assert.notEqual(leftRing[k], leftRing[next], `seed=${runSeed} k=${k} 左侧前后相邻重复`);
      assert.notEqual(rightRing[k], rightRing[next], `seed=${runSeed} k=${k} 右侧前后相邻重复`);
      assert.notEqual(leftRing[k], leftRing[skip2], `seed=${runSeed} k=${k} 左侧隔一栋重复`);
      assert.notEqual(leftRing[k], rightRing[k], `seed=${runSeed} k=${k} 左右正对门重复`);
      assert.notEqual(rightRing[k], leftRing[next], `seed=${runSeed} k=${k} 右侧与左前方斜对门重复`);
      assert.notEqual(rightRing[k], leftRing[prev], `seed=${runSeed} k=${k} 右侧与左后方斜对门重复`);
    }
  }
});

test('边界输入（空画库、少数画作及非正段数）安全降级且不崩溃', () => {
  assert.deepEqual(planStreetMuralRing(MOCK_ENTRIES, 0, 1), []);

  const emptyPlan = planStreetMuralRing([], 4, 5);
  assert.equal(emptyPlan.length, 4);
  for (const seg of emptyPlan) {
    assert.deepEqual(seg.left, [undefined, undefined]);
    assert.deepEqual(seg.right, [undefined, undefined]);
  }

  const smallPool = MOCK_ENTRIES.slice(0, 3);
  const smallPlan = planStreetMuralRing(smallPool, 6, 9);
  assert.equal(smallPlan.length, 6);
  const leftSmall = smallPlan.flatMap((s) => [s.left[1].id, s.left[0].id]);
  const rightSmall = smallPlan.flatMap((s) => [s.right[1].id, s.right[0].id]);
  for (let k = 0; k < leftSmall.length; k++) {
    const next = (k + 1) % leftSmall.length;
    assert.notEqual(leftSmall[k], leftSmall[next], '3 款降级模式下同侧左侧相邻仍不重样');
    assert.notEqual(rightSmall[k], rightSmall[next], '3 款降级模式下同侧右侧相邻仍不重样');
  }
});
