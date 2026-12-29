import { Store } from "@gaiaprotocol/social/store";
import { onForget } from "./forget.ts";

/** Whom you follow, as far as the app knows, by their gods. */
const follows = new Store<{ known: ReadonlyMap<number, boolean> }>({ known: new Map() });
/** When you last changed that here. Whatever was asked for before is out of date. */
const changedAt = new Map<number, number>();
onForget(() => {
  changedAt.clear();
  follows.set({ known: new Map() });
});

function know(god: number, on: boolean | undefined) {
  const known = new Map(follows.get().known);
  if (on === undefined) known.delete(god);
  else known.set(god, on);
  follows.set({ known });
}

/** You have just changed it, or the server has just heard of that. */
export function setFollows(god: number, on: boolean | undefined) {
  changedAt.set(god, performance.now());
  know(god, on);
}

/** The server says so, to a question from this moment. */
export function heardFollows(god: number | undefined, on: boolean, askedAt: number) {
  if (god === undefined || askedAt < (changedAt.get(god) ?? 0)) return;
  if (follows.get().known.get(god) !== on) know(god, on);
}

export const followsNow = (god: number) => follows.get().known.get(god) ?? false;
/** Undefined when nobody has said so far. */
export const useFollows = (god: number | undefined): boolean | undefined =>
  follows.use(({ known }) => (god === undefined ? undefined : known.get(god)));
