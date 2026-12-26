import { describe, expect, it, vi } from "vitest";
import { askUpToDate, MAX_BEHIND_MS } from "../src/chain.ts";

/** A node whose newest block is this old. */
const node = (name: string, age: number) => async () => ({
  name,
  timestamp: BigInt(Math.floor((Date.now() - age) / 1000)),
});
const broken = async () => {
  throw new Error("Too many requests");
};
const ask = (...nodes: (() => Promise<{ name: string; timestamp: bigint }>)[]) =>
  askUpToDate(nodes, (one) => one());

describe("asking a node that is up to date", () => {
  it("takes the first answer", async () => {
    const second = vi.fn(node("second", 0));
    expect(await ask(node("first", 12_000), second)).toMatchObject({ name: "first" });
    expect(second).not.toHaveBeenCalled();
  });

  it("passes over nodes that do not answer or are behind", async () => {
    const behind = node("behind", MAX_BEHIND_MS + 2000);
    expect(await ask(broken, behind, node("third", 12_000))).toMatchObject({ name: "third" });
  });

  it("says so when none is left", async () => {
    await expect(ask(broken, node("behind", 10 * 60_000))).rejects.toThrow("10 minutes behind");
    await expect(ask(node("behind", 10 * 60_000), broken)).rejects.toThrow("Too many requests");
  });
});
