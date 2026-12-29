import { env } from "cloudflare:test";
import { markOf } from "@gaiaprotocol/social/mark";
import { CLOSED } from "@gaiaprotocol/valhalla";
import type { Visitor } from "@gaiaprotocol/valhalla/visitor";
import { drizzle } from "drizzle-orm/d1";
import type { LocalAccount } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gods, names } from "../src/db/schema.ts";
import { keepSeats } from "../src/valhalla/door.ts";
import { Browser, fakeChain, fakeHall, fakeStage, newWallet, operator } from "./browser.ts";

afterEach(() => vi.useRealTimers());

const db = drizzle(env.DB);
const lower = (wallet: LocalAccount) => wallet.address.toLowerCase() as `0x${string}`;

/** Everyone holds a god, as far as the chain is concerned. */
const rich = () => fakeChain({ countGods: async () => 1 });

/** Our copy of who holds which god. Every test uses token IDs of its own. */
const give = (wallet: LocalAccount, ...ids: number[]) =>
  db.insert(gods).values(
    ids.map((tokenId) => ({
      tokenId,
      type: "Fire",
      gender: "Woman",
      parts: {},
      image: `${tokenId}/look.png`,
      owner: lower(wallet),
    })),
  );
const nameIt = (wallet: LocalAccount, name: string) =>
  db.insert(names).values({ name, address: lower(wallet), createdAt: new Date() });

const picture = (id: number) => `https://god-images.gaia.cc/${id}/look.jpg`;

const knock = (browser: Browser, headers: Record<string, string> = {}) =>
  browser.fetch("GET", "/valhalla/socket", undefined, { upgrade: "websocket", ...headers });

async function reasonIn({ status, webSocket }: Response): Promise<string | undefined> {
  expect(status).toBe(101);
  const code = await new Promise<number>((resolve) => {
    webSocket?.addEventListener("close", (event) => resolve(event.code));
    webSocket?.accept();
  });
  return Object.entries(CLOSED).find(([, value]) => value === code)?.[0];
}

/** Why the door stayed shut. */
async function refusal(browser: Browser): Promise<string | undefined> {
  const response = await knock(browser);
  expect(browser.hall.requests).toEqual([]);
  return reasonIn(response);
}

/** Someone who is let in, as the hall is told. */
async function enter(browser: Browser) {
  expect(await (await knock(browser)).text()).toBe("from the hall");
  return browser.hall.lastCaller() as Visitor;
}

async function signedIn(wallet: LocalAccount = newWallet(), chain = rich()) {
  const browser = new Browser(chain);
  expect((await browser.signIn(wallet)).status).toBe(200);
  return browser;
}

describe("the door of Valhalla", () => {
  it("lets in someone with a god, and tells the hall who they are", async () => {
    const wallet = newWallet();
    await give(wallet, 101, 102);
    await nameIt(wallet, "한글이름");
    const browser = await signedIn(wallet);
    const visitor = await enter(browser);
    expect(visitor).toEqual({
      account: (await browser.me())?.id,
      session: expect.stringMatching(/^[0-9a-f]{16}$/),
      covered: false,
      rehearsal: false,
      wallets: [expect.stringMatching(/^[0-9a-f]{32}$/)],
      official: false,
      god: 101,
      element: "Fire",
      image: picture(101),
      name: "한글이름",
      gods: [
        { id: 101, image: picture(101) },
        { id: 102, image: picture(102) },
      ],
      held: 2,
    });
  });

  it("keeps the cookie to itself, and believes nobody who says who they are", async () => {
    const wallet = newWallet();
    await give(wallet, 111);
    const browser = await signedIn(wallet);
    const forged = encodeURIComponent(JSON.stringify({ account: "someone else", covered: false }));
    await knock(browser, { "x-caller": forged });
    const [request] = browser.hall.requests;
    expect(request?.headers.get("cookie")).toBeNull();
    expect(browser.hall.lastCaller().account).toBe((await browser.me())?.id);
    const session = browser.cookies.get("__Host-gaia_session") ?? "";
    expect(JSON.stringify([...(request?.headers ?? [])])).not.toContain(session);
  });

  it("stays shut for those who have no business there, and says why", async () => {
    expect(await refusal(new Browser(rich()))).toBe("signedOut");
    expect(await refusal(await signedIn(newWallet(), fakeChain()))).toBe("noGod");
    // The chain says that they hold one, but we have not heard which.
    expect(await refusal(await signedIn())).toBe("godOnItsWay");
    const down = fakeChain({
      countGods: async () => {
        throw new Error("down");
      },
    });
    expect(await refusal(await signedIn(newWallet(), down))).toBe("notNow");
  });

  it("stays shut for everyone unless it knows who the operators are", async () => {
    const wallet = newWallet();
    await give(wallet, 121);
    const browser = await signedIn(wallet);
    for (const wallets of ["", "0x123", `${operator.address},`, "gaiaprotocol.eth"]) {
      browser.env.OPERATOR_WALLETS = wallets;
      expect(await refusal(browser)).toBe("notNow");
      expect((await browser.fetch("GET", "/valhalla/photos/abc")).status).toBe(503);
    }
    delete browser.env.OPERATOR_WALLETS;
    expect(await refusal(browser)).toBe("notNow");
    browser.env.OPERATOR_WALLETS = operator.address;
    delete browser.env.VALHALLA;
    expect(await refusal(browser)).toBe("notNow");
  });

  it("opens for the operators and their guests alone, until it is open for everyone", async () => {
    const [ours, guest, second, other] = [newWallet(), newWallet(), newWallet(), newWallet()];
    await give(ours, 122);
    await give(guest, 123);
    await give(other, 124);
    const [operator, invited, stranger] = [
      await signedIn(ours),
      await signedIn(guest),
      await signedIn(other),
    ];
    const invite = (guests: string | undefined) => {
      for (const browser of [operator, invited, stranger]) {
        browser.env.OPERATOR_WALLETS = ours.address;
        if (guests === undefined) delete browser.env.VALHALLA_GUESTS;
        else browser.env.VALHALLA_GUESTS = guests;
      }
    };
    for (const nobody of [undefined, "", " , ", "0x123", "every one"]) {
      invite(nobody);
      expect(await refusal(invited)).toBe("notNow");
    }
    expect(await enter(operator)).toMatchObject({ god: 122, covered: true });

    // One of someone's wallets is enough, however it is written.
    await invited.linkWallet(second);
    invite(`0x123, ${second.address} ,`);
    expect(await enter(invited)).toMatchObject({ god: 123, covered: false, official: false });
    invite(second.address.toLowerCase());
    expect(await enter(invited)).toMatchObject({ god: 123 });
    expect(await refusal(stranger)).toBe("notNow");

    invite(" Everyone");
    expect(await enter(stranger)).toMatchObject({ god: 124, covered: false });
  });

  it("lets a guest borrow a god from an operator, and from nobody else", async () => {
    const [ours, guest, other] = [newWallet(), newWallet(), newWallet()];
    await give(ours, 125, 126);
    await nameIt(ours, "the lender");
    await give(other, 127);
    const browser = await signedIn(guest, fakeChain());
    browser.env.OPERATOR_WALLETS = `${operator.address}, ${ours.address}`;
    const lend = (loan: string) => {
      browser.env.VALHALLA_GUESTS = `${other.address}=125, ${guest.address}${loan}`;
    };
    for (const loan of ["", "=", "=127", "=9999", "=#126", "=126 or so"]) {
      lend(loan);
      expect(await refusal(browser)).toBe("noGod");
    }
    lend(" = 126");
    expect(await enter(browser)).toMatchObject({
      covered: false,
      official: false,
      god: 126,
      element: "Fire",
      image: picture(126),
      name: null,
      gods: [{ id: 126, image: picture(126) }],
      held: 1,
    });
  });

  it("needs no loan for those who hold a god themselves", async () => {
    const [ours, guest] = [newWallet(), newWallet()];
    await give(ours, 128);
    const browser = await signedIn(guest);
    browser.env.OPERATOR_WALLETS = ours.address;
    browser.env.VALHALLA_GUESTS = `${guest.address}=128`;
    // The loan bridges the time until we have heard which god is theirs.
    expect(await enter(browser)).toMatchObject({ god: 128 });
    await give(guest, 129);
    expect(await enter(browser)).toMatchObject({ god: 129 });
  });

  it("says so when the hall does not answer", async () => {
    const wallet = newWallet();
    await give(wallet, 131);
    const browser = await signedIn(wallet);
    browser.hall.binding.fetch.mockRejectedValue(new Error("down"));
    expect(await refusal(browser)).toBe("notNow");
    expect((await browser.fetch("GET", "/valhalla/photos/abc")).status).toBe(503);
  });

  it("is for our own apps alone", async () => {
    const wallet = newWallet();
    await give(wallet, 141);
    const browser = await signedIn(wallet);
    expect((await knock(browser, { origin: "https://evil.example" })).status).toBe(403);
    expect((await browser.fetch("GET", "/valhalla/socket")).status).toBe(426);
    const upload = { origin: "https://evil.example" };
    expect((await browser.fetch("POST", "/valhalla/photos", {}, upload)).status).toBe(403);
    expect(browser.hall.requests).toEqual([]);
  });
});

describe("what happens while the chain is asked", () => {
  /** Someone at the door, and what they do elsewhere in the meantime. */
  async function comeInWhile(token: number, meanwhile: (browser: Browser) => Promise<unknown>) {
    const wallet = newWallet();
    await give(wallet, token);
    let asked = false;
    const browser: Browser = await signedIn(
      wallet,
      fakeChain({
        countGods: async () => {
          if (asked) await meanwhile(browser);
          return 1;
        },
      }),
    );
    // What the chain said before was too long ago.
    await env.DB.prepare("UPDATE users SET god_checked_at = 1 WHERE id = ?")
      .bind((await browser.me())?.id)
      .run();
    asked = true;
    return reasonIn(await knock(browser));
  }

  it("counts: someone who signed out does not come in", async () => {
    expect(await comeInWhile(151, (browser) => browser.fetch("POST", "/auth/sign-out"))).toBe(
      "signedOut",
    );
  });

  it("counts: someone who became one of ours starts again", async () => {
    const add = async (browser: Browser) => {
      const second = newWallet();
      browser.env.OPERATOR_WALLETS += `,${second.address}`;
      await env.DB.prepare(
        "INSERT INTO wallets SELECT ?, user_id, 1 FROM sessions ORDER BY expires_at DESC LIMIT 1",
      )
        .bind(lower(second))
        .run();
    };
    expect(await comeInWhile(152, add)).toBe("startAgain");
  });
});

describe("the face that others see", () => {
  it("is the first god of the first wallet, or of the first with a name", async () => {
    const [first, second, third] = [newWallet(), newWallet(), newWallet()];
    await give(second, 201);
    await give(third, 202, 203);
    const browser = await signedIn(first);
    await browser.linkWallet(second);
    await browser.linkWallet(third);
    expect(await enter(browser)).toMatchObject({ god: 201, name: null, held: 1 });
    await nameIt(third, "third");
    expect(await enter(browser)).toMatchObject({ god: 202, name: "third", held: 2 });
  });

  it("is the god they choose, with the name and the gods of its own wallet alone", async () => {
    const [first, second] = [newWallet(), newWallet()];
    await give(first, 211, 212);
    await give(second, 213);
    await nameIt(first, "first");
    const browser = await signedIn(first);
    await browser.linkWallet(second);
    const choose = (god: unknown) => browser.fetch("PUT", "/me/face", { god });
    expect(await (await choose(212)).json()).toEqual({ god: 212 });
    expect(await enter(browser)).toMatchObject({ god: 212, name: "first", held: 2 });
    await choose(213);
    // That these wallets are one person's is nobody's business.
    const gods = [{ id: 213, image: picture(213) }];
    expect(await enter(browser)).toMatchObject({ god: 213, name: null, gods, held: 1 });
  });

  it("is another one when they do not hold it any more", async () => {
    const [wallet, buyer] = [newWallet(), newWallet()];
    await give(wallet, 221, 222);
    const browser = await signedIn(wallet);
    await browser.fetch("PUT", "/me/face", { god: 222 });
    await env.DB.prepare("UPDATE gods SET owner = ? WHERE token_id = 222").bind(lower(buyer)).run();
    expect(await enter(browser)).toMatchObject({ god: 221, held: 1 });
  });

  it("can only be a god of theirs", async () => {
    const [wallet, other] = [newWallet(), newWallet()];
    await give(wallet, 231);
    await give(other, 232);
    const browser = await signedIn(wallet);
    const choose = async (body: unknown) => (await browser.fetch("PUT", "/me/face", body)).status;
    expect(await choose({ god: 232 })).toBe(403);
    expect(await choose({ god: 9_999 })).toBe(403);
    expect(await choose({ god: "231" })).toBe(400);
    expect(await choose([])).toBe(400);
    expect((await new Browser().fetch("PUT", "/me/face", { god: 231 })).status).toBe(401);
    expect(await enter(browser)).toMatchObject({ god: 231 });
  });

  it("shows twelve gods at most, and how many there are", async () => {
    const wallet = newWallet();
    await give(wallet, ...Array.from({ length: 15 }, (_, i) => 241 + i));
    const visitor = await enter(await signedIn(wallet));
    expect(visitor.gods).toHaveLength(12);
    expect(visitor.held).toBe(15);
  });
});

describe("those who run Gaia", () => {
  it("are covered, and others can tell that they are official", async () => {
    await give(operator, 301);
    const browser = await signedIn(operator);
    expect(await enter(browser)).toMatchObject({ god: 301, covered: true, official: true });
    // Another wallet of ours on the account of someone is enough.
    const [wallet, second] = [newWallet(), newWallet()];
    await give(wallet, 302);
    const other = await signedIn(wallet);
    expect(await enter(other)).toMatchObject({ covered: false, official: false });
    other.env.OPERATOR_WALLETS = `${operator.address}, ${second.address.toLowerCase()}`;
    await other.linkWallet(second);
    expect(await enter(other)).toMatchObject({ covered: true, official: true });
  });

  it("are covered in their browser whoever signs in there", async () => {
    const browser = await signedIn(operator);
    await browser.fetch("POST", "/auth/sign-out");
    const wallet = newWallet();
    await give(wallet, 311);
    await browser.signIn(wallet);
    expect(await enter(browser)).toMatchObject({ covered: true, official: false });
    await browser.fetch("GET", "/valhalla/photos/abc");
    expect(browser.hall.lastCaller()).toMatchObject({ covered: true });
    // The same account anywhere else is up to the hall, which remembers it.
    expect(await enter(await signedIn(wallet))).toMatchObject({ covered: false });
  });

  it("are covered in Valhalla as soon as a wallet makes them one of us", async () => {
    const [wallet, second, third] = [newWallet(), newWallet(), newWallet()];
    const browser = await signedIn(wallet);
    const account = (await browser.me())?.id;
    const { cover } = browser.hall.binding;
    browser.env.OPERATOR_WALLETS = `${operator.address},${third.address}`;
    await browser.linkWallet(second);
    expect(cover).not.toHaveBeenCalled();
    expect((await browser.linkWallet(third)).status).toBe(200);
    expect(cover.mock.calls).toEqual([[account]]);
    // That Valhalla does not answer keeps nobody from their account.
    const other = await signedIn();
    const fourth = newWallet();
    other.env.OPERATOR_WALLETS = fourth.address;
    other.hall.binding.cover.mockRejectedValue(new Error("down"));
    expect((await other.linkWallet(fourth)).status).toBe(200);
  });

  it("leave a covered browser behind, also when it had no mark before", async () => {
    const ways = [
      (browser: Browser) => browser.fetch("POST", "/auth/sign-out"),
      (browser: Browser) => browser.fetch("POST", "/auth/sign-out-everywhere"),
      (browser: Browser) => browser.signIn(newWallet()),
    ];
    for (const end of ways) {
      const browser = await signedIn(operator);
      // They signed in before there were marks, or before they were one of us.
      browser.cookies.delete("__Host-gaia_covered");
      await end(browser);
      expect(browser.cookies.has("__Host-gaia_covered")).toBe(true);
    }
  });

  it("get a mark that no page can read or take away", async () => {
    const browser = new Browser(rich());
    const response = await browser.signIn(operator);
    const cookie = response.headers.getSetCookie().find((c) => c.includes("gaia_covered"));
    for (const part of ["__Host-", "HttpOnly", "Secure", "SameSite=Strict", "Max-Age=34560000"])
      expect(cookie).toContain(part);
    // Every visit starts its time over.
    const again = await browser.fetch("GET", "/me");
    expect(again.headers.getSetCookie().join()).toContain("gaia_covered");
    const other = await signedIn();
    expect([...other.cookies.keys()]).toEqual(["__Host-gaia_session", "gaia_seat"]);
  });
});

describe("a rehearsal", () => {
  it("lasts while nobody can come in but the people who run Gaia", async () => {
    const [ours, second, stranger] = [newWallet(), newWallet(), newWallet()];
    await give(ours, 321);
    const browser = await signedIn(ours);
    browser.env.OPERATOR_WALLETS = ours.address;
    const isRehearsal = async (guests: string | undefined) => {
      if (guests === undefined) delete browser.env.VALHALLA_GUESTS;
      else browser.env.VALHALLA_GUESTS = guests;
      // Whether it is one or not, gaia-api says who is to be covered. The rest is up to the hall.
      const visitor = await enter(browser);
      expect(visitor).toMatchObject({ covered: true, official: true });
      return visitor.rehearsal;
    };
    const mine = `ours:${second.address}`;
    for (const guests of [undefined, "", " , ", mine, ` Ours: ${lower(second)} = 321 ,`])
      expect(await isRehearsal(guests), guests).toBe(true);
    for (const guests of [
      "everyone",
      "ours:everyone",
      "ours:0x123",
      second.address,
      `${second.address}=321`,
      `${mine}, everyone`,
      `${mine}, ${stranger.address}`,
      `${stranger.address}, ${mine}`,
      `${mine}, ${second.address}`,
      `${mine}, 0x123`,
    ])
      expect(await isRehearsal(guests), guests).toBe(false);
  });

  it("has other wallets of theirs in it, which are covered like the operators' afterwards", async () => {
    const [ours, guest] = [newWallet(), newWallet()];
    await give(ours, 322);
    const browser = await signedIn(guest, fakeChain());
    browser.env.OPERATOR_WALLETS = ours.address;
    for (const [others, rehearsal] of [
      ["", true],
      [", everyone", false],
    ] as const) {
      browser.env.VALHALLA_GUESTS = `ours:${guest.address}=322${others}`;
      browser.cookies.delete("__Host-gaia_covered");
      expect(await enter(browser)).toMatchObject({
        god: 322,
        covered: true,
        rehearsal,
        official: false,
      });
      await browser.fetch("GET", "/valhalla/photos/abc");
      expect(browser.hall.lastCaller()).toMatchObject({ covered: true });
      await browser.me();
      expect(browser.cookies.has("__Host-gaia_covered")).toBe(true);
      expect(browser.cookies.get("gaia_seat")?.endsWith("-covered")).toBe(!rehearsal);
    }
  });

  it("is something the hall hears of when a wallet makes someone one of us", async () => {
    const [wallet, second] = [newWallet(), newWallet()];
    const browser = await signedIn(wallet);
    browser.env.VALHALLA_GUESTS = `ours:${second.address}`;
    await browser.linkWallet(second);
    expect(browser.hall.binding.cover.mock.calls).toEqual([[(await browser.me())?.id]]);
  });
});

describe("what tells an app whose turn it is", () => {
  const seat = (browser: Browser) => browser.cookies.get("gaia_seat");

  it("changes with everyone who signs in, and goes when they leave", async () => {
    const wallet = newWallet();
    const browser = await signedIn(wallet);
    const first = seat(browser);
    expect(first).toMatch(/^[0-9a-f]{16}$/);
    await browser.me();
    expect(seat(browser)).toBe(first);
    await browser.signIn(newWallet());
    expect(seat(browser)).toMatch(/^[0-9a-f]{16}$/);
    expect(seat(browser)).not.toBe(first);
    await browser.fetch("POST", "/auth/sign-out");
    expect(seat(browser)).toBeUndefined();
    await browser.signIn(wallet);
    await browser.fetch("POST", "/auth/sign-out-everywhere");
    expect(seat(browser)).toBeUndefined();
  });

  it("changes when someone is covered from now on", async () => {
    const [wallet, second] = [newWallet(), newWallet()];
    const browser = await signedIn(wallet);
    const before = seat(browser);
    browser.env.OPERATOR_WALLETS = second.address;
    await browser.linkWallet(second);
    expect(seat(browser)).toBe(`${before}-covered`);
    // Whoever signs in there later is covered too.
    await browser.signIn(newWallet());
    expect(seat(browser)).toMatch(/^[0-9a-f]{16}-covered$/);
  });

  it("is what the hall calls this sign-in too", async () => {
    const wallet = newWallet();
    const browser = await signedIn(wallet);
    const fromTheHall = async () => {
      await browser.fetch("GET", "/valhalla/photos/abc");
      const { session, covered } = browser.hall.lastCaller();
      return markOf(session, covered);
    };
    expect(await fromTheHall()).toBe(seat(browser));
    browser.env.OPERATOR_WALLETS = wallet.address;
    await browser.me();
    expect(seat(browser)).toMatch(/-covered$/);
    expect(await fromTheHall()).toBe(seat(browser));
  });

  it("can be read by every app of ours, and by no other", async () => {
    const browser = await signedIn();
    const cookieAt = async (address: string) =>
      (await browser.fetch("GET", `${address}/me`)).headers
        .getSetCookie()
        .find((cookie) => cookie.startsWith("gaia_seat="));
    const cookie = await cookieAt("https://api.gaia.cc");
    for (const part of ["Domain=gaia.cc", "Path=/", "Secure", "SameSite=Strict", "Max-Age=2592000"])
      expect(cookie).toContain(part);
    expect(cookie).not.toContain("HttpOnly");
    expect(await cookieAt("https://gaia-api.gaiaprotocol.workers.dev")).toContain(
      "Domain=gaiaprotocol.workers.dev;",
    );
    for (const address of [
      "http://localhost:8787",
      "https://notgaia.cc",
      "https://gaia-api.someone.workers.dev",
    ])
      expect(await cookieAt(address)).not.toContain("Domain");
  });
});

describe("photos", () => {
  it("go by the hall, with who asks for them", async () => {
    const browser = await signedIn(newWallet());
    const response = await browser.fetch("GET", "/valhalla/photos/abc");
    expect(await response.text()).toBe("from the hall");
    expect(response.headers.get("access-control-allow-origin")).toBe(browser.origin);
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const { id: account } = (await browser.me()) ?? {};
    const session = expect.any(String) as string;
    expect(browser.hall.lastCaller()).toEqual({ account, session, covered: false });
    await browser.fetch("POST", "/valhalla/photos", { made: "up" });
    expect(await browser.hall.requests.at(-1)?.json()).toEqual({ made: "up" });
    expect((await new Browser().fetch("GET", "/valhalla/photos/abc")).status).toBe(401);
  });
});

describe("signing out", () => {
  it("closes Valhalla on this device, or on all", async () => {
    const wallet = newWallet();
    await give(wallet, 401);
    const browser = await signedIn(wallet);
    const { account, session } = await enter(browser);
    const { signOut } = browser.hall.binding;
    await browser.fetch("POST", "/auth/sign-out");
    expect(signOut.mock.lastCall).toEqual([account, session]);
    await browser.signIn(wallet);
    expect((await enter(browser)).session).not.toBe(session);
    await browser.fetch("POST", "/auth/sign-out-everywhere");
    expect(signOut.mock.lastCall).toEqual([account, undefined]);
  });

  it("happens when someone else signs in, too", async () => {
    const wallet = newWallet();
    await give(wallet, 411);
    const browser = await signedIn(wallet);
    const { account, session } = await enter(browser);
    await browser.signIn(newWallet());
    expect(browser.hall.binding.signOut.mock.lastCall).toEqual([account, session]);
  });

  it("works while the hall does not", async () => {
    const browser = await signedIn();
    browser.hall.binding.signOut.mockRejectedValue(new Error("down"));
    expect((await browser.fetch("POST", "/auth/sign-out")).status).toBe(204);
    expect(await browser.me()).toBeNull();
  });
});

describe("a sign-in", () => {
  it("is renewed only where its cookie can be, or it would end before anyone notices", async () => {
    const wallet = newWallet();
    await give(wallet, 421);
    const browser = await signedIn(wallet);
    const user = (await browser.me())?.id;
    const soon = Date.now() + 10 * 24 * 60 * 60_000;
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?")
      .bind(soon, user)
      .run();
    const ends = async () =>
      (
        await env.DB.prepare("SELECT expires_at AS at FROM sessions WHERE user_id = ?")
          .bind(user)
          .first<{ at: number }>()
      )?.at;
    await enter(browser);
    await browser.fetch("GET", "/valhalla/photos/abc");
    expect(await ends()).toBe(soon);
    const cookies = (await browser.fetch("GET", "/me")).headers.getSetCookie().join();
    expect(cookies).toContain("__Host-gaia_session=");
    expect(await ends()).toBeGreaterThan(soon);
  });
});

describe("taking everything back", () => {
  it("is for everyone who signs in, also without a god", async () => {
    const browser = await signedIn(newWallet(), fakeChain());
    expect(await refusal(browser)).toBe("noGod");
    const response = await browser.fetch("DELETE", "/valhalla/me");
    expect(response.status).toBe(204);
    const account = (await browser.me())?.id;
    expect(browser.hall.binding.erase.mock.calls).toEqual([[account]]);
  });

  it("is only for them, and only from our apps", async () => {
    const stranger = new Browser();
    expect((await stranger.fetch("DELETE", "/valhalla/me")).status).toBe(401);
    const browser = await signedIn(newWallet());
    const headers = { origin: "https://elsewhere.example" };
    expect((await browser.fetch("DELETE", "/valhalla/me", undefined, headers)).status).toBe(403);
    for (const { hall } of [stranger, browser]) expect(hall.binding.erase).not.toHaveBeenCalled();
  });

  it("says so when it did not work", async () => {
    const browser = await signedIn(newWallet());
    browser.hall.binding.erase.mockRejectedValue(new Error("down"));
    expect((await browser.fetch("DELETE", "/valhalla/me")).status).toBe(503);
  });
});

describe("the roster", () => {
  it("has every account with a god once", async () => {
    const [wallet, second] = [newWallet(), newWallet()];
    await give(wallet, 501);
    await give(second, 502, 503);
    const browser = await signedIn(wallet);
    await browser.linkWallet(second);
    const withGods = (await browser.me())?.id;
    const without = (await (await signedIn()).me())?.id;
    const before = Date.now();
    const { holders, madeAt } = await roster();
    expect(holders.filter((id) => id === withGods)).toHaveLength(1);
    expect(holders).not.toContain(without);
    expect(madeAt).toBeGreaterThanOrEqual(before);
  });

  it("has the guests who borrow a god, for as long as they do", async () => {
    const [guest, both] = [newWallet(), newWallet()];
    await give(both, 603);
    const ids = await Promise.all(
      [guest, both].map(async (wallet) => (await (await signedIn(wallet)).me())?.id),
    );
    const { binding } = fakeHall();
    const holders = async (guests: string) => {
      await keepSeats({
        ...env,
        VALHALLA_GUESTS: guests,
        VALHALLA: binding as never,
        PERSONAS: fakeStage() as never,
      });
      return binding.compare.mock.lastCall?.[0].holders.filter((id) => ids.includes(id)).sort();
    };
    expect(await holders(`${guest.address}=1, ${both.address}=2`)).toEqual([...ids].sort());
    expect(await holders(`${guest.address}, ${both.address}`)).toEqual([ids[1]]);
  });

  it("has the sign-ins that are left", async () => {
    const wallet = newWallet();
    await give(wallet, 511);
    const [phone, laptop] = [await signedIn(wallet), await signedIn(wallet)];
    const [here, there] = [await enter(phone), await enter(laptop)];
    const names = async () => (await roster()).sessions;
    expect(await names()).toEqual(expect.arrayContaining([here.session, there.session]));
    await phone.fetch("POST", "/auth/sign-out");
    expect(await names()).not.toContain(here.session);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 31 * 24 * 60 * 60_000);
    expect(await names()).not.toContain(there.session);
  });

  it("has the accounts of those who run Gaia", async () => {
    const browser = await signedIn(operator);
    const account = (await browser.me())?.id;
    expect((await roster()).operators).toEqual([account]);
    expect((await roster("")).operators).toEqual([]);
    const guest = newWallet();
    const theirs = (await (await signedIn(guest)).me())?.id ?? "";
    const { operators, rehearsal } = await roster(operator.address, `ours:${guest.address}`);
    expect(operators.sort()).toEqual([account, theirs].sort());
    expect(rehearsal).toBe(true);
    const { operators: alone, rehearsal: isOver } = await roster(operator.address, guest.address);
    expect(alone).toEqual([account]);
    expect(isOver).toBe(false);
  });

  async function roster(operators: string = operator.address, guests = "everyone") {
    const { binding } = fakeHall();
    await keepSeats({
      ...env,
      OPERATOR_WALLETS: operators,
      VALHALLA_GUESTS: guests,
      VALHALLA: binding as never,
      PERSONAS: fakeStage() as never,
    });
    const [found] = binding.compare.mock.lastCall ?? [];
    if (!found) throw new Error("There was no roster");
    return found;
  }
});
