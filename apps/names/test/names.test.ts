import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestHarness } from "wrangler";
import { nameInPath, pathOf, widthOf } from "../src/lib/names.ts";

/** The built site (dist) behind its Worker, with a stand-in for gaia-api. */
const server = createTestHarness({
  workers: [
    { configPath: "wrangler.jsonc" },
    { config: { name: "gaia-api", main: "test/gaia-api.ts", compatibility_date: "2026-12-01" } },
  ],
});

/** Opens a page the way a browser does. Always reads the body: the server waits for unread ones. */
async function open(path: string) {
  const response = await server.fetch(`https://names.gaia.cc${path}`, {
    headers: { "sec-fetch-mode": "navigate", accept: "text/html" },
    redirect: "manual",
  });
  const body = await response.text();
  const first = (pattern: RegExp) => pattern.exec(body)?.[1];
  return {
    status: response.status,
    headers: response.headers,
    body,
    title: first(/<title>([^<]*)<\/title>/),
    description: first(/<meta name="description" content="([^"]*)"/),
    canonical: first(/<link rel="canonical" href="([^"]*)"/),
    stone: first(/<div id="stone"([^>]*)>/),
    data: first(/<script type="application\/json" id="name-data">(.*?)<\/script>/s),
  };
}

beforeAll(async () => {
  await server.listen();
});
afterAll(() => server.close());

describe("the page of a name", () => {
  it("has the name in it before any script runs", async () => {
    const page = await open("/athena.gaia");
    expect(page.status).toBe(200);
    expect(page.title).toBe("athena.gaia · Gaia Names");
    expect(page.description).toBe("athena.gaia is the name of 0x1111…0000 on Gaia Protocol.");
    expect(page.canonical).toBe("https://names.gaia.cc/athena.gaia");
    expect(page.body).toMatch(/<span id="stone-name"[^>]*>athena<\/span>/);
    expect(page.stone).toContain('data-lettering="painted"');
    expect(JSON.parse(page.data ?? "")).toMatchObject({ name: "athena", reason: "taken" });
    expect(page.headers.get("x-robots-tag")).toBeNull();
  });

  it("works for names in other alphabets, as old links have them", async () => {
    const page = await open("/%EC%95%84%ED%85%8C%EB%82%98.gaia");
    expect(page.status).toBe(200);
    expect(page.title).toBe("아테나.gaia · Gaia Names");
    expect(page.canonical).toBe("https://names.gaia.cc/%EC%95%84%ED%85%8C%EB%82%98.gaia");
  });

  it.each([
    ["nike", "drawn", "Nobody has nike.gaia yet. Holders of The Gods can register it."],
    ["gaia", "bare", "Gaia Protocol keeps gaia.gaia."],
    ["selene", "bare", "selene.gaia was given up a short while ago and is not free yet."],
    ["luna", "bare", "luna.gaia was given up, but is still on ENS."],
    ["ares", "bare", "Someone may be registering ares.gaia right now."],
  ])("stays out of search results while nobody has %s", async (name, lettering, description) => {
    const page = await open(`/${name}.gaia`);
    expect(page.status).toBe(200);
    expect(page.headers.get("x-robots-tag")).toBe("noindex");
    expect(page.stone).toContain(`data-lettering="${lettering}"`);
    expect(page.description).toBe(description);
  });

  it("has one address: other spellings lead to it", async () => {
    const page = await open("/Athena.gaia");
    expect(page.status).toBe(301);
    expect(page.headers.get("location")).toBe("https://names.gaia.cc/athena.gaia");
  });

  it("does not exist for text that cannot be a name", async () => {
    for (const path of ["/a%20b.gaia", "/athena.nike.gaia", "/%2E%2E.gaia", "/%E0%A4%A.gaia"]) {
      const page = await open(path);
      expect(page.status, path).toBe(404);
      expect(page.body, path).toContain("Nothing is written here");
      expect(page.headers.get("content-security-policy"), path).toBe("frame-ancestors 'none'");
    }
  });

  it("cannot be broken out of by a name", async () => {
    const page = await open(`/${encodeURIComponent("</script>")}.gaia`);
    expect(page.status).toBe(200);
    expect(page.title).toBe("&lt;/script&gt;.gaia · Gaia Names");
    expect(JSON.parse(page.data ?? "")).toMatchObject({ name: "</script>" });
  });

  it("still opens when the API stumbles, and leaves the rest to the page", async () => {
    const page = await open("/stumble.gaia");
    expect(page.status).toBe(200);
    expect(page.title).toBe("stumble.gaia · Gaia Names");
    expect(page.data).toBeUndefined();
    expect(page.headers.get("x-robots-tag")).toBe("noindex");
  });
});

describe("every page", () => {
  it.each(["/", "/my/", "/athena.gaia", "/nowhere"])("%s may not be framed", async (path) => {
    const { headers } = await open(path);
    expect(headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  });

  it("answers for the policies that app stores link to", async () => {
    for (const path of ["/privacy", "/child-safety-policy"]) {
      const page = await open(path);
      expect(page.status).toBe(301);
      expect(page.headers.get("location")).toBe(`https://gaiaprotocol.com${path}`);
    }
  });
});

describe("addresses", () => {
  it("lead back to the name", () => {
    for (const name of ["athena", "아테나", "🔥", "100%"])
      expect(nameInPath(pathOf(name))).toBe(name);
    for (const path of ["/", "/my", "/athena", "/.gaia", "/a/b.gaia"])
      expect(nameInPath(path)).toBeNull();
  });

  it("make room for wide letters", () => {
    expect(widthOf("아테나")).toBeGreaterThan(widthOf("ill"));
    expect(widthOf("👨‍👩‍👧")).toBeLessThan(6);
  });
});
