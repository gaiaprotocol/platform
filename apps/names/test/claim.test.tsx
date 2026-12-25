import { signedIn } from "@gaiaprotocol/wallet";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import { WagmiProvider } from "wagmi";
import { Claim } from "../src/islands/Claim.tsx";
import type { EnsRecord } from "../src/lib/ens.ts";
import type { Address, MyNames, NameRecord } from "../src/lib/names.ts";
import { wagmiConfig } from "../src/lib/wallet.ts";

const HOLDER: Address = "0x1111222233334444555566667777888899990000";
const OTHER: Address = "0x9999888877776666555544443333222211110000";
const ME: Address = "0xaaaabbbbccccddddeeeeffff0000111122223333";

/** Someone who had a name here before and sold every god, as far as the API knows. */
const holder: NameRecord["holder"] = {
  address: HOLDER,
  since: "2026-12-01T00:00:00.000Z",
  godMode: false,
  godCount: 0,
  gods: [],
};
const nothing: MyNames = { names: [], givenUp: [], makesWay: null, claiming: [] };
const own = (name: string) => ({ name, address: ME, since: "2026-12-01T00:00:00.000Z" });

/** What someone who looks the name ares up can read and press. */
function look({
  mine,
  there,
  onItsPage = false,
  ...record
}: Partial<NameRecord> & {
  mine?: Partial<MyNames>;
  /** What the browser read from Ethereum. */
  there?: EnsRecord | null;
  onItsPage?: boolean;
}): string {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  if (there !== undefined) client.setQueryData(["ens", "record", "ares"], there);
  client.setQueryData(["my-names", "me"], { ...nothing, ...mine });
  const page = renderToStaticMarkup(
    <WagmiProvider config={wagmiConfig} reconnectOnMount={false}>
      <QueryClientProvider client={client}>
        <Claim
          record={{
            name: "ares",
            available: record.reason === undefined,
            reason: null,
            freeAt: null,
            ens: there !== undefined,
            holder: null,
            ...record,
          }}
          onRegistered={() => undefined}
          onItsPage={onItsPage}
        />
      </QueryClientProvider>
    </WagmiProvider>,
  );
  return page
    .replace(/<button[^>]*>/g, " [")
    .replace(/<\/button>/g, "] ")
    .replace(/<[^>]+>/g, "");
}

const onEns = (wallet: Address, live: boolean): EnsRecord => ({
  holder: wallet,
  target: wallet,
  live,
});

beforeEach(() => signedIn({ id: "me", wallets: [ME], godMode: true }));

describe("what a name's page says about getting it", () => {
  it("free", () => {
    const text = look({});
    expect(text).toContain("ares.gaia is free.");
    expect(text).toContain("[Register ares.gaia]");
    expect(text).toContain("It costs nothing.");
  });

  it("free, but too long for ENS", () => {
    expect(look({ name: "가".repeat(21) })).not.toContain("too long");
    expect(look({ name: "가".repeat(22) })).toContain("It is too long for ENS, though.");
  });

  it("free, with another name to give up for it", () => {
    const text = look({ mine: { names: [own("mars")] } });
    expect(text).toContain("[Change mars.gaia to ares.gaia]");
    expect(text).toContain("For 30 days after that, only you can take mars.gaia back.");
    expect(text).not.toContain("We keep five names");
  });

  it("free, with more names given up than we keep", () => {
    const text = look({ mine: { names: [own("mars")], makesWay: "hydra" } });
    expect(text).toContain("hydra.gaia becomes free for anyone in God Mode at once.");
  });

  it("free, because its holder sold every god", () => {
    const text = look({ holder });
    expect(text).toContain("ares.gaia is free to take: 0x1111…0000 has it, but no longer holds");
    expect(text).toContain("[Register ares.gaia]");
  });

  it("the same, but still on ENS from before", () => {
    const text = look({ holder, there: onEns(HOLDER, false) });
    expect(text).toContain("It is still on ENS from before");
    expect(text).toContain("[Take ares.gaia over]");
    expect(text).not.toContain("costs nothing");
  });

  it("taken over on ENS, while the API has not followed yet", () => {
    const claiming = { reason: "claiming", freeAt: "2026-12-24T12:00:00.000Z" } as const;
    for (const state of [{ ...claiming, mine: { claiming: ["ares"] } }, { reason: "on-ens" }]) {
      const text = look({ holder, there: onEns(ME, true), ...(state as typeof claiming) });
      expect(text).toContain("ares.gaia is yours on ENS, but not registered here yet.");
      expect(text).toContain("[Register ares.gaia]");
    }
  });

  it("someone else may be putting it on ENS", () => {
    const text = look({
      reason: "claiming",
      freeAt: "2026-12-24T12:00:00.000Z",
      holder,
      there: null,
    });
    expect(text).toMatch(
      /Someone may be putting ares\.gaia on ENS right now\. Look again after \d/,
    );
    expect(text).not.toContain("[");
  });

  it("on ENS with the one who has it here", () => {
    const state = { reason: "on-ens", holder, there: onEns(HOLDER, true) } as const;
    expect(look(state)).toContain("ares.gaia belongs to 0x1111…0000.");
    // Its page has that above already.
    expect(look({ ...state, onItsPage: true })).toBe("");
  });

  it("on ENS with someone else than here", () => {
    const text = look({ reason: "on-ens", holder, there: onEns(OTHER, true) });
    expect(text).toContain("0x9999…0000 has ares.gaia on ENS, and a god to go with it.");
    expect(text).not.toContain("given up");
  });

  it("given up here, but not on ENS", () => {
    const text = look({ reason: "on-ens", there: onEns(OTHER, true) });
    expect(text).toContain("ares.gaia was given up here, but 0x9999…0000 still has it on ENS");
  });

  it("given up a short while ago", () => {
    const resting = { reason: "resting", freeAt: "2027-01-23T12:00:00.000Z" } as const;
    expect(look(resting)).toContain(
      "Unless its last holder takes it back, it is free by January 23, 2027.",
    );
    const givenUp = [{ name: "ares", freeAt: resting.freeAt }];
    const text = look({ ...resting, mine: { givenUp } });
    expect(text).toContain("Until January 23, 2027, only you can take it back.");
    expect(text).toContain("[Take it back]");
  });
});
