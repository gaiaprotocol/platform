import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { type Config, WagmiProvider } from "wagmi";

/** One client for the whole page, so that islands share what they fetched. */
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 } },
});

/** Wraps an island that signs people in or fetches data. */
export function Providers({ config, children }: { config: Config; children: ReactNode }) {
  return (
    // The Gaia session is a cookie, so a wallet is only needed while signing in.
    // Not reconnecting on load also keeps wallet SDKs from loading on every page.
    <WagmiProvider config={config} reconnectOnMount={false}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </WagmiProvider>
  );
}
