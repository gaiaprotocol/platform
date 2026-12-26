import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { type Address, padHex, toHex } from "viem";
import { vi } from "vitest";
import { addWallet, findOrCreateUser, removeWallet } from "../src/account/accounts.ts";
import { MAX_BEHIND_MS } from "../src/chain.ts";
import { ensVouchers, givenUpNames, names, users, wallets } from "../src/db/schema.ts";
import { allowOnEns, followEns } from "../src/names/ens.ts";
import { dropName, takeName } from "../src/names/names.ts";
import { RESTING } from "../src/names/store.ts";
import { fakeChain } from "./browser.ts";

const db = drizzle(env.DB);
const MINUTE = 60_000;
const JOB_EVERY = 10 * MINUTE;

const NAMES = ["athena", "ares", "hermes"];
const WALLETS = Array.from({ length: 7 }, (_, i) => padHex(toHex(i + 1), { size: 20 }));
const SHOP = padHex("0xff", { size: 20 });
const GODS = [0, 1, 2];

/** The same numbers every time for the same seed. */
function dice(seed: number) {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 2 ** 32;
  };
}

interface Block {
  time: number;
  /** Who has each god. */
  gods: Address[];
  /** Who has each name on ENS. */
  ens: Map<string, Address>;
}

async function ourTables() {
  const [held, resting, vouchers, people] = await db.batch([
    db.select().from(names),
    db.select().from(givenUpNames),
    db.select().from(ensVouchers),
    db.select().from(wallets),
  ]);
  const accountOf = new Map(people.map((wallet) => [wallet.address, wallet.userId]));
  return {
    held,
    resting,
    vouchers,
    accountOf,
    /** Someone with an account, or a wallet on its own. */
    person: (wallet: Address) => accountOf.get(wallet) ?? wallet,
  };
}

export interface Outcome {
  /** What was done, for when something went wrong. */
  log: string[];
  /** Rules that were broken. */
  broken: string[];
  /** How often each thing happened. */
  counts: Map<string, number>;
}

/**
 * People with a few wallets and gods do whatever they like, `atOnce` of them at a time, and ask
 * nodes that are up to three minutes behind. However it goes, a name ends up with one person.
 */
export async function play(seed: number, steps: number, atOnce: number): Promise<Outcome> {
  const random = dice(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
  const log: string[] = [];
  const broken: string[] = [];
  const counts = new Map<string, number>();
  const count = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1);

  await db.batch([
    db.delete(ensVouchers),
    db.delete(givenUpNames),
    db.delete(names),
    db.delete(wallets),
    db.delete(users),
  ]);

  // Ethereum. Only the last few minutes matter, but it is short enough to keep.
  const chain: Block[] = [{ time: 0, gods: WALLETS.slice(0, 3), ens: new Map() }];
  const head = () => chain.at(-1)!;
  const mine = (change: (block: Block) => void) => {
    const { gods, ens } = head();
    const block = { time: Date.now(), gods: [...gods], ens: new Map(ens) };
    change(block);
    chain.push(block);
  };
  const hasGod = (block: Block, wallet: Address) => block.gods.includes(wallet);

  const pause = () => new Promise((resolve) => setTimeout(resolve, random() * 3));
  const reader = fakeChain({
    readNow: async ({ people = [], names: asked = [] }) => {
      if (atOnce > 1) await pause();
      const then = Date.now() - random() * MAX_BEHIND_MS;
      const block = chain.findLast(({ time }) => time <= then) ?? chain[0]!;
      const records = asked.map((name) => {
        const holder = block.ens.get(name);
        return holder ? { holder, live: hasGod(block, holder) } : null;
      });
      const gods = people.map((group) => group.filter((wallet) => hasGod(block, wallet)).length);
      if (atOnce > 1) await pause();
      return { gods, records };
    },
  });

  const vouchers: { name: string; wallet: Address; deadline: number }[] = [];

  /** What a person might do. Answers what came of it. */
  async function act(ours: Awaited<ReturnType<typeof ourTables>>): Promise<string> {
    // Those with a god can do more.
    const all = [...ours.accountOf.values()];
    const godly = all.filter((_, i) => hasGod(head(), [...ours.accountOf.keys()][i]!));
    const userId = pick(godly.length && random() < 0.7 ? godly : all);
    const own = WALLETS.filter((wallet) => ours.accountOf.get(wallet) === userId);
    const name = pick(NAMES);
    const who = own.map((wallet) => Number(wallet)).join("+");
    const roll = random();
    if (roll < 0.2) {
      const address = random() < 0.3 ? pick(own) : undefined;
      const { kind } = await takeName({ db, chain: reader, userId, name, address });
      count(`take: ${kind}`);
      return `${who} takes ${name}: ${kind}`;
    }
    if (roll < 0.23) return `${who} gives ${name} up: ${await dropName(db, userId, name)}`;
    if (roll < 0.45) {
      const able = own.filter((wallet) => hasGod(head(), wallet));
      const wallet = able.length && random() < 0.8 ? pick(able) : pick(own);
      const result = await allowOnEns({ db, chain: reader, userId, name, wallet });
      if (result.kind === "allowed")
        vouchers.push({ name, wallet, deadline: result.deadline.getTime() });
      count(`voucher: ${result.kind}`);
      return `${who} asks a voucher for ${name} and ${Number(wallet)}: ${result.kind}`;
    }
    if (roll < 0.65) {
      const usable = vouchers.filter(
        ({ wallet, deadline }) => deadline >= Date.now() && hasGod(head(), wallet),
      );
      if (!usable.length) return "";
      const voucher = usable.at(random() < 0.6 ? -1 : 0)!;
      const before = head().ens.get(voucher.name);
      if (before && before !== voucher.wallet && hasGod(head(), before)) return "";
      mine(({ ens }) => {
        for (const [old, holder] of ens) if (holder === voucher.wallet) ens.delete(old);
        ens.set(voucher.name, voucher.wallet);
      });
      count(before && before !== voucher.wallet ? "claim from another wallet" : "claim");
      return `${Number(voucher.wallet)} puts ${voucher.name} on ENS`;
    }
    if (roll < 0.68) {
      const there = pick([...head().ens.keys()]);
      if (!there) return "";
      mine(({ ens }) => ens.delete(there));
      return `${there} is taken off ENS`;
    }
    if (roll < 0.8) {
      const god = pick(GODS);
      const to = random() < 0.25 ? SHOP : pick(WALLETS);
      mine(({ gods }) => {
        gods[god] = to;
      });
      return `god ${god} goes to ${Number(to)}`;
    }
    if (roll < 0.9) {
      const wallet = pick(WALLETS.filter((address) => !ours.accountOf.has(address)));
      if (!wallet) return "";
      if (random() < 0.3) {
        await findOrCreateUser(db, wallet);
        return `${Number(wallet)} signs in`;
      }
      return `${who} adds ${Number(wallet)}: ${await addWallet(db, userId, wallet)}`;
    }
    const onEns = own.filter((address) => [...head().ens.values()].includes(address));
    const wallet = onEns.length && random() < 0.6 ? pick(onEns) : pick(own);
    const result = await removeWallet(db, userId, wallet);
    count(`remove: ${result}`);
    return `${who} removes ${Number(wallet)}: ${result}`;
  }

  let nextJob = Date.now() + JOB_EVERY;
  async function pass(ms: number) {
    const until = Date.now() + ms;
    while (nextJob <= until) {
      vi.setSystemTime(nextJob);
      const before = await ourTables();
      await followEns(db, reader);
      const after = await ourTables();
      for (const { name, address } of after.held)
        if (before.held.find((row) => row.name === name)?.address !== address) {
          const wasLeft = before.vouchers.some(
            (row) => row.name === name && row.wallet === address && !row.takesOver,
          );
          count(wasLeft ? "name went along with a wallet" : "name was taken over on ENS");
        }
      nextJob += JOB_EVERY;
    }
    vi.setSystemTime(until);
  }

  for (const wallet of WALLETS.slice(0, 3)) await findOrCreateUser(db, wallet);
  for (let step = 0; step < steps && !broken.length; step++) {
    const before = await ourTables();
    const block = head();
    const did = (await Promise.all(Array.from({ length: atOnce }, () => act(before)))).filter(
      Boolean,
    );
    log.push(did.join(" | "));
    const after = await ourTables();

    const namesOf = (tables: typeof after, person: string) =>
      tables.held.filter((row) => tables.person(row.address) === person).map((row) => row.name);
    for (const person of new Set(after.held.map((row) => after.person(row.address)))) {
      const theirs = namesOf(after, person);
      // Wallets that have a name already can join an account that has one.
      const joined = did.some((what) => what.endsWith("added"));
      if (theirs.length > Math.max(1, namesOf(before, person).length) && !joined)
        broken.push(`One person got ${theirs.join()}`);
    }
    for (const userId of new Set(before.accountOf.values()))
      if (![...after.accountOf.values()].includes(userId))
        broken.push("Nobody can sign in to an account any more");
    for (const { name } of after.held)
      if (after.resting.some((row) => row.name === name))
        broken.push(`${name} has a holder and rests`);
    for (const [name, holder] of head().ens)
      if (!after.vouchers.some((row) => row.name === name && row.wallet === holder))
        broken.push(`We do not know that ${name} is on ENS`);
    for (const person of new Set(after.resting.map((row) => after.person(row.address))))
      if (after.resting.filter((row) => after.person(row.address) === person).length > RESTING)
        broken.push("Too many names rest for one person");

    // When something else changed at the same time, there is no telling what was right.
    const calm = !did.some((what) => /^god|added$|removed$|signs in$/.test(what));
    for (const { name, address } of calm ? after.held : []) {
      const last = before.held.find((row) => row.name === name);
      if (last && after.person(last.address) === after.person(address)) continue;
      const isTheirs = (wallet: Address) => after.person(wallet) === after.person(address);
      const recent = chain.filter(
        ({ time }, i) =>
          (chain[i + 1]?.time ?? Infinity) >= Date.now() - MAX_BEHIND_MS && time >= 0,
      );
      const theirsOnEns = recent.some(({ ens }) => isTheirs(ens.get(name) ?? SHOP));
      const usable = vouchers.find(
        (voucher) =>
          voucher.name === name && voucher.deadline >= Date.now() && !isTheirs(voucher.wallet),
      );
      if (usable && !theirsOnEns)
        broken.push(
          `${name} went to ${Number(address)}, but ${Number(usable.wallet)} can claim it`,
        );
      const rested = before.resting.find(
        (row) => row.name === name && row.freeAt.getTime() > Date.now(),
      );
      const keeper = last ?? rested;
      if (!keeper || isTheirs(keeper.address) || theirsOnEns) continue;
      const keptAlong = recent.every(({ gods }) =>
        gods.some((wallet) => before.person(wallet) === before.person(keeper.address)),
      );
      if (keptAlong && block === head())
        broken.push(`${name} was taken from ${Number(keeper.address)}, who has a god`);
    }
    if (random() < 0.25) await pass(random() * 25 * MINUTE);
    // The minutes around the end of a voucher are when it is easy to get things wrong.
    const next = Math.min(...vouchers.map((row) => row.deadline).filter((end) => end > Date.now()));
    if (next < Infinity && random() < 0.1) await pass(next - Date.now() - random() * MINUTE);
    else if (random() < 0.2) await pass(random() * 2 * MINUTE);
  }

  // Once nothing happens any more, all is as on ENS.
  await pass(90 * MINUTE);
  const { held, vouchers: left, person } = await ourTables();
  for (const [name, holder] of head().ens) {
    const here = held.find((row) => row.name === name);
    if (here && person(here.address) !== person(holder))
      broken.push(`${name} is ${Number(here.address)}'s here and ${Number(holder)}'s on ENS`);
    if (here) count("ends with one person here and on ENS");
  }
  if (left.some((row) => row.checkAt !== null || row.takesOver))
    broken.push("Some vouchers were never settled");
  return { log, broken, counts };
}
