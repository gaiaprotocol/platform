import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { type Chain, createTestClient, http, parseEther, publicActions, walletActions } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { mainnet } from "viem/chains";

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function clientFor(url: string, chain: Chain) {
  return createTestClient({ chain, mode: "anvil", transport: http(url), pollingInterval: 50 })
    .extend(publicActions)
    .extend(walletActions);
}

export type LocalChain = Awaited<ReturnType<typeof startChain>>;

/** A chain of our own that calls itself mainnet, empty or continuing from the real one. */
export async function startChain(...options: string[]) {
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const args = ["--port", `${port}`, "--chain-id", `${mainnet.id}`, "--silent", ...options];
  const anvil = spawn("anvil", args, { stdio: ["ignore", "ignore", "inherit"] });
  const client = clientFor(url, mainnet);
  for (let tries = 0; ; tries++) {
    try {
      await client.getBlockNumber();
      break;
    } catch (error) {
      if (anvil.exitCode !== null || tries > 300) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  return {
    url,
    client,
    stop: () => void anvil.kill(),
    /** A new wallet with ether for fees. Its key exists only while the test runs. */
    async wallet() {
      const account = privateKeyToAccount(generatePrivateKey());
      await client.setBalance({ address: account.address, value: parseEther("1") });
      return account;
    },
  };
}
