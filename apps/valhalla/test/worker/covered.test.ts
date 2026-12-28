import { Buffer } from "node:buffer";
import { reset, runInDurableObject } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendPhoto } from "./photo.ts";
import {
  compare,
  fallAsleep,
  hall,
  Phone,
  refuseToWrite,
  request,
  setJudge,
  visitor,
} from "./phone.ts";

beforeEach(() => setJudge());
afterEach(reset);

/** Everything in the test that somebody wrote or chose. None of it may reach a covered account. */
const WORDS = {
  hall: "Words in the hall",
  reply: "Words that answer",
  group: "Words in the group",
  title: "Words over the door",
  newTitle: "New words over the door",
  name: "wordy",
  caption: "Words under a photo",
};

describe("a covered account", () => {
  it("never gets what others write", async () => {
    const gaia = await Phone.open({ official: true, covered: true, name: "gaiaprotocol" });
    const ana = await Phone.open({ name: WORDS.name });
    const ben = await Phone.open();

    const own = (await gaia.say(HALL, "Hello from Gaia")).message;
    const { seq } = (await ana.say(HALL, WORDS.hall)).message;
    await ana.say(HALL, WORDS.reply, { reply: own.seq });
    await ana.ask("react", { room: HALL, seq: own.seq, emoji: "😢" });
    const photo = await sendPhoto(ana, HALL, WORDS.caption);
    await ana.ask("send", { room: HALL, draft: { id: crypto.randomUUID(), god: 3_210 } });
    const people = [gaia.id, ben.id];
    const { id: room } = await ana.makeGroup(WORDS.title, people);
    await gaia.ask("accept", { room });
    await ana.say(room, WORDS.group);
    await ana.ask("rename", { room, title: WORDS.newTitle });
    ana.tell({ t: "typing", room });
    await gaia.hear("typing");

    // The same again in every other way in: from the history, after sleep, on another device.
    await gaia.ask("history", { room: HALL });
    await gaia.ask("history", { room });
    await fallAsleep();
    await setJudge();
    await ana.say(HALL, WORDS.hall);
    await ana.ask("react", { room: HALL, seq, emoji: "🔥" });
    await gaia.rest();
    const laptop = await Phone.open(gaia.who);
    const back = await Phone.open(gaia.who, gaia.welcome);

    for (const phone of [gaia, laptop, back]) {
      const all = phone.raw.join("\n");
      for (const words of Object.values(WORDS)) expect(all).not.toContain(words);
      for (const secret of [photo.id, "😢", "🔥", "3210"]) expect(all).not.toContain(secret);
    }
    expect((await request(`photos/${photo.id}`, gaia.who)).status).toBe(404);
    expect((await request(`photos/${photo.id}`, ben.who)).status).toBe(200);
    // Nor does anyone on a device that is covered.
    expect((await request(`photos/${photo.id}`, { ...ben.who, covered: true })).status).toBe(404);

    // They do see that something is going on, and their own words.
    const { messages } = await gaia.ask("history", { room: HALL });
    expect(messages[0]).toMatchObject({ text: "Hello from Gaia", from: gaia.id });
    expect(messages[1]).toEqual({
      room: HALL,
      seq,
      from: ana.id,
      at: expect.any(Number),
      covered: { lines: 1 },
    });
    expect(laptop.welcome.people.find(({ id }) => id === gaia.id)?.name).toBe("gaiaprotocol");
    expect(laptop.welcome.stats).toEqual({
      messagesToday: 9,
      hiddenToday: 0,
      people: 3,
      shutOut: [],
    });
    // Others get all of it.
    expect(ben.raw.join("\n")).toContain(WORDS.hall);
    expect((await Phone.open()).welcome).not.toHaveProperty("stats");
  });

  it("cannot react to or report what it cannot see", async () => {
    const gaia = await Phone.open({ covered: true });
    const ana = await Phone.open();
    const { seq } = (await ana.say(HALL, WORDS.hall)).message;
    await expect(gaia.ask("react", { room: HALL, seq, emoji: "👍" })).rejects.toThrow("not there");
    await expect(gaia.ask("report", { room: HALL, seq })).rejects.toThrow("not there");
  });

  it("does not count among those who have read something", async () => {
    const gaia = await Phone.open({ covered: true });
    const ana = await Phone.open();
    const { id: room } = await ana.makeGroup(WORDS.title, [gaia.id]);
    await gaia.ask("accept", { room });
    const { seq } = (await ana.say(room, WORDS.group)).message;
    gaia.tell({ t: "read", room, seq });
    await gaia.rest();
    expect(await ana.rest("seen")).toEqual([]);
    const { rooms } = (await Phone.open(ana.who)).welcome;
    expect(rooms.find(({ id }) => id === room)?.seen).toBeLessThan(seq);
  });

  it("has no private chats", async () => {
    const gaia = await Phone.open({ official: true, covered: true });
    const ana = await Phone.open();
    await expect(ana.write(gaia.id, WORDS.hall)).rejects.toThrow("does not take private messages");
    await expect(gaia.write(ana.id, "Hello")).rejects.toThrow("closed for this account");
    expect(gaia.raw.join()).not.toContain(WORDS.hall);
  });

  it("gets no push messages", async () => {
    const gaia = await Phone.open({ covered: true });
    const device = { endpoint: "https://web.push.apple.com/x", p256dh: "", auth: "" };
    await expect(gaia.ask("push", { device })).rejects.toThrow("no notifications");
  });

  it("stays covered on every device once it was covered on one", async () => {
    const ana = await Phone.open();
    const phone = await Phone.open();
    await ana.say(HALL, "Before");
    await phone.hear("message");
    const covered = await Phone.open({ ...phone.who, covered: true });
    expect(await phone.closing()).toBe(4205);
    expect(covered.welcome.me.covered).toBe(true);
    const again = await Phone.open({ ...phone.who, covered: false });
    expect(again.welcome.me.covered).toBe(true);
    expect(again.raw.join()).not.toContain("Before");
  });

  it("is covered at once when one of its wallets turns out to be Gaia's", async () => {
    for (const tell of [
      (account: string) => hall().cover(account),
      // And should that get lost on the way, ten minutes later.
      (account: string) => compare({ holders: [account], operators: [account] }),
    ]) {
      const [ana, phone] = [await Phone.open(), await Phone.open()];
      const device = {
        endpoint: `https://web.push.apple.com/${phone.id}`,
        p256dh: Buffer.from([4, ...new Uint8Array(64)]).toString("base64url"),
        auth: Buffer.alloc(16).toString("base64url"),
      };
      await phone.ask("push", { device });
      await tell(phone.who.account);
      expect(await phone.closing()).toBe(4205);
      const devices = await runInDurableObject(hall(), (it) => it["store"].devicesOf(phone.id));
      expect(devices).toEqual([]);

      await Phone.open(ana.who).then((other) => other.say(HALL, WORDS.hall));
      const again = await Phone.open(phone.who);
      expect(again.welcome.me.covered).toBe(true);
      expect(again.raw.join()).not.toContain(WORDS.hall);
      // From then on nothing happens to it.
      await tell(phone.who.account);
      await again.rest();
    }
    await hall().cover("nobody");
  });

  it("comes in when the day's rows are used up, and still gets nothing", async () => {
    const who = visitor({ official: true, covered: true });
    await Phone.open(who);
    const ana = await Phone.open();
    const ben = await Phone.open();
    await ana.say(HALL, WORDS.hall);
    await refuseToWrite();
    const gaia = await Phone.open({ ...who, name: "a new name" });
    expect(gaia.welcome.stats?.messagesToday).toBe(1);
    // It cannot be written down that this one is covered since today.
    const late = await Phone.open({ ...ben.who, covered: true });
    expect(late.welcome.me.covered).toBe(true);
    for (const { raw } of [gaia, late]) expect(raw.join()).not.toContain(WORDS.hall);
  });
});

describe("the database", () => {
  it("has no words in it that anyone could read", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.say(HALL, WORDS.hall);
    await ana.write(ben.id, WORDS.reply);
    const { id: room } = await ana.makeGroup(WORDS.title, [ben.id]);
    await ana.say(room, WORDS.group);
    await ana.ask("rename", { room, title: WORDS.newTitle });
    const everything = await runInDurableObject(hall(), (_, { storage: { sql } }) =>
      sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .filter(({ name }) => !name.startsWith("_cf_"))
        .map(({ name }) =>
          [...sql.exec(`SELECT * FROM ${name}`).raw()]
            .flat()
            .map((value) =>
              value instanceof ArrayBuffer
                ? new TextDecoder("latin1").decode(value)
                : String(value),
            )
            .join("\n"),
        )
        .join("\n"),
    );
    expect(everything).toContain(ana.who.account);
    for (const words of Object.values(WORDS)) expect(everything).not.toContain(words);
  });
});
