import { ELEMENTS, GENDERS } from "@gaiaprotocol/gods";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import { characterFiles } from "../src/lib/characters.ts";

/** The built site (dist) behind its Worker, with a stand-in for gaia-api. */
const server = createTestHarness({
  workers: [
    { configPath: "wrangler.jsonc" },
    { config: { name: "gaia-api", main: "test/gaia-api.ts", compatibility_date: "2026-12-01" } },
  ],
});
/** Always reads the body: the server waits for unread ones before it closes. */
async function get(path: string, headers: Record<string, string> = {}) {
  const response = await server.fetch(`https://gods.gaia.cc${path}`, { headers });
  return { status: response.status, headers: response.headers, body: await response.text() };
}

beforeAll(async () => {
  await server.listen();
});
afterAll(() => server.close());

describe("The viewer in a marketplace's frame", () => {
  it("may be framed anywhere, unlike every other page", async () => {
    const viewer = await get("/god-viewer/1");
    expect(viewer.status).toBe(200);
    expect(viewer.headers.get("content-security-policy")).toBeNull();
    for (const path of ["/", "/god/1", "/god-viewer/9"]) {
      const { headers } = await get(path);
      expect(headers.get("content-security-policy"), path).toBe("frame-ancestors 'none'");
    }
  });

  it("shows the god's still image without running any script", async () => {
    const { body } = await get("/god-viewer/1");
    const still = /<img id="still"[^>]*>/.exec(body)?.[0];
    expect(still).toContain('src="https://god-images.gaia.cc/1/test.jpg"');
    expect(still).not.toContain("hidden");
  });

  // OpenSea's frame has sandbox="allow-scripts". A page there has no origin, so the
  // browser asks for its scripts and animation files as another site would.
  it("can load its scripts and animations without an origin", async () => {
    const { body } = await get("/god-viewer/1");
    const scripts = [...body.matchAll(/<script type="module" src="(\/[^"]+)"/g)].map(
      ([, src]) => src as string,
    );
    expect(scripts).not.toHaveLength(0);
    const animations = ELEMENTS.flatMap((type) =>
      GENDERS.flatMap((gender) => {
        const { skeleton, atlas, pages } = characterFiles(type, gender);
        return [skeleton, atlas, ...pages];
      }),
    );
    for (const path of [...scripts, ...animations]) {
      const response = await get(path, { origin: "null" });
      expect(response.status, path).toBe(200);
      expect(response.headers.get("access-control-allow-origin"), path).toBe("*");
    }
  });
});
