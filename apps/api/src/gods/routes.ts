import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { cachedJson } from "../cache.ts";
import { gods } from "../db/schema.ts";
import type { Env } from "../env.ts";
import { thumbnailKey } from "./images.ts";
import { OWNERS_JOB } from "./owners.ts";

export type God = typeof gods.$inferSelect;

export const IMAGES = "https://god-images.gaia.cc";
const SITE = "https://gods.gaia.cc";
const API = "https://api.gaia.cc";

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

/** One god as the Gaia apps see it. */
export const godRecord = (god: God) => ({
  id: god.tokenId,
  type: god.type,
  gender: god.gender,
  parts: god.parts,
  image: imageUrl(god),
  thumbnail: `${IMAGES}/${thumbnailKey(god.image)}`,
  owner: god.owner,
  changedAt: god.changedAt?.toISOString() ?? null,
  metadata: `${API}/god-metadata/${god.tokenId}`,
});

export const findGod = (db: D1Database, param: string): Promise<God | undefined> => {
  const tokenId = /^\d{1,4}$/.test(param) ? Number(param) : -1;
  return drizzle(db).select().from(gods).where(eq(gods.tokenId, tokenId)).get();
};

/*
 * The whole collection is built as one JSON string inside the database, so that
 * the Worker passes it on without parsing 3,333 rows itself.
 */
const LIST_SQL = `
SELECT json_object(
  'gods', json_group_array(json_object(
    'id', token_id, 'type', type, 'gender', gender, 'parts', json(parts),
    'thumbnail', '${IMAGES}/' || replace(image, '.png', '.jpg'),
    'owner', owner)),
  'ownersAt', (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', finished_at / 1000.0, 'unixepoch')
               FROM jobs WHERE name = '${OWNERS_JOB}')
) AS body
FROM (SELECT * FROM gods ORDER BY token_id)`;

const TRAITS_SQL = `
SELECT 'Type' AS trait, type AS value, count(*) AS n FROM gods GROUP BY type
UNION ALL SELECT 'Gender', gender, count(*) FROM gods GROUP BY gender
UNION ALL SELECT part.key, part.value, count(*) FROM gods, json_each(gods.parts) AS part
  GROUP BY part.key, part.value`;

async function traitCounts(db: D1Database) {
  const { results } = await db
    .prepare(TRAITS_SQL)
    .all<{ trait: string; value: string; n: number }>();
  const counts: Record<string, Record<string, number>> = {};
  for (const { trait, value, n } of results) (counts[trait] ??= {})[value] = n;
  const total = Object.values(counts.Type ?? {}).reduce((sum, n) => sum + n, 0);
  return JSON.stringify({ total, traits: counts });
}

const readableAnywhere = cors({ origin: "*", allowMethods: ["GET"] });

/**
 * Public, read-only NFT data. The Gods contract points every token URI at
 * /god-metadata/{id} for good, so that path can never change or go away.
 */
export const godRoutes = new Hono<{ Bindings: Env }>()
  .use("/god-metadata/*", readableAnywhere)
  .use("/nft/*", readableAnywhere)
  .use("/gods", readableAnywhere)
  .use("/gods/*", readableAnywhere)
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
  })
  .get("/gods", (c) =>
    cachedJson(c, 60, async () => {
      const body = await c.env.DB.prepare(LIST_SQL).first<string>("body");
      if (!body) throw new Error("The collection query answered nothing");
      return body;
    }),
  )
  .get("/gods/traits", (c) => cachedJson(c, 300, () => traitCounts(c.env.DB)))
  .get("/gods/:id", async (c) => {
    const god = await findGod(c.env.DB, c.req.param("id"));
    if (!god) return c.json({ error: "Not found" }, 404);
    c.header("Cache-Control", "no-cache");
    return c.json(godRecord(god));
  });
