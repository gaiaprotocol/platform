import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { type Address, getAddress } from "viem";
import { rememberGodMode } from "../account/accounts.ts";
import type { ChainReader } from "../chain.ts";
import { ensVouchers, givenUpNames, gods, names, wallets } from "../db/schema.ts";
import { thumbnailUrl } from "../gods/images.ts";
import { isReserved } from "./rules.ts";
import {
  ask,
  type Asked,
  brokeRule,
  claimedUntil,
  find,
  type Found,
  handOver,
  namesOf,
  type Refusal,
  rest,
  RESTING,
  walletsBehind,
  walletsOf,
  walletsOn,
  whatStops,
} from "./store.ts";

const GODS_SHOWN = 12;
const SEARCH_RESULTS = 20;

export interface NameRecord {
  name: string;
  /** Whether someone in God Mode can take the name now. */
  available: boolean;
  /**
   * Why they cannot. "claiming": someone may be putting it on ENS right now. "on-ens": its last
   * holder gave it up here, but still has it on ENS, and a god.
   */
  reason: "taken" | "resting" | "reserved" | "claiming" | "on-ens" | null;
  /** When a resting name becomes free, or when to look again at one that is being claimed. */
  freeAt: string | null;
  /** Whether it may be on ENS. What it answers there is on Ethereum, for everyone to see. */
  ens: boolean;
  /** Null when nobody holds the name. */
  holder: {
    address: Address;
    since: string;
    /** Whether any wallet on the holder's account has a god. Without one, others may take the name. */
    godMode: boolean;
    /** Gods in this wallet alone. Other wallets of the holder stay out of sight. */
    godCount: number;
    gods: { id: number; thumbnail: string }[];
  } | null;
}

export interface MyNames {
  /** Oldest first. There is one, unless wallets that already had names joined the same account. */
  names: { name: string; address: Address; since: string }[];
  /** Names this person gave up, the last one first. Until freeAt, only they can take them. */
  givenUp: { name: string; freeAt: string }[];
  /** The one of those that others can have as soon as this person gives up one more, if any. */
  makesWay: string | null;
  /** Names they have a voucher for and may be taking over on ENS right now. */
  claiming: string[];
}

/** What anyone may know about a name. Holders of gods are as fresh as our copy of the chain. */
export async function readName(
  db: DrizzleD1Database,
  chain: ChainReader,
  name: string,
): Promise<NameRecord> {
  const found = await find(db, name);
  const { held, givenUp } = found;
  const ens = found.vouchers.length > 0;
  const nobody = { name, ens, holder: null };
  if (!held) {
    if (isReserved(name)) return { ...nobody, available: false, reason: "reserved", freeAt: null };
    const there = await freeUnlessOnEns(chain, name, found.vouchers);
    // On ENS it stays theirs for as long as they like, not just while it rests here.
    if (there.reason === "on-ens") return { ...nobody, ...there };
    if (givenUp && (await holdsGod(db, await walletsBehind(db, givenUp.address)))) {
      const freeAt = givenUp.freeAt.toISOString();
      return { ...nobody, available: false, reason: "resting", freeAt };
    }
    return { ...nobody, ...there };
  }

  const inWallet = eq(gods.owner, held.address);
  const [godMode, [counted], shown] = await Promise.all([
    walletsBehind(db, held.address).then((theirs) => holdsGod(db, theirs)),
    db.select({ gods: count() }).from(gods).where(inWallet),
    db
      .select({ id: gods.tokenId, image: gods.image })
      .from(gods)
      .where(inWallet)
      .orderBy(asc(gods.tokenId))
      .limit(GODS_SHOWN),
  ]);
  return {
    name,
    ens,
    ...(godMode || isReserved(name)
      ? { available: false, reason: "taken" as const, freeAt: null }
      : await freeUnlessOnEns(chain, name, found.vouchers)),
    holder: {
      address: getAddress(held.address),
      since: held.createdAt.toISOString(),
      godMode,
      godCount: counted?.gods ?? 0,
      gods: shown.map((god) => ({ id: god.id, thumbnail: thumbnailUrl(god.image) })),
    },
  };
}

/** Whether a name that is free here can be taken, or is still someone's on ENS. */
async function freeUnlessOnEns(
  chain: ChainReader,
  name: string,
  vouchers: Found["vouchers"],
): Promise<Pick<NameRecord, "available" | "reason" | "freeAt">> {
  const free = { available: true, reason: null, freeAt: null };
  if (!vouchers.length) return free;
  const until = claimedUntil(vouchers, []);
  const now = until
    ? { available: false, reason: "claiming" as const, freeAt: until.toISOString() }
    : free;
  // Whoever takes it over there has it here too in a moment.
  if (until && vouchers.some((row) => row.takesOver)) return now;
  try {
    const [record] = (await chain.readNow({ names: [name] })).records;
    return record?.live ? { available: false, reason: "on-ens", freeAt: null } : now;
  } catch {
    // Whoever takes the name will hear it then. This is only what we know now.
    return now;
  }
}

const holdsGod = async (db: DrizzleD1Database, addresses: Address[]) =>
  (await db
    .select({ id: gods.tokenId })
    .from(gods)
    .where(inArray(gods.owner, addresses))
    .limit(1)
    .get()) !== undefined;

/** Names with this text in them, those that start with it first. */
export async function searchNames(db: DrizzleD1Database, text: string): Promise<string[]> {
  const position = sql`instr(${names.name}, ${text})`;
  const found = await db
    .select({ name: names.name })
    .from(names)
    .where(sql`${position} > 0`)
    .orderBy(sql`${position} > 1`, sql`length(${names.name})`, asc(names.name))
    .limit(SEARCH_RESULTS);
  return found.map((row) => row.name);
}

/** The names on an account, and those that are still kept for it. */
export async function myNames(db: DrizzleD1Database, userId: string): Promise<MyNames> {
  const now = new Date();
  const [held, givenUp, claiming] = await db.batch([
    namesOf(db, walletsOn(userId)),
    db
      .select({ name: givenUpNames.name, freeAt: givenUpNames.freeAt })
      .from(givenUpNames)
      .innerJoin(wallets, eq(wallets.address, givenUpNames.address))
      .where(and(eq(wallets.userId, userId), gt(givenUpNames.freeAt, now)))
      .orderBy(desc(givenUpNames.freeAt)),
    db
      .selectDistinct({ name: ensVouchers.name })
      .from(ensVouchers)
      .innerJoin(wallets, eq(wallets.address, ensVouchers.wallet))
      .where(
        and(
          eq(wallets.userId, userId),
          eq(ensVouchers.takesOver, true),
          gt(ensVouchers.until, now),
        ),
      ),
  ]);
  return {
    names: held.map((row) => ({
      name: row.name,
      address: getAddress(row.address),
      since: row.createdAt.toISOString(),
    })),
    givenUp: givenUp.map((row) => ({ name: row.name, freeAt: row.freeAt.toISOString() })),
    makesWay: (givenUp.length >= RESTING && givenUp.at(-1)?.name) || null,
    claiming: claiming.map((row) => row.name),
  };
}

export type TakeResult = { kind: "saved" } | Refusal;

/**
 * Gives a name to a person in God Mode, in place of the one they have. A name is
 * safe from others for as long as its holder has a god in any wallet on their
 * account; that is asked of the chain at this very moment, so a name whose holder
 * sold every god can be taken at once. For a name they already hold, only the
 * wallet it points to changes.
 */
export async function takeName(args: {
  db: DrizzleD1Database;
  chain: ChainReader;
  userId: string;
  name: string;
  /** The wallet the name should point to: by default the one their name points to now, or else their first. */
  address: Address | undefined;
}): Promise<TakeResult> {
  const { db, chain, userId, name } = args;
  const mine = await walletsOf(db, userId);
  const wanted = args.address?.toLowerCase() as Address | undefined;
  const otherwise = mine[0];
  if (!otherwise || (wanted && !mine.includes(wanted))) return { kind: "not-your-wallet" };

  const found = await find(db, name);
  const { held, givenUp } = found;
  if (held && mine.includes(held.address))
    return wanted && wanted !== held.address
      ? pointName(db, userId, name, held.address, wanted)
      : { kind: "saved" };
  if (isReserved(name)) return { kind: "reserved" };

  let asked: Asked;
  try {
    asked = await ask({ db, chain, name, found, mine, wallets: mine });
  } catch {
    return { kind: "chain-down" };
  }
  await rememberGodMode(db, userId, asked.godMode);
  if (!asked.godMode) return { kind: "no-god" };
  const refusal = whatStops(found, mine, asked);
  if (refusal) return refusal;

  const before = held ?? givenUp;
  const takenOver = before !== undefined && !mine.includes(before.address);
  const theirs = walletsOn(userId);
  const done = await handOver({ db, name, theirs, held, takenOver, wanted, otherwise });
  return done ? { kind: "saved" } : { kind: "changed-meanwhile" };
}

async function pointName(
  db: DrizzleD1Database,
  userId: string,
  name: string,
  from: Address,
  to: Address,
): Promise<TakeResult> {
  const stillMine = db
    .select({ address: wallets.address })
    .from(wallets)
    .where(and(eq(wallets.address, to), eq(wallets.userId, userId)));
  try {
    const moved = await db
      .update(names)
      .set({ address: to })
      .where(and(eq(names.name, name), eq(names.address, from), sql`EXISTS ${stillMine}`))
      .returning();
    return moved.length ? { kind: "saved" } : { kind: "changed-meanwhile" };
  } catch (error) {
    if (brokeRule(error)) return { kind: "wallet-has-name" };
    throw error;
  }
}

/** Lets go of a name. Answers false when it is not on this account. */
export async function dropName(db: DrizzleD1Database, userId: string, name: string) {
  const theirs = walletsOn(userId);
  const row = (await namesOf(db, theirs)).find((mine) => mine.name === name);
  if (!row) return false;
  await db.batch([
    db.delete(names).where(and(eq(names.name, name), eq(names.address, row.address))),
    ...rest(db, row, theirs),
  ]);
  return true;
}
