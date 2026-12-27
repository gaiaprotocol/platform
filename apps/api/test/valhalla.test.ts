import { env } from "cloudflare:test";
import { CLOSED } from "@gaiaprotocol/valhalla";
import type { Visitor } from "@gaiaprotocol/valhalla/visitor";
import { drizzle } from "drizzle-orm/d1";
import type { LocalAccount } from "viem";
import { expect, describe, it } from "vitest";
import { gods, names } from "../src/db/schema.ts";
import { keepSeats } from "../src/valhalla/door.ts";
import { Browser, fakeChain, fakeHall, newWallet, operator } from "./browser.ts";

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

/** Why the door stayed shut. */
async function refusal(browser: Browser): Promise<string | undefined> {
  const { status, webSocket } = await knock(browser);
  expect(status).toBe(101);
  expect(browser.hall.requests).toEqual([]);
  const code = await new Promise<number>((resolve) => {
    webSocket?.addEventListener("close", (event) => resolve(event.code));
    webSocket?.accept();
  });
  return Object.entries(CLOSED).find(([, value]) => value === code)?.[0];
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
    expect([...other.cookies.keys()]).toEqual(["__Host-gaia_session"]);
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

describe("the list of seats", () => {
  it("has every account with a god once", async () => {
    const [wallet, second] = [newWallet(), newWallet()];
    await give(wallet, 501);
    await give(second, 502, 503);
    const browser = await signedIn(wallet);
    await browser.linkWallet(second);
    const withGods = (await browser.me())?.id;
    const without = (await (await signedIn()).me())?.id;
    const { binding } = fakeHall();
    const before = Date.now();
    await keepSeats({ ...env, VALHALLA: binding as never });
    const [accounts, madeAt] = binding.keepOnly.mock.lastCall as unknown as [string[], number];
    expect(accounts.filter((id) => id === withGods)).toHaveLength(1);
    expect(accounts).not.toContain(without);
    expect(madeAt).toBeGreaterThanOrEqual(before);
  });
});
