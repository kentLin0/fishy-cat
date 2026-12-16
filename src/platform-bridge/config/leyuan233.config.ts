/**
 * 233 乐园 H5 平台配置（233DS SDK + 排行榜映射）：
 * - 首次通过 233 CLI 完成 `game/create` 后，运行 `233 game/sdk-config` 即可拿到真实参数；
 * - 参数来源优先级：构建时环境变量（VITE_233_*） > 下方静态配置对象；
 * - 获取参数页：https://portal.ark.online/#/admin/instant-chat
 * - 权限配置页：https://portal.ark.online/#/admin/permission-auth
 * - 榜单配置页：https://portal.ark.online/#/admin/leaderboard
 */
export interface Leyuan233Config {
  gameId: number | null;
  appKey: string;
  cpId: string;
  gamePackageName: string;
  /** 业务榜单键（如 endless_most_fish / fastest_all_clear） -> 233 平台 leaderboardId */
  leaderboardIds: Partial<Record<string, string>>;
}

function parseEnvNumber(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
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

export const LEYUAN_233_CONFIG: Leyuan233Config = {
  gameId: parseEnvNumber(env.VITE_233_GAME_ID) ?? null,
  appKey: typeof env.VITE_233_APP_KEY === 'string' ? env.VITE_233_APP_KEY.trim() : '',
  cpId: typeof env.VITE_233_CP_ID === 'string' ? env.VITE_233_CP_ID.trim() : '',
  gamePackageName:
    typeof env.VITE_233_PACKAGE_NAME === 'string' ? env.VITE_233_PACKAGE_NAME.trim() : '',
  leaderboardIds: {
    ...parseEnvMap(env.VITE_233_LEADERBOARD_MAP),
  },
};

export function hasValid233InitConfig(cfg: Leyuan233Config): boolean {
  return (
    typeof cfg.gameId === 'number' &&
    Number.isSafeInteger(cfg.gameId) &&
    cfg.gameId > 0 &&
    cfg.appKey.trim().length > 0 &&
    cfg.cpId.trim().length > 0
  );
}
