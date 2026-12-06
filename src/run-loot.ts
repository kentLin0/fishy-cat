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

  /** 鱼离开嘴里的货物栈，面包仍在原位保护下一次追击。 */
  bankFish(): number {
    const delivered = this.fishValue;
    if (delivered > 0) {
      this.bankedFish += delivered;
      this.items.length = this.breadCount;
      this.items.fill('bread');
      this.fishValue = 0;
    }
    return delivered;
  }

  reset(): void {
    this.items.length = 0;
    this.bankedFish = this.fishValue = this.breadCount = 0;
  }
}
