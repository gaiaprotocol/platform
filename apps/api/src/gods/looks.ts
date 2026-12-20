import { contracts } from "@gaiaprotocol/chains";
import { changeLook, isElement, isGender, layersOf } from "@gaiaprotocol/gods";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ChainReader } from "../chain.ts";
import { gods, lookCounts, wallets } from "../db/schema.ts";
import { type ImageMaker, thumbnailKey } from "./images.ts";
import type { God } from "./routes.ts";

export type SaveResult =
  | { kind: "saved"; god: God; changed: boolean }
  | { kind: "not-found" }
  | { kind: "not-yours" }
  | { kind: "chain-down" }
  | { kind: "invalid"; error: string }
  | { kind: "limited"; error: string }
  | { kind: "images-down" };

/** How many times a god's look can change in a UTC day. */
export const LOOKS_PER_GOD_PER_DAY = 10;
/**
 * New looks across all gods in a UTC month. Each costs two of the 5,000 Cloudflare
 * Images transformations that are free a month; the rest are kept for trials.
 */
export const LOOKS_PER_MONTH = 2_400;

const myAddresses = async (db: DrizzleD1Database, userId: string) =>
  (
    await db.select({ address: wallets.address }).from(wallets).where(eq(wallets.userId, userId))
  ).map((wallet) => wallet.address);

/** Gods held by any of the account's wallets, as of the last copy from the chain. */
export async function myGods(db: DrizzleD1Database, userId: string): Promise<God[]> {
  const addresses = await myAddresses(db, userId);
  if (!addresses.length) return [];
  return db.select().from(gods).where(inArray(gods.owner, addresses)).orderBy(asc(gods.tokenId));
}

/** Counts a new look against the limits. Answers why it may not be made, if it may not. */
async function countLook(db: DrizzleD1Database, tokenId: number, now: Date) {
  const day = now.toISOString().slice(0, 10);
  const month = day.slice(0, 7);
  const god = String(tokenId);
  const counts = await db
    .select()
    .from(lookCounts)
    .where(
      or(
        and(eq(lookCounts.period, day), eq(lookCounts.scope, god)),
        and(eq(lookCounts.period, month), eq(lookCounts.scope, "all")),
      ),
    );
  const countOf = (period: string) => counts.find((row) => row.period === period)?.count ?? 0;
  if (countOf(day) >= LOOKS_PER_GOD_PER_DAY)
    return `This god's look has already changed ${LOOKS_PER_GOD_PER_DAY} times today (UTC). Try again tomorrow.`;
  if (countOf(month) >= LOOKS_PER_MONTH) return "Saving new looks is paused until next month.";
  const add = (period: string, scope: string) =>
    db
      .insert(lookCounts)
      .values({ period, scope, count: 1 })
      .onConflictDoUpdate({
        target: [lookCounts.period, lookCounts.scope],
        set: { count: sql`${lookCounts.count} + 1` },
      });
  await db.batch([add(day, god), add(month, "all")]);
  return undefined;
}

const sameParts = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([category, part]) => b[category] === part);

const immutable = (contentType: string) => ({
  contentType,
  cacheControl: "public, max-age=31536000, immutable",
});

/**
 * Gives a god a new look chosen by its holder. Ownership is asked of the chain
 * itself, not our copy. Earlier images stay in the bucket: marketplaces and
 * people may still link to them. Looks that change count against
 * LOOKS_PER_GOD_PER_DAY and LOOKS_PER_MONTH.
 */
export async function saveLook(args: {
  db: DrizzleD1Database;
  bucket: R2Bucket;
  chain: ChainReader;
  images: ImageMaker;
  userId: string;
  tokenId: number;
  requested: Record<string, unknown>;
}): Promise<SaveResult> {
  const { db, bucket, chain, images, userId, tokenId, requested } = args;
  const god = await db.select().from(gods).where(eq(gods.tokenId, tokenId)).get();
  if (!god || !isElement(god.type) || !isGender(god.gender)) return { kind: "not-found" };

  let owner: string | null;
  try {
    owner = (await chain.ownerOf(tokenId))?.toLowerCase() ?? null;
  } catch {
    return { kind: "chain-down" };
  }
  if (!owner) return { kind: "not-found" };
  if (!(await myAddresses(db, userId)).includes(owner as `0x${string}`))
    return { kind: "not-yours" };

  const look = { type: god.type, gender: god.gender, parts: god.parts };
  const change = changeLook(look, requested);
  if (!change.ok) return { kind: "invalid", error: change.error };
  if (sameParts(change.parts, god.parts)) return { kind: "saved", god, changed: false };

  const limited = await countLook(db, tokenId, new Date());
  if (limited) return { kind: "limited", error: limited };

  const layers = await Promise.all(
    layersOf({ ...look, parts: change.parts }).map(async (layer) => {
      const object = await bucket.get(`parts/${layer.path}`);
      if (!object) throw new Error(`The layer ${layer.path} is missing from the bucket`);
      return new Uint8Array(await object.arrayBuffer());
    }),
  );
  let made: { png: Uint8Array; thumbnail: Uint8Array };
  try {
    made = await images.compose(layers);
  } catch (error) {
    console.error(
      `Composing god ${tokenId}: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return { kind: "images-down" };
  }
  const { png, thumbnail } = made;
  const image = `${tokenId}/${crypto.randomUUID()}.png`;
  await Promise.all([
    bucket.put(image, png, { httpMetadata: immutable("image/png") }),
    bucket.put(thumbnailKey(image), thumbnail, { httpMetadata: immutable("image/jpeg") }),
  ]);
  const saved = await db
    .update(gods)
    .set({ parts: change.parts, image, changedAt: new Date(), owner: owner as `0x${string}` })
    .where(eq(gods.tokenId, tokenId))
    .returning()
    .get();
  return { kind: "saved", god: saved, changed: true };
}

/** Asks OpenSea to read a god's metadata again, so that the new image shows there soon. */
export async function refreshOpenSea(apiKey: string, tokenId: number) {
  const response = await fetch(
    `https://api.opensea.io/api/v2/chain/ethereum/contract/${contracts.gods.address}/nfts/${tokenId}/refresh`,
    { method: "POST", headers: { "x-api-key": apiKey, accept: "application/json" } },
  );
  if (!response.ok) console.error(`OpenSea refresh for god ${tokenId}: ${response.status}`);
}
