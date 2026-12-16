import test from 'node:test';
import assert from 'node:assert/strict';
import { RunLoot } from '../src/run-loot.ts';
import { ALL_LEVELS, ENDLESS_LEVEL_CONFIG } from '../src/levels.ts';

test('金鱼、面包和普通鱼按最后拿到的物品抵挡，面包不计鱼数', () => {
  const bag = new RunLoot();
  for (const item of ['gold', 'bread', 'fish']) bag.push(item);
  assert.equal(bag.fishValue, 3);
  assert.equal(bag.breadCount, 1);
  for (const [item, net] of [['fish', 2], ['bread', 2], ['gold', 0], [null, 0]]) {
    assert.equal(bag.top, item);
    assert.equal(bag.pop(), item);
    assert.equal(bag.fishValue, net);
  }
  assert.equal(bag.breadCount, 0);
});

test('不限次数、顺序不丢，重新开局清掉整批物品', () => {
  const bag = new RunLoot();
  for (let i = 0; i < 500; i++) bag.push(i % 2 ? 'gold' : 'fish');
  assert.equal(bag.count, 500);
  assert.equal(bag.fishValue, 750);
  bag.push('bread');
  bag.reset();
  assert.deepEqual([bag.count, bag.fishValue, bag.breadCount, bag.top], [0, 0, 0, null]);
});

test('整趟存入普通鱼和金鱼同时清空面包；追回物品与重开不会重复计鱼', () => {
  const bag = new RunLoot();
  for (const item of ['bread', 'fish', 'bread', 'gold']) bag.push(item);
  assert.equal(bag.bankFish(), 3);
  assert.deepEqual([bag.bankedFish, bag.fishValue, bag.breadCount, bag.count, bag.top], [3, 0, 0, 0, null]);
  assert.equal(bag.bankFish(), 0);
  bag.push('bread');
  assert.equal(bag.pop(), 'bread');
  bag.push('gold');
  assert.equal(bag.pop(), 'gold');
  bag.push('fish');
  assert.equal(bag.bankFish(), 1);
  assert.equal(bag.pop(), null);
  assert.deepEqual([bag.bankedFish, bag.fishValue, bag.count], [4, 0, 0]);
  bag.reset();
  assert.deepEqual([bag.bankedFish, bag.fishValue, bag.breadCount, bag.top], [0, 0, 0, null]);
});

test('前九关送鱼目标与 60 秒限时；第 10 关为不限时无阿姨 Boss 战，无限模式不限时', () => {
  assert.deepEqual(ALL_LEVELS.slice(0, 9).map(l => l.targetFish), [1, 4, 5, 6, 7, 8, 9, 10, 12]);
  for (const level of ALL_LEVELS.slice(0, 9)) {
    assert.equal(level.timeLimitSec, 60, `第 ${level.level} 关限时应为 60 秒`);
  }
  const lv10 = ALL_LEVELS[9];
  assert.equal(lv10.targetFish, 0);
  assert.equal(lv10.timeLimitSec, 0);
  assert.equal(lv10.isBossLevel, true);
  assert.equal(lv10.bossMaxHp, 10);
  assert.equal(lv10.patrolCount, 0);
  assert.deepEqual(ALL_LEVELS[0].stallPattern.slice(0, 2), ['fish', 'fish']);
  assert.equal(ENDLESS_LEVEL_CONFIG.timeLimitSec, 0);
});

test('鱼、金鱼和面包均占 1 个嘴里食物槽位；被抢回、掉落或存鱼后立即腾出槽位', () => {
  const bag = new RunLoot();
  bag.push('fish');
  bag.push('bread');
  assert.equal(bag.count, 2);
  // 被商贩抢回顶部面包
  assert.equal(bag.pop(), 'bread');
  assert.equal(bag.count, 1);
  // 再拿双倍金鱼，总数仍只占 2 个槽位
  bag.push('gold');
  assert.equal(bag.count, 2);
  assert.equal(bag.fishValue, 3);
  // 触电/碰撞掉落顶部金鱼，立刻腾出 1 个槽位
  assert.equal(bag.dropTopItem(), 'gold');
  assert.equal(bag.count, 1);
  assert.equal(bag.fishValue, 1);
  // 存鱼后清空鱼槽位与面包槽位，释放全部嘴部容量
  bag.push('bread');
  assert.equal(bag.bankFish(), 1);
  assert.equal(bag.count, 0);
  assert.equal(bag.top, null);
});
