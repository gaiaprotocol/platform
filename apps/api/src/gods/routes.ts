import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { gods } from "../db/schema.ts";
import type { Env } from "../env.ts";

type God = typeof gods.$inferSelect;

const IMAGES = "https://god-images.gaia.cc";
const SITE = "https://gods.gaia.cc";

const imageUrl = (god: God) => `${IMAGES}/${god.image}`;
const traits = (god: God) => ({ Type: god.type, Gender: god.gender });

/** Metadata in the format marketplaces read (ERC-721 metadata, OpenSea attributes). */
function marketplaceMetadata(god: God) {
  const image = imageUrl(god);
  return {
    name: `God #${god.tokenId}`,
    description: `A membership NFT collection of Gaia Protocol consisting of 3,333 NFTs\n\nDownload Image: ${image}`,
    image,
    external_url: `${SITE}/`,
    animation_url: `${SITE}/god-viewer/${god.tokenId}`,
    attributes: Object.entries({ ...traits(god), ...god.parts }).map(([trait_type, value]) => ({
      trait_type,
      value,
    })),
  };
}

/** The record that gods.gaia.cc draws its viewer from. */
function viewerRecord(god: God) {
  return {
    collection: "gaia-protocol-gods",
    id: god.tokenId,
    name: `God #${god.tokenId}`,
    description: `#${god.tokenId}`,
    image: imageUrl(god),
    external_url: `${SITE}/`,
    traits: traits(god),
    parts: god.parts,
  };
}

const findGod = (db: D1Database, param: string): Promise<God | undefined> => {
  const tokenId = /^\d{1,4}$/.test(param) ? Number(param) : -1;
  return drizzle(db).select().from(gods).where(eq(gods.tokenId, tokenId)).get();
};

const readableAnywhere = cors({ origin: "*", allowMethods: ["GET"] });

/**
 * Public, read-only NFT data. The Gods contract points every token URI at
 * /god-metadata/{id} for good, so that path can never change or go away.
 */
export const godRoutes = new Hono<{ Bindings: Env }>()
  .use("/god-metadata/*", readableAnywhere)
  .use("/nft/*", readableAnywhere)
  .get("/god-metadata/:id", async (c) => {
    const god = await findGod(c.env.DB, c.req.param("id"));
    if (!god) return c.json({ error: "Not found" }, 404);
    c.header("Cache-Control", "public, max-age=300");
    return c.json(marketplaceMetadata(god));
  })
  .get("/nft/gaia-protocol-gods/:id", async (c) => {
    const god = await findGod(c.env.DB, c.req.param("id"));
    if (!god) return c.json({ error: "Not found" }, 404);
    c.header("Cache-Control", "public, max-age=300");
    return c.json(viewerRecord(god));
  });
