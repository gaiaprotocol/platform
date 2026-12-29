import type { PostRow } from "./store.ts";

export type Candidate = Pick<PostRow, "id" | "person" | "laurels" | "encores" | "replies">;

const HOUR = 60 * 60 * 1_000;
/** Every further post of the same person in a row of posts counts for so much less. */
const AGAIN = 0.6;

/** How much people like a post, against how old it is. */
export function heatOf({ id, laurels, encores, replies }: Candidate, now: number): number {
  const hours = Math.max(0, now - id) / HOUR;
  return (1 + laurels + 2 * encores + 1.5 * replies) ** 0.75 / (hours + 3) ** 1.3;
}

/**
 * The order of the timeline that everyone gets: new posts and those that people like, and not one
 * person after another. It is the same for everyone. We keep nothing about what someone looks at.
 */
export function rank(candidates: readonly Candidate[], now: number): number[] {
  const times = new Map<number, number>();
  const left = candidates
    .map((post) => ({ post, heat: heatOf(post, now) }))
    .sort((a, b) => b.heat - a.heat || b.post.id - a.post.id);
  const order: number[] = [];
  while (left.length) {
    let best = 0;
    let most = -1;
    for (const [i, { post, heat }] of left.entries()) {
      // The rest is less hot than this one even without a penalty.
      if (heat <= most) break;
      const worth = heat * AGAIN ** (times.get(post.person) ?? 0);
      if (worth > most) [best, most] = [i, worth];
    }
    const [{ post }] = left.splice(best, 1) as [(typeof left)[number]];
    times.set(post.person, (times.get(post.person) ?? 0) + 1);
    order.push(post.id);
  }
  return order;
}
