import {
  type Address,
  custom,
  encodeErrorResult,
  type Hex,
  parseAbi,
  UserRejectedRequestError,
} from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Config, createConfig, createConnector } from "wagmi";
import { connect } from "wagmi/actions";
import { mainnet } from "wagmi/chains";
import { type ContractCall, transact, whyNot } from "../src/transact.ts";

const wallet: Address = "0x1111222233334444555566667777888899990000";
const contract: Address = "0x9999888877776666555544443333222211110000";
const hash: Hex = `0x${"ab".repeat(32)}`;
const otherHash: Hex = `0x${"cd".repeat(32)}`;
const abi = parseAbi(["function leave(string why)", "error Closed()"]);
/** With a word in it that wallets use when someone says no. */
const call: ContractCall = { address: contract, abi, functionName: "leave", args: ["cancel"] };

/** What Ethereum and the wallet do in a test. */
let world: {
  /** A busy node still tells which block is the newest, but nothing else. */
  node: "fine" | "busy" | "gone";
  /** The transaction that got into a block. */
  mined: { hash: Hex; to: Address; input: Hex; status: Hex } | null;
  refuses: boolean;
  wallet: () => Promise<Hex>;
};
let block = 100;

const transaction = (over: object = {}) => ({
  hash,
  from: wallet,
  to: contract,
  input: "0x1234",
  nonce: "0x7",
  value: "0x0",
  gas: "0x5208",
  type: "0x2",
  maxFeePerGas: "0x1",
  maxPriorityFeePerGas: "0x1",
  chainId: "0x1",
  blockHash: null,
  blockNumber: null,
  transactionIndex: null,
  ...over,
});

const node = custom({
  async request({ method, params }: { method: string; params: unknown[] }) {
    if (world.node === "gone") throw new Error("Failed to fetch");
    if (world.node === "busy" && method !== "eth_blockNumber") throw new Error("Too many requests");
    const { mined } = world;
    switch (method) {
      case "eth_chainId":
        return "0x1";
      case "eth_blockNumber":
        block += 1;
        return `0x${block.toString(16)}`;
      case "eth_call":
        if (!world.refuses) return "0x";
        throw Object.assign(new Error("execution reverted"), {
          code: 3,
          data: encodeErrorResult({ abi, errorName: "Closed" }),
        });
      case "eth_getTransactionByHash":
        return transaction();
      case "eth_getTransactionReceipt":
        return mined && mined.hash === params[0]
          ? { transactionHash: mined.hash, status: mined.status, blockNumber: "0x65", logs: [] }
          : null;
      case "eth_getBlockByNumber":
        return { number: params[0], transactions: mined ? [transaction(mined)] : [] };
      default:
        throw new Error(`Not expected: ${method}`);
    }
  },
});

const app = createConnector(() => ({
  id: "test",
  name: "Test",
  type: "test",
  connect: async () => ({ accounts: [wallet], chainId: 1 }) as never,
  disconnect: async () => undefined,
  getAccounts: async () => [wallet],
  getChainId: async () => 1,
  getProvider: async () => ({
    request: async ({ method }: { method: string }) => {
      if (method === "eth_sendTransaction") return world.wallet();
      if (method === "eth_chainId") return "0x1";
      return [wallet];
    },
  }),
  isAuthorized: async () => true,
  onAccountsChanged: () => undefined,
  onChainChanged: () => undefined,
  onDisconnect: () => undefined,
}));

let config: Config;
beforeEach(async () => {
  vi.useFakeTimers();
  world = { node: "fine", mined: null, refuses: false, wallet: async () => hash };
  config = createConfig({
    chains: [mainnet],
    connectors: [app],
    multiInjectedProviderDiscovery: false,
    transports: { [mainnet.id]: () => node({ retryCount: 0 }) },
  });
  await connect(config, { connector: config.connectors[0]! });
});
afterEach(() => vi.useRealTimers());

const minutes = (count: number) => vi.advanceTimersByTimeAsync(count * 60_000);
const mine = (over: object = {}) => {
  world.mined = { hash, to: contract, input: "0x1234", status: "0x1", ...over };
};
/** What the page would say in the end. */
const outcome = (sent?: (hash: Hex) => void) =>
  transact(config, wallet, call, sent).then(
    () => "went through",
    (error: unknown) => whyNot(error, { Closed: "The gate is closed." }),
  );

describe("sending a transaction", () => {
  it("waits until it is in a block, however long that takes", async () => {
    const sent = vi.fn();
    const said = outcome(sent);
    await minutes(30);
    expect(sent).toHaveBeenCalledExactlyOnceWith(hash);
    mine();
    await minutes(1);
    expect(await said).toBe("went through");
  });

  it.each(["busy", "gone"] as const)("goes on waiting while the node is %s", async (trouble) => {
    const said = outcome(() => (world.node = trouble));
    await minutes(3);
    mine();
    world.node = "fine";
    await minutes(1);
    expect(await said).toBe("went through");
  });

  it("says when it failed there", async () => {
    const said = outcome();
    mine({ status: "0x0" });
    await minutes(1);
    expect(await said).toContain("failed on Ethereum");
  });

  it("is fine with a wallet that sends it again for a higher fee", async () => {
    const said = outcome();
    await minutes(1);
    mine({ hash: otherHash });
    await minutes(1);
    expect(await said).toBe("went through");
  });

  it("says when the wallet canceled it later", async () => {
    const said = outcome();
    await minutes(1);
    mine({ hash: otherHash, to: wallet, input: "0x" });
    await minutes(1);
    expect(await said).toBe("Your wallet canceled this transaction. Nothing has changed.");
  });

  it("says when the person did not want it", async () => {
    world.wallet = async () => {
      throw new UserRejectedRequestError(new Error("User rejected the request."));
    };
    expect(await outcome()).toBe("The wallet did not send it. Nothing has changed.");
  });

  it("does not blame the person for other troubles of the wallet", async () => {
    world.wallet = async () => {
      throw new Error("Not enough ETH for the fee");
    };
    const said = await outcome();
    expect(said).not.toContain("did not send it");
  });

  it("does not bother the wallet with one that cannot work", async () => {
    world.refuses = true;
    const asked = vi.fn(world.wallet);
    world.wallet = asked;
    expect(await outcome()).toBe("The gate is closed.");
    expect(asked).not.toHaveBeenCalled();
  });
});
