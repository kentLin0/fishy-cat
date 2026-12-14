import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `
      export { RunLoot } from './run-loot.ts';
      export { SHOP_CAT_LIST } from './cats.ts';
    `,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const { RunLoot, SHOP_CAT_LIST } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('连续踩水果摊与蔬菜摊不占用嘴部食物容量，也不触发满嘴民愤', () => {
  const loot = new RunLoot();
  for (const cat of SHOP_CAT_LIST) {
    // 模拟反复踩了多轮水果摊与蔬菜摊：果蔬不入嘴（不调用 loot.push）
    assert.equal(loot.count, 0);
    assert.equal(loot.isFull(cat.stealCapacity), false, `${cat.name} 仅踩果蔬时不应触发满嘴民愤`);
  }
});

test('五只猫咪仅在嘴里鱼（含金鱼）与面包合计达到 stealCapacity 时激发民愤', () => {
  assert.ok(SHOP_CAT_LIST.length >= 5);
  for (const cat of SHOP_CAT_LIST) {
    const cap = cat.stealCapacity;
    const loot = new RunLoot();

    for (let i = 0; i < cap; i++) {
      assert.equal(
        loot.isFull(cap),
        false,
        `${cat.name}(容量 ${cap}) 叼入第 ${i} 件食物时尚未满格，不应激发民愤`,
      );
      const nextItem = i % 3 === 1 ? 'bread' : i % 3 === 2 ? 'gold' : 'fish';
      loot.push(nextItem);
    }

    assert.equal(loot.count, cap);
    assert.equal(
      loot.isFull(cap),
      true,
      `${cat.name}(容量 ${cap}) 嘴里鱼和面包达到上限时必须立刻激发民愤`,
    );
  }
});

test('满嘴被抢回/打落 1 件或上墙送回清空后，立即退出满嘴民愤态', () => {
  const loot = new RunLoot();
  const cap = 2;

  loot.push('fish');
  loot.push('bread');
  assert.equal(loot.isFull(cap), true);

  // 撞到挑担阿姨或被商贩拦截拿走最后 1 件面包：空出槽位并解除满嘴民愤
  const dropped = loot.dropTopItem();
  assert.equal(dropped, 'bread');
  assert.equal(loot.count, 1);
  assert.equal(loot.isFull(cap), false);

  // 再补偷 1 条金鱼重新填满容量：再次触发满嘴民愤，且金鱼价值 2 条但只占 1 格槽位
  loot.push('gold');
  assert.equal(loot.count, 2);
  assert.equal(loot.fishValue, 3);
  assert.equal(loot.isFull(cap), true);

  // 上墙成功送回存鱼清空嘴部后恢复未满态
  const delivered = loot.bankFish();
  assert.equal(delivered, 3);
  assert.equal(loot.count, 0);
  assert.equal(loot.isFull(cap), false);
});
