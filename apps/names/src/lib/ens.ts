import { contracts } from "@gaiaprotocol/chains";
import {
  ensNameOf,
  ensNodeOf,
  ensRegistry,
  fitsOnEns,
  gaiaNamesAbi,
} from "@gaiaprotocol/chains/ens";
import { type ContractFunctionParameters, erc721Abi, namehash, parseAbi, zeroAddress } from "viem";
import type { Config } from "wagmi";
import { getBytecode, getEnsName, readContract, readContracts } from "wagmi/actions";
import { base, mainnet } from "wagmi/chains";
import type { Address, Voucher } from "./names.ts";

export { ensNameOf, fitsOnEns };

/*
 * What a name answers on ENS stands on Ethereum, so the browser reads it there and not from
 * our API. Changing it takes a transaction from the wallet that put the name there.
 */

export interface EnsRecord {
  /** The wallet that put the name there. Only it can change the name. */
  holder: Address;
  /** Where the name leads. */
  target: Address;
  /** Whether it answers, which it does while the holder has a god. */
  live: boolean;
}

export interface EnsWallet {
  address: Address;
  gods: number;
  /** The name it has on ENS, without the ending. That may be another one than here. */
  name: string | null;
}

/** What Ethereum knows about a person's wallets and names. */
export interface MyEns {
  wallets: EnsWallet[];
  /** Null for a name that is not on ENS. */
  records: Record<string, EnsRecord | null>;
}

const chainId = mainnet.id;
const onNames = { address: contracts.names.address, abi: gaiaNamesAbi, chainId } as const;
const onGods = { address: contracts.gods.address, abi: erc721Abi, chainId } as const;

const RECENT_MS = 60_000;
let ours: { blockNumber: bigint; seen: number } | undefined;

/** Remembers the block of a transaction that was sent from this page. */
export function lookFrom(blockNumber: bigint) {
  ours = { blockNumber, seen: Date.now() };
}

/**
 * Right after a transaction of ours, asks for the state in its block. Public nodes learn of a
 * block at different moments, and one that is behind then refuses instead of answering with
 * what was before.
 */
const at = () =>
  ours && Date.now() - ours.seen < RECENT_MS ? { blockNumber: ours.blockNumber } : {};

const recordCall = (name: string) =>
  ({ ...onNames, functionName: "recordOf", args: [ensNodeOf(name)] }) as const;

const recordFrom = ([holder, target, live]: readonly [Address, Address, boolean]) =>
  holder === zeroAddress ? null : { holder, target, live };

/** What a name has on ENS; null when it is not there. */
export const readRecord = async (config: Config, name: string): Promise<EnsRecord | null> =>
  recordFrom(await readContract(config, { ...recordCall(name), ...at() }));

export async function readMyEns(
  config: Config,
  wallets: Address[],
  names: string[],
): Promise<MyEns> {
  const strict = { allowFailure: false, ...at() } as const;
  const [gods, labels, records] = await Promise.all([
    readContracts(config, {
      ...strict,
      contracts: wallets.map(
        (wallet) => ({ ...onGods, functionName: "balanceOf", args: [wallet] }) as const,
      ),
    }),
    readContracts(config, {
      ...strict,
      contracts: wallets.map(
        (wallet) => ({ ...onNames, functionName: "labelOf", args: [wallet] }) as const,
      ),
    }),
    readContracts(config, { ...strict, contracts: names.map(recordCall) }),
  ]);
  return {
    wallets: wallets.map((address, i) => ({
      address,
      gods: Number(gods[i] ?? 0n),
      name: labels[i] || null,
    })),
    records: Object.fromEntries(
      names.map((name, i) => {
        const record = records[i];
        return [name, record ? recordFrom(record) : null];
      }),
    ),
  };
}

/** The ENS name that other apps show for a wallet, if it chose one that leads back to it. */
export const readShownName = (config: Config, address: Address) =>
  getEnsName(config, { address, chainId, ...at() });

/** How the code of a wallet starts that has one key, and runs a contract besides (EIP-7702). */
const DELEGATION = "0xef0100";

/**
 * Whether a wallet is a contract that is on Base, but not on Ethereum. What people send it on
 * Ethereum is out of its reach, at least until it is there too.
 */
export async function isOnlyOnBase(config: Config, address: Address): Promise<boolean> {
  const [onEthereum, onBase] = await Promise.all([
    getBytecode(config, { address, chainId }),
    getBytecode(config, { address, chainId: base.id }),
  ]);
  return !onEthereum && onBase !== undefined && !onBase.startsWith(DELEGATION);
}

type NamesCall<Name extends "claim" | "point" | "release"> = ContractFunctionParameters<
  typeof gaiaNamesAbi,
  "nonpayable",
  Name
>;

/** Puts a name on ENS, in place of the one the wallet has there. */
export const claimCall = ({ name, deadline, voucher }: Voucher, target: Address) =>
  ({
    ...onNames,
    functionName: "claim",
    args: [name, target, BigInt(deadline), voucher],
  }) satisfies NamesCall<"claim">;

/** Has a name lead somewhere else. */
export const pointCall = (name: string, target: Address) =>
  ({ ...onNames, functionName: "point", args: [name, target] }) satisfies NamesCall<"point">;

/** Takes a name off ENS. */
export const releaseCall = (name: string) =>
  ({ ...onNames, functionName: "release", args: [name] }) satisfies NamesCall<"release">;

/** Has other apps show the name instead of the address of the wallet that sends this. */
export async function showNameCall(config: Config, name: string) {
  // ENS can replace the contract that keeps these, so it is looked up.
  const address = await readContract(config, {
    address: ensRegistry,
    abi: parseAbi(["function owner(bytes32 node) view returns (address)"]),
    chainId,
    functionName: "owner",
    args: [namehash("addr.reverse")],
  });
  return {
    address,
    abi: parseAbi(["function setName(string name) returns (bytes32)"]),
    functionName: "setName",
    args: [ensNameOf(name)],
  } as const;
}

/** The contract's refusals, in words for the person who pressed the button. */
export const refusals: Record<string, string> = {
  NoGod: "This wallet holds no god now.",
  NameHeld: "Another wallet has this name on ENS, and a god to go with it.",
  NotYourName: "This wallet does not have the name on ENS any more. Reload the page.",
  VoucherExpired: "That took more than an hour. Start again.",
};
