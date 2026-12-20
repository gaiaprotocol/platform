import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { gods, jobs } from "../src/db/schema.ts";
import { fakeChain, fakeImages } from "./browser.ts";

const app = createApp(fakeChain(), () => fakeImages().maker);
const get = (path: string) => app.request(path, {}, env);
const HOLDER = "0x00000000000000000000000000000000000000aa";

beforeAll(async () => {
  const db = drizzle(env.DB);
  await db
    .insert(gods)
    .values([
      {
        tokenId: 2,
        type: "Water",
        gender: "Man",
        parts: { Hair: "Wave", Outer: "None" },
        image: "2/b.png",
        owner: HOLDER,
      },
      {
        tokenId: 0,
        type: "Fire",
        gender: "Woman",
        parts: { Hair: "Flame", Outer: "None" },
        image: "0/a.png",
        owner: HOLDER,
        changedAt: new Date("2026-12-01T00:00:00Z"),
      },
      { tokenId: 7, type: "Fire", gender: "Man", parts: { Hair: "Flame" }, image: "7/c.png" },
    ])
    .onConflictDoNothing();
  await db
    .insert(jobs)
    .values({ name: "owners", block: 1, finishedAt: new Date("2026-12-20T01:02:03Z") })
    .onConflictDoNothing();
});

describe("the collection", () => {
  it("lists every god in token order, with thumbnails and holders", async () => {
    const response = await get("/gods");
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    const body = (await response.json()) as { gods: { id: number }[]; ownersAt: string };
    expect(body.ownersAt).toBe("2026-12-20T01:02:03.000Z");
    expect(body.gods.map((god) => god.id)).toEqual([0, 2, 7]);
    expect(body.gods[0]).toEqual({
      id: 0,
      type: "Fire",
      gender: "Woman",
      parts: { Hair: "Flame", Outer: "None" },
      thumbnail: "https://god-images.gaia.cc/0/a.jpg",
      owner: HOLDER,
    });
    expect(body.gods[2]).toMatchObject({ id: 7, owner: null });
  });

  it("counts every trait across the collection", async () => {
    const response = await get("/gods/traits");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      total: 3,
      traits: {
        Type: { Fire: 2, Water: 1 },
        Gender: { Man: 2, Woman: 1 },
        Hair: { Flame: 2, Wave: 1 },
        Outer: { None: 2 },
      },
    });
  });

  it("answers one god with its full image", async () => {
    const response = await get("/gods/0");
    expect(response.headers.get("cache-control")).toBe("no-cache");
    expect(await response.json()).toEqual({
      id: 0,
      type: "Fire",
      gender: "Woman",
      parts: { Hair: "Flame", Outer: "None" },
      image: "https://god-images.gaia.cc/0/a.png",
      thumbnail: "https://god-images.gaia.cc/0/a.jpg",
      owner: HOLDER,
      changedAt: "2026-12-01T00:00:00.000Z",
      metadata: "https://api.gaia.cc/god-metadata/0",
    });
  });

  it.each(["9999", "abc", "-1"])("answers 404 for god %s", async (id) => {
    expect((await get(`/gods/${id}`)).status).toBe(404);
  });
});
