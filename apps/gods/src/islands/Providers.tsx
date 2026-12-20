import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { wagmiConfig } from "../lib/wallet.ts";

/** One client for the whole page, so that islands share what they fetched. */
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

export function Providers({ children }: { children: ReactNode }) {
  return (
    // The Gaia session is a cookie, so a wallet is only needed while signing in.
    // Not reconnecting on load also keeps wallet SDKs from loading on every page.
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}

/** Opens the sign-in dialog from any island. */
export const askToSignIn = () => window.dispatchEvent(new Event("gods:sign-in"));
