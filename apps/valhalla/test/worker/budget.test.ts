import { reset, runInDurableObject } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { upload } from "./photo.ts";
import { fallAsleep, hall, Phone, refuseToWrite, setJudge, useUp } from "./phone.ts";

beforeEach(() => setJudge());
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const DAY = 24 * 60 * 60_000;
const TOO_MUCH = "Try again tomorrow";

describe("what one person has for a day", () => {
  it("is enough for hundreds of messages", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.say(HALL, "The first one writes a little more");
    const used = () => runInDurableObject(hall(), (it) => it["store"].used);
    const before = await used();
    for (let i = 0; i < 5; i++) await ana.say(HALL, `Number ${i}`);
    expect(250_000 / (((await used()) - before) / 5)).toBeGreaterThan(700);
    await ben.rest();
  });

  it("ends, and starts anew the next day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "Hello")).message;
    await useUp(ana);
    await expect(ana.say(HALL, "One more")).rejects.toThrow(TOO_MUCH);
    await expect(ana.ask("group", { title: "More", people: [ben.id] })).rejects.toThrow(TOO_MUCH);
    expect((await upload(ana)).status).toBe(429);
    // They can still read, take back what they wrote, and keep others away.
    await ana.ask("history", { room: HALL });
    await ana.ask("unsend", { room: HALL, seq });
    await ana.ask("block", { who: ben.id, on: true });
    // It is theirs alone.
    await ben.say(HALL, "I have only just come");

    vi.setSystemTime(Date.now() + DAY);
    const later = await Phone.open(ana.who);
    await later.say(HALL, "Good morning");
  });

  it("is not forgotten when the hall sleeps", async () => {
    const ana = await Phone.open();
    await useUp(ana);
    await fallAsleep();
    await expect(ana.say(HALL, "One more")).rejects.toThrow(TOO_MUCH);
  });

  it("does not go on for ever for someone who never stops", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await useUp(ana, 2);
    ana.tell({ t: "typing", room: HALL });
    expect(await ana.closing()).toBe(4429);
    await expect(Phone.open(ana.who)).rejects.toThrow("Closed with 4429");
    // They can still take everything back.
    await hall().erase(ana.who.account);
    expect((await ben.hear("person", (news) => Boolean(news.person.erased))).person.id).toBe(
      ana.id,
    );
  });

  it("has thirty new chats in it", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const make = () => ana.ask("group", { title: "Another", people: [ben.id] });
    for (let i = 0; i < 29; i++) await make();
    await fallAsleep();
    const { id: room } = await make();
    await expect(make()).rejects.toThrow("many chats today");
    // Leaving one does not make room for another.
    await ana.ask("leave", { room });
    await expect(make()).rejects.toThrow("many chats today");
  });

  it("has a hundred photos in it", async () => {
    const ana = await Phone.open();
    await runInDurableObject(hall(), (it) => {
      for (let i = 0; i < 99; i++) it["budget"].take("photos", ana.id, 100);
    });
    expect(await (await upload(ana)).json()).toMatchObject({ width: 1_200 });
    await fallAsleep();
    await setJudge();
    const refused = await upload(ana);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({
      error: "You sent many photos today. Try again tomorrow.",
    });
  });
});

describe("a day whose rows are used up", () => {
  it("lets those in who were here before, to read", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.say(HALL, "Before that");
    await refuseToWrite();
    const back = await Phone.open({ ...ben.who, name: "a new name" });
    expect(back.welcome.messages.map(({ text }) => text)).toEqual(["Before that"]);
    await expect(back.say(HALL, "And now?")).rejects.toThrow("went wrong");
    // Signing out hangs up all the same.
    await runInDurableObject(hall(), (it) => it.signOut(ben.who.account).catch(() => {}));
    expect(await back.closing()).toBe(4401);
    said.mockRestore();
  });
});
