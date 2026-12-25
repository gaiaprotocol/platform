import { contracts } from "@gaiaprotocol/chains";
import { type Claim, claimVoucher, fitsOnEns } from "@gaiaprotocol/chains/ens";
import { and, asc, eq, gt, inArray, lte, ne, or, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { ChainReader } from "../chain.ts";
import { ensVouchers, names, wallets } from "../db/schema.ts";
import { isReserved } from "./rules.ts";
import {
  ask,
  type Asked,
  find,
  handOver,
  type Refusal,
  walletsOf,
  walletsWith,
  whatStops,
} from "./store.ts";

/*
 * A name goes on ENS with a transaction of its holder's own wallet, which the GaiaNames
 * contract lets through when it comes with a voucher from us. From then on only that wallet
 * can change what the name answers, and we cannot. So that a name never means one person here
 * and another on ENS, we ask Ethereum before anyone gets it here, and follow what it says.
 */

/** How long a wallet has to send its transaction. */
const VOUCHER_MS = 60 * 60 * 1000;
/** Time for a transaction of the last minute to be seen by every node that we may ask. */
const MARGIN_MS = 5 * 60 * 1000;
/** Names that one wallet can be putting on ENS at once. Most of them nobody else can have then. */
const VOUCHERS = 3;

/** The contract checks this signature. It counts for one name, one wallet and one hour. */
export const signVoucher = (key: Hex, claim: Claim): Promise<Hex> =>
  privateKeyToAccount(key).signTypedData(claimVoucher(contracts.names, claim));

/**
 * Lets a wallet put a name on ENS: the name of its account, or one whose last holder sold
 * every god but left it there. Several people may try to get one of those. The contract gives
 * it to the first, and we follow. If it were kept for one of them here, that person could keep
 * it from everyone by asking again and again, without ever sending a transaction.
 */
export async function allowOnEns(args: {
  db: DrizzleD1Database;
  chain: ChainReader;
  userId: string;
  name: string;
  /** The wallet that will send the transaction. It needs a god of its own. */
  wallet: Address;
}): Promise<
  | { kind: "allowed"; deadline: Date }
  | { kind: "no-god-here" | "not-your-name" | "too-long" }
  | { kind: "too-many"; freeAt: Date }
  | Refusal
> {
  const { db, chain, userId, name } = args;
  const wallet = args.wallet.toLowerCase() as Address;
  const mine = await walletsOf(db, userId);
  if (!mine.includes(wallet)) return { kind: "not-your-wallet" };
  if (!fitsOnEns(name)) return { kind: "too-long" };
  const found = await find(db, name);
  const isMine = found.held !== undefined && mine.includes(found.held.address);
  if (!isMine && isReserved(name)) return { kind: "reserved" };
  const others = await db
    .select({ until: ensVouchers.until })
    .from(ensVouchers)
    .where(
      and(
        eq(ensVouchers.wallet, wallet),
        ne(ensVouchers.name, name),
        gt(ensVouchers.until, new Date()),
      ),
    )
    .orderBy(asc(ensVouchers.until));
  if (others.length >= VOUCHERS && others[0]) return { kind: "too-many", freeAt: others[0].until };

  let asked: Asked;
  try {
    asked = await ask({ db, chain, name, found, mine, wallets: [wallet] });
  } catch {
    return { kind: "chain-down" };
  }
  if (!asked.godMode) return { kind: "no-god-here" };
  const { record } = asked;
  if (isMine) {
    if (record?.live && record.holder !== wallet) return { kind: "on-ens", holder: record.holder };
  } else {
    const refusal = whatStops(found, mine, asked);
    if (refusal?.kind !== "replace-on-ens") return refusal ?? { kind: "not-your-name" };
  }

  const now = Date.now();
  const deadline = new Date(now + VOUCHER_MS);
  const until = deadline.getTime() + MARGIN_MS;
  const seenHolder = found.held?.address ?? null;
  // Nothing is written if the name went to someone else since we looked.
  const saved = await db.run(sql`
INSERT INTO ens_vouchers (name, wallet, until, takes_over, check_at)
SELECT ${name}, ${wallet}, ${until}, ${isMine ? 0 : 1}, ${isMine ? until : now}
WHERE (SELECT user_id FROM wallets WHERE address = ${wallet}) = ${userId}
  AND (SELECT address FROM names WHERE name = ${name}) IS ${seenHolder}
  AND (
    SELECT count(*) FROM ens_vouchers WHERE wallet = ${wallet} AND name <> ${name} AND until > ${now}
  ) < ${VOUCHERS}
ON CONFLICT (name, wallet) DO UPDATE
SET until = excluded.until, takes_over = excluded.takes_over, check_at = excluded.check_at`);
  return saved.meta.changes ? { kind: "allowed", deadline } : { kind: "changed-meanwhile" };
}

/**
 * For when a wallet leaves its account: has the job look at the names it may have on ENS, and at
 * those that leave with it. Not at once, so that nodes have caught up with what it did just now,
 * such as taking a name off ENS to leave it with the account.
 */
export const watchAgain = (db: DrizzleD1Database, wallet: Address) =>
  db
    .update(ensVouchers)
    .set({ checkAt: new Date(Date.now() + MARGIN_MS) })
    .where(
      or(
        eq(ensVouchers.wallet, wallet),
        inArray(
          ensVouchers.name,
          db.select({ name: names.name }).from(names).where(eq(names.address, wallet)),
        ),
      ),
    );

/** One run may use 10 ms of CPU and make 50 queries. A name that changes hands takes ten. */
const NAMES_PER_RUN = 5;
const HAND_OVERS_PER_RUN = 3;

/**
 * Looks at what became of the vouchers, and has our names follow. Someone who took a name over
 * on ENS gets it here too, in case their browser did not come back to say so. And when a wallet
 * left an account, the name it has on ENS goes with it.
 */
export async function followEns(db: DrizzleD1Database, chain: ChainReader) {
  const now = new Date();
  const isDue = lte(ensVouchers.checkAt, now);
  /*
   * The names that have waited longest. They go to the back of the line before anything else
   * happens, so that nobody can hold up the names of others, not even with one that fails.
   */
  const next = db
    .select({ name: ensVouchers.name })
    .from(ensVouchers)
    .where(isDue)
    .groupBy(ensVouchers.name)
    .orderBy(sql`min(${ensVouchers.checkAt})`)
    .limit(NAMES_PER_RUN);
  const due = await db
    .update(ensVouchers)
    .set({ checkAt: now })
    .where(and(isDue, inArray(ensVouchers.name, next)))
    .returning({ name: ensVouchers.name });
  if (!due.length) return;
  const watched = [...new Set(due.map((row) => row.name))];
  const { records } = await chain.readNow({ names: watched });
  const onEns = records.flatMap((record) => (record ? [record.holder] : []));
  const isWatched = inArray(names.name, watched);
  const [held, vouchers, accounts] = await db.batch([
    db.select().from(names).where(isWatched),
    db.select().from(ensVouchers).where(inArray(ensVouchers.name, watched)),
    db
      .select({ address: wallets.address, userId: wallets.userId })
      .from(wallets)
      .where(
        or(
          inArray(wallets.address, onEns),
          inArray(
            wallets.address,
            db.select({ address: names.address }).from(names).where(isWatched),
          ),
        ),
      ),
  ]);
  const accountOf = new Map(accounts.map((wallet) => [wallet.address, wallet.userId]));
  const isOnePerson = (one: Address, other: Address) =>
    one === other || (accountOf.has(one) && accountOf.get(one) === accountOf.get(other));

  /** Names that are the same person's here and there now, with their wallet on ENS. */
  const settled: [name: string, holder: Address | null][] = [];
  let handOvers = 0;
  for (const [i, name] of watched.entries()) {
    const holder = records[i]?.holder ?? null;
    const here = held.find((row) => row.name === name);
    const ours = vouchers.filter((row) => row.name === name);
    const used = ours.find((row) => row.wallet === holder);
    // A name that nobody has here was given up by whoever has it there, unless they just took it over.
    const differs = holder && (here ? !isOnePerson(here.address, holder) : used?.takesOver);
    if (differs && !used) {
      // Not our doing, so it changes nothing here. Whoever has our key can do it.
      console.error(`${holder} has a name on ENS without a voucher of ours. Is the key safe?`);
    } else if (differs) {
      if (!used?.takesOver) {
        // The wallet left. That was a moment ago, or whoever has the name here may still get it
        // back there first.
        const isEarly = used?.checkAt && used.checkAt > now;
        if (isEarly || ours.some((row) => row !== used && row.until > now)) continue;
      }
      if (handOvers === HAND_OVERS_PER_RUN) continue;
      handOvers += 1;
      const done = await (used?.takesOver
        ? handOver({
            db,
            name,
            theirs: walletsWith(holder),
            held: here,
            takenOver: true,
            otherwise: holder,
            onEnsWith: holder,
            first: true,
          })
        : goWith(db, name, holder, here));
      if (!done) continue;
    }
    settled.push([name, holder]);
  }

  const list = JSON.stringify(settled);
  const isSettled = sql`name IN (SELECT json_extract(value, '$[0]') FROM json_each(${list}))`;
  const isOver = lte(ensVouchers.until, now);
  await db.batch([
    // Nothing can come of these any more: nobody has the name on ENS, or another wallet does.
    db.delete(ensVouchers).where(
      and(
        isSettled,
        isOver,
        sql`wallet IS NOT (
          SELECT json_extract(value, '$[1]') FROM json_each(${list})
          WHERE json_extract(value, '$[0]') = ens_vouchers.name
        )`,
      ),
    ),
    db
      .update(ensVouchers)
      .set({ checkAt: null, takesOver: false })
      .where(and(isSettled, isDue, isOver)),
    // Until it has run out, only one to take a name over can bring anything new.
    db
      .update(ensVouchers)
      .set({ checkAt: sql`${ensVouchers.until}` })
      .where(and(isSettled, isDue, eq(ensVouchers.takesOver, false))),
  ]);
}

/** Has a name go with the wallet that has it on ENS, to the account where that wallet is now. */
async function goWith(
  db: DrizzleD1Database,
  name: string,
  wallet: Address,
  held: typeof names.$inferSelect | undefined,
) {
  const theirs = walletsWith(wallet);
  // Whoever has the wallet keeps the name they have, unless there is no wallet left for this one.
  const [free] = await db.all<{ address: Address }>(sql`
SELECT address FROM (${theirs}) WHERE address NOT IN (SELECT address FROM names)
ORDER BY address <> ${wallet} LIMIT 1`);
  return handOver({
    db,
    name,
    theirs,
    held,
    takenOver: true,
    wanted: free?.address ?? wallet,
    otherwise: wallet,
    onTop: free !== undefined,
    onEnsWith: wallet,
  });
}
