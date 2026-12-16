import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import * as THREE from 'three';

const srcDir = fileURLToPath(new URL('.', import.meta.url));

const built = await build({
  stdin: {
    contents: `export { createChalkMuralLibrary, preloadChalkMuralImages } from './chalk-murals.ts';
export { GeometryTracker, createMaterialLibrary, createStreetSegment, WORLD_METRICS } from './geometry.ts';`,
    resolveDir: srcDir,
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

const {
  createChalkMuralLibrary,
  preloadChalkMuralImages,
  GeometryTracker,
  createMaterialLibrary,
  createStreetSegment,
  WORLD_METRICS,
} = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

test('Node 无 DOM 环境下 preloadChalkMuralImages 与 createChalkMuralLibrary 可安全完成并暴露 6 个壁画条目', async () => {
  await preloadChalkMuralImages();
  const lib = createChalkMuralLibrary(4);
  await lib.ready;
  assert.equal(lib.entries.length, 6);
  assert.equal(lib.textures.length, 0);
  lib.dispose();
});

test('浏览器环境下支持并发预取解码、失败自动重试与二次建库复用零重复请求', async () => {
  const prevDoc = globalThis.document;
  const prevImage = globalThis.Image;
  const requestCounts = new Map();
  let failFirstYuziOnce = true;

  class MockImage {
    decoding = 'auto';
    onload = null;
    onerror = null;
    width = 512;
    height = 512;
    naturalWidth = 512;
    naturalHeight = 512;
    #src = '';

    decode() {
      return Promise.resolve();
    }

    get src() {
      return this.#src;
    }

    set src(value) {
      this.#src = value;
      requestCounts.set(value, (requestCounts.get(value) ?? 0) + 1);
      setTimeout(() => {
        if (failFirstYuziOnce && value.includes('chalk-yuzi')) {
          failFirstYuziOnce = false;
          this.onerror?.(new Event('error'));
          return;
        }
        this.onload?.(new Event('load'));
      }, 5);
    }
  }

  const drawCalls = [];
  const gutterCalls = [];
  const createdCanvases = [];
  const createMockCanvas = () => {
    const c = {
      width: 0,
      height: 0,
      getContext(kind) {
        if (kind !== '2d') return null;
        return {
          clearRect() {},
          drawImage(...args) {
            if (args.length <= 5) {
              const [img, x, y, w, h] = args;
              drawCalls.push({ src: img?.src, x, y, w, h });
            } else {
              gutterCalls.push(args);
            }
          },
        };
      },
    };
    createdCanvases.push(c);
    return c;
  };

  try {
    globalThis.document = {
      createElement(tag) {
        if (tag === 'canvas') return createMockCanvas();
        return {};
      },
    };
    globalThis.Image = MockImage;

    await preloadChalkMuralImages();
    const libA = createChalkMuralLibrary(4);
    await libA.ready;

    assert.equal(libA.entries.length, 6);
    assert.equal(libA.textures.length, 1, '6 张粉笔画应合批为 1 张 2048×1024 POT 图集贴图');
    assert.equal(createdCanvases[0]?.width, 2048);
    assert.equal(createdCanvases[0]?.height, 1024);
    assert.equal(drawCalls.length, 6, '每张壁画应合绘进图集画布');
    assert.equal(gutterCalls.length, 24, '6 张壁画四周各应硬件延拓 4 条 4px Gutter 防渗色');
    assert.equal(libA.atlasMaterial.visible, true);
    assert.equal(libA.atlasMaterial.opacity, 0.97);
    assert.equal(libA.textures[0].anisotropy, 4);
    assert.equal(libA.textures[0].colorSpace, THREE.SRGBColorSpace);
    for (let i = 0; i < libA.entries.length; i++) {
      const entry = libA.entries[i];
      assert.equal(entry.material, libA.atlasMaterial, `${entry.id} 应复用共享 atlasMaterial`);
      assert.ok(entry.uvRect.u0 >= 0 && entry.uvRect.u1 <= 1 && entry.uvRect.u1 > entry.uvRect.u0);
      assert.ok(entry.uvRect.v0 >= 0 && entry.uvRect.v1 <= 1 && entry.uvRect.v1 > entry.uvRect.v0);
      for (let j = i + 1; j < libA.entries.length; j++) {
        const other = libA.entries[j];
        const overlapU = Math.min(entry.uvRect.u1, other.uvRect.u1) - Math.max(entry.uvRect.u0, other.uvRect.u0);
        const overlapV = Math.min(entry.uvRect.v1, other.uvRect.v1) - Math.max(entry.uvRect.v0, other.uvRect.v0);
        assert.ok(overlapU <= 0 || overlapV <= 0, `${entry.id} 与 ${other.id} 的图集 UV 区域不应重叠`);
      }
    }

    // 所有 6 张图均已被预取解码且最多只多 1 次受控失败重试
    assert.equal(requestCounts.size, 6);
    const totalRequestsAfterFirst = [...requestCounts.values()].reduce((a, b) => a + b, 0);
    assert.equal(totalRequestsAfterFirst, 7);

    // 释放第一个库并新建第二个库，应复用已缓存图片，零新增网络请求
    libA.dispose();
    const libB = createChalkMuralLibrary(2);
    await libB.ready;

    const totalRequestsAfterSecond = [...requestCounts.values()].reduce((a, b) => a + b, 0);
    assert.equal(totalRequestsAfterSecond, 7, '二次建库不应重复发起网络图片请求');
    assert.equal(libB.textures.length, 1);
    assert.equal(libB.atlasMaterial.visible, true);
    assert.ok(libB.atlasMaterial.map);
    libB.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevImage === undefined) delete globalThis.Image;
    else globalThis.Image = prevImage;
  }
});

test('街段几何构造的粉笔画与防盗栏杆默认均可见且数量覆盖全段房屋', () => {
  const dummyTex = new THREE.Texture();
  const textures = {
    yardGrass: dummyTex,
    streetSurfaceAtlas: dummyTex,
    whiteWall: dummyTex,
    roofTileGray: dummyTex,
    awningAtlas: dummyTex,
    wood: dummyTex,
    contactShadow: dummyTex,
    boostTrail: dummyTex,
    foliagePainterly: dummyTex,
    warmGlowHalo: dummyTex,
    dispose() {},
  };
  const mats = createMaterialLibrary(textures, 1);
  const geo = new GeometryTracker();

  for (let segIdx = 0; segIdx < WORLD_METRICS.SEGMENT_COUNT; segIdx++) {
    const seg = createStreetSegment(mats, geo, segIdx, 42);
    const decals = seg.userData.muralDecals;
    const fences = seg.userData.fenceInsts;
    assert.ok(Array.isArray(decals) && decals.length > 0, `第 ${segIdx} 段应包含外墙粉笔画网格`);
    assert.ok(Array.isArray(fences) && fences.length === 2, `第 ${segIdx} 段应包含围墙防盗栏杆网格`);
    assert.ok(decals.every((d) => d.visible === true), `第 ${segIdx} 段粉笔画初始应全部可见`);
    assert.ok(fences.every((f) => f.visible === true), `第 ${segIdx} 段防盗栏杆初始应全部可见`);
  }

  geo.dispose();
  mats.dispose();
});

test('syncVendorShadowDetail 不再对可见街段内的粉笔画进行近距裁剪隐藏', async () => {
  const { build } = await import('esbuild');
  const { fileURLToPath } = await import('node:url');
  const built = await build({
    stdin: {
      contents: "export { SHADOW_AND_CULLING_POLICY, computeViewCullingWindows } from './run-rules.ts';",
      resolveDir: fileURLToPath(new URL('.', import.meta.url)),
      loader: 'ts',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  const rules = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
  const gameSource = fs.readFileSync(new URL('./game.ts', import.meta.url), 'utf8');
  const fnStart = gameSource.indexOf('private syncVendorShadowDetail(');
  assert.ok(fnStart >= 0, '应能定位 syncVendorShadowDetail 方法');
  const fnEnd = gameSource.indexOf('markFrameRendered()', fnStart);
  const fnBody = gameSource.slice(fnStart, fnEnd);

  // 确认取消了随 segDz <= 42..64 对墙画的裁剪隐藏，且街段/栏杆/商贩远距阈值推至屏幕顶边之外
  assert.match(fnBody, /const showMurals\s*=\s*true;/, '可见街段内的粉笔画应始终保持 visible = true');
  assert.doesNotMatch(
    fnBody,
    /const showMurals\s*=[^;]*segDz\s*<=/,
    '不应再使用 segDz 阈值把可见街段里的粉笔画提前隐藏',
  );
  assert.ok(rules.SHADOW_AND_CULLING_POLICY.maxSegDzPlayMin >= 92);
  assert.ok(rules.computeViewCullingWindows(16 / 9, false, 24).limitSegDz >= 92 + 24 * 0.55);
  assert.match(fnBody, /const showFences\s*=\s*true;/, '可见街段内的围墙防盗栏杆应始终保持 visible = true');
});
