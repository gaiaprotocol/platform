import { env } from "cloudflare:workers";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { callerOf, withCaller } from "@gaiaprotocol/valhalla/visitor";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hall } from "../../worker/hall.ts";
import worker, { Messenger } from "../../worker/index.ts";
import { hall, Phone, visitor } from "./phone.ts";

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const HOUR = 60 * 60_000;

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
    await hall().keepOnly([ana.who.account], Date.now());
    await ben.rest();
    // A list without anyone is a mistake.
    await hall().keepOnly([], Date.now() + HOUR);
    await ben.rest();
    await hall().keepOnly([ana.who.account], Date.now() + HOUR);
    expect(await ben.closing()).toBe(4403);
    await ana.rest();
    expect((await Phone.open(ana.who)).welcome.here).toEqual([ana.id]);
  });

  it("is forgotten when the god has been gone for as long as messages are kept", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open({ name: "ana" }), await Phone.open()];
    const { room } = (await ana.write(ben.id, "Bye")).message;
    await hall().keepOnly([ben.who.account], Date.now() + HOUR);
    vi.setSystemTime(Date.now() + 91 * 24 * HOUR);
    const back = await Phone.open(ben.who);
    while ((await runDurableObjectAlarm(hall())) && back.welcome) {
      const { people } = (await Phone.open(ben.who)).welcome;
      if (people.find(({ id }) => id === ana.id)?.erased) break;
    }
    const { welcome } = await Phone.open(ben.who);
    expect(welcome.people.find(({ id }) => id === ana.id)).toMatchObject({ erased: true });
    expect(welcome.rooms.map(({ id }) => id).sort()).toEqual([HALL, room]);
    expect((await Phone.open(ana.who)).id).not.toBe(ana.id);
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
