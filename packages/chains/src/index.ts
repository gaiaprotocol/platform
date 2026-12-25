import type { Address, Chain } from "viem";
import { base, baseSepolia, mainnet } from "viem/chains";

export interface Contract {
  name: string;
  description: string;
  chain: Chain;
  address: Address;
}

/**
 * Deployed contracts. These are live and immutable on chain (proxies keep their
 * address), so an entry changes only when a new contract is deployed.
 */
export const contracts = {
  gods: {
    name: "The Gods",
    description: "Membership NFT, ERC-721",
    chain: mainnet,
    address: "0x134590ACB661Da2B318BcdE6b39eF5cF8208E372",
  },
  names: {
    name: "Gaia Names",
    description: "ENS resolver of gaiaprotocol.eth",
    chain: mainnet,
    address: "0x1A4FB87b33888D98991feE84322faD59f260DCb5",
  },
  personaFragments: {
    name: "Persona Fragments",
    description: "Social identity shares, upgradeable proxy",
    chain: base,
    address: "0x1BBadA20026b30a4527a5aFdC8bAbdc3e00aB5F0",
  },
  gaiaTestnet: {
    name: "GAIA (testnet)",
    description: "Test token, no value",
    chain: baseSepolia,
    address: "0x93255F7A6FdDcBfd3c45362788AfB836b2E32154",
  },
} as const satisfies Record<string, Contract>;

/** Block explorer page for an address on the given chain. */
export function explorerUrl(contract: Contract): string {
  const explorer = contract.chain.blockExplorers?.default.url;
  if (!explorer) throw new Error(`No block explorer configured for ${contract.chain.name}`);
  return `${explorer}/address/${contract.address}`;
}
