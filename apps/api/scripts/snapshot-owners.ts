/**
 * Prints SQL that sets every god's holder as of one block and points the owners
 * job at that block. The job then follows Transfer events from there.
 *
 *   node scripts/snapshot-owners.ts > owners.sql
 *   pnpm wrangler d1 execute gaia --remote --file owners.sql
 *
 * Run it once for a new database, or again if the job ever falls hopelessly behind.
 */
import { contracts } from "@gaiaprotocol/chains";
import { TOTAL_SUPPLY } from "@gaiaprotocol/gods";
import { createPublicClient, erc721Abi, fallback, http } from "viem";
import { mainnet } from "viem/chains";

const CONFIRMATIONS = 12n;
const PAIRS_PER_STATEMENT = 1_000;

const client = createPublicClient({
  chain: mainnet,
  transport: fallback([http("https://ethereum-rpc.publicnode.com"), http("https://eth.drpc.org")]),
});

const blockNumber = (await client.getBlockNumber()) - CONFIRMATIONS;
const tokenIds = Array.from({ length: TOTAL_SUPPLY }, (_, id) => id);
const results = await client.multicall({
  blockNumber,
  batchSize: 32_768,
  contracts: tokenIds.map((id) => ({
    address: contracts.gods.address,
    abi: erc721Abi,
    functionName: "ownerOf" as const,
    args: [BigInt(id)] as const,
  })),
});

const pairs: [number, string][] = [];
results.forEach((result, id) => {
  if (result.status === "success") pairs.push([id, result.result.toLowerCase()]);
  else console.error(`God ${id}: ${result.error.name}`);
});
if (pairs.length !== TOTAL_SUPPLY)
  throw new Error(`Only ${pairs.length} of ${TOTAL_SUPPLY} owners answered`);

for (let i = 0; i < pairs.length; i += PAIRS_PER_STATEMENT) {
  const changes = JSON.stringify(pairs.slice(i, i + PAIRS_PER_STATEMENT));
  console.log(
    `UPDATE gods SET owner = json_extract(change.value, '$[1]') FROM json_each('${changes}') AS change WHERE gods.token_id = json_extract(change.value, '$[0]');`,
  );
}
console.log(
  `INSERT INTO jobs (name, block, finished_at) VALUES ('owners', ${blockNumber}, ${Date.now()}) ON CONFLICT(name) DO UPDATE SET block = excluded.block, finished_at = excluded.finished_at;`,
);
console.error(`${pairs.length} owners as of block ${blockNumber}`);
