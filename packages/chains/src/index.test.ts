import { isAddress } from "viem";
import { describe, expect, it } from "vitest";
import { contracts, explorerUrl } from "./index.ts";

describe("contracts", () => {
  it.each(Object.entries(contracts))("%s has a checksummed address", (_, contract) => {
    expect(isAddress(contract.address, { strict: true })).toBe(true);
  });

  it("never lists the same address twice on one chain", () => {
    const keys = Object.values(contracts).map((c) => `${c.chain.id}:${c.address.toLowerCase()}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("explorerUrl", () => {
  it("points at the explorer of the contract's own chain", () => {
    expect(explorerUrl(contracts.gods)).toBe(
      "https://etherscan.io/address/0x134590ACB661Da2B318BcdE6b39eF5cF8208E372",
    );
    expect(explorerUrl(contracts.personaFragments)).toMatch(/^https:\/\/basescan\.org\/address\//);
  });
});
