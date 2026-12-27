import {
  letteringOf,
  nameInPath,
  type NameRecord,
  pathOf,
  SUFFIX_WIDTH,
  widthOf,
} from "../src/lib/names.ts";

/**
 * Serves /{name}.gaia: one static page, filled in with the name and what gaia-api
 * knows about it. Everything else is a static file.
 */
interface Env {
  ASSETS: Fetcher;
  /** gaia-api, reached directly rather than over the internet. */
  API: Fetcher;
}

const SITE = "https://names.gaia.cc";

/** JSON that is safe inside a <script> element. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

/** One sentence about the name, for search results and link previews. */
function describe({ name, available, reason, holder }: NameRecord): string {
  if (holder)
    return `${name}.gaia is the name of ${holder.address.slice(0, 6)}…${holder.address.slice(-4)} on Gaia Protocol.`;
  if (available) return `Nobody has ${name}.gaia yet. Holders of The Gods can register it.`;
  switch (reason) {
    case "reserved":
      return `Gaia Protocol keeps ${name}.gaia.`;
    case "on-ens":
      return `${name}.gaia was given up, but is still on ENS.`;
    case "claiming":
      return `Someone may be registering ${name}.gaia right now.`;
    default:
      return `${name}.gaia was given up a short while ago and is not free yet.`;
  }
}

/** The record; "unusable" for text that cannot be a name; null when the API does not answer. */
async function lookUp(env: Env, typed: string): Promise<NameRecord | "unusable" | null> {
  try {
    const response = await env.API.fetch(`https://api.gaia.cc/names/${encodeURIComponent(typed)}`);
    if (response.ok) return await response.json<NameRecord>();
    return response.status === 400 ? "unusable" : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const typed = nameInPath(url.pathname);
    if (typed === null || !["GET", "HEAD"].includes(request.method))
      return env.ASSETS.fetch(request);

    // A dot would leave the API's path, and no name has one.
    const record = typed.includes(".") ? "unusable" : await lookUp(env, typed);
    if (record === "unusable") {
      const missing = await env.ASSETS.fetch(new URL("/404.html", url));
      return new Response(missing.body, { status: 404, headers: missing.headers });
    }
    // One address per name: capitals and the like lead to the name as it is kept.
    if (record && record.name !== typed)
      return Response.redirect(new URL(pathOf(record.name), url).href, 301);

    const shell = await env.ASSETS.fetch(new URL("/name/", url));
    const headers = new Headers(shell.headers);
    headers.set("permissions-policy", "camera=(), geolocation=(), microphone=()");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("x-content-type-options", "nosniff");
    headers.set("content-security-policy", "frame-ancestors 'none'");
    headers.set("cache-control", "no-cache");
    // The page was just made for this name: the shell's own version says nothing about it.
    headers.delete("etag");
    if (!record?.holder) headers.set("x-robots-tag", "noindex");

    // Without an answer the page still opens, and asks the API again by itself.
    const name = record?.name ?? typed;
    const canonical = SITE + pathOf(name);
    const set = (attribute: string, value: string) => ({
      element: (element: Element) => void element.setAttribute(attribute, value),
    });
    const fill = (text: string) => ({
      element: (element: Element) => void element.setInnerContent(text),
    });
    const page = new HTMLRewriter()
      .on("title", fill(`${name}.gaia · Gaia Names`))
      .on('meta[property="og:title"]', set("content", `${name}.gaia`))
      .on('meta[property="og:url"]', set("content", canonical))
      .on('link[rel="canonical"]', set("href", canonical))
      // The stone, as it looks before any script has run.
      .on("#stone", set("style", `--width:${widthOf(name) + SUFFIX_WIDTH}`))
      .on("#stone-name", fill(name));
    if (record) {
      const description = describe(record);
      page
        .on('meta[name="description"]', set("content", description))
        .on('meta[property="og:description"]', set("content", description))
        .on("#stone", set("data-lettering", letteringOf(record)))
        .on("body", {
          element: (element) =>
            void element.append(
              `<script type="application/json" id="name-data">${scriptJson(record)}</script>`,
              { html: true },
            ),
        });
    }
    return page.transform(new Response(shell.body, { headers }));
  },
} satisfies ExportedHandler<Env>;
