import type { Clock } from "./hall.ts";

interface Env {
  API: Fetcher;
  CLOCK: Service<Clock>;
}

const APP = "http://localhost:4321/";
const cookie = (name: string, value: string, more = "") =>
  `__Host-${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${more}`;

/** The API, with two things that only the demo can do. */
export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    switch (pathname) {
      case "/demo/clock":
        await env.CLOCK.set(Number(searchParams.get("ahead")));
        return new Response("Set");
      case "/demo/enter": {
        // Signs someone in without a wallet. In the demo everyone's session is their name.
        const headers = new Headers({ location: APP });
        headers.append("set-cookie", cookie("gaia_session", searchParams.get("as") ?? ""));
        // A browser that was signed in as an operator stays covered. Here that would be in the way.
        headers.append("set-cookie", cookie("gaia_covered", "", "; Max-Age=0"));
        return new Response(null, { status: 302, headers });
      }
      default:
        return env.API.fetch(request);
    }
  },
} satisfies ExportedHandler<Env>;
