import { describe, expect, it } from "vitest";
import type { MyEns } from "../src/lib/ens.ts";
import { namesWithout } from "../src/lib/leaving.ts";
import type { Address } from "../src/lib/names.ts";

const A: Address = "0x1111222233334444555566667777888899990000";
const B: Address = "0x9999888877776666555544443333222211110000";

type Pair = [a: string | null, b: string | null];

/** What the page says before A leaves, by the names that A and B have here and on ENS. */
function withoutA(here: Pair, there?: Pair) {
  const names = [A, B].flatMap((address, i) => {
    const name = here[i];
    return name ? [{ name, address }] : [];
  });
  const ens: MyEns | undefined = there && {
    wallets: [
      { address: A, gods: 1, name: there[0] },
      { address: B, gods: 1, name: there[1] },
    ],
    records: {},
  };
  return namesWithout(A, { wallets: [A, B], names, ens });
}

describe("what becomes of names when their wallet leaves the account", () => {
  it("they move to a wallet that has none", () => {
    expect(withoutA(["ares", null], [null, null])).toBe(
      "ares.gaia will point to another wallet of yours.",
    );
  });

  it("they go along when there is no such wallet", () => {
    expect(withoutA(["ares", "mars"], [null, null])).toMatch(/^ares\.gaia goes with it/);
  });

  it("they go along when the wallet has them on ENS", () => {
    const says = /^ares\.gaia goes with it.*take it off ENS/;
    expect(withoutA(["ares", null], ["ares", null])).toMatch(says);
    expect(withoutA([null, "ares"], ["ares", null])).toMatch(says);
  });

  it("one that another wallet has on ENS comes back, in place of the name of that wallet", () => {
    const says = withoutA(["ares", "mars"], [null, "ares"]);
    expect(says).toMatch(/^ares\.gaia comes back to you, .* because 0x9999…0000 has it on ENS/);
    expect(says).toContain("You give up mars.gaia for it");
  });

  it("one that was given up here goes along on ENS", () => {
    expect(withoutA([null, "mars"], ["ares", null])).toMatch(
      /^ares\.gaiaprotocol\.eth stays with it/,
    );
  });

  it("says that they may when Ethereum does not answer", () => {
    expect(withoutA([null, "mars"])).toBe(
      "If it has a name of yours on ENS, that name goes with it.",
    );
    expect(withoutA([null, "mars"], [null, null])).toBe("");
  });
});
