import type { Env } from "./env.ts";

/** Everything in Personas is in one object, close to most of the people there. */
export const timelineOf = (env: Pick<Env, "TIMELINE">) =>
  env.TIMELINE.getByName("timeline", { locationHint: "apac" });

const SITE = "https://personas.gaia.cc";
const PICTURES = "https://api.gaia.cc/god-metadata";

/** Which god a link is about, if it is about one. */
async function godAt(path: string, env: Pick<Env, "TIMELINE">): Promise<number | null> {
  const [, kind, what = ""] = path.split("/");
  if (kind === "god" && /^\d{1,4}$/.test(what)) return Number(what);
  if (kind === "p" && /^[a-z\d]{10}$/.test(what))
    return timelineOf(env)
      .preview(what)
      .catch(() => null);
  return null;
}

/** Where the picture of a god is. It changes when its holder gives it another look. */
async function pictureOf(god: number): Promise<string | undefined> {
  try {
    const response = await fetch(`${PICTURES}/${god}`, {
      signal: AbortSignal.timeout(2_000),
      cf: { cacheTtl: 3_600, cacheEverything: true },
    });
    const { image } = (await response.json()) as { image?: unknown };
    return typeof image === "string" && image.startsWith("https://god-images.gaia.cc/")
      ? image.replace(/\.png$/, ".jpg")
      : undefined;
  } catch {
    return undefined;
  }
}

/** Writes the title and the picture that a link shows elsewhere into the page. */
function withPreview(page: Response, title: string, address: string, picture?: string): Response {
  const set = (name: string, value: string) => ({
    element: (element: Element) => void element.setAttribute(name, value),
  });
  const rewriter = new HTMLRewriter()
    .on("title", { element: (element) => void element.setInnerContent(title) })
    .on('meta[property="og:title"]', set("content", title))
    .on('meta[property="og:url"]', set("content", address))
    .on('link[rel="canonical"]', set("href", address));
  if (picture)
    rewriter
      .on('meta[property="og:image"]', set("content", picture))
      .on('meta[name="twitter:card"]', set("content", "summary"));
  return rewriter.transform(page);
}

/**
 * What the internet gets: the app itself. Its files are sent without this. Only links to a post or
 * to a person come here, so that they show a god wherever someone shares them. They never show what
 * anyone wrote: that is not in the page, and the people who run Gaia would come across it.
 */
export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!request.headers.get("accept")?.includes("text/html") && !isRobot(request))
      return new Response("Not found", { status: 404 });
    const page = await env.ASSETS.fetch(new URL("/", request.url));
    const god = await godAt(pathname, env);
    if (god === null) return page;
    return withPreview(page, `God #${god} on Personas`, `${SITE}${pathname}`, await pictureOf(god));
  },
} satisfies ExportedHandler<Pick<Env, "ASSETS" | "TIMELINE">>;

/** Some that make previews ask for anything at all. */
const isRobot = (request: Request) => (request.headers.get("accept") ?? "*/*").includes("*/*");
