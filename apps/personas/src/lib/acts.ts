import type { Draft, Mark, Person, Post, Profile, ReportReason } from "@gaiaprotocol/personas";
import { Store } from "@gaiaprotocol/social/store";
import { ask, reasonOf } from "./api.ts";
import { onForget } from "./forget.ts";
import { app, changeYou, say } from "./personas.ts";
import { change, keep, postAt, putMark } from "./posts.ts";
import { client, profileQuery, putFirst, talkQuery, timelineQuery } from "./queries.ts";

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
  else if (you.godOnItsWay)
    say("Your god is on its way. Our list gets it from Ethereum within a few minutes.");
  else say("You need one of The Gods to speak here.");
  return false;
}

/** Does something at once, and takes it back when the server says no. */
async function optimistic(work: Promise<unknown>, undo: () => void) {
  try {
    await work;
    return true;
  } catch (error) {
    undo();
    say(reasonOf(error));
    return false;
  }
}
const put = (on: boolean) => ({ as: on ? "PUT" : "DELETE" }) as const;

export function mark(code: string, what: Mark, on: boolean) {
  if (!canSpeak()) return false;
  putMark(code, what, on);
  void optimistic(ask(`/personas/posts/${code}/${what}`, put(on)), () =>
    putMark(code, what, !on),
  ).then((worked) => {
    if (worked && what === "bookmark")
      void client.invalidateQueries({ queryKey: ["rows", "bookmarks"] });
  });
  return true;
}

// People

/** Whom you follow, as far as the app knows, by their numbers here. */
const follows = new Store<{ known: ReadonlyMap<number, boolean> }>({ known: new Map() });
onForget(() => follows.set({ known: new Map() }));
const setFollows = (god: number, on: boolean | undefined) => {
  const known = new Map(follows.get().known);
  if (on === undefined) known.delete(god);
  else known.set(god, on);
  follows.set({ known });
};
/** Undefined when nobody has said so far. */
export const useFollows = (god: number | undefined): boolean | undefined =>
  follows.use(({ known }) => (god === undefined ? undefined : known.get(god)));

/** The server has just said it. */
export const heardFollows = (god: number | undefined, on: boolean) => {
  if (god !== undefined && follows.get().known.get(god) !== on) setFollows(god, on);
};

export function follow({ god }: Pick<Person, "god">, on: boolean) {
  if (!god || !canSpeak()) return;
  const step = on ? 1 : -1;
  const count = (by: number) =>
    client.setQueryData<Profile>(profileQuery(god.id).queryKey, (profile) =>
      profile
        ? {
            ...profile,
            followers: Math.max(0, profile.followers + by),
            yours: { ...profile.yours, follows: by === step ? on : !on },
          }
        : profile,
    );
  setFollows(god.id, on);
  count(step);
  void optimistic(ask(`/personas/people/${god.id}/follow`, put(on)), () => {
    setFollows(god.id, undefined);
    count(-step);
  }).then((worked) => {
    if (worked) void client.resetQueries({ queryKey: timelineQuery("following").queryKey });
  });
}

export async function block({ god }: Pick<Person, "god">, on: boolean) {
  if (!god || !canSpeak()) return;
  await ask(`/personas/people/${god.id}/block`, put(on));
  setFollows(god.id, undefined);
  // What they wrote is in many lists.
  await client.resetQueries();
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
  if (you?.person && you.person.id !== post.by.id)
    changeYou({ person: { ...you.person, id: post.by.id } });
  if (draft.quotes) {
    const quoted = postAt(draft.quotes);
    if (quoted) change(draft.quotes, { encores: quoted.encores + 1 });
  }
  if (draft.answers) {
    const answered = postAt(draft.answers);
    if (answered) change(draft.answers, { replies: answered.replies + 1 });
    putFirst(code, [talkQuery(draft.answers).queryKey]);
  } else putFirst(code, [timelineQuery("for-you").queryKey, timelineQuery("following").queryKey]);
  void client.invalidateQueries({ queryKey: ["rows", "shelf", post.by.god?.id] });
  return post;
}

export async function takeBack(code: string) {
  await ask(`/personas/posts/${code}`, { as: "DELETE" });
  const post = postAt(code);
  if (!post) return;
  const { text: _, photo: __, god: ___, quote: ____, proclaimed: _____, ...rest } = post;
  keep({ ...rest, answerable: false, gone: "taken back" });
}

export async function pin(code: string, on: boolean) {
  await ask(`/personas/posts/${code}/pin`, put(on));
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
