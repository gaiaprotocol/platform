import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Changes, enter } from "../../src/lib/known.ts";
import type { Outgoing } from "../../src/lib/outgoing.ts";
import { ME, message, messages, person, room, welcome } from "./hall.ts";

/** The app is closed and opened again. The database stays. */
async function open() {
  vi.resetModules();
  return await import("../../src/lib/kept.ts");
}

async function write(...changes: Changes[]) {
  const kept = await open();
  for (const change of changes) kept.keep(change);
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

beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));

describe("what a phone keeps", () => {
  it("is there when the app is opened again", async () => {
    await write(all);
    const recalled = await (await open()).recall();
    expect(recalled.known).toMatchObject({ hall: "a", rev: 7, me: known.me });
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
    const older = await kept.keptBefore(1, 71);
    expect([older[0]?.seq, older.at(-1)?.seq]).toEqual([21, 70]);
    expect((await kept.keptBefore(1, 21)).map(({ seq }) => seq)).toHaveLength(20);
  });

  it("never pretends that there is nothing in a gap", async () => {
    await write(all, { messages: [...messages(1, 1, 40), ...messages(1, 60, 70)] });
    const older = await (await open()).keptBefore(1, 71);
    expect(older.map(({ seq }) => seq)).toEqual(messages(1, 60, 70).map(({ seq }) => seq));
  });

  it("goes when a room is left", async () => {
    await write(all, { leftRooms: [2] });
    const kept = await open();
    expect([...((await kept.recall()).known?.rooms.keys() ?? [])]).toEqual([1]);
    expect(await kept.searchKept(({ room: id }) => id === 2, 10)).toEqual([]);
  });

  it("goes after a place that is out of date", async () => {
    await write(all, { forget: [{ room: 1, after: 80 }], messages: messages(1, 118, 120) });
    const found = await (await open()).searchKept(({ room: id }) => id === 1, 100);
    expect(found.map(({ seq }) => seq).toSorted((a, b) => a - b)).toEqual([
      ...messages(1, 71, 80).map(({ seq }) => seq),
      118,
      119,
      120,
    ]);
  });

  it("has none of the words of someone who took them back", async () => {
    await write(all, { messages: [message(1, 121, { from: ME })], erased: [2] });
    const kept = await open();
    const words = await kept.searchKept(({ text }) => text !== undefined, 200);
    expect(words.map(({ from }) => from)).toEqual([ME]);
    expect(await kept.searchKept(({ gone }) => gone === "unsent", 200)).toHaveLength(52);
  });

  it("is all gone after signing out", async () => {
    await write(all);
    const kept = await open();
    await kept.keepDrafts({ "room 1": "Not finished" });
    await kept.keepOutgoing({ id: "a", to: { room: 1 }, at: 1, text: "Waiting" });
    // Something is about to be written when it happens.
    kept.keep({ messages: [message(1, 121)] });
    await kept.forgetAll();
    await kept.writeNow();
    expect(await (await open()).recall()).toEqual({ outbox: [], drafts: {} });
    expect(await kept.searchKept(() => true, 10)).toEqual([]);
  });
});

describe("searching", () => {
  it("goes through all messages, or those of one room", async () => {
    await write(all);
    const kept = await open();
    const hit = ({ text }: { text?: string }) => text === "Message 2" || text === "Message 100";
    expect((await kept.searchKept(hit, 10)).map(({ seq }) => seq)).toEqual([100, 2]);
    expect((await kept.searchKept(hit, 10, 2)).map(({ seq }) => seq)).toEqual([2]);
    expect(await kept.searchKept(() => true, 5)).toHaveLength(5);
  });

  it("knows where the words of someone are missing", async () => {
    await write(all, { messages: [message(2, 2, { from: 3, gone: "blocked" })] });
    expect(await (await open()).roomsWithBlocked(3)).toEqual([2]);
    expect(await (await open()).roomsWithBlocked(2)).toEqual([]);
  });
});

describe("what waits to be sent", () => {
  it("is there when the app is opened again, in the order it was written", async () => {
    const outgoing = (id: string, at: number): Outgoing => ({ id, at, to: { room: 1 }, text: id });
    const kept = await open();
    await kept.keepOutgoing(outgoing("b", 2));
    await kept.keepOutgoing(outgoing("a", 1));
    await kept.keepOutgoing({ ...outgoing("c", 3), error: "No" });
    await kept.dropOutgoing("b");
    await kept.keepDrafts({ "room 1": "Not finished" });
    const { outbox, drafts } = await (await open()).recall();
    expect(outbox.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(drafts).toEqual({ "room 1": "Not finished" });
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
    expect(await kept.searchKept(() => true, 5)).toEqual([]);
    expect(warned.mock.calls.join()).toContain("SecurityError");
    expect(warned.mock.calls.join()).not.toContain("Message 71");
    warned.mockRestore();
  });
});
