import type { UiGlyphKind } from './ui/hud-art';

/**
 * 9 项技巧成就清单（与 opengame.json `achievements[].id` 严格对齐）。
 */

export type AchievementId =
  | 'stage_1_clear'
  | 'stage_5_clear'
  | 'all_stages_clear'
  | 'big_haul'
  | 'perfect_wall'
  | 'shock_survivor'
  | 'fruit_trickster'
  | 'cat_collector'
  | 'endless_10';

export interface AchievementMeta {
  id: AchievementId;
  icon: UiGlyphKind;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
}

export const ACHIEVEMENTS: readonly AchievementMeta[] = [
  {
    id: 'stage_1_clear',
    icon: 'fish',
    titleZh: '初试偷鱼',
    titleEn: 'First Catch',
    descZh: '通关第 1 关，带着第一条鲜鱼回家',
    descEn: 'Clear Stage 1 and bring home your first fresh fish.',
  },
  {
    id: 'stage_5_clear',
    icon: 'bolt',
    titleZh: '墙头杂技师',
    titleEn: 'Alley Acrobat',
    descZh: '突破墙头横栏，通关第 5 关',
    descEn: 'Clear Stage 5 by outsmarting patrolling market vendors.',
  },
  {
    id: 'all_stages_clear',
    icon: 'party',
    titleZh: '猫咪一家团圆宴',
    titleEn: 'Feast for the Family',
    descZh: '通关全部 10 关，解锁温馨团圆结局',
    descEn: 'Clear all 10 stages and unlock the cat family reunion.',
  },
  {
    id: 'big_haul',
    icon: 'basket',
    titleZh: '满载而归',
    titleEn: 'Big Haul',
    descZh: '单趟上墙一次安全送回至少 3 条鱼',
    descEn: 'Bank 3 or more fish in a single wall-run trip.',
  },
  {
    id: 'perfect_wall',
    icon: 'sparkle',
    titleZh: '零失误节拍猫',
    titleEn: 'Purrfect Rhythm',
    descZh: '一轮墙头拍点全部命中并踩中末拍下墙',
    descEn: 'Hit every beat in a wall run without a single miss.',
  },
  {
    id: 'shock_survivor',
    icon: 'battery',
    titleZh: '电光求生王',
    titleEn: 'Shock Survivor',
    descZh: '在关内被通电围墙电晕掉鱼后仍成功过关',
    descEn: 'Clear a stage after surviving an electric wall shock.',
  },
  {
    id: 'fruit_trickster',
    icon: 'orange',
    titleZh: '蔬果捣蛋鬼',
    titleEn: 'Produce Prankster',
    descZh: '累计 3 次用滚橙或菜叶准确砸晕追兵',
    descEn: 'Hit pursuing vendors with tossed fruit or veggies 3 times.',
  },
  {
    id: 'cat_collector',
    icon: 'cat',
    titleZh: '猫舍新伙伴',
    titleEn: 'Alley Crew',
    descZh: '在猫舍使用鲜鱼兑换解锁任意一只新猫',
    descEn: 'Unlock a new cat companion in the Cat Shelter.',
  },
  {
    id: 'endless_10',
    icon: 'trophy',
    titleZh: '无限十鱼传说',
    titleEn: 'Endless Legend',
    descZh: '在无限模式单局安全送回至少 10 条鱼',
    descEn: 'Bank at least 10 fish in a single Endless Rush run.',
  },
];

const ACHIEVEMENT_MAP = new Map<AchievementId, AchievementMeta>(ACHIEVEMENTS.map((a) => [a.id, a]));

export function getAchievementMeta(id: AchievementId): AchievementMeta | undefined {
  return ACHIEVEMENT_MAP.get(id);
}
