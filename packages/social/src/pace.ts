/** Lets each person do something a number of times at once, and then only every so often. */
export class Pace {
  private readonly left = new Map<string | number, { times: number; at: number }>();

  constructor(
    private readonly burst: number,
    private readonly everyMs: number,
  ) {}

  /** Counts it if they may do it now, and answers 0. If not, answers in how many milliseconds. */
  waitFor(person: string | number, now = Date.now()): number {
    const known = this.left.get(person) ?? { times: this.burst, at: now };
    const times = Math.min(this.burst, known.times + (now - known.at) / this.everyMs);
    if (times < 1) return Math.ceil((1 - times) * this.everyMs);
    this.left.set(person, { times: times - 1, at: now });
    return 0;
  }

  allows = (person: string | number, now?: number) => !this.waitFor(person, now);
}
