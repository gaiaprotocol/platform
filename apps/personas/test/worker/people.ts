import { env, exports } from "cloudflare:workers";
import { evictDurableObject, runInDurableObject } from "cloudflare:test";
import type { Draft, ReportReason } from "@gaiaprotocol/personas";
import type { Actor, Answer, BarePost, Viewer } from "@gaiaprotocol/personas/backstage";
import type { Judge } from "@gaiaprotocol/social/judge";
import type { Env as WorkerEnv } from "../../worker/env.ts";
import { Meter } from "../../worker/meter.ts";
import type { Timeline } from "../../worker/timeline.ts";

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {}
    interface GlobalProps {
      mainModule: typeof import("../../worker/index.ts");
      durableNamespaces: "Timeline";
    }
  }
}

export const timeline = () => env.TIMELINE.getByName("timeline");
/** The way in for gaia-api. */
export const stage = () => exports.Stage;

/** Looks into the timeline from inside. */
export const inside = <T>(look: (it: Timeline, state: DurableObjectState) => T | Promise<T>) =>
  runInDurableObject(timeline(), look);

/**
 * Says OK to everything unless a test says otherwise, because the real AI is not asked here, and
 * counts exactly instead of now and then.
 */
export const setUp = (judge: Partial<Judge> = {}) =>
  inside((it) => {
    it.judge = { text: async () => "ok", photo: async () => "ok", ...judge };
    it.meter = new Meter(it["store"], () => 0.5);
  });

/** The timeline sleeps, and then it remembers only what is written down. */
export async function fallAsleep(judge: Partial<Judge> = {}) {
  await evictDurableObject(timeline());
  await setUp(judge);
}

let nextGod = 100;
/** Someone whom gaia-api let in. */
export function person(about: Partial<Actor> = {}): Actor {
  const id = nextGod++;
  return {
    account: crypto.randomUUID(),
    covered: false,
    rehearsal: false,
    inside: true,
    wallets: [crypto.randomUUID()],
    god: { id, image: `https://god-images.gaia.cc/${id}/a.jpg` },
    official: false,
    ...about,
  };
}

/** Someone who only looks. */
export const visitor = (about: Partial<Viewer> = {}): Viewer => ({
  account: null,
  covered: false,
  rehearsal: false,
  inside: false,
  ...about,
});

/** What was answered, or an error with why not. */
export async function get<T>(answer: Promise<Answer<T>>): Promise<T> {
  const said = await answer;
  if (said.ok) return said.value;
  throw Object.assign(new Error(said.error), { status: said.status, wait: said.wait });
}

type Said = string | (Partial<Draft> & { names?: string[] });

/** Someone posts something. */
export function say(who: Actor, what: Said, more: Partial<Draft> = {}): Promise<BarePost> {
  const { names = [], ...draft } = typeof what === "string" ? { text: what } : what;
  return get(stage().write(who, { id: crypto.randomUUID(), text: "", ...draft, ...more }, names));
}

/** Someone reports a post. Each god counts once, and those who only look have none. */
export const report = (who: Viewer | Actor, code: string, why: ReportReason = "other") =>
  get(stage().report(who, code, why, "god" in who ? who.god.id : null));

/** The posts in a timeline, by what they say. */
export const read = async (who: Viewer, feed: "for-you" | "following" = "for-you") =>
  (await get(stage().timeline(who, feed, null))).items.map(({ post }) => post.text);

export const pretendDay = (day: number) => Date.now() + day * 24 * 60 * 60_000;
