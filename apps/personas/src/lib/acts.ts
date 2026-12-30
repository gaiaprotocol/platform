import type { Draft, Mark, Person, Post, Profile, ReportReason } from "@gaiaprotocol/personas";
import { Store } from "@gaiaprotocol/social/store";
import { ask, Outdated, reasonOf } from "./api.ts";
import { followsNow, setFollows } from "./follows.ts";
import { onForget } from "./forget.ts";
import { app, changeYou, say, setFresh } from "./personas.ts";
import { change, keep, postAt, putMark, withoutWords } from "./posts.ts";
import {
  client,
  profileQuery,
  putFirst,
  shutOutHere,
  talkQuery,
  timelineQuery,
  unfollowed,
} from "./queries.ts";

/** Whoever only reads so far is asked for a wallet, or told what is missing. */
const door = new Store<{ asked: number; why?: string }>({ asked: 0 });
export const useDoor = () => door.use((now) => now);
export const askToComeIn = () => door.set({ asked: door.get().asked + 1 });

/** Whether they speak through a god. If not, they hear how they could. */
export function canSpeak(): boolean {
  const you = app.get().start?.you;
  if (you?.person && !you.shutOut) return true;
  if (!you) askToComeIn();
  else if (you.shutOut) say("Gaia shut this account out. You can still read.");
  else if (you.early) say("Only a few people can speak here so far.");
  else if (you.godOnItsWay)
    say("Your god is on its way. Our list gets it from Ethereum within a few minutes.");
  else say("You need one of The Gods to speak here.");
  return false;
}

/** What is on its way to the server: how it should be in the end, and how it is there so far. */
const flips = new Map<string, { wanted: boolean; there: boolean }>();

/**
 * Turns something on or off. It shows at once, and goes back when the server says no. Whoever
 * changes their mind quickly has the last word, however long the first request takes.
 */
async function flip(path: string, on: boolean, show: (on: boolean) => void): Promise<boolean> {
  show(on);
  const before = flips.get(path);
  if (before) {
    before.wanted = on;
    return false;
  }
  const state = { wanted: on, there: !on };
  flips.set(path, state);
  try {
    while (state.there !== state.wanted) {
      const next = state.wanted;
      await ask(path, { as: next ? "PUT" : "DELETE" });
      state.there = next;
    }
    return true;
  } catch (error) {
    // Someone else sits here by now, and it is not theirs to see.
    if (error instanceof Outdated) return false;
    show(state.there);
    say(reasonOf(error));
    return false;
  } finally {
    flips.delete(path);
  }
}

export function mark(code: string, what: Mark, on: boolean) {
  if (!canSpeak()) return false;
  void flip(`/personas/posts/${code}/${what}`, on, (is) => putMark(code, what, is)).then(
    (worked) => {
      if (worked && what === "bookmark")
        void client.invalidateQueries({ queryKey: ["rows", "bookmarks"] });
    },
  );
  return true;
}

// People

export function follow({ god }: Pick<Person, "god">, on: boolean) {
  if (!god || !canSpeak()) return;
  void flip(`/personas/people/${god.id}/follow`, on, (is) => {
    setFollows(god.id, is);
    client.setQueryData<Profile>(profileQuery(god.id).queryKey, (profile) =>
      profile && profile.yours.follows !== is
        ? {
            ...profile,
            followers: Math.max(0, profile.followers + (is ? 1 : -1)),
            yours: { ...profile.yours, follows: is },
          }
        : profile,
    );
  }).then(async (worked) => {
    if (!worked) return;
    const follows = followsNow(god.id);
    // What someone asked for while this was on its way may still say how it was before.
    setFollows(god.id, follows);
    const { queryKey } = timelineQuery("following");
    const list = client.getQueryData(queryKey);
    if (list?.pages.every(({ items }) => !items.length)) return client.resetQueries({ queryKey });
    // Whoever reads that timeline stays where they are.
    if (!follows) await unfollowed(god.id);
    else if (list) setFresh("following", { isOld: true });
  });
}

export async function block({ god }: Pick<Person, "god">, on: boolean) {
  if (!god || !canSpeak()) return;
  await ask(`/personas/people/${god.id}/block`, { as: on ? "PUT" : "DELETE" });
  setFollows(god.id, on ? false : undefined);
  // What they wrote is in many lists. When it comes back, all of them have to be asked for again.
  if (!on) return client.resetQueries();
  await shutOutHere(god.id);
  await Promise.all(
    [["profile"], ["suggestions"], ["blocks"], ["alerts"]].map((queryKey) =>
      client.invalidateQueries({ queryKey }),
    ),
  );
}

// Posts

/** What they wrote while this page is open. It comes in where they can see it. */
export const written = new Set<string>();
onForget(() => written.clear());

export async function write(draft: Draft): Promise<Post> {
  const post = await ask<Post>("/personas/posts", { body: draft });
  const code = keep(post);
  written.add(code);
  const you = app.get().start?.you;
  // Someone who wrote for the first time has a number here now.
  if (you?.person && you.id !== post.by.id)
    changeYou({ id: post.by.id, person: { ...you.person, id: post.by.id } });
  if (draft.quotes) {
    const quoted = postAt(draft.quotes);
    if (quoted) change(draft.quotes, { encores: quoted.encores + 1 });
  }
  if (draft.answers) {
    const answered = postAt(draft.answers);
    if (answered) change(draft.answers, { replies: answered.replies + 1 });
    await putFirst(code, [talkQuery(draft.answers).queryKey]);
  } else
    await putFirst(code, [timelineQuery("for-you").queryKey, timelineQuery("following").queryKey]);
  const god = post.by.god?.id;
  for (const queryKey of [
    ["rows", "shelf", god],
    ["profile", god],
  ])
    void client.invalidateQueries({ queryKey });
  return post;
}

export async function takeBack(code: string) {
  await ask(`/personas/posts/${code}`, { as: "DELETE" });
  const { answers, quote } = postAt(code) ?? {};
  withoutWords((post) => post.code === code, "taken back");
  const [answered, quoted] = [answers, quote].map((one) => one && postAt(one.code));
  if (answered) change(answered.code, { replies: Math.max(0, answered.replies - 1) });
  if (quoted) change(quoted.code, { encores: Math.max(0, quoted.encores - 1) });
}

export async function pin(code: string, on: boolean) {
  await ask(`/personas/posts/${code}/pin`, { as: on ? "PUT" : "DELETE" });
  const god = app.get().start?.you?.person?.god?.id;
  void client.invalidateQueries({ queryKey: ["rows", "shelf", god] });
}

/** Puts away an answer to a post of theirs. */
export async function sweep(code: string, below: string) {
  await ask(`/personas/posts/${code}/swept`, { as: "PUT" });
  await client.invalidateQueries({ queryKey: talkQuery(below).queryKey });
}

export const report = (code: string, why: ReportReason) =>
  ask(`/personas/posts/${code}/report`, { as: "POST", body: { why } });

export async function object(code: string) {
  await ask(`/personas/posts/${code}/objection`, { as: "POST" });
  const held = postAt(code)?.held;
  if (held) change(code, { held: { ...held, objected: true } });
}

/** Gives the address of a post or a person to someone else. */
export async function share(path: string) {
  const url = `${location.origin}${path}`;
  const isPhone = matchMedia("(pointer: coarse)").matches;
  if (isPhone && navigator.share) return void navigator.share({ url }).catch(() => undefined);
  await navigator.clipboard.writeText(url);
  say("The link is copied.");
}
