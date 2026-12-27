import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { HALL, KEEP_DAYS, LIMITS, type Message } from "@gaiaprotocol/valhalla";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fallAsleep, hall, Phone } from "./phone.ts";

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const textOf = ({ message }: { message: Message }) => message.text;

describe("a message", () => {
  it("goes to everyone in the hall", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const id = crypto.randomUUID();
    const draft = { id, text: " Hello, gods \n" };
    const { message } = await ana.ask("send", { room: HALL, draft });
    const at = expect.any(Number);
    expect(message).toEqual({ room: HALL, seq: 1, from: ana.id, at, text: "Hello, gods", id });
    const heard = await ben.hear("message");
    const { id: _, ...withoutId } = message;
    expect(heard.message).toEqual(withoutId);
    expect(await ana.rest()).toEqual([]);
  });

  it("goes to the sender's other devices too", async () => {
    const phone = await Phone.open();
    const laptop = await Phone.open(phone.who);
    await phone.say(HALL, "From my phone");
    expect(textOf(await laptop.hear("message"))).toBe("From my phone");
  });

  it("is there once, however often the app sends it", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const draft = { id: crypto.randomUUID(), text: "Only once" };
    const first = await ana.ask("send", { room: HALL, draft });
    const again = await ana.ask("send", { room: HALL, draft });
    expect(again.message).toEqual(first.message);
    await ben.hear("message");
    expect(await ben.rest()).toEqual([]);
    expect((await ben.ask("history", { room: HALL })).messages).toHaveLength(1);
  });

  it("can answer another one, and show a god", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { message } = await ana.say(HALL, "Who is the strongest?");
    const draft = { id: crypto.randomUUID(), god: 46, reply: message.seq };
    await ben.ask("send", { room: HALL, draft });
    expect((await ana.hear("message")).message).toMatchObject({ god: 46, reply: message.seq });
  });

  it("forgets what it answers when that is gone", async () => {
    const ana = await Phone.open();
    const { message } = await ana.say(HALL, "Never mind");
    await ana.ask("unsend", { room: HALL, seq: message.seq });
    expect((await ana.say(HALL, "Hm?", { reply: message.seq })).message).not.toHaveProperty(
      "reply",
    );
    expect((await ana.say(HALL, "Hm?", { reply: 999 })).message).not.toHaveProperty("reply");
  });

  it("needs something in it, and has a longest length", async () => {
    const ana = await Phone.open();
    await expect(ana.say(HALL, " \n\u202E ")).rejects.toThrow("nothing in this message");
    await expect(ana.say(HALL, "a".repeat(LIMITS.text + 1))).rejects.toThrow("at most 2,000");
    // People count an emoji as one character, however many a computer needs for it.
    expect((await ana.say(HALL, "🔥".repeat(LIMITS.text))).message.seq).toBe(1);
  });

  it("loses characters that turn text around, and long gaps", async () => {
    const ana = await Phone.open();
    const { message } = await ana.say(HALL, "one\u202Etwo\r\n\r\n\r\n\r\n\r\nthree\u0007");
    expect(message.text).toBe("onetwo\n\n\nthree");
  });

  it("cannot be sent too fast", async () => {
    const ana = await Phone.open();
    const all = Array.from({ length: 12 }, (_, i) => ana.say(HALL, `Number ${i}`));
    const results = await Promise.allSettled(all);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(10);
    expect((await ana.ask("history", { room: HALL })).messages).toHaveLength(10);
    // The app hears how long to wait, so that it can send the same again.
    const refused = results.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
    for (const { wait } of refused) {
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(1_500);
    }
  });

  it("can be taken back by its sender alone, for everyone", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "Oops")).message;
    await ben.hear("message");
    await ben.ask("react", { room: HALL, seq, emoji: "😮" });
    await expect(ben.ask("unsend", { room: HALL, seq })).rejects.toThrow("not your message");
    await ana.ask("unsend", { room: HALL, seq });
    const { message } = await ben.hear("message", (news) => news.message.gone !== undefined);
    expect(message).toEqual({
      room: HALL,
      seq,
      from: ana.id,
      at: expect.any(Number),
      gone: "unsent",
    });
    await expect(ben.ask("react", { room: HALL, seq, emoji: "👍" })).rejects.toThrow("not there");
  });
});

describe("a message that does not open", () => {
  it("does not keep anyone out", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const ana = await Phone.open();
    await ana.say(HALL, "Good evening");
    await ana.say(HALL, "Is anyone here?");
    // As if it had been sealed with another key.
    await runInDurableObject(hall(), (_, { storage: { sql } }) => {
      sql.exec("UPDATE messages SET body = randomblob(80) WHERE seq = 1");
    });
    const ben = await Phone.open();
    const { messages } = await ben.ask("history", { room: HALL });
    const texts = messages.map(({ text }) => text);
    expect(texts).toEqual(["This message cannot be read any more.", "Is anyone here?"]);
    expect(said).toHaveBeenCalledWith("Opening what was written: Error");
    said.mockRestore();
  });
});

describe("reactions", () => {
  it("are counted, one for each person", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "I found a rare god")).message;
    await ana.ask("react", { room: HALL, seq, emoji: "🔥" });
    await ben.ask("react", { room: HALL, seq, emoji: "👍" });
    await ben.ask("react", { room: HALL, seq, emoji: "🔥" });
    const forAna = [{ emoji: "🔥", count: 2, mine: true }];
    expect((await ana.ask("history", { room: HALL })).messages[0]?.reactions).toEqual(forAna);
    await ana.ask("react", { room: HALL, seq, emoji: null });
    const forAnaNow = [{ emoji: "🔥", count: 1, mine: false }];
    expect((await ana.ask("history", { room: HALL })).messages[0]?.reactions).toEqual(forAnaNow);
    await ben.ask("react", { room: HALL, seq, emoji: null });
    expect((await ben.ask("history", { room: HALL })).messages[0]).not.toHaveProperty("reactions");
  });
});

describe("the history", () => {
  it("comes in pages, oldest first", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await Phone.open();
    const texts = Array.from({ length: LIMITS.page + 5 }, (_, i) => `Number ${i + 1}`);
    for (const text of texts) {
      vi.setSystemTime(Date.now() + 5_000);
      await ana.say(HALL, text);
    }
    const newest = await ana.ask("history", { room: HALL });
    expect(newest.messages.map(({ text }) => text)).toEqual(texts.slice(5));
    const before = newest.messages[0]?.seq ?? 0;
    const older = await ana.ask("history", { room: HALL, before });
    expect(older.messages.map(({ text }) => text)).toEqual(texts.slice(0, 5));
  });

  it("ends where messages are older than the server keeps them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await Phone.open();
    await ana.say(HALL, "An old one");
    vi.setSystemTime(Date.now() + 50 * 24 * 60 * 60_000);
    await ana.say(HALL, "A newer one");
    vi.setSystemTime(Date.now() + (KEEP_DAYS - 49) * 24 * 60 * 60_000);
    await runDurableObjectAlarm(hall());
    const { messages, purged } = await ana.ask("history", { room: HALL });
    expect(messages.map(({ text }) => text)).toEqual(["A newer one"]);
    expect(purged).toBe(1);
  });
});

describe("an app that comes back", () => {
  it("gets what is new and what has changed, and nothing else", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const first = (await ana.say(HALL, "One")).message;
    await ana.say(HALL, "Two");
    ben.close();
    const known = (await Phone.open(ben.who)).welcome;
    expect(known.messages.map(({ text }) => text)).toEqual(["One", "Two"]);

    await ana.say(HALL, "Three");
    await ana.ask("unsend", { room: HALL, seq: first.seq });
    const back = await Phone.open(ben.who, known);
    expect(back.welcome.behind).toEqual([]);
    expect(back.welcome.messages.map(({ seq, text, gone }) => [seq, text, gone])).toEqual([
      [3, "Three", undefined],
      [1, undefined, "unsent"],
    ]);
    expect(back.welcome.people).toEqual([]);
  });

  it("hears when there is too much to tell", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.say(HALL, "The first");
    const known = (await Phone.open(ben.who)).welcome;
    for (let i = 0; i <= LIMITS.page; i++) {
      vi.setSystemTime(Date.now() + 5_000);
      await ana.say(HALL, `Number ${i}`);
    }
    const { welcome } = await Phone.open(ben.who, known);
    expect(welcome.behind).toEqual([HALL]);
    expect(welcome.messages.at(-1)?.text).toBe(`Number ${LIMITS.page}`);
    expect(welcome.messages.length).toBeLessThan(LIMITS.page);
  });

  it("starts anew when it knows another hall", async () => {
    const ana = await Phone.open();
    await ana.say(HALL, "Hello");
    const { welcome } = await Phone.open(ana.who, { hall: "another", rev: Date.now() * 2 });
    expect(welcome.messages.map(({ text }) => text)).toEqual(["Hello"]);
    expect(welcome.people).toHaveLength(1);
  });
});

describe("a hall that slept", () => {
  it("keeps its connections, and goes on where it was", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.say(HALL, "Good night");
    await fallAsleep();
    const { message } = await ana.say(HALL, "Good morning");
    expect(message.seq).toBe(2);
    const [night, morning] = [await ben.hear("message"), await ben.hear("message")];
    expect([textOf(night), textOf(morning)]).toEqual(["Good night", "Good morning"]);
    expect(morning.rev).toBeGreaterThan(night.rev);
    expect((await Phone.open()).welcome.here).toEqual(expect.arrayContaining([ana.id, ben.id]));
  });
});

describe("reading", () => {
  it("counts for all devices, and is not lost", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const laptop = await Phone.open(ben.who);
    await ana.say(HALL, "One");
    await ana.say(HALL, "Two");
    ben.tell({ t: "read", room: HALL, seq: 2 });
    expect(await laptop.hear("read")).toEqual({ t: "read", room: HALL, seq: 2 });
    // Nobody else hears who read what in the hall.
    expect(await ana.rest("seen", "read")).toEqual([]);
    const back = await Phone.open(ben.who);
    expect(back.welcome.rooms.find(({ id }) => id === HALL)).toMatchObject({ read: 2, last: 2 });
  });

  it("does not go beyond what there is", async () => {
    const ana = await Phone.open();
    await ana.say(HALL, "One");
    ana.tell({ t: "read", room: HALL, seq: 900 });
    await ana.say(HALL, "Two");
    const back = await Phone.open(ana.who);
    expect(back.welcome.rooms[0]).toMatchObject({ read: 2, last: 2 });
  });
});

describe("being there", () => {
  it("is known to everyone", async () => {
    const ana = await Phone.open();
    const ben = await Phone.open();
    expect(await ana.hear("came")).toEqual({ t: "came", who: ben.id });
    expect(ben.welcome.here.sort()).toEqual([ana.id, ben.id].sort());
    ben.tell({ t: "away", on: true });
    expect(await ana.hear("went")).toEqual({ t: "went", who: ben.id });
    ben.tell({ t: "away", on: false });
    await ana.hear("came");
    ben.close();
    await ana.hear("went");
  });

  it("ends only with the last device", async () => {
    const ana = await Phone.open();
    const phone = await Phone.open();
    await ana.hear("came");
    const laptop = await Phone.open(phone.who);
    phone.close();
    await ana.say(HALL, "Anyone?");
    await laptop.hear("message");
    expect(await ana.rest("went", "came")).toEqual([]);
    laptop.close();
    await ana.hear("went");
  });

  it("ends when nothing is heard from an app", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await Phone.open();
    const lost = await Phone.open();
    vi.setSystemTime(Date.now() + 60_000);
    ana.sendRaw("ping");
    await ana.rest();
    vi.setSystemTime(Date.now() + 60_000);
    await ana.rest();
    expect(await lost.closing()).toBe(4408);
    expect((await Phone.open()).welcome.here).not.toContain(lost.id);
  });

  it("shows who is typing", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    ana.tell({ t: "typing", room: HALL });
    expect(await ben.hear("typing")).toEqual({ t: "typing", room: HALL, who: ana.id });
  });
});

describe("what an app sends", () => {
  it("is answered even when it makes no sense", async () => {
    const ana = await Phone.open();
    for (const frame of [
      "not JSON",
      "[]",
      '{"t":"dance"}',
      '{"t":"send","n":7,"room":1,"draft":{"id":"short","text":"x"}}',
      '{"t":"react","n":7,"room":1,"seq":1,"emoji":"x"}',
      '{"t":"history","n":7,"room":-1}',
      '{"t":"send","n":7,"room":1,"draft":{"id":"0123456789abcdef","text":7}}',
    ])
      ana.sendRaw(frame);
    const answers = await ana.rest("answer");
    expect(answers).toHaveLength(4);
    for (const answer of answers) expect(answer).toMatchObject({ n: 7, ok: false });
  });

  it("is not even read when it is far too long", async () => {
    const ana = await Phone.open();
    ana.sendRaw(JSON.stringify({ t: "history", n: 7, room: HALL, more: "x".repeat(20_000) }));
    expect(await ana.rest("answer")).toEqual([]);
  });

  it("does not count once the hall has hung up", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.rest();
    await runInDurableObject(hall(), (it, state) => {
      const [socket] = state.getWebSockets(`person:${ana.id}`);
      if (!socket) throw new Error("There is no socket");
      it["hangUp"](socket, 4401);
      const draft = { id: crypto.randomUUID(), text: "Too late" };
      it.webSocketMessage(socket, JSON.stringify({ t: "send", n: 1, room: HALL, draft }));
    });
    expect(await ana.closing()).toBe(4401);
    expect((await ben.ask("history", { room: HALL })).messages).toEqual([]);
  });

  it("ends the connection when it is far too much", async () => {
    const ana = await Phone.open();
    for (let i = 0; i < 121; i++) ana.tell({ t: "typing", room: HALL });
    expect(await ana.closing()).toBe(4290);
  });

  it("is answered only so often", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    for (let i = 0; i < 5; i++) ana.tell({ t: "typing", room: HALL });
    for (let i = 0; i < 40; i++) await ana.ask("history", { room: HALL });
    await expect(ana.ask("history", { room: HALL })).rejects.toThrow("Slow down");
    const heard = await ben.rest("typing");
    expect(heard).toHaveLength(2);
  });
});
