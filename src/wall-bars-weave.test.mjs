import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: `export {
      WORLD_METRICS,
      snakeWeaveDxDz,
      snakeWeaveX,
    } from './geometry.ts';`,
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  loader: {
    '.ts': 'ts',
    '.webp': 'empty',
    '.glb': 'empty',
  },
  plugins: [
    {
      name: 'stub-static-assets',
      setup(b) {
        b.onResolve({ filter: /\.(webp|glb)(\?.*)?$/ }, (args) => ({
          path: args.path,
          namespace: 'stub-asset',
        }));
        b.onLoad({ filter: /.*/, namespace: 'stub-asset' }, (args) => ({
          contents: `export default ${JSON.stringify(args.path)};`,
          loader: 'js',
        }));
      },
    },
  ],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const { WORLD_METRICS, snakeWeaveDxDz, snakeWeaveX } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('围墙高度精确拉高至原 2.15m 的 1.4 倍，栏杆高度减低且间距精确缩短 1/3 并整除街段长度', () => {
  assert.ok(Math.abs(WORLD_METRICS.WALL_TOP_Y - 2.15 * 1.4) < 1e-9);
  assert.equal(WORLD_METRICS.WALL_TOP_Y, 3.01);

  assert.ok(Math.abs(WORLD_METRICS.WALL_BAR_SPACING - 1.8 * (2 / 3)) < 1e-9);
  assert.equal(WORLD_METRICS.WALL_BAR_SPACING, 1.2);

  assert.equal(WORLD_METRICS.WALL_BAR_HEIGHT, 0.54);

  const barsPerSegment = WORLD_METRICS.SEGMENT_LENGTH / WORLD_METRICS.WALL_BAR_SPACING;
  assert.equal(barsPerSegment, 24);
  assert.equal(Math.round(barsPerSegment), barsPerSegment);
});

test('跨 13 个循环街段的每根栏杆世界坐标处严格左右交替绕杆、零穿柱且两杆中点精确穿过中心线', () => {
  const L = WORLD_METRICS.SEGMENT_LENGTH;
  const spacing = WORLD_METRICS.WALL_BAR_SPACING;
  const barCount = Math.round(L / spacing);
  const amp = 0.38;
  const barRadius = 0.062;
  const snakeHalfWidth = 0.205;

  let prevX = 0;
  let checkedBars = 0;

  for (let segIdx = 0; segIdx <= 12; segIdx++) {
    const segZ = L * (0.5 - segIdx);
    for (let k = barCount - 1; k >= 0; k--) {
      const bz = -L / 2 + spacing * 0.5 + k * spacing;
      const barWorldZ = segZ + bz;
      const xAtBar = snakeWeaveX(barWorldZ, amp);
      const slopeAtBar = snakeWeaveDxDz(barWorldZ, amp);

      assert.ok(
        Math.abs(Math.abs(xAtBar) - amp) < 1e-9,
        `seg=${segIdx}, k=${k}, z=${barWorldZ} 处应达极值 ±${amp}，实际 ${xAtBar}`,
      );
      assert.ok(
        Math.abs(slopeAtBar) < 1e-9,
        `seg=${segIdx}, k=${k} 处导数应为零以切线平顺绕柱，实际 ${slopeAtBar}`,
      );

      // 柱心距蛇身表面留有充足净空，且蛇身外缘不超出墙顶压条范围
      const clearanceFromBar = Math.abs(xAtBar) - snakeHalfWidth - barRadius;
      assert.ok(clearanceFromBar > 0.11, `绕柱间隙不足 0.11m：实际 ${clearanceFromBar.toFixed(4)}m`);
      assert.ok(
        Math.abs(xAtBar) + snakeHalfWidth < WORLD_METRICS.WALL_CAP_WIDTH * 0.5 + 0.02,
        `蛇身外缘偏出墙顶：${Math.abs(xAtBar) + snakeHalfWidth}`,
      );

      if (checkedBars > 0) {
        assert.ok(
          xAtBar * prevX < 0,
          `相邻两杆必须严格左右交替绕行：prev=${prevX}, cur=${xAtBar} (seg=${segIdx}, k=${k})`,
        );
      }

      // 两杆正中间精确穿越中轴线 x = 0
      const midZ = barWorldZ - spacing * 0.5;
      const xAtMid = snakeWeaveX(midZ, amp);
      assert.ok(Math.abs(xAtMid) < 1e-9, `两杆中点 z=${midZ} 应过中轴线 0，实际 ${xAtMid}`);

      prevX = xAtBar;
      checkedBars++;
    }
  }

  assert.equal(checkedBars, 13 * 24);
});
