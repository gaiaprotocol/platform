import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, reset } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../../api/src/app.ts";
import type { ChainReader } from "../../../api/src/chain.ts";
import type { Env as ApiEnv } from "../../../api/src/env.ts";
import { fallAsleep, inside, setUp } from "./people.ts";
import { jpeg } from "./photo.ts";

/*
 * The API and the server of Personas together, the way that a browser finds them. This is what has
 * to hold before anything is deployed: whatever address someone asks for, nothing that others
 * wrote comes back to a browser with the mask on, or to the people who run Gaia.
 */

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
    }
  }
}

const APP = "https://personas.gaia.cc";
const OPERATOR = `0x${"0".repeat(39)}1`;
const ALWAYS = { limit: async () => ({ success: true }) } as never;
const chain = {
  readNow: async ({ people = [] }: { people?: unknown[][] }) => ({
    gods: people.map(() => 1),
    records: [],
  }),
} as unknown as ChainReader;
const app = createApp(chain, () => ({
  compose: async () => {
    throw new Error("Not here");
  },
}));

/** Marks in everything that people can write. */
const WORDS = {
  post: "MARKpost",
  proclaimed: "MARKproclaimed",
  answer: "MARKanswer",
  quote: "MARKquote",
  caption: "MARKcaption",
  about: "MARKabout",
  tag: "marktag",
  name: "markname",
};
const ALL = Object.values(WORDS);

const hash = async (words: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(words));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

/** A browser, with whoever is signed in there. */
class Browser {
  readonly cookies = new Map<string, string>();
  origin = APP;
  readonly api: ApiEnv = {
    DB: env.DB,
    AUTH_LIMIT: ALWAYS,
    SAVE_LIMIT: ALWAYS,
    REPORT_LIMIT: ALWAYS,
    PERSONAS: exports.Stage as never,
    APP_ORIGINS: APP,
    OPERATOR_WALLETS: OPERATOR,
    PERSONAS_GUESTS: "everyone",
  } as never;

  async fetch(method: string, path: string, body?: unknown, headers: HeadersInit = {}) {
    const isBytes = body instanceof Uint8Array;
    const sent = body === undefined ? {} : { body: isBytes ? body : JSON.stringify(body) };
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await app.request(
      path,
      { method, headers: { origin: this.origin, cookie, ...headers }, ...sent },
      this.api,
    );
    for (const one of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = one.split("; ");
      const [name = "", value = ""] = pair.split("=");
      if (attributes.includes("Max-Age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  async json<T = Record<string, unknown>>(method: string, path: string, body?: unknown) {
    const response = await this.fetch(method, path, body);
    if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  signIn = (account: string) => this.cookies.set("__Host-gaia_session", account);
  lift = () => this.fetch("PUT", "/personas/mask", { to: "lifted" });
}

let wallets = 1;
/** Puts someone into the database of the API, and opens a browser for them. */
async function arrive(god: number, more: { name?: string; wallet?: string } = {}) {
  const account = `account-${god}`;
  const wallet = more.wallet ?? `0x${String(++wallets).padStart(40, "0")}`;
  const far = Date.now() + 365 * 24 * 60 * 60_000;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, created_at, god_mode, god_checked_at, face) VALUES (?, 1, 1, ?, ?)",
    ).bind(account, far, god),
    env.DB.prepare("INSERT INTO wallets (address, user_id, created_at) VALUES (?, ?, 1)").bind(
      wallet,
      account,
    ),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await hash(account),
      account,
      far,
    ),
    env.DB.prepare(
      `INSERT INTO gods (token_id, type, gender, parts, image, owner)
       VALUES (?, 'Water', 'Woman', '{}', ?, ?)`,
    ).bind(god, `${god}/look.png`, wallet),
    ...(more.name
      ? [
          env.DB.prepare("INSERT INTO names (name, address, created_at) VALUES (?, ?, 1)").bind(
            more.name,
            wallet,
          ),
        ]
      : []),
  ]);
  const browser = new Browser();
  browser.signIn(account);
  return { browser, account, god };
}

const draft = (text: string, more: object = {}) => ({ id: crypto.randomUUID(), text, ...more });

beforeAll(() => applyD1Migrations(env.DB, env.MIGRATIONS));
beforeEach(() => setUp());
afterEach(async () => {
  vi.restoreAllMocks();
  await reset();
  await applyD1Migrations(env.DB, env.MIGRATIONS);
});

/** People who say something in every way there is. */
async function busy() {
  const [ana, ben, cy] = [
    await arrive(11, { name: WORDS.name }),
    await arrive(12),
    await arrive(13),
  ];
  for (const { browser } of [ana, ben, cy]) await browser.lift();
  const gaia = await arrive(14, { wallet: OPERATOR });
  const say = (who: typeof ana, text: string, more: object = {}) =>
    who.browser.json<{ code: string }>("POST", "/personas/posts", draft(text, more));
  const own = await say(gaia, "Hello from Gaia");
  const top = await say(ana, `${WORDS.post} #${WORDS.tag}`);
  await ana.browser.json("PUT", "/me/persona", { about: WORDS.about });
  await inside((it) => it["store"]["run"]("UPDATE people SET wrote_at = 1"));
  const photo = await ana.browser.json<{ id: string }>("POST", "/personas/photos", jpeg());
  const posts = [
    own,
    top,
    await say(ana, WORDS.caption, { photo: photo.id }),
    await say(ben, WORDS.answer, { answers: top.code }),
    await say(ben, WORDS.quote, { quotes: top.code }),
    await say(cy, WORDS.proclaimed, { proclaimed: true }),
    await say(ben, `#${WORDS.tag}`),
    await say(cy, `#${WORDS.tag} @${WORDS.name}`),
  ];
  for (const { browser } of [ana, ben, cy]) {
    if (browser !== ana.browser) await browser.json("PUT", `/personas/posts/${top.code}/laurel`);
    await browser.json("PUT", `/personas/posts/${own.code}/encore`);
  }
  await ben.browser.json("PUT", "/personas/people/14/follow");
  await gaia.browser.json("PUT", "/personas/people/11/follow");
  return { ana, ben, cy, gaia, photo: photo.id, codes: posts.map(({ code }) => code) };
}

/** Everything that comes back from every address there is. */
async function askForAll(browser: Browser, codes: string[]) {
  const paths = [
    "/personas/start",
    "/personas/posts",
    "/personas/posts?feed=following",
    `/personas/posts?after=t${Date.now() + 9_999}`,
    "/personas/suggestions",
    "/personas/people?find=mark",
    "/personas/people?find=11",
    "/personas/tags",
    `/personas/tags/${WORDS.tag}`,
    "/personas/numbers",
    "/me/persona/alerts",
    "/me/persona/bookmarks",
    "/me/persona/blocks",
    ...[11, 12, 13, 14, 15].flatMap((god) =>
      ["", "/posts", "/replies", "/photos", "/following", "/followers"].map(
        (list) => `/personas/people/${god}${list}`,
      ),
    ),
    ...codes.map((code) => `/personas/posts/${code}`),
    ...codes.map((code) => `/personas/posts/${code}?after=20`),
  ];
  const all: string[] = [];
  for (const path of paths) {
    const response = await browser.fetch("GET", path);
    all.push(`${path} ${response.status} ${await response.text()}`);
  }
  for (const code of codes)
    for (const [method, path, body] of [
      ["PUT", `/personas/posts/${code}/laurel`, undefined],
      ["PUT", `/personas/posts/${code}/bookmark`, undefined],
      ["PUT", `/personas/posts/${code}/pin`, undefined],
      ["PUT", `/personas/posts/${code}/swept`, undefined],
      ["POST", `/personas/posts/${code}/report`, { why: "other" }],
      ["POST", "/personas/posts", draft("About that", { quotes: code })],
      ["POST", "/personas/posts", draft("To that", { answers: code })],
    ] as const) {
      const response = await browser.fetch(method, path, body);
      all.push(`${method} ${path} ${response.status} ${await response.text()}`);
    }
  return all;
}

const expectNothing = (all: string[], photo: string) => {
  for (const said of all)
    for (const mark of [...ALL, photo, "personas-photos"])
      // The address itself says it when we ask for it.
      expect(said.replaceAll(`/personas/tags/${WORDS.tag}`, "")).not.toContain(mark);
};

describe("nothing that others wrote", () => {
  it("comes to a browser with the mask on, whoever is signed in there", async () => {
    const { ana, ben, codes, photo } = await busy();
    expectNothing(await askForAll(new Browser(), codes), photo);
    // Their own words are theirs, so someone who wrote none of these.
    const dee = await arrive(21);
    expectNothing(await askForAll(dee.browser, codes), photo);
    const left = new Browser();
    await left.fetch("PUT", "/personas/mask", { to: "left" });
    await left.lift();
    expectNothing(await askForAll(left, codes), photo);
    // Someone who took part puts it on again. All that is left is what they say about themselves.
    await ana.browser.fetch("PUT", "/personas/mask", { to: "on" });
    const [start = "", ...rest] = await askForAll(ana.browser, codes);
    expect(start).toContain(WORDS.about);
    expectNothing(rest, photo);
    // And everything comes to those who lifted it.
    const open = (await askForAll(ben.browser, codes)).join();
    for (const mark of ALL) expect(open).toContain(mark);
  });

  it("comes to the people who run Gaia, in no browser they were ever in", async () => {
    const { gaia, codes, photo } = await busy();
    // Others have filled the cache before.
    const reader = new Browser();
    await reader.lift();
    expect((await askForAll(reader, codes)).join()).toContain(WORDS.post);

    await gaia.browser.fetch("GET", "/personas/start");
    await gaia.browser.lift();
    expectNothing(await askForAll(gaia.browser, codes), photo);
    await fallAsleep();
    expectNothing(await askForAll(gaia.browser, codes), photo);

    // A browser that was lifted before they came to it.
    reader.signIn(gaia.account);
    await reader.fetch("GET", "/personas/start");
    expectNothing(await askForAll(reader, codes), photo);
    // And after they left it, also for someone else.
    reader.cookies.delete("__Host-gaia_session");
    await reader.lift();
    expectNothing(await askForAll(reader, codes), photo);
    const dee = await arrive(22);
    reader.signIn(dee.account);
    await reader.lift();
    expectNothing(await askForAll(reader, codes), photo);
    // It can still write, and gets its own words.
    const own = await reader.json<{ text: string }>("POST", "/personas/posts", draft("My words"));
    expect(own.text).toBe("My words");
  });

  it("comes to another wallet of theirs, or to an account that the server knows as theirs", async () => {
    const { codes, photo } = await busy();
    const second = await arrive(23, { wallet: `0x${"0".repeat(38)}99` });
    second.browser.api.OUR_WALLETS = `0x${"0".repeat(38)}99`;
    await second.browser.lift();
    expectNothing(await askForAll(second.browser, codes), photo);
    // The list got lost, but the account was covered once.
    delete second.browser.api.OUR_WALLETS;
    second.browser.cookies.delete("__Host-gaia_covered");
    await second.browser.lift();
    expectNothing(await askForAll(second.browser, codes), photo);
  });

  it("is in what we log, also when things go wrong", async () => {
    const said: unknown[] = [];
    for (const how of ["log", "info", "warn", "error"] as const)
      vi.spyOn(console, how).mockImplementation((...args: unknown[]) => void said.push(args));
    const { ben, codes } = await busy();
    await askForAll(ben.browser, codes);
    await inside((it) => it["store"]["run"]("UPDATE posts SET body = x'0102'"));
    await ben.browser.fetch("GET", "/personas/posts?after=0");
    await ben.browser.fetch("POST", "/personas/posts", new TextEncoder().encode(`{"${WORDS.post}`));
    ben.browser.api.DB = {
      prepare: () => {
        throw new Error(`no such column: ${WORDS.post}`);
      },
    } as never;
    await ben.browser.fetch("GET", "/personas/posts?after=1");
    vi.restoreAllMocks();
    for (const mark of ALL) expect(JSON.stringify(said)).not.toContain(mark);
  });
});

describe("before it opens", () => {
  const TRIAL = "https://nobody-knows-this.example.workers.dev";
  const early = <T extends Browser>(browser: T) => {
    browser.api.PERSONAS_GUESTS = "";
    browser.api.PREVIEW_ORIGIN = TRIAL;
    browser.origin = TRIAL;
    return browser;
  };

  it("lets whoever knows the address read what we wrote, and covers nothing by that", async () => {
    const [gaia, second] = [
      await arrive(41, { wallet: OPERATOR }),
      await arrive(42, { wallet: `0x${"0".repeat(38)}98` }),
    ];
    for (const { browser } of [gaia, second]) {
      early(browser).api.PERSONAS_GUESTS = `ours:0x${"0".repeat(38)}98`;
      await browser.lift();
    }
    const { code } = await second.browser.json<{ code: string }>(
      "POST",
      "/personas/posts",
      draft(WORDS.post),
    );
    const address = `/personas/posts/${code}`;

    const reader = early(new Browser());
    expect(await (await reader.fetch("GET", address)).text()).not.toContain(WORDS.post);
    await reader.lift();
    expect(await reader.json("GET", address)).toMatchObject({ post: { text: WORDS.post } });
    expect(await reader.json("GET", "/personas/posts")).toMatchObject({
      items: [{ post: { text: WORDS.post, by: { god: { id: 42 } } } }],
    });
    // Someone else with a god of their own can do no more than that.
    const dee = await arrive(43);
    await early(dee.browser).lift();
    expect(await dee.browser.json("GET", address)).toMatchObject({ post: { text: WORDS.post } });
    for (const [method, path, body] of [
      ["POST", "/personas/posts", draft("Me too")],
      ["PUT", `${address}/laurel`, undefined],
    ] as const)
      expect((await dee.browser.fetch(method, path, body)).status).toBe(403);
    // Anywhere else nobody gets anything.
    reader.origin = APP;
    expect(await (await reader.fetch("GET", address)).text()).not.toContain(WORDS.post);

    await fallAsleep();
    expect(await gaia.browser.json("GET", address)).toMatchObject({ post: { text: WORDS.post } });
    expect(await gaia.browser.json("GET", "/personas/start")).toMatchObject({ mask: "lifted" });
  });
});

describe("someone who comes for the first time", () => {
  it("lifts the mask, signs in, and speaks", async () => {
    const { ana } = await busy();
    const dee = await arrive(31, { name: "dee" });
    expect(await dee.browser.json("GET", "/personas/start")).toMatchObject({
      open: true,
      mask: "on",
      liftable: true,
      you: { person: { god: { id: 31 }, name: "dee" }, alerts: 0, photosFrom: null },
    });
    await dee.browser.lift();
    const post = await dee.browser.json("POST", "/personas/posts", draft(`Hi @${WORDS.name}`));
    expect(post).toMatchObject({ by: { god: { id: 31 }, name: "dee" }, text: `Hi @${WORDS.name}` });
    const { items } = await ana.browser.json<{ items: { kind: string }[] }>(
      "GET",
      "/me/persona/alerts",
    );
    expect(items[0]).toMatchObject({ kind: "name", post: { by: { name: "dee" } } });
  });
});
