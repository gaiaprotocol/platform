import {
  type Abi,
  type Address,
  BaseError,
  type ContractFunctionParameters,
  ContractFunctionRevertedError,
  type Hex,
  type TransactionReceipt,
} from "viem";
import { waitForTransactionReceipt } from "viem/actions";
import type { Config, Connector } from "wagmi";
import {
  connect,
  getConnection,
  reconnect,
  simulateContract,
  switchChain,
  writeContract,
} from "wagmi/actions";
import { mainnet } from "wagmi/chains";
import { disconnectWallet } from "./connect.ts";
import { declined } from "./declined.ts";
import { sameAddress, shortAddress } from "./format.ts";

const holds = (config: Config, wallet: Address) =>
  getConnection(config).addresses?.some((address) => sameAddress(address, wallet)) ?? false;

/**
 * Whether this wallet can be used right away. A connection does not outlast its page, so the
 * wallet app that was used last is asked again. That opens nothing for the person to answer.
 */
export async function isConnected(config: Config, wallet: Address): Promise<boolean> {
  if (getConnection(config).status !== "connected") {
    const last = await config.storage?.getItem("recentConnectorId");
    const connector = config.connectors.find(({ id }) => id === last);
    if (connector) await reconnect(config, { connectors: [connector] });
  }
  return holds(config, wallet);
}

/** Connects through this wallet app, and insists on this one of its wallets. */
export async function connectAs(config: Config, connector: Connector, wallet: Address) {
  // Connecting afresh makes browser wallets ask which of their accounts to use.
  await disconnectWallet(config);
  await connect(config, { connector });
  if (holds(config, wallet)) return;
  const other = getConnection(config).address;
  throw new Error(
    `${other ? `This is ${shortAddress(other)}. ` : ""}Pick ${shortAddress(wallet)} in your wallet app and try again.`,
  );
}

/** Something a contract on Ethereum is asked to do. */
export type ContractCall = ContractFunctionParameters<Abi, "nonpayable">;

/**
 * Has a connected wallet send a transaction on Ethereum, and waits until it is in a block.
 * It is tried out first, so that nobody is asked to pay for one that cannot work.
 */
export async function transact(
  config: Config,
  wallet: Address,
  call: ContractCall,
  /** Runs once the wallet has sent it. */
  sent?: (hash: Hex) => void,
): Promise<TransactionReceipt> {
  const chainId = mainnet.id;
  if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId });
  const { request } = await simulateContract(config, { ...call, account: wallet, chainId });
  const hash = await writeContract(config, request);
  sent?.(hash);
  let replaced = false;
  const receipt = await waitForTransactionReceipt(config.getClient({ chainId }), {
    hash,
    // For as long as the page is open.
    timeout: 0,
    // Wallets can speed a transaction up, which is fine, or cancel it with another one.
    onReplaced: ({ reason }) => {
      replaced = reason !== "repriced";
    },
  });
  if (replaced) throw new Error("Your wallet canceled this transaction. Nothing has changed.");
  if (receipt.status === "reverted")
    throw new Error("The transaction failed on Ethereum. Nothing has changed but the fee.");
  return receipt;
}

/** Why a transaction did not go through. `reasons` has words for the contract's own errors. */
export function whyNot(error: unknown, reasons: Record<string, string> = {}): string {
  if (declined(error)) return "The wallet did not send it. Nothing has changed.";
  if (!(error instanceof BaseError))
    return error instanceof Error ? error.message : "That did not work. Try again.";
  const refusal = error.walk((cause) => cause instanceof ContractFunctionRevertedError);
  const name =
    refusal instanceof ContractFunctionRevertedError ? refusal.data?.errorName : undefined;
  return (name && reasons[name]) || error.shortMessage;
}
