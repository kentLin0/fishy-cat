import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const gameSource = fs.readFileSync(new URL('./game.ts', import.meta.url), 'utf8');

test('太阳阴影视锥盒扩大并前移且远裁剪面完整包容全屏高屋顶与远端角色斜影', () => {
  const spanMatch = gameSource.match(/private readonly shadowSpan\s*=\s*(\d+);/);
  assert.ok(spanMatch, '应声明 shadowSpan');
  assert.ok(Number(spanMatch[1]) >= 92, `shadowSpan 应 >= 92 以覆盖整片屏幕与屏外余量，实际 ${spanMatch[1]}`);

  const farMatch = gameSource.match(/this\.sunLight\.shadow\.camera\.far\s*=\s*(\d+);/);
  assert.ok(farMatch, '应配置 sunLight.shadow.camera.far');
  assert.ok(Number(farMatch[1]) >= 150, `shadow.camera.far 应 >= 150 防远端与夕阳斜影裁切，实际 ${farMatch[1]}`);

  const updateFnStart = gameSource.indexOf('private updateQuantizedSunShadow()');
  const updateFnEnd = gameSource.indexOf('private syncVendorShadowDetail()', updateFnStart);
  assert.ok(updateFnStart >= 0 && updateFnEnd > updateFnStart);
  const updateBody = gameSource.slice(updateFnStart, updateFnEnd);

  assert.match(updateBody, /const forwardLead\s*=/, '阴影中心应随视野角度向镜头前上方推进');
  assert.match(updateBody, /addScaledVector\(this\.sunBaseOffset,\s*2\.5\)/, '平行光源位置应沿光照反向拉远以防近光侧屋顶被 near 平面裁影');
});

test('syncVendorShadowDetail 彻底取消画面内阴影截断、人数限额及同类元素的屏内弹隐', () => {
  const fnStart = gameSource.indexOf('private syncVendorShadowDetail()');
  const fnEnd = gameSource.indexOf('markFrameRendered()', fnStart);
  assert.ok(fnStart >= 0 && fnEnd > fnStart);
  const fnBody = gameSource.slice(fnStart, fnEnd);

  // 不允许旧的人为阴影人数截断，否则同框挑担阿姨或追兵会在画面中半路没影或突然长出影子
  assert.doesNotMatch(fnBody, /stallVendorShadowCount\s*</);
  assert.doesNotMatch(fnBody, /activeShadowCount\s*</);
  assert.doesNotMatch(fnBody, /hideForPlayBottom/);

  // 街段、栏杆、墙画、桌台商品、商贩、路人视距与阴影投影均与屏外视锥对齐
  assert.match(fnBody, /const maxVendorDz\s*=\s*maxStallDz;/);
  assert.match(fnBody, /const showProps\s*=\s*true;/);
  assert.match(fnBody, /const showFences\s*=\s*true;/);
  assert.match(fnBody, /const showMurals\s*=\s*true;/);
  assert.match(fnBody, /const maxShadowDz\s*=\s*isHorizonView\s*\?\s*84\s*:\s*THREE\.MathUtils\.lerp\(66,\s*90/);
  assert.match(fnBody, /segDz\s*<=\s*\(isHorizonView\s*\?\s*96\s*:\s*THREE\.MathUtils\.lerp\(76,\s*102/);
});

test('无限模式猫薄荷与路人回收均严格在屏幕顶边视野外刷出，无屏内跳变现身', () => {
  assert.doesNotMatch(gameSource, /this\.layoutCatnipPots\(this\.catZ\s*-\s*26\)/, '不应在镜头正上方 26m 视野内直接刷出猫薄荷');
  assert.match(gameSource, /this\.layoutCatnipPots\(this\.catZ\s*-\s*STAGE_MECHANIC_TUNING\.CATNIP_VISION_HORIZON_M\)/);
  assert.match(gameSource, /frontPatrolZ\s*=\s*Math\.min\(frontPatrolZ\s*-\s*patrolStep,\s*this\.cameraAnchorZ\s*-\s*76\)/);
});
