import { and, asc, eq, gt, type SQL, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Address } from "viem";
import type { ChainReader, EnsRecord } from "../chain.ts";
import { ensVouchers, givenUpNames, names, wallets } from "../db/schema.ts";

/** How long a name rests after its holder gave it up, so that nobody can step into their shoes at once. */
export const REST_MS = 30 * 24 * 60 * 60 * 1000;
/** How many names rest for one person, so that nobody can keep many away from others with one god. */
export const RESTING = 5;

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

/** The wallets of an account, as a subquery. */
export const walletsOn = (userId: string): SQL =>
  sql`SELECT address FROM wallets WHERE user_id = ${userId}`;

/**
 * Every wallet on the account that has this one, or the wallet alone when nobody has signed in
 * with it yet, as a subquery.
 */
export const walletsWith = (address: Address): SQL => sql`
SELECT address FROM wallets WHERE user_id = (SELECT user_id FROM wallets WHERE address = ${address})
UNION SELECT ${address}`;

/** The wallets of a person, oldest first. */
export async function walletsOf(db: DrizzleD1Database, userId: string): Promise<Address[]> {
  const mine = await db
    .select({ address: wallets.address })
    .from(wallets)
    .where(eq(wallets.userId, userId))
    .orderBy(asc(wallets.createdAt));
  return mine.map((wallet) => wallet.address);
}

export async function walletsBehind(db: DrizzleD1Database, address: Address): Promise<Address[]> {
  const found = await db.all<{ address: Address }>(walletsWith(address));
  return found.map((wallet) => wallet.address);
}

export type Found = Awaited<ReturnType<typeof find>>;

/** All we have on a name: who holds it, who gave it up if it is still resting, and our vouchers for it. */
export async function find(db: DrizzleD1Database, name: string) {
  const [held, givenUp, vouchers] = await db.batch([
    db.select().from(names).where(eq(names.name, name)),
    db
      .select()
      .from(givenUpNames)
      .where(and(eq(givenUpNames.name, name), gt(givenUpNames.freeAt, new Date()))),
    db.select().from(ensVouchers).where(eq(ensVouchers.name, name)),
  ]);
  return { held: held[0], givenUp: givenUp[0], vouchers };
}

/** The names of these wallets, a subquery, oldest first. */
export const namesOf = (db: DrizzleD1Database, theirs: SQL) =>
  db
    .select({ name: names.name, address: names.address, createdAt: names.createdAt })
    .from(names)
    .where(sql`${names.address} IN (${theirs})`)
    .orderBy(asc(names.createdAt));

/** Until when a wallet that is not among these may still put the name on ENS. */
export function claimedUntil(vouchers: Found["vouchers"], mine: Address[]): Date | undefined {
  const others = vouchers.filter(({ wallet }) => !mine.includes(wallet));
  const last = Math.max(...others.map(({ until }) => until.getTime()));
  return last > Date.now() ? new Date(last) : undefined;
}

/** What Ethereum says about a name at the moment that someone wants it. */
export interface Asked {
  /** Whether the wallets of the person who asks hold a god. */
  godMode: boolean;
  /** Whether whoever had the name last does, and it is someone else. Then it is still theirs. */
  kept: boolean;
  /** Who has the name on ENS. */
  record: EnsRecord | null;
}

/** Asks Ethereum about a name, all at once. Throws when it does not answer. */
export async function ask(args: {
  db: DrizzleD1Database;
  chain: ChainReader;
  name: string;
  found: Found;
  /** The wallets of the person who asks, and those of them that need a god. */
  mine: Address[];
  wallets: Address[];
}): Promise<Asked> {
  const { db, chain, name, found, mine } = args;
  const before = found.held ?? found.givenUp;
  const others =
    before && !mine.includes(before.address) ? await walletsBehind(db, before.address) : [];
  const { gods, records } = await chain.readNow({ people: [args.wallets, others], names: [name] });
  const [ours = 0, theirs = 0] = gods;
  return { godMode: ours > 0, kept: theirs > 0, record: records[0] ?? null };
}

/**
 * Whether a person was the first to take a name over on ENS that someone left there, so that it
 * only has to become theirs here.
 */
export const wasFirst = ({ vouchers }: Found, mine: Address[], { record }: Asked): boolean =>
  record !== null &&
  mine.includes(record.holder) &&
  vouchers.some((row) => row.takesOver && row.wallet === record.holder);

/** What keeps a person from a name that is not theirs, if anything does. */
export function whatStops(found: Found, mine: Address[], asked: Asked): Refusal | undefined {
  const { held, givenUp, vouchers } = found;
  const { kept, record } = asked;
  // They got the voucher because nobody with a god had it.
  if (wasFirst(found, mine, asked)) return;
  if (kept)
    return held || !givenUp ? { kind: "taken" } : { kind: "resting", freeAt: givenUp.freeAt };
  // What someone left there goes to whoever is first to take it over there.
  if (record && !mine.includes(record.holder))
    return record.live ? { kind: "on-ens", holder: record.holder } : { kind: "replace-on-ens" };
  const freeAt = claimedUntil(vouchers, mine);
  if (freeAt) return { kind: "claiming", freeAt };
}

/** SQLite refused a change because of a rule of the table, and the whole batch with it. */
export const brokeRule = (error: unknown): boolean =>
  error instanceof Error && (/constraint failed/i.test(error.message) || brokeRule(error.cause));

/**
 * Takes a name from the person with these wallets and lets it rest for them, if it is theirs when
 * this runs. What rests for them beyond the last few becomes free.
 */
export function letGo(db: DrizzleD1Database, name: string, theirs: SQL) {
  const isTheirs = sql`${names.name} = ${name} AND ${names.address} IN (${theirs})`;
  return [
    db
      .insert(givenUpNames)
      .select(sql`
SELECT name, address, ${Date.now() + REST_MS} AS free_at FROM names WHERE ${isTheirs}`)
      .onConflictDoUpdate({
        target: givenUpNames.name,
        set: { address: sql`excluded.address`, freeAt: sql`excluded.free_at` },
      }),
    db.delete(givenUpNames).where(sql`${givenUpNames.address} IN (${theirs}) AND name NOT IN (
      SELECT name FROM given_up_names WHERE address IN (${theirs})
      ORDER BY free_at DESC LIMIT ${RESTING})`),
    db.delete(names).where(isTheirs).returning({ name: names.name }),
  ] as const;
}

/**
 * Makes a name someone's, mostly in place of the one they have. Whether they may have it has to
 * be settled before. Answers false when something changed in the meantime; then nothing happened.
 */
export async function handOver(args: {
  db: DrizzleD1Database;
  name: string;
  /** The wallets of whoever gets it, as a subquery. */
  theirs: SQL;
  /** Who holds it now, as far as we saw. */
  held: Found["held"];
  /** Whether it comes straight from someone else. */
  takenOver: boolean;
  /** The wallet it should point to: by default the one their name points to now. */
  wanted?: Address | undefined;
  /** The wallet it points to when they have no name yet. */
  otherwise: Address;
  /** Whether they keep the names they have, because one of their wallets came with this one. */
  onTop?: boolean;
  /** Their wallet that has it on ENS, if one does. */
  onEnsWith?: Address | undefined;
  /** Whether they were the first to take it over there. Then the vouchers of others are worthless. */
  first?: boolean;
}): Promise<boolean> {
  const { db, name, theirs, held, takenOver, wanted, onEnsWith } = args;
  const { onTop = false, first = false } = args;
  const current = await namesOf(db, theirs);
  const replaced = onTop
    ? undefined
    : (current.find((row) => row.address === wanted) ?? current[0]);
  const address = wanted ?? replaced?.address ?? args.otherwise;
  const others = current.length - (replaced ? 1 : 0);
  const now = Date.now();
  const deleteRow = (row: { name: string; address: Address }) =>
    db.delete(names).where(and(eq(names.name, row.name), eq(names.address, row.address)));
  /*
   * Everything happens or nothing does. If the account changed since we looked, such as
   * in another tab, the address below comes out as null, which the table refuses. That
   * is what keeps one person from ending up with two new names. The same goes for a name
   * that someone else got a voucher for a moment ago, or that is on ENS with a wallet that
   * just left.
   */
  const isStillRight = and(
    sql`${address} IN (${theirs})`,
    sql`(SELECT count(*) FROM names WHERE address IN (${theirs})) = ${others}`,
    onEnsWith ? sql`${onEnsWith} IN (${theirs})` : undefined,
    first
      ? undefined
      : sql`NOT EXISTS (
        SELECT 1 FROM ens_vouchers
        WHERE name = ${name} AND until > ${now} AND wallet NOT IN (${theirs})
      )`,
  );
  const insert = db.insert(names).select(sql`
SELECT ${name} AS name, CASE WHEN ${isStillRight} THEN ${address} END AS address,
  ${now} AS created_at, ${takenOver ? now : null} AS taken_over_at`);
  try {
    await db.batch([
      db.delete(givenUpNames).where(eq(givenUpNames.name, name)),
      ...(held ? [deleteRow(held)] : []),
      // It is the same name when another tab was faster.
      ...(replaced?.name === name ? [deleteRow(replaced)] : []),
      ...(replaced && replaced.name !== name ? letGo(db, replaced.name, theirs) : []),
      insert,
      // Those of others can no longer be used, and the name is not on ENS with their wallets.
      db
        .delete(ensVouchers)
        .where(sql`name = ${name} AND wallet NOT IN (${theirs}) AND until <= ${now}`),
      db
        .update(ensVouchers)
        .set({ takesOver: false })
        .where(sql`name = ${name} AND wallet IN (${theirs})`),
    ]);
  } catch (error) {
    if (brokeRule(error)) return false;
    throw error;
  }
  return true;
}
