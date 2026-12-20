import { env } from "cloudflare:test";
import { categoriesOf, layersOf, type Look, partsFor } from "@gaiaprotocol/gods";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import type { Address } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import type { ChainReader } from "../src/chain.ts";
import { gods, lookCounts } from "../src/db/schema.ts";
import { LOOKS_PER_GOD_PER_DAY, LOOKS_PER_MONTH } from "../src/gods/looks.ts";
import { Browser, fakeChain, fakeImages, newWallet } from "./browser.ts";

const db = drizzle(env.DB);

/** A complete Stone Woman look built from the catalog: the first part that fits in every category. */
function catalogLook(): Look {
  const look: Look = { type: "Stone", gender: "Woman", parts: {} };
  for (const category of categoriesOf("Stone", "Woman")) {
    const part = partsFor(category, look)[0];
    if (part) look.parts[category.name] = part.name;
  }
  return look;
}

const LOOK = catalogLook();
const hair = categoriesOf("Stone", "Woman").find((category) => category.name === "Hair");
const OTHER_HAIR = hair?.parts.find(
  (part) => part.name !== LOOK.parts.Hair && !part.condition,
)?.name;

beforeEach(async () => {
  // Storage lasts for the whole file, so every test starts from a clean table.
  await db.delete(gods);
  await db.delete(lookCounts);
  await db.insert(gods).values({
    tokenId: 42,
    type: LOOK.type,
    gender: LOOK.gender,
    parts: LOOK.parts,
    image: "42/old.png",
  });
  // Every layer of the catalog, each holding its own path so that tests can read the stacking order.
  const paths = categoriesOf("Stone", "Woman").flatMap((category) =>
    category.parts.flatMap((part) => (part.images ?? []).map((layer) => `stone/${layer.path}`)),
  );
  await Promise.all(paths.map((path) => env.GOD_IMAGES.put(`parts/${path}`, path)));
});

/** A browser signed in with a wallet that the chain says holds god 42. */
async function holder(overrides: Partial<ChainReader> = {}, images = fakeImages()) {
  const wallet = newWallet();
  const browser = new Browser(
    fakeChain({ ownerOf: async () => wallet.address, ...overrides }),
    undefined,
    images.maker,
  );
  await browser.signIn(wallet);
  return { browser, wallet, calls: images.calls };
}

const save = (browser: Browser, parts: unknown, id = 42) =>
  browser.fetch("PUT", `/me/gods/${id}`, { parts });

const stored = async (key: string) => (await env.GOD_IMAGES.get(key))?.text();
const god42 = () => db.select().from(gods).where(eq(gods.tokenId, 42)).get();
const today = () => new Date().toISOString().slice(0, 10);
const counts = () => db.select().from(lookCounts).orderBy(lookCounts.period);

describe("my gods", () => {
  it("lists the gods held by any of my wallets", async () => {
    const { browser, wallet } = await holder();
    const second = newWallet();
    await browser.linkWallet(second);
    await db
      .update(gods)
      .set({ owner: second.address.toLowerCase() as Address })
      .where(eq(gods.tokenId, 42));
    const response = await browser.fetch("GET", "/me/gods");
    const body = (await response.json()) as { gods: { id: number; owner: string }[] };
    expect(body.gods).toEqual([
      expect.objectContaining({ id: 42, owner: second.address.toLowerCase() }),
    ]);
    expect(wallet.address).not.toBe(second.address);
  });

  it("asks to sign in first", async () => {
    expect((await new Browser().fetch("GET", "/me/gods")).status).toBe(401);
  });
});

describe("changing a look", () => {
  it("stacks the new layers in draw order, stores the image and its thumbnail, and records the look", async () => {
    const { browser, wallet, calls } = await holder();
    const parts = { ...LOOK.parts, Hair: OTHER_HAIR };
    const response = await save(browser, parts);
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      image: string;
      thumbnail: string;
      parts: unknown;
      owner: string;
    };

    const layers = layersOf({ ...LOOK, parts: parts as Record<string, string> }).map(
      (layer) => layer.path,
    );
    expect(calls).toEqual([layers]);
    expect(answer.parts).toEqual(parts);
    expect(answer.owner).toBe(wallet.address.toLowerCase());
    const key = answer.image.replace("https://god-images.gaia.cc/", "");
    expect(key).toMatch(/^42\/[0-9a-f-]{36}\.png$/);
    expect(answer.thumbnail).toBe(answer.image.replace(/\.png$/, ".jpg"));
    expect(await stored(key)).toBe(layers.join("|"));
    expect(await stored(key.replace(/\.png$/, ".jpg"))).toBe(`small ${layers.join("|")}`);
    expect((await env.GOD_IMAGES.head(key))?.httpMetadata?.contentType).toBe("image/png");

    const saved = await god42();
    expect(saved).toMatchObject({ image: key, parts });
    expect(saved?.changedAt).toBeInstanceOf(Date);
    // The token URI shows the new image right away.
    const metadata = (await (await browser.fetch("GET", "/god-metadata/42")).json()) as {
      image: string;
    };
    expect(metadata.image).toBe(answer.image);
  });

  it("makes no new image when nothing changed", async () => {
    const { browser, calls } = await holder();
    const response = await save(browser, LOOK.parts);
    expect(response.status).toBe(200);
    expect(calls).toEqual([]);
    expect((await god42())?.image).toBe("42/old.png");
  });

  it("asks the chain, not our copy, who holds the god", async () => {
    const { browser } = await holder({ ownerOf: async () => newWallet().address });
    await db
      .update(gods)
      .set({ owner: (await browser.me())?.wallets[0]?.toLowerCase() as Address })
      .where(eq(gods.tokenId, 42));
    const response = await save(browser, { ...LOOK.parts, Hair: OTHER_HAIR });
    expect(response.status).toBe(403);
    expect((await god42())?.image).toBe("42/old.png");
  });

  it("answers 503 when the chain cannot be reached", async () => {
    const { browser } = await holder({
      ownerOf: async () => {
        throw new Error("rpc down");
      },
    });
    expect((await save(browser, LOOK.parts)).status).toBe(503);
  });

  it("refuses parts the god cannot wear", async () => {
    const { browser, calls } = await holder();
    const response = await save(browser, { ...LOOK.parts, Hair: "Golden Crown of Nobody" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Golden Crown of Nobody is not a Hair this god can wear",
    });
    expect(calls).toEqual([]);
  });

  it.each([undefined, { parts: "Hair" }, { parts: [] }])(
    "refuses a body without parts: %j",
    async (body) => {
      const { browser } = await holder();
      expect((await browser.fetch("PUT", "/me/gods/42", body)).status).toBe(400);
    },
  );

  it("answers 404 for a god that does not exist", async () => {
    const { browser } = await holder();
    expect((await save(browser, LOOK.parts, 9999)).status).toBe(404);
  });

  it("fails without writing anything when a layer is missing", async () => {
    const { browser } = await holder();
    const parts = { ...LOOK.parts, Hair: OTHER_HAIR };
    const missing = layersOf({ ...LOOK, parts: parts as Record<string, string> }).at(-1)?.path;
    await env.GOD_IMAGES.delete(`parts/${missing}`);
    expect((await save(browser, parts)).status).toBe(500);
    expect((await god42())?.image).toBe("42/old.png");
  });

  it("needs a signed-in holder on one of our sites", async () => {
    expect((await save(new Browser(), LOOK.parts)).status).toBe(401);
    const { browser } = await holder();
    const response = await browser.fetch(
      "PUT",
      "/me/gods/42",
      { parts: LOOK.parts },
      {
        origin: "https://evil.example",
      },
    );
    expect(response.status).toBe(403);
  });
});

describe("limits on new looks", () => {
  it("counts each look that changes, against the god's day and the month", async () => {
    const { browser } = await holder();
    await save(browser, LOOK.parts);
    expect(await counts()).toEqual([]);
    await save(browser, { ...LOOK.parts, Hair: OTHER_HAIR });
    expect(await counts()).toEqual([
      { period: today().slice(0, 7), scope: "all", count: 1 },
      { period: today(), scope: "42", count: 1 },
    ]);
  });

  it(`lets a god change ${LOOKS_PER_GOD_PER_DAY} times a day`, async () => {
    const used = { period: today(), scope: "42", count: LOOKS_PER_GOD_PER_DAY };
    await db.insert(lookCounts).values(used);
    const { browser, calls } = await holder();
    const response = await save(browser, { ...LOOK.parts, Hair: OTHER_HAIR });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: "This god's look has already changed 10 times today (UTC). Try again tomorrow.",
    });
    expect(calls).toEqual([]);
    expect((await god42())?.image).toBe("42/old.png");
    // A refused look is not counted.
    expect(await counts()).toEqual([used]);
  });

  it("pauses new looks once the month's allowance is used", async () => {
    await db
      .insert(lookCounts)
      .values({ period: today().slice(0, 7), scope: "all", count: LOOKS_PER_MONTH });
    const { browser, calls } = await holder();
    const response = await save(browser, { ...LOOK.parts, Hair: OTHER_HAIR });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: "Saving new looks is paused until next month.",
    });
    expect(calls).toEqual([]);
  });

  it("answers 503 and keeps the old image when the image service fails", async () => {
    const failing = fakeImages();
    failing.maker.compose = async () => {
      throw new Error("IMAGES_TRANSFORM_ERROR 9422");
    };
    const { browser } = await holder({}, failing);
    const keys = async () =>
      (await env.GOD_IMAGES.list({ prefix: "42/" })).objects.map((object) => object.key);
    const before = await keys();
    const response = await save(browser, { ...LOOK.parts, Hair: OTHER_HAIR });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: "Could not make the new image. Try again later.",
    });
    expect((await god42())?.image).toBe("42/old.png");
    expect(await keys()).toEqual(before);
  });
});
