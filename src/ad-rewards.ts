import { L } from './i18n';
import type {
  PlatformBridge,
  RewardedAdAdapter,
  RewardedAdOutcomeStatus,
  RewardedAdSceneId,
} from './platform-bridge/contracts';
import { createNoopRewardedAdAdapter } from './platform-bridge/noop-ad';
import type { PlayerProgression } from './progression';

export interface AdRewardSceneMeta {
  sceneId: RewardedAdSceneId;
  rewardCode: string;
  fixedQuantity?: number;
}

export const AD_REWARD_SCENES: Record<RewardedAdSceneId, AdRewardSceneMeta> = {
  settlement_double_fish: {
    sceneId: 'settlement_double_fish',
    rewardCode: 'DOUBLE_SETTLEMENT_FISH',
  },
  gameover_revive: {
    sceneId: 'gameover_revive',
    rewardCode: 'REVIVE_CURRENT_RUN',
    fixedQuantity: 1,
  },
  shop_fish_pack: {
    sceneId: 'shop_fish_pack',
    rewardCode: 'SHOP_FISH_PACK_10',
    fixedQuantity: 10,
  },
  pregame_blindbox: {
    sceneId: 'pregame_blindbox',
    rewardCode: 'PREGAME_BLINDBOX_3CARDS',
    fixedQuantity: 3,
  },
};

export interface AdActionResult {
  ok: boolean;
  status: RewardedAdOutcomeStatus | 'already_claimed' | 'invalid_request' | 'persist_failed';
  grantedFish: number;
  message: string;
}

function outcomeMessage(status: RewardedAdOutcomeStatus): string {
  if (status === 'closed' || status === 'skipped') {
    return L('需完整观看激励视频才能领取奖励', 'Watch the full video ad to claim the reward');
  }
  if (status === 'busy') {
    return L('激励视频正在打开，请稍候…', 'Video ad is opening, please wait…');
  }
  if (status === 'unsupported') {
    return L('当前环境暂不支持激励视频广告', 'Rewarded video ads are unavailable here');
  }
  return L('激励视频播放未完成，请稍后重试', 'Ad playback failed. Please try again later.');
}

/**
 * 跨平台激励视频发奖控制器（233 IAA / TapTap Dirichlet 共用）：
 * - 严格在用户主动点击后触发广告播放；
 * - 统一管理请求上下文（requestId / rewardCode / quantity）、防连点并发锁与幂等发奖；
 * - 仅在平台适配器明确返回 `rewarded === true` 后才执行真实发奖并落盘。
 */
export class RewardedAdController {
  private readonly adapter: RewardedAdAdapter;
  private readonly progression: PlayerProgression;
  private readonly activeScenes = new Set<RewardedAdSceneId>();
  private readonly sessionToken = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  private requestSeq = 0;

  constructor(bridge: PlatformBridge, progression: PlayerProgression) {
    this.adapter = bridge.createRewardedAd?.() ?? createNoopRewardedAdAdapter();
    this.progression = progression;
  }

  isSupported(): boolean {
    return this.adapter.isSupported();
  }

  checkSupported(): Promise<boolean> {
    return this.adapter.checkSupported();
  }

  onSupportChange(listener: (supported: boolean) => void): () => void {
    return this.adapter.onSupportChange(listener);
  }

  hasClaimedDoubleFish(runId: number): boolean {
    return this.progression.hasGrantedAdReward(this.doubleFishKey(runId));
  }

  hasClaimedRevive(runId: number): boolean {
    return this.progression.hasGrantedAdReward(this.reviveKey(runId));
  }

  private doubleFishKey(runId: number): string {
    return `double_fish_${this.sessionToken}_${Math.max(0, Math.floor(runId))}`;
  }

  private reviveKey(runId: number): string {
    return `revive_${this.sessionToken}_${Math.max(0, Math.floor(runId))}`;
  }

  async claimDoubleSettlementFish(runId: number, baseFish: number): Promise<AdActionResult> {
    const sceneId: RewardedAdSceneId = 'settlement_double_fish';
    const quantity = Math.max(0, Math.floor(baseFish));
    const requestId = this.doubleFishKey(runId);

    if (runId <= 0 || quantity <= 0) {
      return {
        ok: false,
        status: 'invalid_request',
        grantedFish: 0,
        message: L('本局暂无可翻倍的鲜鱼奖励', 'No fish reward available to double'),
      };
    }
    if (this.progression.hasGrantedAdReward(requestId)) {
      return {
        ok: false,
        status: 'already_claimed',
        grantedFish: 0,
        message: L('本局双倍奖励已领取', 'Double reward already claimed for this run'),
      };
    }
    if (this.activeScenes.has(sceneId)) {
      return {
        ok: false,
        status: 'busy',
        grantedFish: 0,
        message: outcomeMessage('busy'),
      };
    }

    this.activeScenes.add(sceneId);
    try {
      const res = await this.adapter.showRewardedVideo(sceneId);
      if (!res.rewarded) {
        return {
          ok: false,
          status: res.status,
          grantedFish: 0,
          message: outcomeMessage(res.status),
        };
      }
      if (!this.progression.grantAdRewardFish(requestId, quantity)) {
        return {
          ok: false,
          status: this.progression.hasGrantedAdReward(requestId) ? 'already_claimed' : 'persist_failed',
          grantedFish: 0,
          message: L('奖励发放未完成或已发放', 'Reward already granted or failed to save'),
        };
      }
      return {
        ok: true,
        status: 'rewarded',
        grantedFish: quantity,
        message: L(`已额外领取 +${quantity} 条鲜鱼！`, `Claimed +${quantity} bonus fish!`),
      };
    } finally {
      this.activeScenes.delete(sceneId);
    }
  }

  async claimRevive(runId: number, applyRevive: () => boolean): Promise<AdActionResult> {
    const sceneId: RewardedAdSceneId = 'gameover_revive';
    const requestId = this.reviveKey(runId);

    if (runId <= 0) {
      return {
        ok: false,
        status: 'invalid_request',
        grantedFish: 0,
        message: L('当前无法复活续关', 'Cannot revive right now'),
      };
    }
    if (this.progression.hasGrantedAdReward(requestId)) {
      return {
        ok: false,
        status: 'already_claimed',
        grantedFish: 0,
        message: L('本局已使用过复活机会', 'Revive already used for this run'),
      };
    }
    if (this.activeScenes.has(sceneId)) {
      return {
        ok: false,
        status: 'busy',
        grantedFish: 0,
        message: outcomeMessage('busy'),
      };
    }

    this.activeScenes.add(sceneId);
    try {
      const res = await this.adapter.showRewardedVideo(sceneId);
      if (!res.rewarded) {
        return {
          ok: false,
          status: res.status,
          grantedFish: 0,
          message: outcomeMessage(res.status),
        };
      }
      if (!this.progression.markAdRewardGranted(requestId)) {
        return {
          ok: false,
          status: 'already_claimed',
          grantedFish: 0,
          message: L('本局已使用过复活机会', 'Revive already used for this run'),
        };
      }
      const revived = applyRevive();
      if (!revived) {
        return {
          ok: false,
          status: 'invalid_request',
          grantedFish: 0,
          message: L('当前状态已无法复活', 'Unable to revive from current state'),
        };
      }
      return {
        ok: true,
        status: 'rewarded',
        grantedFish: 0,
        message: L('复活成功！追兵已清除！', 'Revived! Chasers cleared!'),
      };
    } finally {
      this.activeScenes.delete(sceneId);
    }
  }

  async claimShopFishPack(): Promise<AdActionResult> {
    const sceneId: RewardedAdSceneId = 'shop_fish_pack';
    const quantity = AD_REWARD_SCENES.shop_fish_pack.fixedQuantity ?? 10;
    if (this.activeScenes.has(sceneId)) {
      return {
        ok: false,
        status: 'busy',
        grantedFish: 0,
        message: outcomeMessage('busy'),
      };
    }

    this.requestSeq += 1;
    const requestId = `shop_fish_${Date.now()}_${this.requestSeq}`;
    this.activeScenes.add(sceneId);
    try {
      const res = await this.adapter.showRewardedVideo(sceneId);
      if (!res.rewarded) {
        return {
          ok: false,
          status: res.status,
          grantedFish: 0,
          message: outcomeMessage(res.status),
        };
      }
      if (!this.progression.grantAdRewardFish(requestId, quantity)) {
        return {
          ok: false,
          status: 'persist_failed',
          grantedFish: 0,
          message: L('保存鲜鱼补给失败，请重试', 'Failed to save fish pack. Please retry.'),
        };
      }
      return {
        ok: true,
        status: 'rewarded',
        grantedFish: quantity,
        message: L(`补给到账！获得 +${quantity} 条鲜鱼！`, `Received +${quantity} fish!`),
      };
    } finally {
      this.activeScenes.delete(sceneId);
    }
  }

  /** 开局大吉盲盒（严格由适配层控制渠道可见性）：完整看完激励视频后幂等放行 3 张临时能力卡抽取 */
  async claimPregameBlindbox(attemptKey: string): Promise<AdActionResult> {
    const sceneId: RewardedAdSceneId = 'pregame_blindbox';
    const requestId = `blindbox_${this.sessionToken}_${attemptKey.trim() || ++this.requestSeq}`;
    if (this.progression.hasGrantedAdReward(requestId)) {
      return {
        ok: false,
        status: 'already_claimed',
        grantedFish: 0,
        message: L('本次开局盲盒奖励已领取', 'Blindbox draw already claimed for this attempt'),
      };
    }
    if (this.activeScenes.has(sceneId)) {
      return {
        ok: false,
        status: 'busy',
        grantedFish: 0,
        message: outcomeMessage('busy'),
      };
    }

    this.activeScenes.add(sceneId);
    try {
      const res = await this.adapter.showRewardedVideo(sceneId);
      if (!res.rewarded) {
        return {
          ok: false,
          status: res.status,
          grantedFish: 0,
          message: outcomeMessage(res.status),
        };
      }
      if (!this.progression.markAdRewardGranted(requestId)) {
        return {
          ok: false,
          status: 'already_claimed',
          grantedFish: 0,
          message: L('本次开局盲盒奖励已领取', 'Blindbox draw already claimed for this attempt'),
        };
      }
      return {
        ok: true,
        status: 'rewarded',
        grantedFish: 0,
        message: L('免费抽 3 张秘籍，任选 1 张带入本局！', 'Draw 3 cards & pick 1 for this run!'),
      };
    } finally {
      this.activeScenes.delete(sceneId);
    }
  }

  dispose(): void {
    this.activeScenes.clear();
    this.adapter.dispose();
  }
}
