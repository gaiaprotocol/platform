/** Lets each person do something a number of times at once, and then only every so often. */
export class Pace {
  private readonly left = new Map<number, { times: number; at: number }>();

  constructor(
    private readonly burst: number,
    private readonly everyMs: number,
  ) {}

  allows(person: number, now = Date.now()): boolean {
    const known = this.left.get(person) ?? { times: this.burst, at: now };
    const times = Math.min(this.burst, known.times + (now - known.at) / this.everyMs);
    if (times < 1) return false;
    this.left.set(person, { times: times - 1, at: now });
    return true;
  }
}
