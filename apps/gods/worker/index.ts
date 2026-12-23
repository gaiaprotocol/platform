/**
 * Serves /god/{id} and /god-viewer/{id}: one static page each, filled in with
 * the god's title, preview image and data. Everything else is a static file.
 */
interface Env {
  ASSETS: Fetcher;
  /** gaia-api, reached directly rather than over the internet. */
  API: Fetcher;
}

interface God {
  id: number;
  type: string;
  gender: string;
  image: string;
  thumbnail: string;
}

const GOD_PAGE = /^\/(god|god-viewer)\/(\d{1,4})\/?$/;

/** JSON that is safe inside a <script> element. */
const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    const match = GOD_PAGE.exec(url.pathname);
    if (!match) return env.ASSETS.fetch(request);
    const [, page, id] = match;

    const [shell, god] = await Promise.all([
      env.ASSETS.fetch(new URL(`/${page}/`, url)),
      env.API.fetch(`https://api.gaia.cc/gods/${Number(id)}`)
        .then((response) => (response.ok ? (response.json() as Promise<God>) : null))
        .catch(() => null),
    ]);
    if (!god) {
      const missing = await env.ASSETS.fetch(new URL("/404.html", url));
      return new Response(missing.body, { status: 404, headers: missing.headers });
    }

    const title = `God #${god.id}`;
    const description = `A ${god.type} ${god.gender}, one of the 3,333 Gods of Gaia Protocol.`;
    const canonical = `${url.origin}/${page}/${god.id}`;
    const set = (attribute: string, value: string) => ({
      element: (element: Element) => {
        element.setAttribute(attribute, value);
      },
    });
    const page_ = new HTMLRewriter()
      .on("title", { element: (element) => void element.setInnerContent(`${title} · The Gods`) })
      .on('meta[name="description"]', set("content", description))
      .on('meta[property="og:title"]', set("content", title))
      .on('meta[property="og:description"]', set("content", description))
      .on('meta[property="og:url"]', set("content", canonical))
      .on('meta[property="og:image"]', set("content", god.image))
      .on('link[rel="canonical"]', set("href", canonical))
      // The viewer's still image. In the page itself, it shows even where scripts cannot run.
      .on("img#still", set("src", god.thumbnail))
      .on("body", {
        element: (element) =>
          void element.append(
            `<script type="application/json" id="god-data">${scriptJson(god)}</script>`,
            {
              html: true,
            },
          ),
      })
      .transform(shell);

    const headers = new Headers(page_.headers);
    headers.set("cache-control", "public, max-age=60");
    headers.set("permissions-policy", "camera=(), geolocation=(), microphone=()");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("x-content-type-options", "nosniff");
    // Marketplaces and wallet apps show the viewer inside their own pages; nothing else may
    // be framed. The viewer gets no rule at all, because `frame-ancestors *` still shuts out
    // apps whose page has no web address.
    if (page === "god-viewer") headers.delete("content-security-policy");
    else headers.set("content-security-policy", "frame-ancestors 'none'");
    return new Response(page_.body, { status: 200, headers });
  },
} satisfies ExportedHandler<Env>;
