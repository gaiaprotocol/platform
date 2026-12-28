import { createWalletConfig } from "@gaiaprotocol/wallet";

/** The app can also be somewhere else, to try it before it opens. */
const here = globalThis.location?.origin ?? "https://valhalla.gaia.cc";

export const wagmiConfig = createWalletConfig({
  name: "Valhalla",
  description: "The messenger of everyone who holds one of The Gods.",
  url: here,
  icon: `${here}/apple-touch-icon.png`,
  // The project of the old app.
  walletConnectProjectId: "9a637488c787c2c68339c70e1319ac6a",
});
