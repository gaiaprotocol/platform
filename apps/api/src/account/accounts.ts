import { and, asc, eq, exists, inArray, isNull, ne, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { type Address, getAddress } from "viem";
import type { ChainReader } from "../chain.ts";
import { givenUpNames, gods, names, users, wallets } from "../db/schema.ts";
import { watchAgain } from "../names/ens.ts";

const GOD_CHECK_MAX_AGE_MS = 5 * 60 * 1000;
/** If the chain cannot be reached, an answer up to a day old still counts. */
const GOD_CHECK_GRACE_MS = 24 * 60 * 60 * 1000;
/** Every question about someone's gods goes through all of their wallets. */
const MAX_WALLETS = 20;

const key = (address: Address) => address.toLowerCase() as Address;

export interface Account {
  id: string;
  /** Checksummed, oldest first. The first one is the account's main wallet. */
  wallets: Address[];
  /** Whether the wallets hold one of The Gods. Null when we could not find out. */
  godMode: boolean | null;
}

/** The person behind a wallet. A wallet we have not seen before gets a new account. */
export async function findOrCreateUser(db: DrizzleD1Database, address: Address): Promise<string> {
  const find = () =>
    db
      .select()
      .from(wallets)
      .where(eq(wallets.address, key(address)))
      .get();
  const existing = await find();
  if (existing) return existing.userId;

  const userId = crypto.randomUUID();
  const createdAt = new Date();
  try {
    // One transaction: without the wallet there is no account either.
    await db.batch([
      db.insert(users).values({ id: userId, createdAt }),
      db.insert(wallets).values({ address: key(address), userId, createdAt }),
    ]);
    return userId;
  } catch (error) {
    // The same wallet may have signed in from two tabs at once.
    const winner = await find();
    if (winner) return winner.userId;
    throw error;
  }
}

/** Adds a wallet that nobody else has. */
export async function addWallet(
  db: DrizzleD1Database,
  userId: string,
  address: Address,
): Promise<"added" | "someone-elses" | "too-many"> {
  await db.run(sql`
INSERT INTO wallets (address, user_id, created_at)
SELECT ${key(address)}, ${userId}, ${Date.now()}
WHERE (SELECT count(*) FROM wallets WHERE user_id = ${userId}) < ${MAX_WALLETS}
ON CONFLICT DO NOTHING`);
  const wallet = await db
    .select()
    .from(wallets)
    .where(eq(wallets.address, key(address)))
    .get();
  if (!wallet) return "too-many";
  if (wallet.userId !== userId) return "someone-elses";
  await forgetGodCheck(db, userId);
  return "added";
}

/*
 * A name stays with the person when its wallet leaves the account: it moves to their
 * oldest wallet without a name. Otherwise one god could collect any number of names by
 * adding a wallet, taking a name for it and removing it again.
 */
function keepName(db: DrizzleD1Database, userId: string, address: Address) {
  const other = db
    .select({ address: wallets.address })
    .from(wallets)
    .leftJoin(names, eq(names.address, wallets.address))
    .where(and(eq(wallets.userId, userId), ne(wallets.address, address), isNull(names.name)))
    .orderBy(asc(wallets.createdAt))
    .limit(1)
    .as("other");
  return db
    .update(names)
    .set({ address: sql`${other.address}` })
    .from(other)
    .where(eq(names.address, address));
}

/** Removes a wallet. The last one stays, because it is the only way back in. */
export async function removeWallet(
  db: DrizzleD1Database,
  userId: string,
  address: Address,
): Promise<"removed" | "not-found" | "last-wallet"> {
  const leaving = key(address);
  const other = db
    .select({ address: wallets.address })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), ne(wallets.address, leaving)))
    .orderBy(asc(wallets.createdAt))
    .limit(1);
  const isMine = db
    .select({ address: wallets.address })
    .from(wallets)
    .where(and(eq(wallets.userId, userId), eq(wallets.address, leaving)));
  const found = await isMine.get();
  if (!found) return "not-found";
  const results = await db.batch([
    keepName(db, userId, leaving),
    // But a name that the wallet has on ENS goes with it, because only the wallet can change it.
    watchAgain(db, leaving),
    // The names it gave up a short while ago stay kept for the person.
    db
      .update(givenUpNames)
      .set({ address: sql`${other}` })
      .where(and(eq(givenUpNames.address, leaving), exists(other))),
    db
      .delete(wallets)
      .where(and(eq(wallets.address, leaving), eq(wallets.userId, userId), exists(other)))
      .returning(),
    forgetGodCheck(db, userId),
  ]);
  return results[3].length ? "removed" : "last-wallet";
}

/** Makes a god the face of its holder. Answers false when it is not theirs. */
export async function chooseFace(db: DrizzleD1Database, userId: string, god: number) {
  const mine = db
    .select({ address: wallets.address })
    .from(wallets)
    .where(eq(wallets.userId, userId));
  const isMine = db
    .select({ id: gods.tokenId })
    .from(gods)
    .where(and(eq(gods.tokenId, god), inArray(gods.owner, mine)));
  const chosen = await db
    .update(users)
    .set({ face: god })
    .where(and(eq(users.id, userId), exists(isMine)))
    .returning({ id: users.id });
  return chosen.length > 0;
}

const forgetGodCheck = (db: DrizzleD1Database, userId: string) =>
  db.update(users).set({ godMode: null, godCheckedAt: null }).where(eq(users.id, userId));

export async function getAccount(
  db: DrizzleD1Database,
  chain: ChainReader,
  userId: string,
): Promise<Account> {
  const mine = await db
    .select()
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .orderBy(asc(wallets.createdAt));
  const addresses = mine.map((wallet) => getAddress(wallet.address));
  return {
    id: userId,
    wallets: addresses,
    godMode: await checkGodMode(db, chain, userId, addresses),
  };
}

/** Remembers what the chain just said about God Mode. */
export const rememberGodMode = (db: DrizzleD1Database, userId: string, godMode: boolean) =>
  db.update(users).set({ godMode, godCheckedAt: new Date() }).where(eq(users.id, userId));

async function checkGodMode(
  db: DrizzleD1Database,
  chain: ChainReader,
  userId: string,
  addresses: Address[],
) {
  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  const age = Date.now() - (user?.godCheckedAt?.getTime() ?? 0);
  const known = user?.godMode ?? null;
  if (known !== null && age < GOD_CHECK_MAX_AGE_MS) return known;
  let godMode: boolean;
  try {
    const [gods = 0] = (await chain.readNow({ people: [addresses] })).gods;
    godMode = gods > 0;
  } catch {
    console.error("God Mode check: the chain did not answer");
    return age < GOD_CHECK_GRACE_MS ? known : null;
  }
  await rememberGodMode(db, userId, godMode);
  return godMode;
}
