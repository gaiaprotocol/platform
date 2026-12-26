import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WagmiProvider } from "wagmi";
import { PutOnEns } from "../src/islands/PutOnEns.tsx";
import type { EnsWallet } from "../src/lib/ens.ts";
import type { Address } from "../src/lib/names.ts";
import { wagmiConfig } from "../src/lib/wallet.ts";

const OLD: Address = "0x1111222233334444555566667777888899990000";
const NEW: Address = "0x9999888877776666555544443333222211110000";
const wallets: EnsWallet[] = [
  { address: OLD, gods: 1, name: "mars" },
  { address: NEW, gods: 1, name: null },
];

/** What someone reads who is asked whether to put the name ares there. */
function ask(props: { target: Address; instead?: Address }, client = new QueryClient()): string {
  const page = renderToStaticMarkup(
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={client}>
        <PutOnEns
          name="ares"
          wallets={wallets}
          onDone={() => undefined}
          onNo={() => undefined}
          {...props}
        />
      </QueryClientProvider>
    </WagmiProvider>,
  );
  return page
    .replace(/<select.*<\/select>/g, "")
    .replace(/<button[^>]* disabled[^>]*>/g, " [wait: ")
    .replace(/<button[^>]*>/g, " [")
    .replace(/<\/button>/g, "] ")
    .replace(/<[^>]+>/g, "");
}

describe("the wallet that puts a name on ENS", () => {
  it("is mostly the one that the name leads to", () => {
    const text = ask({ target: NEW });
    expect(text).toContain("0x9999…0000 sends a transaction");
    expect(text).not.toContain("takes the place of");
    expect(text).toContain("[Put it on ENS]");
  });

  it("is the one whose name should make way, when someone changes that", () => {
    const text = ask({ target: NEW, instead: OLD });
    expect(text).toContain("0x1111…0000 sends a transaction");
    expect(text).toContain("It takes the place of mars.gaiaprotocol.eth");
    expect(text).toContain("It will lead to 0x9999…0000.");
  });
});

describe("a wallet that the name leads to and that may be out of reach on Ethereum", () => {
  const other = { target: NEW, instead: OLD };
  const knowing = (onlyOnBase: boolean) => {
    const client = new QueryClient();
    client.setQueryData(["only-on-base", NEW], onlyOnBase);
    return client;
  };

  it("is looked at before anyone can say yes", () => {
    expect(ask(other)).toContain("[wait: Checking that wallet…]");
    expect(ask(other)).toContain("[Not now]");
    expect(ask(other, knowing(false))).toContain("[Put it on ENS]");
    expect(ask(other, knowing(false))).not.toContain("out of your reach");
  });

  it("comes with a warning, also when nobody could look", async () => {
    expect(ask(other, knowing(true))).toContain("is a contract on Base that is not on Ethereum");
    const failed = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } });
    const queryFn = () => Promise.reject(new Error("No answer"));
    await failed.query({ queryKey: ["only-on-base", NEW], queryFn }).catch(() => undefined);
    const text = ask(other, failed);
    expect(text).toContain("We could not check 0x9999…0000.");
    expect(text).toContain("[Put it on ENS]");
  });
});
