import { Buffer } from "node:buffer";
import { reset, runInDurableObject } from "cloudflare:test";
import { CLOSED, HALL } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendPhoto } from "./photo.ts";
import { compare, fallAsleep, hall, Phone, request, setJudge, visitor } from "./phone.ts";

beforeEach(() => setJudge());
afterEach(reset);

/** What gaia-api says of the people who run Gaia, while nobody else can come in. */
const ours = { covered: true, rehearsal: true };

/** An operator, and someone who is there with another wallet of theirs. */
async function company() {
  const gaia = await Phone.open({ ...ours, official: true, name: "gaiaprotocol" });
  const ana = await Phone.open({ ...ours, name: "ana" });
  return { gaia, ana };
}

const addDevice = (phone: Phone) =>
  phone.ask("push", {
    device: {
      endpoint: `https://web.push.apple.com/${phone.id}`,
      p256dh: Buffer.from([4, ...new Uint8Array(64)]).toString("base64url"),
      auth: Buffer.alloc(16).toString("base64url"),
    },
  });
const devicesOf = ({ id }: Phone) =>
  runInDurableObject(hall(), (it) => it["store"].devicesOf(id).length);

describe("a rehearsal", () => {
  it("covers nothing, so that the people who run Gaia see what everyone will", async () => {
    const { gaia, ana } = await company();
    expect(gaia.welcome.me.covered).toBe(false);
    expect(gaia.welcome.mark).toBe("first");
    expect(gaia.welcome).not.toHaveProperty("stats");

    const { seq } = (await gaia.say(HALL, "Hello")).message;
    await ana.say(HALL, "Words that answer", { reply: seq });
    await ana.ask("react", { room: HALL, seq, emoji: "😍" });
    const photo = await sendPhoto(ana, HALL);
    const { id: room } = await ana.makeGroup("Words over the door", [gaia.id]);
    await gaia.hear("message", ({ message }) => message.text === "Words that answer");

    const { messages, people, rooms } = (await Phone.open(gaia.who)).welcome;
    expect(messages.find((one) => one.room === HALL && one.seq === seq)?.reactions).toEqual([
      { emoji: "😍", count: 1, mine: false },
    ]);
    expect(messages.find((one) => one.reply === seq)?.text).toBe("Words that answer");
    expect(messages.find((one) => one.photo)?.photo).toEqual(photo);
    expect((await request(`photos/${photo.id}`, gaia.who)).status).toBe(200);
    expect(people.find(({ id }) => id === ana.id)?.name).toBe("ana");
    expect(rooms.find(({ id }) => id === room)?.title).toBe("Words over the door");
  });

  it("is for trying private chats too, which Gaia's own accounts do not have otherwise", async () => {
    const { gaia, ana } = await company();
    await ana.write(gaia.id, "Are you there?");
    await gaia.hear("message", ({ message }) => message.text === "Are you there?");
    const { room } = (await gaia.write(ana.id, "I am")).message;
    await ana.hear("message", ({ message }) => message.text === "I am");
    const { seq } = (await ana.say(room, "Good")).message;
    gaia.tell({ t: "read", room, seq });
    expect((await ana.hear("seen", (seen) => seen.seq === seq)).room).toBe(room);

    const { people, rooms } = (await Phone.open(ana.who)).welcome;
    expect(people.find(({ id }) => id === gaia.id)?.official).toBe(false);
    expect(rooms.find(({ id }) => id === room)?.seen).toBe(seq);
    await expect(gaia.ask("shut-out", { who: ana.id, on: true })).rejects.toThrow("Only Gaia");
  });

  it("is over before the first other one is in, and for good", async () => {
    const { gaia, ana } = await company();
    const photo = await sendPhoto(ana, HALL, "Words of the rehearsal");
    for (const phone of [gaia, ana]) await addDevice(phone);

    const ben = await Phone.open();
    for (const phone of [gaia, ana]) {
      expect(await phone.closing()).toBe(CLOSED.startAgain);
      expect(await devicesOf(phone)).toBe(0);
    }
    await ben.say(HALL, "Words of someone else");

    // Not even when gaia-api believes that it goes on.
    for (const rehearsal of [false, true]) {
      for (const phone of [gaia, ana]) {
        const again = await Phone.open({ ...phone.who, rehearsal });
        expect(again.welcome.me.covered).toBe(true);
        expect(again.welcome.mark).toBe("first-covered");
        await ben.say(HALL, "More words of someone else");
        await again.hear("message", ({ message }) => message.from === ben.id);
        for (const { raw } of [phone, again]) expect(raw.join()).not.toContain("someone else");
      }
      const covered = await Phone.open({ ...gaia.who, rehearsal });
      expect(covered.raw.join()).not.toContain("Words of the rehearsal");
      expect((await request(`photos/${photo.id}`, { ...gaia.who, rehearsal })).status).toBe(404);
      await expect(covered.write(ana.id, "Hello")).rejects.toThrow("closed for this account");
      await expect(ben.write(ana.id, "Hello")).rejects.toThrow("does not take private messages");
      await fallAsleep();
      await setJudge();
    }
    const { people } = (await Phone.open(ben.who)).welcome;
    expect(people.map(({ official }) => official)).toEqual([true, false, false]);
  });

  it("goes on for as long as gaia-api says so", async () => {
    const { gaia, ana } = await company();
    // They came in before gaia-api knew that they are one of us.
    const late = await Phone.open({ rehearsal: true });
    const all = [gaia, ana, late];
    const accounts = all.map(({ who }) => who.account);
    await compare({ holders: accounts, operators: accounts, rehearsal: true });
    await hall().cover(late.who.account);
    await ana.say(HALL, "Words");
    for (const phone of [gaia, late])
      await phone.hear("message", ({ message }) => message.text === "Words");

    await compare({ holders: accounts, operators: [], rehearsal: false });
    for (const phone of all) {
      expect(await phone.closing()).toBe(CLOSED.startAgain);
      const again = await Phone.open(phone.who);
      expect(again.welcome.me.covered).toBe(true);
    }
  });

  it("lets nobody else in when it cannot write down that it is over", async () => {
    const { gaia } = await company();
    await runInDurableObject(hall(), (it) => {
      vi.spyOn(it["store"], "keep").mockImplementationOnce(() => {
        throw new Error("Exceeded the limit");
      });
      expect(() => it["enter"](visitor(), 0)).toThrow("Exceeded the limit");
    });
    expect(await gaia.rest("came")).toHaveLength(1);
    await Phone.open();
    expect(await gaia.closing()).toBe(CLOSED.startAgain);
  });
});
