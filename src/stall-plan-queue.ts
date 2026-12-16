import type { StallKind } from './types';

export const STALL_PLAN_BATCH_SIZE = 20;
export const FIRST_STALL_GOLDEN_CHANCE = 0.1;

const ALL_STALL_KINDS: readonly StallKind[] = ['fish', 'fruit', 'veggie', 'bakery'];
const NON_FISH_KINDS: readonly StallKind[] = ['fruit', 'veggie', 'bakery'];

export interface PrecomputedStallPlan {
  readonly seq: number;
  readonly kind: StallKind;
  readonly side: 'left' | 'right';
  readonly variant: 0 | 1;
  /** 仅开局首摊（seq === 0）按 10% 概率抽签决定是否为双倍金鱼摊 */
  readonly firstStallGolden?: boolean;
}

export interface StallPlanSpec {
  readonly level: number;
  readonly isTutorial: boolean;
  readonly basePattern: readonly StallKind[];
  readonly rng?: () => number;
  /** 每日特供或全局词条附加的首摊金鱼概率增益（默认 0） */
  readonly firstStallGoldenBonusChance?: number;
  /** 每日特供「果蔬暗器街」等模式下提高果蔬摊位比重 */
  readonly extraProduceStalls?: boolean;
}

/**
 * 按“每组 20 个”提前预计算并滚雪球补齐随机商贩/摊位出现序列：
 * - 开局前一次性算出首批 20 个随机摊位排布上场，并同步预计算下一组 20 个待补队列；
 * - 跑动中前方每消失回收 1 个摊位，即刻消费队头 1 个并在队尾补算 1 个维持满额 20 储备；
 * - 按各关原始配比加权随机，并约束最大连鱼/断鱼跨度、同侧连排与邻摊去重以保证手感和三星通关可达性。
 */
export class StallPlanQueue {
  private readonly batchSize: number;
  private readonly queue: PrecomputedStallPlan[] = [];
  private nextSeq = 0;
  private fishStreak = 0;
  private nonFishStreak = 0;
  private lastKind: StallKind | null = null;
  private lastSide: 'left' | 'right' | null = null;
  private sameSideStreak = 0;
  private lastFishVariant: 0 | 1 = 1;
  private readonly recentNonFish: StallKind[] = [];

  constructor(batchSize = STALL_PLAN_BATCH_SIZE) {
    this.batchSize = Math.max(1, Math.floor(batchSize));
  }

  get size(): number {
    return this.queue.length;
  }

  peekAll(): readonly PrecomputedStallPlan[] {
    return this.queue;
  }

  reset(): void {
    this.queue.length = 0;
    this.nextSeq = 0;
    this.fishStreak = 0;
    this.nonFishStreak = 0;
    this.lastKind = null;
    this.lastSide = null;
    this.sameSideStreak = 0;
    this.lastFishVariant = 1;
    this.recentNonFish.length = 0;
  }

  /**
   * 每次开局前预先算出两批（首批 20 个立即铺满赛道 + 后续 20 个进入滚雪球预补队列）。
   */
  prepareRun(spec: StallPlanSpec): PrecomputedStallPlan[] {
    this.reset();
    const initialBatch: PrecomputedStallPlan[] = [];
    for (let i = 0; i < this.batchSize; i++) {
      initialBatch.push(this.buildOne(spec));
    }
    for (let i = 0; i < this.batchSize; i++) {
      this.queue.push(this.buildOne(spec));
    }
    return initialBatch;
  }

  /**
   * 前方消失回收一个摊位时，取出队头预设的随机摊位并在队尾立即补算一个新随机摊位。
   */
  consume(spec: StallPlanSpec): PrecomputedStallPlan {
    if (this.queue.length === 0) {
      for (let i = 0; i < this.batchSize; i++) {
        this.queue.push(this.buildOne(spec));
      }
    }
    const head = this.queue.shift()!;
    this.queue.push(this.buildOne(spec));
    return head;
  }

  private computeKindWeights(
    basePattern: readonly StallKind[],
    extraProduceStalls = false,
  ): Record<StallKind, number> {
    const counts: Record<StallKind, number> = { fish: 0, fruit: 0, veggie: 0, bakery: 0 };
    for (const k of basePattern) {
      counts[k] = (counts[k] ?? 0) + 1;
    }
    for (const k of ALL_STALL_KINDS) {
      if (counts[k] <= 0) counts[k] = 1;
    }
    if (extraProduceStalls) {
      counts.fruit = Math.round(counts.fruit * 1.9);
      counts.veggie = Math.round(counts.veggie * 1.9);
    }
    return counts;
  }

  private pickWeightedNonFish(weights: Record<StallKind, number>, rng: () => number): StallKind {
    // 禁止连续两个非鱼摊同品类（即便中间隔有鱼摊），并对近 2 次未出现的品类小幅提权以均衡轮换
    const lastNonFish = this.recentNonFish[this.recentNonFish.length - 1];
    let candidates: readonly StallKind[] = NON_FISH_KINDS.filter((k) => k !== lastNonFish);
    if (candidates.length === 0) candidates = NON_FISH_KINDS;

    const scored = candidates.map((k) => {
      const boost = this.recentNonFish.includes(k) ? 1 : 1.45;
      return { kind: k, weight: weights[k] * boost };
    });
    const total = scored.reduce((sum, item) => sum + item.weight, 0);
    let roll = rng() * total;
    for (const item of scored) {
      roll -= item.weight;
      if (roll <= 0) return item.kind;
    }
    return scored[scored.length - 1].kind;
  }

  private pickSide(rng: () => number): 'left' | 'right' {
    if (this.lastSide === null) {
      return rng() < 0.5 ? 'left' : 'right';
    }
    // 同侧至多连出 2 摊，防止另一侧道路长期空旷
    if (this.sameSideStreak >= 2) {
      return this.lastSide === 'left' ? 'right' : 'left';
    }
    // 78% 倾向切到对侧以保持左右 S 形闪转腾挪，22% 留同侧制造节奏变化
    return rng() < 0.78 ? (this.lastSide === 'left' ? 'right' : 'left') : this.lastSide;
  }

  private buildOne(spec: StallPlanSpec): PrecomputedStallPlan {
    const rng = spec.rng ?? Math.random;
    const seq = this.nextSeq++;

    if (seq === 0) {
      const side = spec.isTutorial ? 'left' : this.pickSide(rng);
      const variant: 0 | 1 = spec.isTutorial ? 0 : rng() < 0.5 ? 0 : 1;
      const goldenChance = Math.min(
        0.92,
        FIRST_STALL_GOLDEN_CHANCE + Math.max(0, spec.firstStallGoldenBonusChance ?? 0),
      );
      const firstStallGolden = rng() < goldenChance;
      this.fishStreak = 1;
      this.nonFishStreak = 0;
      this.lastKind = 'fish';
      this.lastSide = side;
      this.sameSideStreak = 1;
      this.lastFishVariant = variant;
      return { seq, kind: 'fish', side, variant, firstStallGolden };
    }

    const weights = this.computeKindWeights(spec.basePattern, spec.extraProduceStalls);
    const totalWeight = weights.fish + weights.fruit + weights.veggie + weights.bakery;
    const pFish = weights.fish / Math.max(1, totalWeight);

    const maxNonFishGap = spec.level >= 1 && spec.level <= 4 ? 2 : 3;
    const maxFishStreak = 2;

    let kind: StallKind;
    if (this.nonFishStreak >= maxNonFishGap) {
      kind = 'fish';
    } else if (this.fishStreak >= maxFishStreak) {
      kind = this.pickWeightedNonFish(weights, rng);
    } else {
      kind = rng() < pFish ? 'fish' : this.pickWeightedNonFish(weights, rng);
    }

    const side = this.pickSide(rng);
    let variant: 0 | 1;
    if (kind === 'fish') {
      variant = rng() < 0.75 ? (this.lastFishVariant === 0 ? 1 : 0) : this.lastFishVariant;
      this.lastFishVariant = variant;
      this.fishStreak += 1;
      this.nonFishStreak = 0;
    } else {
      variant = rng() < 0.5 ? 0 : 1;
      this.nonFishStreak += 1;
      this.fishStreak = 0;
      this.recentNonFish.push(kind);
      if (this.recentNonFish.length > 2) this.recentNonFish.shift();
    }

    this.sameSideStreak = this.lastSide === side ? this.sameSideStreak + 1 : 1;
    this.lastSide = side;
    this.lastKind = kind;

    return { seq, kind, side, variant };
  }
}
