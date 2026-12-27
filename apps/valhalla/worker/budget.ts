import type { SpendingRow, Store } from "./store.ts";

/*
 * What the Workers Free plan has for a day is for everyone together: five million rows read and a
 * hundred thousand written. Once that is used up, Valhalla stands still until midnight. So that
 * nobody can do that alone, everyone has a twentieth of it. It is enough for about a thousand
 * messages.
 */
const A_DAY = 250_000;
/** What is not written down is forgotten when the hall sleeps. Less than this is not worth a row. */
const WORTH_A_ROW = 500;

export const today = () => new Date().toISOString().slice(0, 10);

interface Spending extends SpendingRow {
  /** How much of it is written down. */
  written: number;
}

/** What everyone has used up today, in rows read. */
export class Budget {
  private readonly all = new Map<number, Spending>();

  constructor(private readonly store: Store) {}

  private of(person: number): Spending {
    const day = today();
    const known = this.all.get(person);
    if (known?.day === day) return known;
    const kept = this.store.spendingOf(person);
    const found = kept?.day === day ? kept : { day, used: 0, photos: 0, rooms: 0 };
    const spending = { ...found, written: found.used };
    this.all.set(person, spending);
    return spending;
  }

  /** Whether someone has used up what they have for a day, or so many times as much. */
  isUsedUp = (person: number, times = 1) => this.of(person).used >= A_DAY * times;

  /**
   * Counts as theirs what the store has used since it said `from`. Answers whether there is enough
   * to write down.
   */
  charge(person: number, from: number): boolean {
    const spending = this.of(person);
    spending.used += this.store.used - from;
    return isWorthARow(spending);
  }

  /** Takes one of the photos or rooms that someone has for a day. Answers whether one was left. */
  take(what: "photos" | "rooms", person: number, most: number): boolean {
    const spending = this.of(person);
    if (spending[what] >= most) return false;
    spending[what]++;
    this.write(person, spending);
    return true;
  }

  /** Another account does not give someone another day. */
  carryOver(from: number, to: number) {
    const [before, now] = [this.of(from), this.of(to)];
    for (const what of ["used", "photos", "rooms"] as const)
      now[what] = Math.max(now[what], before[what]);
    this.write(to, now);
  }

  writeDown() {
    const day = today();
    for (const [person, spending] of this.all)
      if (spending.day !== day) this.all.delete(person);
      else if (isWorthARow(spending)) this.write(person, spending);
  }

  private write(person: number, spending: Spending) {
    this.store.keepSpending(person, spending);
    spending.written = spending.used;
  }
}

const isWorthARow = ({ used, written }: Spending) => used - written >= WORTH_A_ROW;
