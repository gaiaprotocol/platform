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
/** Someone is waiting for most answers, so the next node gets its turn soon. */
const TIMEOUT_MS = 5_000;

const anyNode = (urls: string[]) =>
  fallback(
    urls.map((url) => http(url, { timeout: TIMEOUT_MS })),
    { retryCount: 1 },
  );
const clients = {
  [mainnet.id]: createPublicClient({ chain: mainnet, transport: anyNode(NODES[mainnet.id]) }),
  [base.id]: createPublicClient({ chain: base, transport: anyNode(NODES[base.id]) }),
};

/** Blocks to wait before trusting a transfer, so that a reorganized chain cannot leave a wrong owner behind. */
const CONFIRMATIONS = 12n;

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
  /** The newest block that has enough confirmations to rely on. */
  safeBlock(): Promise<bigint>;
  /** Transfers of The Gods in these blocks, oldest first. */
  transfers(fromBlock: bigint, toBlock: bigint): Promise<Transfer[]>;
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
const ethereumNodes = NODES[mainnet.id].map((url) =>
  createPublicClient({
    chain: mainnet,
    transport: http(url, { timeout: TIMEOUT_MS, retryCount: 0 }),
  }),
);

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
  safeBlock: async () => (await ethereum.getBlockNumber()) - CONFIRMATIONS,
  async transfers(fromBlock, toBlock) {
    const logs = await ethereum.getLogs({
      address: contracts.gods.address,
      event: transferEvent,
      fromBlock,
      toBlock,
      strict: true,
    });
    return logs.map((log) => ({ tokenId: Number(log.args.tokenId), to: log.args.to }));
  },
};
