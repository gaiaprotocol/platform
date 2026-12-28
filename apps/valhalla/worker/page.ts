import type { Env } from "./env.ts";

/**
 * What the internet gets: the app itself. Its files are sent without this, and so is its page for
 * browsers that open an address of it. What is left are files that are not there, and must not
 * look like the page, and browsers from before 2023, which do not say that they open an address.
 */
export default {
  fetch: (request, env) =>
    request.headers.get("accept")?.includes("text/html")
      ? env.ASSETS.fetch(request)
      : new Response("Not found", { status: 404 }),
} satisfies ExportedHandler<Pick<Env, "ASSETS">>;
