import { Providers as WalletProviders } from "@gaiaprotocol/wallet";
import type { ReactNode } from "react";
import { wagmiConfig } from "../lib/wallet.ts";

export const Providers = ({ children }: { children: ReactNode }) => (
  <WalletProviders config={wagmiConfig}>{children}</WalletProviders>
);
