import { WorkerEntrypoint } from "cloudflare:workers";
import type { Backstage } from "@gaiaprotocol/personas/backstage";
import type { Env } from "./env.ts";
import { timelineOf } from "./page.ts";

export { default } from "./page.ts";
export { Timeline } from "./timeline.ts";

/** All that gaia-api can ask for. The compiler notices when one is missing. */
const METHODS = {
  alerts: true,
  block: true,
  blocked: true,
  bookmarks: true,
  circle: true,
  claim: true,
  claimed: true,
  compare: true,
  conversation: true,
  cover: true,
  dossier: true,
  erase: true,
  follow: true,
  hide: true,
  mark: true,
  numbers: true,
  object: true,
  pin: true,
  report: true,
  sawAlerts: true,
  setSwitch: true,
  setUp: true,
  shelf: true,
  shutOut: true,
  signOut: true,
  standing: true,
  suggestions: true,
  sweep: true,
  tagged: true,
  takeBack: true,
  timeline: true,
  trends: true,
  unblock: true,
  write: true,
} satisfies Record<keyof Backstage, true>;

// oxlint-disable-next-line no-unsafe-declaration-merging
export interface Stage extends Backstage {}

/**
 * The way to the timeline. Only gaia-api can come here, over a service binding, once it knows who
 * someone is. Nothing on the internet reaches it. Photos and sockets come as requests, and
 * everything else as a call.
 */
// oxlint-disable-next-line no-unsafe-declaration-merging
export class Stage extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Promise<Response> {
    return timelineOf(this.env).fetch(request);
  }
}

for (const name of Object.keys(METHODS) as (keyof Backstage)[])
  Object.defineProperty(Stage.prototype, name, {
    value(this: { env: Env }, ...asked: unknown[]) {
      const timeline = timelineOf(this.env) as unknown as Record<
        string,
        (...asked: unknown[]) => unknown
      >;
      return timeline[name]?.(...asked);
    },
  });
