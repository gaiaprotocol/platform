import { Hono } from "hono";
import { routePath } from "hono/route";
import { accountRoutes } from "./account/routes.ts";
import type { ChainReader } from "./chain.ts";
import type { Env } from "./env.ts";
import type { ImageMaker } from "./gods/images.ts";
import { godRoutes } from "./gods/routes.ts";
import { nameRoutes } from "./names/routes.ts";
import { personasRoutes } from "./personas/routes.ts";
import { valhallaRoutes } from "./valhalla/routes.ts";

/**
 * Search engines run our apps to see what is on their pages. They find Personas itself, but may not
 * ask for what people write there, so that it does not turn up in search results.
 */
const ROBOTS = `User-agent: *
Allow: /personas/start$
Disallow: /personas/
`;

/** imagesFor gives what stacks a god's layers, from the bindings of the request. */
export function createApp(chain: ChainReader, imagesFor: (env: Env) => ImageMaker) {
  return new Hono<{ Bindings: Env }>()
    .get("/", (c) =>
      c.json({
        name: "Gaia API",
        docs: "https://github.com/gaiaprotocol/platform/tree/main/apps/api",
      }),
    )
    .get("/robots.txt", (c) => c.text(ROBOTS))
    .get("/health", async (c) => {
      await c.env.DB.prepare("SELECT 1").run();
      return c.json({ ok: true });
    })
    .route("/", godRoutes)
    .route("/", nameRoutes(chain))
    .route("/", accountRoutes(chain, imagesFor))
    .route("/", valhallaRoutes(chain))
    .route("/", personasRoutes(chain))
    .notFound((c) => c.json({ error: "Not found" }, 404))
    .onError((error, c) => {
      // Log what failed and where, never the request body or headers. An error about JSON quotes it.
      const isOurs = error instanceof Error && !(error instanceof SyntaxError);
      console.error(`${c.req.method} ${routePath(c)}: ${isOurs ? error.message : "failed"}`);
      return c.json({ error: "Something went wrong" }, 500);
    });
}
