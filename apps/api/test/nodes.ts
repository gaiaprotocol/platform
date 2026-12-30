import { contracts } from "@gaiaprotocol/chains";
import { type Address, encodeEventTopics, erc721Abi, numberToHex, zeroAddress } from "viem";
import { expect, vi } from "vitest";

/** The most blocks that each public node reads at once. We found out by asking, in December 2026. */
export const LIMITS: Record<string, bigint> = {
  "mainnet.gateway.tenderly.co": 1_500n,
  "ethereum-rpc.publicnode.com": 2_000n,
  "eth.drpc.org": 100n,
};
/** The newest block that every node has, and the newest one that we rely on. */
export const HEAD = 100_000n;
export const SAFE = HEAD - 12n;
/** Whoever got the gods in these tests. */
export const ALICE: Address = "0x00000000000000000000000000000000000000A1";

/** Something that a node was asked. */
export interface Asked {
  host: string;
  method: string;
  /** The first and last block, when it was about transfers. */
  blocks?: [bigint, bigint];
}

const [transfer, from, to] = encodeEventTopics({
  abi: erc721Abi,
  eventName: "Transfer",
  args: { from: zeroAddress, to: ALICE },
});
/** ALICE gets a god in every block, with the number of that block, so that every gap shows. */
const logsOf = ([first, last]: [bigint, bigint]) =>
  Array.from({ length: Number(last - first) + 1 }, (_, i) => first + BigInt(i)).map((block) => ({
    address: contracts.gods.address,
    topics: [transfer, from, to, numberToHex(block, { size: 32 })],
    data: "0x",
    blockNumber: numberToHex(block),
    removed: false,
  }));

/**
 * Plays the public nodes of Ethereum. `answers` says whether a node answers what it is asked. If
 * not, it wants to be left alone for a quarter of an hour, which is what they do when they are busy.
 * Returns what they were asked.
 */
export function playNodes(
  answers: (asked: Asked, before: Asked[]) => boolean,
  { minutesBehind = () => 0 }: { minutesBehind?: (host: string) => number } = {},
) {
  const all: Asked[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { host } = new URL(String(url));
    const { id, method, params } = JSON.parse(String(init?.body));
    const asked: Asked = { host, method };
    if (method === "eth_getLogs")
      asked.blocks = [BigInt(params[0].fromBlock), BigInt(params[0].toBlock)];
    const isAnswered = answers(asked, [...all]);
    all.push(asked);
    const refuse = (status: number, message: string) =>
      Response.json(
        { jsonrpc: "2.0", id, error: { code: 35, message } },
        { status, headers: { "retry-after": "900" } },
      );
    if (!isAnswered) return refuse(429, "You reached the rate limit");
    const limit = LIMITS[host] ?? expect.fail(`How many blocks does ${host} read at once?`);
    if (asked.blocks && asked.blocks[1] - asked.blocks[0] >= limit)
      return refuse(400, `Ranges over ${limit} blocks are not supported`);
    const made = Math.floor(Date.now() / 1000) - 60 * minutesBehind(host);
    const result = asked.blocks
      ? logsOf(asked.blocks)
      : { number: numberToHex(HEAD), timestamp: numberToHex(made), transactions: [] };
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  return all;
}
