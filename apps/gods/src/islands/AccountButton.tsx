import { AccountButton as WalletButton } from "@gaiaprotocol/wallet";
import { wagmiConfig } from "../lib/wallet.ts";

export default function AccountButton() {
  return <WalletButton config={wagmiConfig} mine={{ label: "My gods", href: "/my" }} />;
}
