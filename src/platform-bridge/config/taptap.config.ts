import type { RewardedAdSceneId } from '../contracts';

/**
 * TapTap H5 平台配置（Dirichlet 激励视频广告位 + TapTap 排行榜映射）：
 * - 在 TapTap 开发者中心创建游戏并开通排行榜 / 广告变现后，填入真实 ID 或通过 VITE_TAPTAP_* 注入；
 * - 在未填入真实广告位或不在 TapTap 宿主环境时，广告与原生榜均会安全隐藏并回退本地纪录模式。
 */
export interface TapTapConfig {
  /** 默认激励视频广告位 ID */
  rewardedVideoAdUnitId: string;
  /** 可选：按场景拆分不同广告位 ID */
  sceneAdUnitIds?: Partial<Record<RewardedAdSceneId, string>>;
  /** 业务榜单键（如 endless_most_fish / fastest_all_clear） -> TapTap leaderboardId */
  leaderboardIds: Partial<Record<string, string>>;
}

function parseEnvMap(raw: unknown): Partial<Record<string, string>> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Partial<Record<string, string>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

const env = import.meta.env as Record<string, unknown>;

export const TAPTAP_CONFIG: TapTapConfig = {
  rewardedVideoAdUnitId:
    typeof env.VITE_TAPTAP_REWARDED_AD_ID === 'string'
      ? env.VITE_TAPTAP_REWARDED_AD_ID.trim()
      : '',
  sceneAdUnitIds: {},
  leaderboardIds: {
    ...parseEnvMap(env.VITE_TAPTAP_LEADERBOARD_MAP),
  },
};

export function resolveTapTapAdUnitId(sceneId: RewardedAdSceneId, cfg: TapTapConfig = TAPTAP_CONFIG): string {
  const byScene = cfg.sceneAdUnitIds?.[sceneId]?.trim();
  if (byScene) return byScene;
  return cfg.rewardedVideoAdUnitId.trim();
}
