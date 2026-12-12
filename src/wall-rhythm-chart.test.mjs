import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `export {
      WALL_JUMP_APEX_HEIGHT,
      WALL_JUMP_FALL_SEC,
      WALL_OBSTACLE_APPROACH_SEC,
      WALL_PLAN_QUEUE_SIZE,
      WallPlanQueue,
      evalWallJumpArc,
      wallChartPhrase,
      wallTickSeconds,
    } from './sfx.ts';`,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const {
  WALL_JUMP_APEX_HEIGHT,
  WALL_JUMP_FALL_SEC,
  WALL_OBSTACLE_APPROACH_SEC,
  WALL_PLAN_QUEUE_SIZE,
  WallPlanQueue,
  evalWallJumpArc,
  wallChartPhrase,
  wallTickSeconds,
} = await import(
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

test('预计算队列 prefill 生成 10 组随机序列与精确障碍物偏移，consume 后队尾立即补算维持满队 10 组', () => {
  const q = new WallPlanQueue(WALL_PLAN_QUEUE_SIZE);
  const tickSec = wallTickSeconds(4);
  const wallSpeed = 24.5;
  const spec = { tickSeconds: tickSec, plannedWallSpeed: wallSpeed, ensureUp: false };
  q.prefill(spec);

  assert.equal(q.size, 10);
  const initialPeek = q.peekAll();
  assert.equal(initialPeek.length, 10);
  for (let i = 0; i < initialPeek.length; i++) {
    const item = initialPeek[i];
    assert.equal(item.visit, i);
    for (const obs of item.obstacles) {
      assert.ok(Math.abs(obs.contactTime - (obs.noteTime + WALL_OBSTACLE_APPROACH_SEC)) < 1e-12);
      assert.ok(Math.abs(obs.relOffsetZ - obs.contactTime * wallSpeed) < 1e-9);
    }
  }

  let prevPattern = '';
  for (let turn = 0; turn < 25; turn++) {
    const side = turn % 2 === 0 ? 'left' : 'right';
    const resolved = q.consume(side, wallSpeed, spec);
    assert.equal(q.size, 10, `第 ${turn + 1} 次消费并补算后队列长度必须始终保持 10`);
    assert.equal(resolved.visit, turn);
    assert.equal(resolved.notes.length, 5);
    assert.equal(resolved.notes[4].key, 'down');
    const curPattern = resolved.notes.slice(0, 4).map((n) => n.key).join(',');
    assert.notEqual(curPattern, prevPattern, `第 ${turn + 1} 次上墙不应与上一次完全重样: ${curPattern}`);
    prevPattern = curPattern;
    for (const obs of resolved.obstacles) {
      assert.equal(obs.side, side);
      assert.equal(resolved.notes[obs.noteIndex]?.key, 'up');
      assert.ok(Math.abs(obs.offsetZ - obs.contactTime * wallSpeed) < 1e-9);
    }
  }
});

test('跨街晾衣绳队列复用左右墙时第 3 拍自动指向对侧、前 4 拍不全同且跨后 ↑ 障碍落在对侧墙', () => {
  const q = new WallPlanQueue(10);
  const spec = {
    tickSeconds: wallTickSeconds(6),
    plannedWallSpeed: 26,
    hasClothesline: true,
    clotheslineWithObstacle: false,
  };
  q.prefill(spec);

  for (let i = 0; i < 40; i++) {
    const side = i % 2 === 0 ? 'left' : 'right';
    const expectedCross = side === 'left' ? 'right' : 'left';
    const resolved = q.consume(side, 26, spec);
    assert.equal(q.size, 10);
    assert.equal(resolved.notes[2].special, 'cross');
    assert.equal(resolved.notes[2].key, expectedCross);
    const head = resolved.notes.slice(0, 4).map((n) => n.key);
    assert.ok(!head.every((k) => k === head[0]), `跨街模式下翻转方向后仍不得四连全同: ${head.join(',')}`);
    for (const obs of resolved.obstacles) {
      const expectedSide = obs.noteIndex >= 3 ? expectedCross : side;
      assert.equal(obs.side, expectedSide);
    }
  }
});

test('evalWallJumpArc 无论偏早/准点/压哨按 ↑ 均在栏杆接触时刻精确达到顶点 2.65m 且第10关连跳平滑', () => {
  const tickSec = wallTickSeconds(10); // 165 BPM 最快关卡
  const note1Time = 3 * tickSec;
  const note2Time = 7 * tickSec;
  const contact1 = note1Time + WALL_OBSTACLE_APPROACH_SEC;
  const contact2 = note2Time + WALL_OBSTACLE_APPROACH_SEC;

  // 1. 偏早、准点、极致压哨（+0.31s，仍离栏杆差 0.11s）三种起跳均精确过顶
  for (const offset of [-0.24, 0, 0.31]) {
    const pressAt = note1Time + offset;
    const hApex = evalWallJumpArc(contact1, pressAt, contact1, WALL_JUMP_FALL_SEC, 0);
    assert.ok(Math.abs(hApex - WALL_JUMP_APEX_HEIGHT) < 1e-6, `offset=${offset} 时到达栏杆高度应精准为 ${WALL_JUMP_APEX_HEIGHT}, 实际 ${hApex}`);
    const hDone = evalWallJumpArc(contact1 + WALL_JUMP_FALL_SEC + 0.001, pressAt, contact1, WALL_JUMP_FALL_SEC, 0);
    assert.equal(hDone, 0);
  }

  // 2. 第 10 关 165 BPM 下两拍间隔约为 0.727s，两次跳跃间不穿地且连跳起跳无高度突变
  const hEnd1 = evalWallJumpArc(note2Time, note1Time, contact1, WALL_JUMP_FALL_SEC, 0);
  const hStart2 = evalWallJumpArc(note2Time + 0.0001, note2Time, contact2, WALL_JUMP_FALL_SEC, hEnd1);
  assert.ok(Math.abs(hStart2 - hEnd1) < 0.05, `连跳衔接高度应连续无瞬移: end1=${hEnd1}, start2=${hStart2}`);
  assert.ok(Math.abs(evalWallJumpArc(contact2, note2Time, contact2, WALL_JUMP_FALL_SEC, hEnd1) - WALL_JUMP_APEX_HEIGHT) < 1e-6);
});
