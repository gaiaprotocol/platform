import type { ChainReader } from "../chain.ts";

export const OWNERS_JOB = "owners";

/** Sets owners from a JSON list of [tokenId, owner] pairs, in one statement. */
const UPDATE_OWNERS = `
UPDATE gods SET owner = json_extract(change.value, '$[1]')
FROM json_each(?) AS change
WHERE gods.token_id = json_extract(change.value, '$[0]')`;
/** Blocks read in one run: about seven hours of Ethereum, so a job that fell behind catches up quickly. */
const MAX_BLOCKS = 2_000n;

/**
 * Copies holders from the chain by reading Transfer events since the last run.
 * The starting point comes from scripts/snapshot-owners.ts. Owners and the block
 * reached are written in one transaction, so a failed run simply repeats.
 */
export async function followTransfers(d1: D1Database, chain: ChainReader) {
  const job = await d1
    .prepare("SELECT block FROM jobs WHERE name = ?")
    .bind(OWNERS_JOB)
    .first<{ block: number | null }>();
  if (job?.block == null)
    throw new Error("The owners job has no starting block; run scripts/snapshot-owners.ts");
  const fromBlock = BigInt(job.block) + 1n;
  const safe = await chain.safeBlock();
  if (safe < fromBlock) return { changed: 0, block: job.block };
  const toBlock = safe < fromBlock + MAX_BLOCKS - 1n ? safe : fromBlock + MAX_BLOCKS - 1n;

  const owners = new Map<number, string>();
  for (const transfer of await chain.transfers(fromBlock, toBlock)) {
    owners.set(transfer.tokenId, transfer.to.toLowerCase());
  }
  await d1.batch([
    d1.prepare(UPDATE_OWNERS).bind(JSON.stringify([...owners])),
    d1
      .prepare("UPDATE jobs SET block = ?, finished_at = ? WHERE name = ?")
      .bind(Number(toBlock), Date.now(), OWNERS_JOB),
  ]);
  return { changed: owners.size, block: Number(toBlock) };
}
