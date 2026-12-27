import { WorkerEntrypoint } from "cloudflare:workers";
import {
  type Caller,
  callerOf,
  type Doorkeeper,
  type Roster,
} from "@gaiaprotocol/valhalla/visitor";
import type { Env } from "./env.ts";
import { Photos, problem } from "./photos.ts";

export { Hall } from "./hall.ts";

/** Everything that people see of Valhalla is in one object, close to most of them. */
const hall = (env: Env) => env.HALL.getByName("hall", { locationHint: "apac" });

/**
 * The way into the hall. Only gaia-api can come here, over a service binding, once it knows who
 * someone is and that they hold a god. Nothing on the internet reaches it.
 */
export class Messenger extends WorkerEntrypoint<Env> implements Doorkeeper {
  override async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const photo = /^\/valhalla\/photos\/([\w-]+)$/.exec(pathname)?.[1];
    if (photo && request.method === "GET") return this.showPhoto(photo, callerOf(request));
    return hall(this.env).fetch(request);
  }

  /**
   * The hall knows who may see a photo, but it does not carry it. When a hundred people open the
   * same one at once, there is not enough room for that in its memory.
   */
  private async showPhoto(id: string, caller: Caller): Promise<Response> {
    const jpeg = (await hall(this.env).maySee(id, caller))
      ? await new Photos(this.env).open(id)
      : undefined;
    if (!jpeg) return problem("This photo is not there any more", 404);
    return new Response(jpeg, {
      headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" },
    });
  }

  compare(roster: Roster) {
    return hall(this.env).compare(roster);
  }

  cover(account: string) {
    return hall(this.env).cover(account);
  }

  signOut(account: string, session?: string) {
    return hall(this.env).signOut(account, session);
  }

  erase(account: string) {
    return hall(this.env).erase(account);
  }
}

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
} satisfies ExportedHandler<Env>;
