import { createWalletConfig } from "@gaiaprotocol/wallet";

export const wagmiConfig = createWalletConfig({
  name: "The Gods",
  description: "Gaia Protocol's collection of 3,333 animated NFTs on Ethereum.",
  url: "https://gods.gaia.cc",
  icon: "https://gods.gaia.cc/apple-touch-icon.png",
  // The project of the old site.
  walletConnectProjectId: "b0e589b0a6a700bc7a03008a3940666b",
});
