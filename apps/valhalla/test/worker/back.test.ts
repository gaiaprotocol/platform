import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compare, hall, Phone, setJudge, useUp } from "./phone.ts";

beforeEach(() => setJudge({ text: async () => "bad" }));
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const DAY = 24 * 60 * 60_000;

/** Someone who cannot write for a week, because the AI hid three of their messages. */
async function muted(about = {}) {
  const [ana, ben] = [await Phone.open(about), await Phone.open()];
  for (let i = 0; i < 3; i++) {
    const { seq } = (await ana.say(HALL, `Something cruel ${i}`)).message;
    await ben.ask("report", { room: HALL, seq });
    await ana.hear("message", ({ message }) => message.seq === seq && message.gone === "hidden");
  }
  await expect(ana.say(HALL, "Sorry")).rejects.toThrow("cannot write for now");
  return { ana, ben };
}

/** The same human, who has taken everything back, or who has another account with an old wallet. */
const returns: [string, (phone: Phone) => Promise<Phone>][] = [
  [
    "after taking everything back",
    async ({ who }) => {
      await hall().erase(who.account);
      return Phone.open(who);
    },
  ],
  [
    "with another account",
    ({ who }) => Phone.open({ wallets: ["a new one", ...who.wallets.slice(0, 1)] }),
  ],
];

describe.each(returns)("someone who comes back %s", (_, comeBack) => {
  it("is still blocked", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.write(ben.id, "Hi");
    await ben.ask("block", { who: ana.id, on: true });
    await ben.rest();
    const back = await comeBack(ana);
    await expect(back.write(ben.id, "Hi again")).rejects.toThrow("cannot write to them");
    await back.say(HALL, "Hello, everyone");
    const { message } = await ben.hear("message", ({ message }) => message.from === back.id);
    expect(message.gone).toBe("blocked");
    expect((await Phone.open(ben.who)).welcome.me.blocked).toContain(back.id);
  });

  it("still cannot write when they could not", async () => {
    const { ana } = await muted();
    const back = await comeBack(ana);
    expect(back.welcome.me.mutedUntil).toBeGreaterThan(Date.now() + 6 * DAY);
    await expect(back.say(HALL, "Here I am")).rejects.toThrow("cannot write for now");
  });

  it("is still covered", async () => {
    const eve = await Phone.open();
    await eve.say(HALL, "Words of Eve");
    const ana = await Phone.open({ covered: true });
    const back = await comeBack(ana);
    expect(back.welcome.me.covered).toBe(true);
    expect(back.raw.join()).not.toContain("Words of Eve");
  });

  it("has used up what they had used up", async () => {
    const ana = await Phone.open();
    await useUp(ana);
    const back = await comeBack(ana);
    await expect(back.say(HALL, "One more")).rejects.toThrow("Try again tomorrow");
  });
});

describe("someone who took everything back", () => {
  it("is the same person, without anything they wrote", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { room } = (await ana.write(ben.id, "Hi")).message;
    await ben.ask("accept", { room });
    await ana.say(HALL, "Words in the hall");
    const at = Date.now();
    await hall().erase(ana.who.account);
    const gone = await ben.hear("person", (news) => news.person.id === ana.id);
    expect(gone.person.erased).toBe(true);
    expect(gone.person.erasedAt).toBeGreaterThanOrEqual(at);

    const back = await Phone.open(ana.who);
    expect(back.id).toBe(ana.id);
    expect(back.raw.join()).not.toContain("Words");
    expect(back.welcome.rooms.map(({ id }) => id)).toEqual([HALL]);
    // Phones that were away in between still find out what they have to delete.
    const { person } = await ben.hear("person", (news) => news.person.inside);
    expect(person).toMatchObject({ id: ana.id, god: ana.who.god });
    expect(person.erased).toBeUndefined();
    expect(person.erasedAt).toBe(gone.person.erasedAt);
    // Ben said yes to them, but they have to say yes to him again.
    await back.say(HALL, "Hello again");
    const { room: again } = await back.write(ben.id, "It is me");
    expect(again).toMatchObject({ id: room, invited: false, waiting: false });
  });

  it("does not make the hall do it all again", async () => {
    const ana = await Phone.open();
    await ana.say(HALL, "Words");
    await hall().erase(ana.who.account);
    const used = () => runInDurableObject(hall(), (it) => it["store"].used);
    const before = await used();
    for (let i = 0; i < 10; i++) await hall().erase(ana.who.account);
    expect((await used()) - before).toBeLessThan(100);
  });

  /** The nights in between, each with everything that the hall does then. */
  async function pass(days: number, holders: string[]) {
    vi.setSystemTime(Date.now() + days * DAY);
    await compare({ holders });
    for (let i = 0; i < 5; i++) await runDurableObjectAlarm(hall());
  }
  const trace = (phone: Phone) =>
    runInDurableObject(hall(), (it) => ({
      account: it["store"].person(phone.id)?.account ?? null,
      wallets: it["store"].isShutOut(phone.who),
      known: Boolean(it["store"].personWith(phone.who.account)),
    }));

  it("is not known any more after ninety days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await hall().erase(ana.who.account);
    await pass(89, [ben.who.account]);
    expect((await trace(ana)).known).toBe(true);
    await pass(2, [ben.who.account]);
    expect(await trace(ana)).toMatchObject({ account: null, known: false });
    const everything = await runInDurableObject(hall(), (_, { storage: { sql } }) =>
      ["people", "wallets", "spending"].flatMap((table) =>
        [...sql.exec(`SELECT * FROM ${table}`).raw()].flat(),
      ),
    );
    expect(everything).toContain(ben.who.account);
    expect(everything).not.toContain(ana.who.account);
    expect(everything).not.toContain(ana.who.wallets[0]);
    expect((await Phone.open(ana.who)).id).not.toBe(ana.id);
  });

  it("stays known when someone blocked them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ben.ask("block", { who: ana.id, on: true });
    await hall().erase(ana.who.account);
    await pass(200, [ben.who.account]);
    expect((await trace(ana)).known).toBe(true);
    expect((await Phone.open(ana.who)).id).toBe(ana.id);
  });
});
