import { contracts } from "@gaiaprotocol/chains";
import { type Address, createPublicClient, erc721Abi, fallback, type Hex, http } from "viem";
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
}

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
};
