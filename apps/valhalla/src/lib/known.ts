import {
  LIMITS,
  type Me,
  type Message,
  type News,
  type Page,
  type Person,
  type Room,
  type Stats,
  type Welcome,
} from "@gaiaprotocol/valhalla";
import type { Outgoing } from "./outgoing.ts";

/** What this phone knows of Valhalla. Nothing in it is ever changed, only replaced. */
export interface Known {
  readonly hall: string;
  readonly rev: number;
  /** Which sign-in it is for. See MARK in packages/valhalla. */
  readonly mark: string;
  readonly me: Me;
  readonly people: ReadonlyMap<number, Person>;
  readonly rooms: ReadonlyMap<number, Room>;
  /** The newest messages of each room, oldest first, with none missing in between. */
  readonly messages: ReadonlyMap<number, readonly Message[]>;
  readonly here: ReadonlySet<number>;
  /** Until when people count as typing, by room and person. */
  readonly typing: ReadonlyMap<number, ReadonlyMap<number, number>>;
  readonly stats?: Stats | undefined;
}

/** Whom something on this phone belongs to. */
export type Owner = Pick<Known, "hall" | "me">;

/** People have a number of their own in each hall. */
export const isSame = (a: Owner, b: Owner) => a.hall === b.hall && a.me.id === b.me.id;

/** Knows whose phone this is, and nothing else. */
export const bare = ({ hall, me }: Owner): Known => ({
  hall,
  rev: 0,
  mark: "",
  me,
  people: new Map(),
  rooms: new Map(),
  messages: new Map(),
  here: new Set(),
  typing: new Map(),
});

/** Someone took back everything that they had written until then. */
interface Erasure {
  id: number;
  at: number;
}

/** What the database has to do to know the same, in this order. */
export interface Changes {
  /** Nothing that is there is of use any more. */
  anew?: true;
  /** Messages after a place in a room are out of date. */
  forget?: readonly { room: number; after: number }[];
  leftRooms?: readonly number[];
  people?: readonly Person[];
  rooms?: readonly Room[];
  messages?: readonly Message[];
  erased?: readonly Erasure[];
  kept?: Partial<Pick<Known, "hall" | "rev" | "mark" | "me">>;
}

/** How long someone counts as typing after the last sign of it. */
const TYPING_MS = 6_000;

const withOne = <Key, Value>(map: ReadonlyMap<Key, Value>, key: Key, value: Value) =>
  new Map(map).set(key, value);

function without<Key, Value>(map: ReadonlyMap<Key, Value>, key: Key): ReadonlyMap<Key, Value> {
  if (!map.has(key)) return map;
  const rest = new Map(map);
  rest.delete(key);
  return rest;
}

/** Puts messages in their places, in place of what was there. */
export function merge(known: readonly Message[], more: readonly Message[]): readonly Message[] {
  let merged = [...known];
  for (const message of [...more].sort((a, b) => a.seq - b.seq)) {
    const first = merged[0]?.seq ?? message.seq;
    const at = message.seq - first;
    // Something is missing in between, so what is older has to be asked for again.
    if (at > merged.length) merged = [message];
    // Changes to messages from before the ones we have are of no use here.
    else if (at >= 0) merged[at] = message;
  }
  return merged;
}

/** What is left of a message that was taken back. */
export const emptied = ({ room, seq, from, at }: Message): Message => ({
  room,
  seq,
  from,
  at,
  gone: "unsent",
});

/** Whether someone took a message back together with everything else. They may write again since. */
export const isErased = (message: Message, { id, at }: Erasure) =>
  message.from === id && message.at <= at && !message.event;

/** Those who took everything back since this phone last heard of them. */
const newlyErased = (people: readonly Person[], before: Known["people"]): Erasure[] =>
  people.flatMap(({ id, erasedAt }) =>
    erasedAt === undefined || erasedAt === before.get(id)?.erasedAt ? [] : [{ id, at: erasedAt }],
  );

const scrub = (messages: Known["messages"], erased: readonly Erasure[]): Known["messages"] =>
  erased.length
    ? new Map(
        [...messages].map(([room, all]) => [
          room,
          all.map((one) => (erased.some((by) => isErased(one, by)) ? emptied(one) : one)),
        ]),
      )
    : messages;

/** Coming in. What was known before stays, except where the hall says that it has changed. */
export function enter(before: Known | undefined, news: Welcome): [Known, Changes] {
  const people = new Map(before?.people);
  for (const person of news.people) people.set(person.id, person);
  const erased = before?.rev ? newlyErased(news.people, before.people) : [];

  const rooms = new Map(news.rooms.map((room) => [room.id, withRead(before, room)]));
  const behind = new Set(news.behind);
  const messages = new Map<number, readonly Message[]>();
  for (const id of rooms.keys()) {
    const old = behind.has(id) ? [] : (before?.messages.get(id) ?? []);
    const more = news.messages.filter((message) => message.room === id);
    messages.set(id, more.length ? merge(old, more) : old);
  }

  const known: Known = {
    hall: news.hall,
    rev: news.rev,
    mark: news.mark,
    me: news.me,
    people,
    rooms,
    messages: scrub(messages, erased),
    here: new Set(news.here),
    typing: new Map(),
    stats: news.stats,
  };
  return [
    known,
    {
      ...(before?.rev ? {} : { anew: true }),
      forget: news.behind.map((id) => ({ room: id, after: rooms.get(id)?.purged ?? 0 })),
      leftRooms: [...(before?.rooms.keys() ?? [])].filter((id) => !rooms.has(id)),
      people: news.people,
      rooms: [...rooms.values()],
      messages: news.messages,
      erased,
      kept: { hall: news.hall, rev: news.rev, mark: news.mark, me: news.me },
    },
  ];
}

/** Reading only goes forward. What was read here may not have reached the hall so far. */
const withRead = (known: Known | undefined, room: Room): Room => {
  const read = known?.rooms.get(room.id)?.read ?? 0;
  return read > room.read && read <= room.last ? { ...room, read } : room;
};

/** Something happened. */
export function hear(known: Known, news: Exclude<News, Welcome>): [Known, Changes] {
  const nothing: [Known, Changes] = [known, {}];
  const changeRoom = (id: number, change: (room: Room) => Partial<Room>): [Known, Changes] => {
    const room = known.rooms.get(id);
    if (!room) return nothing;
    const changed = { ...room, ...change(room) };
    return [{ ...known, rooms: withOne(known.rooms, id, changed) }, { rooms: [changed] }];
  };

  switch (news.t) {
    case "message": {
      const { message } = news;
      const { room: id, seq, from } = message;
      // Someone who left can still hear that a message of theirs had arrived.
      if (!known.rooms.has(id)) return nothing;
      const rev = Math.max(known.rev, news.rev);
      const [{ rooms }, changes] = changeRoom(id, (room) => ({
        last: Math.max(room.last, seq),
        // Whoever writes has read what was there.
        read: from === known.me.id ? Math.max(room.read, seq) : room.read,
      }));
      const messages = withOne(known.messages, id, merge(known.messages.get(id) ?? [], [message]));
      return [
        { ...known, rev, rooms, messages, typing: notTyping(known.typing, from, id) },
        { ...changes, messages: [message], kept: { rev } },
      ];
    }
    case "room": {
      const room = withRead(known, news.room);
      return [{ ...known, rooms: withOne(known.rooms, room.id, room) }, { rooms: [room] }];
    }
    case "left-room":
      return [
        {
          ...known,
          rooms: without(known.rooms, news.room),
          messages: without(known.messages, news.room),
        },
        { leftRooms: [news.room] },
      ];
    case "person": {
      const { person } = news;
      const rev = Math.max(known.rev, news.rev);
      const erased = newlyErased([person], known.people);
      return [
        {
          ...known,
          rev,
          people: withOne(known.people, person.id, person),
          messages: scrub(known.messages, erased),
        },
        { people: [person], erased, kept: { rev } },
      ];
    }
    case "came":
      return [{ ...known, here: new Set(known.here).add(news.who) }, {}];
    case "went": {
      const here = new Set(known.here);
      here.delete(news.who);
      return [{ ...known, here, typing: notTyping(known.typing, news.who) }, {}];
    }
    case "typing": {
      // On another device of ours.
      if (news.who === known.me.id) return nothing;
      const those = new Map(known.typing.get(news.room)).set(news.who, Date.now() + TYPING_MS);
      return [{ ...known, typing: withOne(known.typing, news.room, those) }, {}];
    }
    case "seen":
      return changeRoom(news.room, (room) => ({ seen: Math.max(room.seen, news.seq) }));
    case "read":
      return changeRoom(news.room, (room) => ({ read: Math.max(room.read, news.seq) }));
    case "me":
      return [{ ...known, me: news.me }, { kept: { me: news.me } }];
    default:
      // A newer hall may say things that this app does not know.
      return nothing;
  }
}

/** Someone stopped typing, in one room or in all. */
function notTyping(typing: Known["typing"], who: number, room?: number): Known["typing"] {
  const rooms = room === undefined ? [...typing.keys()] : [room];
  return rooms.reduce((rest, id) => {
    const those = rest.get(id);
    return those?.has(who) ? withOne(rest, id, without(those, who)) : rest;
  }, typing);
}

/** Leaves out those who gave no sign of typing for a while. */
export function stillTyping(typing: Known["typing"], now: number): Known["typing"] {
  const rooms = [...typing].map(
    ([room, those]) => [room, new Map([...those].filter(([, until]) => until > now))] as const,
  );
  return new Map(rooms.filter(([, those]) => those.size));
}

/** Puts older messages before the ones that are known, if they still fit there. */
export function withOlder(known: Known, room: number, older: readonly Message[]): Known {
  const have = known.messages.get(room) ?? [];
  if (!known.rooms.has(room) || (have[0] && older.at(-1)?.seq !== have[0].seq - 1)) return known;
  return { ...known, messages: withOne(known.messages, room, [...older, ...have]) };
}

/** Lets go of all but the newest messages of a room that nobody looks at. */
export function withNewestOnly(known: Known, room: number): Known {
  const have = known.messages.get(room) ?? [];
  if (have.length <= AT_START) return known;
  return { ...known, messages: withOne(known.messages, room, have.slice(-AT_START)) };
}

/** Takes in messages that the hall was asked for: older ones, or some that were there already. */
export function withPage(known: Known, id: number, { messages, purged }: Page): [Known, Changes] {
  const room = known.rooms.get(id);
  if (!room) return [known, {}];
  const changed = { ...room, purged };
  const next = { ...known, rooms: withOne(known.rooms, id, changed) };
  const have = known.messages.get(id) ?? [];
  const isOlder = have[0] !== undefined && messages.at(-1)?.seq === have[0].seq - 1;
  return [
    isOlder
      ? withOlder(next, id, messages)
      : { ...next, messages: withOne(known.messages, id, merge(have, messages)) },
    { rooms: [changed], messages },
  ];
}

/** Someone was blocked when this came, and is not any more. The hall gives out the words now. */
export const isHeldBack = ({ gone, from }: Message, me: Me) =>
  gone === "blocked" && !me.blocked.includes(from);

/** The message at a place in a room, if it is among these. */
export const messageAt = (messages: readonly Message[] | undefined, seq: number) =>
  messages?.[seq - (messages[0]?.seq ?? 0)];

/** How many messages wait to be read. */
export const unreadIn = (room: Room): number =>
  Math.max(0, room.last - Math.max(room.read, room.first));

/** How many wait in all rooms but the muted ones. The hall counts the same way for push messages. */
export const unreadInAll = (known: Known): number =>
  [...known.rooms.values()]
    .filter(({ notify }) => notify !== "none")
    .reduce((all, room) => all + unreadIn(room), 0);

/** The other one in a conversation. */
export const otherIn = (room: Room, me: number): number | undefined =>
  room.kind === "direct" ? room.people.find((id) => id !== me) : undefined;

/**
 * A name for the place that something is written to. For two people it stays the same when their
 * first message makes a room of it.
 */
export function placeOf(to: Outgoing["to"], { rooms, me }: Pick<Known, "rooms" | "me">): string {
  if ("person" in to) return `person ${to.person}`;
  const room = rooms.get(to.room);
  const other = room && otherIn(room, me.id);
  return other === undefined ? `room ${to.room}` : `person ${other}`;
}

export const directWith = (known: Known, person: number): Room | undefined =>
  [...known.rooms.values()].find((room) => otherIn(room, known.me.id) === person);

/** How many messages of each room are at hand when the app starts. */
export const AT_START = LIMITS.page;
