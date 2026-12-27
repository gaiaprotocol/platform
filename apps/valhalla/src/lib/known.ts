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

/** What this phone knows of Valhalla. Nothing in it is ever changed, only replaced. */
export interface Known {
  readonly hall: string;
  readonly rev: number;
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

/** What the database has to do to know the same, in this order. */
export interface Changes {
  /** Messages after a place in a room are out of date. */
  forget?: readonly { room: number; after: number }[];
  leftRooms?: readonly number[];
  people?: readonly Person[];
  rooms?: readonly Room[];
  messages?: readonly Message[];
  /** People whose words have to go. */
  erased?: readonly number[];
  kept?: Partial<Pick<Known, "hall" | "rev" | "me">>;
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

/** Nothing of what someone wrote stays. */
const scrub = (message: Message, erased: ReadonlySet<number>): Message =>
  erased.has(message.from) && !message.event && message.gone !== "unsent"
    ? { room: message.room, seq: message.seq, from: message.from, at: message.at, gone: "unsent" }
    : message;

const scrubAll = (
  messages: Known["messages"],
  erased: ReadonlySet<number>,
): ReadonlyMap<number, readonly Message[]> =>
  erased.size
    ? new Map([...messages].map(([room, all]) => [room, all.map((one) => scrub(one, erased))]))
    : messages;

/** Coming in. What was known before stays, except where the hall says that it has changed. */
export function enter(before: Known | undefined, news: Welcome): [Known, Changes] {
  const people = new Map(before?.people);
  for (const person of news.people) people.set(person.id, person);
  const erased = new Set(news.people.filter((person) => person.erased).map(({ id }) => id));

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
    me: news.me,
    people,
    rooms,
    messages: scrubAll(messages, erased),
    here: new Set(news.here),
    typing: new Map(),
    stats: news.stats,
  };
  return [
    known,
    {
      forget: news.behind.map((id) => ({ room: id, after: rooms.get(id)?.purged ?? 0 })),
      leftRooms: [...(before?.rooms.keys() ?? [])].filter((id) => !rooms.has(id)),
      people: news.people,
      rooms: [...rooms.values()],
      messages: news.messages,
      erased: [...erased],
      kept: { hall: news.hall, rev: news.rev, me: news.me },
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
      const erased = person.erased ? [person.id] : [];
      return [
        {
          ...known,
          rev,
          people: withOne(known.people, person.id, person),
          messages: scrubAll(known.messages, new Set(erased)),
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

/** Puts the newest messages of a room in place of all that were known. */
export function withNewest(known: Known, id: number, page: Page): [Known, Changes] {
  const room = known.rooms.get(id);
  if (!room) return [known, {}];
  const changed = { ...room, purged: page.purged };
  return [
    {
      ...known,
      rooms: withOne(known.rooms, id, changed),
      messages: withOne(known.messages, id, page.messages),
    },
    { forget: [{ room: id, after: page.purged }], rooms: [changed], messages: page.messages },
  ];
}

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

export const directWith = (known: Known, person: number): Room | undefined =>
  [...known.rooms.values()].find((room) => otherIn(room, known.me.id) === person);

/** How many messages of each room are at hand when the app starts. */
export const AT_START = LIMITS.page;
