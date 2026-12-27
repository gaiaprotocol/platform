import { LIMITS, type Message, type Person, type Room } from "@gaiaprotocol/valhalla";
import {
  AT_START,
  bare,
  type Changes,
  emptied,
  isErased,
  isSame,
  type Known,
  type Owner,
} from "./known.ts";
import type { Outgoing } from "./outgoing.ts";
import { forgetPhoto } from "./photo.ts";

/*
 * What this phone keeps in its own database: everything it knows, so that the app opens at once
 * and without a connection, and what waits to be sent. It is a copy. When it is lost, the hall
 * sends it again, up to 90 days back.
 *
 * It belongs to one person at a time. The app can be open in two windows, and someone else may
 * have come in in the other one, so whoever reads or writes says for whom.
 */

const NAME = "valhalla";
/** What came from the hall. The rest is what someone here wrote. */
const FROM_THE_HALL = ["people", "rooms", "messages"] as const;
const STORES = ["kept", ...FROM_THE_HALL, "outbox", "drafts"] as const;
type Stores = (name: (typeof STORES)[number]) => IDBObjectStore;

/** Browsers have had days on which their databases did not answer. The app opens without it then. */
const TOO_LONG = 2_500;
const MINUTE = 60_000;

const settled = <Value>(request: IDBRequest<Value>) =>
  new Promise<Value>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (work: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    work.oncomplete = () => resolve();
    work.onabort = () => reject(work.error);
  });

let notBefore = 0;

async function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore("kept");
    db.createObjectStore("people", { keyPath: "id" });
    db.createObjectStore("rooms", { keyPath: "id" });
    db.createObjectStore("messages", { keyPath: ["room", "seq"] }).createIndex("from", "from");
    db.createObjectStore("outbox", { keyPath: "id" });
    db.createObjectStore("drafts");
  };
  const opened = settled(request);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), TOO_LONG);
  });
  const db = await Promise.race([opened, late]);
  clearTimeout(timer);
  if (!db) {
    notBefore = Date.now() + MINUTE;
    void opened.then((old) => old.close()).catch(() => undefined);
    throw new DOMException("It took too long", "TimeoutError");
  }
  // A newer version of the app, in another window, may want to change what is in there.
  db.onversionchange = () => db.close();
  return db;
}

let database: Promise<IDBDatabase> | undefined;

/** Does something with the database, or goes without it: a browser may not let us have one. */
async function attempt<Value>(
  mode: IDBTransactionMode,
  work: (store: Stores) => Promise<Value>,
): Promise<Value | undefined> {
  for (const last of [false, true]) {
    if (Date.now() < notBefore) return undefined;
    try {
      const db = await (database ??= openDatabase());
      const transaction = db.transaction(STORES, mode);
      const done = finished(transaction);
      const [value] = await Promise.all([work((name) => transaction.objectStore(name)), done]);
      return value;
    } catch (error) {
      // Safari takes the database away from apps in the background. Opening it again helps.
      void database?.then((db) => db.close()).catch(() => undefined);
      database = undefined;
      if (last || Date.now() < notBefore)
        console.warn(`The database of this phone does not work: ${nameOf(error)}`);
    }
  }
  return undefined;
}

/** Never what an error says, because that could quote what people wrote. */
const nameOf = (error: unknown) =>
  error instanceof Error || error instanceof DOMException ? error.name : "unknown";

const inRoom = (room: number, from = 0, to = Infinity) =>
  IDBKeyRange.bound([room, from], [room, to]);

/** Whom everything in the database belongs to. */
async function ownerIn(store: Stores): Promise<Owner | undefined> {
  const [hall, me] = await Promise.all([
    settled<string | undefined>(store("kept").get("hall")),
    settled<Known["me"] | undefined>(store("kept").get("me")),
  ]);
  return hall && me ? { hall, me } : undefined;
}

async function isOf(of: Owner, store: Stores): Promise<boolean> {
  const owner = await ownerIn(store);
  return owner !== undefined && isSame(owner, of);
}

/** Words that someone has not finished, by the place they are for. */
export type Drafts = Readonly<Record<string, string>>;

export interface Recalled {
  known?: Known;
  outbox: Outgoing[];
  drafts: Drafts;
}

/** What the phone knew when the app was closed. */
export async function recall(): Promise<Recalled> {
  const found = await attempt("readonly", async (store) => {
    const [owner, rev, mark, people, rooms, outbox, places, drafts] = await Promise.all([
      ownerIn(store),
      settled<number | undefined>(store("kept").get("rev")),
      settled<string | undefined>(store("kept").get("mark")),
      settled<Person[]>(store("people").getAll()),
      settled<Room[]>(store("rooms").getAll()),
      settled<Outgoing[]>(store("outbox").getAll()),
      settled<IDBValidKey[]>(store("drafts").getAllKeys()),
      settled<string[]>(store("drafts").getAll()),
    ]);
    const newest = await Promise.all(
      rooms.map(async ({ id, last }): Promise<[number, readonly Message[]]> => {
        const range = inRoom(id, last - AT_START + 1);
        const messages = await settled<Message[]>(store("messages").getAll(range));
        return [id, unbroken(messages, last)];
      }),
    );
    return { owner, rev, mark, people, rooms, outbox, places, drafts, newest };
  });
  if (!found?.owner) return { outbox: [], drafts: {} };
  const { owner, rev = 0, mark = "", people, rooms, outbox, places, drafts, newest } = found;
  return {
    outbox: outbox.sort((a, b) => a.at - b.at),
    drafts: Object.fromEntries(places.map((place, i) => [String(place), drafts[i] ?? ""])),
    known: {
      ...bare(owner),
      rev,
      mark,
      people: new Map(people.map((person) => [person.id, person])),
      rooms: new Map(rooms.map((room) => [room.id, room])),
      messages: new Map(newest),
    },
  };
}

/** The messages up to a place, as far back as none is missing. */
export function unbroken(messages: readonly Message[], last: number): readonly Message[] {
  let from = messages.length;
  while (from > 0 && messages[from - 1]?.seq === last - (messages.length - from)) from--;
  return messages.slice(from);
}

/** The messages right before a place in a room, oldest first, as far as this phone has them. */
export async function keptBefore(
  of: Owner,
  room: number,
  seq: number,
): Promise<readonly Message[]> {
  // Some of it may be out of date, and only the queue knows so far.
  await writeNow();
  const range = inRoom(room, seq - LIMITS.page, seq - 1);
  const found = await attempt("readonly", async (store) =>
    (await isOf(of, store)) ? settled<Message[]>(store("messages").getAll(range)) : [],
  );
  return unbroken(found ?? [], seq - 1);
}

/** Goes through all messages on this phone, newest room first, until there are enough hits. */
export async function searchKept(
  of: Owner,
  hit: (message: Message) => boolean,
  most: number,
  room?: number,
): Promise<Message[]> {
  await writeNow();
  const found = await attempt("readonly", async (store) => {
    const hits: Message[] = [];
    if (!(await isOf(of, store))) return hits;
    const range = room === undefined ? null : inRoom(room);
    const request = store("messages").openCursor(range, "prev");
    for (
      let cursor = await settled(request);
      cursor && hits.length < most;
      cursor = await next(cursor)
    ) {
      const message = cursor.value as Message;
      if (hit(message)) hits.push(message);
    }
    return hits.sort((a, b) => b.at - a.at);
  });
  return found ?? [];
}

function next(cursor: IDBCursorWithValue): Promise<IDBCursorWithValue | null> {
  const request = cursor.request as IDBRequest<IDBCursorWithValue | null>;
  const moved = settled(request);
  cursor.continue();
  return moved;
}

/** Whatever writes does so one after the other, also when something has to be tried again. */
let line: Promise<unknown> = Promise.resolve();
function inLine<Value>(work: () => Promise<Value>): Promise<Value> {
  const done = line.then(work);
  line = done.catch(() => undefined);
  return done;
}

let queue: { of: Owner; changes: Changes }[] = [];
let writing: ReturnType<typeof setTimeout> | undefined;
/** Goes up when what waits to be written is of no use any more. */
let dropped = 0;
/** So much waits at most. Someone whose browser has no database would run out of memory. */
const MOST_WAITING = 500;
/** Too much is missing by now. What the database has is old, but it all belongs together. */
let stuck = false;

/** Writes down what has changed, a moment later and together with what else changes until then. */
export function keep(of: Owner, changes: Changes) {
  if (stuck) return;
  queue.push({ of, changes });
  writing ??= setTimeout(() => void writeNow(), 150);
}

/** Writes at once, for when the app may be closed any moment. */
export function writeNow(): Promise<void> {
  clearTimeout(writing);
  writing = undefined;
  return inLine(writeQueue);
}

async function writeQueue() {
  const all = queue;
  if (!all.length) return;
  queue = [];
  const then = dropped;
  // One transaction, so that the rev never says more than what is there.
  const photos = await attempt("readwrite", async (store) => {
    const gone = new Set<string>();
    let owner = await ownerIn(store);
    for (const { of, changes } of all) {
      const isTheirs = owner !== undefined && isSame(owner, of);
      if (changes.anew) await clear(store, isTheirs ? FROM_THE_HALL : STORES);
      else if (!isTheirs) continue;
      await write(changes, store, gone);
      owner = of;
    }
    return gone;
  });
  for (const photo of photos ?? []) void forgetPhoto(photo);
  if (photos || then !== dropped) return;
  // It goes along with what changes next, and before it.
  queue = [...all, ...queue];
  if (queue.length <= MOST_WAITING) return;
  stuck = true;
  queue = [];
}

/** What waits is not written any more, and what comes from now on is. */
function dropQueue() {
  clearTimeout(writing);
  writing = undefined;
  queue = [];
  dropped++;
  stuck = false;
}

async function clear(store: Stores, names: readonly (typeof STORES)[number][]) {
  await Promise.all(names.map((name) => settled(store(name).clear())));
}

/** Adds the photos of which no message is left to `gone`. */
async function write(changes: Changes, store: Stores, gone: Set<string>) {
  const messages = store("messages");
  const take = ({ photo }: Message) => photo && gone.add(photo.id);
  const drop = async (range: IDBKeyRange) => {
    for (const old of await settled<Message[]>(messages.getAll(range))) take(old);
    messages.delete(range);
  };

  for (const { room, after } of changes.forget ?? []) await drop(inRoom(room, after + 1));
  for (const room of changes.leftRooms ?? []) {
    store("rooms").delete(room);
    await drop(inRoom(room));
  }
  for (const person of changes.people ?? []) store("people").put(person);
  for (const room of changes.rooms ?? []) store("rooms").put(room);
  for (const message of changes.messages ?? []) {
    if (message.gone) {
      const place = [message.room, message.seq];
      const old = await settled<Message | undefined>(messages.get(place));
      if (old) take(old);
    }
    messages.put(message);
    if (message.photo) gone.delete(message.photo.id);
  }
  for (const erasure of changes.erased ?? [])
    for (const old of await settled<Message[]>(messages.index("from").getAll(erasure.id)))
      if (isErased(old, erasure)) {
        take(old);
        messages.put(emptied(old));
      }
  for (const [key, value] of Object.entries(changes.kept ?? {})) store("kept").put(value, key);
}

/** Changes what this phone keeps for someone, unless it is someone else's by now. */
async function change(of: Owner | undefined, work: (store: Stores) => unknown) {
  await inLine(() =>
    attempt("readwrite", async (store) => {
      if (!of || (await isOf(of, store))) await work(store);
    }),
  );
}

/** The same, for what was written here. Whose it is may only wait to be written so far. */
async function changeOwn(of: Owner, work: (store: Stores) => unknown) {
  await writeNow();
  await change(of, work);
}

export const keepOutgoing = (of: Owner, outgoing: Outgoing) =>
  changeOwn(of, (store) => store("outbox").put(outgoing));
export const dropOutgoing = (of: Owner, id: string) =>
  changeOwn(of, (store) => store("outbox").delete(id));
export const keepDrafts = (of: Owner, drafts: Drafts) =>
  changeOwn(of, (store) => {
    for (const [place, text] of Object.entries(drafts))
      if (text) store("drafts").put(text, place);
      else store("drafts").delete(place);
  });

/**
 * Nothing that came from the hall stays on this phone. What someone was about to send does. Without
 * a name it is for whoever this phone has something of.
 */
export function forgetHall(of?: Owner) {
  dropQueue();
  return change(of, async (store) => {
    await clear(store, FROM_THE_HALL);
    store("kept").put(0, "rev");
  });
}

/** Nothing of someone stays on this phone, or of anyone. */
export function forgetAll(of?: Owner) {
  dropQueue();
  return change(of, (store) => clear(store, STORES));
}
