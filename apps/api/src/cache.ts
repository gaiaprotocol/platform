import type { Context } from "hono";

const keyFor = (path: string) => new Request(`https://cache.api.gaia.cc${path}`);

/**
 * Answers JSON from this data center's cache, making it when it is missing or
 * older than maxAge seconds. Keeps heavy collection-wide queries off the database.
 */
export async function cachedJson(c: Context, maxAge: number, make: () => Promise<string>) {
  const key = keyFor(c.req.path);
  const hit = await caches.default.match(key);
  // Cached responses cannot be changed; copy so that middleware can add headers.
  if (hit) return new Response(hit.body, hit);
  const response = new Response(await make(), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${maxAge}`,
    },
  });
  const store = caches.default.put(key, response.clone());
  try {
    c.executionCtx.waitUntil(store);
  } catch {
    await store;
  }
  return response;
}

/** Drops cached answers in this data center, after something they show has changed. */
export const forgetCached = (...paths: string[]) =>
  Promise.all(paths.map((path) => caches.default.delete(keyFor(path))));
