import { connectPreview } from '../platform';
import { getPlatformService } from '../skill-modules/platform-services/platform-service.mjs';
import { createSaveManager } from '../skill-modules/platform-services/save.mjs';
import { createLeaderboard } from '../skill-modules/platform-services/leaderboard.mjs';
import type {
  CloudLoadResult,
  CloudSaveAdapter,
  CloudSaveWriteOptions,
  CloudWriteResult,
  LeaderboardAdapter,
  LeaderboardBoardSpec,
  LeaderboardQueryResult,
  LeaderboardReportResult,
  PlatformBridge,
  PlatformState,
  PreviewBridge,
  PreviewConnectOptions,
  SaveFieldsMap,
} from './contracts';

/**
 * Craft + 手 Q 轻游平台适配器：
 * - 该文件随主仓 targets/craft/ 版本管理，通过 `npm run sync:craft` 注入到 Craft 壳工程的 src/platform-bridge/；
 * - 完整保留原有轻游 connectPreview、手 Q 20s 换票身份初始化、云存档冲突合并与全服速通与无限鱼数排行榜能力。
 */
export function createCraftPlatformBridge(): PlatformBridge {
  // 必须在任何 markReady() 之前初始化平台身份服务（带 20s 超时兼容手 Q 换票，且绝不 await 阻塞首帧）
  const service = getPlatformService({ initTimeoutMs: 20000 });

  return {
    target: 'craft',
    init() {
      return service.init();
    },
    whenReady() {
      return service.whenReady();
    },
    isReady() {
      return service.isReady();
    },
    getPlayerId() {
      return service.getPlayerId();
    },
    getPlayerName() {
      return service.getPlayerName();
    },
    onStateChange(listener: (state: PlatformState) => void) {
      return service.on('state-change', (next: string) => {
        if (next === 'pending' || next === 'active' || next === 'noop') {
          listener(next);
        }
      });
    },
    connectPreview(canvas: HTMLCanvasElement, options: PreviewConnectOptions): PreviewBridge {
      return connectPreview(canvas, options);
    },
    createCloudSave(): CloudSaveAdapter {
      const saveManager = createSaveManager({ service });
      return {
        get disposed() {
          return saveManager.disposed;
        },
        setDebounceMs(ms: number) {
          saveManager.setDebounceMs(ms);
        },
        async loadCloud(slotKey: string): Promise<CloudLoadResult> {
          const res = await saveManager.cloud.load(undefined, { slotKey });
          return {
            result: res.result,
            source: res.source,
            fields: res.fields,
            updatedAt: res.updated_at,
          };
        },
        async setFields(fields: SaveFieldsMap, options: CloudSaveWriteOptions): Promise<CloudWriteResult> {
          const res = await saveManager.setFields(fields, undefined, {
            slotKey: options.slotKey,
            label: options.label,
            ifMatchTimestamp: options.ifMatchTimestamp,
          });
          return {
            result: res.result,
            source: res.source,
            fields: res.fields,
            updatedAt: res.updated_at,
          };
        },
        async flush(slotKey: string): Promise<CloudWriteResult> {
          const res = await saveManager.flush(undefined, slotKey);
          return {
            result: res.result,
            source: res.source,
            updatedAt: res.updated_at,
          };
        },
        dispose() {
          if (!saveManager.disposed) {
            saveManager.dispose();
          }
        },
      };
    },
    createLeaderboard(): LeaderboardAdapter {
      const board = createLeaderboard({ service });
      return {
        supported: true,
        configure(spec: LeaderboardBoardSpec) {
          board.configure(spec.sortOrder, spec.updatePolicy, spec.scoreRange, spec.boardKey, {
            type: 'comprehensive',
            period: 'all_time',
          });
        },
        async report(boardKey: string, score: number, playerName?: string): Promise<LeaderboardReportResult> {
          const res = await board.report(score, playerName, undefined, { boardKey });
          return { result: res.result, message: res.message };
        },
        async query(boardKey: string, limit: number): Promise<LeaderboardQueryResult> {
          const res = await board.query(undefined, {
            boardKey,
            limit,
            includeSelf: true,
          });
          return {
            result: res.result,
            message: res.message,
            items: res.items,
            self: res.self ?? null,
            total: res.total,
          };
        },
      };
    },
    dispose() {
      service.dispose();
    },
  };
}
