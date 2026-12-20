import { contracts } from "@gaiaprotocol/chains";
import { changeLook, isElement, isGender, layersOf } from "@gaiaprotocol/gods";
import { asc, eq, inArray } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ChainReader } from "../chain.ts";
import { gods, wallets } from "../db/schema.ts";
import { type ImageMaker, thumbnailKey } from "./images.ts";
import type { God } from "./routes.ts";

export type SaveResult =
  | { kind: "saved"; god: God; changed: boolean }
  | { kind: "not-found" }
  | { kind: "not-yours" }
  | { kind: "chain-down" }
  | { kind: "invalid"; error: string };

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
 * people may still link to them.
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

  const layers = await Promise.all(
    layersOf({ ...look, parts: change.parts }).map(async (layer) => {
      const object = await bucket.get(`parts/${layer.path}`);
      if (!object) throw new Error(`The layer ${layer.path} is missing from the bucket`);
      return new Uint8Array(await object.arrayBuffer());
    }),
  );
  const { png, thumbnail } = await images.compose(layers);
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
