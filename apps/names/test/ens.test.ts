import { custom, type Hex } from "viem";
import { expect, it } from "vitest";
import { createConfig } from "wagmi";
import { base, mainnet } from "wagmi/chains";
import { isOnlyOnBase } from "../src/lib/ens.ts";

/** The code that a wallet has on Ethereum and on Base. */
function chainsWith(onEthereum: Hex, onBase: Hex) {
  const answering = (code: Hex) => custom({ request: async () => code });
  return createConfig({
    chains: [mainnet, base],
    transports: { [mainnet.id]: answering(onEthereum), [base.id]: answering(onBase) },
  });
}

it.each<[string, Hex, Hex, boolean]>([
  ["a wallet with a key", "0x", "0x", false],
  ["a contract on both", "0x6001", "0x6001", false],
  ["a contract on Ethereum alone", "0x6001", "0x", false],
  ["a contract on Base alone", "0x", "0x6001", true],
  ["a wallet with a key that runs a contract on Base", "0x", `0xef0100${"12".repeat(20)}`, false],
])("whether %s is out of reach on Ethereum", async (_wallet, onEthereum, onBase, expected) => {
  const wallet = "0x1111222233334444555566667777888899990000";
  expect(await isOnlyOnBase(chainsWith(onEthereum, onBase), wallet)).toBe(expected);
});
