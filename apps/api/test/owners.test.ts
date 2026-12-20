import { env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it } from "vitest";
import type { Transfer } from "../src/chain.ts";
import { gods, jobs } from "../src/db/schema.ts";
import { followTransfers } from "../src/gods/owners.ts";
import { fakeChain } from "./browser.ts";

const db = drizzle(env.DB);
const ALICE = "0x00000000000000000000000000000000000000A1";
const BOB = "0x00000000000000000000000000000000000000B2";

const ownerOf = async (tokenId: number) =>
  (await db.select().from(gods).where(eq(gods.tokenId, tokenId)).get())?.owner;
const reached = async () =>
  (await db.select().from(jobs).where(eq(jobs.name, "owners")).get())?.block;

beforeEach(async () => {
  // Storage lasts for the whole file, so every test starts from a clean table.
  await db.delete(gods);
  await db.delete(jobs);
  await db.insert(gods).values(
    [1, 2, 3].map((tokenId) => ({
      tokenId,
      type: "Stone",
      gender: "Man",
      parts: {},
      image: `${tokenId}/a.png`,
      owner: "0x00000000000000000000000000000000000000c3" as const,
    })),
  );
  await db.insert(jobs).values({ name: "owners", block: 100, finishedAt: new Date(0) });
});

describe("following transfers", () => {
  it("copies the newest holder of each god and remembers the block it reached", async () => {
    const asked: [bigint, bigint][] = [];
    const chain = fakeChain({
      safeBlock: async () => 150n,
      transfers: async (from, to): Promise<Transfer[]> => {
        asked.push([from, to]);
        return [
          { tokenId: 1, to: ALICE },
          { tokenId: 2, to: ALICE },
          { tokenId: 1, to: BOB },
        ];
      },
    });
    expect(await followTransfers(env.DB, chain)).toEqual({ changed: 2, block: 150 });
    expect(asked).toEqual([[101n, 150n]]);
    expect(await ownerOf(1)).toBe(BOB.toLowerCase());
    expect(await ownerOf(2)).toBe(ALICE.toLowerCase());
    expect(await ownerOf(3)).toBe("0x00000000000000000000000000000000000000c3");
    expect(await reached()).toBe(150);
  });

  it("reads at most 2,000 blocks a run, so a job that fell behind catches up in steps", async () => {
    const asked: [bigint, bigint][] = [];
    const chain = fakeChain({
      safeBlock: async () => 90_000n,
      transfers: async (from, to) => {
        asked.push([from, to]);
        return [];
      },
    });
    await followTransfers(env.DB, chain);
    await followTransfers(env.DB, chain);
    expect(asked).toEqual([
      [101n, 2_100n],
      [2_101n, 4_100n],
    ]);
  });

  it("waits while no new block is safe to read", async () => {
    const chain = fakeChain({
      safeBlock: async () => 100n,
      transfers: async () => expect.fail("nothing to read"),
    });
    expect(await followTransfers(env.DB, chain)).toEqual({ changed: 0, block: 100 });
  });

  it("changes nothing when the chain fails, so the next run tries the same blocks", async () => {
    const chain = fakeChain({
      safeBlock: async () => 150n,
      transfers: async () => {
        throw new Error("rpc down");
      },
    });
    await expect(followTransfers(env.DB, chain)).rejects.toThrow("rpc down");
    expect(await reached()).toBe(100);
  });

  it("refuses to start without a snapshot to follow from", async () => {
    await db.delete(jobs);
    await expect(followTransfers(env.DB, fakeChain())).rejects.toThrow(/snapshot-owners/);
  });
});
