import { createReadStream, statSync } from "node:fs";
import { cp } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";

const FILES = fileURLToPath(new URL("../../gods/public/animations/", import.meta.url));
const TYPES: Record<string, string> = { ".json": "application/json", ".webp": "image/webp" };

/** Pages with a file of their own. */
const PAGES = ["/", "/rules", "/rules/"];

/**
 * The files that the gods move with belong to apps/gods. This puts a copy into what we build, so
 * that they are in the repository once and Personas still needs no other site to show them. While
 * someone works on the app, it also sends its page for every address in it, as Cloudflare does.
 */
export const personas: AstroIntegration = {
  name: "personas",
  hooks: {
    "astro:server:setup": ({ server }) => {
      server.middlewares.use((request, _response, next) => {
        const { pathname } = new URL(request.url ?? "", "http://localhost");
        if (request.headers["sec-fetch-mode"] === "navigate" && !PAGES.includes(pathname))
          request.url = "/";
        next();
      });
      server.middlewares.use("/animations", ({ url = "" }, response, next) => {
        const file = join(FILES, basename(new URL(url, "http://localhost").pathname));
        if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return next();
        response.setHeader("content-type", TYPES[extname(file)] ?? "text/plain");
        createReadStream(file).pipe(response);
      });
    },
    "astro:build:done": ({ dir }) =>
      cp(FILES, fileURLToPath(new URL("animations/", dir)), { recursive: true }),
  },
};
