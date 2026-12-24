import { contracts } from "@gaiaprotocol/chains";
import { type Claim, claimVoucher } from "@gaiaprotocol/chains/ens";
import { and, asc, eq, lt, or, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Address, Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { ChainReader } from "../chain.ts";
import { ensNames, wallets } from "../db/schema.ts";
import { isReserved } from "./rules.ts";
import {
  claimedUntil,
  find,
  handOver,
  type Refusal,
  walletsBehind,
  walletsOf,
  whatStops,
} from "./store.ts";

/*
 * A name goes on ENS with a transaction of its holder's own wallet, which the GaiaNames
 * contract lets through when it comes with a voucher from us. From then on only that wallet
 * can change what the name answers. We cannot, so we ask Ethereum before we let anyone else
 * have a name that may be there: a name never means one person here and another on ENS.
 */

/** How long a wallet has to send its transaction. */
const VOUCHER_MS = 60 * 60 * 1000;
/** Time for a transaction of the last minute to be seen by every node that we may ask. */
const MARGIN_MS = 5 * 60 * 1000;
/** Vouchers looked at in one run of the job. Each takes a few queries, and a run can make 50. */
const PER_RUN = 5;

/** The contract checks this signature. It counts for one name, one wallet and one hour. */
export const signVoucher = (key: Hex, claim: Claim): Promise<Hex> =>
  privateKeyToAccount(key).signTypedData(claimVoucher(contracts.names, claim));

/**
 * Lets a wallet put a name on ENS: the name of its account, or one whose last holder sold
 * every god but left it there. Until the voucher has run out, nobody else can have the name.
 */
export async function allowOnEns(args: {
  db: DrizzleD1Database;
  chain: ChainReader;
  userId: string;
  name: string;
  /** The wallet that will send the transaction. It needs a god of its own. */
  wallet: Address;
}): Promise<
  { kind: "allowed"; deadline: Date } | { kind: "no-god-here" | "not-your-name" } | Refusal
> {
  const { db, chain, userId, name } = args;
  const wallet = args.wallet.toLowerCase() as Address;
  const mine = await walletsOf(db, userId);
  if (!mine.includes(wallet)) return { kind: "not-your-wallet" };
  const found = await find(db, name);
  const isMine = found.held !== undefined && mine.includes(found.held.address);
  if (!isMine && isReserved(name)) return { kind: "reserved" };
  try {
    if ((await chain.countGods([wallet])) === 0) return { kind: "no-god-here" };
    if (isMine) {
      const freeAt = claimedUntil(found.ens, mine);
      if (freeAt) return { kind: "claiming", freeAt };
      const record = found.ens && (await chain.ensRecords([name]))[0];
      if (record?.live && record.holder !== wallet)
        return { kind: "on-ens", holder: record.holder };
    } else {
      const refusal = await whatStops({ db, chain, name, mine, found });
      if (refusal?.kind !== "replace-on-ens") return refusal ?? { kind: "not-your-name" };
    }
  } catch {
    return { kind: "chain-down" };
  }

  const now = Date.now();
  const deadline = new Date(now + VOUCHER_MS);
  const seenHolder = found.held?.address ?? null;
  // Nothing is written if the name went to someone else since we looked.
  const saved = await db.run(sql`
INSERT INTO ens_names (name, wallet, voucher_until, takes_over)
SELECT ${name}, ${wallet}, ${deadline.getTime() + MARGIN_MS}, ${isMine ? 0 : 1}
WHERE (SELECT user_id FROM wallets WHERE address = ${wallet}) = ${userId}
  AND (SELECT address FROM names WHERE name = ${name}) IS ${seenHolder}
  AND NOT EXISTS (
    SELECT 1 FROM ens_names
    WHERE name = ${name} AND voucher_until > ${now}
      AND wallet NOT IN (SELECT address FROM wallets WHERE user_id = ${userId})
  )
ON CONFLICT (name) DO UPDATE SET
  wallet = excluded.wallet, voucher_until = excluded.voucher_until, takes_over = excluded.takes_over`);
  return saved.meta.changes ? { kind: "allowed", deadline } : { kind: "changed-meanwhile" };
}

/**
 * Looks at what came of the vouchers. Someone who took a name over on ENS gets it here too,
 * in case their browser did not come back to say so. Names that never got there are forgotten.
 */
export async function followEns(db: DrizzleD1Database, chain: ChainReader) {
  const now = new Date();
  const due = await db
    .select()
    .from(ensNames)
    .where(or(eq(ensNames.takesOver, true), lt(ensNames.voucherUntil, now)))
    .orderBy(asc(ensNames.voucherUntil))
    .limit(PER_RUN);
  if (!due.length) return;
  const records = await chain.ensRecords(due.map((row) => row.name));
  for (const [i, row] of due.entries()) {
    const record = records[i];
    if (record && row.takesOver && (await takenOver(db, row, record.holder))) continue;
    if (!row.voucherUntil || row.voucherUntil >= now) continue;
    // Unless they got another voucher since.
    const same = and(eq(ensNames.name, row.name), eq(ensNames.voucherUntil, row.voucherUntil));
    await (record
      ? db.update(ensNames).set({ voucherUntil: null, takesOver: false }).where(same)
      : db.delete(ensNames).where(same));
  }
}

/** Whether the voucher was used, and the name is theirs here too now. */
async function takenOver(
  db: DrizzleD1Database,
  row: { name: string; wallet: Address },
  holder: Address,
): Promise<boolean> {
  const theirs = await walletsBehind(db, row.wallet);
  if (!theirs.includes(holder)) return false;
  const account = await db.select().from(wallets).where(eq(wallets.address, row.wallet)).get();
  if (!account) return false;
  const { held } = await find(db, row.name);
  return handOver({
    db,
    userId: account.userId,
    name: row.name,
    held,
    takenOver: true,
    wanted: undefined,
    otherwise: row.wallet,
  });
}
