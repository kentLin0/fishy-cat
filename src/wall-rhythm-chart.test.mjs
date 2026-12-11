import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: "export { wallChartPhrase, wallTickSeconds } from './sfx.ts';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { wallChartPhrase, wallTickSeconds } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const EXPECTED_TICKS = [3, 7, 11, 15, 19];

test('200 次随机谱面硬不变量：5 拍固定节拍点、末尾唯一 down、前 4 拍无 down 且不全同', () => {
  const tickSec = wallTickSeconds(5);
  for (let i = 0; i < 200; i++) {
    const notes = wallChartPhrase(i, tickSec);
    assert.equal(notes.length, 5);
    assert.deepEqual(
      notes.map((n) => n.tick),
      EXPECTED_TICKS,
    );
    for (const note of notes) {
      assert.ok(Math.abs(note.time - note.tick * tickSec) < 1e-12);
    }
    assert.equal(notes[4].key, 'down');
    const head = notes.slice(0, 4).map((n) => n.key);
    assert.ok(head.every((k) => k === 'left' || k === 'right' || k === 'up'));
    assert.ok(!head.every((k) => k === head[0]), `不应生成四拍全同序列: ${head.join(',')}`);
  }
});

test('200 次生成随机多样性与均衡分布（告别 4 套固定循环）', () => {
  const tickSec = wallTickSeconds(1);
  const counts = { left: 0, right: 0, up: 0 };
  const patterns = new Set();
  for (let i = 0; i < 200; i++) {
    const notes = wallChartPhrase(i, tickSec);
    const head = notes.slice(0, 4).map((n) => n.key);
    for (const k of head) counts[k]++;
    patterns.add(head.join(','));
  }
  const total = 200 * 4;
  for (const key of ['left', 'right', 'up']) {
    const ratio = counts[key] / total;
    assert.ok(ratio >= 0.2 && ratio <= 0.45, `${key} 占比 ${ratio} 超出均衡区间 [0.20, 0.45]`);
  }
  assert.ok(patterns.size >= 35, `期望至少 35 种不重复组合，实际仅 ${patterns.size}`);
});

test('近期避重 avoidPatterns 确保连续 4 次上墙产出 4 套互不相同组合', () => {
  const tickSec = wallTickSeconds(6);
  // 注入极端相同随机种子，检验防重重试能跳出碰撞并给出不同结果
  let seed = 0;
  const skewedRng = () => {
    seed = (seed + 1) % 24;
    return ((seed * 37) % 100) / 100;
  };
  const recent = [];
  for (let visit = 0; visit < 4; visit++) {
    const notes = wallChartPhrase(visit, tickSec, {
      avoidPatterns: recent,
      rng: skewedRng,
    });
    const pat = notes.slice(0, 4).map((n) => n.key).join(',');
    assert.ok(!recent.includes(pat), `第 ${visit + 1} 次仍撞上近期序列 ${pat}`);
    recent.push(pat);
  }
  assert.equal(new Set(recent).size, 4);
});

test('教学模式 ensureUp 保底每次含 up 且分布在不同槽位', () => {
  const tickSec = wallTickSeconds(1);
  const upSlots = new Set();
  for (let i = 0; i < 80; i++) {
    const notes = wallChartPhrase(i, tickSec, { ensureUp: true });
    const head = notes.slice(0, 4).map((n) => n.key);
    assert.ok(head.includes('up'), `教学模式应至少含一个 up: ${head.join(',')}`);
    assert.equal(notes[4].key, 'down');
    head.forEach((k, idx) => {
      if (k === 'up') upSlots.add(idx);
    });
  }
  assert.ok(upSlots.size >= 3, `up 应出现在至少 3 个不同槽位，实际: ${[...upSlots].join(',')}`);
});

test('向后兼容旧版 2 参数调用方式', () => {
  const notes = wallChartPhrase(3, wallTickSeconds(5));
  assert.equal(notes.length, 5);
  assert.equal(notes[4].key, 'down');
  assert.equal(notes.filter((n) => n.key === 'down').length, 1);
});
