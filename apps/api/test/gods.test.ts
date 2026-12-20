import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { gods } from "../src/db/schema.ts";
import { fakeChain, fakeImages } from "./browser.ts";

const app = createApp(fakeChain(), () => fakeImages().maker);
const get = (path: string) => app.request(path, {}, env);

beforeEach(async () => {
  await drizzle(env.DB)
    .insert(gods)
    .values({
      tokenId: 1,
      type: "Stone",
      gender: "Woman",
      parts: { Body: "Chiton", Hair: "Pontiff" },
      image: "1/a.png",
    })
    .onConflictDoNothing();
});

describe("The Gods metadata", () => {
  it("answers the token URI with marketplace metadata", async () => {
    const response = await get("/god-metadata/1");
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      name: "God #1",
      description:
        "A membership NFT collection of Gaia Protocol consisting of 3,333 NFTs\n\nDownload Image: https://god-images.gaia.cc/1/a.png",
      image: "https://god-images.gaia.cc/1/a.png",
      external_url: "https://gods.gaia.cc/",
      animation_url: "https://gods.gaia.cc/god-viewer/1",
      attributes: [
        { trait_type: "Type", value: "Stone" },
        { trait_type: "Gender", value: "Woman" },
        { trait_type: "Body", value: "Chiton" },
        { trait_type: "Hair", value: "Pontiff" },
      ],
    });
  });

  it("answers the viewer with the same god", async () => {
    const response = await get("/nft/gaia-protocol-gods/1");
    expect(await response.json()).toMatchObject({
      collection: "gaia-protocol-gods",
      id: 1,
      traits: { Type: "Stone", Gender: "Woman" },
      parts: { Body: "Chiton", Hair: "Pontiff" },
    });
  });

  it.each(["9999", "-1", "1.5", "1e2", "abc", "%20"])("answers 404 for token %s", async (id) => {
    expect((await get(`/god-metadata/${id}`)).status).toBe(404);
  });
});

describe("the API itself", () => {
  it("reports healthy when the database answers", async () => {
    expect(await (await get("/health")).json()).toEqual({ ok: true });
  });

  it("answers unknown paths with JSON, not HTML", async () => {
    const response = await get("/get-profile");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("application/json");
  });
});
