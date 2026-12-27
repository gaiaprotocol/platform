import { type Address, custom } from "viem";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Config, createConfig, createConnector } from "wagmi";
import { getConnection } from "wagmi/actions";
import { mainnet } from "wagmi/chains";
import { addWalletWith, signInWith } from "../src/connect.ts";
import { connectAs } from "../src/transact.ts";

const first: Address = "0x1111222233334444555566667777888899990000";
const second: Address = "0x9999888877776666555544443333222211110000";

/** The wallet app, and what WalletConnect remembers of it from one page to the next. */
let phone: { chosen: Address; kept: Address | undefined };

/** A wallet that connects without asking for as long as it has a connection from before. */
const walletOf = (type: string) =>
  createConnector(() => ({
    id: type,
    name: type,
    type,
    connect: async () => {
      phone.kept ??= phone.chosen;
      return { accounts: [phone.kept], chainId: 1 } as never;
    },
    disconnect: async () => {
      phone.kept = undefined;
    },
    getAccounts: async () => [phone.kept ?? phone.chosen],
    getChainId: async () => 1,
    getProvider: async () => ({ request: async () => "0x5160" }),
    isAuthorized: async () => phone.kept !== undefined,
    onAccountsChanged: () => undefined,
    onChainChanged: () => undefined,
    onDisconnect: () => undefined,
  }));

/** A page has just opened, and nothing on it is connected. */
const open = (type = "walletConnect"): Config =>
  createConfig({
    chains: [mainnet],
    connectors: [walletOf(type)],
    multiInjectedProviderDiscovery: false,
    transports: { [mainnet.id]: custom({ request: async () => "0x1" }) },
  });

/** The addresses in the messages that someone signed. */
let signed: string[];

beforeEach(() => {
  phone = { chosen: first, kept: undefined };
  signed = [];
  vi.stubGlobal("window", { location: { host: "gaia.test", origin: "https://gaia.test" } });
  vi.stubGlobal("fetch", async (_address: string, { body }: { body: string }) => {
    const { message } = JSON.parse(body) as { message?: string };
    if (message) signed.push(message.split("\n")[1] ?? "");
    return Response.json({ nonce: "abcdefgh12345678", statement: "Hello", wallets: [] });
  });
});
afterEach(() => vi.unstubAllGlobals());

const connectorOf = (config: Config) => config.connectors[0]!;

describe("a wallet app on a phone", () => {
  it("can be another one the next time someone signs in", async () => {
    const page = open();
    await signInWith(page, connectorOf(page));
    // The page is closed without signing out of the wallet, and someone comes back with another.
    phone.chosen = second;
    const next = open();
    await signInWith(next, connectorOf(next));
    expect(signed).toEqual([first, second]);
  });

  it("is not asked again while it is connected", async () => {
    const page = open();
    await signInWith(page, connectorOf(page));
    phone.chosen = second;
    await signInWith(page, connectorOf(page));
    expect(signed).toEqual([first, first]);
  });

  it("can be another one to add to an account, or to pay with", async () => {
    phone = { chosen: second, kept: first };
    const page = open();
    const account = { id: "a", wallets: [first], godMode: true };
    await addWalletWith(page, connectorOf(page), account);
    expect(signed).toEqual([second]);
    phone = { chosen: second, kept: first };
    const next = open();
    await connectAs(next, connectorOf(next), second);
    expect(getConnection(next).address).toBe(second);
  });
});

it("leaves other wallets to ask by themselves", async () => {
  phone = { chosen: second, kept: first };
  const page = open("injected");
  await signInWith(page, connectorOf(page));
  expect(signed).toEqual([first]);
});
