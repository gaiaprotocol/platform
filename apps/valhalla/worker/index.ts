import { WorkerEntrypoint } from "cloudflare:workers";
import type { Doorkeeper } from "@gaiaprotocol/valhalla/visitor";
import type { Env } from "./env.ts";

export { Hall } from "./hall.ts";

/** Everything that people see of Valhalla is in one object, close to most of them. */
const hall = (env: Env) => env.HALL.getByName("hall", { locationHint: "apac" });

/**
 * The way into the hall. Only gaia-api can come here, over a service binding, once it knows who
 * someone is and that they hold a god. Nothing on the internet reaches it.
 */
export class Messenger extends WorkerEntrypoint<Env> implements Doorkeeper {
  override fetch(request: Request) {
    return hall(this.env).fetch(request);
  }

  keepOnly(accounts: string[], madeAt: number) {
    return hall(this.env).keepOnly(accounts, madeAt);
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
