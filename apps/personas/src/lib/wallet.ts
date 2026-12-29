import { createWalletConfig } from "@gaiaprotocol/wallet";

/** The app can also be somewhere else, to try it before it opens. */
const here = globalThis.location?.origin ?? "https://personas.gaia.cc";

export const wagmiConfig = createWalletConfig({
  name: "Personas",
  description: "Speak through your god.",
  url: here,
  icon: `${here}/icon-192.png`,
  // The project of the old app.
  walletConnectProjectId: "20437eb27187e0da3ced6d79ead2978b",
});
