import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: [
      "export { SHADOW_AND_CULLING_POLICY, computeViewCullingWindows } from './run-rules.ts';",
      "export { STAGE_MECHANIC_TUNING } from './stage-mechanics.ts';",
    ].join(' '),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const mod = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
const gameSource = fs.readFileSync(new URL('./game.ts', import.meta.url), 'utf8');

test('SHADOW_AND_CULLING_POLICY 覆盖全屏高屋顶与远端斜影边界并被 game.ts 真实接入', () => {
  const policy = mod.SHADOW_AND_CULLING_POLICY;
  assert.ok(policy.shadowSpan >= 92, `shadowSpan 应 >= 92，实际 ${policy.shadowSpan}`);
  assert.ok(policy.shadowCameraFar >= 150, `shadowCameraFar 应 >= 150，实际 ${policy.shadowCameraFar}`);
  assert.ok(policy.sunDistanceScale >= 2.5, `sunDistanceScale 应 >= 2.5，实际 ${policy.sunDistanceScale}`);
  assert.equal(policy.disableInViewShadowCap, true);
  assert.equal(policy.alwaysShowSegmentPropsFencesMurals, true);

  // 横屏 / 竖屏 / 平视（主页与结局）三类相机的视距窗口均应无断层
  const desktopWin = mod.computeViewCullingWindows(16 / 9, false, 24);
  const portraitWin = mod.computeViewCullingWindows(390 / 844, false, 24);
  const horizonWin = mod.computeViewCullingWindows(16 / 9, true, 24);

  for (const [label, win] of [
    ['desktop', desktopWin],
    ['portrait', portraitWin],
    ['horizon', horizonWin],
  ]) {
    assert.ok(win.forwardLead >= 20, `${label} forwardLead 应 >= 20`);
    assert.equal(win.maxVendorDz, win.maxStallDz, `${label} 商贩与摊位视距应完全对齐`);
    assert.ok(win.maxShadowDz >= 66, `${label} maxShadowDz 应 >= 66`);
    assert.ok(win.segShadowDz >= win.maxShadowDz, `${label} 建筑阴影视距不应早于实体截断`);
    assert.ok(win.limitSegDz > win.maxStallDz, `${label} 街段裁剪视距应包住最远摊位`);
    assert.ok(win.buntingFarDz >= win.maxShadowDz, `${label} 彩旗远裁不应早于阴影视距`);
  }
  assert.ok(portraitWin.maxShadowDz > desktopWin.maxShadowDz, '竖屏斜视更深，maxShadowDz 应大于横屏');

  // 确认 game.ts 真实引用策略常量而非死数字分叉
  assert.match(gameSource, /SHADOW_AND_CULLING_POLICY\.shadowSpan/);
  assert.match(gameSource, /SHADOW_AND_CULLING_POLICY\.shadowCameraFar/);
  assert.match(gameSource, /SHADOW_AND_CULLING_POLICY\.sunDistanceScale/);
  assert.match(gameSource, /computeViewCullingWindows\(/);
});

test('syncVendorShadowDetail 彻底取消画面内阴影截断、人数限额及同类元素的屏内弹隐', () => {
  const fnStart = gameSource.indexOf('private syncVendorShadowDetail(');
  const fnEnd = gameSource.indexOf('markFrameRendered()', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  const fnBody = gameSource.slice(fnStart, fnEnd);

  assert.doesNotMatch(fnBody, /stallVendorShadowCount\s*</);
  assert.doesNotMatch(fnBody, /activeShadowCount\s*</);
  assert.doesNotMatch(fnBody, /hideForPlayBottom/);
  assert.match(fnBody, /const showProps\s*=\s*true;/);
  assert.match(fnBody, /const showFences\s*=\s*true;/);
  assert.match(fnBody, /const showMurals\s*=\s*true;/);
});

test('无限模式猫薄荷与路人回收均严格在屏幕顶边视野外刷出，无屏内跳变现身', () => {
  assert.ok(mod.STAGE_MECHANIC_TUNING.CATNIP_VISION_HORIZON_M >= 68);
  assert.ok(mod.SHADOW_AND_CULLING_POLICY.patrolRespawnHorizonDz >= 76);
  assert.doesNotMatch(gameSource, /this\.layoutCatnipPots\(this\.catZ\s*-\s*26\)/, '不应在镜头正上方 26m 视野内直接刷出猫薄荷');
  assert.match(gameSource, /this\.layoutCatnipPots\(this\.catZ\s*-\s*STAGE_MECHANIC_TUNING\.CATNIP_VISION_HORIZON_M\)/);
  assert.match(gameSource, /SHADOW_AND_CULLING_POLICY\.patrolRespawnHorizonDz/);
});
