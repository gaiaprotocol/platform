import {
  type Answers,
  type Asks,
  CLOSED,
  MARK,
  type Message,
  type News,
  type Reaction,
  type Room,
  type Welcome,
} from "@gaiaprotocol/valhalla";
import { accountApi, API, call } from "@gaiaprotocol/wallet/api";
import { type Drafts, forgetAll, forgetHall, keep, keptBefore, recall, writeNow } from "./kept.ts";
import {
  bare,
  type Changes,
  enter,
  hear,
  isHeldBack,
  isSame,
  type Known,
  stillTyping,
  unreadInAll,
  withNewestOnly,
  withOlder,
  withPage,
} from "./known.ts";
import { Link } from "./link.ts";
import { deliverAll, dropArrived, dropStranded, saveDrafts } from "./outbox.ts";
import type { Outgoing } from "./outgoing.ts";
import { forgetPhotos } from "./photo.ts";
import { watchPresence } from "./presence.ts";
import { clearNotices, forgetPush } from "./push.ts";
import { Store } from "./store.ts";

/** Where someone is. Only those inside see any of Valhalla. */
export type Place =
  /** Nobody knows so far. */
  | "opening"
  | "inside"
  | "signed-out"
  | "no-god"
  | "god-on-its-way"
  /** They took everything back and left. */
  | "erased"
  | "shut-out"
  /** They did more in a day than one person can. */
  | "used-up"
  | "closed";

export interface App {
  place: Place;
  /** Whether there is a connection. */
  on: boolean;
  /** Whether someone has the app in front of them and uses it. */
  here: boolean;
  /**
   * What this phone knows. It can be there before someone is inside. Then it is not certain that it
   * belongs to whoever looks at the screen, so nothing of it may show.
   */
  known?: Known | undefined;
  /** What has not reached the hall so far, oldest first. */
  outbox: readonly Outgoing[];
  drafts: Drafts;
  /** Something to tell the person, for a moment. */
  notice?: { text: string } | undefined;
}

export const app = new Store<App>({
  place: "opening",
  on: false,
  here: true,
  outbox: [],
  drafts: {},
});

/** The part of the app that everyone inside has. */
export const useKnown = <Part>(part: (known: Known) => Part): Part =>
  app.use(({ known }) => {
    if (!known) throw new Error("This is only for those inside");
    return part(known);
  });

const SECOND = 1_000;
const HOUR = 60 * 60 * SECOND;
const DAY = 24 * HOUR;

export const say = (text: string) => app.set({ notice: { text } });

export const reasonOf = (error: unknown) => {
  // That is all browsers say of a request that got nowhere.
  if (error instanceof TypeError) return "There is no connection at the moment. Try again.";
  return error instanceof Error ? error.message : "Something went wrong. Try again.";
};

/** Waits for something that can fail, and says so when it does. */
export async function attempt<T>(work: Promise<T>): Promise<{ value: T } | undefined> {
  try {
    return { value: await work };
  } catch (error) {
    say(reasonOf(error));
    return undefined;
  }
}

// The connection

/** Which sign-in this browser has. See MARK in packages/valhalla. */
const markHere = () =>
  document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(`${MARK}=`))
    ?.slice(MARK.length + 1);
/** What it was when this app last came to the door, or went out of it. */
let markThen: string | undefined;

export const link: Link = new Link({
  address: () => {
    markThen = markHere();
    const { known } = app.get();
    const since = known ? `?hall=${encodeURIComponent(known.hall)}&since=${known.rev}` : "";
    return `${API.replace(/^http/, "ws")}/valhalla/socket${since}`;
  },
  hear: hearNews,
  turned: (on) => {
    app.set({ on });
    if (!on) return;
    if (!app.get().here) link.tell({ t: "away", on: true });
    renewSignIn();
    deliverAll();
  },
  hungUp: (code) => {
    const isInside = app.get().place === "inside";
    switch (code) {
      case CLOSED.signedOut:
        // They may have signed in again since, in another app of ours. The next answer counts, once
        // this browser knows of it.
        if (!isInside) return void leave("signed-out");
        app.set({ place: "opening" });
        return 2 * SECOND;
      case CLOSED.noGod:
        return void leave("no-god");
      case CLOSED.erased:
        void endSignIn();
        return void leave("erased");
      case CLOSED.shutOut:
        return void leave("shut-out");
      case CLOSED.startAgain:
        forgetTheHall();
        return 0;
      case CLOSED.godOnItsWay:
        if (!isInside) app.set({ place: "god-on-its-way" });
        return 60 * SECOND;
      case CLOSED.notNow:
        if (!isInside) app.set({ place: "closed" });
        return 30 * SECOND;
      case CLOSED.usedUp:
        if (isInside) say("That was a lot for one day. Valhalla opens for you again tomorrow.");
        else app.set({ place: "used-up" });
        return HOUR;
      case CLOSED.tooFast:
        return 10 * SECOND;
      case CLOSED.tooMany:
        // It comes back when someone uses it here, or two apps would take turns for ever.
        return undefined;
      case CLOSED.silent:
        return 0;
      default:
        return 30 * SECOND;
    }
  },
});

/** Opens the app: with what this phone knows at once, and with the rest as soon as it comes. */
export async function start() {
  const { known, outbox, drafts } = await recall();
  // Someone else may have signed in since, in another app of ours.
  const isTheirs = known !== undefined && known.rev > 0 && known.mark === markHere();
  const here = watchPresence({
    changed: (isHere) => {
      app.set({ here: isHere });
      link.tell({ t: "away", on: !isHere });
      if (isHere) return;
      // The app may never run again after it went to the background.
      saveDrafts();
      void writeNow();
    },
    stirred,
  });
  app.set({ known, outbox, drafts, here, place: isTheirs ? "inside" : "opening" });
  setInterval(forgetTyping, SECOND);
  link.open();
}

/** Someone uses the app. */
function stirred() {
  if (markHere() !== markThen) {
    // Someone signed in or out in another app of ours. Until the hall knows them, nothing shows.
    app.set({ place: "opening" });
    return comeIn();
  }
  link.check();
  renewSignIn();
}

/** Comes to the door again: after signing in, for another go, or as another god. */
export function comeIn() {
  if (app.get().place !== "inside") app.set({ place: "opening" });
  link.close();
  link.open();
}

let renewedAt = 0;

/** A sign-in ends when nobody uses it for a while, and the connection does not count as use. */
function renewSignIn() {
  if (!app.get().on || Date.now() - renewedAt < DAY) return;
  renewedAt = Date.now();
  void accountApi.me().catch(() => undefined);
}

/** Goes up when what this phone knows turns into someone else's, or into nobody's. */
let turn = 0;

/** For what takes a while: whoever is inside then may be someone else. */
export function sameTurn(): () => boolean {
  const then = turn;
  return () => then === turn;
}

/** Forgets everything that this phone has of someone. */
function forget() {
  const { known } = app.get();
  turn++;
  app.set({ place: "opening", known: undefined, outbox: [], drafts: {} });
  void forgetAll(known);
  void forgetPhotos();
  void clearNotices().catch(() => undefined);
}

/** Forgets everything but what someone was about to send. */
function forgetTheHall() {
  const { known } = app.get();
  turn++;
  app.set({ place: "opening", known: known && bare(known) });
  if (known) void forgetHall(known);
  void forgetPhotos();
  void clearNotices().catch(() => undefined);
}

function leave(place: Place) {
  link.close();
  forget();
  void forgetPush().catch(() => undefined);
  markThen = markHere();
  app.set({ place });
}

/** For someone who has left. Whether or not our servers hear it, they are out. */
async function endSignIn() {
  await accountApi.signOut().catch(() => undefined);
  markThen = markHere();
}

/** For when the app broke, because what this phone has kept may be the reason. */
export async function startOver(how: "with what they wrote" | "with nothing") {
  link.close();
  await (how === "with nothing" ? forgetAll() : forgetHall());
}

/** Signs out on this phone. Answers whether it worked. */
export async function signOut(): Promise<boolean> {
  try {
    await accountApi.signOut();
  } catch {
    say("There is no connection at the moment, so you are still signed in.");
    return false;
  }
  leave("signed-out");
  return true;
}

/** Takes back everything someone wrote. That works at the door too, for those who sold their god. */
export async function takeAllBack() {
  const path = "/valhalla/me";
  if (!(await attempt(call<void>(path, { method: "DELETE", signedIn: true })))) return;
  // Or they would have a new seat as soon as they open the app again.
  void endSignIn();
  leave("erased");
}

// What comes from the hall

function learn([known, changes]: [Known, Changes]) {
  app.set({ known });
  keep(known, changes);
}

export function hearNews(news: News) {
  if (news.t === "welcome") return settleIn(news);
  const { known } = app.get();
  if (!known) return;
  learn(hear(known, news));
  if (news.t === "message") dropArrived([news.message]);
  if (news.t === "left-room") dropStranded();
  if (news.t === "me") seeAgain();
}

function settleIn(news: Welcome) {
  const { known } = app.get();
  // Another account signed in, or another hall opened. What this phone has is of no use there.
  const isOther = known !== undefined && !isSame(known, news);
  if (isOther || (known?.rev && known.me.covered !== news.me.covered)) {
    if (!isOther) forgetTheHall();
    else {
      forget();
      if (known.hall === news.hall) void forgetPush().catch(() => undefined);
    }
    // It said only what is new to whoever was here before.
    link.close();
    return link.open();
  }
  learn(enter(known, news));
  app.set({ place: "inside" });
  dropArrived(news.messages);
  dropStranded();
  // What was read while there was no connection.
  for (const { id, read } of news.rooms) {
    const seq = app.get().known?.rooms.get(id)?.read ?? 0;
    if (seq > read) link.tell({ t: "read", room: id, seq });
  }
  seeAgain();
}

function forgetTyping() {
  const { known } = app.get();
  if (!known?.typing.size) return;
  const typing = stillTyping(known.typing, Date.now());
  const count = (all: Known["typing"]) => [...all.values()].reduce((n, those) => n + those.size, 0);
  if (count(typing) !== count(known.typing)) app.set({ known: { ...known, typing } });
}

/** Gets what people wrote while they were blocked, where it would show. */
function seeAgain() {
  // What does not work now is made up for with the next connection.
  for (const room of app.get().known?.rooms.keys() ?? []) void fillIn(room).catch(() => undefined);
}

async function fillIn(room: number) {
  for (let before = Infinity; ;) {
    const { known } = app.get();
    const blank = known?.messages
      .get(room)
      ?.findLast((one) => one.seq < before && isHeldBack(one, known.me));
    if (!blank) return;
    const page = await link.ask("history", { room, before: blank.seq + 1 });
    takePage(room, page);
    before = Math.min(blank.seq, page.messages[0]?.seq ?? 0);
  }
}

function takePage(room: number, page: Answers["history"]) {
  const { known } = app.get();
  if (known) learn(withPage(known, room, page));
}

const loading = new Map<number, Promise<boolean>>();

/**
 * Gets messages from before the ones that show, from this phone or else from the hall. Answers
 * whether there were any.
 */
export function loadOlder(room: number): Promise<boolean> {
  let older = loading.get(room);
  if (!older) {
    older = getOlder(room).finally(() => loading.delete(room));
    loading.set(room, older);
  }
  return older;
}

async function getOlder(id: number): Promise<boolean> {
  const isStillTheirs = sameTurn();
  const oldest = oldestIn(id);
  if (oldest === undefined) return false;
  const { known: before } = app.get();
  const kept = before ? await keptBefore(before, id, oldest) : [];
  const { known } = app.get();
  const room = known?.rooms.get(id);
  if (!known || !room || !isStillTheirs()) return false;
  // The hall deletes what is old. This phone may have it for longer.
  const canAsk = oldest > room.purged + 1;
  if (canAsk && (!kept.length || kept.some((one) => isHeldBack(one, known.me)))) {
    try {
      const page = await link.ask("history", { room: id, before: oldest });
      takePage(id, page);
      return page.messages.length > 0;
    } catch (error) {
      if (!kept.length) throw error;
    }
  }
  return addOlder(id, kept);
}

/** The oldest message that shows, or undefined when nothing can come before it. */
function oldestIn(id: number): number | undefined {
  const { known } = app.get();
  const room = known?.rooms.get(id);
  if (!known || !room) return;
  const oldest = known.messages.get(id)?.[0]?.seq ?? room.last + 1;
  return oldest > room.first + 1 ? oldest : undefined;
}

function addOlder(room: number, older: readonly Message[]): boolean {
  const { known } = app.get();
  if (!known || !older.length) return false;
  app.set({ known: withOlder(known, room, older) });
  return true;
}

/** Nobody looks at a room any more. */
export function closeRoom(room: number) {
  const { known } = app.get();
  if (known) app.set({ known: withNewestOnly(known, room) });
}

// What goes to the hall

/** Asks the hall for something, and says so when it does not work. Answers whether it did. */
export async function ask<T extends keyof Asks>(
  t: T,
  what: Asks[T],
): Promise<{ value: Answers[T] } | undefined> {
  return attempt(link.ask(t, what));
}

/** Someone has seen a room up to here. */
export function markRead(id: number, seq: number) {
  const { known } = app.get();
  const room = known?.rooms.get(id);
  if (!known || !room || seq <= Math.max(room.read, room.first)) return;
  learn(hear(known, { t: "read", room: id, seq }));
  link.tell({ t: "read", room: id, seq });
}

/** Shuts someone out of Valhalla, or lets them in again. Only accounts of Gaia itself can. */
export async function shutOut(who: number, on: boolean) {
  const done = await ask("shut-out", { who, on });
  const { known } = app.get();
  if (done && known?.stats)
    app.set({ known: { ...known, stats: { ...known.stats, shutOut: done.value } } });
}

export const react = ({ room, seq }: Message, emoji: Reaction | null) =>
  ask("react", { room, seq, emoji });

/** Takes in a room that the hall answered with, and answers its number. */
export async function openRoom(asked: Promise<{ value: Room } | undefined>) {
  const room = (await asked)?.value;
  if (room) hearNews({ t: "room", room });
  return room?.id;
}

/** Undefined until the first time, because the icon can have a number from before. */
let shownUnread: number | undefined;

/** The number on the icon of the app. */
app.watch(() => {
  const { known, place } = app.get();
  const unread = known && place === "inside" ? unreadInAll(known) : 0;
  if (unread === shownUnread) return;
  shownUnread = unread;
  document.title = unread ? `(${unread}) Valhalla` : "Valhalla";
  void navigator.setAppBadge?.(unread).catch(() => undefined);
});
