import { type Store, today } from "./store.ts";

/*
 * The Workers Free plan has an amount for each day, for all of our apps together: a hundred
 * thousand rows written and five million read, and 10,000 Neurons of AI. When Cloudflare refuses
 * one more, everything of ours that needs it stops until midnight, and Valhalla with it. So
 * Personas stops by itself when it has used its share.
 */
const SHARE = { written: 40_000, read: 2_000_000, ai: 5_000 };
export type Resource = keyof typeof SHARE;

/** What the AI takes to look at something, in Neurons: 1.7 for most texts, 3.4 for the longest, and 4.4 for photos. */
export const AI = { text: 3, photo: 5 };

/**
 * Counts go into the database in steps of this many. Writing each one down would use up more than
 * it counts, and the timeline forgets what it only has in memory whenever it falls asleep.
 */
const STEP: Record<Resource, number> = { written: 100, read: 5_000, ai: 50 };

const keyOf = (resource: Resource, day: string) => `used:${resource}:${day}`;

/** What Personas has used of its share today. */
export class Meter {
  private readonly seen = { read: 0, written: 0 };
  private day = "";
  private readonly total: Record<Resource, number> = { written: 0, read: 0, ai: 0 };

  constructor(
    private readonly store: Store,
    /** Tests decide by themselves. */
    private readonly chance: () => number = Math.random,
  ) {}

  /** Reads what was counted before, once a day and after each sleep. */
  private open() {
    const day = today();
    if (this.day === day) return;
    this.day = day;
    for (const resource of Object.keys(SHARE) as Resource[])
      this.total[resource] = Number(this.store.recall(keyOf(resource, day)) ?? 0);
  }

  /**
   * Counts something. A step is written down as often as it takes for the sum to come out right:
   * three rows count as a hundred, but only three times out of a hundred.
   */
  private count(resource: Resource, amount: number) {
    if (amount <= 0) return;
    this.open();
    const steps = Math.floor(amount / STEP[resource] + this.chance());
    if (!steps) return;
    this.total[resource] += steps * STEP[resource];
    this.store.add(keyOf(resource, this.day), steps * STEP[resource]);
  }

  countAi = (what: keyof typeof AI) => this.count("ai", AI[what]);

  /** Counts what the store has used since the last time. */
  countRows() {
    const { read, written } = this.store.used;
    this.count("read", read - this.seen.read);
    this.count("written", written - this.seen.written);
    // What the counting itself took is not worth counting.
    this.seen.read = this.store.used.read;
    this.seen.written = this.store.used.written;
  }

  /** How much of the share is used up, where 1 is all of it. */
  used(resource: Resource): number {
    this.open();
    return this.total[resource] / SHARE[resource];
  }

  isUp = (resource: Resource) => this.used(resource) >= 1;

  /** Forgets the days before. */
  tidy(days: readonly string[]) {
    for (const day of days)
      for (const resource of Object.keys(SHARE) as Resource[])
        this.store.forget(keyOf(resource, day));
  }
}
