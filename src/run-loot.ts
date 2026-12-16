/** 携带顺序就是受击顺序的反序。金鱼是一件货物，但结算值为两条。 */
export type MouthItem = 'fish' | 'gold' | 'bread';

export class RunLoot {
  private readonly items: MouthItem[] = [];
  /** 嘴里仍可能被拿走的鱼数。 */
  fishValue = 0;
  bankedFish = 0;
  breadCount = 0;
  get top(): MouthItem | null { return this.items[this.items.length - 1] ?? null; }
  get count(): number { return this.items.length; }
  /** 嘴里现有几件鱼（普通鱼、金鱼各算一件；面包不算）。 */
  get fishCount(): number { return this.items.length - this.breadCount; }
  /** 嘴里当前是否至少叼着一条双倍大金鱼。 */
  get hasGoldenFish(): boolean { return this.items.includes('gold'); }
  /** 嘴里叼着的食物（普通鱼、双倍金鱼、面包各计 1 件；水果和蔬菜不入嘴）是否已达容量上限。 */
  isFull(capacity: number): boolean {
    return this.items.length >= Math.max(1, capacity);
  }

  push(item: MouthItem): void {
    this.items.push(item);
    if (item === 'bread') this.breadCount++;
    else this.fishValue += item === 'gold' ? 2 : 1;
  }

  pop(): MouthItem | null {
    const item = this.items.pop();
    if (!item) return null;
    if (item === 'bread') this.breadCount--;
    else this.fishValue -= item === 'gold' ? 2 : 1;
    return item;
  }

  /** 吃一送一等技能卡触发时直接将奖励鲜鱼存入鱼篓，不占嘴部空间。 */
  addDirectBankedFish(count = 1): number {
    const add = Math.max(0, Math.floor(count));
    if (add > 0) {
      this.bankedFish += add;
    }
    return add;
  }

  /** 成功下墙存鱼：将嘴里的鱼存入鱼篮，并连同面包一起清空以释放全部嘴部容量。 */
  bankFish(): number {
    const delivered = this.fishValue;
    if (delivered > 0) {
      this.bankedFish += delivered;
    }
    this.items.length = 0;
    this.fishValue = 0;
    this.breadCount = 0;
    return delivered;
  }

  /**
   * 撞到挑担阿姨时掉最上面的一件货。鱼和面包作用相同（都算嘴里的一件），
   * 区别只是面包不计分：掉面包 = 少一件，掉鱼 = 少一条（内含金鱼，结算值 2）。
   * 嘴里空的时候返回 null。
   */
  dropTopItem(): MouthItem | null {
    return this.pop();
  }

  reset(): void {
    this.items.length = 0;
    this.bankedFish = this.fishValue = this.breadCount = 0;
  }
}
