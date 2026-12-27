import { type Config, type Connector, createConfig, fallback, http } from "wagmi";
import { connect, disconnect, getConnection, signMessage } from "wagmi/actions";
import { base, mainnet } from "wagmi/chains";
import { baseAccount } from "wagmi/connectors/baseAccount";
import { walletConnect } from "wagmi/connectors/walletConnect";
import { createSiweMessage } from "viem/siwe";
import { type Account, accountApi, type Purpose } from "./api.ts";
import { sameAddress } from "./format.ts";

/** How an app introduces itself to wallets. */
export interface AppInfo {
  name: string;
  description: string;
  url: string;
  icon: string;
  /**
   * The app's WalletConnect project. It is public by design: it names the app to the
   * WalletConnect network and ships in the page anyway.
   */
  walletConnectProjectId: string;
}

/**
 * WalletConnect signs in with a wallet app on a phone: a QR code on a computer, a list
 * of wallet apps on a phone. Its SDK and dialog are large, so they load when someone
 * picks it. The connector's setup step would load them with every page, only to
 * listen for wallets that connect by themselves, so it is left out.
 */
function walletConnectOnDemand(app: AppInfo) {
  const create = walletConnect({
    projectId: app.walletConnectProjectId,
    metadata: {
      name: app.name,
      description: app.description,
      url: globalThis.location?.origin ?? app.url,
      icons: [app.icon],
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

/** Set PUBLIC_ETHEREUM_RPC_URL to use a copy of Ethereum that runs on your own computer. */
const ethereum: string[] = import.meta.env?.PUBLIC_ETHEREUM_RPC_URL
  ? [import.meta.env.PUBLIC_ETHEREUM_RPC_URL]
  : ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"];

/*
 * Browser wallets announce themselves (EIP-6963) and appear on their own.
 * WalletConnect reaches wallet apps on phones, and Base Account adds sign-in with a
 * passkey for people without a wallet extension.
 */
export const createWalletConfig = (app: AppInfo): Config =>
  createConfig({
    chains: [mainnet, base],
    connectors: [
      walletConnectOnDemand(app),
      baseAccount({ appName: app.name, preference: { telemetry: false } }),
    ],
    transports: {
      [mainnet.id]: fallback(ethereum.map((url) => http(url))),
      [base.id]: fallback([
        http("https://mainnet.base.org"),
        http("https://base-rpc.publicnode.com"),
      ]),
    },
  });

/**
 * Connects a wallet. WalletConnect keeps a connection for days, also when its page is closed. It
 * would go on with that one without a word, and nobody could choose another wallet, so whatever it
 * has left ends first. Other wallets ask by themselves.
 */
export async function connectAnew(config: Config, connector: Connector) {
  if (connector.type === walletConnect.type) await connector.disconnect().catch(() => undefined);
  await connect(config, { connector });
}

/**
 * Has the connected wallet sign a Sign-In with Ethereum message. Contract wallets are
 * checked on the chain they live on, so a wallet on Base signs for Base and every
 * other wallet for Ethereum.
 */
async function signWith(config: Config, purpose: Purpose) {
  const { address, chainId } = getConnection(config);
  if (!address) throw new Error("The wallet did not share an address");
  const { nonce, statement } = await accountApi.nonce(purpose);
  const message = createSiweMessage({
    address,
    chainId: chainId === base.id ? base.id : mainnet.id,
    domain: window.location.host,
    uri: window.location.origin,
    version: "1",
    nonce,
    statement,
    issuedAt: new Date(),
  });
  const signature = await signMessage(config, { account: address, message });
  return { message, signature };
}

/**
 * Connects a wallet if needed and signs in to Gaia. `connected` runs once the wallet
 * is connected, before it is asked to sign.
 */
export async function signInWith(
  config: Config,
  connector: Connector,
  connected?: () => void,
): Promise<Account> {
  const connection = getConnection(config);
  if (connection.status !== "connected" || connection.connector?.uid !== connector.uid)
    await connectAnew(config, connector);
  connected?.();
  const { message, signature } = await signWith(config, "sign-in");
  return accountApi.signIn(message, signature);
}

/** Connects another wallet and adds it to the signed-in account. */
export async function addWalletWith(
  config: Config,
  connector: Connector,
  account: Account,
  connected?: () => void,
): Promise<Account> {
  // Connecting afresh makes browser wallets ask which of their accounts to use.
  await disconnectWallet(config);
  await connectAnew(config, connector);
  connected?.();
  const { address } = getConnection(config);
  if (account.wallets.some((wallet) => sameAddress(wallet, address)))
    throw new Error("This wallet is already on your account. Pick another one in your wallet app.");
  const { message, signature } = await signWith(config, "link-wallet");
  return accountApi.addWallet(message, signature);
}

export async function disconnectWallet(config: Config) {
  if (getConnection(config).status === "connected") await disconnect(config);
}
