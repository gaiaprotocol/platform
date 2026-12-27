import {
  type Answers,
  type Asks,
  CLOSED,
  type Draft,
  type Message,
  type News,
  type Reaction,
  type Room,
} from "@gaiaprotocol/valhalla";
import { accountApi, API, call } from "@gaiaprotocol/wallet/api";
import {
  type Drafts,
  dropOutgoing,
  forgetAll,
  keep,
  keepDrafts,
  keepOutgoing,
  keptBefore,
  recall,
  roomsWithBlocked,
  writeNow,
} from "./kept.ts";
import {
  type Changes,
  enter,
  hear,
  type Known,
  otherIn,
  stillTyping,
  unreadInAll,
  withNewest,
  withNewestOnly,
  withOlder,
} from "./known.ts";
import { Link, Lost } from "./link.ts";
import type { Outgoing } from "./outgoing.ts";
import { forgetPhoto, forgetPhotos, rememberPhoto, upload } from "./photo.ts";
import { watchPresence } from "./presence.ts";
import { forgetPush } from "./push.ts";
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
  | "closed";

export interface App {
  place: Place;
  /** Whether there is a connection. */
  on: boolean;
  known?: Known | undefined;
  /** What has not reached the hall so far, oldest first. */
  outbox: readonly Outgoing[];
  drafts: Drafts;
  /** Something to tell the person, for a moment. */
  notice?: { text: string } | undefined;
}

export const app = new Store<App>({ place: "opening", on: false, outbox: [], drafts: {} });

/** The part of the app that everyone inside has. */
export const useKnown = <Part>(part: (known: Known) => Part): Part =>
  app.use(({ known }) => {
    if (!known) throw new Error("This is only for those inside");
    return part(known);
  });

const SECOND = 1_000;
const HOUR = 60 * 60 * SECOND;

export const say = (text: string) => app.set({ notice: { text } });

const reasonOf = (error: unknown) => {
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

let isHere = () => true;

const link: Link = new Link({
  address: () => {
    const { known } = app.get();
    const since = known ? `?hall=${encodeURIComponent(known.hall)}&since=${known.rev}` : "";
    return `${API.replace(/^http/, "ws")}/valhalla/socket${since}`;
  },
  hear: hearNews,
  turned: (on) => {
    app.set({ on });
    if (!on) return;
    if (!isHere()) link.tell({ t: "away", on: true });
    deliverAll();
  },
  hungUp: (code) => {
    const { known } = app.get();
    switch (code) {
      case CLOSED.signedOut:
        return void leave("signed-out");
      case CLOSED.noGod:
        return void leave("no-god");
      case CLOSED.erased:
        void accountApi.signOut().catch(() => undefined);
        return void leave("erased");
      case CLOSED.shutOut:
        return void leave("shut-out");
      case CLOSED.startAgain:
        void forget();
        return 0;
      case CLOSED.godOnItsWay:
        if (!known) app.set({ place: "god-on-its-way" });
        return 60 * SECOND;
      case CLOSED.notNow:
        if (!known) app.set({ place: "closed" });
        return 30 * SECOND;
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
  app.set({ outbox, drafts, ...(known ? { known, place: "inside" } : {}) });
  isHere = watchPresence({
    changed: (here) => {
      link.tell({ t: "away", on: !here });
      // The app may never run again after it went to the background.
      if (!here) void writeNow();
    },
    stirred: () => link.check(),
  });
  setInterval(forgetTyping, SECOND);
  link.open();
}

/** Comes to the door again: after signing in, for another go, or as another god. */
export function comeIn() {
  if (!app.get().known) app.set({ place: "opening" });
  link.close();
  link.open();
}

/** Forgets what this phone knows of Valhalla. */
async function forget() {
  app.set({ place: "opening", known: undefined, outbox: [], drafts: {} });
  await Promise.all([forgetAll(), forgetPhotos()]);
}

function leave(place: Place) {
  link.close();
  void forget();
  void forgetPush().catch(() => undefined);
  app.set({ place });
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
  void accountApi.signOut().catch(() => undefined);
  leave("erased");
}

// What comes from the hall

function learn([known, changes]: [Known, Changes]) {
  app.set({ known });
  keep(changes);
}

function hearNews(news: News) {
  const { known } = app.get();
  if (news.t !== "welcome") {
    if (!known) return;
    learn(hear(known, news));
    if (news.t === "message") dropPhotosOf(known, news.message);
    if (news.t === "me") seeAgain(known.me.blocked.filter((id) => !news.me.blocked.includes(id)));
    return;
  }
  const { me, hall } = news;
  // Another account signed in, or another hall opened. What this phone knows is of no use there.
  const same = known?.hall === hall && known.me.id === me.id && known.me.covered === me.covered;
  if (known && !same) {
    void forget();
    if (known.hall === hall) void forgetPush().catch(() => undefined);
    link.close();
    return link.open();
  }
  learn(enter(known, news));
  app.set({ place: "inside" });
  // What was read while there was no connection.
  for (const { id, read } of news.rooms) {
    const seq = app.get().known?.rooms.get(id)?.read ?? 0;
    if (seq > read) link.tell({ t: "read", room: id, seq });
  }
  if (known) seeAgain(known.me.blocked.filter((id) => !me.blocked.includes(id)));
}

/** A photo that was taken back goes from this phone too. */
function dropPhotosOf(known: Known, message: Message) {
  if (!message.gone) return;
  const before = known.messages.get(message.room)?.find(({ seq }) => seq === message.seq);
  if (before?.photo) void forgetPhoto(before.photo.id);
}

function forgetTyping() {
  const { known } = app.get();
  if (!known?.typing.size) return;
  const typing = stillTyping(known.typing, Date.now());
  const count = (all: Known["typing"]) => [...all.values()].reduce((n, those) => n + those.size, 0);
  if (count(typing) !== count(known.typing)) app.set({ known: { ...known, typing } });
}

/** Gets what people wrote while they were blocked. */
function seeAgain(people: number[]) {
  for (const person of people)
    void roomsWithBlocked(person)
      .then((rooms) => Promise.all(rooms.map(renew)))
      .catch(() => undefined);
}

async function renew(room: number) {
  const page = await link.ask("history", { room });
  const { known } = app.get();
  if (known) learn(withNewest(known, room, page));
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
  const oldest = oldestIn(id);
  if (oldest === undefined) return false;
  const kept = await keptBefore(id, oldest);
  if (kept.length) return addOlder(id, kept);
  const page = await link.ask("history", { room: id, before: oldest });
  const { known } = app.get();
  const room = known?.rooms.get(id);
  if (!known || !room) return false;
  const changed = { ...room, purged: page.purged };
  learn([
    { ...known, rooms: new Map(known.rooms).set(id, changed) },
    { rooms: [changed], messages: page.messages },
  ]);
  return addOlder(id, page.messages);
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

let typedAt = 0;

export function tellTyping(room: number) {
  const now = Date.now();
  if (now - typedAt < 3 * SECOND) return;
  typedAt = now;
  link.tell({ t: "typing", room });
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

// Drafts

let draftsLater: ReturnType<typeof setTimeout> | undefined;

export function keepDraft(place: string, text: string) {
  const { [place]: _, ...rest } = app.get().drafts;
  app.set({ drafts: text ? { ...rest, [place]: text } : rest });
  clearTimeout(draftsLater);
  draftsLater = setTimeout(() => void keepDrafts(app.get().drafts), SECOND / 2);
}

// The outbox

export type Words = Pick<Outgoing, "text" | "god" | "reply" | "photo">;

/** Sends something, now or as soon as there is a connection. */
export function send(to: Outgoing["to"], words: Words) {
  const outgoing: Outgoing = { ...words, id: crypto.randomUUID(), to, at: Date.now() };
  app.set({ outbox: [...app.get().outbox, outgoing] });
  void keepOutgoing(outgoing);
  typedAt = 0;
  void deliver(laneOf(to));
}

function change(id: string, how: (outgoing: Outgoing) => Outgoing) {
  const outbox = app.get().outbox.map((one) => (one.id === id ? how(one) : one));
  app.set({ outbox });
  const changed = outbox.find((one) => one.id === id);
  if (changed) void keepOutgoing(changed);
}

export function dropFromOutbox(id: string) {
  app.set({ outbox: app.get().outbox.filter((one) => one.id !== id) });
  void dropOutgoing(id);
}

export function sendAgain(outgoing: Outgoing) {
  change(outgoing.id, (one) => {
    const { error: _, photo, ...rest } = one;
    if (!photo) return rest;
    const { id, ...own } = photo;
    // The hall lets go of photos that are in no message after a day.
    const there = id !== undefined && Date.now() - outgoing.at < 20 * HOUR;
    return { ...rest, photo: there ? photo : own };
  });
  void deliver(laneOf(outgoing.to));
}

/** Messages to one place arrive in the order they were written in. Others do not wait for them. */
const laneOf = (to: Outgoing["to"]) => ("room" in to ? `room ${to.room}` : `person ${to.person}`);
const busy = new Set<string>();

function deliverAll() {
  for (const lane of new Set(app.get().outbox.map(({ to }) => laneOf(to)))) void deliver(lane);
}

async function deliver(lane: string) {
  if (busy.has(lane)) return;
  busy.add(lane);
  try {
    for (;;) {
      const { on, outbox } = app.get();
      const next = outbox.find(({ to, error }) => laneOf(to) === lane && !error);
      // It goes on when there is a connection again.
      if (!on || !next) return;
      try {
        await deliverOne(next);
      } catch (error) {
        if (!(error instanceof Lost))
          change(next.id, (one) => ({ ...one, error: reasonOf(error) }));
        else if (app.get().on) await new Promise((done) => setTimeout(done, 3 * SECOND));
      }
    }
  } finally {
    busy.delete(lane);
  }
}

async function deliverOne({ id, to, text, god, reply, photo }: Outgoing) {
  let sent = photo?.id;
  if (photo && !sent) {
    sent = await upload(photo.jpeg);
    await rememberPhoto(sent, photo.jpeg);
    const known = { ...photo, id: sent };
    change(id, (one) => ({ ...one, photo: known }));
  }
  const draft: Draft = {
    id,
    ...(text === undefined ? {} : { text }),
    ...(god === undefined ? {} : { god }),
    ...(reply === undefined ? {} : { reply }),
    ...(sent === undefined ? {} : { photo: sent }),
  };
  const { message, room } = await link.ask(
    "send",
    "room" in to ? { room: to.room, draft } : { to: to.person, draft },
  );
  const { known } = app.get();
  if (!known) return;
  if (room) hearNews({ t: "room", room });
  hearNews({ t: "message", rev: known.rev, message });
  dropFromOutbox(id);
}

/** What waits to be sent in a room, or to someone there is no room with so far. */
export const waitingIn = (outbox: readonly Outgoing[], room: Room, me: number) =>
  outbox.filter(({ to }) => ("room" in to ? to.room === room.id : to.person === otherIn(room, me)));

let shownUnread = 0;

/** The number on the icon of the app. */
app.watch(() => {
  const { known } = app.get();
  const unread = known ? unreadInAll(known) : 0;
  if (unread === shownUnread) return;
  shownUnread = unread;
  document.title = unread ? `(${unread}) Valhalla` : "Valhalla";
  void navigator.setAppBadge?.(unread).catch(() => undefined);
});
