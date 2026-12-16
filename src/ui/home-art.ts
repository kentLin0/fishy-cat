/**
 * 首页裸眼 3D 关卡卡片、首页 3D 软黏土角标挂件与 3D 木牌排行榜视觉资产清单。
 * 全部使用离线高画质透明 WebP，零外部网络请求。
 */
import type { AchievementId } from '../achievements';
import type { CatId } from '../cats';
import type { RoguelikeCardId } from '../roguelike-cards';
import { HUD_ICONS } from './hud-art';
import lv01CardUrl from '../assets/ui/cards/lv01-card.webp';
import lv02CardUrl from '../assets/ui/cards/lv02-card.webp';
import lv03CardUrl from '../assets/ui/cards/lv03-card.webp';
import lv04CardUrl from '../assets/ui/cards/lv04-card.webp';
import lv05CardUrl from '../assets/ui/cards/lv05-card.webp';
import lv06CardUrl from '../assets/ui/cards/lv06-card.webp';
import lv07CardUrl from '../assets/ui/cards/lv07-card.webp';
import lv08CardUrl from '../assets/ui/cards/lv08-card.webp';
import lv09CardUrl from '../assets/ui/cards/lv09-card.webp';
import lv10CardUrl from '../assets/ui/cards/lv10-card.webp';
import modeStageCardUrl from '../assets/ui/cards/mode-stage-card.webp';
import modeEndlessCardUrl from '../assets/ui/cards/mode-endless-card.webp';

import hudFishBadgeUrl from '../assets/ui/home/hud-fish-badge.webp';
import titleEarsUrl from '../assets/ui/home/title-ears.webp';
import titlePawUrl from '../assets/ui/home/title-paw.webp';
import titleFishUrl from '../assets/ui/home/title-fish.webp';
import btnShopWoodUrl from '../assets/ui/home/btn-shop-wood.webp';
import btnRankWoodUrl from '../assets/ui/home/btn-rank-wood.webp';
import btnAchWoodUrl from '../assets/ui/home/btn-ach-wood.webp';
import btnSettingsWoodUrl from '../assets/ui/home/btn-settings-wood.webp';
import btnLangWoodUrl from '../assets/ui/home/btn-lang-wood.webp';
import btnReplayWoodUrl from '../assets/ui/home/btn-replay-wood.webp';

import coinStage1ClearUrl from '../assets/ui/achievements/coin-stage-1-clear.webp';
import coinStage5ClearUrl from '../assets/ui/achievements/coin-stage-5-clear.webp';
import coinAllStagesClearUrl from '../assets/ui/achievements/coin-all-stages-clear.webp';
import coinBigHaulUrl from '../assets/ui/achievements/coin-big-haul.webp';
import coinPerfectWallUrl from '../assets/ui/achievements/coin-perfect-wall.webp';
import coinShockSurvivorUrl from '../assets/ui/achievements/coin-shock-survivor.webp';
import coinFruitTricksterUrl from '../assets/ui/achievements/coin-fruit-trickster.webp';
import coinCatCollectorUrl from '../assets/ui/achievements/coin-cat-collector.webp';
import coinEndless10Url from '../assets/ui/achievements/coin-endless-10.webp';

import rankFrameUrl from '../assets/ui/rank/rank-frame.webp';
import rankMascotUrl from '../assets/ui/rank/rank-mascot.webp';
import medalGoldUrl from '../assets/ui/rank/medal-gold.webp';
import medalSilverUrl from '../assets/ui/rank/medal-silver.webp';
import medalBronzeUrl from '../assets/ui/rank/medal-bronze.webp';

import btnArrowLeftUrl from '../assets/ui/levels/btn-arrow-left.webp';
import btnCloseWoodUrl from '../assets/ui/levels/btn-close-wood.webp';
import badgeLockUrl from '../assets/ui/levels/badge-lock.webp';
import badgeClearedUrl from '../assets/ui/levels/badge-cleared.webp';
import btnOrangeWoodUrl from '../assets/ui/levels/btn-orange-wood.webp';
import yuziAvatarUrl from '../assets/ui/shop/yuzi.webp';
import liziAvatarUrl from '../assets/ui/shop/lizi.webp';
import fantuanAvatarUrl from '../assets/ui/shop/fantuan.webp';
import yuyuanAvatarUrl from '../assets/ui/shop/yuyuan.webp';
import yunduoAvatarUrl from '../assets/ui/shop/yunduo.webp';
import figureYuziUrl from '../assets/ui/shop/figure-yuzi.webp';
import figureLiziUrl from '../assets/ui/shop/figure-lizi.webp';
import figureFantuanUrl from '../assets/ui/shop/figure-fantuan.webp';
import figureYuyuanUrl from '../assets/ui/shop/figure-yuyuan.webp';
import figureYunduoUrl from '../assets/ui/shop/figure-yunduo.webp';

import viralNestFrameUrl from '../assets/ui/viral/nest-frame.webp';
import viralDailyFrameUrl from '../assets/ui/viral/daily-frame.webp';
import viralWantedFrameUrl from '../assets/ui/viral/wanted-frame.webp';
import viralWantedParchmentUrl from '../assets/ui/viral/wanted-parchment.webp';
import viralHeaderBannerUrl from '../assets/ui/viral/header-banner.webp';
import viralBlindboxBackUrl from '../assets/ui/viral/blindbox-back.webp';
import viralCodexCommonUrl from '../assets/ui/viral/codex-card-common.webp';
import viralCodexRareUrl from '../assets/ui/viral/codex-card-rare.webp';
import viralCodexLegendUrl from '../assets/ui/viral/codex-card-legend.webp';
import viralBtnClayGreenUrl from '../assets/ui/viral/btn-clay-green.webp';
import viralBtnClayAmberUrl from '../assets/ui/viral/btn-clay-amber.webp';
import viralBtnShareWantedUrl from '../assets/ui/viral/btn-share-wanted.webp';
import viralIcoGoldfishBasketUrl from '../assets/ui/viral/ico-goldfish-basket.webp';
import viralIcoMagnetUrl from '../assets/ui/viral/ico-magnet.webp';
import viralIcoCatnipUrl from '../assets/ui/viral/ico-catnip.webp';
import viralIcoOrangeUrl from '../assets/ui/viral/ico-orange.webp';
import viralIcoCroissantUrl from '../assets/ui/viral/ico-croissant.webp';
import viralIcoLanternUrl from '../assets/ui/viral/ico-lantern.webp';
import viralIcoFeastBowlUrl from '../assets/ui/viral/ico-feast-bowl.webp';
import viralIcoCatnipPotUrl from '../assets/ui/viral/ico-catnip-pot.webp';
import viralIcoBogoFishUrl from '../assets/ui/viral/ico-bogo-fish.webp';
import wantedPawYuziUrl from '../assets/ui/viral/wanted-paw-yuzi.webp';
import wantedPawLiziUrl from '../assets/ui/viral/wanted-paw-lizi.webp';
import wantedPawFantuanUrl from '../assets/ui/viral/wanted-paw-fantuan.webp';
import wantedPawYuyuanUrl from '../assets/ui/viral/wanted-paw-yuyuan.webp';
import wantedPawYunduoUrl from '../assets/ui/viral/wanted-paw-yunduo.webp';
import { STALL_ART } from './stall-modal';

export const LEVEL_CARD_ART: Readonly<Record<number, string>> = {
  1: lv01CardUrl,
  2: lv02CardUrl,
  3: lv03CardUrl,
  4: lv04CardUrl,
  5: lv05CardUrl,
  6: lv06CardUrl,
  7: lv07CardUrl,
  8: lv08CardUrl,
  9: lv09CardUrl,
  10: lv10CardUrl,
};

/** 每张裸眼 3D 卡片对应的底部 Q 版艺术字主题配色与精确内缩矩形边距（与卡片立体边框色调、破框轮廓严丝合缝呼应） */
export interface LevelCardTheme {
  accent: string;
  accentDeep: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  frameTop: string;
  frameRight: string;
  frameBottom: string;
  frameLeft: string;
  outerTop: string;
  outerRight: string;
  outerBottom: string;
  outerLeft: string;
  stampTop?: string;
  stampRight?: string;
  stampWidth?: string;
}

export const LEVEL_CARD_THEMES: Readonly<Record<number, LevelCardTheme>> = {
  1: {
    accent: '#2c8a6d',
    accentDeep: '#1d5e49',
    pillBg: 'rgba(130, 206, 179, 0.24)',
    pillBorder: 'rgba(72, 166, 134, 0.5)',
    pillText: '#22654f',
    frameTop: '10.8%',
    frameRight: '11.0%',
    frameBottom: '5.8%',
    frameLeft: '7.6%',
    outerTop: '8.75%',
    outerRight: '9.78%',
    outerBottom: '4.50%',
    outerLeft: '6.33%',
  },
  2: {
    accent: '#d97b1e',
    accentDeep: '#8c440a',
    pillBg: 'rgba(247, 198, 96, 0.28)',
    pillBorder: 'rgba(222, 154, 46, 0.52)',
    pillText: '#8a4c0f',
    frameTop: '10.8%',
    frameRight: '12.9%',
    frameBottom: '5.8%',
    frameLeft: '9.5%',
    outerTop: '8.83%',
    outerRight: '11.67%',
    outerBottom: '4.50%',
    outerLeft: '8.33%',
    stampTop: '4.8%',
    stampRight: '34.5%',
    stampWidth: '13.4%',
  },
  3: {
    accent: '#1e8a9c',
    accentDeep: '#135766',
    pillBg: 'rgba(104, 204, 214, 0.24)',
    pillBorder: 'rgba(54, 162, 178, 0.5)',
    pillText: '#16606e',
    frameTop: '10.2%',
    frameRight: '8.5%',
    frameBottom: '5.8%',
    frameLeft: '8.2%',
    outerTop: '8.17%',
    outerRight: '7.22%',
    outerBottom: '4.50%',
    outerLeft: '7.00%',
  },
  4: {
    accent: '#d95338',
    accentDeep: '#8f2918',
    pillBg: 'rgba(245, 132, 108, 0.24)',
    pillBorder: 'rgba(224, 92, 68, 0.5)',
    pillText: '#9a2e1b',
    frameTop: '8.6%',
    frameRight: '12.8%',
    frameBottom: '5.8%',
    frameLeft: '13.0%',
    outerTop: '6.50%',
    outerRight: '11.44%',
    outerBottom: '4.50%',
    outerLeft: '11.67%',
  },
  5: {
    accent: '#2374cf',
    accentDeep: '#16498a',
    pillBg: 'rgba(116, 182, 248, 0.25)',
    pillBorder: 'rgba(64, 142, 224, 0.5)',
    pillText: '#1a5496',
    frameTop: '6.6%',
    frameRight: '9.9%',
    frameBottom: '5.8%',
    frameLeft: '10.1%',
    outerTop: '4.58%',
    outerRight: '8.56%',
    outerBottom: '4.50%',
    outerLeft: '8.78%',
  },
  6: {
    accent: '#2c864e',
    accentDeep: '#1c5833',
    pillBg: 'rgba(126, 204, 146, 0.26)',
    pillBorder: 'rgba(68, 162, 96, 0.5)',
    pillText: '#1f6138',
    frameTop: '8.2%',
    frameRight: '8.3%',
    frameBottom: '5.9%',
    frameLeft: '8.5%',
    outerTop: '6.17%',
    outerRight: '7.00%',
    outerBottom: '4.50%',
    outerLeft: '7.22%',
  },
  7: {
    accent: '#c97816',
    accentDeep: '#854608',
    pillBg: 'rgba(246, 192, 84, 0.28)',
    pillBorder: 'rgba(214, 144, 34, 0.52)',
    pillText: '#82490a',
    frameTop: '7.1%',
    frameRight: '8.3%',
    frameBottom: '5.9%',
    frameLeft: '8.4%',
    outerTop: '5.00%',
    outerRight: '7.11%',
    outerBottom: '4.50%',
    outerLeft: '7.22%',
  },
  8: {
    accent: '#1888cc',
    accentDeep: '#0f5185',
    pillBg: 'rgba(104, 200, 250, 0.26)',
    pillBorder: 'rgba(42, 158, 226, 0.54)',
    pillText: '#11588a',
    frameTop: '9.0%',
    frameRight: '14.0%',
    frameBottom: '5.8%',
    frameLeft: '14.1%',
    outerTop: '7.00%',
    outerRight: '12.67%',
    outerBottom: '4.50%',
    outerLeft: '12.89%',
  },
  9: {
    accent: '#d64b2a',
    accentDeep: '#8b2410',
    pillBg: 'rgba(248, 134, 96, 0.26)',
    pillBorder: 'rgba(222, 86, 52, 0.54)',
    pillText: '#942b14',
    frameTop: '8.5%',
    frameRight: '9.2%',
    frameBottom: '5.9%',
    frameLeft: '9.0%',
    outerTop: '6.50%',
    outerRight: '7.89%',
    outerBottom: '4.58%',
    outerLeft: '7.67%',
  },
  10: {
    accent: '#c77c0c',
    accentDeep: '#7d4404',
    pillBg: 'rgba(255, 212, 92, 0.34)',
    pillBorder: 'rgba(224, 160, 26, 0.62)',
    pillText: '#7c4706',
    frameTop: '8.2%',
    frameRight: '9.6%',
    frameBottom: '6.0%',
    frameLeft: '9.8%',
    outerTop: '6.08%',
    outerRight: '8.33%',
    outerBottom: '4.58%',
    outerLeft: '8.44%',
  },
};

export const CAT_AVATAR_ART = {
  yuzi: yuziAvatarUrl,
  lizi: liziAvatarUrl,
  fantuan: fantuanAvatarUrl,
  yuyuan: yuyuanAvatarUrl,
  yunduo: yunduoAvatarUrl,
} as const;

export const CAT_FIGURE_ART: Readonly<Record<CatId, string>> = {
  yuzi: figureYuziUrl,
  lizi: figureLiziUrl,
  fantuan: figureFantuanUrl,
  yuyuan: figureYuyuanUrl,
  yunduo: figureYunduoUrl,
};

export const WANTED_ROOF_PAW_ART: Readonly<Record<CatId, string>> = {
  yuzi: wantedPawYuziUrl,
  lizi: wantedPawLiziUrl,
  fantuan: wantedPawFantuanUrl,
  yuyuan: wantedPawYuyuanUrl,
  yunduo: wantedPawYunduoUrl,
};

export const VIRAL_UI_ART = {
  nestFrame: viralNestFrameUrl,
  dailyFrame: viralDailyFrameUrl,
  wantedFrame: viralWantedFrameUrl,
  wantedParchment: viralWantedParchmentUrl,
  headerBanner: viralHeaderBannerUrl,
  blindboxBack: viralBlindboxBackUrl,
  codexCardCommon: viralCodexCommonUrl,
  codexCardRare: viralCodexRareUrl,
  codexCardLegend: viralCodexLegendUrl,
  btnClayGreen: viralBtnClayGreenUrl,
  btnClayAmber: viralBtnClayAmberUrl,
  btnShareWanted: viralBtnShareWantedUrl,
  icoGoldfishBasket: viralIcoGoldfishBasketUrl,
  icoMagnet: viralIcoMagnetUrl,
  icoCatnip: viralIcoCatnipUrl,
  icoOrange: viralIcoOrangeUrl,
  icoCroissant: viralIcoCroissantUrl,
  icoLantern: viralIcoLanternUrl,
  icoFeastBowl: viralIcoFeastBowlUrl,
  icoCatnipPot: viralIcoCatnipPotUrl,
  icoBogoFish: viralIcoBogoFishUrl,
} as const;

export const ROGUELIKE_CARD_ICON_ART: Readonly<Record<RoguelikeCardId, string>> = {
  time_extend: HUD_ICONS.clock,
  fish_immunity: coinShockSurvivorUrl,
  auto_snatch: viralIcoMagnetUrl,
  orange_cannon: viralIcoOrangeUrl,
  catnip_spawn: viralIcoCatnipPotUrl,
  catnip_duration: viralIcoCatnipUrl,
  bottomless_stomach: viralIcoFeastBowlUrl,
  golden_fortune: viralIcoGoldfishBasketUrl,
  buy_one_get_one: viralIcoBogoFishUrl,
  high_voltage: HUD_ICONS.bolt,
};

export const DAILY_THEME_ICON_ART: Readonly<Record<number, string>> = {
  1: viralIcoGoldfishBasketUrl,
  2: viralIcoFeastBowlUrl,
  3: viralIcoCatnipUrl,
  4: viralIcoOrangeUrl,
  5: HUD_ICONS.anger,
  6: viralIcoLanternUrl,
  0: HUD_ICONS.bolt,
};

export const HOME_UI_ART = {
  fishBadge: hudFishBadgeUrl,
  titleEars: titleEarsUrl,
  titlePaw: titlePawUrl,
  titleFish: titleFishUrl,
  btnShopWood: btnShopWoodUrl,
  btnRankWood: btnRankWoodUrl,
  btnAchWood: btnAchWoodUrl,
  btnSettingsWood: btnSettingsWoodUrl,
  btnLangWood: btnLangWoodUrl,
  btnReplayWood: btnReplayWoodUrl,
  btnSoundWood: STALL_ART.btnSoundWood,
  btnGreenWood: STALL_ART.btnGreenWood,
  btnOrangeWood: btnOrangeWoodUrl,
  btnArrowLeft: btnArrowLeftUrl,
  btnCloseWood: btnCloseWoodUrl,
  badgeLock: badgeLockUrl,
  badgeCleared: badgeClearedUrl,
} as const;

export const ACHIEVEMENT_COIN_ART: Readonly<Record<AchievementId, string>> = {
  stage_1_clear: coinStage1ClearUrl,
  stage_5_clear: coinStage5ClearUrl,
  all_stages_clear: coinAllStagesClearUrl,
  big_haul: coinBigHaulUrl,
  perfect_wall: coinPerfectWallUrl,
  shock_survivor: coinShockSurvivorUrl,
  fruit_trickster: coinFruitTricksterUrl,
  cat_collector: coinCatCollectorUrl,
  endless_10: coinEndless10Url,
};

export const MODE_CARD_ART = {
  stage: modeStageCardUrl,
  endless: modeEndlessCardUrl,
} as const;

export const RANK_UI_ART = {
  frame: rankFrameUrl,
  mascot: rankMascotUrl,
  medalGold: medalGoldUrl,
  medalSilver: medalSilverUrl,
  medalBronze: medalBronzeUrl,
  btnCloseWood: btnCloseWoodUrl,
} as const;

/** 首次揭幕只等待首页实际能看到的高清素材；选关和弹窗各自在需要时加载。 */
export const HOME_BOOT_IMAGES: readonly string[] = [
  ...Object.values(MODE_CARD_ART),
  HOME_UI_ART.fishBadge,
  HOME_UI_ART.titleEars,
  HOME_UI_ART.titlePaw,
  HOME_UI_ART.titleFish,
  HOME_UI_ART.btnShopWood,
  HOME_UI_ART.btnRankWood,
  HOME_UI_ART.btnAchWood,
  HOME_UI_ART.btnSettingsWood,
  HOME_UI_ART.btnLangWood,
  HOME_UI_ART.btnGreenWood,
  HOME_UI_ART.btnSoundWood,
];
