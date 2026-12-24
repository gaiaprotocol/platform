import { contracts } from "@gaiaprotocol/chains";
import { claimVoucher } from "@gaiaprotocol/chains/ens";
import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { type Address, type Hex, recoverTypedDataAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensNames, gods } from "../src/db/schema.ts";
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
  readonly reader = fakeChain({
    countGods: async (addresses) => {
      if (!this.up) throw new Error("down");
      return addresses.reduce((sum, address) => sum + this.godsOf(address), 0);
    },
    ensRecords: async (names) => {
      if (!this.up) throw new Error("down");
      return names.map((name) => {
        const holder = this.onEns.get(name);
        return holder ? { holder, live: this.godsOf(holder) > 0 } : null;
      });
    },
  });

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

const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(async () => {
  ethereum.up = true;
  vi.useFakeTimers({ toFake: ["Date"] });
  await db.delete(ensNames);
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
    expect(await db.select().from(ensNames)).toEqual([]);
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

describe("a name on ENS whose holder sold every god", () => {
  it("is taken over on ENS first, and only then here", async () => {
    const [seller, buyer] = [await holderOf("ares"), await person()];
    await take(buyer, "mars");
    await seller.sellGod();
    pass(66 * MINUTE);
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
    pass(66 * MINUTE);
    await followEns(db, ethereum.reader);
    const voucher = (await (await ask(buyer, "eris")).json()) as Voucher;
    await followEns(db, ethereum.reader);
    expect(await mine(buyer)).toEqual([]);
    // To everyone else, it is only being claimed. The buyer can go on where they left off.
    expect(await lookUp("eris")).toMatchObject({ available: false, reason: "claiming" });
    expect((await myNames(buyer)).claiming).toEqual(["eris"]);
    expect((await myNames(seller)).claiming).toEqual([]);
    await ethereum.claim(voucher);
    await followEns(db, ethereum.reader);
    expect(await myNames(buyer)).toMatchObject({ names: [{ name: "eris" }], claiming: [] });
    expect(await mine(seller)).toEqual([]);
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

  it("gives a voucher to one of several people who want it at once", async () => {
    const seller = await holderOf("leto");
    await seller.sellGod();
    pass(66 * MINUTE);
    const people = [await person(), await person(), await person()];
    const answers = await Promise.all(people.map((who) => ask(who, "leto")));
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 409, 409]);
  });
});
