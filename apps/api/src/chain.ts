import { contracts } from "@gaiaprotocol/chains";
import { ensNodeOf, gaiaNamesAbi } from "@gaiaprotocol/chains/ens";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  erc721Abi,
  fallback,
  type Hex,
  http,
  parseAbiItem,
  zeroAddress,
} from "viem";
import { base, mainnet } from "viem/chains";

const clients = {
  [mainnet.id]: createPublicClient({
    chain: mainnet,
    transport: fallback([
      http("https://ethereum-rpc.publicnode.com"),
      http("https://eth.drpc.org"),
    ]),
  }),
  [base.id]: createPublicClient({
    chain: base,
    transport: fallback([
      http("https://mainnet.base.org"),
      http("https://base-rpc.publicnode.com"),
    ]),
  }),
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

/** What the API asks the chain. Tests replace it. */
export interface ChainReader {
  /** Checks signatures of smart contract wallets (ERC-1271), deployed or not (ERC-6492). */
  verifyContractSignature(args: {
    chainId: LoginChainId;
    address: Address;
    message: string;
    signature: Hex;
  }): Promise<boolean>;
  /** How many of The Gods these wallets hold together. */
  countGods(addresses: Address[]): Promise<number>;
  /** Who holds a god right now; null when the token does not exist. */
  ownerOf(tokenId: number): Promise<Address | null>;
  /** What ENS has for each of these names; null for a name that is not there. */
  ensRecords(names: string[]): Promise<(EnsRecord | null)[]>;
  /** The newest block that has enough confirmations to rely on. */
  safeBlock(): Promise<bigint>;
  /** Transfers of The Gods in these blocks, oldest first. */
  transfers(fromBlock: bigint, toBlock: bigint): Promise<Transfer[]>;
}

const ethereum = clients[mainnet.id];

export const chainReader: ChainReader = {
  verifyContractSignature: ({ chainId, ...rest }) => clients[chainId].verifyMessage(rest),
  async countGods(addresses) {
    const balances = await clients[mainnet.id].multicall({
      allowFailure: false,
      contracts: addresses.map((address) => ({
        address: contracts.gods.address,
        abi: erc721Abi,
        functionName: "balanceOf" as const,
        args: [address] as const,
      })),
    });
    return Number(balances.reduce((sum, balance) => sum + balance, 0n));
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
  async ensRecords(names) {
    const records = await ethereum.multicall({
      allowFailure: false,
      contracts: names.map((name) => ({
        address: contracts.names.address,
        abi: gaiaNamesAbi,
        functionName: "recordOf" as const,
        args: [ensNodeOf(name)] as const,
      })),
    });
    return records.map(([holder, , live]) =>
      holder === zeroAddress ? null : { holder: holder.toLowerCase() as Address, live },
    );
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
