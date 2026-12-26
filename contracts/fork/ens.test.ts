import { contracts } from "@gaiaprotocol/chains";
import {
  claimVoucher,
  ENS_PARENT,
  ensNameOf,
  ensRegistry,
  gaiaNamesAbi,
} from "@gaiaprotocol/chains/ens";
import {
  type Address,
  createPublicClient,
  encodeFunctionData,
  erc721Abi,
  type Hex,
  http,
  isAddressEqual,
  namehash,
  parseAbi,
  toCoinType,
  toHex,
} from "viem";
import { packetToBytes } from "viem/ens";
import { base, mainnet } from "viem/chains";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerWith, deployNames, ensState, type Transaction } from "../deploy/names.ts";
import { type LocalChain, startChain } from "../test/chain.ts";

/**
 * Sends the deployment to a copy of the real chain, with the real ENS and the real gods, and
 * asks for names the way wallets do. Nothing leaves this machine.
 */
const RPC = process.env.ETHEREUM_RPC_URL ?? "https://ethereum-rpc.publicnode.com";

const reverseAbi = parseAbi(["function setName(string name) returns (bytes32)"]);

type Wallet = Awaited<ReturnType<LocalChain["wallet"]>>;

let chain: LocalChain;
let owner: Address;
let before: Address;
let api: Wallet;
let names: Address;

async function confirmed(hash: Promise<Hex>) {
  const receipt = await chain.client.waitForTransactionReceipt({ hash: await hash });
  expect(receipt.status).toBe("success");
  return receipt;
}

/** Signs as the owner of gaiaprotocol.eth. */
const sign = (transaction: Transaction) =>
  confirmed(chain.client.sendTransaction({ account: owner, ...transaction }));

const gods = { address: contracts.gods.address, abi: erc721Abi } as const;
/** Gods of the owner of gaiaprotocol.eth, to hand out here. */
let spareGods: bigint[];

async function findSpareGods(): Promise<bigint[]> {
  const ids = Array.from({ length: 3333 }, (_, id) => BigInt(id));
  // A public node that has had enough of us should say so, and not have us wait for minutes.
  const transport = http(RPC, { retryCount: 0 });
  const holders = await createPublicClient({ chain: mainnet, transport }).multicall({
    allowFailure: false,
    // In bytes: about 500 gods per request, which public nodes accept.
    batchSize: 18_000,
    contracts: ids.map((id) => ({ ...gods, functionName: "ownerOf", args: [id] }) as const),
  });
  return ids.filter((id) => isAddressEqual(holders[Number(id)]!, owner));
}

const moveGod = (from: Wallet | Address, to: Address, id: bigint) =>
  confirmed(
    chain.client.writeContract({
      ...gods,
      account: from,
      functionName: "transferFrom",
      args: [typeof from === "string" ? from : from.address, to, id],
    }),
  );

/** A wallet with one god, which it can sell. */
async function godHolder() {
  const wallet = await chain.wallet();
  const id = spareGods.pop()!;
  await moveGod(owner, wallet.address, id);
  return { wallet, sellGod: () => moveGod(wallet, owner, id) };
}

async function claim(label: string, wallet: Wallet, target: Address = wallet.address) {
  const { timestamp } = await chain.client.getBlock();
  const deadline = timestamp + 3600n;
  const voucher = await api.signTypedData(
    claimVoucher({ chain: mainnet, address: names }, { label, holder: wallet.address, deadline }),
  );
  return confirmed(
    chain.client.writeContract({
      account: wallet,
      address: names,
      abi: gaiaNamesAbi,
      functionName: "claim",
      args: [label, target, deadline, voucher],
    }),
  );
}

const addressOf = (name: string) => chain.client.getEnsAddress({ name });
const nameOf = (address: Address) => chain.client.getEnsName({ address });

beforeAll(async () => {
  // Public nodes leave some requests without an answer. Anvil would wait 45 seconds before it
  // asks again, and the tests would run out of time.
  chain = await startChain("--fork-url", RPC, "--timeout", "5000");
  ({ owner, resolver: before } = await ensState(chain.client));
  await chain.client.impersonateAccount({ address: owner });
  api = await chain.wallet();
  const deployment = await deployNames(chain.client, api.address);
  await sign(deployment.transaction);
  names = deployment.address;
  spareGods = await findSpareGods();
}, 120_000);

afterAll(() => chain?.stop());

describe("Gaia Names on the real ENS", { timeout: 120_000 }, () => {
  it("changes nothing until it is connected", async () => {
    expect(await ensState(chain.client)).toEqual({ owner, resolver: before });
    expect(await addressOf(ENS_PARENT)).toBe(owner);
    expect(await nameOf(owner)).toBe(ENS_PARENT);
    const { wallet } = await godHolder();
    await claim("athena", wallet);
    expect(await addressOf(ensNameOf("athena"))).toBeNull();
  });

  it("answers for names once connected, and gaiaprotocol.eth stays as it was", async () => {
    await sign(answerWith(names));
    expect(await ensState(chain.client)).toEqual({ owner, resolver: names });
    expect(await addressOf(ENS_PARENT)).toBe(owner);
    expect(await nameOf(owner)).toBe(ENS_PARENT);
    expect(await addressOf(ensNameOf("athena"))).not.toBeNull();
    expect(await addressOf(ensNameOf("nobody"))).toBeNull();
  });

  it.each(["ares", "아테나", "a🦉b"])("finds %s for wallets, from claim to sale", async (label) => {
    const { wallet, sellGod } = await godHolder();
    const name = ensNameOf(label);
    await claim(label, wallet);
    expect(await addressOf(name)).toBe(wallet.address);
    expect(await chain.client.getEnsAddress({ name, coinType: toCoinType(base.id) })).toBe(
      wallet.address.toLowerCase(),
    );
    expect(await chain.client.getEnsAddress({ name, coinType: 0n })).toBeNull();
    expect(await chain.client.getEnsText({ name, key: "avatar" })).toBeNull();

    // The name in the place of the address, in apps that show one.
    const reverseRegistrar = await chain.client.readContract({
      address: ensRegistry,
      abi: parseAbi(["function owner(bytes32 node) view returns (address)"]),
      functionName: "owner",
      args: [namehash("addr.reverse")],
    });
    await confirmed(
      chain.client.writeContract({
        account: wallet,
        address: reverseRegistrar,
        abi: reverseAbi,
        functionName: "setName",
        args: [name],
      }),
    );
    expect(await nameOf(wallet.address)).toBe(name);

    await sellGod();
    expect(await addressOf(name)).toBeNull();
    expect(await nameOf(wallet.address)).toBeNull();
  });

  it("answers several questions at once", async () => {
    const { wallet } = await godHolder();
    await claim("hermes", wallet);
    const node = namehash(ensNameOf("hermes"));
    const resolverAbi = parseAbi([
      "function addr(bytes32) view returns (address)",
      "function text(bytes32,string) view returns (string)",
      "function multicall(bytes[]) view returns (bytes[])",
    ]);
    const questions = [
      encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [node] }),
      encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [node, "avatar"] }),
    ];
    const [result] = await chain.client.readContract({
      address: mainnet.contracts.ensUniversalResolver.address,
      abi: parseAbi(["function resolve(bytes,bytes) view returns (bytes, address)"]),
      functionName: "resolve",
      args: [
        toHex(packetToBytes(ensNameOf("hermes"))),
        encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [questions] }),
      ],
    });
    expect(result.toLowerCase()).toContain(wallet.address.slice(2).toLowerCase());
  });

  it("leaves the records of gaiaprotocol.eth where they were, for its owner to change", async () => {
    const setText = (resolver: Address) =>
      confirmed(
        chain.client.writeContract({
          account: owner,
          address: resolver,
          abi: parseAbi(["function setText(bytes32 node, string key, string value)"]),
          functionName: "setText",
          args: [namehash(ENS_PARENT), "url", "https://gaia.cc"],
        }),
      );
    await expect(setText(names)).rejects.toThrow("reverted");
    await setText(before);
    expect(await chain.client.getEnsText({ name: ENS_PARENT, key: "url" })).toBe("https://gaia.cc");
  });

  it("can make way for a next version, which passes on the same records", async () => {
    const next = await deployNames(chain.client, owner);
    expect(next.address).not.toBe(names);
    await sign(next.transaction);
    expect(
      await chain.client.readContract({
        address: next.address,
        abi: parseAbi(["function rootResolver() view returns (address)"]),
        functionName: "rootResolver",
      }),
    ).toBe(before);
  });

  it("can be undone", async () => {
    await sign(answerWith(before));
    expect(await addressOf(ENS_PARENT)).toBe(owner);
    expect(await nameOf(owner)).toBe(ENS_PARENT);
    expect(await addressOf(ensNameOf("hermes"))).toBeNull();
    await sign(answerWith(names));
    expect(await addressOf(ensNameOf("hermes"))).not.toBeNull();
  });
});
