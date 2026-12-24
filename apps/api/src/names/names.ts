import { and, asc, count, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { type Address, getAddress } from "viem";
import { askGodMode } from "../account/accounts.ts";
import type { ChainReader } from "../chain.ts";
import { givenUpNames, gods, names, wallets } from "../db/schema.ts";
import { thumbnailUrl } from "../gods/images.ts";
import { isReserved } from "./rules.ts";

/** How long a name rests after its holder gave it up, so that nobody can step into their shoes at once. */
export const REST_MS = 30 * 24 * 60 * 60 * 1000;
const GODS_SHOWN = 12;
const SEARCH_RESULTS = 20;

export interface NameRecord {
  name: string;
  /** Whether someone in God Mode can take the name now. */
  available: boolean;
  /** Why they cannot. */
  reason: "taken" | "resting" | "reserved" | null;
  /** When a resting name becomes free. */
  freeAt: string | null;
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
  /** Names this person gave up. Until freeAt, only they can take them. */
  givenUp: { name: string; freeAt: string }[];
}

/** Every wallet on the account that has this one, or the wallet alone when nobody has signed in with it yet. */
async function walletsBehind(db: DrizzleD1Database, address: Address): Promise<Address[]> {
  const account = db
    .select({ id: wallets.userId })
    .from(wallets)
    .where(eq(wallets.address, address));
  const found = await db
    .select({ address: wallets.address })
    .from(wallets)
    .where(inArray(wallets.userId, account));
  return found.length ? found.map((wallet) => wallet.address) : [address];
}

/** The row of a name, and who gave it up if it is still resting. */
async function find(db: DrizzleD1Database, name: string) {
  const [held, givenUp] = await db.batch([
    db.select().from(names).where(eq(names.name, name)),
    db
      .select()
      .from(givenUpNames)
      .where(and(eq(givenUpNames.name, name), gt(givenUpNames.freeAt, new Date()))),
  ]);
  return { held: held[0], givenUp: givenUp[0] };
}

/** What anyone may know about a name. Holders of gods are as fresh as our copy of the chain. */
export async function readName(db: DrizzleD1Database, name: string): Promise<NameRecord> {
  const { held, givenUp } = await find(db, name);
  const unavailable = (reason: NameRecord["reason"]) => ({ name, available: false, reason });
  if (!held) {
    if (isReserved(name)) return { ...unavailable("reserved"), freeAt: null, holder: null };
    if (givenUp && (await holdsGod(db, await walletsBehind(db, givenUp.address))))
      return { ...unavailable("resting"), freeAt: givenUp.freeAt.toISOString(), holder: null };
    return { name, available: true, reason: null, freeAt: null, holder: null };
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
  const available = !godMode && !isReserved(name);
  return {
    name,
    available,
    reason: available ? null : "taken",
    freeAt: null,
    holder: {
      address: getAddress(held.address),
      since: held.createdAt.toISOString(),
      godMode,
      godCount: counted?.gods ?? 0,
      gods: shown.map((god) => ({ id: god.id, thumbnail: thumbnailUrl(god.image) })),
    },
  };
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

const rowsOf = (db: DrizzleD1Database, userId: string) =>
  db
    .select({ name: names.name, address: names.address, createdAt: names.createdAt })
    .from(names)
    .innerJoin(wallets, eq(wallets.address, names.address))
    .where(eq(wallets.userId, userId))
    .orderBy(asc(names.createdAt));

/** The names on an account, and those that are still kept for it. */
export async function myNames(db: DrizzleD1Database, userId: string): Promise<MyNames> {
  const [held, givenUp] = await db.batch([
    rowsOf(db, userId),
    db
      .select({ name: givenUpNames.name, freeAt: givenUpNames.freeAt })
      .from(givenUpNames)
      .innerJoin(wallets, eq(wallets.address, givenUpNames.address))
      .where(and(eq(wallets.userId, userId), gt(givenUpNames.freeAt, new Date())))
      .orderBy(desc(givenUpNames.freeAt)),
  ]);
  return {
    names: held.map((row) => ({
      name: row.name,
      address: getAddress(row.address),
      since: row.createdAt.toISOString(),
    })),
    givenUp: givenUp.map((row) => ({ name: row.name, freeAt: row.freeAt.toISOString() })),
  };
}

export type TakeResult =
  | { kind: "saved" }
  | { kind: "taken" }
  | { kind: "resting"; freeAt: Date }
  | { kind: "reserved" }
  | { kind: "no-god" }
  | { kind: "chain-down" }
  | { kind: "not-your-wallet" }
  | { kind: "wallet-has-name" }
  | { kind: "changed-meanwhile" };

/** SQLite refused a change because of a rule of the table, and the whole batch with it. */
const brokeRule = (error: unknown): boolean =>
  error instanceof Error && (/constraint failed/i.test(error.message) || brokeRule(error.cause));

const giveUp = (db: DrizzleD1Database, name: string, address: Address) => {
  const freeAt = new Date(Date.now() + REST_MS);
  return db
    .insert(givenUpNames)
    .values({ name, address, freeAt })
    .onConflictDoUpdate({ target: givenUpNames.name, set: { address, freeAt } });
};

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
  const mine = (
    await db
      .select({ address: wallets.address })
      .from(wallets)
      .where(eq(wallets.userId, userId))
      .orderBy(asc(wallets.createdAt))
  ).map((wallet) => wallet.address);
  const wanted = args.address?.toLowerCase() as Address | undefined;
  if (wanted && !mine.includes(wanted)) return { kind: "not-your-wallet" };

  const { held, givenUp } = await find(db, name);
  if (held && mine.includes(held.address))
    return wanted && wanted !== held.address
      ? pointName(db, userId, name, held.address, wanted)
      : { kind: "saved" };
  if (isReserved(name)) return { kind: "reserved" };

  /** The person who can still keep others from the name. */
  const before = held ?? givenUp;
  const fromSomeoneElse = before !== undefined && !mine.includes(before.address);
  try {
    if (!(await askGodMode(db, chain, userId, mine))) return { kind: "no-god" };
    if (fromSomeoneElse && (await chain.countGods(await walletsBehind(db, before.address))) > 0)
      return held || !givenUp ? { kind: "taken" } : { kind: "resting", freeAt: givenUp.freeAt };
  } catch {
    return { kind: "chain-down" };
  }

  const current = await rowsOf(db, userId);
  const replaced = current.find((row) => row.address === wanted) ?? current[0];
  const address = wanted ?? replaced?.address ?? mine[0];
  if (!address) return { kind: "not-your-wallet" };
  const others = current.length - (replaced ? 1 : 0);
  const now = Date.now();
  const deleteRow = (row: { name: string; address: Address }) =>
    db.delete(names).where(and(eq(names.name, row.name), eq(names.address, row.address)));
  /*
   * Everything happens or nothing does. If the account changed since we looked, such as
   * in another tab, the address below comes out as null, which the table refuses. That
   * is what keeps one person from ending up with two new names.
   */
  const insert = db.insert(names).select(sql`
SELECT ${name} AS name, CASE WHEN
    EXISTS (SELECT 1 FROM wallets WHERE address = ${address} AND user_id = ${userId})
    AND (SELECT count(*) FROM names JOIN wallets USING (address) WHERE user_id = ${userId}) = ${others}
  THEN ${address} END AS address, ${now} AS created_at, ${fromSomeoneElse ? now : null} AS taken_over_at`);
  try {
    await db.batch([
      db.delete(givenUpNames).where(eq(givenUpNames.name, name)),
      ...(held ? [deleteRow(held)] : []),
      ...(replaced ? [deleteRow(replaced), giveUp(db, replaced.name, replaced.address)] : []),
      insert,
    ]);
  } catch (error) {
    if (brokeRule(error)) return { kind: "changed-meanwhile" };
    throw error;
  }
  return { kind: "saved" };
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
  const row = (await rowsOf(db, userId)).find((mine) => mine.name === name);
  if (!row) return false;
  await db.batch([
    db.delete(names).where(and(eq(names.name, name), eq(names.address, row.address))),
    giveUp(db, name, row.address),
  ]);
  return true;
}
