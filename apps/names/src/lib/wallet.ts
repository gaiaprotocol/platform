import { createWalletConfig } from "@gaiaprotocol/wallet";

export const wagmiConfig = createWalletConfig({
  name: "Gaia Names",
  description: "One .gaia name for everyone who holds one of The Gods.",
  url: "https://names.gaia.cc",
  icon: "https://names.gaia.cc/apple-touch-icon.png",
  // The project of the old site.
  walletConnectProjectId: "7579e5430f7800c2b55f2b502312f5d9",
});
