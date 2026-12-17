import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const built = await build({
  stdin: {
    contents: [
      "export * from './shop-talents.ts';",
      "export * from './roguelike-cards.ts';",
      "export * from './daily-special.ts';",
      "export * from './vendor-barks.ts';",
      "export { setLocale, getLocale } from './i18n.ts';",
      "export { ROGUELIKE_CARD_ICON_ART, WANTED_ROOF_PAW_ART } from './ui/home-art.ts';",
      "export { RunLoot } from './run-loot.ts';",
      "export { computeWantedTitle, formatLocalDateStamp, formatWantedLeaderboardCopy, formatWantedPosterMetaCopy } from './ui/wanted-poster.ts';",
      "export { computeRankAndBeatPct, GameLeaderboardService } from './leaderboard-service.ts';",
      "export { resolveEasyParkourMode } from './settings.ts';",
      "export { RewardedAdController } from './ad-rewards.ts';",
      "export { PlayerProgression } from './progression.ts';",
      "export { STAGE_MECHANIC_TUNING } from './stage-mechanics.ts';",
      "export { ALL_LEVELS, computeLevelClearStars } from './levels.ts';",
      "export * from './run-rules.ts';",
      "export { PregameBlindboxOverlay } from './ui/pregame-blindbox.ts';",
      "export { createProceduralTextures } from './textures.ts';",
      "export { GeometryTracker, createMaterialLibrary, createStreetSurfaceBox, createAwningBoxGeometry } from './geometry.ts';",
      "export { createChalkMuralLibrary } from './chalk-murals.ts';",
      "export { RenderQuality, ShadowRefreshClock } from './display/render-quality.ts';",
      "export { RoguelikeDraftOverlay } from './ui/roguelike-draft-modal.ts';",
      "export { AUDIO_MASTER_DSP_CONFIG, buildMasterDspChain } from './audio.ts';",
    ].join(' '),
    resolveDir: fileURLToPath(new URL('.', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  loader: {
    '.ts': 'ts',
    '.webp': 'dataurl',
    '.png': 'dataurl',
    '.glb': 'empty',
    '.mp3': 'empty',
    '.wav': 'empty',
  },
  plugins: [
    {
      name: 'stub-binary-assets',
      setup(b) {
        b.onResolve({ filter: /\.(glb|mp3|wav)(\?.*)?$/ }, (args) => ({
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
});

const mod = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('shop-talents 4 项天赋配置、升级成本曲线与加成计算正确', () => {
  assert.equal(mod.ALL_SHOP_TALENT_IDS.length, 4);
  assert.deepEqual([...mod.TALENT_UPGRADE_COSTS], [15, 25, 40, 60, 85]);
  assert.equal(mod.getNextTalentCost(0), 15);
  assert.equal(mod.getNextTalentCost(4), 85);
  assert.equal(mod.getNextTalentCost(5), null);

  assert.equal(mod.getTalentBountyExtra(0), 0);
  assert.equal(mod.getTalentBountyExtra(1), 1);
  assert.equal(mod.getTalentBountyExtra(5), 3);
  assert.ok(mod.getTalentCatnipExtraSec(5) > 1.7 && mod.getTalentCatnipExtraSec(5) < 1.8);
  assert.ok(mod.getTalentCounterPowerMul(5) > 1.7);
  assert.ok(Math.abs(mod.getTalentGoldenBonusChance(5) - 0.15) < 1e-6);

  const merged = mod.mergeTalentLevels(
    { bounty_plus: 2, catnip_duration: 1, orange_stun: 0, golden_chance: 5 },
    { bounty_plus: 1, catnip_duration: 4, orange_stun: 3, golden_chance: 2 },
  );
  assert.deepEqual(merged, {
    bounty_plus: 2,
    catnip_duration: 4,
    orange_stun: 3,
    golden_chance: 5,
  });
});

test('roguelike-cards 10 张立竿见影卡映射、盲盒 3 选 1 过滤、限时加时与 RunLoot 直接入篓', () => {
  assert.equal(mod.ROGUELIKE_CARDS.length, 10);
  assert.equal(mod.PREGAME_BLINDBOX_PICK_COUNT, 1);

  const expectedIds = [
    'time_extend',
    'fish_immunity',
    'auto_snatch',
    'orange_cannon',
    'catnip_spawn',
    'catnip_duration',
    'bottomless_stomach',
    'golden_fortune',
    'buy_one_get_one',
    'high_voltage',
  ];
  assert.deepEqual(
    mod.ROGUELIKE_CARDS.map((c) => c.id),
    expectedIds,
  );

  // 10 张卡对应 10 枚独立非空图标（其中 ico-bogo-fish 为同套双鱼礼结占位图）
  const iconUrls = expectedIds.map((id) => mod.ROGUELIKE_CARD_ICON_ART[id]);
  assert.equal(iconUrls.every((u) => typeof u === 'string' && u.length > 0), true);
  assert.equal(new Set(iconUrls).size, 10, '10 张技能卡图标应各自独立不重复');

  for (let i = 0; i < 30; i++) {
    const cards = mod.drawBlindboxThreeCards();
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards.map((c) => c.id)).size, 3);
  }

  // 第 2 关（限时 48s 但无猫薄荷）：100 次盲盒抽卡绝不出现两张猫薄荷卡，但可抽出单局加时
  const lv2Ctx = {
    mode: 'stage',
    level: 2,
    hasTimer: true,
    hasCatnip: false,
    hasGoldenFish: false,
    catStealCapacity: 2,
  };
  let sawTimeExtendInLv2 = false;
  for (let i = 0; i < 100; i++) {
    const cards = mod.drawBlindboxThreeCards(Math.random, lv2Ctx);
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards.map((c) => c.id)).size, 3);
    assert.ok(!cards.some((c) => c.id === 'catnip_spawn'), '第 2 关无猫薄荷，不得抽出薄荷满街');
    assert.ok(!cards.some((c) => c.id === 'catnip_duration'), '第 2 关无猫薄荷，不得抽出超长薄荷');
    if (cards.some((c) => c.id === 'time_extend')) sawTimeExtendInLv2 = true;
  }
  assert.equal(sawTimeExtendInLv2, true, '第 2 关有限时倒计时，应可抽出单局加时 (+10s)');

  // 第 10 关与无尽模式均无单局倒计时，绝不得抽出单局加时；第 3 关/第 10 关/无尽均可抽出猫薄荷卡
  const lv10Ctx = { mode: 'stage', level: 10, hasTimer: false, hasCatnip: true, hasGoldenFish: true };
  const endlessCtx = { mode: 'endless', hasTimer: false, hasCatnip: true, hasGoldenFish: true, catStealCapacity: 2 };
  let sawCatnipInLv3 = false;
  let sawCatnipSpawnInEndless = false;
  let sawCatnipDurInEndless = false;
  const lv3Ctx = { mode: 'stage', level: 3, hasTimer: true, hasCatnip: true, hasGoldenFish: false, catStealCapacity: 3 };
  for (let i = 0; i < 100; i++) {
    const lv10Cards = mod.drawBlindboxThreeCards(Math.random, lv10Ctx);
    assert.ok(!lv10Cards.some((c) => c.id === 'time_extend'), '第 10 关无限时倒计时，不得抽出单局加时');
    const endCards = mod.drawBlindboxThreeCards(Math.random, endlessCtx);
    assert.ok(!endCards.some((c) => c.id === 'time_extend'), '无尽模式无限时倒计时，不得抽出单局加时');
    if (mod.drawBlindboxThreeCards(Math.random, lv3Ctx).some((c) => c.id === 'catnip_spawn' || c.id === 'catnip_duration')) {
      sawCatnipInLv3 = true;
    }
    if (endCards.some((c) => c.id === 'catnip_spawn')) sawCatnipSpawnInEndless = true;
    if (endCards.some((c) => c.id === 'catnip_duration')) sawCatnipDurInEndless = true;
  }
  assert.equal(sawCatnipInLv3, true, '第 3 关已开启猫薄荷，应可抽出猫薄荷类卡牌');
  assert.equal(sawCatnipSpawnInEndless, true, '无尽模式应可抽出薄荷满街');
  assert.equal(sawCatnipDurInEndless, true, '无尽模式应可抽出超长薄荷');

  // RunLoot.addDirectBankedFish 直接入篓不占嘴槽
  const loot = new mod.RunLoot();
  loot.push('fish');
  assert.equal(loot.count, 1);
  assert.equal(loot.bankedFish, 0);
  const afterDirect = loot.addDirectBankedFish(1);
  assert.equal(afterDirect, 1);
  assert.equal(loot.bankedFish, 1);
  assert.equal(loot.count, 1);

  const nearMax = {};
  for (const card of mod.ROGUELIKE_CARDS.slice(0, -3)) {
    nearMax[card.id] = card.maxStacks;
  }
  const expectedTailIds = mod.ROGUELIKE_CARDS.slice(-3).map((c) => c.id);
  const choices = mod.rollRoguelikeChoices(nearMax);
  assert.equal(choices.length, 3);
  assert.equal(new Set(choices.map((c) => c.id)).size, 3);
  for (const c of choices) {
    assert.ok(expectedTailIds.includes(c.id));
  }

  assert.deepEqual(mod.computeEvolutionTier(0), { tier: 0, scaleMul: 1.0, goldenAura: false, nextMilestone: 3 });
  assert.deepEqual(mod.computeEvolutionTier(3), { tier: 1, scaleMul: 1.08, goldenAura: true, nextMilestone: 6 });
  assert.deepEqual(mod.computeEvolutionTier(6), { tier: 2, scaleMul: 1.16, goldenAura: true, nextMilestone: null });
});

test('daily-special 同日确定性种子与星期一到星期日 7 主题全覆盖', () => {
  const d1 = mod.resolveDailySpecialConfig('2026-12-14');
  const d2 = mod.resolveDailySpecialConfig('2026-12-14');
  assert.equal(d1.seed, d2.seed);
  assert.equal(d1.theme.id, d2.theme.id);
  assert.equal(mod.getAllDailyThemes().length, 7);

  const r1 = mod.createSeededRng(d1.seed);
  const r2 = mod.createSeededRng(d2.seed);
  for (let i = 0; i < 12; i++) {
    assert.equal(r1(), r2());
  }
});

test('vendor-barks 拥有 150+ 条中英双语原味市井热梗台词库', () => {
  const barks = Object.values(mod.VENDOR_BARK_BANK).flat();
  assert.ok(barks.length >= 150, `当前仅 ${barks.length} 条，应 >= 150`);
  assert.equal(barks.length, mod.TOTAL_BARK_LINES_COUNT);
  for (const item of barks) {
    assert.ok(item.zh.trim().length > 0);
    assert.ok(item.en.trim().length > 0);
  }
  assert.ok(barks.some((b) => b.zh.includes('绝育')), '应保留“今天必须绝育！”原味网梗');
  assert.ok(barks.some((b) => b.zh.includes('赣南脐橙')), '应包含赣南脐橙热梗');
});

test('wanted-poster 8 档动态幽默称号与基于真实排行榜的超越全街计算（云端优先 + 本地兜底）', async () => {
  const base = {
    mode: 'stage',
    level: 3,
    levelName: '夜市巷口',
    catId: 'yuzi',
    fishEaten: 6,
    goldenFishStolen: 0,
    fishLostCount: 0,
    netCounters: 0,
    catnipKnocks: 0,
    outrageCount: 0,
    shockedThisRun: false,
    bestSingleHaul: 1,
    elapsedMs: 24500,
    cleared: true,
  };
  assert.equal(mod.computeWantedTitle({ ...base, netCounters: 2 }).titleZh, '水果摊恐怖分子');
  assert.equal(mod.computeWantedTitle({ ...base, catnipKnocks: 3 }).titleZh, '菜市场泥头猫');
  assert.equal(mod.computeWantedTitle({ ...base, shockedThisRun: true }).titleZh, '带电蹦迪王');
  assert.equal(mod.computeWantedTitle({ ...base, fishEaten: 0, cleared: false }).titleZh, '含泪空军胖橘');
  assert.equal(mod.computeWantedTitle({ ...base, bestSingleHaul: 3 }).titleZh, '十里八乡鱼贩克星');

  // 0b. 5 只猫咪各自的空军称号动态适配 + 屋檐小猫爪切图完整映射且互异
  const emptyExpectations = [
    ['yuzi', '含泪空军胖橘', 'Empty-Pawed Orange', '嫌疑哈基米：柚子（元气胖橘）'],
    ['lizi', '含泪空军小暹罗', 'Empty-Pawed Siamese', '嫌疑哈基米：栗子（黑脸暹罗）'],
    ['fantuan', '含泪空军奶牛猫', 'Empty-Pawed Tuxedo', '嫌疑哈基米：饭团（黑白奶牛）'],
    ['yuyuan', '含泪空军灰团子', 'Empty-Pawed Gray Chonker', '嫌疑哈基米：芋圆（发腮灰短）'],
    ['yunduo', '含泪空军雪白喵', 'Empty-Pawed Snowball', '嫌疑哈基米：云朵（雪白长毛）'],
  ];
  const prevLocale = mod.getLocale();
  mod.setLocale('zh', false);
  try {
    for (const [catId, expectedZh, expectedEn, expectedSuspectZh] of emptyExpectations) {
      const zeroFail = mod.computeWantedTitle({ ...base, catId, fishEaten: 0, cleared: false });
      assert.equal(zeroFail.titleZh, expectedZh, `${catId} 0 鱼翻车中文称号不匹配`);
      assert.equal(zeroFail.titleEn, expectedEn, `${catId} 0 鱼翻车英文称号不匹配`);

      const dropFail = mod.computeWantedTitle({ ...base, catId, fishLostCount: 3 });
      assert.equal(dropFail.titleZh, expectedZh, `${catId} 掉鱼 >=3 中文称号不匹配`);
      assert.equal(dropFail.titleEn, expectedEn, `${catId} 掉鱼 >=3 英文称号不匹配`);

      const meta = mod.formatWantedPosterMetaCopy({ ...base, catId, fishEaten: 0, cleared: false });
      assert.equal(meta.suspectZh, expectedSuspectZh);
      assert.equal(meta.quotedTitleZh, `「${expectedZh}」`);
    }
  } finally {
    mod.setLocale(prevLocale, false);
  }
  const pawKeys = Object.keys(mod.WANTED_ROOF_PAW_ART);
  assert.deepEqual(pawKeys.sort(), ['fantuan', 'lizi', 'yunduo', 'yuyuan', 'yuzi']);
  const pawUrls = Object.values(mod.WANTED_ROOF_PAW_ART);
  assert.equal(pawUrls.every((u) => typeof u === 'string' && u.length > 0), true);
  assert.equal(new Set(pawUrls).size, 5, '5 只猫咪屋檐小猫爪切图资源应当互异');

  // 1. 纯数学计算：升序（速通榜）与降序（无限鱼数榜）名次及真实超越比例
  const ascTop = mod.computeRankAndBeatPct([12000, 15000, 18000, 22000, 30000], 12000, 'asc');
  assert.deepEqual(ascTop, { rank: 1, total: 5, beatPct: 100 });
  const ascMid = mod.computeRankAndBeatPct([12000, 15000, 18000, 22000, 30000], 18000, 'asc');
  assert.deepEqual(ascMid, { rank: 3, total: 5, beatPct: 50 });
  const descLast = mod.computeRankAndBeatPct([50, 40, 30, 20], 10, 'desc');
  assert.deepEqual(descLast, { rank: 5, total: 5, beatPct: 0 });

  // 2. 平台返回 LOCAL_ONLY 时自动以本地排行榜兜底
  const offlineBridge = {
    target: 'test',
    isReady: () => false,
    whenReady: async () => {},
    getPlayerId: () => 'cat_local',
    getPlayerName: () => '本地小橘',
    onStateChange: () => () => {},
    createLeaderboard: () => ({
      supported: false,
      configure() {},
      report: async () => ({ result: 'LOCAL_ONLY' }),
      query: async () => ({ result: 'LOCAL_ONLY', items: [], self: null, total: 0 }),
    }),
  };
  const localSvc = new mod.GameLeaderboardService(offlineBridge);
  const localBoard = await localSvc.fetchBoard('level', 2);
  assert.equal(localBoard.source, 'local');
  assert.equal(localBoard.status, 'ok');
  assert.equal(localBoard.items.length, 8);

  const stageUnqualified = await localSvc.evaluateRunOnLeaderboard({
    mode: 'stage',
    level: 2,
    cleared: false,
    elapsedMs: 12000,
    fishEaten: 3,
  });
  assert.equal(stageUnqualified.qualified, false);
  const unrankedCopy = mod.formatWantedLeaderboardCopy(stageUnqualified, false);
  assert.ok(unrankedCopy.topZh.includes('未上榜'));

  const endlessZero = await localSvc.evaluateRunOnLeaderboard({
    mode: 'endless',
    level: 0,
    cleared: false,
    elapsedMs: 18000,
    fishEaten: 0,
  });
  assert.equal(endlessZero.qualified, false);

  const endlessRank = await localSvc.evaluateRunOnLeaderboard({
    mode: 'endless',
    level: 0,
    cleared: false,
    elapsedMs: 32000,
    fishEaten: 25,
  });
  assert.equal(endlessRank.qualified, true);
  assert.equal(endlessRank.source, 'local');
  assert.equal(endlessRank.rank, 3);
  assert.equal(endlessRank.beatPct, 75);
  const endlessCopy = mod.formatWantedLeaderboardCopy(endlessRank, false);
  assert.ok(endlessCopy.topZh.includes('无限偷鱼榜 · 第 3 名'));
  assert.ok(endlessCopy.bottomZh.includes('超越全街 75% 哈基米'));
  const endlessDailyCopy = mod.formatWantedLeaderboardCopy(endlessRank, true);
  assert.ok(endlessDailyCopy.topZh.includes('无限偷鱼榜 · 第 3 名'));

  // 3. 平台返回云端榜单数据时优先采信云端榜单并计算超越百分比
  const cloudBridge = {
    target: 'test',
    isReady: () => true,
    whenReady: async () => {},
    getPlayerId: () => 'p_me',
    getPlayerName: () => '云端橘座',
    onStateChange: () => () => {},
    createLeaderboard: () => ({
      supported: true,
      configure() {},
      report: async () => ({ result: 'OK' }),
      query: async () => ({
        result: 'OK',
        items: [
          { rank: 1, player_id: 'u1', player_name: 'A', score: 11000 },
          { rank: 2, player_id: 'p_me', player_name: '云端橘座', score: 14500 },
          { rank: 3, player_id: 'u3', player_name: 'B', score: 19000 },
          { rank: 4, player_id: 'u4', player_name: 'C', score: 25000 },
        ],
        self: { rank: 2, player_id: 'p_me', player_name: '云端橘座', score: 14500 },
        total: 4,
      }),
    }),
  };
  const cloudSvc = new mod.GameLeaderboardService(cloudBridge);
  const cloudEval = await cloudSvc.evaluateRunOnLeaderboard({
    mode: 'stage',
    level: 2,
    cleared: true,
    elapsedMs: 14500,
    fishEaten: 4,
  });
  assert.equal(cloudEval.qualified, true);
  assert.equal(cloudEval.source, 'platform');
  assert.equal(cloudEval.rank, 2);
  assert.equal(cloudEval.beatPct, 67);
});

test('wanted-poster 同源元文案 formatWantedPosterMetaCopy 与本地日期印章 formatLocalDateStamp 校验', () => {
  const prevLocale = mod.getLocale();
  mod.setLocale('zh', false);
  try {
    const fixedDate = new Date(2026, 11, 15, 9, 30, 0);
    assert.equal(mod.formatLocalDateStamp(fixedDate), '2026-12-15');

    const sirenMeta = mod.formatWantedPosterMetaCopy(
      {
        mode: 'stage',
        level: 2,
        levelName: '街巷初探',
        catId: 'yuzi',
        fishEaten: 4,
        goldenFishStolen: 0,
        fishLostCount: 0,
        netCounters: 0,
        produceHits: 0,
        catnipKnocks: 0,
        outrageCount: 2,
        shockedThisRun: false,
        bestSingleHaul: 2,
        elapsedMs: 27500,
        cleared: true,
      },
      fixedDate,
    );
    assert.equal(sirenMeta.headerTitleZh, '菜市场紧急通缉令');
    assert.equal(sirenMeta.stageSubZh, '第 2 关 · 街巷初探');
    assert.equal(sirenMeta.ribbonZh, '紧急通缉');
    assert.equal(sirenMeta.stampZh, '民愤拉满');
    assert.equal(sirenMeta.suspectZh, '嫌疑哈基米：柚子（元气胖橘）');
    assert.equal(sirenMeta.quotedTitleZh, '「全街拉警报刺头」');
    assert.equal(sirenMeta.counterVal, '0 / 0');
    assert.equal(sirenMeta.issuerZh, '《爱吃鱼的猫》菜市场治安联防办 · 2026-12-15');

    const metaWithCounters = mod.formatWantedPosterMetaCopy(
      {
        mode: 'endless',
        level: 0,
        levelName: '',
        catId: 'yuzi',
        fishEaten: 8,
        goldenFishStolen: 1,
        fishLostCount: 0,
        netCounters: 1,
        produceHits: 2,
        catnipKnocks: 3,
        outrageCount: 2,
        shockedThisRun: false,
        bestSingleHaul: 3,
        elapsedMs: 32000,
        cleared: false,
      },
      fixedDate,
    );
    assert.equal(metaWithCounters.stageSubZh, '肉鸽无限模式 · 街头狂飙');
    assert.equal(metaWithCounters.counterVal, '2 / 3');
    assert.equal(metaWithCounters.quotedTitleZh, '「菜市场泥头猫」');

    const dailyEndlessMeta = mod.formatWantedPosterMetaCopy(
      {
        mode: 'endless',
        level: 0,
        levelName: '',
        catId: 'yuzi',
        fishEaten: 10,
        goldenFishStolen: 1,
        fishLostCount: 0,
        netCounters: 0,
        produceHits: 1,
        catnipKnocks: 0,
        outrageCount: 1,
        shockedThisRun: false,
        bestSingleHaul: 3,
        elapsedMs: 36000,
        cleared: false,
        isDailySpecial: true,
        dailyThemeName: '大胃王早市',
      },
      fixedDate,
    );
    assert.equal(dailyEndlessMeta.stageSubZh, '肉鸽无限 · 大胃王早市');
  } finally {
    mod.setLocale(prevLocale, false);
  }
});

test('首页双卡已移除独立今日特供横幅入口并保持纯粹双模式卡', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const urlMod = await import('node:url');
  const srcRoot = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
  const modeSelectTs = fsMod.readFileSync(pathMod.join(srcRoot, 'ui', 'mode-select.ts'), 'utf8');
  assert.doesNotMatch(modeSelectTs, /open-daily-special/);
  assert.doesNotMatch(modeSelectTs, /home-daily-banner-btn/);
  assert.match(modeSelectTs, /mode-card-stage/);
  assert.match(modeSelectTs, /mode-card-endless/);
});

test('resolveEasyParkourMode 移动端默认开启、PC 默认关闭且手动优先', () => {
  assert.equal(mod.resolveEasyParkourMode({ easyParkourMode: false, easyParkourUserSet: false }, 'mobile'), true);
  assert.equal(mod.resolveEasyParkourMode({ easyParkourMode: true, easyParkourUserSet: false }, 'desktop'), false);
  assert.equal(mod.resolveEasyParkourMode({ easyParkourMode: false, easyParkourUserSet: true }, 'mobile'), false);
  assert.equal(mod.resolveEasyParkourMode({ easyParkourMode: true, easyParkourUserSet: true }, 'desktop'), true);
});

test('RewardedAdController.claimPregameBlindbox 幂等与并发锁定校验', async () => {
  const storage = new Map();
  const localStorageStub = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => { storage.set(k, v); },
    removeItem: (k) => { storage.delete(k); },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorageStub });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: localStorageStub,
      location: { search: '', hostname: 'localhost', protocol: 'http:' },
      addEventListener() {},
      removeEventListener() {},
    },
  });
  let showCalls = 0;
  const adAdapter = {
    checkSupported: async () => true,
    isSupported: () => true,
    onSupportChange: () => () => {},
    showRewardedVideo: async () => {
      showCalls += 1;
      return { status: 'rewarded', rewarded: true };
    },
    dispose() {},
  };
  const bridge = {
    target: 'test',
    isReady: () => true,
    whenReady: async () => ({ ready: true, sdkReady: true, mode: 'platform', playerName: 'Tester', playerId: 'u_1' }),
    onStateChange: () => () => {},
    createCloudSave: () => ({
      disposed: false,
      setDebounceMs() {},
      loadCloud: async () => ({ result: 'empty', source: 'local', fields: {} }),
      setFields: async () => ({ result: 'noop', source: 'local' }),
      flush: async () => ({ result: 'noop', source: 'local' }),
      dispose() { this.disposed = true; },
    }),
    createRewardedAd: () => adAdapter,
  };
  const prog = new mod.PlayerProgression(bridge);
  const ads = new mod.RewardedAdController(bridge, prog);
  const r1 = await ads.claimPregameBlindbox('attempt_1');
  assert.equal(r1.ok, true);
  const rDup = await ads.claimPregameBlindbox('attempt_1');
  assert.equal(rDup.ok, false);
  assert.equal(showCalls, 1);
  ads.dispose();
  prog.dispose();
});

test('全局无障碍焦点框圆角规范守卫：所有可聚焦控件兜底圆角、3D 秘籍卡双层圆角衬底且零直角退化', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const urlMod = await import('node:url');
  const srcRoot = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
  const styleCss = fsMod.readFileSync(pathMod.join(srcRoot, 'style.css'), 'utf8');

  // 1. 零权重全局圆角兜底必须存在
  assert.match(
    styleCss,
    /:where\(#game\)\s*:where\([^\{]*button[^\{]*\)\s*\{[^}]*border-radius:\s*var\(--a11y-focus-radius,\s*\d+px\)/s,
    '缺少 :where(#game) 全局可聚焦控件圆角兜底规则',
  );

  // 2. 3D 秘籍卡 / 盲盒卡须禁用宿主裸 outline，改用 z-index: 0 双层圆角伪元素衬底，且立绘框处于 z-index: 1
  assert.match(
    styleCss,
    /#game\s+\.viral-codex-card:focus-visible\s*\{\s*outline:\s*none;\s*\}/s,
    '.viral-codex-card:focus-visible 必须设置 outline: none 以消除透明卡片外延直角框',
  );
  assert.match(
    styleCss,
    /#game\s+\.viral-codex-card:focus-visible::before\s*\{[^}]*border-radius:\s*[1-9]\d*px[^}]*z-index:\s*0/s,
    '.viral-codex-card:focus-visible::before 必须声明圆角 border-radius 与 z-index: 0',
  );
  assert.match(
    styleCss,
    /#game\s+\.viral-codex-card:focus-visible::after\s*\{[^}]*border-radius:\s*[1-9]\d*px[^}]*z-index:\s*0/s,
    '.viral-codex-card:focus-visible::after 必须声明圆角 border-radius 与 z-index: 0',
  );
  assert.match(
    styleCss,
    /\.codex-frame-img\s*\{[^}]*z-index:\s*1\b/s,
    '.codex-frame-img 必须设置 z-index: 1 以压在焦点环伪元素上方，避免切穿皇冠顶饰',
  );

  // 3. 木质圆钮与软黏土胶囊按钮必须具有圆角双层焦点环
  assert.match(
    styleCss,
    /#game\s+\.lv-round-wood-btn:focus-visible\s*\{[^}]*border-radius:\s*(?:999px|50%)/s,
  );
  assert.match(
    styleCss,
    /#game\s+\.btn-clay-img:focus-visible\s*\{[^}]*border-radius:\s*999px/s,
  );
  assert.match(
    styleCss,
    /#game\s+\.btn-wanted-trigger:focus-visible\s*\{\s*outline:\s*none;\s*\}/s,
    '.btn-wanted-trigger:focus-visible 必须禁用宿主裸 outline',
  );
  assert.match(
    styleCss,
    /#game\s+\.btn-wanted-trigger:focus-visible::before\s*\{[^}]*border-radius:\s*999px[^}]*z-index:\s*0/s,
    '.btn-wanted-trigger:focus-visible::before 必须声明 999px 圆角衬底且置于 z-index: 0',
  );
  assert.match(styleCss, /@keyframes\s+wantedShareWobble\b/);
  assert.match(styleCss, /@keyframes\s+wantedSharePulse\b/);
  assert.match(styleCss, /@keyframes\s+wantedShareSheen\b/);
  assert.match(styleCss, /@keyframes\s+wantedShareTwinkle\b/);

  // 4. 扫描 src 下所有 CSS 文件：任何 :focus-visible 规则块严禁写 border-radius: 0
  const collectCssFiles = (dir) => {
    const out = [];
    for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
      const full = pathMod.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectCssFiles(full));
      else if (entry.isFile() && entry.name.endsWith('.css')) out.push(full);
    }
    return out;
  };
  const cssFiles = collectCssFiles(srcRoot);
  assert.ok(cssFiles.length >= 4, '应扫描到至少 4 个样式文件');
  for (const file of cssFiles) {
    const content = fsMod.readFileSync(file, 'utf8');
    const focusBlocks = content.match(/[^{}]*:focus-visible[^{]*\{[^}]*\}/g) || [];
    for (const block of focusBlocks) {
      assert.doesNotMatch(
        block,
        /border-radius\s*:\s*0(?:px|%|rem|em)?\s*[;!]/i,
        `${pathMod.basename(file)} 中发现直角焦点框退化: ${block}`,
      );
    }
  }
});

test('盲盒防双扣与选卡确认分离：真实实例化 PregameBlindboxOverlay 验证单扣与两步确认', () => {
  const globalKeys = ['window', 'document', 'HTMLElement', 'HTMLButtonElement', 'HTMLImageElement'];
  const savedDescriptors = Object.fromEntries(
    globalKeys.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]),
  );
  const setGlobalProp = (key, value) => {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      enumerable: true,
      value,
    });
  };

  class MiniClassList {
    constructor() {
      this.set = new Set();
    }
    add(...tokens) {
      for (const t of tokens) if (t) this.set.add(t);
    }
    remove(...tokens) {
      for (const t of tokens) this.set.delete(t);
    }
    toggle(token, force) {
      if (force === undefined) {
        if (this.set.has(token)) {
          this.set.delete(token);
          return false;
        }
        this.set.add(token);
        return true;
      }
      if (force) this.set.add(token);
      else this.set.delete(token);
      return Boolean(force);
    }
    contains(token) {
      return this.set.has(token);
    }
  }

  let activeEl = null;
  let docBody = null;

  class MiniDomElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.className = '';
      this.classList = new MiniClassList();
      this.dataset = {};
      this.attrs = {};
      this.children = [];
      this.parentElement = null;
      this.disabled = false;
      this.textContent = '';
      this.complete = true;
      this.naturalWidth = 32;
      this.src = '';
      this.listeners = new Map();
      this.style = {
        vars: new Map(),
        setProperty: (k, v) => this.style.vars.set(k, String(v)),
      };
    }
    setAttribute(name, val) {
      const str = String(val);
      this.attrs[name] = str;
      if (name.startsWith('data-')) {
        const camel = name
          .slice(5)
          .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
        this.dataset[camel] = str;
      }
    }
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n instanceof MiniDomElement) {
          n.parentElement = this;
          this.children.push(n);
        }
      }
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
    contains(node) {
      if (!node) return false;
      if (node === this) return true;
      return this.children.some((c) => c.contains(node));
    }
    set innerHTML(html) {
      this.children = [];
      const src = String(html);
      const tagRe = /<([a-z0-9]+)\b([^>]*)>/gi;
      let m;
      while ((m = tagRe.exec(src)) !== null) {
        const tag = m[1];
        const attrChunk = m[2];
        const child = new MiniDomElement(tag);
        const attrRe = /(data-role|data-qa)="([^"]*)"/g;
        let a;
        while ((a = attrRe.exec(attrChunk)) !== null) {
          child.setAttribute(a[1], a[2]);
        }
        if (child.attrs['data-role'] || child.attrs['data-qa'] || tag.toLowerCase() === 'img') {
          child.parentElement = this;
          this.children.push(child);
        }
      }
    }
    addEventListener(type, fn) {
      const arr = this.listeners.get(type) ?? [];
      arr.push(fn);
      this.listeners.set(type, arr);
    }
    click(detail = 0) {
      if (this.disabled) return;
      const ev = { target: this, detail, preventDefault() {}, stopPropagation() {} };
      for (const fn of this.listeners.get('click') ?? []) {
        fn(ev);
      }
    }
    dispatch(type, extra = {}) {
      const ev = { target: this, preventDefault() {}, stopPropagation() {}, ...extra };
      for (const fn of this.listeners.get(type) ?? []) {
        fn(ev);
      }
    }
    matches(selector) {
      if (selector === ':focus-visible') return Boolean(this.focusVisible);
      return false;
    }
    pointerClick() {
      this.focusVisible = false;
      this.dispatch('pointerdown');
      this.focus();
      this.click(1);
    }
    focus() {
      activeEl = this;
      for (const fn of this.listeners.get('focus') ?? []) {
        fn({ target: this });
      }
    }
    blur() {
      if (activeEl === this) activeEl = docBody;
    }
    querySelectorAll(selector) {
      const results = [];
      const visit = (node) => {
        for (const c of node.children) {
          if (selector === 'img' && c.tagName === 'IMG') {
            results.push(c);
          } else {
            const roleM = selector.match(/^\[data-role="([^"]+)"\]$/);
            const qaM = selector.match(/^\[data-qa="([^"]+)"\]$/);
            if (roleM && c.attrs['data-role'] === roleM[1]) results.push(c);
            else if (qaM && c.attrs['data-qa'] === qaM[1]) results.push(c);
          }
          visit(c);
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
  }

  try {
    docBody = new MiniDomElement('body');
    activeEl = docBody;
    const doc = {
      body: docBody,
      get activeElement() {
        return activeEl;
      },
      createElement: (tag) => new MiniDomElement(tag),
    };
    const win = {
      addEventListener() {},
      removeEventListener() {},
      requestAnimationFrame: () => 0,
      setTimeout,
      clearTimeout,
    };
    setGlobalProp('HTMLElement', MiniDomElement);
    setGlobalProp('HTMLButtonElement', MiniDomElement);
    setGlobalProp('HTMLImageElement', MiniDomElement);
    setGlobalProp('document', doc);
    setGlobalProp('window', win);

    // 场景 1：外部 progression 同步回调 setFishBalance(45) —— 不允许再二次扣为 40
    let overlayRef = null;
    let balanceStore = 50;
    const confirmedRuns = [];
    const parent1 = new MiniDomElement('div');
    docBody.append(parent1);
    overlayRef = new mod.PregameBlindboxOverlay(parent1, {
      onSpendFish: (cost) => {
        balanceStore -= cost;
        overlayRef.setFishBalance(balanceStore);
        return true;
      },
      onConfirmRun: (cards) => confirmedRuns.push(cards),
      onCancel: () => {},
    });
    overlayRef.open({
      contextZh: '第 2 关 · 街巷初探',
      contextEn: 'Lv.2 Alley Start',
      fishBalance: 50,
      adSupported: false,
    });
    overlayRef.root.querySelector('[data-qa="blindbox-draw-fish"]').click();
    assert.equal(balanceStore, 45);
    assert.match(overlayRef.root.querySelector('[data-role="blindbox-balance"]').textContent, /\b45\b/, '同步回调已扣费后绝不双扣为 40');
    assert.equal(overlayRef.hasRevealedCards(), true);

    // 二段选卡确认分离：点击未选中的卡 1 仅切换选中与焦点，再点击才启动游戏
    const card1Btn = overlayRef.root.querySelector('[data-qa="blindbox-pick-1"]');
    assert.ok(card1Btn, '翻卡后应渲染卡 1');
    card1Btn.click();
    assert.equal(confirmedRuns.length, 0, '点击未选中卡片 1 不得直接开跑');
    assert.equal(overlayRef.isVisible(), true);
    assert.equal(card1Btn.classList.contains('is-selected'), true);
    assert.equal(doc.activeElement, card1Btn, '切换选卡必须同步焦点到卡 1');

    card1Btn.click();
    assert.equal(confirmedRuns.length, 1, '再次点击已选中卡片应立即确认开跑');
    assert.equal(confirmedRuns[0].length, 1, '3 选 1 仅携带单卡');
    assert.equal(overlayRef.isVisible(), false);
    overlayRef.dispose();

    // 场景 2：单测 Stub 未调用 setFishBalance 时，内部兜底仅扣一次 50 -> 45
    const parent2 = new MiniDomElement('div');
    docBody.append(parent2);
    const overlayNoSync = new mod.PregameBlindboxOverlay(parent2, {
      onSpendFish: () => true,
      onConfirmRun: () => {},
      onCancel: () => {},
    });
    overlayNoSync.open({
      contextZh: '第 2 关',
      contextEn: 'Lv.2',
      fishBalance: 50,
      adSupported: false,
    });
    overlayNoSync.root.querySelector('[data-qa="blindbox-draw-fish"]').click();
    assert.match(overlayNoSync.root.querySelector('[data-role="blindbox-balance"]').textContent, /\b45\b/);
    overlayNoSync.dispose();

    // 场景 3（V8 回归1）：真实鼠标点击时序 pointerdown -> focus(非:focus-visible) -> click(detail=1) 点第 2 卡只选中绝不跳确认发车
    const confirmedMouseRuns = [];
    const parent3 = new MiniDomElement('div');
    docBody.append(parent3);
    const overlayMouse = new mod.PregameBlindboxOverlay(parent3, {
      onSpendFish: () => true,
      onConfirmRun: (cards) => confirmedMouseRuns.push(cards),
      onCancel: () => {},
    });
    overlayMouse.open({
      contextZh: '第 2 关 · 街巷初探',
      contextEn: 'Lv.2 Alley Start',
      fishBalance: 50,
      adSupported: false,
    });
    overlayMouse.root.querySelector('[data-qa="blindbox-draw-fish"]').pointerClick();
    const card2 = overlayMouse.root.querySelector('[data-qa="blindbox-pick-1"]');
    assert.ok(card2, '应存在盲盒第 2 张卡');
    card2.pointerClick();
    assert.equal(confirmedMouseRuns.length, 0, '首次真实鼠标点击未选中卡绝不可直接发车');
    assert.equal(overlayMouse.isVisible(), true);
    assert.equal(card2.classList.contains('is-selected'), true);
    card2.pointerClick();
    assert.equal(confirmedMouseRuns.length, 1, '再次鼠标点击已选中卡才携单卡发车');
    assert.equal(confirmedMouseRuns[0].length, 1);
    overlayMouse.dispose();
  } finally {
    for (const k of globalKeys) {
      const desc = savedDescriptors[k];
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete globalThis[k];
    }
  }
});

test('弹窗互斥与 subCovered：肉鸽三选一纳入遮挡且 closeSubOverlays 全覆盖', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const uiPath = pathMod.resolve(fileURLToPath(new URL('./ui.ts', import.meta.url)));
  const uiSrc = fsMod.readFileSync(uiPath, 'utf8');

  assert.match(
    uiSrc,
    /const subCovered =[\s\S]*this\.roguelikeDraft\?\.isVisible\(\)/,
    'onSubOverlayVisibilityChange 的 subCovered 必须包含 roguelikeDraft?.isVisible()',
  );
  assert.match(
    uiSrc,
    /private closeSubOverlays\([\s\S]*this\.wantedPoster\?\.close\(\)[\s\S]*this\.roguelikeDraft\?\.close\(\)[\s\S]*this\.pregameBlindbox\?\.close\(\)[\s\S]*this\.dailySpecialModal\?\.close\(\)/,
    'closeSubOverlays 必须互斥关闭四大弹窗与猫窝浮层',
  );
  assert.match(uiSrc, /this\.closeSubOverlays\('draft'\)/);
  assert.match(uiSrc, /this\.closeSubOverlays\('daily'\)/);
  assert.match(uiSrc, /this\.closeSubOverlays\('blindbox'\)/);
  assert.match(uiSrc, /this\.closeSubOverlays\('wanted'\)/);
});

test('第 10 关锁定 10 血与 35s 三星，全墙头支持随时点击/按 S 下墙存鱼且不眩晕', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');

  assert.equal(mod.STAGE_MECHANIC_TUNING.BOSS_MAX_HP, 10, '总管 BOSS_MAX_HP 应为 10');
  const lv10 = mod.ALL_LEVELS[9];
  assert.equal(lv10.level, 10);
  assert.equal(lv10.bossMaxHp, 10, '第 10 关配置应为 10 血');
  assert.equal(lv10.starRules.maxClearTimeSec, 35, '第 10 关三星限时应为 35s');
  assert.equal(mod.computeLevelClearStars({ level: 10, timeRemainingSec: 0, clearTimeMs: 34900, fishLostCount: 0 }), 3, '0 丢鱼且 <35s 应获 3★');
  assert.equal(mod.computeLevelClearStars({ level: 10, timeRemainingSec: 0, clearTimeMs: 35100, fishLostCount: 0 }), 2, '超过 35s 应降为 2★');

  const bogoSpec = mod.ROGUELIKE_CARD_MAP.buy_one_get_one;
  assert.match(bogoSpec.descEn, /matching fish value/i, '吃一送一英文说明应准确表述按等量鱼值结算');

  // 真逻辑状态机断言：RunLoot + run-rules.ts 吃一送一蓄能、受击按 fishValue 裁剪、墙头早下 vs 末拍存鱼、Boss 霸体扣血
  const loot = new mod.RunLoot();
  let pendingBogoFish = 0;

  // 1) 普通鱼(+1) 与 双倍金鱼(+2) 累加蓄能，无卡时为 0
  assert.deepEqual(mod.accumulateBogoFish(0, false, 2), { nextPending: 0, gain: 0 });
  loot.push('fish');
  let acc = mod.accumulateBogoFish(pendingBogoFish, true, 1);
  pendingBogoFish = acc.nextPending;
  assert.equal(acc.gain, 1);
  loot.push('gold');
  acc = mod.accumulateBogoFish(pendingBogoFish, true, 2);
  pendingBogoFish = acc.nextPending;
  assert.equal(acc.gain, 2);
  assert.equal(loot.fishCount, 2);
  assert.equal(loot.fishValue, 3);
  assert.equal(pendingBogoFish, 3);

  // 2) 叼上面包后掉落面包不裁剪吃一送一蓄能；掉落双倍金鱼则严格按 fishValue(=1) 裁剪（不可误用 fishCount）
  loot.push('bread');
  const lostBread = loot.dropTopItem();
  assert.equal(lostBread, 'bread');
  pendingBogoFish = mod.clampBogoFishOnDrop(pendingBogoFish, lostBread, loot.fishValue);
  assert.equal(pendingBogoFish, 3, '面包挡刀不消耗待赠吃一送一蓄能');

  const droppedGold = loot.pop();
  assert.equal(droppedGold, 'gold');
  pendingBogoFish = mod.clampBogoFishOnDrop(pendingBogoFish, droppedGold, loot.fishValue);
  assert.equal(loot.fishValue, 1, '掉出双倍金鱼后口内剩余 1 鱼价值');
  assert.equal(pendingBogoFish, 1, '待赠送蓄能必须按 fishValue 裁剪为 1（不可错用 fishCount）');

  // 3) 墙头早下 vs 末拍存鱼判定
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 0,
      cursor: 1,
      noteCount: 5,
      currentNoteKey: 'left',
      currentNoteTime: 1.0,
      pressTime: 1.0,
      earlyWindowSec: 0.25,
      ropeActive: false,
    }),
    'early_keep_fish',
    '前 4 拍提前下墙一律保鱼不存鱼',
  );
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 1,
      cursor: 4,
      noteCount: 5,
      currentNoteKey: 'down',
      currentNoteTime: 2.4,
      pressTime: 2.4,
      earlyWindowSec: 0.25,
      ropeActive: false,
    }),
    'early_keep_fish',
    '前面有漏拍即使到末尾也不得存鱼',
  );
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 0,
      cursor: 4,
      noteCount: 5,
      currentNoteKey: 'down',
      currentNoteTime: 2.4,
      pressTime: 2.4,
      earlyWindowSec: 0.25,
      ropeActive: true,
    }),
    'early_keep_fish',
    '跨绳悬停状态按↓安全退回地面保鱼不存',
  );
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 0,
      cursor: 4,
      noteCount: 5,
      currentNoteKey: 'down',
      currentNoteTime: 2.4,
      pressTime: 2.25,
      earlyWindowSec: 0.25,
      ropeActive: false,
    }),
    'bank',
    '零漏按进入末拍 ↓ 判定窗才触发存鱼与 Boss 扣血',
  );

  // 4) 跑完下墙 settleWallBankWithBogo：常规关双倍入篓 & 第 10 关 Boss 多 +1 伤
  loot.push('gold');
  pendingBogoFish = mod.accumulateBogoFish(pendingBogoFish, true, 2).nextPending; // pending=3, mouthValue=3
  const count = loot.bankFish();
  assert.equal(count, 3);
  const stageSettle = mod.settleWallBankWithBogo({
    mouthBankedFish: count,
    pendingBogoFish,
    isBossLevel: false,
    hasBogoCard: true,
  });
  assert.deepEqual(stageSettle, { directBogoFish: 3, bankedThisDrop: 6, bossDamage: 0 });
  loot.addDirectBankedFish(stageSettle.directBogoFish);
  assert.equal(loot.bankedFish, 6, '完整跑完下墙应将口内 3 价值与吃一送一等量 3 鱼共 6 条入篓');

  const bossSettle = mod.settleWallBankWithBogo({
    mouthBankedFish: 2,
    pendingBogoFish: 2,
    isBossLevel: true,
    hasBogoCard: true,
  });
  assert.deepEqual(bossSettle, { directBogoFish: 0, bankedThisDrop: 2, bossDamage: 3 });

  // 5) Boss 技能霸体扣血不打断施法，仅击杀归零时打断
  assert.deepEqual(
    mod.resolveBossDamageOutcome({ bossHp: 10, damage: 3, bossState: 'windup' }),
    { actualDamage: 3, nextHp: 7, defeated: false, interruptSkill: false, superArmorHit: true },
  );
  assert.deepEqual(
    mod.resolveBossDamageOutcome({ bossHp: 10, damage: 3, bossState: 'strike' }),
    { actualDamage: 3, nextHp: 7, defeated: false, interruptSkill: false, superArmorHit: true },
  );
  assert.deepEqual(
    mod.resolveBossDamageOutcome({ bossHp: 3, damage: 5, bossState: 'strike' }),
    { actualDamage: 3, nextHp: 0, defeated: true, interruptSkill: true, superArmorHit: false },
  );
  assert.deepEqual(
    mod.resolveBossDamageOutcome({ bossHp: 8, damage: 2, bossState: 'pursuit' }),
    { actualDamage: 2, nextHp: 6, defeated: false, interruptSkill: true, superArmorHit: false },
    '非霸体状态命中应可打断进入击退硬直',
  );

  // 6) 最小化核心接线校验（确认 UI 与 game.ts 调用上述真纯函数而非脱节）
  const uiPath = pathMod.resolve(fileURLToPath(new URL('./ui.ts', import.meta.url)));
  const gamePath = pathMod.resolve(fileURLToPath(new URL('./game.ts', import.meta.url)));
  const uiSrc = fsMod.readFileSync(uiPath, 'utf8');
  const gameSrc = fsMod.readFileSync(gamePath, 'utf8');

  assert.match(uiSrc, /const showWallDropBtn = isPlaying && Boolean\(hud\.onWall\);/);
  assert.match(uiSrc, /hud\.wallReadyToBank[\s\S]*末拍存鱼！[\s\S]*提前下墙/);
  assert.match(gameSrc, /accumulateBogoFish\(/);
  assert.match(gameSrc, /clampBogoFishOnDrop\(/);
  assert.match(gameSrc, /settleWallBankWithBogo\(/);
  assert.match(gameSrc, /resolveWallDownAction\(/);
  assert.match(gameSrc, /resolveBossDamageOutcome\(/);
  assert.match(gameSrc, /this\.applyBuyOneGetOneFishBonus\(x, stall\.z, stall\.isGoldenFish \? 2 : 1\);/);

  for (const relPath of ['./roguelike-cards.ts', './daily-special.ts', './ui/guide-overlay.ts']) {
    const absPath = pathMod.resolve(fileURLToPath(new URL(relPath, import.meta.url)));
    const text = fsMod.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(
      text,
      /[\u{23F8}\u{26A1}\u{1F300}-\u{1FAFF}]/u,
      `${relPath} 严禁残留原生 Unicode Emoji，须统一使用手绘/矢量图标键`,
    );
  }
});

test('V8 回归2：wallReadyToBank 与 resolveWallDownAction 窗口严格对齐且第1关前4拍绝不抢拍亮绿', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const gameSrc = fsMod.readFileSync(pathMod.resolve(fileURLToPath(new URL('./game.ts', import.meta.url))), 'utf8');

  assert.match(
    gameSrc,
    /const wallReadyToBank = this\.computeWallReadyToBank\(\);/,
    'game.ts 中 wallReadyToBank 必须委托 computeWallReadyToBank()',
  );
  assert.match(
    gameSrc,
    /private computeWallReadyToBank\(\): boolean \{[\s\S]*resolveWallDownAction\(\{[\s\S]*\}\) === 'bank'/,
    'game.ts 中 computeWallReadyToBank() 必须直接委托 resolveWallDownAction === "bank"',
  );

  // 普通墙第 4 拍刚刚击中并推进 cursor -> 4（down@2.4s），但 pressTime=1.8s 尚未进入第 5 拍提前窗口 (2.4 - 0.25 = 2.15s)
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 0,
      cursor: 4,
      noteCount: 5,
      currentNoteKey: 'down',
      currentNoteTime: 2.4,
      pressTime: 1.8,
      earlyWindowSec: 0.25,
      ropeActive: false,
    }),
    'early_keep_fish',
    'cursor 刚到末拍但尚未进入末拍判定提前窗口时，必须保持提前下墙不得误示存鱼',
  );
  assert.equal(
    mod.resolveWallDownAction({
      missCount: 0,
      cursor: 4,
      noteCount: 5,
      currentNoteKey: 'down',
      currentNoteTime: 2.4,
      pressTime: 2.16,
      earlyWindowSec: 0.25,
      ropeActive: false,
    }),
    'bank',
    '进入末拍提前窗口后才返回 bank 并允许亮绿存鱼',
  );
});

test('V8 回归3：街道/布棚图集与几何UV全部符合标准POT尺寸且严格落在槽位Gutter内侧', () => {
  const prevDoc = globalThis.document;
  const createdCanvases = [];
  const makeGrad = () => ({ addColorStop() {} });
  const makeCtx = () => ({
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'round',
    globalAlpha: 1,
    scale() {},
    fillRect() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    roundRect() {},
    fill() {},
    stroke() {},
    drawImage() {},
    createLinearGradient: makeGrad,
    createRadialGradient: makeGrad,
  });

  try {
    globalThis.document = {
      createElement(tag) {
        if (tag === 'canvas') {
          const c = { width: 0, height: 0, getContext: () => makeCtx() };
          createdCanvases.push(c);
          return c;
        }
        return {};
      },
    };
    const textures = mod.createProceduralTextures({ anisotropy: 4 });
    const isPow2 = (n) => n > 0 && (n & (n - 1)) === 0;
    assert.equal(textures.streetSurfaceAtlas.image.width, 2048);
    assert.equal(textures.streetSurfaceAtlas.image.height, 512);
    assert.equal(isPow2(textures.streetSurfaceAtlas.image.width), true);
    assert.equal(isPow2(textures.streetSurfaceAtlas.image.height), true);

    assert.equal(textures.awningAtlas.image.width, 128);
    assert.equal(textures.awningAtlas.image.height, 1024);
    assert.equal(isPow2(textures.awningAtlas.image.width), true);
    assert.equal(isPow2(textures.awningAtlas.image.height), true);

    const geo = new mod.GeometryTracker();
    for (const slot of [0, 1, 2]) {
      const box = mod.createStreetSurfaceBox(geo, 4, 0.1, 20, slot, 2);
      const uv = box.getAttribute('uv');
      const slotMin = (slot * 640 + 16) / 2048;
      const slotMax = (slot * 640 + 624) / 2048;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        assert.ok(u >= slotMin - 1e-6 && u <= slotMax + 1e-6, `street slot ${slot} u=${u} 越界 [${slotMin}, ${slotMax}]`);
      }
    }
    for (let band = 0; band < 5; band++) {
      const awn = mod.createAwningBoxGeometry(geo, 1.5, 0.1, 3.0, band);
      const uv = awn.getAttribute('uv');
      const bandVMin = 1 - (band * 192 + 176) / 1024;
      const bandVMax = 1 - (band * 192 + 16) / 1024;
      for (let i = 0; i < uv.count; i++) {
        const v = uv.getY(i);
        assert.ok(v >= bandVMin - 1e-6 && v <= bandVMax + 1e-6, `awning band ${band} v=${v} 越界 [${bandVMin}, ${bandVMax}]`);
      }
    }
    geo.dispose();
    textures.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('V8 回归4：音频全量资产文件头合法、总线含双级压限+软削波且主入口接线前后台静音/暂停', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const audioDir = pathMod.resolve(fileURLToPath(new URL('./assets/audio', import.meta.url)));
  const files = fsMod.readdirSync(audioDir);
  assert.ok(files.length >= 20, 'audio 资源目录应包含全套音效与节奏音轨');

  for (const name of files) {
    const buf = fsMod.readFileSync(pathMod.join(audioDir, name));
    assert.ok(buf.length > 1024, `${name} 文件过小 (${buf.length} bytes)`);
    if (name.endsWith('.wav')) {
      assert.equal(buf.slice(0, 4).toString('ascii'), 'RIFF', `${name} 应含有效 RIFF WAV 头`);
      assert.equal(buf.slice(8, 12).toString('ascii'), 'WAVE', `${name} 应含有效 WAVE 标识`);
    } else if (name.endsWith('.mp3')) {
      const isId3 = buf.slice(0, 3).toString('ascii') === 'ID3';
      const isMpegSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
      assert.ok(isId3 || isMpegSync, `${name} 应含有效 ID3 或 MPEG 帧同步头`);
    }
  }

  const audioSrc = fsMod.readFileSync(pathMod.resolve(fileURLToPath(new URL('./audio.ts', import.meta.url))), 'utf8');
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.glue.threshold, -10);
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.glue.ratio, 3);
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.limiter.threshold, -1.2);
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.limiter.ratio, 20);
  assert.match(audioSrc, /glue\.threshold\.value\s*=\s*AUDIO_MASTER_DSP_CONFIG\.glue\.threshold/);
  assert.match(audioSrc, /limiter\.threshold\.value\s*=\s*AUDIO_MASTER_DSP_CONFIG\.limiter\.threshold/);
  assert.match(audioSrc, /createWaveShaper/);

  const mainSrc = fsMod.readFileSync(pathMod.resolve(fileURLToPath(new URL('./main.ts', import.meta.url))), 'utf8');
  assert.match(mainSrc, /onHostMute/);
  assert.match(mainSrc, /onHostPause/);
  assert.match(mainSrc, /visibilitychange/);
});

test('V9 回归：移动端 RenderQuality 降档可生效、ShadowRefreshClock 自适应、clockDt 限幅单时钟、手柄 back 防误选、jumpWall 砖墙图标', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const prevWinDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        matchMedia: (q) => ({ matches: String(q).includes('coarse') }),
      },
    });
    const rq = new mod.RenderQuality();
    rq.compute(390, 844, 3);
    const highState = rq.getState();
    assert.ok(
      highState.floorRatio < highState.targetRatio,
      `移动端 coarse touch 的 floorRatio (${highState.floorRatio}) 应严格低于 targetRatio (${highState.targetRatio}) 才能降档`,
    );
    rq.startConservative();
    rq.compute(390, 844, 3);
    const conservativeState = rq.getState();
    assert.ok(
      conservativeState.ratio < highState.targetRatio,
      `startConservative 后像素比 (${conservativeState.ratio}) 应低于目标像素比 (${highState.targetRatio})`,
    );
  } finally {
    if (prevWinDesc) Object.defineProperty(globalThis, 'window', prevWinDesc);
    else delete globalThis.window;
  }

  // ShadowRefreshClock 在 60Hz 轻载游玩态全帧刷新，均值 > 12.5ms 承压（含滞回区间 9.2..12.5ms）稳健隔帧复用动态阴影
  const clock = new mod.ShadowRefreshClock();
  const smoothResults = Array.from({ length: 4 }, () => clock.due(16.6, true, 10.5));
  assert.deepEqual(smoothResults, [true, true, true, true], '60Hz 轻载(<12.5ms)游玩态应每帧全量刷新太阳阴影');

  clock.reset();
  const midLoadResults = Array.from({ length: 4 }, () => clock.due(16.6, true, 14.5));
  assert.deepEqual(midLoadResults, [true, false, true, false], '60Hz 中高载(>12.5ms)游玩态应隔帧复用动态阴影');

  clock.reset();
  const stressedResults = Array.from({ length: 4 }, () => clock.due(16.6, true, 22.0));
  assert.deepEqual(stressedResults, [true, false, true, false], '60Hz 承压游玩态(>12.5ms)应隔帧复用太阳阴影');

  // RoguelikeDraftOverlay 手柄 back 不误选卡片，confirm 才触发选卡
  const picked = [];
  const fakeDraft = {
    visible: true,
    optionBtns: [{}, {}, {}],
    choices: [{ id: 'rush_3s' }, { id: 'bogo_fish' }, { id: 'armor_plate' }],
    focusedIndex: 1,
    syncFocusVisual: () => {},
    selectCard: (id) => picked.push(id),
  };
  mod.RoguelikeDraftOverlay.prototype.handleGamepadAction.call(fakeDraft, 'back');
  assert.equal(picked.length, 0, '手柄 back 键严禁在肉鸽三选一弹窗误触选卡');
  mod.RoguelikeDraftOverlay.prototype.handleGamepadAction.call(fakeDraft, 'confirm');
  assert.deepEqual(picked, ['bogo_fish'], '手柄 confirm 应正常确认当前聚焦秘籍卡');

  // clockDt 限幅单时钟 & jumpWall 砖墙图标静态防回归校验
  const gameSrc = fsMod.readFileSync(pathMod.resolve(fileURLToPath(new URL('./game.ts', import.meta.url))), 'utf8');
  assert.match(gameSrc, /const\s+clockDt\s*=\s*tutorialWallFrozen\s*\?\s*0\s*:\s*realDt/);
  assert.doesNotMatch(gameSrc, /this\.bossIntroActive\s*&&[\s\S]{0,60}shadowMap/);

  const mainSrc = fsMod.readFileSync(pathMod.resolve(fileURLToPath(new URL('./main.ts', import.meta.url))), 'utf8');
  assert.match(
    mainSrc,
    /setActionBadge\(\s*'jumpWall'\s*,\s*hudIconHtml\(\s*'wall'/,
    'jumpWall 触控图标应为 wall 砖墙图标而非闪电',
  );
  assert.doesNotMatch(mainSrc, /setActionBadge\(\s*'jumpWall'\s*,\s*hudIconHtml\(\s*'bolt'/);
});

test('V10 回归：dpr=1 触屏可降档、Vite 禁缓存、触控可见即时重排、Context恢复重预热、单Loader、跑墙落点、DSP旁路探针', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const rootDir = pathMod.resolve(fileURLToPath(new URL('..', import.meta.url)));

  const prevWinDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        matchMedia: (q) => ({ matches: String(q).includes('coarse') }),
      },
    });
    const rq = new mod.RenderQuality();
    rq.compute(768, 1024, 1);
    const lowDprTouch = rq.getState();
    assert.equal(lowDprTouch.targetRatio, 1);
    assert.equal(
      lowDprTouch.floorRatio,
      0.75,
      'dpr=1 的低分触屏平板仍必须允许自适应降档至 floorRatio=0.75',
    );
  } finally {
    if (prevWinDesc) Object.defineProperty(globalThis, 'window', prevWinDesc);
    else delete globalThis.window;
  }

  const viteCfg = fsMod.readFileSync(pathMod.join(rootDir, 'vite.config.ts'), 'utf8');
  assert.match(viteCfg, /'Cache-Control':\s*'no-store'/, 'Vite 开发服必须返回 Cache-Control: no-store 杜绝模块缓存污染');

  const inputLayerSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/input/input-layer.ts'), 'utf8');
  assert.match(inputLayerSrc, /lastButtonLayoutStamp/, '触控按钮切换可见时应校验布局戳记防旧坐标残留');
  assert.match(inputLayerSrc, /actualOrient !== ui\.logical\.orientation/, 'updateMobileButtonLayout 必须先纠正 ui.logical 方向');

  const mainSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/main.ts'), 'utf8');
  assert.match(mainSrc, /onContextRestored[\s\S]{0,160}combatShadersWarmed\s*=\s*false/, 'WebGL 上下文恢复后必须重置 combatShadersWarmed');
  assert.match(mainSrc, /earlyBootImageHolders\.length\s*=\s*0/, '首屏完成后必须清空 earlyBootImageHolders 引用');
  assert.match(mainSrc, /SHADER_WARM_TIMEOUT/, 'Shader 预热必须在确认完成而非超时后再置 combatShadersWarmed');

  const yuziGlbSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/yuzi-glb.ts'), 'utf8');
  assert.match(yuziGlbSrc, /sharedCatGltfLoader/, 'yuzi-glb.ts 必须复用单例 GLTFLoader 实例');

  const gameSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/game.ts'), 'utf8');
  assert.match(
    gameSrc,
    /completeClotheslineCross[\s\S]{0,420}WORLD_METRICS\.WALL_CENTER_X\s*-\s*0\.18/,
    'completeClotheslineCross 落点必须对齐青瓦跑道内移中心 WALL_CENTER_X - 0.18',
  );
  assert.match(
    gameSrc,
    /abortClotheslineHold[\s\S]{0,520}WORLD_METRICS\.WALL_CENTER_X\s*-\s*0\.18/,
    'abortClotheslineHold 回退坐标必须对齐 WALL_CENTER_X - 0.18',
  );

  const audioSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/audio.ts'), 'utf8');
  assert.match(audioSrc, /createAnalyser/, 'audio.ts 必须挂接只读旁路 AnalyserNode');
  assert.match(audioSrc, /sampleBusTelemetry\(\):/, 'audio.ts 必须导出只读总线 DSP 遥测方法 sampleBusTelemetry');

  const chaserVisSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/chaser-visuals.ts'), 'utf8');
  assert.match(chaserVisSrc, /electric-wall-drop-bar:not\(\.hidden\)/, 'chaser-visuals 必须动态避让墙上下墙胶囊');
});

test('V11 回归：音频同源 DSP 导出、墙上漏拍/撞栏局内穿透吐司、夜间地面冷调乘色、跨绳居中、Loader 清理', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const rootDir = pathMod.resolve(fileURLToPath(new URL('..', import.meta.url)));

  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.masterLevel, 0.62);
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.softClipCeil, 0.94);
  assert.equal(mod.AUDIO_MASTER_DSP_CONFIG.limiter.threshold, -1.2);
  const mockGain = () => ({ gain: { value: 0 }, connect: () => {} });
  const mockComp = () => ({
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    connect: () => {},
  });
  const mockShaper = { curve: null, oversample: 'none', connect: () => {} };
  const fakeCtx = {
    createGain: mockGain,
    createDynamicsCompressor: mockComp,
    createWaveShaper: () => mockShaper,
  };
  const chain = mod.buildMasterDspChain(fakeCtx, 0.62);
  assert.equal(chain.outNode, mockShaper);
  assert.ok(mockShaper.curve && mockShaper.curve.length === 2048);
  assert.ok(Math.max(...mockShaper.curve) <= 0.94 + 1e-6);

  const gameSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/game.ts'), 'utf8');
  assert.match(
    gameSrc,
    /advanceWallChart[\s\S]{0,950}emitToast\([\s\S]{0,200}'warn',\s*true\s*,?\s*\)/,
    '非教学墙上漏拍 emitToast 必须传入 forceInPlay = true 防止被 ui.ts 拦截',
  );
  assert.match(
    gameSrc,
    /triggerWallObstacleHit[\s\S]{0,2200}onDamageFeedback\?\.[\s\S]{0,400}'danger',\s*true\s*,?\s*\)/,
    'triggerWallObstacleHit 必须补接方向红弧与 forceInPlay = true 吐司',
  );
  assert.match(
    gameSrc,
    /this\.mats\.streetSurface\.color\.copy[\s\S]{0,120}duskStreetCol/,
    'applyBlendedTimeOfDay 必须对主车道材质进行夜间冷调乘色',
  );
  assert.match(
    gameSrc,
    /if \(run\.ropeCrossing\)[\s\S]{0,160}WORLD_METRICS\.WALL_CENTER_X\s*-\s*0\.18/,
    '跨绳插值两端 X 坐标必须与落点对齐 WALL_CENTER_X - 0.18 消除瞬移微跳',
  );

  const yuziGlbSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/yuzi-glb.ts'), 'utf8');
  assert.match(
    yuziGlbSrc,
    /clearCatGlbPrototypeCache[\s\S]{0,220}sharedCatGltfLoader\s*=\s*null/,
    'clearCatGlbPrototypeCache 必须同步释放 sharedCatGltfLoader',
  );

  const chaserVisSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/chaser-visuals.ts'), 'utf8');
  assert.match(chaserVisSrc, /querySelectorAll<HTMLElement>\('\[data-qa\^="touch-"\]'\)/, 'ChaserMarkers 必须避让双侧触控按键');
});

test('V12 回归：ShadowRefreshClock 滞回防死区、priority 吐司穿透、红毯与震荡波边界、木牌吊绳焦点 z-index、PC 跳墙提示', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const rootDir = pathMod.resolve(fileURLToPath(new URL('..', import.meta.url)));

  // 1. ShadowRefreshClock 9.2..12.5ms 滞回验证 + >24ms 重载降为每 3 帧
  const rqClock = new mod.ShadowRefreshClock();
  assert.equal(rqClock.due(16.6, true, 13.8), true);
  assert.equal(rqClock.due(16.6, true, 11.4), false, '进入滞回带(11.4ms)仍保持隔帧节流防止边界抖动');
  assert.equal(rqClock.due(16.6, true, 11.4), true);
  assert.equal(rqClock.due(16.6, true, 8.8), true, '跌破 9.2ms 立即恢复轻载全量刷新');
  assert.equal(rqClock.due(16.6, true, 8.8), true);

  rqClock.reset();
  const heavy = Array.from({ length: 6 }, () => rqClock.due(16.6, true, 26.0));
  assert.deepEqual(heavy, [true, false, false, true, false, false], '平均帧耗 > 22ms 时游玩态应降为每 3 帧刷新阴影');

  rqClock.reset();
  const menuMid = Array.from({ length: 4 }, () => rqClock.due(16.6, false, 16.6));
  assert.deepEqual(menuMid, [true, false, true, false], '首页/菜单静态期(!isPlaying)应隔帧复用动态阴影');
  rqClock.reset();
  const menuHeavy = Array.from({ length: 6 }, () => rqClock.due(16.6, false, 24.0));
  assert.deepEqual(menuHeavy, [true, false, false, true, false, false], '首页/菜单高载(!isPlaying, >20ms)应降为每 3 帧复用阴影');

  // 1b. RenderQuality 在 1x DPR 普通笔记本共享 GPU 承压下独立触发 lowShadowTier=true，并在高流畅期回弹
  const rqDesk = new mod.RenderQuality();
  rqDesk.compute(1280, 720, 1);
  const deskInit = rqDesk.getState();
  assert.equal(deskInit.targetRatio, 1);
  assert.equal(deskInit.floorRatio, 1);
  assert.equal(deskInit.lowShadowTier, false);
  let becameLowShadow = false;
  for (let i = 0; i < 200; i++) {
    if (rqDesk.sampleFrame(28) && rqDesk.getState().lowShadowTier) {
      becameLowShadow = true;
      break;
    }
  }
  assert.equal(becameLowShadow, true, '1x DPR 下平均帧耗持续 >21ms 必须独立开启 lowShadowTier=true（不受像素降档无效锁死影响）');
  let recoveredShadow = false;
  for (let i = 0; i < 700; i++) {
    if (rqDesk.sampleFrame(10) && !rqDesk.getState().lowShadowTier) {
      recoveredShadow = true;
      break;
    }
  }
  assert.equal(recoveredShadow, true, '连续顺滑恢复后(<13.5ms) lowShadowTier 应平滑回弹至 false');

  // 2. .has-mech-pill 放行 .is-priority-toast
  const styleCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/style.css'), 'utf8');
  assert.match(
    styleCss,
    /\.has-mech-pill\s+\.cat-toast:not\(\.is-system-toast\):not\(\.is-priority-toast\)/,
    '.has-mech-pill 严禁隐藏带 .is-priority-toast 的局内紧急预警吐司',
  );

  // 3. 木牌按钮焦点环处于 z-index: 0，贴图在 z-index: 1，顶部吊绳不被切穿
  assert.match(
    styleCss,
    /#game\s+\.stall-img-primary-btn:focus-visible::after\s*\{[^}]*z-index:\s*0\b/s,
    '结算/弹窗木牌焦点环 ::after 必须置于 z-index: 0 让顶部麻绳盖在上方',
  );
  assert.match(
    styleCss,
    /\.stall-btn-img\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1\b/s,
    '.stall-btn-img 必须置于 z-index: 1 压过焦点框',
  );

  const homeCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/home-rank-3d.css'), 'utf8');
  assert.match(
    homeCss,
    /#game\s+\.home-wood-start-btn:focus-visible::after\s*\{[^}]*z-index:\s*0\b/s,
    '首页木牌焦点环 ::after 必须置于 z-index: 0 避免切穿顶部吊绳',
  );
  assert.match(
    homeCss,
    /\.home-icon-tag\s*\{[^}]*top:\s*calc\(100%\s*\+\s*12px\)/s,
    '顶栏圆形图标名称胶囊必须严格与聚焦正圆外框保持下方间距',
  );

  // 4. Boss 红毯与震荡波内壁裁剪
  const mechVisSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/stage-mechanics-visuals.ts'), 'utf8');
  assert.match(
    mechVisSrc,
    /applyStreetWallClip\s*=\s*\([^)]*halfWidth\s*=\s*4\.15/,
    'Boss 震荡波裁剪边界 halfWidth 必须收束至 4.15 防止穿墙穿灯柱',
  );
  assert.match(
    mechVisSrc,
    /rgba\(220,\s*32,\s*34,\s*0\.88\)/,
    'Boss 冲锋红毯渐变纹理必须呈现高饱和猩红警示带',
  );

  // 5. PC 键位提示栏含对称跳墙文案，且设置弹窗自带右上角圆叉、首页木牌标签置 z-index: 2
  const uiSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui.ts'), 'utf8');
  assert.match(uiSrc, /data-hint="jump"[\s\S]{0,160}L\('跳墙',\s*'Wall'\)/, '底部键位提示栏跳墙动作必须带文字标签');
  assert.match(uiSrc, /data-qa="settings-close-x"/, '设置弹窗必须提供统一的右上角关闭圆叉按钮');
  assert.match(
    homeCss,
    /\.home-wood-start-label\s*\{[^}]*z-index:\s*2\b/s,
    '.home-wood-start-label 必须声明 z-index: 2 压在背景图与焦点环之上，防止文字隐身',
  );

  // 6. 细碎小装饰已关闭无效投影（省 shadow pass Draw Calls）与 main.ts 接入 lowShadowTier
  const geoSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/geometry.ts'), 'utf8');
  assert.match(geoSrc, /blade\.castShadow\s*=\s*false/, '结算庭院 25 根草叶须关闭无效 castShadow');
  const mainSrcCheck = fsMod.readFileSync(pathMod.join(rootDir, 'src/main.ts'), 'utf8');
  assert.match(mainSrcCheck, /rqState\.lowShadowTier/, 'main.ts 必须将 RenderQuality.lowShadowTier 联动到 setShadowQualityTier');
});

test('V13 回归：热身期阴影提前降档、墙头胶囊与无障碍文本、木牌外包焦框、弹窗体量、电墙防洗白与手感调优', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const rootDir = pathMod.resolve(fileURLToPath(new URL('..', import.meta.url)));

  // 1. RenderQuality 在 1.5s 热身期内提前触发 lowShadowTier=true，软件渲染器首帧 conservative
  const rqWarmup = new mod.RenderQuality();
  rqWarmup.compute(1280, 720, 1);
  let warmupTriggered = false;
  for (let i = 0; i < 45; i++) {
    if (rqWarmup.sampleFrame(26) && rqWarmup.getState().lowShadowTier) {
      warmupTriggered = true;
      break;
    }
  }
  assert.equal(warmupTriggered, true, 'RenderQuality 必须在热身期内对 >22ms 帧耗提前触发 lowShadowTier=true');

  const rqSoftware = new mod.RenderQuality();
  rqSoftware.startConservative();
  assert.equal(rqSoftware.getState().lowShadowTier, true, 'startConservative 必须首帧开启 lowShadowTier=true');

  // 2. 墙头节拍 sr-only 语义文本、WallBeatKeyHints 与暖深棕漏拍胶囊
  const wallTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/wall-rhythm.ts'), 'utf8');
  const wallCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/wall-rhythm.css'), 'utf8');
  assert.match(wallTs, /class="sr-only"/, '墙头节拍箭头后必须带 sr-only 读屏语义文本');
  assert.match(wallTs, /export interface WallBeatKeyHints/, 'wall-rhythm.ts 必须导出 WallBeatKeyHints 支持自定义改键同步');
  assert.match(wallCss, /\.wall-rhythm\s+\.sr-only\b/, 'wall-rhythm.css 必须包含 .sr-only 隐藏样式');
  assert.match(
    wallCss,
    /\.wr-cue\[data-state="nudge"\]\s*\{[^}]*background:\s*rgba\(54,\s*22,\s*10,\s*0\.9\)/s,
    '.wr-cue[data-state="nudge"] 必须配备暖深棕胶囊衬底与边框',
  );
  assert.match(
    wallCss,
    /\.wr-cue\[data-state="nudge"\]\.wr-cue-pop\s*\{[^}]*wr-cue-pop-center/s,
    '.wr-cue[data-state="nudge"].wr-cue-pop 必须使用居中专用 wr-cue-pop-center 动画',
  );

  // 3. 木牌按钮焦框完整外包顶部双麻绳、Home Nest 恢复逻辑宽度、死区跨整行、盲盒按钮与肉鸽首卡温和焦点
  const homeCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/home-rank-3d.css'), 'utf8');
  const styleCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/style.css'), 'utf8');
  const draftTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/roguelike-draft-modal.ts'), 'utf8');
  assert.match(homeCss, /#game\s+\.home-wood-start-btn:focus-visible::after\s*\{[^}]*top:\s*-6px;/s, '首页木牌焦框须用 top: -6px 外包顶部双麻绳');
  assert.match(styleCss, /#game\s+\.stall-img-primary-btn:focus-visible::after\s*\{[^}]*top:\s*-6px;/s, '弹窗木牌焦框须用 top: -6px 外包顶部双麻绳');
  assert.match(styleCss, /\.modal-card\.family-card\.viral-framed-modal\s*\{[^}]*width:\s*min\(1020px,\s*90%\);/s, 'Home Nest 弹窗须采用与 #ui-stage 协调的 1020px 逻辑宽度');
  assert.match(styleCss, /\.blindbox-btn-go\s*\{[^}]*min-width:\s*460px;[^}]*padding:\s*0\s+78px;/s, '盲盒 GO 按钮须具备 460px 最小宽与两侧 78px 充足留白');
  assert.match(styleCss, /\[data-role='settings-deadzone-row'\][^{]*\{[^}]*grid-column:\s*1\s*\/\s*-1;/s, '设置页摇杆死区行必须跨两列居底居中');
  assert.match(styleCss, /\.draft-option-btn\.viral-codex-card\.is-focused\b/, '肉鸽三选一卡片必须定义柔和 .is-focused 选中样式');
  assert.match(draftTs, /syncFocusVisual\(grabDomFocus = true\)/, '肉鸽弹窗 open 时高亮首卡不得强抢 DOM 焦点');
  assert.match(draftTs, /pointerenter/, '肉鸽弹窗悬停其它卡片时须同步清除首卡 .is-focused 防止双卡高亮');

  // 4. 电墙不过曝防洗白、手感/无尽调优、对称夜光、砖尘与震荡波碎石
  const yuziSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/yuzi-glb.ts'), 'utf8');
  const gameJson = JSON.parse(fsMod.readFileSync(pathMod.join(rootDir, 'configs/game.json'), 'utf8'));
  const levelsSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/levels.ts'), 'utf8');
  const gameSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/game.ts'), 'utf8');
  assert.match(yuziSrc, /whiten \* 0\.(1[0-9]|2[0-8])/, 'applyLightning 必须收敛混合强度保留猫脸条纹');
  assert.doesNotMatch(yuziSrc, /whiten \* 0\.65/, 'applyLightning 不得使用过曝 0.65 洗白毛发');
  assert.equal(gameJson.lateralSpeed, 11.8, 'configs/game.json 横向移速须平滑提升至 11.8');
  assert.match(levelsSrc, /ENDLESS_LEVEL_CONFIG[\s\S]*baseSpeed:\s*11\.2\b/, '无尽初始 baseSpeed 须微调至 11.2 缓和前 20 秒节奏');
  assert.match(gameSrc, /sunOffset:\s*\[0\.5,\s*28,\s*16\]/, 'dusk 夜间灯光偏移必须趋于居中对称');
  assert.match(gameSrc, /fogNear:\s*74[\s\S]*fogFar:\s*156/, '日间场景雾距必须适度推远至 74..156m');
  assert.match(gameSrc, /'crumb',\s*10,\s*\{\s*ring:\s*true/, 'Boss 震荡波起波瞬间须带碎石尘粒爆发');
  assert.match(gameSrc, /wallDustTimer/, '墙头常规奔跑须定期生成爪下微尘');
});

test('V14 回归：上墙清飘字与竖屏净空隔离、英文通缉令防裁切、顶栏焦环防压胶囊、肉鸽单卡互斥与电墙纹路保护', async () => {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const rootDir = pathMod.resolve(fileURLToPath(new URL('..', import.meta.url)));

  const gameSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/game.ts'), 'utf8');
  const wallTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/wall-rhythm.ts'), 'utf8');
  const wallCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/wall-rhythm.css'), 'utf8');
  const styleCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/style.css'), 'utf8');
  const homeCss = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/home-rank-3d.css'), 'utf8');
  const wantedTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/wanted-poster.ts'), 'utf8');
  const draftTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui/roguelike-draft-modal.ts'), 'utf8');
  const uiTs = fsMod.readFileSync(pathMod.join(rootDir, 'src/ui.ts'), 'utf8');
  const yuziSrc = fsMod.readFileSync(pathMod.join(rootDir, 'src/yuzi-glb.ts'), 'utf8');

  // 1. 手机竖屏上墙三层叠字隔离与节拍压框修复 + 读屏 aria-live
  assert.match(gameSrc, /this\.onWall\s*=\s*true;\s*\r?\n\s*this\.wallSide\s*=\s*side;\s*\r?\n\s*this\.floatScore\.hide\(\);/, 'enterWall 必须清场地面残留 3D 飘字');
  assert.match(wallCss, /\.wr-cue\s*\{[^}]*bottom:\s*calc\(100%\s*\+\s*22px\)/s, '.wr-cue 必须抬升至 +22px 消除压框');
  assert.match(wallCss, /\.wr-cue\[data-state="go"\]\s*\{[^}]*font-size:\s*68px/s, 'go 态字号须收敛至 68px 防止高字压入面板');
  assert.match(styleCss, /#ui-stage\[data-orientation='portrait'\]\s+\.electric-wall-drop-bar\.is-standard-wall\s*\{[^}]*296px\)/s, '竖屏普通上墙下墙钮须升至 +296px 远离 .wr-cue');
  assert.match(wallTs, /role="status"\s+aria-live="polite"\s+aria-atomic="true"/, '.wr-cue 必须携带 aria-live 无障碍状态区');
  assert.match(wallTs, /this\.keyHints\?\.up\s*\?\?\s*'↑'/, '墙头晾衣绳提示分支须跟随自定义改键');

  // 2. 英文通缉令防裁切与竖屏结算下墙安全边距
  assert.match(wantedTs, /Counters \/ KOs/, '英文通缉令反制项标签须精简为 Counters / KOs');
  assert.match(wantedTs, /kitten feed/, '英文通缉令喂食提示须精简为 kitten feed 且前后端一致');
  assert.doesNotMatch(wantedTs, /Counters \/ Knock|kitten rations/, '不得保留导致裁切的超长英文统计措辞');
  assert.match(styleCss, /#ui-stage\[data-orientation='portrait'\]\s+\.clear-actions-row\s*\{[^}]*margin-top:\s*-4px/s, '竖屏过关行动条不得上拽遮挡连偷赏金标签');

  // 3. 首页顶栏圆形焦环间距 & 手机端间距扩容
  assert.match(homeCss, /#game\s+\.home-wood-icon-btn:focus-visible::before\s*\{[^}]*inset:\s*-3px;/s, '顶栏按钮焦环外延须收敛避免切入下方文字胶囊');
  assert.match(homeCss, /\.home-icon-tag\s*\{[^}]*top:\s*calc\(100%\s*\+\s*17px\)/s, '桌面端 .home-icon-tag 须保留足够向下间距');
  assert.match(homeCss, /#game\[data-platform='mobile'\]\s+#ui-stage\[data-orientation='portrait'\]\s+\.home-fish-badge\s*\{[^}]*width:\s*308px/s, '移动竖屏鱼篮条须瘦身给图标行腾出安全净空');

  // 4. 肉鸽单卡互斥、focus 焦点域与 dispose() 资源清理 + 设置文案收行
  assert.match(draftTs, /dataset\.inputMode\s*=\s*'keyboard'/, '肉鸽弹窗须维护键盘/指针输入模式互斥状态');
  assert.match(draftTs, /dispose\(\):\s*void/, 'RoguelikeDraftOverlay 须提供 dispose() 解绑全局键盘监听');
  assert.match(uiTs, /this\.roguelikeDraft\?\.dispose\(\)/, 'ui.ts dispose() 须释放 roguelikeDraft 全局监听');
  assert.match(styleCss, /\.draft-options:not\(\[data-input-mode='keyboard'\]\)\s+\.draft-option-btn\.viral-codex-card:hover/, '键盘模式时须抑制 hover 抬升防止双卡同亮');

  // 5. 电墙冲刺进一步减弱洗白以保橘猫五官与虎斑
  assert.match(yuziSrc, /whiten \* 0\.14/, 'applyLightning 须将底色混白降至 0.14 清晰保留猫脸特征');
  assert.match(yuziSrc, /lt \* 0\.56/, 'applyLightning 自发光混合系数须收敛至 0.56');
});
