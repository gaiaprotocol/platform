import { Hono } from "hono";
import { routePath } from "hono/route";
import type { Env } from "./env.ts";
import { godRoutes } from "./gods/routes.ts";

export const app = new Hono<{ Bindings: Env }>()
  .get("/", (c) => c.json({ name: "Gaia API", docs: "https://github.com/gaiaprotocol/platform" }))
  .get("/health", async (c) => {
    await c.env.DB.prepare("SELECT 1").run();
    return c.json({ ok: true });
  })
  .route("/", godRoutes)
  .notFound((c) => c.json({ error: "Not found" }, 404))
  .onError((error, c) => {
    // Log what failed and where, never the request body or headers.
    console.error(
      `${c.req.method} ${routePath(c)}: ${error instanceof Error ? error.message : "unknown error"}`,
    );
    return c.json({ error: "Something went wrong" }, 500);
  });
