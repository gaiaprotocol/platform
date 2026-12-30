import { contracts } from "@gaiaprotocol/chains";
import { ensNodeOf, gaiaNamesAbi } from "@gaiaprotocol/chains/ens";
import {
  type Address,
  BaseError,
  type ContractFunctionParameters,
  ContractFunctionRevertedError,
  createPublicClient,
  erc721Abi,
  fallback,
  type Hex,
  http,
  multicall3Abi,
  parseAbiItem,
  zeroAddress,
} from "viem";
import { base, mainnet } from "viem/chains";

/** Public nodes, in the order in which we ask them. */
const NODES = {
  [mainnet.id]: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
  [base.id]: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
};
/**
 * Nodes that we ask for transfers, with the most blocks that each of them reads at once. More than
 * two, because all of them turn a Worker away at times: they count requests by address, and it has
 * its addresses in common with the Workers of many others.
 */
const TRANSFER_NODES = [
  { url: "https://mainnet.gateway.tenderly.co", span: 1_500n },
  { url: "https://ethereum-rpc.publicnode.com", span: 2_000n },
  { url: "https://eth.drpc.org", span: 100n },
];
/** Someone is waiting for most answers, so the next node gets its turn soon. */
const TIMEOUT_MS = 5_000;

const anyNode = (urls: string[]) =>
  fallback(
    urls.map((url) => http(url, { timeout: TIMEOUT_MS })),
    // Nobody is asked a second time. Before that, viem waits for as long as the last node wants to
    // be left alone (Retry-After), and that can be longer than the 15 minutes a job may take.
    { retryCount: 0 },
  );
const clients = {
  [mainnet.id]: createPublicClient({ chain: mainnet, transport: anyNode(NODES[mainnet.id]) }),
  [base.id]: createPublicClient({ chain: base, transport: anyNode(NODES[base.id]) }),
};

/** Blocks to wait before trusting a transfer, so that a reorganized chain cannot leave a wrong owner behind. */
const CONFIRMATIONS = 12n;
/**
 * How often one node is asked for transfers in a row. A run has 10 ms of CPU. Even the node with the
 * smallest steps gets through 100 minutes of Ethereum with this, and a run comes every ten minutes.
 */
const STEPS = 5;

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
);

export interface Transfer {
  tokenId: number;
  to: Address;
}

/** Who has a name on ENS. */
export interface EnsRecord {
  /** The wallet that put it there, in lowercase. */
  holder: Address;
  /** Whether that wallet has a god. Without one the name answers nothing. */
  live: boolean;
}

export type LoginChainId = keyof typeof clients;
export const isLoginChain = (id: number | undefined): id is LoginChainId =>
  id !== undefined && id in clients;

/** What Ethereum says at this moment. */
export interface Now {
  /** How many of The Gods each group of wallets holds. */
  gods: number[];
  /** What ENS has for each name; null for one that is not there. */
  records: (EnsRecord | null)[];
}

/** What the API asks the chain. Tests replace it. */
export interface ChainReader {
  /** Checks signatures of smart contract wallets (ERC-1271), deployed or not (ERC-6492). */
  verifyContractSignature(args: {
    chainId: LoginChainId;
    address: Address;
    message: string;
    signature: Hex;
  }): Promise<boolean>;
  /** Everything that decides who may have a name, as of one block of the last minutes. */
  readNow(about: { people?: Address[][]; names?: string[] }): Promise<Now>;
  /** Who holds a god right now; null when the token does not exist. */
  ownerOf(tokenId: number): Promise<Address | null>;
  /**
   * Transfers of The Gods after this block, oldest first, and the block they were read up to. That
   * is the same block when nothing new is safe to read, and not the newest one when there is much.
   */
  transfersAfter(block: bigint): Promise<{ transfers: Transfer[]; block: bigint }>;
}

/**
 * How old the newest block of a node may be. Ethereum makes one every 12 seconds. It has to be
 * less than the time that names/ens.ts leaves after a voucher ran out.
 */
export const MAX_BEHIND_MS = 3 * 60 * 1000;

/**
 * Asks one node after another until one answers that keeps up with the chain. One that fell
 * behind answers like any other, but with who had what some time ago.
 */
export async function askUpToDate<Node, Answer extends { timestamp: bigint }>(
  nodes: Node[],
  ask: (node: Node) => Promise<Answer>,
): Promise<Answer> {
  let failure: unknown;
  for (const node of nodes) {
    try {
      const answer = await ask(node);
      const behind = Date.now() - Number(answer.timestamp) * 1000;
      if (behind <= MAX_BEHIND_MS) return answer;
      failure = new Error(`A node of Ethereum is ${Math.round(behind / 60_000)} minutes behind`);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

const ethereum = clients[mainnet.id];
const nodeAt = (url: string) =>
  createPublicClient({
    chain: mainnet,
    transport: http(url, { timeout: TIMEOUT_MS, retryCount: 0 }),
  });
const ethereumNodes = NODES[mainnet.id].map(nodeAt);
const transferNodes = TRANSFER_NODES.map(({ url, span }) => ({ node: nodeAt(url), span }));

export const chainReader: ChainReader = {
  verifyContractSignature: ({ chainId, ...rest }) => clients[chainId].verifyMessage(rest),
  async readNow({ people = [], names = [] }) {
    const wallets = people.flat();
    const questions: ContractFunctionParameters[] = [
      {
        address: mainnet.contracts.multicall3.address,
        abi: multicall3Abi,
        functionName: "getCurrentBlockTimestamp",
      },
      ...wallets.map((wallet) => ({
        address: contracts.gods.address,
        abi: erc721Abi,
        functionName: "balanceOf",
        args: [wallet],
      })),
      ...names.map((name) => ({
        address: contracts.names.address,
        abi: gaiaNamesAbi,
        functionName: "recordOf",
        args: [ensNodeOf(name)],
      })),
    ];
    const { answers } = await askUpToDate(ethereumNodes, async (node) => {
      // Never in several requests: their answers could come from different blocks.
      const [timestamp, ...answers] = await node.multicall({
        allowFailure: false,
        batchSize: 0,
        contracts: questions,
      });
      return { timestamp: timestamp as bigint, answers };
    });
    const balances = (answers.slice(0, wallets.length) as bigint[]).map(Number);
    const records = answers.slice(wallets.length) as [Address, Address, boolean][];
    return {
      gods: people.map((theirs) =>
        balances.splice(0, theirs.length).reduce((sum, balance) => sum + balance, 0),
      ),
      records: records.map(([holder, , live]) =>
        holder === zeroAddress ? null : { holder: holder.toLowerCase() as Address, live },
      ),
    };
  },
  async ownerOf(tokenId) {
    try {
      return await ethereum.readContract({
        address: contracts.gods.address,
        abi: erc721Abi,
        functionName: "ownerOf",
        args: [BigInt(tokenId)],
      });
    } catch (error) {
      // The contract refuses tokens that do not exist. Anything else is the network.
      const reverted =
        error instanceof BaseError &&
        error.walk((cause) => cause instanceof ContractFunctionRevertedError);
      if (reverted) return null;
      throw error;
    }
  },
  transfersAfter: (after) =>
    askUpToDate(transferNodes, async ({ node, span }) => {
      // The same node says how far there is to read. Another one may not have those blocks yet, and
      // would answer that nothing happened in them.
      // Not getBlockNumber: viem puts it only once for all who ask at the same time. That can be
      // another run of this Worker, and when that one is ended, the answer never gets here.
      const { number, timestamp } = await node.getBlock();
      const safe = number - CONFIRMATIONS;
      const transfers: Transfer[] = [];
      let block = after;
      for (let step = 0; step < STEPS && block < safe; step++) {
        const toBlock = safe - block > span ? block + span : safe;
        try {
          const logs = await node.getLogs({
            address: contracts.gods.address,
            event: transferEvent,
            fromBlock: block + 1n,
            toBlock,
            strict: true,
          });
          for (const { args } of logs)
            transfers.push({ tokenId: Number(args.tokenId), to: args.to });
        } catch (error) {
          if (step === 0) throw error;
          // What it told us before counts all the same. The next run goes on from there.
          break;
        }
        block = toBlock;
      }
      return { timestamp, transfers, block };
    }),
};
