import {
  AUDIENCES,
  type Audience,
  CLAIMS,
  type Draft,
  type Feed,
  LIMITS,
  MARKS,
  type Page,
  type Person,
  type Profile,
  REPORTS,
  SHELVES,
  type Start,
} from "@gaiaprotocol/personas";
import type { Actor, Answer, Backstage, Viewer } from "@gaiaprotocol/personas/backstage";
import { namesIn } from "@gaiaprotocol/personas/words";
import { type Context, Hono } from "hono";
import { methodOverride } from "hono/method-override";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { getAccount } from "../account/accounts.ts";
import { currentSession } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import type { Env } from "../env.ts";
import { type AppContext, db, forOurApps, isFromOurApps, isRecord, signInFirst } from "../http.ts";
import { parseName } from "../names/rules.ts";
import { coverOperators, isOperator } from "../ours.ts";
import { dressAlerts, dressAll, dressPage, dressPeople } from "./dress.ts";
import {
  accountsLike,
  accountsNamed,
  facesOf,
  godsCalled,
  godsWith,
  type Holder,
  holderOf,
  personFrom,
  type Reader,
} from "./faces.ts";
import { actorFrom, isReady, moveMask, renewMask, type Visit, visitOf } from "./visit.ts";

type Said = AppContext | Context;
const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  options.includes(value as T);
const isText = (value: unknown, most: number): value is string =>
  typeof value === "string" && value.length <= most;
const isCode = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z\d]{10}$/.test(value);
const isGod = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < 10_000;

/** How long everyone who is not signed in gets the same page. */
const SHARED_FOR = 30;

const say = (c: Said, error: string, status: ContentfulStatusCode, more: object = {}) =>
  c.json({ error, ...more }, status);
const closed = (c: Said) => say(c, "Personas is closed at the moment", 503);
/** Its name alone. What an error says could quote what people wrote. */
const logFailure = (error: unknown) =>
  console.error(`Personas: ${error instanceof Error ? error.name : "failed"}`);

const WHY_NOT = {
  "signed-out": ["Sign in first", 401],
  "too-early": ["Only a few people can speak here so far", 403],
  "no-god": ["You need one of The Gods to speak here", 403],
  "god-on-its-way": ["Your god is on its way. Try again in a few minutes.", 403],
  "not-now": ["Ethereum does not answer at the moment. Try again.", 503],
} as const;

/** The server of Personas said no, and why. */
class No extends Error {
  constructor(readonly answer: Extract<Answer<never>, { ok: false }>) {
    super("The server of Personas said no");
  }
}
const yes = <T>(answer: Answer<T>): T => {
  if (answer.ok) return answer.value;
  throw new No(answer);
};
/** The same, with who gets it, for putting names on it. */
const yesFor = <T>({ account, covered, rehearsal }: Viewer, answer: Answer<T>): [Reader, T] => {
  const value = yes(answer);
  const isCovered = answer.ok && answer.covered;
  return [{ account, names: isCovered ? "own" : covered || rehearsal ? "ours" : "all" }, value];
};

/** A draft of a post, or undefined when it makes no sense. */
function draftOf(value: unknown): Draft | undefined {
  if (!isRecord(value)) return;
  const { id, text, proclaimed, god, photo, answers, quotes, audience } = value;
  const maybe = (one: unknown, is: (one: unknown) => boolean) => one === undefined || is(one);
  // Up to four letters of our alphabet stand for one character of theirs.
  if (!isText(id, 64) || id.length < 16 || !isText(text, LIMITS.text * 8)) return;
  if (!maybe(proclaimed, (one) => typeof one === "boolean") || !maybe(god, isGod)) return;
  if (!maybe(photo, (one) => isText(one, 64)) || !maybe(answers, isCode)) return;
  if (!maybe(quotes, isCode) || !maybe(audience, (one) => isOneOf(one, AUDIENCES))) return;
  const draft = { id, text, proclaimed, god, photo, answers, quotes, audience };
  return Object.fromEntries(
    Object.entries(draft).filter(([, one]) => one !== undefined),
  ) as unknown as Draft;
}

/** Names that a post calls, the way that people registered them. */
const namesCalled = (text: string) =>
  namesIn(text, LIMITS.names).flatMap((typed) => {
    const parsed = parseName(typed);
    return parsed.ok ? [parsed.name] : [];
  });

/** Where someone is, as far as it can be told: whoever has one IPv6 address has a whole street. */
export function placeOf(address: string): string {
  if (!address.includes(":")) return address;
  const [front = [], back = []] = address
    .split("::")
    .map((part) => part.split(":").filter((group) => group !== ""));
  const zeros = address.includes("::") ? 8 - front.length - back.length : 0;
  const groups = [...front, ...Array<string>(Math.max(0, zeros)).fill("0"), ...back];
  return groups.slice(0, 4).join(":").toLowerCase();
}

/**
 * The door of Personas. This API knows who someone is and what they hold, and the server in
 * apps/personas believes what it is told here. It decides who gets what, and nothing that people
 * wrote passes through here that is not for whoever asks.
 */
export function personasRoutes(chain: ChainReader) {
  type Handler<T> = (visit: Visit, stage: Backstage, c: AppContext) => Promise<T>;

  /** Runs a request that needs the server, and answers with what comes out of it. */
  const run = async (c: AppContext, work: (stage: Backstage) => Promise<unknown>) => {
    const stage = c.env.PERSONAS;
    if (!stage || !isReady(c)) return closed(c);
    try {
      const answer = await work(stage as unknown as Backstage);
      if (answer instanceof Response) return answer;
      return answer === undefined || answer === null ? c.body(null, 204) : c.json(answer as object);
    } catch (error) {
      if (error instanceof No) {
        const { error: why, status, wait } = error.answer;
        return say(c, why, status, wait === undefined ? {} : { wait });
      }
      logFailure(error);
      return closed(c);
    }
  };

  /** Why someone does not come past the first page, if so. */
  const keptOut = (c: AppContext, { open, mask, viewer }: Visit) => {
    if (!open) return say(c, "Personas is not open for you so far", 403);
    // For the people who run Gaia it is not the mask that keeps words away. The server does.
    if (mask !== "on" || viewer.covered) return;
    return say(c, "Lift the mask first", 403, { masked: true });
  };

  /** For what people wrote. A browser with the mask on gets none of it. */
  const reading =
    <T>(work: Handler<T>, shared = false) =>
    (c: AppContext) =>
      run(c, async (stage) => {
        const visit = await visitOf(c);
        const no = keptOut(c, visit);
        if (no) return no;
        const make = async () => (await work(visit, stage, c)) as object;
        const isAnyone = visit.viewer.account === null && !visit.viewer.covered;
        if (!shared || !isAnyone) return make();
        // Anything else in the address would make it a page of its own, and take as long to make.
        const which = new URLSearchParams({ feed: feedIn(c), after: after(c) ?? "" });
        return sharedJson(c, `${c.req.path}?${which}`, make);
      });

  /** For what only someone with a god can do. Much of it answers with the words of others. */
  const acting =
    (work: (actor: Actor, stage: Backstage, c: AppContext) => Promise<unknown>) =>
    (c: AppContext) =>
      run(c, async (stage) => {
        const visit = await visitOf(c);
        const no = keptOut(c, visit);
        if (no) return no;
        const actor = await actorFrom(c, chain, visit);
        if (typeof actor === "string") return say(c, WHY_NOT[actor][0], WHY_NOT[actor][1]);
        return work(actor, stage, c);
      });

  /** For what anyone can do who is signed in, also after they sold their god. */
  const signedIn = (work: Handler<unknown>) => (c: AppContext) =>
    run(c, async (stage) => {
      const visit = await visitOf(c);
      return visit.session ? work(visit, stage, c) : signInFirst(c);
    });

  /** For the people who run Gaia. */
  const operating = (work: Handler<unknown>) => (c: AppContext) =>
    run(c, async (stage) => {
      const visit = await visitOf(c);
      return isOperator(c.env, visit.wallets)
        ? work(visit, stage, c)
        : say(c, "Only Gaia can do this", 403);
    });

  const after = (c: AppContext) => {
    const value = c.req.query("after");
    return value && value.length < 40 ? value : null;
  };
  const alertsWanted = (c: AppContext) => (c.req.query("only") === "words" ? "words" : "all");
  const feedIn = (c: AppContext): Feed =>
    c.req.query("feed") === "following" ? "following" : "for-you";

  /** The one whose page this is, by the number of a god that they hold. */
  const holder = async (c: AppContext): Promise<Holder> => {
    const id = Number(c.req.param("god"));
    const found = isGod(id) ? await holderOf(c.env, id) : undefined;
    if (!found) throw new No({ ok: false, error: "There is no such god", status: 404 });
    return found;
  };
  /** The same, for doing something with them. */
  const other = async (c: AppContext): Promise<string> => {
    const { account } = await holder(c);
    if (account) return account;
    throw new No({
      ok: false,
      error: "They have not said anything here so far.",
      status: 404,
    });
  };

  const profile: Handler<Profile> = async ({ viewer }, stage, c) => {
    const found = await holder(c);
    const { account, god } = found;
    if (account === undefined) {
      const [{ names }] = yesFor(viewer, await stage.standing(viewer));
      const { gods, held } = await godsWith(c.env, god.id);
      return {
        person: { id: 0, god, name: names === "all" ? found.name : null, official: false },
        about: null,
        since: null,
        following: 0,
        followers: 0,
        posts: 0,
        laurels: 0,
        gods,
        held,
        yours: { follows: false, blocked: false },
        isYou: false,
      };
    }
    const [reader, { ref, ...dossier }] = yesFor(viewer, await stage.dossier(viewer, account));
    const person = personFrom({ ...ref, account }, await facesOf(c.env, [account]), reader);
    const shown = person.god ?? god;
    return { ...dossier, ...(await godsWith(c.env, shown.id)), person: { ...person, god: shown } };
  };

  const conversation: Handler<unknown> = async ({ viewer }, stage, c) => {
    const [reader, { above, post, below, follows }] = yesFor(
      viewer,
      await stage.conversation(viewer, code(c), after(c)),
    );
    const [posts, page] = await Promise.all([
      dressAll(c.env, reader, [...above, post]),
      dressPage(c.env, reader, below),
    ]);
    return { above: posts.slice(0, -1), post: posts.at(-1), below: page, follows };
  };

  /** What someone wrote or passed on, or the people around them. */
  const listOf: Handler<unknown> = async ({ viewer }, stage, c) => {
    const { account } = await holder(c);
    const list = c.req.param("list");
    if (!account) return { items: [], next: null };
    if (isOneOf(list, SHELVES))
      return dressPage(
        c.env,
        ...yesFor(viewer, await stage.shelf(viewer, account, list, after(c))),
      );
    if (list !== "following" && list !== "followers") return say(c, "Not found", 404);
    const [reader, { items, next }] = yesFor(
      viewer,
      await stage.circle(viewer, account, list, after(c)),
    );
    return { items: await dressPeople(c.env, reader, items), next };
  };

  const start = (c: AppContext) =>
    run(c, async (stage): Promise<Start> => {
      const session = await currentSession(c, db(c));
      const visit = await visitOf(c, session);
      // From here on this browser is covered, whoever signs in there later.
      coverOperators(c, visit.wallets);
      const { open, invited, mask, liftable, viewer } = visit;
      const { reading: canRead, writing, covered, you } = yes(await stage.standing(viewer));
      renewMask(c);
      const answer: Start = {
        open,
        // The server remembers accounts that were covered once. It could be the one of a friend
        // who signed in at our place, so that does not cover their browser, and whoever comes next.
        mask: covered ? "covered" : mask,
        liftable: liftable && !covered,
        reading: canRead || viewer.inside,
        writing,
      };
      if (!session || !you) return answer;
      const { godMode } = await getAccount(db(c), chain, session.userId);
      const faces = await facesOf(c.env, [session.userId]);
      const reader = { account: session.userId, names: "own" } as const;
      const person = personFrom({ id: you.id, account: session.userId }, faces, reader);
      return {
        ...answer,
        you: {
          ...you,
          person: invited && person.god && (godMode || viewer.inside) ? person : null,
          godOnItsWay: invited && godMode === true && !person.god,
          early: !invited,
          official: isOperator(c.env, visit.wallets),
        },
      };
    });

  /** Looks for people by the start of their name, or by the number of a god. */
  const find: Handler<Person[]> = async ({ viewer }, stage, c) => {
    const [reader] = yesFor(viewer, await stage.standing(viewer));
    const typed = (c.req.query("find") ?? "").trim().replace(/^[@#]/, "").slice(0, 40);
    const found: Person[] = [];
    if (/^\d{1,4}$/.test(typed)) {
      const held = await holderOf(c.env, Number(typed));
      if (held) {
        const name = reader.names === "all" ? held.name : null;
        found.push({ id: 0, god: held.god, name, official: false });
      }
    }
    // Whoever is covered does not get names, and so cannot look for them.
    const parsed = parseName(typed);
    if (reader.names === "own" || !parsed.ok) return found;
    const accounts = await accountsLike(c.env, parsed.name, 8);
    const refs = accounts.map((account) => ({ id: 0, account }));
    const people = await dressPeople(c.env, reader, refs);
    // Someone may have the name in a wallet that they do not show, and then it is not theirs here.
    const isFound = ({ god, name }: Person) =>
      name?.startsWith(parsed.name) && god?.id !== found[0]?.god?.id;
    return [...found, ...people.filter(isFound)];
  };

  const passOn = (c: AppContext, stage: Backstage, caller: object) => {
    const headers = new Headers(c.req.raw.headers);
    headers.set("x-caller", encodeURIComponent(JSON.stringify(caller)));
    headers.delete("cookie");
    return (stage as unknown as Fetcher).fetch(new Request(c.req.raw, { headers }));
  };

  const code = (c: AppContext) => c.req.param("code") ?? "";
  const body = (c: AppContext) => c.req.json<unknown>().catch(() => undefined);
  const where = (c: AppContext) => placeOf(c.req.header("cf-connecting-ip") ?? "unknown");
  const mayAsk = async (c: AppContext) =>
    (await c.env.REPORT_LIMIT.limit({ key: where(c) })).success;
  const tooMuch = (c: AppContext) => say(c, "Too many attempts. Try again in a minute.", 429);

  const routes = new Hono<{ Bindings: Env }>()
    .get("/personas/live", (c) => {
      if (c.req.header("upgrade")?.toLowerCase() !== "websocket")
        return say(c, "Connect with a WebSocket", 426);
      // Other sites can open sockets too, and nothing but this stops them from listening.
      if (!isFromOurApps(c)) return say(c, "This site may not use Gaia accounts", 403);
      return run(c, async (stage) => {
        const visit = await visitOf(c);
        if (!visit.session) return signInFirst(c);
        return (
          keptOut(c, visit) ?? passOn(c, stage, { ...visit.viewer, session: visit.session.name })
        );
      });
    })
    .use("/personas/*", ...forOurApps)
    .use("/me/persona", ...forOurApps)
    .use("/me/persona/*", ...forOurApps)

    .get("/personas/start", start)
    .put("/personas/mask", (c) =>
      run(c, async () => {
        const said = await body(c);
        const to = isRecord(said) ? said.to : undefined;
        if (!isOneOf(to, ["off", "on", "for-good"] as const))
          return say(c, "Send { to: off, on or for-good }", 400);
        const visit = await visitOf(c);
        if (!moveMask(c, visit, to)) return say(c, "The mask stays on here", 403);
        return { mask: to === "off" ? "off" : "on" };
      }),
    )

    .get(
      "/personas/posts",
      reading(async ({ viewer }, stage, c): Promise<Page> => {
        const answer = await stage.timeline(viewer, feedIn(c), after(c));
        return dressPage(c.env, ...yesFor(viewer, answer));
      }, true),
    )
    .post(
      "/personas/posts",
      acting(async (actor, stage, c) => {
        const draft = draftOf(await body(c));
        if (!draft) return say(c, "This is not a post", 400);
        if (draft.god !== undefined && !(await godsCalled(c.env, [draft.god])).size)
          return say(c, "There is no such god", 400);
        const names = await accountsNamed(c.env, namesCalled(draft.text));
        const [reader, post] = yesFor(actor, await stage.write(actor, draft, names));
        return (await dressAll(c.env, reader, [post]))[0];
      }),
    )
    .get("/personas/posts/:code", reading(conversation, true))
    .delete(
      "/personas/posts/:code",
      signedIn(async ({ viewer }, stage, c) => yes(await stage.takeBack(viewer, code(c)))),
    )
    .on(
      ["PUT", "DELETE"],
      "/personas/posts/:code/:what",
      acting(async (actor, stage, c) => {
        const [what, on] = [c.req.param("what"), c.req.method === "PUT"];
        if (isOneOf(what, MARKS)) return yes(await stage.mark(actor, code(c), what, on));
        if (what === "pin") return yes(await stage.pin(actor, code(c), on));
        if (what === "swept") return yes(await stage.sweep(actor, code(c), on));
        return say(c, "Not found", 404);
      }),
    )
    .post("/personas/posts/:code/report", (c) =>
      run(c, async (stage) => {
        const said = await body(c);
        const why = isRecord(said) ? said.why : undefined;
        if (!isOneOf(why, REPORTS)) return say(c, "Say why", 400);
        const visit = await visitOf(c);
        const no = keptOut(c, visit);
        if (no) return no;
        if (!(await mayAsk(c))) return tooMuch(c);
        return yes(await stage.report(visit.viewer, code(c), why, visit.voice));
      }),
    )
    .post(
      "/personas/posts/:code/objection",
      signedIn(async ({ viewer }, stage, c) => yes(await stage.object(viewer, code(c)))),
    )
    .post(
      "/personas/photos",
      acting(async (actor, stage, c) => passOn(c, stage, actor)),
    )

    .get("/personas/people", reading(find))
    .get(
      "/personas/suggestions",
      reading(
        async ({ viewer }, stage, c) =>
          dressPeople(c.env, ...yesFor(viewer, await stage.suggestions(viewer))),
        true,
      ),
    )
    .get("/personas/people/:god", reading(profile, true))
    .get("/personas/people/:god/:list", reading(listOf))
    .on(
      ["PUT", "DELETE"],
      "/personas/people/:god/:what",
      acting(async (actor, stage, c) => {
        const [what, on] = [c.req.param("what"), c.req.method === "PUT"];
        if (what === "follow") return yes(await stage.follow(actor, await other(c), on));
        if (what === "block") return yes(await stage.block(actor, await other(c), on));
        return say(c, "Not found", 404);
      }),
    )
    .get(
      "/personas/tags",
      reading(async ({ viewer }, stage) => yes(await stage.trends(viewer)), true),
    )
    .get(
      "/personas/tags/:tag",
      reading(async ({ viewer }, stage, c) => {
        const tag = (c.req.param("tag") ?? "").slice(0, 200);
        return dressPage(c.env, ...yesFor(viewer, await stage.tagged(viewer, tag, after(c))));
      }),
    )

    .post("/personas/claims", (c) =>
      run(c, async (stage) => {
        const said = await body(c);
        const { post, why } = isRecord(said) ? said : {};
        if (!isCode(post) || !isOneOf(why, CLAIMS)) return say(c, "Send { post, why }", 400);
        if (!(await mayAsk(c))) return tooMuch(c);
        return { claim: yes(await stage.claim(post, why, where(c))) };
      }),
    )
    .get("/personas/claims/:code", (c) =>
      run(c, async (stage) => yes(await stage.claimed(code(c)))),
    )

    .put(
      "/me/persona",
      acting(async (actor, stage, c) => {
        const said = await body(c);
        const { about, audience } = isRecord(said) ? said : {};
        const wishes: { about?: string; audience?: Audience } = {
          ...(isText(about, LIMITS.about * 8) ? { about } : {}),
          ...(isOneOf(audience, AUDIENCES) ? { audience } : {}),
        };
        return yes(await stage.setUp(actor, wishes));
      }),
    )
    // Whoever has sold their god cannot do anything here, but what they wrote is still theirs.
    .delete(
      "/me/persona",
      signedIn(async ({ session }, stage) => {
        if (session) await stage.erase(session.userId);
      }),
    )
    .get(
      "/me/persona/alerts",
      reading(async ({ viewer }, stage, c) =>
        viewer.account === null
          ? signInFirst(c)
          : dressAlerts(
              c.env,
              ...yesFor(viewer, await stage.alerts(viewer, alertsWanted(c), after(c))),
            ),
      ),
    )
    .put(
      "/me/persona/alerts",
      signedIn(async ({ viewer }, stage) => yes(await stage.sawAlerts(viewer))),
    )
    .get(
      "/me/persona/bookmarks",
      reading(async ({ viewer }, stage, c) =>
        viewer.account === null
          ? signInFirst(c)
          : dressPage(c.env, ...yesFor(viewer, await stage.bookmarks(viewer, after(c)))),
      ),
    )
    .get(
      "/me/persona/blocks",
      reading(async ({ viewer }, stage, c) => {
        if (viewer.account === null) return signInFirst(c);
        const [reader, refs] = yesFor(viewer, await stage.blocked(viewer));
        const accounts = refs.flatMap(({ account }) => account ?? []);
        const faces = await facesOf(c.env, accounts);
        return refs.map((ref) => personFrom(ref, faces, reader));
      }),
    )
    // By their number here: someone who holds no god any more has no other.
    .delete(
      "/me/persona/blocks/:id{[1-9][0-9]{0,9}}",
      signedIn(async ({ viewer }, stage, c) =>
        yes(await stage.unblock(viewer, Number(c.req.param("id")))),
      ),
    )

    .get(
      "/personas/numbers",
      operating((_visit, stage) => stage.numbers()),
    )
    .on(
      ["PUT", "DELETE"],
      "/personas/switches/:which",
      operating(async (_visit, stage, c) => {
        const which = c.req.param("which");
        if (which !== "reading" && which !== "writing") return say(c, "Not found", 404);
        await stage.setSwitch(which, c.req.method === "PUT");
      }),
    )
    .on(
      ["PUT", "DELETE"],
      "/personas/hidden/:code",
      operating(async (_visit, stage, c) => yes(await stage.hide(code(c), c.req.method === "PUT"))),
    )
    .on(
      ["PUT", "DELETE"],
      "/personas/shut-out/:id{[1-9][0-9]{0,9}}",
      operating(async (_visit, stage, c) =>
        yes(await stage.shutOut(Number(c.req.param("id")), c.req.method === "PUT")),
      ),
    );

  /*
   * Before a PUT or a DELETE to another host, browsers ask whether they may, and that counts as a
   * request of its own. Our plan has so many a day, for all of Gaia, and people tap a lot here. So
   * the app sends a POST that says what it stands for, before which no browser asks. Where it comes
   * from is checked all the same.
   */
  const override = methodOverride({ app: routes, query: "as" });
  // Whatever else it says would end up in the message of an error, and that in our logs.
  const standIn: typeof override = (c, next) =>
    ["PUT", "DELETE"].includes(c.req.query("as") ?? "") ? override(c, next) : next();
  return new Hono<{ Bindings: Env }>()
    .use("/personas/*", standIn)
    .use("/me/persona", standIn)
    .use("/me/persona/*", standIn)
    .route("/", routes);
}

/**
 * The same answer for everyone who is not signed in, for a short while. Who asks was decided before
 * this: a browser that is covered or has the mask on never gets what is kept here. It is a cache of
 * its own, because Cloudflare looks into the usual one for requests that never come to this Worker
 * as well.
 */
async function sharedJson(
  c: AppContext,
  what: string,
  make: () => Promise<object>,
): Promise<Response> {
  const cache = await caches.open("personas");
  const key = new Request(`https://cache.api.gaia.cc/anyone${what}`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { "content-type": "application/json" } });
  const made = await make();
  if (made instanceof Response) return made;
  const response = Response.json(made, {
    headers: { "cache-control": `public, max-age=${SHARED_FOR}` },
  });
  const store = cache.put(key, response.clone());
  try {
    c.executionCtx.waitUntil(store);
  } catch {
    await store;
  }
  return new Response(response.body, { headers: { "content-type": "application/json" } });
}
