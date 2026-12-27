import { contracts } from "@gaiaprotocol/chains";
import { claimVoucher } from "@gaiaprotocol/chains/ens";
import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { type Address, type Hex, recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensVouchers, gods, names } from "../src/db/schema.ts";
import worker from "../src/index.ts";
import { chainReader } from "../src/chain.ts";
import { followEns } from "../src/names/ens.ts";
import type { MyNames, NameRecord } from "../src/names/names.ts";
import { Browser, fakeChain, newWallet } from "./browser.ts";

const db = drizzle(env.DB);
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const lower = (address: Address) => address.toLowerCase() as Address;

/** A stand-in for Ethereum with The Gods and the GaiaNames contract on it. */
class Ethereum {
  up = true;
  private readonly gods = new Map<number, Address>();
  readonly onEns = new Map<string, Address>();
  /** What was on ENS a minute ago, for as long as the nodes we ask are behind. */
  private before: Map<string, Address> | undefined;
  /** What happens while the next request waits for an answer. */
  meanwhile: (() => Promise<unknown>) | undefined;
  readonly reader = fakeChain({
    countGods: async (addresses) => {
      if (!this.up) throw new Error("down");
      return addresses.reduce((sum, address) => sum + this.godsOf(address), 0);
    },
    ensRecords: async (names) => {
      if (!this.up) throw new Error("down");
      const records = names.map((name) => {
        const holder = (this.before ?? this.onEns).get(name);
        return holder ? { holder, live: this.godsOf(holder) > 0 } : null;
      });
      const something = this.meanwhile;
      this.meanwhile = undefined;
      await something?.();
      return records;
    },
  });

  fallBehind() {
    this.before = new Map(this.onEns);
  }

  catchUp() {
    this.before = undefined;
  }

  godsOf(address: Address) {
    return [...this.gods.values()].filter((holder) => holder === lower(address)).length;
  }

  /** Our own copy in the gods table follows. */
  async moveGod(tokenId: number, to: Address) {
    const owner = lower(to);
    this.gods.set(tokenId, owner);
    await db
      .insert(gods)
      .values({ tokenId, type: "Fire", gender: "Man", parts: {}, image: "a.png", owner })
      .onConflictDoUpdate({ target: gods.tokenId, set: { owner } });
  }

  /** What the contract does when a wallet sends its voucher. */
  async claim({ name, wallet, deadline, voucher }: Voucher) {
    const claim = { label: name, holder: wallet, deadline: BigInt(deadline) };
    const signer = await recoverTypedDataAddress({
      ...claimVoucher(contracts.names, claim),
      signature: voucher,
    });
    expect(signer).toBe(privateKeyToAccount(env.NAMES_SIGNER_KEY!).address);
    expect(Date.now()).toBeLessThanOrEqual(deadline * 1000);
    expect(this.godsOf(wallet)).toBeGreaterThan(0);
    const before = this.onEns.get(name);
    if (before && before !== lower(wallet)) expect(this.godsOf(before)).toBe(0);
    this.release(wallet);
    this.onEns.set(name, lower(wallet));
  }

  release(wallet: Address) {
    for (const [name, holder] of this.onEns) if (holder === lower(wallet)) this.onEns.delete(name);
  }
}

interface Voucher {
  name: string;
  wallet: Address;
  deadline: number;
  voucher: Hex;
}

const ethereum = new Ethereum();
let nextGod = 0;

/** A signed-in person with a god in their first wallet. */
async function person() {
  const wallet = newWallet();
  const god = nextGod++;
  await ethereum.moveGod(god, wallet.address);
  const browser = new Browser(ethereum.reader, "https://names.gaia.cc");
  await browser.signIn(wallet);
  return {
    browser,
    account: wallet,
    wallet: wallet.address,
    sellGod: () => ethereum.moveGod(god, newWallet().address),
    buyGod: () => ethereum.moveGod(god, wallet.address),
    /** Sessions last 30 days. */
    comeBack: () => browser.signIn(wallet),
  };
}

type Person = Awaited<ReturnType<typeof person>>;

const lookUp = async (name: string) =>
  (await (await new Browser(ethereum.reader).fetch("GET", `/names/${name}`)).json()) as NameRecord;
const take = ({ browser }: Person, name: string) =>
  browser.fetch("PUT", `/me/names/${encodeURIComponent(name)}`, {});
const ask = ({ browser, wallet }: Person, name: string, from = wallet) =>
  browser.fetch("POST", `/me/names/${encodeURIComponent(name)}/ens`, { wallet: from });
const myNames = async ({ browser }: Person) =>
  (await (await browser.fetch("GET", "/me/names")).json()) as MyNames;
const mine = async (who: Person) => (await myNames(who)).names.map(({ name }) => name);

/** Puts a name on ENS as the site does. */
async function putOnEns(who: Person, name: string) {
  const response = await ask(who, name);
  expect(response.status).toBe(200);
  await ethereum.claim(await response.json());
}

/** Someone who has the name here and on ENS. */
async function holderOf(name: string) {
  const holder = await person();
  expect((await take(holder, name)).status).toBe(200);
  await putOnEns(holder, name);
  return holder;
}

const leave = ({ browser, wallet }: Person) => browser.fetch("DELETE", `/me/wallets/${wallet}`);
/** The wallet that has the name here. */
const holderHere = async (name: string) => (await lookUp(name)).holder?.address;

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  ethereum.up = true;
  ethereum.catchUp();
  vi.useFakeTimers({ toFake: ["Date"] });
  await db.delete(ensVouchers);
});
afterEach(() => vi.useRealTimers());

describe("a voucher for ENS", () => {
  it("is for the holder's wallet, and counts for an hour", async () => {
    const holder = await person();
    await take(holder, "아테나");
    const response = await ask(holder, "아테나.gaia");
    expect(response.status).toBe(200);
    const voucher = (await response.json()) as Voucher;
    expect(voucher).toMatchObject({ name: "아테나", wallet: holder.wallet });
    expect(voucher.deadline).toBe(Math.floor((Date.now() + 60 * MINUTE) / 1000));
    await ethereum.claim(voucher);
    expect((await lookUp("아테나")).ens).toBe(true);
  });

  it("needs a signed-in person who has the name", async () => {
    const [holder, other] = [await person(), await person()];
    await take(holder, "apollo");
    const stranger = { ...holder, browser: new Browser(ethereum.reader) };
    expect((await ask(stranger, "apollo")).status).toBe(401);
    expect((await ask(other, "apollo")).status).toBe(409);
    expect((await ask(other, "artemis")).status).toBe(409);
    expect((await ask(other, "support")).status).toBe(403);
    expect((await ask(other, "a b")).status).toBe(400);
    expect(await db.select().from(ensVouchers)).toEqual([]);
  });

  it("goes to a wallet on the account that has a god itself", async () => {
    const holder = await person();
    await take(holder, "hestia");
    const vault = newWallet();
    expect((await ask(holder, "hestia", vault.address)).status).toBe(400);
    await holder.browser.linkWallet(vault);
    expect((await ask(holder, "hestia", vault.address)).status).toBe(403);
    await ethereum.moveGod(nextGod++, vault.address);
    expect((await ask(holder, "hestia", vault.address)).status).toBe(200);
  });

  it("is not given on a guess", async () => {
    const holder = await person();
    await take(holder, "nike");
    ethereum.up = false;
    expect((await ask(holder, "nike")).status).toBe(503);
  });

  it("does not go to another wallet while one has the name on ENS", async () => {
    const holder = await holderOf("rhea");
    const second = newWallet();
    await holder.browser.linkWallet(second);
    await ethereum.moveGod(nextGod++, second.address);
    const refused = await ask(holder, "rhea", second.address);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ holder: holder.wallet });
    ethereum.release(holder.wallet);
    expect((await ask(holder, "rhea", second.address)).status).toBe(200);
  });
});

describe("vouchers", () => {
  it("are for up to three names of a wallet at once", async () => {
    const holder = await person();
    for (const name of ["io", "ino", "ida"]) {
      await take(holder, name);
      expect((await ask(holder, name)).status).toBe(200);
      pass(MINUTE);
    }
    // Again for the same name is fine.
    expect((await ask(holder, "ida")).status).toBe(200);
    await take(holder, "isis");
    const refused = await ask(holder, "isis");
    expect(refused.status).toBe(409);
    const { freeAt } = (await refused.json()) as { freeAt: string };
    vi.setSystemTime(new Date(freeAt));
    expect((await ask(holder, "isis")).status).toBe(200);
  });

  it("are not for names that many apps cannot find", async () => {
    const holder = await person();
    const [fits, tooLong] = ["신".repeat(21), "신".repeat(22)];
    await take(holder, tooLong);
    expect((await ask(holder, tooLong)).status).toBe(400);
    await take(holder, fits);
    expect((await ask(holder, fits)).status).toBe(200);
  });
});

describe("a name that may be on its way to ENS", () => {
  it("stays with whoever has the voucher until that has run out", async () => {
    const [holder, other] = [await person(), await person()];
    await take(holder, "hermes");
    expect((await ask(holder, "hermes")).status).toBe(200);
    await holder.sellGod();
    expect(await lookUp("hermes")).toMatchObject({
      available: false,
      reason: "claiming",
      freeAt: expect.any(String),
    });
    const refused = await take(other, "hermes");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ freeAt: expect.any(String) });
    // Some minutes more, for a transaction of the last minute.
    pass(61 * MINUTE);
    expect((await take(other, "hermes")).status).toBe(409);
    pass(5 * MINUTE);
    expect((await lookUp("hermes")).available).toBe(true);
    expect((await take(other, "hermes")).status).toBe(200);
  });

  it("is forgotten when the voucher was never used", async () => {
    const holder = await person();
    await take(holder, "eos");
    await ask(holder, "eos");
    await followEns(db, ethereum.reader);
    expect((await lookUp("eos")).ens).toBe(true);
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect((await lookUp("eos")).ens).toBe(false);
  });
});

describe("a holder who took another name here", () => {
  it("keeps the old one from others for as long as it is theirs on ENS", async () => {
    const [holder, other] = [await holderOf("selene"), await person()];
    expect((await take(holder, "luna")).status).toBe(200);
    // Nobody is told that it will be free when it has rested.
    expect(await lookUp("selene")).toMatchObject({ reason: "on-ens", freeAt: null });
    pass(31 * DAY);
    await holder.comeBack();
    await other.comeBack();
    await followEns(db, ethereum.reader);
    expect(await lookUp("selene")).toMatchObject({ available: false, reason: "on-ens" });
    const refused = await take(other, "selene");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ holder: holder.wallet });
    expect((await ask(other, "selene")).status).toBe(409);

    // Moving their ENS name along frees the old one.
    await putOnEns(holder, "luna");
    expect((await lookUp("selene")).available).toBe(true);
    expect((await take(other, "selene")).status).toBe(200);
  });

  it("can have the old one back", async () => {
    const holder = await holderOf("circe");
    await take(holder, "medea");
    ethereum.release(holder.wallet);
    expect(await lookUp("circe")).toMatchObject({ reason: "resting" });
    expect((await take(holder, "circe")).status).toBe(200);
    expect(await mine(holder)).toEqual(["circe"]);
  });
});

describe("a name that someone put on ENS with a stolen key", () => {
  /** Without a voucher from us. */
  const forge = (name: string, { wallet }: Person) => ethereum.onEns.set(name, lower(wallet));

  it("is nobody else's here either, for as long as they have a god", async () => {
    const [thief, other] = [await person(), await person()];
    forge("nyx", thief);
    const refused = await take(other, "nyx");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ holder: thief.wallet });
    await thief.sellGod();
    expect(await (await take(other, "nyx")).json()).toMatchObject({ onEns: true });
    await putOnEns(other, "nyx");
    expect((await take(other, "nyx")).status).toBe(200);
  });

  it("does not become theirs here", async () => {
    const [holder, thief] = [await person(), await person()];
    await take(holder, "erebus");
    expect((await ask(holder, "erebus")).status).toBe(200);
    forge("erebus", thief);
    const alarm = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await followEns(db, ethereum.reader);
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(alarm).toHaveBeenCalledWith(expect.stringContaining("without a voucher"));
    alarm.mockRestore();
    expect(await holderHere("erebus")).toBe(holder.wallet);
  });
});

describe("a wallet that leaves its account", () => {
  it("takes along the name it has on ENS, also when it was put there just now", async () => {
    const holder = await holderOf("daphne");
    await holder.browser.linkWallet(newWallet());
    // At any time, also when Ethereum does not answer.
    ethereum.up = false;
    expect((await leave(holder)).status).toBe(200);
    ethereum.up = true;
    expect(await mine(holder)).toEqual(["daphne"]);
    pass(6 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(holder)).toEqual([]);
    expect(await holderHere("daphne")).toBe(holder.wallet);
    const itself = { ...holder, browser: new Browser(ethereum.reader) };
    await itself.browser.signIn(holder.account);
    expect(await mine(itself)).toEqual(["daphne"]);
  });

  it("does not leave the name there when the account takes it back at that moment", async () => {
    const holder = await holderOf("procris");
    const second = newWallet();
    await holder.browser.linkWallet(second);
    await holder.browser.fetch("DELETE", "/me/names/procris");
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    ethereum.meanwhile = () => leave(holder);
    const refused = await holder.browser.fetch("PUT", "/me/names/procris", {
      address: second.address,
    });
    expect(refused.status).toBe(409);
    expect(await lookUp("procris")).toMatchObject({ holder: null, reason: "on-ens" });
  });

  it("costs nobody a name in the account that it joins next", async () => {
    const [holder, friend] = [await holderOf("psyche"), await person()];
    await take(friend, "eros");
    await holder.browser.linkWallet(newWallet());
    await leave(holder);
    await friend.browser.linkWallet(holder.account);
    pass(6 * MINUTE);
    await followEns(db, ethereum.reader);
    expect((await mine(friend)).toSorted()).toEqual(["eros", "psyche"]);
    expect(await holderHere("psyche")).toBe(holder.wallet);
  });

  it("does not keep a name that another wallet there has on ENS", async () => {
    const holder = await person();
    await take(holder, "baucis");
    // This one came with a name of its own, so the account has two names for two wallets.
    const second = newWallet();
    await ethereum.moveGod(nextGod++, second.address);
    await db
      .insert(names)
      .values({ name: "philemon", address: lower(second.address), createdAt: new Date() });
    await holder.browser.linkWallet(second);
    await ethereum.claim(await (await ask(holder, "baucis", second.address)).json());
    await leave(holder);
    expect(await mine(holder)).toEqual(["philemon"]);
    pass(6 * MINUTE);
    await followEns(db, ethereum.reader);
    // The one wallet that is left can have one name, and on ENS that is this one.
    expect(await myNames(holder)).toMatchObject({
      names: [{ name: "baucis", address: second.address }],
      givenUp: [{ name: "philemon" }],
    });
  });

  it("does not wait for people who keep asking for vouchers", async () => {
    const holder = await holderOf("clytie");
    await holder.browser.linkWallet(newWallet());
    await leave(holder);
    const others = Array.from({ length: 12 }, () => lower(newWallet().address));
    let runs = 0;
    while ((await holderHere("clytie")) !== holder.wallet && runs < 10) {
      pass(10 * MINUTE);
      await followEns(db, ethereum.reader);
      runs += 1;
      const [until, checkAt] = [new Date(Date.now() + 65 * MINUTE), new Date()];
      for (const [i, wallet] of others.entries())
        await db
          .insert(ensVouchers)
          .values({ name: `idle-${i}`, wallet, until, takesOver: true, checkAt })
          .onConflictDoUpdate({
            target: [ensVouchers.name, ensVouchers.wallet],
            set: { until, checkAt },
          });
    }
    expect(runs).toBeLessThanOrEqual(2);
  });

  it("leaves the name when it took it off ENS, even if our node has not seen that yet", async () => {
    const holder = await holderOf("clio");
    await holder.browser.linkWallet(newWallet());
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    ethereum.fallBehind();
    ethereum.release(holder.wallet);
    await leave(holder);
    await followEns(db, ethereum.reader);
    ethereum.catchUp();
    pass(6 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(holder)).toEqual(["clio"]);
    expect((await lookUp("clio")).ens).toBe(false);
  });

  it("takes along a name that it puts on ENS after that", async () => {
    const holder = await person();
    await take(holder, "thalia");
    const voucher = (await (await ask(holder, "thalia")).json()) as Voucher;
    await holder.browser.linkWallet(newWallet());
    await leave(holder);
    await ethereum.claim(voucher);
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(holder)).toEqual([]);
    expect(await holderHere("thalia")).toBe(holder.wallet);
  });

  it("does not get back a name that was given up here", async () => {
    const holder = await holderOf("erato");
    await holder.browser.linkWallet(newWallet());
    await holder.browser.fetch("DELETE", "/me/names/erato");
    await leave(holder);
    pass(6 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await lookUp("erato")).toMatchObject({ holder: null, reason: "on-ens" });
  });
});

describe("a name on ENS whose holder sold every god", () => {
  it("is taken over on ENS first, and only then here", async () => {
    const [seller, buyer] = [await holderOf("ares"), await person()];
    await take(buyer, "mars");
    await seller.sellGod();
    // At once, even though the seller put it there just now.
    expect(await lookUp("ares")).toMatchObject({ available: true, ens: true });

    // Otherwise it would answer for the seller again as soon as they buy a god.
    const refused = await take(buyer, "ares");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ onEns: true });

    await putOnEns(buyer, "ares");
    expect(await mine(seller)).toEqual(["ares"]);
    expect((await take(buyer, "ares")).status).toBe(200);
    expect(await mine(buyer)).toEqual(["ares"]);
    expect(await mine(seller)).toEqual([]);
    expect(await lookUp("mars")).toMatchObject({ available: false, reason: "resting" });
  });

  it("follows Ethereum when the browser did not come back", async () => {
    const [seller, buyer] = [await holderOf("eris"), await person()];
    await seller.sellGod();
    const voucher = (await (await ask(buyer, "eris")).json()) as Voucher;
    await followEns(db, ethereum.reader);
    expect(await mine(buyer)).toEqual([]);
    expect((await myNames(buyer)).claiming).toEqual(["eris"]);
    expect((await myNames(seller)).claiming).toEqual([]);
    await ethereum.claim(voucher);
    expect(await lookUp("eris")).toMatchObject({ available: false, reason: "on-ens" });
    await followEns(db, ethereum.reader);
    expect(await myNames(buyer)).toMatchObject({ names: [{ name: "eris" }], claiming: [] });
    expect(await mine(seller)).toEqual([]);
  });

  it("follows Ethereum when the wallet has left the account by then", async () => {
    const [seller, buyer] = [await holderOf("metis"), await person()];
    await seller.sellGod();
    pass(66 * MINUTE);
    const second = newWallet();
    await buyer.browser.linkWallet(second);
    await ethereum.moveGod(nextGod++, second.address);
    // Two wallets can use a voucher now, and it is the first that does.
    const voucher = (await (await ask(buyer, "metis")).json()) as Voucher;
    expect((await ask(buyer, "metis", second.address)).status).toBe(200);
    expect((await leave(buyer)).status).toBe(200);
    await ethereum.claim(voucher);
    await seller.buyGod();
    await followEns(db, ethereum.reader);
    expect(await holderHere("metis")).toBe(buyer.wallet);
    expect(await mine(seller)).toEqual([]);
    expect(await mine(buyer)).toEqual([]);
  });

  it("follows Ethereum when the seller has given it up here as well", async () => {
    const [seller, buyer] = [await holderOf("maia"), await person()];
    await seller.sellGod();
    await seller.browser.fetch("DELETE", "/me/names/maia");
    pass(66 * MINUTE);
    await putOnEns(buyer, "maia");
    await followEns(db, ethereum.reader);
    expect(await mine(buyer)).toEqual(["maia"]);
  });

  it("does not wait behind the same names again when a run breaks off", async () => {
    const [seller, buyer] = [await holderOf("styx"), await person()];
    await seller.sellGod();
    const until = new Date(Date.now() - 10 * MINUTE);
    const wallet = lower(seller.wallet);
    for (let i = 0; i < 8; i++)
      await db
        .insert(ensVouchers)
        .values({ name: `unused-${i}`, wallet, until, takesOver: false, checkAt: until });
    await putOnEns(buyer, "styx");
    ethereum.up = false;
    await expect(followEns(db, ethereum.reader)).rejects.toThrow();
    ethereum.up = true;
    pass(10 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(buyer)).toEqual(["styx"]);
    pass(66 * MINUTE);
    for (let run = 0; run < 2; run++) await followEns(db, ethereum.reader);
    expect(await db.select().from(ensVouchers)).toMatchObject([{ name: "styx", checkAt: null }]);
  });

  it("follows Ethereum for a few at a time, because one run can make 50 queries", async () => {
    const buyers: Person[] = [];
    for (const name of ["a1", "a2", "a3", "a4"]) {
      const [seller, buyer] = [await holderOf(name), await person()];
      await take(buyer, `was-${name}`);
      await seller.sellGod();
      buyers.push(buyer);
    }
    pass(66 * MINUTE);
    for (const [i, buyer] of buyers.entries()) await putOnEns(buyer, `a${i + 1}`);
    const query = vi.spyOn(env.DB, "prepare");
    await followEns(db, ethereum.reader);
    expect(query.mock.calls.length).toBeLessThanOrEqual(50);
    query.mockRestore();
    const followed = async () =>
      (await Promise.all(buyers.map(mine))).filter(([name]) => !name?.startsWith("was")).length;
    expect(await followed()).toBe(3);
    await followEns(db, ethereum.reader);
    expect(await followed()).toBe(4);
  });

  it("follows Ethereum in a run of its own", async () => {
    const [seller, buyer] = [await holderOf("tethys"), await person()];
    await seller.sellGod();
    await putOnEns(buyer, "tethys");
    const readNow = vi.spyOn(chainReader, "readNow").mockImplementation(ethereum.reader.readNow);
    const cron = "5,15,25,35,45,55 * * * *";
    await worker.scheduled({ cron, scheduledTime: Date.now(), noRetry() {} }, env);
    readNow.mockRestore();
    expect(await mine(buyer)).toEqual(["tethys"]);
  });

  it("goes to the one who took it over, even if the seller buys a god in the meantime", async () => {
    const [seller, buyer] = [await holderOf("hecate"), await person()];
    await seller.sellGod();
    pass(66 * MINUTE);
    const voucher = (await (await ask(buyer, "hecate")).json()) as Voucher;
    await ethereum.claim(voucher);
    await seller.buyGod();
    expect((await ask(seller, "hecate")).status).toBe(409);
    expect((await take(buyer, "hecate")).status).toBe(200);
    expect(await mine(seller)).toEqual([]);
  });

  it("stays with the seller who buys a god before anyone took it over", async () => {
    const [seller, buyer] = [await holderOf("pan"), await person()];
    await seller.sellGod();
    pass(66 * MINUTE);
    expect((await ask(buyer, "pan")).status).toBe(200);
    await seller.buyGod();
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect((await take(buyer, "pan")).status).toBe(409);
    expect(await mine(seller)).toEqual(["pan"]);
    expect(await lookUp("pan")).toMatchObject({ ens: true });
  });

  it("can be put on ENS again by the seller from another wallet with a god", async () => {
    const seller = await holderOf("iris");
    const vault = newWallet();
    await seller.browser.linkWallet(vault);
    await seller.sellGod();
    await ethereum.moveGod(nextGod++, vault.address);
    const response = await ask(seller, "iris", vault.address);
    expect(response.status).toBe(200);
    await ethereum.claim(await response.json());
    expect(ethereum.onEns.get("iris")).toBe(lower(vault.address));
  });

  it("goes to whoever is first to take it over there, not to the first to ask", async () => {
    const seller = await holderOf("leto");
    await seller.sellGod();
    const [first, second] = [await person(), await person()];
    // Someone who only asks, however often, keeps it from nobody.
    for (let i = 0; i < 3; i++) expect((await ask(first, "leto")).status).toBe(200);
    expect(await lookUp("leto")).toMatchObject({ available: true, ens: true });
    await putOnEns(second, "leto");
    expect((await take(first, "leto")).status).toBe(409);
    expect((await take(second, "leto")).status).toBe(200);
    expect(await mine(second)).toEqual(["leto"]);
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(second)).toEqual(["leto"]);
    expect(await db.select().from(ensVouchers)).toMatchObject([{ wallet: lower(second.wallet) }]);
  });

  it("is not taken back here while someone gets a voucher to take it over", async () => {
    const [seller, buyer] = [await holderOf("nemesis"), await person()];
    // The god is in another wallet of theirs now, so the name does not answer on ENS.
    const vault = newWallet();
    await seller.browser.linkWallet(vault);
    await ethereum.moveGod(nextGod++, vault.address);
    await seller.sellGod();
    await seller.browser.fetch("DELETE", "/me/names/nemesis");
    pass(31 * DAY);
    await followEns(db, ethereum.reader);
    await seller.comeBack();
    await buyer.comeBack();
    let voucher: Voucher | undefined;
    ethereum.meanwhile = async () => {
      voucher = await (await ask(buyer, "nemesis")).json();
    };
    expect((await take(seller, "nemesis")).status).toBe(409);
    await ethereum.claim(voucher!);
    expect((await take(buyer, "nemesis")).status).toBe(200);
  });

  it("can be put on ENS again by a seller who has a god again, whoever else wants it", async () => {
    const [seller, buyer] = [await holderOf("ate"), await person()];
    await seller.sellGod();
    expect((await ask(buyer, "ate")).status).toBe(200);
    const vault = newWallet();
    await seller.browser.linkWallet(vault);
    await ethereum.moveGod(nextGod++, vault.address);
    await ethereum.claim(await (await ask(seller, "ate", vault.address)).json());
    expect((await ask(buyer, "ate")).status).toBe(409);
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    expect(await mine(seller)).toEqual(["ate"]);
  });
});

describe("a reserved name that we gave a wallet of ours by hand", () => {
  const give = (name: string, { wallet }: { wallet: Address }) =>
    db.insert(names).values({ name, address: lower(wallet), createdAt: new Date() });

  it("is that wallet's here, and only that wallet can put it on ENS", async () => {
    const [ours, other] = [await person(), await person()];
    await give("gaiaprotocol", ours);
    expect(await lookUp("gaiaprotocol")).toMatchObject({
      available: false,
      reason: "taken",
      holder: { address: ours.wallet, godMode: true },
    });
    expect((await take(other, "gaiaprotocol")).status).toBe(403);
    expect((await ask(other, "gaiaprotocol")).status).toBe(403);
    await putOnEns(ours, "gaiaprotocol");
    expect((await lookUp("gaiaprotocol")).ens).toBe(true);
  });

  it("stays there when the wallet has no god left", async () => {
    const [ours, other] = [await person(), await person()];
    await give("gaia", ours);
    await putOnEns(ours, "gaia");
    await ours.sellGod();
    pass(2 * 60 * MINUTE);
    await followEns(db, ethereum.reader);
    expect((await take(other, "gaia")).status).toBe(403);
    expect((await ask(other, "gaia")).status).toBe(403);
    expect(await lookUp("gaia")).toMatchObject({ available: false, reason: "taken" });
    expect(await holderHere("gaia")).toBe(ours.wallet);
  });

  it("is nobody's again when the wallet takes another one", async () => {
    const [ours, other] = [await person(), await person()];
    await give("official", ours);
    expect((await take(ours, "hephaestus")).status).toBe(200);
    expect(await lookUp("official")).toMatchObject({ reason: "reserved", holder: null });
    expect((await take(other, "official")).status).toBe(403);
    expect((await take(ours, "official")).status).toBe(403);
  });
});
