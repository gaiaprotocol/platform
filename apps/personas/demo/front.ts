import { MARK, markOf } from "@gaiaprotocol/social/mark";
import type { Clock } from "./stage.ts";

interface Env {
  API: Fetcher;
  CLOCK: Service<Clock>;
  PHOTOS: R2Bucket;
  DB: D1Database;
}

const APP = "http://localhost:4322/";
const cookie = (name: string, value: string, more = "") =>
  `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${value ? more : "; Max-Age=0"}`;

async function hashOf(session: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(session));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What the API tells the apps about who is signed in. See apps/api/src/auth/mark.ts. */
async function markFor(session: string): Promise<string> {
  const name = (await hashOf(session)).slice(0, 16);
  const mark = session ? markOf(name, session === "gaia") : "";
  return `${MARK}=${mark}; Path=/; Secure; SameSite=Strict${mark ? "" : "; Max-Age=0"}`;
}

/** Whoever signed out can come in again. */
const signIn = async (env: Env, session: string) =>
  env.DB.prepare(
    `INSERT OR IGNORE INTO sessions (token_hash, user_id, expires_at)
     SELECT ?, id, god_checked_at FROM users WHERE id = ?`,
  )
    .bind(await hashOf(session), session)
    .run();

/** The API, with a few things that only the demo can do. */
export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname.startsWith("/demo/photos/")) {
      // In the open the bucket has an address of its own.
      const photo = await env.PHOTOS.get(pathname.slice("/demo/photos/".length));
      const headers = { "access-control-allow-origin": "*", "cache-control": "max-age=600" };
      return new Response(photo?.body ?? null, { status: photo ? 200 : 404, headers });
    }
    switch (pathname) {
      case "/demo/clock":
        await env.CLOCK.set(Number(searchParams.get("ahead")));
        return new Response("Set");
      case "/demo/enter": {
        // Signs someone in without a wallet. In the demo everyone's session is their name.
        const session = searchParams.get("as") ?? "";
        await signIn(env, session);
        const headers = new Headers({ location: `${APP}${searchParams.get("to") ?? ""}` });
        headers.append("set-cookie", cookie("gaia_session", session));
        headers.append("set-cookie", await markFor(session));
        headers.append("set-cookie", cookie("gaia_mask", searchParams.get("mask") ?? ""));
        // A browser that was signed in as an operator stays covered. Here that would be in the way.
        headers.append("set-cookie", cookie("gaia_covered", ""));
        return new Response(null, { status: 302, headers });
      }
      default:
        return env.API.fetch(request);
    }
  },
} satisfies ExportedHandler<Env>;
