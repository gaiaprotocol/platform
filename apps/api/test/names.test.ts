import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { eq } from "drizzle-orm";
import type { Address, LocalAccount } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { givenUpNames, gods, names } from "../src/db/schema.ts";
import worker from "../src/index.ts";
import type { MyNames, NameRecord } from "../src/names/names.ts";
import { isReserved, parseName } from "../src/names/rules.ts";
import { Browser, fakeChain, newWallet } from "./browser.ts";

const db = drizzle(env.DB);
const DAY = 24 * 60 * 60 * 1000;

/** The gods of the stand-in chain: token ID to holder. Our own copy in the gods table follows it. */
const holders = new Map<number, string>();
let chainIsUp = true;
/** What happens while the next request waits for the chain. */
let meanwhile: (() => Promise<unknown>) | undefined;
const chain = fakeChain({
  countGods: async (addresses) => {
    if (!chainIsUp) throw new Error("down");
    const something = meanwhile;
    meanwhile = undefined;
    await something?.();
    const asked = new Set(addresses.map((address) => address.toLowerCase()));
    return [...holders.values()].filter((holder) => asked.has(holder)).length;
  },
});

async function moveGod(tokenId: number, to: Address) {
  const owner = to.toLowerCase() as Address;
  holders.set(tokenId, owner);
  await db
    .insert(gods)
    .values({ tokenId, type: "Fire", gender: "Man", parts: {}, image: `${tokenId}/a.png`, owner })
    .onConflictDoUpdate({ target: gods.tokenId, set: { owner } });
}

let nextGod = 0;
/** A signed-in person in God Mode, with the god in their first wallet. */
async function godModePerson() {
  const wallet = newWallet();
  const god = nextGod++;
  await moveGod(god, wallet.address);
  const browser = new Browser(chain, "https://names.gaia.cc");
  await browser.signIn(wallet);
  return { browser, wallet, god };
}

const lookUp = async (name: string) =>
  (await (await new Browser(chain).fetch("GET", `/names/${name}`)).json()) as NameRecord;
const take = (browser: Browser, name: string, address?: string) =>
  browser.fetch("PUT", `/me/names/${encodeURIComponent(name)}`, address ? { address } : {});
const giveUp = (browser: Browser, name: string) => browser.fetch("DELETE", `/me/names/${name}`);
const myNames = async (browser: Browser) =>
  (await (await browser.fetch("GET", "/me/names")).json()) as MyNames;
const mine = async (browser: Browser) =>
  (await myNames(browser)).names.map(({ name, address }) => [name, address]);

/** A name from before accounts existed: it belongs to a wallet nobody has signed in with yet. */
const oldName = (name: string, wallet: LocalAccount) =>
  db.insert(names).values({
    name,
    address: wallet.address.toLowerCase() as Address,
    createdAt: new Date("2025-01-21T04:50:00Z"),
  });

beforeEach(() => {
  chainIsUp = true;
});
afterEach(() => vi.useRealTimers());

describe("what can be a name", () => {
  it.each([
    ["athena", "athena"],
    ["  Athena ", "athena"],
    ["ATHENA.GAIA", "athena"],
    ["god-of-war", "god-of-war"],
    ["7", "7"],
    ["아테나", "아테나"],
    ["🔥", "🔥"],
    ["ａthena", "athena"],
    ["a".repeat(32), "a".repeat(32)],
  ])("accepts %j", (typed, name) => {
    expect(parseName(typed)).toEqual({ ok: true, name });
  });

  it.each([
    ["nothing", ""],
    ["only the ending", ".gaia"],
    ["a dot", "athena.nike"],
    ["a space", "athena nike"],
    ["letters of two scripts that look alike", "аthena"],
    ["characters that mean something in an address", "a/b"],
    ["markup", "<b>"],
    ["more than 32 characters", "a".repeat(33)],
  ])("refuses %s", (_, typed) => {
    expect(parseName(typed).ok).toBe(false);
  });

  it.each(["gaia", "Gaia-Protocol", "support", "sup-port"])("keeps %s for nobody", async (name) => {
    const { browser } = await godModePerson();
    expect(await lookUp(name)).toMatchObject({ available: false, reason: "reserved" });
    expect((await take(browser, name)).status).toBe(403);
  });

  it.each([
    "gaiaprotocol-official",
    "thegaiaprotocol",
    "ga1aprotocol",
    "galaprotocol",
    "gaía",
    "_gaia",
    "$gaia",
    "🔥gaia",
    "가이아지원",
    "the-gods",
    "support✅",
    "supp0rt",
    "support-team",
    "customer-support-24",
    "admins",
    "공식계정",
  ])("sees that %s would pass for ours", (name) => {
    expect(parseName(name)).toEqual({ ok: true, name });
    expect(isReserved(name)).toBe(true);
  });

  it.each(["gala", "galaxy", "god", "godswar", "steam", "teamwork", "customer", "7", "🔥", "지원"])(
    "leaves %s to anyone",
    (name) => {
      expect(isReserved(name)).toBe(false);
    },
  );
});

describe("taking a name", () => {
  it("gives it to a person in God Mode, for everyone to see", async () => {
    const { browser, wallet, god } = await godModePerson();
    expect(await lookUp("artemis")).toEqual({
      name: "artemis",
      available: true,
      reason: null,
      freeAt: null,
      ens: false,
      holder: null,
    });
    const response = await take(browser, "Artemis.gaia");
    expect(response.status).toBe(200);
    expect(await mine(browser)).toEqual([["artemis", wallet.address]]);
    expect(await lookUp("artemis")).toEqual({
      name: "artemis",
      available: false,
      reason: "taken",
      freeAt: null,
      ens: false,
      holder: {
        address: wallet.address,
        since: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        godMode: true,
        godCount: 1,
        gods: [{ id: god, thumbnail: `https://god-images.gaia.cc/${god}/a.jpg` }],
      },
    });
  });

  it("needs a signed-in person with a god", async () => {
    expect((await take(new Browser(chain), "hermes")).status).toBe(401);
    const browser = new Browser(chain);
    await browser.signIn(newWallet());
    expect((await take(browser, "hermes")).status).toBe(403);
    expect((await lookUp("hermes")).available).toBe(true);
  });

  it("notices a god bought a moment ago", async () => {
    const wallet = newWallet();
    const browser = new Browser(chain);
    await browser.signIn(wallet);
    expect((await browser.me())?.godMode).toBe(false);
    await moveGod(nextGod++, wallet.address);
    expect((await take(browser, "nike")).status).toBe(200);
    expect((await browser.me())?.godMode).toBe(true);
  });

  it("does not guess when the chain cannot be reached", async () => {
    const { browser } = await godModePerson();
    chainIsUp = false;
    expect((await take(browser, "hestia")).status).toBe(503);
    expect((await lookUp("hestia")).available).toBe(true);
  });

  it("cannot take a name from someone who has a god", async () => {
    const [holder, other] = [await godModePerson(), await godModePerson()];
    await take(holder.browser, "apollo");
    expect((await take(other.browser, "apollo")).status).toBe(409);
    expect((await lookUp("apollo")).holder?.address).toBe(holder.wallet.address);
  });

  it("gives a name wanted by two people at once to one of them", async () => {
    const people = [await godModePerson(), await godModePerson(), await godModePerson()];
    const answers = await Promise.all(people.map(({ browser }) => take(browser, "eris")));
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 409, 409]);
    expect((await Promise.all(people.map(({ browser }) => mine(browser)))).flat()).toHaveLength(1);
  });

  it("answers an unusable name with the reason", async () => {
    const { browser } = await godModePerson();
    for (const response of [
      await take(browser, "a b"),
      await new Browser().fetch("GET", "/names/a%20b"),
    ]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.any(String) });
    }
  });

  it("slows down someone who keeps changing", async () => {
    const { browser } = await godModePerson();
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await take(browser, "tyche")).status);
    expect(statuses[0]).toBe(200);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("one name per person", () => {
  it("replaces the old name, which then rests for 30 days", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [person, other] = [await godModePerson(), await godModePerson()];
    await take(person.browser, "selene");
    await take(person.browser, "luna");
    expect(await mine(person.browser)).toEqual([["luna", person.wallet.address]]);
    expect(await lookUp("selene")).toMatchObject({ available: false, reason: "resting" });
    const refused = await take(other.browser, "selene");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ freeAt: expect.any(String) });

    vi.setSystemTime(Date.now() + 29 * DAY);
    expect((await take(other.browser, "selene")).status).toBe(409);
    vi.setSystemTime(Date.now() + 2 * DAY);
    expect((await lookUp("selene")).available).toBe(true);
    expect((await take(other.browser, "selene")).status).toBe(200);
  });

  it("keeps the last five names that someone gave up, not all of them", async () => {
    const [person, other] = [await godModePerson(), await godModePerson()];
    for (let i = 0; i < 5; i++) await take(person.browser, `hydra-${i}`);
    expect((await myNames(person.browser)).makesWay).toBeNull();
    for (let i = 5; i < 7; i++) await take(person.browser, `hydra-${i}`);
    const { givenUp, makesWay } = await myNames(person.browser);
    expect(givenUp.map(({ name }) => name)).toEqual([5, 4, 3, 2, 1].map((i) => `hydra-${i}`));
    expect(makesWay).toBe("hydra-1");
    expect((await take(other.browser, "hydra-1")).status).toBe(409);
    expect((await take(other.browser, "hydra-0")).status).toBe(200);
    await giveUp(person.browser, "hydra-6");
    expect((await lookUp("hydra-1")).available).toBe(true);
  });

  it("is not given up by someone who presses the button twice", async () => {
    const { browser } = await godModePerson();
    await take(browser, "chaos");
    meanwhile = () => take(browser, "gyges");
    expect((await take(browser, "gyges")).status).toBe(200);
    const { names: held, givenUp } = await myNames(browser);
    expect(held.map(({ name }) => name)).toEqual(["gyges"]);
    expect(givenUp.map(({ name }) => name)).toEqual(["chaos"]);
  });

  it("lets someone take back the name they gave up", async () => {
    const { browser, wallet } = await godModePerson();
    await take(browser, "eos");
    expect((await giveUp(browser, "eos")).status).toBe(200);
    expect(await mine(browser)).toEqual([]);
    expect((await take(browser, "eos")).status).toBe(200);
    expect(await mine(browser)).toEqual([["eos", wallet.address]]);
  });

  it("tells only the person who gave a name up that they can take it back", async () => {
    const [person, other] = [await godModePerson(), await godModePerson()];
    await take(person.browser, "hecate");
    await giveUp(person.browser, "hecate");
    expect(await myNames(person.browser)).toEqual({
      names: [],
      givenUp: [{ name: "hecate", freeAt: expect.any(String) }],
      makesWay: null,
      claiming: [],
    });
    expect((await myNames(other.browser)).givenUp).toEqual([]);
    await take(person.browser, "hecate");
    expect((await myNames(person.browser)).givenUp).toEqual([]);
  });

  it("keeps a given-up name for the person whose wallet leaves the account", async () => {
    const [person, other] = [await godModePerson(), await godModePerson()];
    const spare = newWallet();
    await person.browser.linkWallet(spare);
    await take(person.browser, "echo", spare.address);
    await giveUp(person.browser, "echo");
    await person.browser.fetch("DELETE", `/me/wallets/${spare.address}`);
    expect((await take(other.browser, "echo")).status).toBe(409);
    expect((await take(person.browser, "echo")).status).toBe(200);
  });

  it("lets nobody give up a name that is not theirs", async () => {
    const [holder, other] = [await godModePerson(), await godModePerson()];
    await take(holder.browser, "pan");
    expect((await giveUp(other.browser, "pan")).status).toBe(404);
    expect((await giveUp(new Browser(chain), "pan")).status).toBe(401);
    expect(await mine(holder.browser)).toHaveLength(1);
    expect(await db.select().from(givenUpNames).where(eq(givenUpNames.name, "pan"))).toEqual([]);
  });

  it("holds even when several tabs take names for several wallets at once", async () => {
    const { browser, wallet } = await godModePerson();
    const more = [newWallet(), newWallet(), newWallet()];
    for (const extra of more) await browser.linkWallet(extra);
    const answers = await Promise.all(
      [wallet, ...more].map(({ address }, i) => take(browser, `muse-${i}`, address)),
    );
    expect(answers.filter((answer) => answer.status === 200)).not.toHaveLength(0);
    expect(await mine(browser)).toHaveLength(1);
  });

  it("holds when a wallet leaves the account: its name stays with the person", async () => {
    const { browser, wallet } = await godModePerson();
    const spare = newWallet();
    await browser.linkWallet(spare);
    await take(browser, "circe", spare.address);
    expect(await mine(browser)).toEqual([["circe", spare.address]]);
    expect((await browser.fetch("DELETE", `/me/wallets/${spare.address}`)).status).toBe(200);
    expect(await mine(browser)).toEqual([["circe", wallet.address]]);
  });
});

describe("a holder who sells every god", () => {
  it("can lose the name to anyone in God Mode at once", async () => {
    const [seller, buyer] = [await godModePerson(), await godModePerson()];
    await take(seller.browser, "ares");
    await moveGod(seller.god, newWallet().address);
    expect(await lookUp("ares")).toMatchObject({
      available: true,
      reason: null,
      holder: { address: seller.wallet.address, godMode: false },
    });
    expect((await take(buyer.browser, "ares")).status).toBe(200);
    expect((await lookUp("ares")).holder?.address).toBe(buyer.wallet.address);
    expect(await mine(seller.browser)).toEqual([]);
    const row = await db.select().from(names).where(eq(names.name, "ares")).get();
    expect(row?.takenOverAt).toEqual(row?.createdAt);
  });

  it("is asked for on the chain itself, not in our copy", async () => {
    const [holder, other] = [await godModePerson(), await godModePerson()];
    await take(holder.browser, "iris");
    // Our copy has not seen yet that they bought another god, or that they sold this one.
    await db.update(gods).set({ owner: null }).where(eq(gods.tokenId, holder.god));
    expect((await lookUp("iris")).available).toBe(true);
    expect((await take(other.browser, "iris")).status).toBe(409);
    holders.delete(holder.god);
    await db
      .update(gods)
      .set({ owner: holder.wallet.address.toLowerCase() as Address })
      .where(eq(gods.tokenId, holder.god));
    expect((await lookUp("iris")).available).toBe(false);
    expect((await take(other.browser, "iris")).status).toBe(200);
  });

  it("keeps it while the chain cannot say", async () => {
    const [seller, buyer] = [await godModePerson(), await godModePerson()];
    await take(seller.browser, "hebe");
    await moveGod(seller.god, newWallet().address);
    chainIsUp = false;
    expect((await take(buyer.browser, "hebe")).status).toBe(503);
    expect(await mine(seller.browser)).toHaveLength(1);
  });

  it("keeps it while nobody else wants it, but cannot take another", async () => {
    const { browser, god } = await godModePerson();
    await take(browser, "leto");
    await moveGod(god, newWallet().address);
    expect(await mine(browser)).toHaveLength(1);
    expect((await take(browser, "leto-2")).status).toBe(403);
    expect(await mine(browser)).toHaveLength(1);
  });

  it("does not count as selling when the god moves to another wallet on the account", async () => {
    const [holder, other] = [await godModePerson(), await godModePerson()];
    await take(holder.browser, "gaea");
    const vault = newWallet();
    await holder.browser.linkWallet(vault);
    await moveGod(holder.god, vault.address);
    expect(await lookUp("gaea")).toMatchObject({
      available: false,
      // The other wallet is not given away: the name's own wallet shows no god.
      holder: { address: holder.wallet.address, godMode: true, godCount: 0, gods: [] },
    });
    expect(JSON.stringify(await lookUp("gaea"))).not.toContain(vault.address);
    expect((await take(other.browser, "gaea")).status).toBe(409);
  });

  it("cannot lock the name up by giving it away", async () => {
    const [seller, buyer] = [await godModePerson(), await godModePerson()];
    await take(seller.browser, "thetis");
    await moveGod(seller.god, newWallet().address);
    await giveUp(seller.browser, "thetis");
    expect((await lookUp("thetis")).available).toBe(true);
    expect((await take(buyer.browser, "thetis")).status).toBe(200);
  });
});

describe("the wallet a name points to", () => {
  it("can be any wallet on the account, and only those", async () => {
    const { browser, wallet } = await godModePerson();
    const second = newWallet();
    await browser.linkWallet(second);
    await take(browser, "rhea");
    expect((await take(browser, "rhea", second.address)).status).toBe(200);
    expect(await mine(browser)).toEqual([["rhea", second.address]]);
    expect((await take(browser, "rhea", newWallet().address)).status).toBe(400);
    expect((await take(browser, "rhea", "somewhere")).status).toBe(400);
    expect((await take(browser, "rhea", wallet.address)).status).toBe(200);
    expect(await mine(browser)).toEqual([["rhea", wallet.address]]);
  });
});

describe("names from before accounts existed", () => {
  it("show up when their wallet signs in", async () => {
    const wallet = newWallet();
    await oldName("minerva", wallet);
    await moveGod(nextGod++, wallet.address);
    expect(await lookUp("minerva")).toMatchObject({
      available: false,
      holder: { address: wallet.address, since: "2025-01-21T04:50:00.000Z", godMode: true },
    });
    const browser = new Browser(chain);
    await browser.signIn(wallet);
    expect(await mine(browser)).toEqual([["minerva", wallet.address]]);
  });

  it("are safe while their wallet has a god, and free once it has none", async () => {
    const wallet = newWallet();
    const god = nextGod++;
    await oldName("juno", wallet);
    await moveGod(god, wallet.address);
    const { browser } = await godModePerson();
    expect((await take(browser, "juno")).status).toBe(409);
    await moveGod(god, newWallet().address);
    expect((await take(browser, "juno")).status).toBe(200);
  });

  it("both stay when wallets with names end up on one account, but do not grow in number", async () => {
    const [first, second] = [newWallet(), newWallet()];
    await oldName("castor", first);
    await oldName("pollux", second);
    await moveGod(nextGod++, first.address);
    const browser = new Browser(chain);
    await browser.signIn(first);
    await browser.linkWallet(second);
    expect((await mine(browser)).map(([name]) => name).toSorted()).toEqual(["castor", "pollux"]);
    expect((await take(browser, "castor", second.address)).status).toBe(409);
    expect((await take(browser, "helen", second.address)).status).toBe(200);
    expect((await mine(browser)).toSorted()).toEqual([
      ["castor", first.address],
      ["helen", second.address],
    ]);
  });

  it("leave with their wallet when every other wallet has a name", async () => {
    const [first, second] = [newWallet(), newWallet()];
    await oldName("damon", first);
    await oldName("pythias", second);
    const browser = new Browser(chain);
    await browser.signIn(first);
    await browser.linkWallet(second);
    await browser.fetch("DELETE", `/me/wallets/${second.address}`);
    expect(await mine(browser)).toEqual([["damon", first.address]]);
    expect((await lookUp("pythias")).holder?.address).toBe(second.address);
  });
});

describe("searching", () => {
  const search = async (text: string) =>
    (
      (await (await new Browser().fetch("GET", `/names?q=${encodeURIComponent(text)}`)).json()) as {
        names: string[];
      }
    ).names;

  it("finds names with the text in them, those that start with it first", async () => {
    for (const name of ["xo-river", "river-xo", "river", "riverbank"])
      await oldName(name, newWallet());
    expect(await search("River")).toEqual(["river", "river-xo", "riverbank", "xo-river"]);
    expect(await search("riverb.gaia")).toEqual(["riverbank"]);
  });

  it("takes the text literally and answers nothing for text no name can have", async () => {
    await oldName("ocean", newWallet());
    for (const text of ["o_ean", "o%n", "%", "", "  ", "o'; --"])
      expect(await search(text)).toEqual([]);
  });

  it("stops at twenty", async () => {
    for (let i = 0; i < 25; i++) await oldName(`swarm${i}`, newWallet());
    expect(await search("swarm")).toHaveLength(20);
  });
});

describe("who may ask", () => {
  it("lets any site look names up, and only our apps change them", async () => {
    const stranger = { origin: "https://evil.example" };
    const { browser } = await godModePerson();
    const look = await browser.fetch("GET", "/names/zephyr", undefined, stranger);
    expect(look.headers.get("access-control-allow-origin")).toBe("*");
    const change = await browser.fetch("PUT", "/me/names/zephyr", {}, stranger);
    expect(change.status).toBe(403);
    const own = await browser.fetch("GET", "/me/names", undefined, stranger);
    expect(own.headers.get("access-control-allow-origin")).toBeNull();
    expect((await lookUp("zephyr")).available).toBe(true);
  });
});

it("forgets given-up names once they have rested", async () => {
  const address = newWallet().address.toLowerCase() as Address;
  await db.insert(givenUpNames).values([
    { name: "rested", address, freeAt: new Date(Date.now() - DAY) },
    { name: "still-resting", address, freeAt: new Date(Date.now() + DAY) },
  ]);
  const controller = { cron: "17 3 * * *", scheduledTime: Date.now(), noRetry() {} };
  await worker.scheduled(controller, env);
  const left = (await db.select().from(givenUpNames)).map((row) => row.name);
  expect(left).toContain("still-resting");
  expect(left).not.toContain("rested");
});
