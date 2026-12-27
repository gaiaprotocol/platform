import { LIMITS, type Message, type Person, type Room } from "@gaiaprotocol/valhalla";
import { AT_START, type Changes, type Known } from "./known.ts";
import type { Outgoing } from "./outgoing.ts";

/*
 * What this phone keeps in its own database: everything it knows, so that the app opens at once
 * and without a connection, and what waits to be sent. It is a copy. When it is lost, the hall
 * sends it again, up to 90 days back.
 */

const NAME = "valhalla";
const STORES = ["kept", "people", "rooms", "messages", "outbox"] as const;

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

function openDatabase(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore("kept");
    db.createObjectStore("people", { keyPath: "id" });
    db.createObjectStore("rooms", { keyPath: "id" });
    db.createObjectStore("messages", { keyPath: ["room", "seq"] }).createIndex("from", "from");
    db.createObjectStore("outbox", { keyPath: "id" });
  };
  return settled(request);
}

let database: Promise<IDBDatabase> | undefined;

/** Does something with the database, or goes without it: a browser may not let us have one. */
async function attempt<Value>(
  mode: IDBTransactionMode,
  work: (store: (name: (typeof STORES)[number]) => IDBObjectStore) => Promise<Value>,
): Promise<Value | undefined> {
  for (const last of [false, true]) {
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
      if (last) console.warn(`The database of this phone does not work: ${nameOf(error)}`);
    }
  }
  return undefined;
}

/** Never what an error says, because that could quote what people wrote. */
const nameOf = (error: unknown) => (error instanceof Error ? error.name : "unknown");

const inRoom = (room: number, from = 0, to = Infinity) =>
  IDBKeyRange.bound([room, from], [room, to]);

/** Words that someone has not finished, by the address of the chat they are for. */
export type Drafts = Readonly<Record<string, string>>;

export interface Recalled {
  known?: Known;
  outbox: Outgoing[];
  drafts: Drafts;
}

/** What the phone knew when the app was closed. */
export async function recall(): Promise<Recalled> {
  const found = await attempt("readonly", async (store) => {
    const [hall, rev, me, drafts, people, rooms, outbox] = await Promise.all([
      settled<string | undefined>(store("kept").get("hall")),
      settled<number | undefined>(store("kept").get("rev")),
      settled<Known["me"] | undefined>(store("kept").get("me")),
      settled<Drafts | undefined>(store("kept").get("drafts")),
      settled<Person[]>(store("people").getAll()),
      settled<Room[]>(store("rooms").getAll()),
      settled<Outgoing[]>(store("outbox").getAll()),
    ]);
    const newest = await Promise.all(
      rooms.map(async ({ id, last }): Promise<[number, readonly Message[]]> => {
        const range = inRoom(id, last - AT_START + 1);
        const messages = await settled<Message[]>(store("messages").getAll(range));
        return [id, unbroken(messages, last)];
      }),
    );
    return { hall, rev, me, drafts, people, rooms, outbox, newest };
  });
  const outbox = (found?.outbox ?? []).sort((a, b) => a.at - b.at);
  const drafts = found?.drafts ?? {};
  if (!found?.hall || !found.rev || !found.me) return { outbox, drafts };
  return {
    outbox,
    drafts,
    known: {
      hall: found.hall,
      rev: found.rev,
      me: found.me,
      people: new Map(found.people.map((person) => [person.id, person])),
      rooms: new Map(found.rooms.map((room) => [room.id, room])),
      messages: new Map(found.newest),
      here: new Set(),
      typing: new Map(),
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
export async function keptBefore(room: number, seq: number): Promise<readonly Message[]> {
  // Some of it may be out of date, and only the queue knows so far.
  await writeNow();
  const range = inRoom(room, seq - LIMITS.page, seq - 1);
  const found = await attempt("readonly", (store) =>
    settled<Message[]>(store("messages").getAll(range)),
  );
  return unbroken(found ?? [], seq - 1);
}

/** Goes through all messages on this phone, newest room first, until there are enough hits. */
export const searchKept = async (
  hit: (message: Message) => boolean,
  most: number,
  room?: number,
): Promise<Message[]> =>
  (await attempt("readonly", async (store) => {
    const hits: Message[] = [];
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
  })) ?? [];

function next(cursor: IDBCursorWithValue): Promise<IDBCursorWithValue | null> {
  const request = cursor.request as IDBRequest<IDBCursorWithValue | null>;
  const moved = settled(request);
  cursor.continue();
  return moved;
}

/** The rooms where messages of someone stand empty, because they were blocked at the time. */
export const roomsWithBlocked = async (person: number): Promise<number[]> =>
  (await attempt("readonly", async (store) => {
    const theirs = await settled<Message[]>(store("messages").index("from").getAll(person));
    const empty = theirs.filter(({ gone }) => gone === "blocked");
    return [...new Set(empty.map((message) => message.room))];
  })) ?? [];

let queue: Changes[] = [];
let writing: ReturnType<typeof setTimeout> | undefined;
/** Something could not be written. What the database has is old, but it all belongs together. */
let stuck = false;

/** Writes down what has changed, a moment later and together with what else changes until then. */
export function keep(changes: Changes) {
  if (stuck) return;
  queue.push(changes);
  writing ??= setTimeout(() => void writeNow(), 150);
}

/** Writes at once, for when the app may be closed any moment. */
export async function writeNow() {
  clearTimeout(writing);
  writing = undefined;
  const all = queue;
  queue = [];
  if (!all.length) return;
  // One transaction, so that the rev never says more than what is there.
  const written = await attempt("readwrite", async (store) => {
    for (const changes of all) await write(changes, store);
    return true;
  });
  if (!written) stuck = true;
}

async function write(changes: Changes, store: (name: (typeof STORES)[number]) => IDBObjectStore) {
  const messages = store("messages");
  for (const { room, after } of changes.forget ?? []) messages.delete(inRoom(room, after + 1));
  for (const room of changes.leftRooms ?? []) {
    store("rooms").delete(room);
    messages.delete(inRoom(room));
  }
  for (const person of changes.people ?? []) store("people").put(person);
  for (const room of changes.rooms ?? []) store("rooms").put(room);
  for (const message of changes.messages ?? []) messages.put(message);
  for (const person of changes.erased ?? []) {
    for (const old of await settled<Message[]>(messages.index("from").getAll(person)))
      if (!old.event)
        messages.put({ room: old.room, seq: old.seq, from: old.from, at: old.at, gone: "unsent" });
  }
  for (const [key, value] of Object.entries(changes.kept ?? {})) store("kept").put(value, key);
}

export const keepOutgoing = (outgoing: Outgoing) =>
  attempt("readwrite", async (store) => void store("outbox").put(outgoing));
export const dropOutgoing = (id: string) =>
  attempt("readwrite", async (store) => void store("outbox").delete(id));
export const keepDrafts = (drafts: Drafts) =>
  attempt("readwrite", async (store) => void store("kept").put(drafts, "drafts"));

/** Nothing of Valhalla stays on this phone. */
export async function forgetAll() {
  clearTimeout(writing);
  writing = undefined;
  queue = [];
  stuck = false;
  await attempt("readwrite", async (store) => {
    for (const name of STORES) store(name).clear();
  });
}
