import { describe, expect, it } from "vitest";
import {
  enter,
  hear,
  type Known,
  merge,
  messageAt,
  stillTyping,
  unreadIn,
  unreadInAll,
  withNewest,
  withOlder,
} from "../../src/lib/known.ts";
import { ME, me, message, messages, person, room, welcome } from "./hall.ts";

const seqsIn = (known: Known, id: number) => known.messages.get(id)?.map(({ seq }) => seq);
const inside = (...news: Parameters<typeof welcome>) => enter(undefined, welcome(...news))[0];

describe("messages", () => {
  it("take their places", () => {
    const all = merge(messages(1, 5, 7), [message(1, 8), message(1, 6, { text: "Changed" })]);
    expect(all.map(({ seq }) => seq)).toEqual([5, 6, 7, 8]);
    expect(messageAt(all, 6)?.text).toBe("Changed");
    expect(messageAt(all, 4)).toBeUndefined();
    expect(messageAt(all, 9)).toBeUndefined();
    expect(messageAt(undefined, 1)).toBeUndefined();
  });

  it("have none missing in between", () => {
    // Older ones are asked for again when someone gets there.
    expect(merge(messages(1, 5, 7), [message(1, 9)]).map(({ seq }) => seq)).toEqual([9]);
    expect(merge(messages(1, 5, 7), [message(1, 2)]).map(({ seq }) => seq)).toEqual([5, 6, 7]);
  });
});

describe("coming in", () => {
  it("adds what is new to what was known", () => {
    const before = inside({
      rooms: [room(1, { last: 3 }), room(2, { last: 1 })],
      messages: [...messages(1, 1, 3), message(2, 1)],
    });
    const [known, changes] = enter(
      before,
      welcome({
        rev: 9,
        people: [person(3)],
        rooms: [room(1, { last: 4 }), room(2, { last: 1 })],
        messages: [message(1, 4)],
      }),
    );
    expect(seqsIn(known, 1)).toEqual([1, 2, 3, 4]);
    expect(seqsIn(known, 2)).toEqual([1]);
    expect([...known.people.keys()]).toEqual([ME, 2, 3]);
    expect(known.rev).toBe(9);
    expect(changes).toMatchObject({ kept: { rev: 9 }, leftRooms: [], messages: [message(1, 4)] });
  });

  it("starts a room anew where too much has happened", () => {
    const before = inside({ rooms: [room(1, { last: 3 })], messages: messages(1, 1, 3) });
    const news = { rooms: [room(1, { last: 200, purged: 2 })], behind: [1] };
    const [known, changes] = enter(before, welcome({ ...news, messages: messages(1, 151, 200) }));
    expect(seqsIn(known, 1)).toHaveLength(50);
    // What the hall has deleted since stays on the phone, but nothing after that is up to date.
    expect(changes.forget).toEqual([{ room: 1, after: 2 }]);
  });

  it("lets go of rooms that someone left on another device", () => {
    const before = inside({ rooms: [room(1), room(2)], messages: [message(2, 1)] });
    const [known, changes] = enter(before, welcome({ rooms: [room(1)] }));
    expect([...known.rooms.keys()]).toEqual([1]);
    expect(known.messages.has(2)).toBe(false);
    expect(changes.leftRooms).toEqual([2]);
  });

  it("does not forget what was read without a connection", () => {
    const before = inside({ rooms: [room(1, { last: 5, read: 5 })] });
    const read = (last: number) =>
      enter(before, welcome({ rooms: [room(1, { last, read: 2 })] }))[0].rooms.get(1)?.read;
    expect(read(6)).toBe(5);
    // A place that is not there any more says nothing.
    expect(read(4)).toBe(2);
  });

  it("takes away what someone took back meanwhile", () => {
    const before = inside({ rooms: [room(1, { last: 2 })], messages: messages(1, 1, 2) });
    const erased = { ...person(2), erased: true as const };
    const [known, changes] = enter(
      before,
      welcome({ people: [erased], rooms: [room(1, { last: 2 })] }),
    );
    expect(JSON.stringify([...known.messages.values()])).not.toContain("Message 1");
    expect(changes.erased).toEqual([2]);
  });
});

describe("news", () => {
  const known = inside({
    rooms: [room(1, { last: 2, read: 2 })],
    messages: messages(1, 1, 2),
    here: [ME, 2],
  });

  it("of a message moves the end of its room", () => {
    const [theirs] = hear(known, { t: "message", rev: 5, message: message(1, 3) });
    expect(theirs.rooms.get(1)).toMatchObject({ last: 3, read: 2 });
    expect(unreadInAll(theirs)).toBe(1);
    // Whoever writes has read what was there.
    const [mine] = hear(known, { t: "message", rev: 5, message: message(1, 3, { from: ME }) });
    expect(mine.rooms.get(1)).toMatchObject({ last: 3, read: 3 });
    expect(mine.rev).toBe(5);
  });

  it("of an old message leaves the end where it is", () => {
    const changed = message(1, 1, { reactions: [{ emoji: "🔥", count: 1, mine: false }] });
    const [next] = hear(known, { t: "message", rev: 6, message: changed });
    expect(next.rooms.get(1)?.last).toBe(2);
    expect(messageAt(next.messages.get(1), 1)?.reactions).toHaveLength(1);
  });

  it("of someone who took everything back leaves none of their words", () => {
    const gone = person(2, { erased: true, inside: false });
    const [next, changes] = hear(known, { t: "person", rev: 7, person: gone });
    expect(seqsIn(next, 1)).toEqual([1, 2]);
    expect(next.messages.get(1)?.every(({ text, gone: is }) => !text && is === "unsent")).toBe(
      true,
    );
    expect(changes.erased).toEqual([2]);
  });

  it("of someone typing ends with their message", () => {
    const [typing] = hear(known, { t: "typing", room: 1, who: 2 });
    expect(typing.typing.get(1)?.has(2)).toBe(true);
    const [said] = hear(typing, { t: "message", rev: 8, message: message(1, 3) });
    expect(said.typing.get(1)?.has(2)).toBe(false);
    expect(stillTyping(typing.typing, Date.now() + 60_000).size).toBe(0);
    // The hall tells all devices of whoever types.
    expect(hear(known, { t: "typing", room: 1, who: ME })[0]).toBe(known);
  });

  it("of a room that is not known changes nothing", () => {
    expect(hear(known, { t: "seen", room: 9, seq: 1 })[0]).toBe(known);
    expect(hear(known, { t: "from the future" } as never)[0]).toBe(known);
  });

  it("of who is here comes and goes", () => {
    const [went] = hear(known, { t: "went", who: 2 });
    expect([...went.here]).toEqual([ME]);
    expect([...hear(went, { t: "came", who: 2 })[0].here]).toEqual([ME, 2]);
  });

  it("never changes what was known before", () => {
    const before = structuredClone([...known.messages]);
    hear(known, { t: "message", rev: 5, message: message(1, 3) });
    hear(known, { t: "message", rev: 5, message: message(1, 1, { text: "Changed" }) });
    expect([...known.messages]).toEqual(before);
  });
});

describe("older messages", () => {
  const known = inside({ rooms: [room(1, { last: 9 })], messages: messages(1, 7, 9) });

  it("go before the others", () => {
    expect(seqsIn(withOlder(known, 1, messages(1, 4, 6)), 1)).toEqual([4, 5, 6, 7, 8, 9]);
  });

  it("are of no use once they do not fit any more", () => {
    expect(withOlder(known, 1, messages(1, 1, 3))).toBe(known);
    expect(withOlder(known, 5, messages(5, 1, 3))).toBe(known);
  });

  it("can take the place of all others", () => {
    const [next, changes] = withNewest(known, 1, { messages: messages(1, 60, 99), purged: 10 });
    expect(seqsIn(next, 1)?.[0]).toBe(60);
    expect(changes.forget).toEqual([{ room: 1, after: 10 }]);
  });
});

it("counts only what someone could have read", () => {
  expect(unreadIn(room(1, { last: 9, read: 4 }))).toBe(5);
  // They came to the group after its eighth message.
  expect(unreadIn(room(1, { last: 9, read: 0, first: 8 }))).toBe(1);
  expect(unreadIn(room(1, { last: 9, read: 9 }))).toBe(0);
  const known = inside({
    me,
    rooms: [room(1, { last: 2 }), room(2, { last: 5, notify: "none" }), room(3, { last: 1 })],
  });
  expect(unreadInAll(known)).toBe(3);
});
