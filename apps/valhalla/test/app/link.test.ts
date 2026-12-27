import { CLOSED } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ends, Link, Lost, Refusal } from "../../src/lib/link.ts";
import { welcome } from "./hall.ts";
import { FakeSocket } from "./socket.ts";

let link: Link;
const hear = vi.fn<Ends["hear"]>();
const turned = vi.fn<Ends["turned"]>();
const hungUp = vi.fn<Ends["hungUp"]>();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.all = [];
  hungUp.mockReturnValue(undefined);
  link = new Link({ address: () => `wss://hall/${FakeSocket.all.length}`, hear, turned, hungUp });
});
afterEach(() => {
  link.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

/** Connects, and comes in. */
function comeIn() {
  link.open();
  FakeSocket.last.say(welcome());
  return FakeSocket.last;
}
describe("asking the hall", () => {
  it("gets the answer to each question", async () => {
    const socket = comeIn();
    const both = Promise.allSettled([
      link.ask("rename", { room: 1, title: "A" }),
      link.ask("leave", { room: 1 }),
    ]);
    const [first, second] = socket.asked();
    socket.say({ t: "answer", n: second?.n ?? 0, ok: false, error: "You cannot leave." });
    socket.say({ t: "answer", n: first?.n ?? 0, ok: true, value: null });
    const [renamed, left] = await both;
    expect(renamed).toEqual({ status: "fulfilled", value: null });
    expect(left).toMatchObject({ reason: new Refusal("You cannot leave.") });
  });

  it("hears how long to wait when it came too soon", async () => {
    const socket = comeIn();
    const answer = link.ask("leave", { room: 1 }).catch((error: unknown) => error);
    socket.say({ t: "answer", n: 1, ok: false, error: "Not so fast.", wait: 1_500 });
    expect(await answer).toEqual(new Refusal("Not so fast.", 1_500));
    expect(await answer).toMatchObject({ wait: 1_500 });
  });

  it("asks nothing later once nobody wants the connection", async () => {
    // Someone else may be signed in by then.
    const answer = link.ask("leave", { room: 1 }).catch((error: unknown) => error);
    link.close();
    expect(await answer).toBeInstanceOf(Lost);
    expect(comeIn().asked()).toEqual([]);
  });

  it("waits a moment for a connection", async () => {
    const answer = link.ask("leave", { room: 1 });
    const socket = comeIn();
    expect(socket.asked()).toEqual([{ t: "leave", n: 1, room: 1 }]);
    socket.say({ t: "answer", n: 1, ok: true, value: null });
    expect(await answer).toBeNull();
  });

  it("does not wait for ever", async () => {
    const answer = link.ask("leave", { room: 1 }).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(await answer).toBeInstanceOf(Lost);
    // What was given up is not done later behind the person's back.
    expect(comeIn().asked()).toEqual([]);
  });

  it("says so when the connection breaks before the answer", async () => {
    const socket = comeIn();
    const answer = link.ask("leave", { room: 1 }).catch((error: unknown) => error);
    socket.hangUp();
    expect(await answer).toBeInstanceOf(Lost);
  });
});

describe("a connection", () => {
  it("comes back by itself, and takes its time when that fails", async () => {
    comeIn().hangUp();
    expect(turned.mock.calls).toEqual([[true], [false]]);
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeSocket.all).toHaveLength(2);
    const waits: number[] = [];
    for (let i = 0; i < 10; i++) {
      const { length } = FakeSocket.all;
      FakeSocket.last.hangUp();
      const since = Date.now();
      while (FakeSocket.all.length === length) await vi.advanceTimersByTimeAsync(100);
      expect(FakeSocket.all).toHaveLength(length + 1);
      waits.push(Date.now() - since);
    }
    expect(waits[0]).toBeLessThan(2_000);
    expect(waits.at(-1)).toBeGreaterThan(14_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(30_100);
  });

  it("is given up when nobody says welcome", async () => {
    link.open();
    const socket = FakeSocket.last;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(socket.isClosed).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("is given up when nothing comes back", async () => {
    const socket = comeIn();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(socket.sent).toEqual(["ping"]);
    socket.say("pong");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(socket.sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(socket.isClosed).toBe(true);
    expect(turned).toHaveBeenLastCalledWith(false);
  });

  it("is looked at when someone comes back to the app", async () => {
    const socket = comeIn();
    link.check();
    // Something came over it just now.
    expect(socket.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(12_000);
    link.check();
    expect(socket.sent).toEqual(["ping"]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(socket.isClosed).toBe(true);
  });

  it("is looked at when something got lost, however fresh it is", async () => {
    link.test();
    expect(FakeSocket.all).toEqual([]);
    const socket = comeIn();
    link.test();
    expect(socket.sent).toEqual(["ping"]);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(socket.isClosed).toBe(true);
  });

  it("is tried at once when someone comes back to the app", async () => {
    comeIn().hangUp();
    for (let i = 0; i < 6; i++) {
      await vi.advanceTimersByTimeAsync(30_000);
      FakeSocket.last.hangUp();
    }
    const before = FakeSocket.all.length;
    link.check();
    expect(FakeSocket.all).toHaveLength(before + 1);
  });

  it("does not take its time any more once the network is back", async () => {
    comeIn().hangUp();
    for (let i = 0; i < 8; i++) {
      const { length } = FakeSocket.all;
      while (FakeSocket.all.length === length) await vi.advanceTimersByTimeAsync(100);
      if (i < 7) FakeSocket.last.hangUp();
    }
    // It is trying already, and that one still fails.
    const { length } = FakeSocket.all;
    link.check();
    expect(FakeSocket.all).toHaveLength(length);
    FakeSocket.last.hangUp();
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeSocket.all).toHaveLength(length + 1);
  });

  it("ends when it is not wanted", async () => {
    const socket = comeIn();
    link.close();
    expect(socket.isClosed).toBe(true);
    link.check();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("is not listened to after another took its place", () => {
    const old = comeIn();
    old.hangUp();
    vi.advanceTimersByTime(500);
    const { length } = hear.mock.calls;
    old.say({ t: "came", who: 2 });
    old.hangUp();
    expect(hear.mock.calls).toHaveLength(length);
    expect(FakeSocket.all).toHaveLength(2);
  });
});

describe("being turned away", () => {
  it("waits as long as it is told, also when someone uses the app", async () => {
    hungUp.mockReturnValue(10_000);
    comeIn().hangUp(CLOSED.tooFast);
    expect(hungUp).toHaveBeenCalledWith(CLOSED.tooFast);
    await vi.advanceTimersByTimeAsync(9_000);
    link.check();
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("waits for the person when there is no time to wait for", async () => {
    comeIn().hangUp(CLOSED.tooMany);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(FakeSocket.all).toHaveLength(1);
    link.check();
    expect(FakeSocket.all).toHaveLength(2);
  });
});
