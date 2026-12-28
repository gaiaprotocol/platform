import "fake-indexeddb/auto";
import {
  type Answers,
  type Asks,
  CLOSED,
  type Me,
  type Message,
  type Welcome,
} from "@gaiaprotocol/valhalla";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ME, me, message, messages, room, welcome } from "./hall.ts";
import { FakeSocket } from "./socket.ts";

/** A phone with a browser on it. It stays while the app is closed and opened again. */
let phone: {
  cookies: Record<string, string>;
  visible: boolean;
  /** The number on the icon of the app. */
  badge: number | undefined;
  /** What the app asked our API for. */
  called: string[];
  events: EventTarget;
};

/** Lets everything happen that does not wait for a clock, such as the database. */
async function settled() {
  for (let i = 0; i < 80; i++) await new Promise((done) => setImmediate(done));
}
async function after(ms: number) {
  await settled();
  await vi.advanceTimersByTimeAsync(ms);
  await settled();
}

/** The app is opened. Nothing of it was there before but what is on the phone. */
async function open() {
  vi.resetModules();
  FakeSocket.all = [];
  phone.events = new EventTarget();
  const valhalla = await import("../../src/lib/valhalla.ts");
  const outbox = await import("../../src/lib/outbox.ts");
  await valhalla.start();
  await settled();
  const now = () => valhalla.app.get();
  return {
    ...valhalla,
    ...outbox,
    now,
    words: (id = 1) =>
      now()
        .known?.messages.get(id)
        ?.map(({ text, gone }) => text ?? gone),
  };
}
const touch = () => phone.events.dispatchEvent(new Event("pointerdown"));

type Asked = { [T in keyof Asks]: { t: T; n: number } & Asks[T] }[keyof Asks];
const asked = () => FakeSocket.last.asked<Asked>();
/** The hall says yes to the last thing it was asked for. */
function yes<T extends keyof Asks>(value: Answers[T]) {
  FakeSocket.last.say({ t: "answer", n: asked().at(-1)?.n ?? 0, ok: true, value });
}

const other: Me = { ...me, id: 5 };
const direct = (id: number, more: object = {}) =>
  room(id, { kind: "direct", title: null, ...more });

/** Someone was here before, and has a chat. */
async function comeBack(news: Partial<Welcome> = {}) {
  const before = await open();
  FakeSocket.last.say(
    welcome({ rev: 7, rooms: [room(1, { last: 3 })], messages: messages(1, 1, 3), ...news }),
  );
  await after(200);
  return before;
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  phone = {
    cookies: { gaia_seat: "seat" },
    visible: true,
    badge: undefined,
    called: [],
    events: new EventTarget(),
  };
  const listen = (...on: Parameters<EventTarget["addEventListener"]>) =>
    phone.events.addEventListener(...on);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("addEventListener", listen);
  vi.stubGlobal("document", {
    get cookie() {
      return Object.entries(phone.cookies)
        .map((pair) => pair.join("="))
        .join("; ");
    },
    get visibilityState() {
      return phone.visible ? "visible" : "hidden";
    },
    addEventListener: listen,
  });
  vi.stubGlobal("navigator", {
    userAgent: "",
    setAppBadge: async (number: number) => void (phone.badge = number),
  });
  vi.stubGlobal("fetch", async (address: string, { method = "GET" }: RequestInit = {}) => {
    const { pathname } = new URL(address);
    phone.called.push(`${method} ${pathname}`);
    if (pathname === "/auth/sign-out") delete phone.cookies.gaia_seat;
    return Response.json({});
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("opening the app", () => {
  it("shows what this phone knows before there is a connection", async () => {
    await comeBack();
    const { now, words } = await open();
    expect(now()).toMatchObject({ place: "inside", on: false });
    expect(words()).toEqual(["Message 1", "Message 2", "Message 3"]);
    expect(FakeSocket.last.address).toContain("?hall=a&since=7");
    FakeSocket.last.say(welcome({ rev: 7, rooms: [room(1, { last: 3 })] }));
    expect(now()).toMatchObject({ place: "inside", on: true });
    expect(words()).toHaveLength(3);
  });

  it("shows nothing of someone when another one has signed in since", async () => {
    const { keepDraft } = await comeBack();
    keepDraft("room 1", "Not finished");
    await after(1_000);
    // On another page of ours.
    phone.cookies.gaia_seat = "other";
    const { now, words } = await open();
    // It stays like this for as long as there is no connection.
    await after(5_000);
    expect(now().place).toBe("opening");
    expect(phone.badge).toBe(0);

    FakeSocket.last.say(welcome({ rev: 9, mark: "other", me: other, rooms: [room(1)] }));
    // That was only what is new to the one before.
    expect(now()).toMatchObject({ place: "opening", known: undefined, drafts: {} });
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.last.address).not.toContain("since");
    const theirs = { rooms: [room(1, { last: 1 })], messages: [message(1, 1, { text: "Mine" })] };
    FakeSocket.last.say(welcome({ rev: 9, mark: "other", me: other, ...theirs }));
    expect(now().place).toBe("inside");
    await after(200);
    expect(words()).toEqual(["Mine"]);

    const again = await open();
    expect(again.now()).toMatchObject({ place: "inside", drafts: {}, known: { me: { id: 5 } } });
    expect(again.words()).toEqual(["Mine"]);
  });

  it("goes on with everything when the same one has signed in again", async () => {
    const { keepDraft } = await comeBack();
    keepDraft("room 1", "Not finished");
    await after(1_000);
    phone.cookies.gaia_seat = "again";
    const { now, words } = await open();
    expect(now().place).toBe("opening");
    FakeSocket.last.say(welcome({ rev: 7, mark: "again", rooms: [room(1, { last: 3 })] }));
    expect(FakeSocket.all).toHaveLength(1);
    expect(now()).toMatchObject({ place: "inside", drafts: { "room 1": "Not finished" } });
    expect(words()).toHaveLength(3);
    await after(200);
    expect((await open()).now().place).toBe("inside");
  });

  it("shows nothing to someone who has signed out on another page of ours", async () => {
    await comeBack();
    delete phone.cookies.gaia_seat;
    const { now } = await open();
    expect(now().place).toBe("opening");
    FakeSocket.last.hangUp(CLOSED.signedOut);
    expect(now()).toMatchObject({ place: "signed-out", known: undefined });
    await settled();
    phone.cookies.gaia_seat = "seat";
    expect((await open()).now().known).toBeUndefined();
  });
});

describe("while the app is open", () => {
  it("notices when someone signs in on another page of ours", async () => {
    const { now } = await comeBack();
    touch();
    expect(now().place).toBe("inside");
    expect(FakeSocket.all).toHaveLength(1);
    phone.cookies.gaia_seat = "other";
    touch();
    expect(now().place).toBe("opening");
    expect(FakeSocket.all).toHaveLength(2);
    // Once is enough.
    touch();
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("lets go of what others wrote once an account is covered", async () => {
    const { now, words, keepDraft } = await comeBack();
    keepDraft("room 1", "Not finished");
    phone.cookies.gaia_seat = "seat-covered";
    touch();
    const covered = { mark: "seat-covered", me: { ...me, covered: true } };
    FakeSocket.last.say(welcome({ rev: 8, ...covered, rooms: [room(1, { last: 3 })] }));
    expect(now()).toMatchObject({ place: "opening", drafts: { "room 1": "Not finished" } });
    expect(now().known?.messages.size).toBe(0);
    expect(FakeSocket.last.address).toContain("since=0");
    const lines = message(1, 3, { covered: { lines: 2 } });
    const { text: _, ...bare } = lines;
    FakeSocket.last.say(
      welcome({ rev: 8, ...covered, rooms: [room(1, { last: 3 })], messages: [bare] }),
    );
    expect(now().place).toBe("inside");
    expect(words()).toEqual([undefined]);
    await after(1_000);
    const kept = await import("../../src/lib/kept.ts");
    const { known } = now();
    if (!known) throw new Error("Nobody is there");
    expect(await kept.searchKept(known, ({ text }) => text !== undefined, 10)).toEqual([]);
    expect(await kept.searchKept(known, () => true, 10)).toHaveLength(1);
  });

  it("asks again before it believes that someone is signed out", async () => {
    const { now } = await comeBack();
    // Signing in anew ends the sign-in before it, and the hall can be faster than the browser.
    phone.cookies.gaia_seat = "again";
    FakeSocket.last.hangUp(CLOSED.signedOut);
    expect(now()).toMatchObject({ place: "opening", known: { rev: 7 } });
    await after(2_000);
    FakeSocket.last.say(welcome({ rev: 7, mark: "again", rooms: [room(1, { last: 3 })] }));
    expect(now().place).toBe("inside");
  });

  it("leaves the door alone until someone signs in", async () => {
    const { now } = await comeBack();
    FakeSocket.last.hangUp(CLOSED.signedOut);
    await after(2_000);
    FakeSocket.last.hangUp(CLOSED.signedOut);
    expect(now().place).toBe("signed-out");
    touch();
    await after(60_000);
    expect(FakeSocket.all).toHaveLength(2);
    phone.cookies.gaia_seat = "again";
    touch();
    expect(now().place).toBe("opening");
    expect(FakeSocket.all).toHaveLength(3);
  });

  it("signs out, and leaves nothing behind", async () => {
    const { now, signOut } = await comeBack({ rooms: [room(1, { last: 3 })] });
    expect(phone.badge).toBe(3);
    await signOut();
    expect(now()).toMatchObject({ place: "signed-out", known: undefined });
    expect(phone.badge).toBe(0);
    touch();
    expect(now().place).toBe("signed-out");
    await settled();
    expect((await open()).now()).toMatchObject({ known: undefined, outbox: [], drafts: {} });
  });

  it("says that everything is taken back until someone signs in", async () => {
    const { now, takeAllBack } = await comeBack();
    await takeAllBack();
    await settled();
    touch();
    expect(now().place).toBe("erased");
    expect(phone.called).toEqual(["GET /me", "DELETE /valhalla/me", "POST /auth/sign-out"]);
  });

  it("begins anew when the hall has lost some of what it said", async () => {
    const { now } = await comeBack();
    FakeSocket.last.hangUp(CLOSED.startAgain);
    await after(0);
    expect(now()).toMatchObject({ place: "opening", known: { rev: 0 } });
    expect(FakeSocket.last.address).toContain("since=0");
  });

  it("stays open for reading when someone did too much in a day", async () => {
    const { now, comeIn } = await comeBack();
    FakeSocket.last.hangUp(CLOSED.usedUp);
    expect(now()).toMatchObject({ place: "inside", on: false });
    expect(now().notice?.text).toContain("a lot for one day");
    await after(30 * 60_000);
    touch();
    expect(FakeSocket.all).toHaveLength(1);
    await after(30 * 60_000);
    expect(FakeSocket.all).toHaveLength(2);
    comeIn();
    expect(FakeSocket.all).toHaveLength(3);
  });

  it("says so at the door, too", async () => {
    const { now } = await open();
    FakeSocket.last.hangUp(CLOSED.usedUp);
    expect(now().place).toBe("used-up");
  });

  it("keeps the sign-in alive, once a day at most", async () => {
    await comeBack();
    expect(phone.called).toEqual(["GET /me"]);
    touch();
    await after(1_000);
    expect(phone.called).toHaveLength(1);
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
    touch();
    await settled();
    expect(phone.called).toEqual(["GET /me", "GET /me"]);
  });
});

describe("sending", () => {
  const sent = (seq: number, id: string, more: Partial<Message> = {}) =>
    message(1, seq, { from: ME, id, text: "Mine", ...more });

  it("goes in order, and each message stays until the hall has it", async () => {
    const { now, send } = await comeBack();
    send({ room: 1 }, { text: "First" });
    send({ room: 1 }, { text: "Second" });
    const [first, second] = now().outbox;
    expect(asked()).toMatchObject([{ t: "send", room: 1, draft: { id: first?.id } }]);
    yes<"send">({ message: sent(4, first?.id ?? "") });
    await settled();
    expect(now().outbox).toEqual([second]);
    expect(asked()).toMatchObject([{}, { t: "send", draft: { id: second?.id } }]);
    yes<"send">({ message: sent(5, second?.id ?? "") });
    await settled();
    expect(now().outbox).toEqual([]);
    expect(now().known?.rooms.get(1)?.last).toBe(5);
  });

  it("waits for a connection, also when the app is closed meanwhile", async () => {
    const before = await comeBack();
    FakeSocket.last.hangUp();
    before.send({ room: 1 }, { text: "Later" });
    await settled();
    const { now } = await open();
    expect(now().outbox).toMatchObject([{ text: "Later" }]);
    FakeSocket.last.say(welcome({ rev: 7, rooms: [room(1, { last: 3 })] }));
    expect(asked()).toMatchObject([{ t: "send", draft: { text: "Later" } }]);
  });

  it("takes its time when the hall says that it was too fast", async () => {
    const { now, send } = await comeBack();
    send({ room: 1 }, { text: "Quick" });
    const [{ n } = { n: 0 }] = asked();
    FakeSocket.last.say({ t: "answer", n, ok: false, error: "Not so fast.", wait: 1_500 });
    await after(1_400);
    expect(asked()).toHaveLength(1);
    await after(200);
    expect(asked()).toHaveLength(2);
    expect(now().outbox).toMatchObject([{ text: "Quick" }]);
    expect(now().outbox[0]?.error).toBeUndefined();
  });

  it("says why the hall did not take something, and goes on with the rest", async () => {
    const { now, send, editAgain, keepDraft } = await comeBack();
    send({ room: 1 }, { text: "Too long" });
    send({ room: 1 }, { text: "Fine" });
    const [{ n } = { n: 0 }] = asked();
    FakeSocket.last.say({ t: "answer", n, ok: false, error: "That is too long." });
    await settled();
    expect(now().outbox).toMatchObject([{ error: "That is too long." }, { text: "Fine" }]);
    expect(asked()).toHaveLength(2);
    // Its words go back to where they came from, before what was begun since.
    keepDraft("room 1", "And more");
    const [refused] = now().outbox;
    if (refused) editAgain(refused);
    expect(now().drafts).toEqual({ "room 1": "Too long\nAnd more" });
    expect(now().outbox).toMatchObject([{ text: "Fine" }]);
  });

  it("is given up when a message breaks the connection each time", async () => {
    const { now, send } = await comeBack();
    const { hangUp } = FakeSocket.prototype;
    send({ room: 1 }, { text: "Bad luck" });
    for (let i = 0; i < 3; i++) {
      expect(asked()).toHaveLength(1);
      hangUp.call(FakeSocket.last);
      await after(1_000);
      FakeSocket.last.say(welcome({ rev: 7, rooms: [room(1, { last: 3 })] }));
      await after(5_000);
    }
    expect(FakeSocket.all).toHaveLength(4);
    expect(asked()).toEqual([]);
    expect(now().outbox).toMatchObject([{ error: "It did not get through." }]);
  });

  it("is over when the hall had it although the answer got lost", async () => {
    const { now, send } = await comeBack();
    send({ room: 1 }, { text: "Mine" });
    const id = now().outbox[0]?.id ?? "";
    FakeSocket.last.hangUp();
    await after(1_000);
    FakeSocket.last.say(
      welcome({ rev: 8, rooms: [room(1, { last: 4 })], messages: [sent(4, id)] }),
    );
    await after(6_000);
    expect(now().outbox).toEqual([]);
    expect(asked().filter(({ t }) => t === "send")).toEqual([]);
  });

  it("makes a chat of the first message to someone", async () => {
    const { now, send } = await comeBack();
    send({ person: 2 }, { text: "Hello" });
    const [{ id } = { id: "" }] = now().outbox;
    expect(asked()).toMatchObject([{ t: "send", to: 2, draft: { id, text: "Hello" } }]);
    const chat = direct(4, { last: 1, waiting: true });
    yes<"send">({ message: message(4, 1, { from: ME, id }), room: chat });
    await settled();
    expect(now().outbox).toEqual([]);
    expect(now().known?.rooms.get(4)).toMatchObject({ kind: "direct", waiting: true });
    // Whatever was written to them before that goes to the same place.
    send({ room: 4 }, { text: "Again" });
    send({ person: 2 }, { text: "And again" });
    expect(asked()).toHaveLength(2);
  });

  it("ends where someone is not in a chat any more, and says so", async () => {
    const { now, send } = await comeBack();
    FakeSocket.last.hangUp();
    send({ room: 1 }, { text: "Too late" });
    await after(1_000);
    FakeSocket.last.say(welcome({ rev: 8, rooms: [] }));
    expect(now().outbox).toEqual([]);
    expect(now().notice?.text).toContain("not sent");
  });

  it("sends nothing of someone in the name of who came after them", async () => {
    const { now, send } = await comeBack();
    FakeSocket.last.hangUp();
    send({ room: 1 }, { text: "From one" });
    phone.cookies.gaia_seat = "other";
    touch();
    const theirs = { mark: "other", me: other, rooms: [room(1, { last: 3 })] };
    FakeSocket.last.say(welcome({ rev: 8, ...theirs }));
    FakeSocket.last.say(welcome({ rev: 8, ...theirs }));
    await after(60_000);
    expect(now()).toMatchObject({ place: "inside", outbox: [] });
    expect(FakeSocket.all.flatMap((socket) => socket.asked())).toEqual([]);
  });
});

describe("drafts", () => {
  it("are there again, whatever closes the app", async () => {
    const { keepDraft } = await comeBack();
    keepDraft("room 1", "Not fin");
    keepDraft("room 1", "Not finished");
    phone.visible = false;
    phone.events.dispatchEvent(new Event("visibilitychange"));
    await settled();
    phone.visible = true;
    expect((await open()).now().drafts).toEqual({ "room 1": "Not finished" });
  });

  it("are gone once they are sent", async () => {
    const { keepDraft } = await comeBack();
    keepDraft("room 1", "Hello");
    await after(1_000);
    keepDraft("room 1", "");
    await after(1_000);
    expect((await open()).now().drafts).toEqual({});
  });
});

describe("older messages", () => {
  const history = () => asked().filter(({ t }) => t === "history");

  it("come from this phone first, and are not asked for once the hall has deleted them", async () => {
    const before = await comeBack({
      rooms: [room(1, { last: 130, purged: 20 })],
      messages: messages(1, 81, 130),
    });
    const older = before.loadOlder(1);
    await settled();
    expect(history()).toMatchObject([{ room: 1, before: 81 }]);
    yes<"history">({ messages: messages(1, 21, 80), purged: 20 });
    expect(await older).toBe(true);
    await after(200);

    const { now, loadOlder } = await open();
    FakeSocket.last.say(welcome({ rev: 7, rooms: [room(1, { last: 130, purged: 60 })] }));
    const oldest = () => now().known?.messages.get(1)?.[0]?.seq;
    const all = [oldest()];
    while (await Promise.race([loadOlder(1), after(9_000)])) all.push(oldest());
    // This phone may have them for longer than the hall.
    expect(all).toEqual([81, 31, 21]);
    expect(history()).toEqual([]);
  });

  it("have their words again once someone is not blocked any more", async () => {
    const blocked = { ...me, blocked: [2] };
    const blank = (seq: number): Message => ({ room: 1, seq, from: 2, at: seq, gone: "blocked" });
    const { words } = await comeBack({
      me: blocked,
      rooms: [room(1, { last: 3 })],
      messages: [blank(1), message(1, 2, { from: ME }), blank(3)],
    });
    expect(history()).toEqual([]);
    FakeSocket.last.say({ t: "me", me });
    expect(history()).toMatchObject([{ room: 1, before: 4 }]);
    yes<"history">({ messages: messages(1, 1, 3), purged: 0 });
    await settled();
    expect(words()).toEqual(["Message 1", "Message 2", "Message 3"]);
    expect(history()).toHaveLength(1);
  });
});

it("knows whether someone sits in front of it", async () => {
  const { now } = await comeBack();
  expect(now().here).toBe(true);
  await after(5 * 60_000);
  expect(now().here).toBe(false);
  // Nothing answers here, so it has been connecting again and again. The next try gets through.
  const tries = FakeSocket.all.length;
  while (FakeSocket.all.length === tries) await after(1_000);
  FakeSocket.last.say(welcome({ rev: 7, rooms: [room(1, { last: 3 })] }));
  expect(asked()).toEqual([{ t: "away", on: true }]);
  touch();
  expect(now().here).toBe(true);
  expect(asked()).toEqual([
    { t: "away", on: true },
    { t: "away", on: false },
  ]);
});
