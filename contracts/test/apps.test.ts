import { claimVoucher, ensNodeOf, gaiaNamesAbi } from "@gaiaprotocol/chains/ens";
import {
  type Address,
  BaseError,
  ContractFunctionRevertedError,
  namehash,
  toFunctionSignature,
  zeroAddress,
} from "viem";
import { mainnet } from "viem/chains";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compiled } from "../deploy/compiled.ts";
import { type LocalChain, startChain } from "./chain.ts";

const gaiaNames = compiled("GaiaNames");

describe("what our apps know about GaiaNames.sol", () => {
  // Names of parameters may differ. What goes over the wire may not.
  const wire = (item: (typeof gaiaNames.abi)[number]) => ({
    type: item.type,
    signature: "name" in item ? toFunctionSignature({ ...item, type: "function" } as never) : "",
    mutability: "stateMutability" in item ? item.stateMutability : undefined,
    outputs: "outputs" in item ? item.outputs.map((output) => output.type) : undefined,
  });

  it.each(gaiaNamesAbi.map((item) => [`${item.type} ${item.name}`, item] as const))(
    "%s is as compiled",
    (_, item) => {
      expect(gaiaNames.abi.map(wire)).toContainEqual(wire(item));
    },
  );
});

describe("a voucher of the API", () => {
  let chain: LocalChain;
  let gods: Address;
  let names: Address;
  let api: Awaited<ReturnType<LocalChain["wallet"]>>;

  beforeAll(async () => {
    chain = await startChain();
    api = await chain.wallet();
    const deployer = await chain.wallet();
    const deploy = async (args: { abi: any; bytecode: any; args: unknown[] }) => {
      const hash = await chain.client.deployContract({ ...args, account: deployer });
      const { contractAddress } = await chain.client.waitForTransactionReceipt({ hash });
      return contractAddress!;
    };
    gods = await deploy({ ...compiled("Setup", "Gods"), args: [] });
    names = await deploy({
      ...gaiaNames,
      args: [gods, namehash("gaiaprotocol.eth"), zeroAddress, api.address, deployer.address],
    });
  });
  afterAll(() => chain?.stop());

  async function holder() {
    const wallet = await chain.wallet();
    const hash = await chain.client.writeContract({
      account: wallet,
      address: gods,
      abi: compiled("Setup", "Gods").abi,
      functionName: "mint",
      args: [wallet.address],
    });
    await chain.client.waitForTransactionReceipt({ hash });
    return wallet;
  }

  async function claim(label: string, wallet: Awaited<ReturnType<typeof holder>>) {
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const voucher = await api.signTypedData(
      claimVoucher({ chain: mainnet, address: names }, { label, holder: wallet.address, deadline }),
    );
    const { request } = await chain.client.simulateContract({
      account: wallet,
      address: names,
      abi: gaiaNamesAbi,
      functionName: "claim",
      args: [label, wallet.address, deadline, voucher],
    });
    await chain.client.waitForTransactionReceipt({
      hash: await chain.client.writeContract(request),
    });
  }

  it.each(["athena", "아테나", "a🦉b"])("puts %s on ENS", async (label) => {
    const wallet = await holder();
    await claim(label, wallet);
    const read = { address: names, abi: gaiaNamesAbi } as const;
    expect(
      await chain.client.readContract({
        ...read,
        functionName: "recordOf",
        args: [ensNodeOf(label)],
      }),
    ).toEqual([wallet.address, wallet.address, true]);
    expect(
      await chain.client.readContract({
        ...read,
        functionName: "labelOf",
        args: [wallet.address],
      }),
    ).toBe(label);
  });

  it("does not take a name from a holder, and says who that is", async () => {
    const first = await holder();
    await claim("ares", first);
    const failure = await claim("ares", await holder()).catch((error: unknown) => error);
    const reverted = (failure as BaseError).walk(
      (cause) => cause instanceof ContractFunctionRevertedError,
    ) as ContractFunctionRevertedError;
    expect(reverted.data).toMatchObject({ errorName: "NameHeld", args: [first.address] });
  });
});
