import { createConfig, fallback, http } from "wagmi";
import { connect, disconnect, getConnection, signMessage } from "wagmi/actions";
import { base, mainnet } from "wagmi/chains";
import { baseAccount } from "wagmi/connectors/baseAccount";
import { walletConnect } from "wagmi/connectors/walletConnect";
import type { Connector } from "wagmi";
import { createSiweMessage } from "viem/siwe";
import { type Account, api } from "./api.ts";

/**
 * The Gods' WalletConnect project, kept from the old site. It is public by design:
 * it names the app to the WalletConnect network and ships in the page anyway.
 */
const WALLETCONNECT_PROJECT_ID = "b0e589b0a6a700bc7a03008a3940666b";

/**
 * WalletConnect signs in with a wallet app on a phone: a QR code on a computer, a list
 * of wallet apps on a phone. Its SDK and dialog are large, so they load when someone
 * picks it. The connector's setup step would load them with every page, only to
 * listen for wallets that connect by themselves, so it is left out.
 */
function walletConnectOnDemand() {
  const create = walletConnect({
    projectId: WALLETCONNECT_PROJECT_ID,
    metadata: {
      name: "The Gods",
      description: "Gaia Protocol's collection of 3,333 animated NFTs on Ethereum.",
      url: globalThis.location?.origin ?? "https://gods.gaia.cc",
      icons: ["https://gods.gaia.cc/apple-touch-icon.png"],
    },
    qrModalOptions: { themeMode: "dark" },
    telemetryEnabled: false,
  });
  const onDemand: typeof create = (config) => ({
    ...create(config),
    setup: () => Promise.resolve(),
  });
  return onDemand;
}

/*
 * Browser wallets announce themselves (EIP-6963) and appear on their own.
 * WalletConnect reaches wallet apps on phones, and Base Account adds sign-in with a
 * passkey for people without a wallet extension.
 */
export const wagmiConfig = createConfig({
  chains: [mainnet, base],
  connectors: [
    walletConnectOnDemand(),
    baseAccount({ appName: "The Gods", preference: { telemetry: false } }),
  ],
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
 * on Base signs for Base and every other wallet for Ethereum. `connected` runs
 * once the wallet is connected, before it is asked to sign.
 */
export async function signInWith(connector: Connector, connected?: () => void): Promise<Account> {
  let connection = getConnection(wagmiConfig);
  if (connection.status !== "connected" || connection.connector?.uid !== connector.uid) {
    await connect(wagmiConfig, { connector });
    connection = getConnection(wagmiConfig);
  }
  const address = connection.address;
  if (!address) throw new Error("The wallet did not share an address");
  connected?.();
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
