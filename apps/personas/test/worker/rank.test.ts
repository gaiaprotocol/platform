import { describe, expect, it } from "vitest";
import { type Candidate, heatOf, rank } from "../../worker/rank.ts";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const post = (hoursAgo: number, person: number, more: Partial<Candidate> = {}): Candidate => ({
  id: NOW - hoursAgo * HOUR,
  person,
  laurels: 0,
  encores: 0,
  replies: 0,
  ...more,
});

describe("the order of the timeline", () => {
  it("has new posts before old ones, and liked ones before others", () => {
    const [fresh, older, liked] = [post(1, 1), post(5, 2), post(5, 3, { laurels: 30 })];
    expect(rank([older, fresh, liked], NOW)).toEqual([liked.id, fresh.id, older.id]);
  });

  it("lets even the best post go down with time", () => {
    const best = post(72, 1, { laurels: 100, encores: 30 });
    expect(heatOf(best, NOW)).toBeLessThan(heatOf(post(1, 2, { laurels: 2 }), NOW));
  });

  it("gives a new post a chance to be seen", () => {
    const liked = Array.from({ length: 30 }, (_, n) => post(4 + n, n, { laurels: 25, encores: 4 }));
    const place = (hours: number) => {
      const fresh = post(hours, 99);
      return rank([...liked, fresh], NOW).indexOf(fresh.id);
    };
    expect(place(0)).toBeLessThan(5);
    expect(place(3)).toBeGreaterThan(12);
  });

  it("does not have one person after another", () => {
    const many = [0, 0.1, 0.2, 0.3].map((hours) => post(hours, 1));
    const other = post(1, 2);
    const order = rank([...many, other], NOW);
    expect(order.indexOf(other.id)).toBe(1);
    expect(order).toHaveLength(5);
  });

  it("does not mind posts from a clock that is ahead", () => {
    expect(rank([post(-1, 1), post(0, 2)], NOW)).toHaveLength(2);
    expect(rank([], NOW)).toEqual([]);
  });
});
