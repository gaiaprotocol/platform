import { describe, expect, it } from "vitest";
import {
  bare,
  enter,
  hear,
  isHeldBack,
  type Known,
  merge,
  messageAt,
  placeOf,
  stillTyping,
  unreadIn,
  unreadInAll,
  withOlder,
  withPage,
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
    const erased = person(2, { erased: true, erasedAt: 5_000 });
    const [known, changes] = enter(
      before,
      welcome({ people: [erased], rooms: [room(1, { last: 2 })] }),
    );
    expect(JSON.stringify([...known.messages.values()])).not.toContain("Message 1");
    expect(changes.erased).toEqual([{ id: 2, at: 5_000 }]);
    // Once is enough.
    expect(enter(known, welcome({ people: [erased] }))[1].erased).toEqual([]);
  });

  it("leaves what someone wrote after they had taken back everything", () => {
    const before = inside({ rooms: [room(1, { last: 3 })], messages: messages(1, 1, 3) });
    const [known] = enter(
      before,
      welcome({ people: [person(2, { erasedAt: 2_000 })], rooms: [room(1, { last: 3 })] }),
    );
    expect(known.messages.get(1)?.map(({ text, gone }) => text ?? gone)).toEqual([
      "unsent",
      "unsent",
      "Message 3",
    ]);
  });

  it("begins anew where only the owner of the phone is known", () => {
    const before = inside({ rooms: [room(1, { last: 1 })], messages: [message(1, 1)] });
    const nothing = bare(before);
    expect(nothing).toMatchObject({ hall: "a", rev: 0, me: { id: ME } });
    expect([nothing.people.size, nothing.rooms.size, nothing.messages.size]).toEqual([0, 0, 0]);
    expect(enter(nothing, welcome())[1].anew).toBe(true);
    expect(enter(undefined, welcome())[1].anew).toBe(true);
    expect(enter(before, welcome())[1].anew).toBeUndefined();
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
    const gone = person(2, { erased: true, erasedAt: 9_000, inside: false });
    const [next, changes] = hear(known, { t: "person", rev: 7, person: gone });
    expect(seqsIn(next, 1)).toEqual([1, 2]);
    expect(next.messages.get(1)?.every(({ text, gone: is }) => !text && is === "unsent")).toBe(
      true,
    );
    expect(changes.erased).toEqual([{ id: 2, at: 9_000 }]);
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
    expect(hear(known, { t: "message", rev: 5, message: message(9, 1) })[0]).toBe(known);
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

  it("come in pages from the hall, which also says what it has deleted", () => {
    const [next, changes] = withPage(known, 1, { messages: messages(1, 4, 6), purged: 3 });
    expect(seqsIn(next, 1)).toEqual([4, 5, 6, 7, 8, 9]);
    expect(next.rooms.get(1)?.purged).toBe(3);
    expect(changes).toMatchObject({ rooms: [{ id: 1, purged: 3 }], messages: messages(1, 4, 6) });
    expect(withPage(known, 5, { messages: messages(5, 1, 3), purged: 0 })[0]).toBe(known);
  });

  it("can be some that are there, with their words this time", () => {
    const blank = message(1, 8, { gone: "blocked" });
    const [blocked] = hear(known, { t: "message", rev: 2, message: blank });
    expect(isHeldBack(blank, { ...me, blocked: [2] })).toBe(false);
    expect(isHeldBack(blank, me)).toBe(true);
    const [next] = withPage(blocked, 1, { messages: messages(1, 6, 8), purged: 0 });
    expect(seqsIn(next, 1)).toEqual([7, 8, 9]);
    expect(messageAt(next.messages.get(1), 8)?.text).toBe("Message 8");
  });
});

it("calls a chat with someone the same before and after it has a room", () => {
  const nobody = inside();
  expect(placeOf({ person: 2 }, nobody)).toBe("person 2");
  const known = inside({ rooms: [room(4, { kind: "direct" }), room(5)] });
  expect(placeOf({ person: 2 }, known)).toBe("person 2");
  expect(placeOf({ room: 4 }, known)).toBe("person 2");
  expect(placeOf({ room: 5 }, known)).toBe("room 5");
  expect(placeOf({ room: 9 }, known)).toBe("room 9");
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
