import { and, asc, eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { type Address, getAddress } from "viem";
import type { ChainReader } from "../chain.ts";
import { users, wallets } from "../db/schema.ts";

const GOD_CHECK_MAX_AGE_MS = 5 * 60 * 1000;
/** If the chain cannot be reached, an answer up to a day old still counts. */
const GOD_CHECK_GRACE_MS = 24 * 60 * 60 * 1000;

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

/** Adds a wallet. Answers false when it already belongs to someone else. */
export async function addWallet(
  db: DrizzleD1Database,
  userId: string,
  address: Address,
): Promise<boolean> {
  await db
    .insert(wallets)
    .values({ address: key(address), userId, createdAt: new Date() })
    .onConflictDoNothing();
  const wallet = await db
    .select()
    .from(wallets)
    .where(eq(wallets.address, key(address)))
    .get();
  if (wallet?.userId !== userId) return false;
  await forgetGodCheck(db, userId);
  return true;
}

/** Removes a wallet. The last one stays, because it is the only way back in. */
export async function removeWallet(
  db: DrizzleD1Database,
  userId: string,
  address: Address,
): Promise<"removed" | "not-found" | "last-wallet"> {
  const mine = await db.select().from(wallets).where(eq(wallets.userId, userId));
  if (!mine.some((wallet) => wallet.address === key(address))) return "not-found";
  if (mine.length === 1) return "last-wallet";
  await db
    .delete(wallets)
    .where(and(eq(wallets.address, key(address)), eq(wallets.userId, userId)));
  await forgetGodCheck(db, userId);
  return "removed";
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
  try {
    const godMode = (await chain.countGods(addresses)) > 0;
    await db.update(users).set({ godMode, godCheckedAt: new Date() }).where(eq(users.id, userId));
    return godMode;
  } catch {
    console.error("God Mode check: the chain did not answer");
    return age < GOD_CHECK_GRACE_MS ? known : null;
  }
}
