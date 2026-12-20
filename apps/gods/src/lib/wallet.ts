import { createConfig, fallback, http } from "wagmi";
import { connect, disconnect, getConnection, signMessage } from "wagmi/actions";
import { base, mainnet } from "wagmi/chains";
import { baseAccount } from "wagmi/connectors/baseAccount";
import type { Connector } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { type Account, api } from "./api.ts";

/*
 * Browser wallets announce themselves (EIP-6963) and appear on their own.
 * Base Account adds sign-in with a passkey for people without a wallet extension.
 */
export const wagmiConfig = createConfig({
  chains: [mainnet, base],
  connectors: [baseAccount({ appName: "The Gods", preference: { telemetry: false } })],
  transports: {
    [mainnet.id]: fallback([
      http("https://ethereum-rpc.publicnode.com"),
      http("https://eth.drpc.org"),
    ]),
    [base.id]: fallback([
      http("https://mainnet.base.org"),
      http("https://base-rpc.publicnode.com"),
    ]),
  },
});

/**
 * Connects a wallet if needed and signs in to Gaia with a Sign-In with Ethereum
 * message. Contract wallets are checked on the chain they live on, so a wallet
 * on Base signs for Base and every other wallet for Ethereum.
 */
export async function signInWith(connector: Connector): Promise<Account> {
  let connection = getConnection(wagmiConfig);
  if (connection.status !== "connected" || connection.connector?.uid !== connector.uid) {
    await connect(wagmiConfig, { connector });
    connection = getConnection(wagmiConfig);
  }
  const address = connection.address;
  if (!address) throw new Error("The wallet did not share an address");
  const { nonce, statement } = await api.nonce();
  const message = createSiweMessage({
    address,
    chainId: connection.chainId === base.id ? base.id : mainnet.id,
    domain: window.location.host,
    uri: window.location.origin,
    version: "1",
    nonce,
    statement,
    issuedAt: new Date(),
  });
  const signature = await signMessage(wagmiConfig, { account: address, message });
  return api.signIn(message, signature);
}

export async function disconnectWallet() {
  if (getConnection(wagmiConfig).status === "connected") await disconnect(wagmiConfig);
}
