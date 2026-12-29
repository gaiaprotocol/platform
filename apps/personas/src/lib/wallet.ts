import { createWalletConfig } from "@gaiaprotocol/wallet";

export const wagmiConfig = createWalletConfig({
  name: "Personas",
  description: "Speak through your god.",
  url: "https://personas.gaia.cc",
  icon: "https://personas.gaia.cc/icon-192.png",
  // The project of the old app.
  walletConnectProjectId: "20437eb27187e0da3ced6d79ead2978b",
});
