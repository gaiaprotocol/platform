import type { Mark, Post } from "@gaiaprotocol/personas";
import { useCallback, useSyncExternalStore } from "react";

/*
 * Every post that the app has, by its code. The same one can be in several lists at once, and what
 * someone does with it has to show in all of them. So lists only have the codes of their posts.
 *
 * It is all in the memory of this page and nowhere else on the device.
 */
const posts = new Map<string, Post>();
const listeners = new Map<string, Set<() => void>>();

function set(post: Post) {
  posts.set(post.code, post);
  for (const listener of listeners.get(post.code) ?? []) listener();
}

/** Remembers a post that has just come from the server, and answers its code. */
export function keep(post: Post): string {
  set(post);
  return post.code;
}

export const postAt = (code: string) => posts.get(code);

export function usePost(code: string): Post | undefined {
  const watch = useCallback(
    (listener: () => void) => {
      const all = listeners.get(code) ?? new Set();
      listeners.set(code, all.add(listener));
      return () => {
        all.delete(listener);
        if (!all.size) listeners.delete(code);
      };
    },
    [code],
  );
  return useSyncExternalStore(watch, () => posts.get(code));
}

export function change(code: string, by: Partial<Post>) {
  const post = posts.get(code);
  if (post) set({ ...post, ...by });
}

const COUNTS = { laurel: "laurels", encore: "encores" } as const;

/** What a post is like once someone has marked it, or taken the mark away. */
export function marked(post: Post, mark: Mark, on: boolean): Post {
  if (Boolean(post.yours?.[mark]) === on) return post;
  const { [mark]: _, ...rest } = post.yours ?? {};
  const changed = { ...post, yours: on ? { ...rest, [mark]: true as const } : rest };
  if (mark === "bookmark") return changed;
  const count = COUNTS[mark];
  return { ...changed, [count]: Math.max(0, post[count] + (on ? 1 : -1)) };
}

export function putMark(code: string, mark: Mark, on: boolean) {
  const post = posts.get(code);
  if (post) set(marked(post, mark, on));
}

/** Nothing that anyone wrote is left after this. */
export function forgetPosts() {
  posts.clear();
  for (const all of listeners.values()) for (const listener of all) listener();
}
