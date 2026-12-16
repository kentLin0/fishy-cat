import type { RewardedAdAdapter, RewardedAdSceneId, RewardedAdShowResult } from './contracts';

/**
 * 空激励视频广告适配器（OpenGame / 独立 Web 使用）：
 * 始终返回不支持，确保所有广告入口自动隐藏、零外链请求。
 */
export function createNoopRewardedAdAdapter(): RewardedAdAdapter {
  return {
    async checkSupported(): Promise<boolean> {
      return false;
    },
    isSupported(): boolean {
      return false;
    },
    onSupportChange(listener: (supported: boolean) => void): () => void {
      listener(false);
      return () => {};
    },
    async showRewardedVideo(_sceneId: RewardedAdSceneId): Promise<RewardedAdShowResult> {
      return {
        rewarded: false,
        status: 'unsupported',
        message: 'Rewarded video ad is not supported on this platform.',
      };
    },
    dispose(): void {
      // 无状态可释放
    },
  };
}
