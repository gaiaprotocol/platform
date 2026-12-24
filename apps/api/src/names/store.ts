import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Address } from "viem";
import type { ChainReader } from "../chain.ts";
import { ensNames, givenUpNames, names, wallets } from "../db/schema.ts";

/** How long a name rests after its holder gave it up, so that nobody can step into their shoes at once. */
export const REST_MS = 30 * 24 * 60 * 60 * 1000;

/** Why a name cannot become someone's, or cannot go on ENS. */
export type Refusal =
  | { kind: "taken" }
  | { kind: "resting"; freeAt: Date }
  | { kind: "reserved" }
  | { kind: "no-god" }
  | { kind: "chain-down" }
  | { kind: "not-your-wallet" }
  | { kind: "wallet-has-name" }
  | { kind: "changed-meanwhile" }
  /** Someone else has a voucher for it, which they can use until freeAt. */
  | { kind: "claiming"; freeAt: Date }
  /** Another wallet has it on ENS and a god to go with it, so nobody can change it but that wallet. */
  | { kind: "on-ens"; holder: Address }
  /**
   * Someone without a god left it on ENS, where it would answer for them again if they bought
   * one. So it has to be taken over there, with a transaction, and is theirs here after that.
   */
  | { kind: "replace-on-ens" };

/** The wallets of a person, oldest first. */
export async function walletsOf(db: DrizzleD1Database, userId: string): Promise<Address[]> {
  const mine = await db
    .select({ address: wallets.address })
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .orderBy(asc(wallets.createdAt));
  return mine.map((wallet) => wallet.address);
}

/** Every wallet on the account that has this one, or the wallet alone when nobody has signed in with it yet. */
export async function walletsBehind(db: DrizzleD1Database, address: Address): Promise<Address[]> {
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

export type Found = Awaited<ReturnType<typeof find>>;

/** All we have on a name: who holds it, who gave it up if it is still resting, and whether it may be on ENS. */
export async function find(db: DrizzleD1Database, name: string) {
  const [held, givenUp, ens] = await db.batch([
    db.select().from(names).where(eq(names.name, name)),
    db
      .select()
      .from(givenUpNames)
      .where(and(eq(givenUpNames.name, name), gt(givenUpNames.freeAt, new Date()))),
    db.select().from(ensNames).where(eq(ensNames.name, name)),
  ]);
  return { held: held[0], givenUp: givenUp[0], ens: ens[0] };
}

export const rowsOf = (db: DrizzleD1Database, userId: string) =>
  db
    .select({ name: names.name, address: names.address, createdAt: names.createdAt })
    .from(names)
    .innerJoin(wallets, eq(wallets.address, names.address))
    .where(eq(wallets.userId, userId))
    .orderBy(asc(names.createdAt));

/** Until when someone who is not among these wallets may still put the name on ENS. */
export const claimedUntil = (ens: Found["ens"], mine: Address[]): Date | undefined =>
  ens?.voucherUntil && ens.voucherUntil > new Date() && !mine.includes(ens.wallet)
    ? ens.voucherUntil
    : undefined;

/**
 * What keeps a person from a name that is not theirs, if anything does. It asks the chain at
 * this very moment, and throws when the chain does not answer.
 */
export async function whatStops(args: {
  db: DrizzleD1Database;
  chain: ChainReader;
  name: string;
  mine: Address[];
  found: Found;
}): Promise<Refusal | undefined> {
  const { db, chain, name, mine } = args;
  const { held, givenUp, ens } = args.found;
  const record = ens && (await chain.ensRecords([name]))[0];
  const theirsOnEns = record && mine.includes(record.holder);
  // They took it over on ENS already. They got the voucher because nobody with a god had it.
  if (theirsOnEns && ens.takesOver && mine.includes(ens.wallet)) return;

  /** The person who can still keep others from the name. */
  const before = held ?? givenUp;
  const fromSomeoneElse = before !== undefined && !mine.includes(before.address);
  if (fromSomeoneElse && (await chain.countGods(await walletsBehind(db, before.address))) > 0)
    return held || !givenUp ? { kind: "taken" } : { kind: "resting", freeAt: givenUp.freeAt };

  const freeAt = claimedUntil(ens, mine);
  if (freeAt) return { kind: "claiming", freeAt };
  if (record && !theirsOnEns)
    return record.live ? { kind: "on-ens", holder: record.holder } : { kind: "replace-on-ens" };
}

/** SQLite refused a change because of a rule of the table, and the whole batch with it. */
export const brokeRule = (error: unknown): boolean =>
  error instanceof Error && (/constraint failed/i.test(error.message) || brokeRule(error.cause));

/** Lets a name rest. */
export const rest = (db: DrizzleD1Database, name: string, address: Address) => {
  const freeAt = new Date(Date.now() + REST_MS);
  return db
    .insert(givenUpNames)
    .values({ name, address, freeAt })
    .onConflictDoUpdate({ target: givenUpNames.name, set: { address, freeAt } });
};

/**
 * Makes a name someone's, in place of the one they have. Whether they may have it has to be
 * settled before. Answers false when something changed in the meantime; then nothing happened.
 */
export async function handOver(args: {
  db: DrizzleD1Database;
  userId: string;
  name: string;
  /** Who holds it now, as far as we saw. */
  held: Found["held"];
  /** Whether it comes from someone who could have kept it with a god. */
  takenOver: boolean;
  /** The wallet it should point to: by default the one their name points to now. */
  wanted: Address | undefined;
  /** The wallet it points to when they have no name yet. */
  otherwise: Address;
}): Promise<boolean> {
  const { db, userId, name, held, takenOver, wanted } = args;
  const current = await rowsOf(db, userId);
  const replaced = current.find((row) => row.address === wanted) ?? current[0];
  const address = wanted ?? replaced?.address ?? args.otherwise;
  const others = current.length - (replaced ? 1 : 0);
  const now = Date.now();
  const deleteRow = (row: { name: string; address: Address }) =>
    db.delete(names).where(and(eq(names.name, row.name), eq(names.address, row.address)));
  const mine = sql`SELECT address FROM wallets WHERE user_id = ${userId}`;
  /*
   * Everything happens or nothing does. If the account changed since we looked, such as
   * in another tab, the address below comes out as null, which the table refuses. That
   * is what keeps one person from ending up with two new names. The same goes for a name
   * that someone else got a voucher for a moment ago.
   */
  const insert = db.insert(names).select(sql`
SELECT ${name} AS name, CASE WHEN
    ${address} IN (${mine})
    AND (SELECT count(*) FROM names WHERE address IN (${mine})) = ${others}
    AND NOT EXISTS (
      SELECT 1 FROM ens_names
      WHERE name = ${name} AND voucher_until > ${now} AND wallet NOT IN (${mine})
    )
  THEN ${address} END AS address, ${now} AS created_at, ${takenOver ? now : null} AS taken_over_at`);
  try {
    await db.batch([
      db.delete(givenUpNames).where(eq(givenUpNames.name, name)),
      ...(held ? [deleteRow(held)] : []),
      ...(replaced ? [deleteRow(replaced), rest(db, replaced.name, replaced.address)] : []),
      insert,
      db.update(ensNames).set({ takesOver: false }).where(eq(ensNames.name, name)),
    ]);
  } catch (error) {
    if (brokeRule(error)) return false;
    throw error;
  }
  return true;
}
