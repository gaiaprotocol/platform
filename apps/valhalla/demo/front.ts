import { MARK, markOf } from "@gaiaprotocol/social/mark";
import type { Clock } from "./hall.ts";

interface Env {
  API: Fetcher;
  CLOCK: Service<Clock>;
}

const APP = "http://localhost:4321/";
const cookie = (name: string, value: string, more = "") =>
  `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${more}`;

/** What the API tells the apps about who is signed in. See apps/api/src/auth/mark.ts. */
async function markFor(session: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(session));
  const name = [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const mark = markOf(name.slice(0, 16), session === "operator");
  return `${MARK}=${mark}; Path=/; Secure; SameSite=Strict`;
}

/** Closed while the demo begins: the clock of the hall goes back then, which nobody else expects. */
let isClosed = false;

/** The API, with a few things that only the demo can do. */
export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    switch (pathname) {
      case "/demo/clock":
        await env.CLOCK.set(Number(searchParams.get("ahead")));
        return new Response("Set");
      case "/demo/door":
        isClosed = searchParams.get("closed") === "yes";
        return new Response("Done");
      case "/demo/enter": {
        // Signs someone in without a wallet. In the demo everyone's session is their name.
        const session = searchParams.get("as") ?? "";
        const headers = new Headers({ location: APP });
        headers.append("set-cookie", cookie("gaia_session", session));
        headers.append("set-cookie", await markFor(session));
        // A browser that was signed in as an operator stays covered. Here that would be in the way.
        headers.append("set-cookie", cookie("gaia_covered", "", "; Max-Age=0"));
        return new Response(null, { status: 302, headers });
      }
      default:
        if (isClosed && !request.headers.has("x-demo"))
          return new Response("It has not begun", { status: 503 });
        return env.API.fetch(request);
    }
  },
} satisfies ExportedHandler<Env>;
