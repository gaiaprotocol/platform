import { env } from "cloudflare:test";
import type { Actor, BareEntry, BarePost, Viewer } from "@gaiaprotocol/personas/backstage";
import { drizzle } from "drizzle-orm/d1";
import type { LocalAccount } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gods, names } from "../src/db/schema.ts";
import { placeOf } from "../src/personas/routes.ts";
import { keepSeats } from "../src/valhalla/door.ts";
import { Browser, fakeChain, fakeStage, newWallet, operator } from "./browser.ts";

afterEach(() => vi.useRealTimers());

const APP = "https://personas.gaia.cc";
/** Where Personas is tried before it opens. */
const TRIAL = "https://nobody-knows-this.example.workers.dev";
const db = drizzle(env.DB);
const lower = (wallet: LocalAccount) => wallet.address.toLowerCase() as `0x${string}`;
const rich = () => fakeChain({ countGods: async () => 1 });

/** Every test uses token IDs of its own. */
const give = (wallet: LocalAccount, ...ids: number[]) =>
  db.insert(gods).values(
    ids.map((tokenId) => ({
      tokenId,
      type: "Fire",
      gender: "Woman",
      parts: { Face: `Face ${tokenId}` },
      image: `${tokenId}/look.png`,
      owner: lower(wallet),
    })),
  );
const nameIt = (wallet: LocalAccount, name: string) =>
  db.insert(names).values({ name, address: lower(wallet), createdAt: new Date() });
const godLike = (id: number) => ({
  id,
  type: "Fire",
  gender: "Woman",
  parts: { Face: `Face ${id}` },
  image: `https://god-images.gaia.cc/${id}/look.jpg`,
});

const post = (account: string | null, more: Partial<BarePost> = {}): BarePost => ({
  code: "aaaaaaaaaa",
  by: { id: 7, account },
  at: 1,
  text: "Hello",
  replies: 0,
  laurels: 0,
  encores: 0,
  audience: "all",
  answerable: true,
  ...more,
});
const yes = <T>(value: T, { covered, rehearsal }: Partial<Viewer> = {}) =>
  ({ ok: true, value, covered: Boolean(covered && !rehearsal) }) as const;

/** A stand-in for the server of Personas, which runs in a Worker of its own. */
function wholeStage(items: BareEntry[] = []) {
  const requests: Request[] = [];
  const page = (viewer: Viewer) => yes({ items, next: null }, viewer);
  const stage = {
    ...fakeStage(),
    fetch: vi.fn(async (request: Request) => {
      requests.push(request);
      return new Response("from the stage");
    }),
    standing: vi.fn(async (viewer: Viewer) =>
      yes(
        {
          reading: true,
          writing: true,
          covered: viewer.covered && !viewer.rehearsal,
          ...(viewer.account === null
            ? {}
            : {
                you: {
                  id: 7,
                  about: "",
                  audience: "all" as const,
                  alerts: 3,
                  mutedUntil: 0,
                  photosFrom: null,
                  shutOut: false,
                },
              }),
        },
        viewer,
      ),
    ),
    timeline: vi.fn(async (viewer: Viewer) => page(viewer)),
    tagged: vi.fn(async (viewer: Viewer, _tag: string) => page(viewer)),
    shelf: vi.fn(async (viewer: Viewer) => page(viewer)),
    conversation: vi.fn(async (viewer: Viewer) =>
      yes(
        {
          above: [],
          post: items[0]?.post ?? post(null),
          below: { items: [], next: null },
          follows: false,
        },
        viewer,
      ),
    ),
    dossier: vi.fn(async (viewer: Viewer, account: string) =>
      yes(
        {
          ref: { id: 7, account },
          about: null,
          since: 1,
          following: 0,
          followers: 0,
          posts: 1,
          laurels: 0,
          yours: { follows: false, blocked: false },
          isYou: false,
        },
        viewer,
      ),
    ),
    write: vi.fn(async (actor: Actor, _draft: unknown, _names: string[]) =>
      yes(post(actor.account), actor),
    ),
    mark: vi.fn(async (_actor: Actor, _code: string, _mark: string, _on: boolean) => yes(null)),
    follow: vi.fn(async (_actor: Actor, _account: string, _on: boolean) => yes(null)),
    takeBack: vi.fn(async () => yes(null)),
    unblock: vi.fn(async (_viewer: Viewer, _id: number) => yes(null)),
    report: vi.fn(async (_viewer: Viewer, _code: string, _why: string, _voice: number | null) =>
      yes(null),
    ),
    claim: vi.fn(async (_code: string, _why: string, _place: string) => yes("bbbbbbbbbb")),
    setSwitch: vi.fn(async () => {}),
    shutOut: vi.fn(async () => yes(null)),
    numbers: vi.fn(async () => ({ posts: 5 })),
    erase: vi.fn(async (_account: string) => {}),
  };
  return { stage, requests };
}

function open(
  chain = rich(),
  guests: string | undefined = "everyone",
  items?: BareEntry[],
  origin = APP,
) {
  const browser = new Browser(chain, origin);
  browser.env.PREVIEW_ORIGIN = `https://another-app.example.workers.dev, ${TRIAL}`;
  const { stage, requests } = wholeStage(items);
  browser.env.PERSONAS = stage as never;
  if (guests !== undefined) browser.env.PERSONAS_GUESTS = guests;
  const get = async (path: string) => {
    const response = await browser.fetch("GET", path);
    return { status: response.status, body: await response.json<Record<string, unknown>>() };
  };
  return {
    browser,
    stage,
    requests,
    get,
    start: async () => (await get("/personas/start")).body,
    mask: async (to: string) => (await browser.fetch("PUT", "/personas/mask", { to })).status,
  };
}

async function signedIn(wallet: LocalAccount = newWallet(), ...rest: Parameters<typeof open>) {
  const opened = open(...rest);
  expect((await opened.browser.signIn(wallet)).status).toBe(200);
  return opened;
}

const draft = { id: "a-draft-with-a-name", text: "Hello" };

/** Someone who holds a god, and lifted the mask. */
async function actorWith(god: number, wallet = newWallet()) {
  await give(wallet, god);
  const opened = await signedIn(wallet);
  expect(await opened.mask("lifted")).toBe(200);
  return opened;
}

describe("the mask", () => {
  it("is on until someone lifts it, and nothing goes out before that", async () => {
    const { start, get, mask, stage } = open();
    expect(await start()).toMatchObject({ open: true, mask: "on", liftable: true });
    for (const path of [
      "/personas/posts",
      "/personas/posts/aaaaaaaaaa",
      "/personas/people/1",
      "/personas/people/1/posts",
      "/personas/people?find=a",
      "/personas/tags",
      "/personas/tags/olive",
      "/personas/suggestions",
      "/me/persona/bookmarks",
    ])
      expect(await get(path), path).toMatchObject({ status: 403, body: { masked: true } });
    expect(stage.timeline).not.toHaveBeenCalled();
    expect(await mask("lifted")).toBe(200);
    expect(await start()).toMatchObject({ mask: "lifted" });
    expect((await get("/personas/posts")).status).toBe(200);
    expect(await mask("on")).toBe(200);
    expect((await get("/personas/posts")).status).toBe(403);
  });

  it("tells someone their number here, also once they hold no god any more", async () => {
    const { start } = await signedIn(newWallet(), fakeChain());
    expect(await start()).toMatchObject({ you: { id: 7, person: null } });
  });

  it("does not come off with a sign-in", async () => {
    const { get, start } = await signedIn();
    expect(await start()).toMatchObject({ mask: "on", liftable: true });
    expect((await get("/personas/posts")).status).toBe(403);
    expect((await get("/me/persona/alerts")).status).toBe(403);
    expect((await get("/me/persona/blocks")).status).toBe(403);
  });

  it("keeps someone from doing things too, because the answers have the words of others", async () => {
    const wallet = newWallet();
    await give(wallet, 5_000);
    const { browser, stage, mask } = await signedIn(wallet);
    const tries = [
      ["POST", "/personas/posts", { ...draft, quotes: "aaaaaaaaaa" }],
      ["PUT", "/personas/posts/aaaaaaaaaa/laurel", undefined],
      ["PUT", "/me/persona", { about: "Hello" }],
    ] as const;
    for (const [method, path, body] of tries)
      expect((await browser.fetch(method, path, body)).status, path).toBe(403);
    expect(stage.write).not.toHaveBeenCalled();
    await mask("lifted");
    expect((await browser.fetch(...tries[0])).status).toBe(200);
  });

  it("is remembered for a month, where no page can read it", async () => {
    const { browser } = open();
    const response = await browser.fetch("PUT", "/personas/mask", { to: "lifted" });
    const cookie = response.headers.getSetCookie().join();
    for (const part of [
      "__Host-gaia_mask",
      "HttpOnly",
      "Secure",
      "SameSite=Strict",
      "Max-Age=2592000",
    ])
      expect(cookie).toContain(part);
  });

  it("can stay on for good", async () => {
    const { mask, start } = open();
    await mask("lifted");
    expect(await mask("left")).toBe(200);
    expect(await start()).toMatchObject({ mask: "on", liftable: false });
    expect(await mask("lifted")).toBe(403);
    expect(await mask("on")).toBe(200);
    expect(await start()).toMatchObject({ mask: "on", liftable: false });
    expect(await mask("something")).toBe(400);
  });

  it("stays on for good for as long as someone comes here", async () => {
    const { browser, mask } = open();
    await mask("left");
    const response = await browser.fetch("GET", "/personas/start");
    const cookie = response.headers.getSetCookie().find((one) => one.includes("gaia_mask"));
    expect(cookie).toContain("left-on");
    expect(cookie).toContain(`Max-Age=${400 * 24 * 60 * 60}`);
  });
});

describe("those who run Gaia", () => {
  it("are covered instead, with no way to lift it, in every browser they were in", async () => {
    const { browser, start, mask, stage, get } = await signedIn(operator);
    expect(await start()).toMatchObject({ mask: "covered", liftable: false });
    expect(await mask("lifted")).toBe(403);
    expect((await get("/personas/posts")).status).toBe(200);
    expect(stage.timeline.mock.lastCall?.[0]).toMatchObject({ covered: true });

    await browser.fetch("POST", "/auth/sign-out");
    expect(await start()).toMatchObject({ mask: "covered", liftable: false });
    expect(await mask("lifted")).toBe(403);
    await browser.signIn(newWallet());
    await get("/personas/posts");
    expect(stage.timeline.mock.lastCall?.[0]).toMatchObject({ covered: true });
  });

  it("are covered by a mask that was lifted before they signed in", async () => {
    const { browser, start, mask, stage, get } = open();
    await mask("lifted");
    await browser.signIn(operator);
    expect(await start()).toMatchObject({ mask: "covered" });
    await get("/personas/posts");
    expect(stage.timeline.mock.lastCall?.[0]).toMatchObject({ covered: true });
  });

  it("have other wallets too, which stay theirs when everyone can come", async () => {
    const [wallet, other] = [newWallet(), newWallet()];
    const { browser, start, stage } = await signedIn(wallet);
    expect(await start()).toMatchObject({ mask: "on" });
    browser.env.OUR_WALLETS = `${other.address}, ${wallet.address}`;
    expect(await start()).toMatchObject({ mask: "covered", you: { official: false } });
    expect(stage.standing.mock.lastCall?.[0]).toMatchObject({ covered: true });
    expect(browser.cookies.has("__Host-gaia_covered")).toBe(true);
    // Valhalla knows them by the same list.
    await give(wallet, 5_001);
    browser.env.VALHALLA_GUESTS = "everyone";
    await browser.fetch("GET", "/valhalla/socket", undefined, { upgrade: "websocket" });
    expect(browser.hall.lastCaller()).toMatchObject({ covered: true });
  });

  it("get no names of others, and theirs", async () => {
    const wallet = newWallet();
    await give(wallet, 5_002);
    await nameIt(wallet, "wordy-name");
    const author = await signedIn(wallet);
    const account = (await author.browser.me())?.id ?? "";
    const items = [{ post: post(account) }];
    const gaia = await signedIn(operator, rich(), "everyone", items);
    const covered = await gaia.get("/personas/posts");
    expect(JSON.stringify(covered.body)).not.toContain("wordy-name");
    expect(covered.body).toMatchObject({ items: [{ post: { by: { god: godLike(5_002) } } }] });
    expect(JSON.stringify((await gaia.get("/personas/people?find=wordy")).body)).toBe("[]");
    expect(JSON.stringify((await gaia.get("/personas/people?find=5002")).body)).not.toContain(
      "wordy-name",
    );
    expect(JSON.stringify((await gaia.get("/personas/people/5002")).body)).not.toContain(
      "wordy-name",
    );

    const reader = open(rich(), "everyone", items);
    await reader.mask("lifted");
    expect(JSON.stringify((await reader.get("/personas/people?find=wordy")).body)).toContain(
      "wordy-name",
    );
  });

  it("get no names either when only the server remembers that they are covered", async () => {
    const wallet = newWallet();
    await give(wallet, 5_003);
    await nameIt(wallet, "worded-name");
    const account = (await (await signedIn(wallet)).browser.me())?.id ?? "";
    const items = [{ post: post(account) }];
    const forgotten = await signedIn(newWallet(), rich(), "everyone", items);
    await forgotten.mask("lifted");
    const paths = ["/personas/posts", "/personas/people/5003", "/personas/people?find=worded"];
    const ask = async () => {
      const all = [];
      for (const path of paths) all.push((await forgotten.get(path)).body);
      return JSON.stringify(all);
    };
    expect(await ask()).toContain("worded-name");
    const { stage, browser, start } = forgotten;
    for (const name of ["timeline", "dossier", "standing"] as const) {
      const real = stage[name].getMockImplementation() as (viewer: Viewer) => unknown;
      stage[name].mockImplementation(((viewer: Viewer, ...rest: []) =>
        real({ ...viewer, covered: true }, ...rest)) as never);
    }
    expect(await ask()).not.toContain("worded-name");
    expect(await start()).toMatchObject({ mask: "covered", liftable: false });
    // It could be the account of a friend, who should not cover whoever comes next to their phone.
    expect(browser.cookies.has("__Host-gaia_covered")).toBe(false);
  });

  it("can still come in when nobody else can any more", async () => {
    const gaia = await signedIn(operator, rich(), "");
    // The server knows that others were here before.
    gaia.stage.standing.mockImplementation(async (viewer) =>
      yes({ reading: true, writing: true, covered: true }, { ...viewer, rehearsal: false }),
    );
    expect(await gaia.start()).toMatchObject({ mask: "covered", liftable: false });
    expect((await gaia.get("/personas/posts")).status).toBe(200);
    expect(gaia.stage.timeline.mock.lastCall?.[0]).toMatchObject({ covered: true });
  });

  it("get the names of nobody else before it opens, though our database has them all", async () => {
    const [stranger, second] = [newWallet(), newWallet()];
    await give(stranger, 5_141);
    await nameIt(stranger, "early-stranger");
    await give(second, 5_142);
    await nameIt(second, "early-second");
    const guests = `ours:${second.address}`;
    // One of them has signed in before, and the other one is only in our copy of the holders.
    const known = newWallet();
    await give(known, 5_143);
    await nameIt(known, "early-known");
    for (const wallet of [known, second]) await signedIn(wallet, rich(), guests);
    const gaia = await signedIn(operator, rich(), guests);
    await gaia.mask("lifted");
    const all = [];
    for (const path of ["find=early", "find=5141", "find=5142", "find=5143"])
      all.push((await gaia.get(`/personas/people?${path}`)).body);
    for (const god of [5_141, 5_142, 5_143])
      all.push((await gaia.get(`/personas/people/${god}`)).body);
    expect(JSON.stringify(all)).toContain("early-second");
    expect(JSON.stringify(all)).not.toMatch(/early-(stranger|known)/);
  });

  it("are not let in, and nobody else is, while there is a mistake in a list of wallets", async () => {
    const [one, two] = [newWallet().address, newWallet().address];
    const { browser, get } = open();
    const isOpen = async (name: "OUR_WALLETS" | "PERSONAS_GUESTS", list: string) => {
      browser.env[name] = list;
      return (await get("/personas/start")).status === 200;
    };
    for (const list of ["", one, ` ${one} , ${two},`, two.toLowerCase()])
      expect(await isOpen("OUR_WALLETS", list), list).toBe(true);
    for (const list of [`${one} ${two}`, `${one};${two}`, `${one}\n${two}`, one.slice(0, -1), "me"])
      expect(await isOpen("OUR_WALLETS", list), list).toBe(false);
    browser.env.OUR_WALLETS = one;
    expect(await isOpen("PERSONAS_GUESTS", `everyone, ours:${two}`)).toBe(true);
    expect(await isOpen("PERSONAS_GUESTS", `everyone, ours:${two.slice(0, -1)}`)).toBe(false);
  });

  it("are told of to the server, and the server is told when someone leaves", async () => {
    const [wallet, second] = [newWallet(), newWallet()];
    const { browser, stage } = await signedIn(wallet);
    const account = (await browser.me())?.id;
    browser.env.OUR_WALLETS = second.address;
    await browser.linkWallet(second);
    expect(stage.cover.mock.calls).toEqual([[account]]);
    await browser.fetch("POST", "/auth/sign-out");
    expect(stage.signOut.mock.lastCall).toEqual([account, expect.stringMatching(/^[\da-f]{16}$/)]);
    await keepSeats(browser.env);
    const census = stage.compare.mock.lastCall?.[0];
    expect(census?.ours).toContain(account);
    expect(census?.rehearsal).toBe(false);
    // That one app does not answer keeps the other from nothing.
    browser.hall.binding.compare.mockRejectedValue(new Error("down"));
    stage.compare.mockClear();
    await expect(keepSeats(browser.env)).rejects.toThrow("down");
    expect(stage.compare).toHaveBeenCalledTimes(1);
  });

  it("alone have the switches", async () => {
    const someone = await signedIn();
    const gaia = await signedIn(operator);
    for (const [method, path] of [
      ["GET", "/personas/numbers"],
      ["PUT", "/personas/switches/reading"],
      ["PUT", "/personas/hidden/aaaaaaaaaa"],
      ["PUT", "/personas/shut-out/7"],
    ] as const)
      expect((await someone.browser.fetch(method, path)).status, path).toBe(403);
    expect((await gaia.get("/personas/numbers")).body).toEqual({ posts: 5 });
    await gaia.browser.fetch("DELETE", "/personas/switches/reading");
    expect(gaia.stage.setSwitch).toHaveBeenCalledWith("reading", false);
    await gaia.browser.fetch("PUT", "/personas/shut-out/7");
    expect(gaia.stage.shutOut).toHaveBeenCalledWith(7, true);
    expect((await gaia.browser.fetch("PUT", "/personas/switches/else")).status).toBe(404);
  });
});

describe("the opening", () => {
  it("is closed for everyone unless it is known who runs Gaia", async () => {
    const { browser, get } = open();
    for (const wallets of [undefined, "", "0x123"]) {
      if (wallets === undefined) delete browser.env.OPERATOR_WALLETS;
      else browser.env.OPERATOR_WALLETS = wallets;
      expect((await get("/personas/start")).status).toBe(503);
    }
    browser.env.OPERATOR_WALLETS = operator.address;
    delete browser.env.PERSONAS;
    expect((await get("/personas/start")).status).toBe(503);
  });

  it("goes from guests to holders to everyone", async () => {
    const [guest, holder] = [newWallet(), newWallet()];
    await give(holder, 5_011);
    const invited = await signedIn(guest);
    const holding = await signedIn(holder);
    const poor = await signedIn(newWallet(), fakeChain());
    const nobody = open();
    const all = [invited, holding, poor, nobody];
    const whoIsIn = async (guests: string) => {
      const answers = [];
      for (const one of all) {
        one.browser.env.PERSONAS_GUESTS = guests;
        await one.mask("lifted");
        const { status } = await one.get("/personas/posts");
        expect((await one.start())["open"]).toBe(status === 200);
        answers.push(status === 200);
      }
      return answers;
    };
    expect(await whoIsIn("")).toEqual([false, false, false, false]);
    expect(await whoIsIn(guest.address)).toEqual([true, false, false, false]);
    expect(await whoIsIn("holders")).toEqual([false, true, false, false]);
    expect(await whoIsIn(`holders, ${guest.address}`)).toEqual([true, true, false, false]);
    expect(await whoIsIn("everyone")).toEqual([true, true, true, true]);
  });

  it("covers nothing before anyone else can come, and puts the mask on again after", async () => {
    const second = newWallet();
    await give(operator, 5_021);
    const gaia = await signedIn(operator, rich(), `ours:${second.address}=5021`);
    expect(await gaia.start()).toMatchObject({ open: true, mask: "on", liftable: true });
    expect(await gaia.mask("lifted")).toBe(200);
    expect(await gaia.start()).toMatchObject({ mask: "lifted" });
    await gaia.get("/personas/posts");
    expect(gaia.stage.timeline.mock.lastCall?.[0]).toMatchObject({ rehearsal: true });

    const borrower = await signedIn(second, fakeChain(), `ours:${second.address}=5021`);
    await borrower.mask("lifted");
    expect(await borrower.start()).toMatchObject({ you: { person: { god: { id: 5_021 } } } });
    await borrower.browser.fetch("POST", "/personas/posts", draft);
    expect(borrower.stage.write.mock.lastCall?.[0]).toMatchObject({ god: { id: 5_021 } });

    for (const { browser, start } of [gaia, borrower]) {
      browser.env.PERSONAS_GUESTS = `ours:${second.address}=5021, holders`;
      expect(await start()).toMatchObject({ mask: "covered", liftable: false });
    }
    // Someone else's browser that was lifted then has to be lifted again.
    const other = open(rich(), "");
    await other.mask("lifted");
    other.browser.env.PERSONAS_GUESTS = "everyone";
    expect(await other.start()).toMatchObject({ mask: "on", liftable: true });
  });
});

describe("the address where it is tried", () => {
  /** Only our own wallets can write so far. */
  const early = (ours = newWallet(), origin = TRIAL) =>
    open(rich(), `ours:${ours.address}`, undefined, origin);

  it("is enough for reading, once the mask is off", async () => {
    const { start, get, mask, stage } = early();
    expect(await start()).toMatchObject({ open: true, mask: "on", liftable: true, reading: true });
    expect(await get("/personas/posts")).toMatchObject({ status: 403, body: { masked: true } });
    expect(stage.timeline).not.toHaveBeenCalled();
    expect(await mask("lifted")).toBe(200);
    expect((await get("/personas/posts?after=6.6")).status).toBe(200);
    // It is still a rehearsal, so nothing begins to be covered.
    expect(stage.timeline.mock.lastCall?.[0]).toEqual({
      account: null,
      covered: false,
      rehearsal: true,
      inside: false,
    });
    for (const path of ["/personas/posts/aaaaaaaaaa", "/personas/tags/olive", "/personas/people"])
      expect((await get(path)).status, path).toBe(200);
  });

  it("is needed for it, also when what is there was made for someone else before", async () => {
    const inside = early();
    await inside.mask("lifted");
    expect((await inside.get("/personas/posts?after=7.7")).status).toBe(200);
    for (const origin of [APP, "https://evil.example", `${TRIAL}.evil.example`, "null", ""]) {
      const outside = early(newWallet(), origin);
      outside.browser.cookies.set("__Host-gaia_mask", "lifted-before");
      expect(await outside.start(), origin).toMatchObject({ open: false });
      for (const path of ["/personas/posts?after=7.7", "/personas/posts", "/personas/people/1"])
        expect(await outside.get(path), `${path} from ${origin}`).toMatchObject({
          status: 403,
          body: { error: "Personas is not open for you so far" },
        });
      expect(outside.stage.timeline).not.toHaveBeenCalled();
    }
  });

  it("lets nobody write who was not let in, whatever they hold", async () => {
    const [stranger, ours] = [newWallet(), newWallet()];
    await give(stranger, 5_191);
    await give(ours, 5_192);
    const act = async ({ browser, mask }: ReturnType<typeof open>) => {
      await mask("lifted");
      const answers = [];
      for (const [method, path, body] of [
        ["POST", "/personas/posts", draft],
        ["POST", "/personas/photos", "a photo"],
        ["PUT", "/personas/posts/aaaaaaaaaa/laurel", undefined],
        ["PUT", "/personas/posts/aaaaaaaaaa/bookmark", undefined],
        ["PUT", "/personas/people/5192/follow", undefined],
        ["PUT", "/me/persona", { about: "Hello" }],
      ] as const)
        answers.push(await browser.fetch(method, path, body));
      return answers;
    };
    const nobody = early();
    for (const { status } of await act(nobody)) expect(status).toBe(401);
    const other = early();
    await other.browser.signIn(stranger);
    expect(await other.start()).toMatchObject({
      open: true,
      you: { person: null, godOnItsWay: false, early: true },
    });
    for (const answer of await act(other)) {
      expect(answer.status).toBe(403);
      expect(await answer.json()).toEqual({ error: "Only a few people can speak here so far" });
    }
    expect((await other.get("/personas/posts")).status).toBe(200);
    for (const { stage, requests } of [nobody, other]) {
      for (const what of [stage.write, stage.mark, stage.follow])
        expect(what).not.toHaveBeenCalled();
      expect(requests).toEqual([]);
    }

    const own = early(ours);
    await own.browser.signIn(ours);
    await own.mask("lifted");
    expect(await own.start()).toMatchObject({
      you: { person: { god: { id: 5_192 } }, early: false },
    });
    expect((await own.browser.fetch("POST", "/personas/posts", draft)).status).toBe(200);
  });

  it("shows our names there, and nobody else's", async () => {
    const [stranger, ours] = [newWallet(), newWallet()];
    await give(stranger, 5_193);
    await give(ours, 5_194);
    await nameIt(stranger, "elsewhere-known");
    await nameIt(ours, "elsewhere-ours");
    for (const wallet of [stranger, ours]) await signedIn(wallet);
    const { mask, get } = early(ours);
    await mask("lifted");
    const all = [];
    for (const path of ["people?find=elsewhere", "people?find=5193", "people/5193", "people/5194"])
      all.push((await get(`/personas/${path}`)).body);
    expect(JSON.stringify(all)).toContain("elsewhere-ours");
    expect(JSON.stringify(all)).not.toContain("elsewhere-known");
  });

  it("opens nothing any more once others can write", async () => {
    const { browser, start, mask } = early();
    await mask("lifted");
    browser.env.PERSONAS_GUESTS = "holders";
    expect(await start()).toMatchObject({ open: false, mask: "on" });
    browser.env.PERSONAS_GUESTS = "everyone";
    expect(await start()).toMatchObject({ open: true, mask: "on" });
  });
});

describe("whoever does something", () => {
  it("needs a god, and the server hears who they are without their address", async () => {
    const wallet = newWallet();
    const { browser, stage } = await actorWith(5_031, wallet);
    const answer = await browser.fetch("POST", "/personas/posts", draft);
    expect(await answer.json()).toMatchObject({ text: "Hello", by: { god: godLike(5_031) } });
    const actor = stage.write.mock.lastCall?.[0];
    expect(actor).toEqual({
      account: (await browser.me())?.id,
      covered: false,
      rehearsal: false,
      inside: true,
      wallets: [expect.stringMatching(/^[\da-f]{32}$/)],
      god: { id: 5_031, image: godLike(5_031).image },
      official: false,
    });
    expect(JSON.stringify(stage.write.mock.lastCall)).not.toContain(lower(wallet).slice(2));
  });

  it("hears why it does not work", async () => {
    const act = async (browser: Browser) => {
      await browser.fetch("PUT", "/personas/mask", { to: "lifted" });
      return browser.fetch("POST", "/personas/posts", draft);
    };
    const why = async (response: Response) => (await response.json<{ error: string }>()).error;
    expect((await act(open().browser)).status).toBe(401);
    const poor = await act((await signedIn(newWallet(), fakeChain())).browser);
    expect([poor.status, await why(poor)]).toEqual([403, "You need one of The Gods to speak here"]);
    // Ethereum says that they hold one, but our own list does not have it so far.
    expect(await why(await act((await signedIn()).browser))).toContain("on its way");
    const { browser } = open();
    browser.env.PERSONAS = {
      ...browser.env.PERSONAS,
      write: async () => ({ ok: false, error: "Slow down a little.", status: 429, wait: 900 }),
    } as never;
    const wallet = newWallet();
    await give(wallet, 5_032);
    await browser.signIn(wallet);
    const slow = await act(browser);
    expect([slow.status, await slow.json()]).toEqual([
      429,
      { error: "Slow down a little.", wait: 900 },
    ]);
  });

  it("sends something that makes sense", async () => {
    const { browser, stage } = await actorWith(5_033);
    for (const bad of [
      undefined,
      [],
      { text: "No id" },
      { ...draft, id: "short" },
      { ...draft, text: 5 },
      { ...draft, text: "x".repeat(10_000) },
      { ...draft, god: -1 },
      { ...draft, god: "48" },
      { ...draft, answers: "../secrets" },
      { ...draft, audience: "enemies" },
    ])
      expect((await browser.fetch("POST", "/personas/posts", bad)).status).toBe(400);
    expect(stage.write).not.toHaveBeenCalled();
    await browser.fetch("POST", "/personas/posts", { ...draft, god: 5_033, extra: "ignored" });
    expect(stage.write.mock.lastCall?.[1]).toEqual({ ...draft, god: 5_033 });
  });

  it("can call others by name", async () => {
    const friend = newWallet();
    await give(friend, 5_035);
    await nameIt(friend, "한글친구");
    const { browser, stage } = await actorWith(5_034);
    const other = await signedIn(friend);
    const text = "@한글친구.gaia에게, and @nobody-at-all";
    await browser.fetch("POST", "/personas/posts", { ...draft, text });
    expect(stage.write.mock.lastCall?.[2]).toEqual([(await other.browser.me())?.id]);
  });

  it("follows whoever holds a god", async () => {
    const friend = newWallet();
    await give(friend, 5_037, 5_038);
    const { browser, stage } = await actorWith(5_036);
    expect((await browser.fetch("PUT", "/personas/people/5037/follow")).status).toBe(404);
    const other = await signedIn(friend);
    for (const [method, god, on] of [
      ["PUT", 5_037, true],
      ["DELETE", 5_038, false],
    ] as const) {
      expect((await browser.fetch(method, `/personas/people/${god}/follow`)).status).toBe(204);
      const account = (await other.browser.me())?.id;
      expect(stage.follow.mock.lastCall?.slice(1)).toEqual([account, on]);
    }
    expect((await browser.fetch("PUT", "/personas/people/9999/follow")).status).toBe(404);
    expect((await browser.fetch("PUT", "/personas/people/x/follow")).status).toBe(404);
  });

  it("can say with a POST what a browser would ask for first", async () => {
    const { browser, stage } = await actorWith(5_039);
    const path = "/personas/posts/aaaaaaaaaa/laurel";
    for (const [as, on] of [
      ["PUT", true],
      ["DELETE", false],
    ] as const) {
      expect((await browser.fetch("POST", `${path}?as=${as}`)).status).toBe(204);
      expect(stage.mark.mock.lastCall?.slice(1)).toEqual(["aaaaaaaaaa", "laurel", on]);
    }
    stage.mark.mockClear();
    const evil = { origin: "https://evil.example" };
    expect((await browser.fetch("POST", `${path}?as=PUT`, undefined, evil)).status).toBe(403);
    expect((await browser.fetch("GET", `${path}?as=PUT`)).status).toBe(404);
    expect(stage.mark).not.toHaveBeenCalled();
  });

  it("can take back what they wrote also without a god", async () => {
    const { browser, stage } = await signedIn(newWallet(), fakeChain());
    expect((await browser.fetch("DELETE", "/personas/posts/aaaaaaaaaa")).status).toBe(204);
    expect((await browser.fetch("DELETE", "/me/persona/blocks/7")).status).toBe(204);
    expect(stage.unblock.mock.lastCall?.[1]).toBe(7);
    expect((await browser.fetch("DELETE", "/me/persona")).status).toBe(204);
    expect(stage.erase).toHaveBeenCalledWith((await browser.me())?.id);
    expect((await open().browser.fetch("DELETE", "/me/persona")).status).toBe(401);
  });
});

describe("a page of posts", () => {
  it("is not made again for whoever asks for the same in other words", async () => {
    const { mask, get, stage } = open();
    await mask("lifted");
    for (const more of ["", "&x=1", "&x=2&feed=else", "&feed=for-you"])
      expect((await get(`/personas/posts?after=88.8${more}`)).status).toBe(200);
    expect(stage.timeline).toHaveBeenCalledTimes(1);
    await get("/personas/posts?after=89.9");
    expect(stage.timeline).toHaveBeenCalledTimes(2);
  });

  it("has the face and the name of everyone in it, and no account", async () => {
    const [one, two, sold] = [newWallet(), newWallet(), newWallet()];
    await give(one, 5_041, 5_042);
    await give(two, 5_043);
    await nameIt(one, "one-name");
    await nameIt(sold, "sold-name");
    const [first, second, third] = [await signedIn(one), await signedIn(two), await signedIn(sold)];
    await first.browser.fetch("PUT", "/me/face", { god: 5_042 });
    const ids = await Promise.all(
      [first, second, third].map(async ({ browser }) => (await browser.me())?.id ?? ""),
    );
    const [a = "", b = "", s = ""] = ids;
    const reader = open(rich(), "everyone", [
      {
        post: post(a, {
          god: 5_043,
          quote: post(b),
          answers: { code: "cccccccccc", by: { id: 9, account: s } },
        }),
        encoredBy: { id: 8, account: b },
      },
      { post: post(null) },
    ]);
    await reader.mask("lifted");
    // Another page than in other tests, because everyone gets the same one for a while.
    const { body } = await reader.get("/personas/posts?after=faces");
    const by = { id: 7, god: godLike(5_042), name: "one-name", official: false };
    const other = { id: 7, god: godLike(5_043), name: null, official: false };
    expect(body).toMatchObject({
      items: [
        {
          post: {
            by,
            god: godLike(5_043),
            quote: { by: other },
            // Whoever holds no god any more has no face, and their name says nothing.
            answers: { code: "cccccccccc", by: { id: 9, god: null, name: null, official: false } },
          },
          encoredBy: { ...other, id: 8 },
        },
        { post: { by: { id: 7, god: null, name: null, official: false } } },
      ],
    });
    for (const id of ids) expect(JSON.stringify(body)).not.toContain(id);
  });

  it("is the same for a while for everyone who is not signed in, and for them alone", async () => {
    const one = open(rich(), "everyone", [{ post: post(null, { text: "First" }) }]);
    const path = `/personas/posts?feed=for-you&after=${crypto.randomUUID().slice(0, 8)}`;
    await one.mask("lifted");
    expect(JSON.stringify((await one.get(path)).body)).toContain("First");
    const next = open(rich(), "everyone", [{ post: post(null, { text: "Second" }) }]);
    // Whether the mask is on is decided before that.
    expect((await next.get(path)).status).toBe(403);
    await next.mask("lifted");
    expect(JSON.stringify((await next.get(path)).body)).toContain("First");
    expect(next.stage.timeline).not.toHaveBeenCalled();
    const gaia = await signedIn(operator, rich(), "everyone", [
      { post: post(null, { text: "X" }) },
    ]);
    expect(JSON.stringify((await gaia.get(path)).body)).not.toContain("First");
    await gaia.browser.fetch("POST", "/auth/sign-out");
    expect(JSON.stringify((await gaia.get(path)).body)).not.toContain("First");
  });

  it("is not kept anywhere else, and only for our own apps", async () => {
    const { browser, mask } = open();
    await mask("lifted");
    const response = await browser.fetch("GET", "/personas/posts");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const evil = { origin: "https://evil.example" };
    const other = await browser.fetch("GET", "/personas/posts", undefined, evil);
    expect(other.headers.get("access-control-allow-origin")).toBeNull();
    expect((await browser.fetch("PUT", "/personas/mask", { to: "lifted" }, evil)).status).toBe(403);
    const socket = { upgrade: "websocket", ...evil };
    expect((await browser.fetch("GET", "/personas/live", undefined, socket)).status).toBe(403);
  });
});

describe("the page of a god", () => {
  it("does not tell who has another wallet", async () => {
    const [shown, other] = [newWallet(), newWallet()];
    await give(shown, 5_151, 5_152);
    await nameIt(shown, "wallet-shown");
    await give(other, 5_153);
    await nameIt(other, "wallet-hidden");
    const someone = await signedIn(shown);
    await someone.browser.linkWallet(other);
    await someone.browser.fetch("PUT", "/me/face", { god: 5_151 });
    const { mask, get, stage } = open();
    await mask("lifted");
    const profileOf = async (god: number) => (await get(`/personas/people/${god}`)).body;
    for (const god of [5_151, 5_152])
      expect(await profileOf(god)).toMatchObject({ person: { god: { id: 5_151 } }, posts: 1 });
    stage.dossier.mockClear();
    expect(await profileOf(5_153)).toMatchObject({
      person: { id: 0, god: { id: 5_153 }, name: "wallet-hidden" },
      gods: [],
      posts: 0,
    });
    expect(stage.dossier).not.toHaveBeenCalled();
    expect((await get("/personas/people/5153/posts")).body).toEqual({ items: [], next: null });
    const find = async (typed: string) => (await get(`/personas/people?find=${typed}`)).body;
    expect(await find("wallet-shown")).toMatchObject([{ god: { id: 5_151 } }]);
    expect(await find("wallet-hidden")).toEqual([]);
  });

  it("is not the one of a guest unless Gaia holds the god that they borrow", async () => {
    const [stranger, guest] = [newWallet(), newWallet()];
    await give(stranger, 5_161);
    await signedIn(guest, fakeChain());
    const { mask, get, stage } = open(rich(), `everyone, ${guest.address}=5161`);
    await mask("lifted");
    expect((await get("/personas/people/5161")).body).toMatchObject({ posts: 0 });
    expect(stage.dossier).not.toHaveBeenCalled();
  });

  it("is that of whoever holds it, and of nobody when nobody has come with it", async () => {
    const [wallet, stranger] = [newWallet(), newWallet()];
    await give(wallet, 5_051, 5_052);
    await give(stranger, 5_053);
    await nameIt(stranger, "never-here");
    await signedIn(wallet);
    const { get, mask, stage } = open();
    await mask("lifted");
    expect((await get("/personas/people/5052")).body).toMatchObject({
      person: { id: 7, god: godLike(5_051) },
      gods: [godLike(5_052)],
      held: 2,
    });
    stage.dossier.mockClear();
    expect((await get("/personas/people/5053")).body).toMatchObject({
      person: { id: 0, god: godLike(5_053), name: "never-here" },
      posts: 0,
      since: null,
      held: 1,
    });
    expect(stage.dossier).not.toHaveBeenCalled();
    expect((await get("/personas/people/9998")).status).toBe(404);
    expect((await get("/personas/people/5053/posts")).body).toEqual({ items: [], next: null });
  });
});

describe("the socket and photos", () => {
  it("are handed on with who it is, and without their cookie", async () => {
    const wallet = newWallet();
    await give(wallet, 5_061);
    const { browser, requests, mask } = await signedIn(wallet);
    await mask("lifted");
    const forged = { "x-caller": encodeURIComponent(JSON.stringify({ account: "someone" })) };
    const live = { upgrade: "websocket", ...forged };
    expect(await (await browser.fetch("GET", "/personas/live", undefined, live)).text()).toBe(
      "from the stage",
    );
    await browser.fetch("POST", "/personas/photos", "bytes", forged);
    expect(requests).toHaveLength(2);
    for (const { headers } of requests) {
      expect(headers.get("cookie")).toBeNull();
      const caller = JSON.parse(decodeURIComponent(headers.get("x-caller") ?? "")) as Actor;
      expect(caller.account).toBe((await browser.me())?.id);
    }
    expect((await open().browser.fetch("GET", "/personas/live")).status).toBe(426);
  });
});

describe("reports and claims", () => {
  it("say which god speaks, because a wallet can go from one account to the next", async () => {
    const wallet = newWallet();
    const reported = async ({ browser, stage }: ReturnType<typeof open>) => {
      await browser.fetch("PUT", "/personas/mask", { to: "lifted" });
      await browser.fetch("POST", "/personas/posts/aaaaaaaaaa/report", { why: "hate" });
      return stage.report.mock.lastCall?.[3];
    };
    expect(await reported(open())).toBeNull();
    expect(await reported(await signedIn())).toBeNull();
    await give(wallet, 5_172, 5_171);
    expect(await reported(await signedIn(wallet))).toBe(5_171);
  });

  it("take a whole street for one place, however its address is written", () => {
    expect(placeOf("203.0.113.7")).toBe("203.0.113.7");
    expect(placeOf("2001:db8:1:2:a:b:c:d")).toBe("2001:db8:1:2");
    for (const address of ["2001:db8::1", "2001:DB8:0:0:a:b:c:d", "2001:db8::a:b:c:d"])
      expect(placeOf(address)).toBe("2001:db8:0:0");
    expect(placeOf("::1")).toBe("0:0:0:0");
    expect(placeOf("unknown")).toBe("unknown");
  });

  it("need no account, but have a limit for each place", async () => {
    const { browser, stage, mask } = open();
    const report = (why: string) =>
      browser.fetch("POST", "/personas/posts/aaaaaaaaaa/report", { why });
    expect((await report("hate")).status).toBe(403);
    await mask("lifted");
    expect((await report("hate")).status).toBe(204);
    expect((await report("because")).status).toBe(400);
    // For a claim nobody has to lift the mask.
    await mask("on");
    const claim = { post: "aaaaaaaaaa", why: "private" };
    const answer = await browser.fetch("POST", "/personas/claims", claim);
    expect(await answer.json()).toEqual({ claim: "bbbbbbbbbb" });
    // A whole street of addresses counts as one place.
    expect(stage.claim.mock.lastCall?.[2]).toMatch(/^2001:db8:[\da-f]{4}:[\da-f]{4}$/);
    expect((await browser.fetch("POST", "/personas/claims", { post: "x" })).status).toBe(400);
    const statuses = [];
    for (let i = 0; i < 12; i++)
      statuses.push((await browser.fetch("POST", "/personas/claims", claim)).status);
    expect(statuses).toContain(429);
  });
});

describe("what goes wrong", () => {
  it("is not what someone wants to have in our logs", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const { browser } = await actorWith(5_181);
    for (const path of ["/personas/posts", "/me/persona", "/me/persona/alerts"])
      await browser.fetch("POST", `${path}?as=${encodeURIComponent("words that hurt")}`);
    expect(JSON.stringify(said.mock.calls)).not.toContain("hurt");
    said.mockRestore();
  });

  it("is logged by its name alone", async () => {
    const said: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void said.push(args));
    const { browser, get, mask } = open();
    await mask("lifted");
    browser.env.PERSONAS = {
      ...browser.env.PERSONAS,
      timeline: async () => {
        throw new TypeError('Cannot read "Secret words"');
      },
    } as never;
    expect(await get("/personas/posts?after=9")).toMatchObject({ status: 503 });
    vi.restoreAllMocks();
    expect(JSON.stringify(said)).toContain("TypeError");
    expect(JSON.stringify(said)).not.toContain("Secret words");
  });
});
