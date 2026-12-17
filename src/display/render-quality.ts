/**
 * 画布渲染分辨率策略（防止手机、高分屏及容器缩放时画面发糊）。
 *
 * 旧做法按「CSS 尺寸 × min(设备像素比, 2)」渲染：DPR 3 的手机只有 2/3 分辨率；
 * 宿主再用 CSS transform 放大容器/iframe 显示时，WebGL 画布按位图被拉伸，
 * 屏幕越小、放大倍数越大，越糊。DOM 文字会按放大后的尺寸重新栅格化，所以只有 3D 画面糊。
 *
 * 新策略：
 * 1. 至少按设备原生像素比渲染（上限 3）；
 * 2. 画布短边不足 MIN_SHORT_EDGE_PX 物理像素时超采样补足，宿主放大后依旧清晰；
 * 3. 总像素受 MAX_PIXELS 预算约束；
 * 4. 自适应保护：持续明显掉帧时逐级回收超采样，最低只回到 min(DPR, 2)（旧版画质）；
 *    - 开局 / 回到前台后有热身期，着色器编译等短暂卡顿不计；
 *    - 每次降档后核验帧耗时是否真的下降，没下降（如省电模式锁 30 帧）就恢复高清并不再降档。
 */

export interface RenderQualityState {
  /** 当前实际使用的像素比 */
  ratio: number;
  /** 不掉帧时的目标像素比 */
  targetRatio: number;
  /** 自适应回收的下限（旧版画质） */
  floorRatio: number;
  /** 1 = 目标画质，0 = 下限画质 */
  adaptiveScale: number;
  /** 共享 GPU/中重压下独立降档为 768 阴影贴图 */
  lowShadowTier: boolean;
  avgFrameMs: number;
  /** 降档无效后锁定为高清、不再降档 */
  downgradeLocked: boolean;
  bufferWidth: number;
  bufferHeight: number;
}

const MIN_SHORT_EDGE_PX = 720;
const MAX_RATIO = 3;
const MAX_PIXELS = 1_850_000;
const SLOW_FRAME_MS = 26;
const SEVERE_FRAME_MS = 45;
const SMOOTH_FRAME_MS = 18.5;
/** 超过该间隔视为后台节流 / 切页，不计入帧耗时统计 */
const MAX_SAMPLE_MS = 250;
const WARMUP_SECONDS = 1.5;

const round2 = (v: number): number => Math.round(v * 100) / 100;

/** 高刷与游玩稳帧太阳阴影节拍控制器：高刷与中高负载/60Hz 边界均稳健隔帧复用动态阴影，带滞回防抖杜绝 9.5–18.2ms 死区锁死全阴影。 */
export class ShadowRefreshClock {
  private remaining = 0;
  private stressed = false;

  reset(): void {
    this.remaining = 0;
    this.stressed = false;
  }

  due(frameMs: number, isPlaying = false, avgFrameMs = 16.7): boolean {
    if (!isPlaying) {
      this.stressed = false;
      const menuDivisor = avgFrameMs > 20 ? 3 : 2;
      this.remaining = Math.min(this.remaining, menuDivisor - 1);
      if (this.remaining > 0) {
        this.remaining--;
        return false;
      }
      this.remaining = menuDivisor - 1;
      return true;
    }
    if (avgFrameMs > 12.5) {
      this.stressed = true;
    } else if (avgFrameMs < 9.2) {
      this.stressed = false;
    }
    // 240Hz 每 4 帧、120/144Hz 每 2 帧；60Hz 游玩态当均值 > 12.5ms（或滞回承压期）隔帧复用动态阴影，重压 > 22ms 每 3 帧更新
    const divisor =
      frameMs > 0 && frameMs < 4.7
        ? 4
        : frameMs > 0 && frameMs < 9.5
          ? 2
          : this.stressed || avgFrameMs > 12.5
            ? avgFrameMs > 22
              ? 3
              : 2
            : 1;
    this.remaining = Math.min(this.remaining, divisor - 1);
    if (this.remaining > 0) { this.remaining--; return false; }
    this.remaining = divisor - 1;
    return true;
  }
}

export class RenderQuality {
  private adaptiveScale = 1;
  private lowShadowTier = false;
  private shadowSlowSeconds = 0;
  private shadowSmoothSeconds = 0;
  private avgFrameMs = 16.7;
  private warmup = WARMUP_SECONDS;
  private slowSeconds = 0;
  private smoothSeconds = 0;
  private cooldown = 0;
  private failedUpgrades = 0;
  private lastUpgradeAge = Infinity;
  private downgradeLocked = false;
  private verify: { prevScale: number; avgBefore: number; wait: number } | null = null;
  private state: RenderQualityState = {
    ratio: 1,
    targetRatio: 1,
    floorRatio: 1,
    adaptiveScale: 1,
    lowShadowTier: false,
    avgFrameMs: 16.7,
    downgradeLocked: false,
    bufferWidth: 0,
    bufferHeight: 0,
  };

  /** 根据画布 CSS 尺寸与设备像素比计算应使用的像素比 */
  compute(cssWidth: number, cssHeight: number, devicePixelRatio: number): number {
    const w = Math.max(1, cssWidth);
    const h = Math.max(1, cssHeight);
    const dpr = Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1);
    const isCoarseTouch =
      typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;
    const isSmallWindow = Math.max(w, h) < 960;
    const wanted = isCoarseTouch
      ? Math.min(dpr, 2)
      : isSmallWindow
        ? Math.min(MAX_RATIO, Math.max(dpr, MIN_SHORT_EDGE_PX / Math.min(w, h)))
        : Math.min(MAX_RATIO, dpr);
    const budget = Math.sqrt(MAX_PIXELS / (w * h));
    const targetRatio = Math.max(1, Math.min(wanted, budget));
    const floorRatio = isCoarseTouch
      ? Math.min(targetRatio, 0.75)
      : Math.min(targetRatio, Math.max(1, Math.min(dpr, 2)));
    const ratio = round2(floorRatio + (targetRatio - floorRatio) * this.adaptiveScale);
    this.state = {
      ratio,
      targetRatio: round2(targetRatio),
      floorRatio: round2(floorRatio),
      adaptiveScale: this.adaptiveScale,
      lowShadowTier: this.lowShadowTier,
      avgFrameMs: round2(this.avgFrameMs),
      downgradeLocked: this.downgradeLocked,
      bufferWidth: Math.round(w * ratio),
      bufferHeight: Math.round(h * ratio),
    };
    return ratio;
  }

  /** 连续异常退出自救：保守画质起步以降低首局闪退风险 */
  startConservative(): void {
    this.adaptiveScale = Math.min(this.adaptiveScale, 0.5);
    this.lowShadowTier = true;
    this.shadowSlowSeconds = 0;
    this.shadowSmoothSeconds = 0;
    this.state.lowShadowTier = true;
    this.restartWarmup();
  }

  /** 回到前台、上下文恢复后重新热身，避免恢复瞬间的卡顿被误判 */
  restartWarmup(): void {
    this.warmup = WARMUP_SECONDS;
    this.slowSeconds = 0;
    this.smoothSeconds = 0;
    this.shadowSlowSeconds = 0;
    this.shadowSmoothSeconds = 0;
  }

  /**
   * 每帧喂入帧间隔（毫秒）。后台节流、切页等异常长间隔不计入。
   * 返回 true 表示自适应画质或阴影档位变化，需要重新同步渲染配置。
   */
  sampleFrame(frameMs: number): boolean {
    if (!(frameMs > 2 && frameMs < MAX_SAMPLE_MS)) return false;
    const seconds = frameMs / 1000;
    if (this.warmup > 0) {
      this.warmup -= seconds;
      // 热身期跟踪最近帧耗时，若共享 GPU/低端核显持续重压 (>22ms 累计 >=0.9s) 提前启用 768 阴影
      this.avgFrameMs += (frameMs - this.avgFrameMs) * 0.2;
      if (this.avgFrameMs > 22) {
        this.shadowSlowSeconds += seconds;
        if (!this.lowShadowTier && this.shadowSlowSeconds >= 0.9) {
          this.lowShadowTier = true;
          this.shadowSlowSeconds = 0;
          this.state.lowShadowTier = true;
          return true;
        }
      } else {
        this.shadowSlowSeconds = 0;
      }
      return false;
    }
    this.avgFrameMs += (frameMs - this.avgFrameMs) * 0.05;
    this.lastUpgradeAge += seconds;

    // 独立阴影分辨率档位（1x DPR 共享 GPU 场景下不受 downgradeLocked 限制）
    let shadowTierChanged = false;
    if (this.avgFrameMs > 20) {
      this.shadowSlowSeconds += seconds;
      this.shadowSmoothSeconds = 0;
      if (!this.lowShadowTier && this.shadowSlowSeconds >= 0.65) {
        this.lowShadowTier = true;
        this.shadowSlowSeconds = 0;
        this.state.lowShadowTier = true;
        shadowTierChanged = true;
      }
    } else if (this.avgFrameMs < 13.5) {
      this.shadowSmoothSeconds += seconds;
      this.shadowSlowSeconds = 0;
      if (this.lowShadowTier && this.shadowSmoothSeconds >= 5) {
        this.lowShadowTier = false;
        this.shadowSmoothSeconds = 0;
        this.state.lowShadowTier = false;
        shadowTierChanged = true;
      }
    } else {
      this.shadowSlowSeconds = 0;
      this.shadowSmoothSeconds = 0;
    }
    if (shadowTierChanged) {
      return true;
    }
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - seconds);
      return false;
    }

    // 核验上一次降档是否真的提速；没提速说明瓶颈不在像素（如锁帧），恢复高清并停止降档
    if (this.verify) {
      this.verify.wait -= seconds;
      if (this.verify.wait > 0) return false;
      const { prevScale, avgBefore } = this.verify;
      this.verify = null;
      // 锁帧设备降档后帧耗时几乎不变；像素受限的设备降一档至少快 5% 以上
      if (this.avgFrameMs > avgBefore * 0.95) {
        this.adaptiveScale = prevScale;
        this.downgradeLocked = true;
        this.resetTimers();
        return true;
      }
    }

    if (this.avgFrameMs > SLOW_FRAME_MS) {
      this.slowSeconds += seconds;
      this.smoothSeconds = 0;
    } else if (this.avgFrameMs < SMOOTH_FRAME_MS) {
      this.smoothSeconds += seconds;
      this.slowSeconds = 0;
    } else {
      this.slowSeconds = 0;
      this.smoothSeconds = 0;
    }

    if (!this.downgradeLocked && this.adaptiveScale > 0) {
      if (this.avgFrameMs > SEVERE_FRAME_MS && this.slowSeconds > 2) {
        // 严重掉帧（如软件渲染环境）：一步回到旧版画质，保证可玩
        this.downgrade(0);
        return true;
      }
      if (this.slowSeconds > 2.5) {
        this.downgrade(Math.max(0, this.adaptiveScale - 0.25));
        return true;
      }
    }
    if (this.smoothSeconds > 8 && this.adaptiveScale < 1 && this.failedUpgrades < 2) {
      this.adaptiveScale = Math.min(1, this.adaptiveScale + 0.25);
      this.lastUpgradeAge = 0;
      this.resetTimers();
      return true;
    }
    return false;
  }

  getState(): RenderQualityState {
    return {
      ...this.state,
      adaptiveScale: this.adaptiveScale,
      lowShadowTier: this.lowShadowTier,
      avgFrameMs: round2(this.avgFrameMs),
      downgradeLocked: this.downgradeLocked,
    };
  }

  private downgrade(to: number): void {
    if (this.lastUpgradeAge < 10) this.failedUpgrades += 1;
    this.verify = { prevScale: this.adaptiveScale, avgBefore: this.avgFrameMs, wait: 2 };
    this.adaptiveScale = to;
    this.resetTimers();
  }

  private resetTimers(): void {
    this.slowSeconds = 0;
    this.smoothSeconds = 0;
    this.cooldown = 3;
  }
}
