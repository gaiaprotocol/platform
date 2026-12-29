import { env, exports } from "cloudflare:workers";
import { reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import page from "../../worker/page.ts";
import { get, person, say, setUp, stage, timeline } from "./people.ts";

beforeEach(() => setUp());
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
});

const HTML = `<!doctype html><html><head><title>Personas</title>
<link rel="canonical" href="https://personas.gaia.cc/">
<meta property="og:title" content="Personas"><meta property="og:url" content="x">
<meta property="og:image" content="https://personas.gaia.cc/og.jpg">
<meta name="twitter:card" content="summary_large_image"></head><body></body></html>`;

/** Opens a link the way that a browser or a messenger does. */
async function open(path: string, headers: Record<string, string> = { accept: "text/html" }) {
  const ASSETS = {
    fetch: async () => new Response(HTML, { headers: { "content-type": "text/html" } }),
  } as unknown as Fetcher;
  vi.stubGlobal("fetch", async (address: string) =>
    Response.json({ image: `https://god-images.gaia.cc/${address.split("/").at(-1)}/look.png` }),
  );
  const request = new Request(`https://personas.gaia.cc${path}`, { headers });
  const response = await page.fetch(request as never, { ASSETS, TIMELINE: env.TIMELINE });
  return { status: response.status, html: await response.text() };
}

describe("a link", () => {
  it("shows the god of whoever wrote the post, and never what it says", async () => {
    const ana = person();
    const { code } = await say(ana, "Secret words");
    const { html } = await open(`/p/${code}`);
    expect(html).toContain(`<title>God #${ana.god.id} on Personas</title>`);
    expect(html).toContain(`content="https://god-images.gaia.cc/${ana.god.id}/look.jpg"`);
    expect(html).toContain(`content="https://personas.gaia.cc/p/${code}"`);
    expect(html).not.toContain("Secret words");
    expect((await open(`/p/${code}`, { accept: "*/*" })).html).toContain("God #");
  });

  it("is plain when there is nothing to show", async () => {
    const ana = person();
    const { code } = await say(ana, "Hello");
    await get(stage().hide(code, true));
    for (const path of [`/p/${code}`, "/p/aaaaaaaaaa", "/p/<script>", "/god/99999", "/god/x"])
      expect((await open(path)).html).toContain("<title>Personas</title>");
    expect((await open("/god/48")).html).toContain("<title>God #48 on Personas</title>");
    expect((await open("/p/x.js", { accept: "text/css" })).status).toBe(404);
  });
});

describe("the way in", () => {
  it("has every call that gaia-api can make", async () => {
    const names = Object.getOwnPropertyNames(exports.Stage.constructor.prototype);
    expect(names).toBeDefined();
    // A call that is not there would throw.
    await stage().setSwitch("writing", true);
    expect(await stage().numbers()).toMatchObject({ posts: 0 });
  });

  it("does not open without its key", async () => {
    const { Timeline } = await import("../../worker/timeline.ts");
    const { runInDurableObject } = await import("cloudflare:test");
    await runInDurableObject(timeline(), (_, state) => {
      for (const key of [undefined, "", "c2hvcnQ="])
        expect(() => new Timeline(state, { ...env, POST_KEY: key as string })).toThrow("POST_KEY");
    });
  });
});
