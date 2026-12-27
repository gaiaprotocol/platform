import { Buffer } from "node:buffer";
import { env } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { callerOf, withCaller } from "@gaiaprotocol/valhalla/visitor";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hall } from "../../worker/hall.ts";
import worker, { Messenger } from "../../worker/index.ts";
import { compare, hall, Phone, visitor } from "./phone.ts";

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const HOUR = 60 * 60_000;

const device = (name: string) => ({
  endpoint: `https://web.push.apple.com/${name}`,
  p256dh: Buffer.from([4, ...new Uint8Array(64)]).toString("base64url"),
  auth: Buffer.alloc(16).toString("base64url"),
});

describe("a seat", () => {
  it("shows others the god, the name and the other gods of the same wallet", async () => {
    const ana = await Phone.open();
    const gods = [46, 47].map((id) => ({ id, image: `https://god-images.gaia.cc/${id}/a.jpg` }));
    const about = { god: 46, element: "Water", name: "bel", gods, held: 9, official: true };
    const bel = await Phone.open(about);
    const { person } = await ana.hear("person");
    expect(person).toEqual({
      id: bel.id,
      god: 46,
      element: "Water",
      image: bel.who.image,
      name: "bel",
      gods,
      held: 9,
      official: true,
      inside: true,
    });
    expect(bel.welcome.people).toHaveLength(2);
    // Which account it is stays between us.
    expect(ana.raw.join()).not.toContain(bel.who.account);
  });

  it("says which sign-in it is for, so that apps know whose things they have kept", async () => {
    const ana = await Phone.open({ session: "0123456789abcdef" });
    expect(ana.welcome.mark).toBe("0123456789abcdef");
    const covered = await Phone.open({ session: "0123456789abcdef", covered: true });
    expect(covered.welcome.mark).toBe("0123456789abcdef-covered");
  });

  it("is news only when something about it changed", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await ana.rest("came", "person");
    await Phone.open(ben.who);
    expect(await ana.rest("came", "person")).toEqual([]);
    await Phone.open({ ...ben.who, name: "ben" });
    expect((await ana.hear("person")).person).toMatchObject({ id: ben.id, name: "ben" });
  });

  it("is for those who hold a god", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    // Whoever has just come in may not be on the list so far.
    await compare({ holders: [ana.who.account] });
    await ben.rest();
    // A list without anyone is a mistake.
    await compare({ holders: [], madeAt: Date.now() + HOUR });
    await ben.rest();
    await compare({ holders: [ana.who.account], madeAt: Date.now() + HOUR });
    expect(await ben.closing()).toBe(4403);
    await ana.rest();
    expect((await Phone.open(ana.who)).welcome.here).toEqual([ana.id]);
  });

  it("is forgotten when the god has been gone for as long as messages are kept", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open({ name: "ana" }), await Phone.open()];
    const { room } = (await ana.write(ben.id, "Bye")).message;
    await compare({ holders: [ben.who.account], madeAt: Date.now() + HOUR });
    vi.setSystemTime(Date.now() + 91 * 24 * HOUR);
    const back = await Phone.open(ben.who);
    while ((await runDurableObjectAlarm(hall())) && back.welcome) {
      const { people } = (await Phone.open(ben.who)).welcome;
      if (people.find(({ id }) => id === ana.id)?.erased) break;
    }
    const { welcome } = await Phone.open(ben.who);
    expect(welcome.people.find(({ id }) => id === ana.id)).toMatchObject({ erased: true });
    expect(welcome.rooms.map(({ id }) => id).sort()).toEqual([HALL, room]);
    expect((await Phone.open(ana.who)).welcome.rooms.map(({ id }) => id)).toEqual([HALL]);
  });

  it("waits those ninety days from when the god went, not from their last visit", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open({ name: "ana" }), await Phone.open()];
    ana.close();
    const everyone = [ana.who.account, ben.who.account];
    // They keep their god, and do not open the app for a hundred days.
    vi.setSystemTime(Date.now() + 100 * 24 * HOUR);
    await compare({ holders: everyone });
    await compare({ holders: [ben.who.account] });
    vi.setSystemTime(Date.now() + 24 * HOUR);
    for (let i = 0; i < 5; i++) await runDurableObjectAlarm(hall());
    const { people } = (await Phone.open(ben.who)).welcome;
    expect(people.find(({ id }) => id === ana.id)).toMatchObject({ inside: false, name: "ana" });
  });

  it("is not taken from someone who came in while the list was made", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    // It is not written down every time that a phone connects.
    vi.setSystemTime(Date.now() + HOUR / 2);
    const again = await Phone.open(ana.who);
    await compare({ holders: [ben.who.account] });
    await again.rest();
    expect((await Phone.open(ben.who)).welcome.people[0]).toMatchObject({ inside: true });
  });
});

describe("signing out", () => {
  it("ends one sign-in, or all", async () => {
    const phone = await Phone.open({ session: "phone" });
    const laptop = await Phone.open({ ...phone.who, session: "laptop" });
    await hall().signOut(phone.who.account, "phone");
    expect(await phone.closing()).toBe(4401);
    await laptop.rest();
    await hall().signOut(phone.who.account);
    expect(await laptop.closing()).toBe(4401);
    await hall().signOut("nobody");
  });

  it("is noticed within ten minutes when nobody said so", async () => {
    const phone = await Phone.open({ session: "phone" });
    const laptop = await Phone.open({ ...phone.who, session: "laptop" });
    await laptop.ask("push", { device: device("laptop") });
    await phone.ask("push", { device: device("phone") });
    const holders = [phone.who.account];
    // The sign-in may be newer than the list.
    await compare({ holders, sessions: ["laptop"] });
    await phone.rest();
    await compare({ holders, sessions: ["laptop"], madeAt: Date.now() + 2 * 60_000 });
    expect(await phone.closing()).toBe(4401);
    await laptop.rest();
    const devices = await runInDurableObject(hall(), (it) => it["store"].devicesOf(phone.id));
    expect(devices.map(({ session }) => session)).toEqual(["laptop"]);
  });
});

describe("the hall", () => {
  it("does not open without its keys", async () => {
    await Phone.open();
    await runInDurableObject(hall(), (_, state) => {
      const open = (keys: Partial<typeof env>) => new Hall(state, { ...env, ...keys });
      expect(() => open({ MESSAGE_KEY: undefined } as never)).toThrow("MESSAGE_KEY");
      expect(() => open({ MESSAGE_KEY: "c2hvcnQ=" })).toThrow("MESSAGE_KEY");
      expect(() => open({ PUSH_KEY: undefined } as never)).toThrow("PUSH_KEY");
      expect(() => open({ PUSH_KEY: "{}" })).toThrow("PUSH_KEY");
    });
  });

  it("is reached through gaia-api alone", async () => {
    expect(Object.keys(worker)).toEqual(["fetch"]);
    expect(Messenger.name).toBe("Messenger");
    const assets = vi.fn(async () => new Response("the app"));
    const get = (path: string, headers = new Headers()) =>
      worker.fetch(
        new Request(`https://valhalla.gaia.cc${path}`, { headers }) as never,
        { ...env, ASSETS: { fetch: assets } } as never,
      );
    const socket = await get("/valhalla/socket", withCaller(new Headers(), visitor()));
    expect(socket.status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
    // An old browser that opens an address of the app.
    const page = await get("/chat/1", new Headers({ accept: "text/html,*/*" }));
    expect(await page.text()).toBe("the app");
    // And even there, someone has to say who it is.
    expect(() => callerOf(new Request("https://api.gaia.cc/"))).toThrow("Nobody said");
  });
});
