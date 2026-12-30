import { afterEach, describe, expect, it, vi } from "vitest";
import { askUpToDate, chainReader, MAX_BEHIND_MS } from "../src/chain.ts";
import { ALICE, type Asked, LIMITS, playNodes, SAFE } from "./nodes.ts";

afterEach(() => void vi.restoreAllMocks());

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

/** The gods that changed hands after one block and up to another: one in each, in test/nodes.ts. */
const movedIn = (after: bigint, upTo: bigint) =>
  Array.from({ length: Number(upTo - after) }, (_, i) => Number(after) + i + 1);

describe("reading transfers", () => {
  it("goes on with the next node when one turns us away, and does not wait for it", async () => {
    const asked = playNodes(({ host }, before) => before.length > 0 && host !== before[0]?.host);
    const { transfers, block } = await chainReader.transfersAfter(SAFE - 150n);
    expect(block).toBe(SAFE);
    expect(transfers).toEqual(
      movedIn(SAFE - 150n, SAFE).map((tokenId) => ({ tokenId, to: ALICE })),
    );
    expect(asked.filter(({ host }) => host === asked[0]?.host)).toHaveLength(1);
  });

  it.each(Object.keys(LIMITS))(
    "gets on with %s alone, however far it fell behind",
    async (host) => {
      const limit = LIMITS[host] as bigint;
      playNodes((asked) => asked.host === host);
      let block = SAFE - 2_345n;
      while (block < SAFE) {
        const read = await chainReader.transfersAfter(block);
        // Five requests a run, and as many blocks in each as this node reads at once.
        expect(read.block).toBe(block + 5n * limit < SAFE ? block + 5n * limit : SAFE);
        expect(read.transfers.map(({ tokenId }) => tokenId)).toEqual(movedIn(block, read.block));
        block = read.block;
      }
    },
  );

  it("keeps what a node told us before it stopped answering", async () => {
    playNodes(({ host }, before) => host === "eth.drpc.org" && before.length < 5);
    const after = SAFE - 1_000n;
    const { transfers, block } = await chainReader.transfersAfter(after);
    expect(block).toBeGreaterThan(after);
    expect(block).toBeLessThan(SAFE);
    expect(transfers.map(({ tokenId }) => tokenId)).toEqual(movedIn(after, block));
  });

  it("passes over a node that fell behind", async () => {
    const asked: Asked[] = playNodes(() => true, {
      minutesBehind: (host) => (host === asked[0]?.host ? 60 : 0),
    });
    expect(await chainReader.transfersAfter(SAFE - 10n)).toMatchObject({ block: SAFE });
    expect(asked.at(-1)?.host).not.toBe(asked[0]?.host);
  });

  it("waits for no answer that another run asked for", async () => {
    const asked = playNodes(() => true);
    const run = () => chainReader.transfersAfter(SAFE - 10n);
    await Promise.all([run(), run()]);
    expect(asked).toHaveLength(4);
  });

  it("asks for no transfers while no new block is safe to read", async () => {
    const asked = playNodes(() => true);
    expect(await chainReader.transfersAfter(SAFE)).toMatchObject({ transfers: [], block: SAFE });
    expect(asked).toHaveLength(1);
  });

  it("fails at once when every node turns us away", async () => {
    const asked = playNodes(() => false);
    await expect(chainReader.transfersAfter(SAFE - 10n)).rejects.toThrow("rate limit");
    expect(asked.map(({ host }) => host).sort()).toEqual(Object.keys(LIMITS).sort());
  });
});

it("says soon that it cannot tell who holds a god", async () => {
  const asked = playNodes(() => false);
  await expect(chainReader.ownerOf(1)).rejects.toThrow("rate limit");
  expect(asked).toHaveLength(2);
});
