import { contracts } from "@gaiaprotocol/chains";
import { ENS_PARENT, ensRegistry } from "@gaiaprotocol/chains/ens";
import {
  type Address,
  BaseError,
  concat,
  ContractFunctionRevertedError,
  encodeDeployData,
  encodeFunctionData,
  getCreate2Address,
  type Hex,
  namehash,
  parseAbi,
  type PublicClient,
  zeroHash,
} from "viem";
import { compiled } from "./compiled.ts";

/** A transaction for a maintainer to look at and sign. */
export interface Transaction {
  to: Address;
  data: Hex;
}

/** Deploys whatever it is sent, to an address that follows from the code alone (CREATE2). */
const DEPLOYER: Address = "0x4e59b44847b379578588920cA78FbF26c0B4956C";

const root = namehash(ENS_PARENT);
const ens = {
  address: ensRegistry,
  abi: parseAbi([
    "function owner(bytes32 node) view returns (address)",
    "function resolver(bytes32 node) view returns (address)",
    "function setResolver(bytes32 node, address resolver)",
  ]),
} as const;

/** Whoever owns gaiaprotocol.eth on ENS, and what answers for it now. */
export async function ensState(client: PublicClient) {
  const [owner, resolver] = await Promise.all([
    client.readContract({ ...ens, functionName: "owner", args: [root] }),
    client.readContract({ ...ens, functionName: "resolver", args: [root] }),
  ]);
  return { owner, resolver };
}

/**
 * What has the records of gaiaprotocol.eth itself, when this resolver answers for it. A GaiaNames
 * from before only passes them on.
 */
async function rootResolverOf(client: PublicClient, resolver: Address): Promise<Address> {
  try {
    return await client.readContract({
      address: resolver,
      abi: parseAbi(["function rootResolver() view returns (address)"]),
      functionName: "rootResolver",
    });
  } catch (error) {
    // Other resolvers do not know the question. Anything else is the network.
    if (
      error instanceof BaseError &&
      error.walk((cause) => cause instanceof ContractFunctionRevertedError)
    )
      return resolver;
    throw error;
  }
}

/**
 * The first transaction: puts the contract on Ethereum. Any wallet can send it, and nothing
 * uses the contract yet. The owner of gaiaprotocol.eth becomes the owner of the contract.
 * @param signer The address of the key that Gaia's API signs vouchers with.
 */
export async function deployNames(client: PublicClient, signer: Address) {
  const { owner, resolver } = await ensState(client);
  const rootResolver = await rootResolverOf(client, resolver);
  const bytecode = encodeDeployData({
    ...compiled("GaiaNames"),
    args: [contracts.gods.address, root, rootResolver, signer, owner],
  });
  return {
    address: getCreate2Address({ from: DEPLOYER, salt: zeroHash, bytecode }),
    transaction: { to: DEPLOYER, data: concat([zeroHash, bytecode]) } satisfies Transaction,
  };
}

/**
 * The second transaction: lets a resolver answer for gaiaprotocol.eth and the names under it.
 * Only the owner of gaiaprotocol.eth can send it. The same transaction with the resolver from
 * before undoes it: the names stop answering, and their records stay in the contract.
 */
export function answerWith(resolver: Address): Transaction {
  return {
    to: ensRegistry,
    data: encodeFunctionData({
      abi: ens.abi,
      functionName: "setResolver",
      args: [root, resolver],
    }),
  };
}
