import { createWalletConfig } from "@gaiaprotocol/wallet";

export const wagmiConfig = createWalletConfig({
  name: "Valhalla",
  description: "The messenger of everyone who holds one of The Gods.",
  url: "https://valhalla.gaia.cc",
  icon: "https://valhalla.gaia.cc/apple-touch-icon.png",
  // The project of the old app.
  walletConnectProjectId: "9a637488c787c2c68339c70e1319ac6a",
});
