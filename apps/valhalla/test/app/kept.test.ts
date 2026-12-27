import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Changes, enter } from "../../src/lib/known.ts";
import type { Outgoing } from "../../src/lib/outgoing.ts";
import { ME, me, message, messages, person, room, welcome } from "./hall.ts";

const forgetPhoto = vi.hoisted(() => vi.fn());
vi.mock("../../src/lib/photo.ts", () => ({ forgetPhoto }));

/** The app is closed and opened again. The database stays. */
async function open() {
  vi.resetModules();
  return await import("../../src/lib/kept.ts");
}

async function write(...changes: Changes[]) {
  const kept = await open();
  for (const change of changes) kept.keep(known, change);
  await kept.writeNow();
}

const [known, all] = enter(
  undefined,
  welcome({
    rev: 7,
    rooms: [room(1, { last: 120 }), room(2, { last: 2 })],
    messages: [...messages(1, 71, 120), ...messages(2, 1, 2)],
  }),
);

/** Someone else, who signs in on the same phone. */
const [other, theirs] = enter(
  undefined,
  welcome({
    mark: "other",
    me: { ...me, id: 5 },
    rooms: [room(1, { last: 1 })],
    messages: [message(1, 1, { text: "For five" })],
  }),
);
const outgoing = (id: string, at: number): Outgoing => ({ id, at, to: { room: 1 }, text: id });

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  forgetPhoto.mockReset();
});

describe("what a phone keeps", () => {
  it("is there when the app is opened again", async () => {
    await write(all);
    const recalled = await (await open()).recall();
    expect(recalled.known).toMatchObject({ hall: "a", rev: 7, mark: "seat", me: known.me });
    expect(recalled.known?.rooms).toEqual(known.rooms);
    expect(recalled.known?.people).toEqual(known.people);
    expect(recalled.known?.messages).toEqual(known.messages);
  });

  it("is nothing for someone new", async () => {
    expect(await (await open()).recall()).toEqual({ outbox: [], drafts: {} });
  });

  it("begins with the newest messages, and has older ones when asked", async () => {
    await write(all, { messages: messages(1, 1, 70) });
    const kept = await open();
    const { known: again } = await kept.recall();
    expect(again?.messages.get(1)).toHaveLength(50);
    const older = await kept.keptBefore(known, 1, 71);
    expect([older[0]?.seq, older.at(-1)?.seq]).toEqual([21, 70]);
    expect((await kept.keptBefore(known, 1, 21)).map(({ seq }) => seq)).toHaveLength(20);
  });

  it("never pretends that there is nothing in a gap", async () => {
    await write(all, { messages: [...messages(1, 1, 40), ...messages(1, 60, 70)] });
    const older = await (await open()).keptBefore(known, 1, 71);
    expect(older.map(({ seq }) => seq)).toEqual(messages(1, 60, 70).map(({ seq }) => seq));
  });

  it("goes when a room is left", async () => {
    await write(all, { leftRooms: [2] });
    const kept = await open();
    expect([...((await kept.recall()).known?.rooms.keys() ?? [])]).toEqual([1]);
    expect(await kept.searchKept(known, ({ room: id }) => id === 2, 10)).toEqual([]);
  });

  it("goes after a place that is out of date", async () => {
    await write(all, { forget: [{ room: 1, after: 80 }], messages: messages(1, 118, 120) });
    const found = await (await open()).searchKept(known, ({ room: id }) => id === 1, 100);
    expect(found.map(({ seq }) => seq).toSorted((a, b) => a - b)).toEqual([
      ...messages(1, 71, 80).map(({ seq }) => seq),
      118,
      119,
      120,
    ]);
  });

  it("has none of the words of someone who took them back", async () => {
    await write(all, {
      messages: [message(1, 121, { from: ME })],
      erased: [{ id: 2, at: 200_000 }],
    });
    const kept = await open();
    const words = await kept.searchKept(known, ({ text }) => text !== undefined, 200);
    expect(words.map(({ from }) => from)).toEqual([ME]);
    expect(await kept.searchKept(known, ({ gone }) => gone === "unsent", 200)).toHaveLength(52);
  });

  it("has the words of someone who took theirs back once, and came again", async () => {
    await write(all, { erased: [{ id: 2, at: 119_000 }] });
    const words = await (await open()).searchKept(known, ({ text }) => text !== undefined, 200);
    expect(words.map(({ seq }) => seq)).toEqual([120]);
  });

  it("is all gone after signing out", async () => {
    await write(all);
    const kept = await open();
    await kept.keepDrafts(known, { "room 1": "Not finished" });
    await kept.keepOutgoing(known, outgoing("a", 1));
    // Something is about to be written when it happens.
    kept.keep(known, { messages: [message(1, 121)] });
    await kept.forgetAll(known);
    await kept.writeNow();
    expect(await (await open()).recall()).toEqual({ outbox: [], drafts: {} });
    expect(await kept.searchKept(known, () => true, 10)).toEqual([]);
  });
});

describe("a phone that someone else signs in on", () => {
  const words = async (of: typeof known) =>
    (await (await open()).searchKept(of, ({ text }) => text !== undefined, 200)).map(
      ({ text }) => text,
    );

  it("has only what is theirs", async () => {
    await write(all);
    const kept = await open();
    await kept.keepDrafts(known, { "room 1": "Not finished" });
    await kept.keepOutgoing(known, outgoing("a", 1));
    kept.keep(other, theirs);
    await kept.writeNow();
    expect(await words(other)).toEqual(["For five"]);
    const recalled = await (await open()).recall();
    expect(recalled).toMatchObject({
      known: { mark: "other", me: { id: 5 } },
      outbox: [],
      drafts: {},
    });
    expect([...(recalled.known?.rooms.keys() ?? [])]).toEqual([1]);
  });

  it("shows nothing of it in a window of the one before", async () => {
    await write(all);
    const kept = await open();
    kept.keep(other, theirs);
    expect(await kept.keptBefore(known, 1, 2)).toEqual([]);
    expect(await words(known)).toEqual([]);
    expect(await kept.keptBefore(other, 1, 2)).toHaveLength(1);
  });

  it("takes nothing more from a window of the one before", async () => {
    await write(theirs, { kept: { hall: "a", me: { ...me, id: 5 } } });
    const kept = await open();
    kept.keep(known, { messages: [message(1, 2, { text: "For one" })] });
    await kept.keepDrafts(known, { "room 1": "Not finished" });
    await kept.keepOutgoing(known, outgoing("a", 1));
    // That window is about to forget what it had, and that is gone already.
    await kept.forgetHall(known);
    await kept.forgetAll(known);
    expect(await words(other)).toEqual(["For five"]);
    expect(await (await open()).recall()).toMatchObject({ outbox: [], drafts: {} });
  });
});

describe("a phone that has to begin anew", () => {
  it("keeps what someone was about to send", async () => {
    await write(all);
    const kept = await open();
    await kept.keepDrafts(known, { "room 1": "Not finished" });
    await kept.keepOutgoing(known, outgoing("a", 1));
    await kept.forgetHall(known);
    const recalled = await (await open()).recall();
    expect(recalled).toMatchObject({
      known: { hall: "a", rev: 0, me: { id: ME } },
      outbox: [{ id: "a" }],
      drafts: { "room 1": "Not finished" },
    });
    expect(recalled.known?.rooms.size).toBe(0);
    expect(await kept.searchKept(known, () => true, 10)).toEqual([]);
    // What the hall says next takes its place.
    await write(all);
    const again = await (await open()).recall();
    expect(again).toMatchObject({ known: { rev: 7 }, outbox: [{ id: "a" }] });
    expect(again.known?.rooms.size).toBe(2);
  });
});

describe("photos", () => {
  const photo = (id: string) => ({ photo: { id, width: 1, height: 1 } });

  it("go with their messages", async () => {
    await write(
      all,
      {
        messages: [
          message(1, 121, photo("kept")),
          message(1, 122, photo("taken back")),
          message(1, 123, { ...photo("erased"), from: 3 }),
          message(2, 3, photo("in a room that is left")),
        ],
      },
      { messages: [{ ...message(1, 122), text: undefined, gone: "unsent" } as never] },
      { erased: [{ id: 3, at: 200_000 }] },
      { leftRooms: [2] },
    );
    expect(forgetPhoto.mock.calls.flat().sort()).toEqual([
      "erased",
      "in a room that is left",
      "taken back",
    ]);
  });

  it("stay when their messages come again", async () => {
    const those = [message(1, 121, photo("a")), message(1, 122, photo("b"))];
    await write(all, { messages: those });
    await write({ forget: [{ room: 1, after: 80 }], messages: those.slice(1) });
    expect(forgetPhoto.mock.calls.flat()).toEqual(["a"]);
  });
});

describe("searching", () => {
  it("goes through all messages, or those of one room", async () => {
    await write(all);
    const kept = await open();
    const hit = ({ text }: { text?: string }) => text === "Message 2" || text === "Message 100";
    expect((await kept.searchKept(known, hit, 10)).map(({ seq }) => seq)).toEqual([100, 2]);
    expect((await kept.searchKept(known, hit, 10, 2)).map(({ seq }) => seq)).toEqual([2]);
    expect(await kept.searchKept(known, () => true, 5)).toHaveLength(5);
  });

  it("does not find what was taken back a moment ago", async () => {
    await write(all);
    const kept = await open();
    const hit = ({ text }: { text?: string }) => text === "Message 100";
    expect(await kept.searchKept(known, hit, 5)).toHaveLength(1);
    const { text: _, ...rest } = message(1, 100);
    kept.keep(known, { messages: [{ ...rest, gone: "unsent" }] });
    expect(await kept.searchKept(known, hit, 5)).toEqual([]);
  });
});

describe("what waits to be sent", () => {
  it("is there when the app is opened again, in the order it was written", async () => {
    await write(all);
    const kept = await open();
    await kept.keepOutgoing(known, outgoing("b", 2));
    await kept.keepOutgoing(known, outgoing("a", 1));
    await kept.keepOutgoing(known, { ...outgoing("c", 3), error: "No" });
    await kept.dropOutgoing(known, "b");
    await kept.keepDrafts(known, { "room 1": "Not finished", "person 2": "Hel" });
    await kept.keepDrafts(known, { "person 2": "" });
    const { outbox, drafts } = await (await open()).recall();
    expect(outbox.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(drafts).toEqual({ "room 1": "Not finished" });
  });

  it("belongs to someone from the first moment", async () => {
    const kept = await open();
    // What the hall said is not written down so far.
    kept.keep(known, all);
    await kept.keepOutgoing(known, outgoing("a", 1));
    expect(await (await open()).recall()).toMatchObject({
      known: { rev: 7 },
      outbox: [{ id: "a" }],
    });
  });
});

describe("a database that has a bad moment", () => {
  const warned = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

  /** Takes the database away for as long as it takes to try. Something can happen meanwhile. */
  async function without(work: () => Promise<unknown>, meanwhile: () => void) {
    const { open: really } = indexedDB;
    const warn = warned();
    const opened = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => {
      meanwhile();
      throw new DOMException("The connection was lost", "UnknownError");
    });
    opened.mockImplementationOnce(() => {
      throw new DOMException("The connection was lost", "UnknownError");
    });
    opened.mockImplementation(really.bind(indexedDB));
    await work();
    warn.mockRestore();
  }

  it("gets what it missed before anything that came later", async () => {
    await write(all);
    const kept = await open();
    kept.keep(known, { messages: [message(1, 121)], kept: { rev: 8 } });
    const { text: _, ...rest } = message(1, 121);
    await without(kept.writeNow, () =>
      kept.keep(known, { messages: [{ ...rest, gone: "unsent" }], kept: { rev: 9 } }),
    );
    // Neither is there, because the first one is missing.
    expect((await (await open()).recall()).known?.rev).toBe(7);
    await kept.writeNow();
    expect((await (await open()).recall()).known?.rev).toBe(9);
    expect(await kept.searchKept(known, ({ seq }) => seq === 121, 5)).toMatchObject([
      { gone: "unsent" },
    ]);
  });

  it("does not bring back what was forgotten meanwhile", async () => {
    const kept = await open();
    kept.keep(known, all);
    let forgotten: Promise<void> | undefined;
    await without(kept.writeNow, () => (forgotten = kept.forgetAll(known)));
    await forgotten;
    await kept.writeNow();
    expect(await (await open()).recall()).toEqual({ outbox: [], drafts: {} });
  });

  it("does not keep the app waiting", async () => {
    const warn = warned();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubGlobal("indexedDB", { open: () => new EventTarget() });
    const recalled = (await open()).recall();
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await recalled).toEqual({ outbox: [], drafts: {} });
    vi.useRealTimers();
    warn.mockRestore();
  });
});

describe("a phone without a database", () => {
  it("goes without, and says no words of anyone", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("indexedDB", {
      open: () => {
        throw new DOMException("Message 71 could not be read", "SecurityError");
      },
    });
    await write(all, { people: [person(4)] });
    const kept = await open();
    expect(await kept.recall()).toEqual({ outbox: [], drafts: {} });
    expect(await kept.searchKept(known, () => true, 5)).toEqual([]);
    expect(warned.mock.calls.join()).toContain("SecurityError");
    expect(warned.mock.calls.join()).not.toContain("Message 71");
    warned.mockRestore();
  });
});
