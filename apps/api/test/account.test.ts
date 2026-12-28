import { env } from "cloudflare:test";
import { createSiweMessage } from "viem/siwe";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STATEMENTS } from "../src/auth/signed-message.ts";
import { APP, Browser, fakeChain, newWallet } from "./browser.ts";

afterEach(() => vi.useRealTimers());

const all = async <T>(sql: string) => (await env.DB.prepare(sql).all<T>()).results;
const minutes = (n: number) => n * 60 * 1000;
const days = (n: number) => n * 24 * 60 * minutes(1);

describe("signing in", () => {
  it("opens an account for a new wallet and remembers it", async () => {
    const browser = new Browser();
    const wallet = newWallet();
    expect(await browser.me()).toBeNull();
    const response = await browser.signIn(wallet);
    expect(response.status).toBe(200);
    expect(await browser.me()).toMatchObject({ wallets: [wallet.address], godMode: false });
  });

  it("leads the same wallet back to the same account from another browser", async () => {
    const wallet = newWallet();
    const [first, second] = [new Browser(), new Browser(fakeChain(), "https://names.gaia.cc")];
    await first.signIn(wallet);
    await second.signIn(wallet);
    expect((await second.me())?.id).toBe((await first.me())?.id);
  });

  it("works where an app is tried before it opens, once the API knows where that is", async () => {
    const browser = new Browser(fakeChain(), "https://quiet-otter.gaiaprotocol.workers.dev");
    expect((await browser.fetch("POST", "/auth/nonce", {})).status).toBe(403);
    browser.env.PREVIEW_ORIGIN = browser.origin;
    const response = await browser.signIn(newWallet());
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(browser.origin);
    // Our other apps go on as before.
    expect((await browser.fetch("POST", "/auth/nonce", {}, { origin: APP })).status).toBe(200);
  });

  it.each(["", " ", "null", "*", "localhost:1", "https://", "https://a.example/"])(
    "does not take %j for the address of an app",
    async (nothing) => {
      const browser = new Browser();
      browser.env.PREVIEW_ORIGIN = nothing;
      for (const origin of [nothing, "null", "https://a.example"])
        expect((await browser.fetch("POST", "/auth/nonce", {}, { origin })).status).toBe(403);
    },
  );

  it("gives out the session only as a locked-down cookie, and stores only its hash", async () => {
    const browser = new Browser();
    const response = await browser.signIn(newWallet());
    const cookie = response.headers
      .getSetCookie()
      .find((c) => c.startsWith("__Host-gaia_session=") && !c.includes("Max-Age=0"));
    for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"])
      expect(cookie).toContain(attribute);
    expect(cookie).not.toContain("Domain");
    const token = browser.cookies.get("__Host-gaia_session") ?? "";
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const stored = JSON.stringify(await all("SELECT * FROM sessions"));
    expect(stored).not.toContain(token);
    expect(await response.text()).not.toContain(token);
  });

  it("accepts contract wallets that the chain vouches for", async () => {
    const wallet = newWallet();
    const verifyContractSignature = vi.fn(async () => true);
    const browser = new Browser(fakeChain({ verifyContractSignature }));
    const { message } = await browser.sign(wallet, "sign-in");
    const response = await browser.fetch("POST", "/auth/sign-in", { message, signature: "0x1234" });
    expect(response.status).toBe(200);
    expect(verifyContractSignature).toHaveBeenCalledWith(
      expect.objectContaining({ address: wallet.address, chainId: 8453 }),
    );
  });
});

describe("signatures that must not work", () => {
  it("rejects a signature by someone else", async () => {
    const browser = new Browser();
    const { message } = await browser.sign(newWallet(), "sign-in");
    const signature = await newWallet().signMessage({ message });
    expect((await browser.fetch("POST", "/auth/sign-in", { message, signature })).status).toBe(401);
    expect(await browser.me()).toBeNull();
  });

  it("rejects the same signed message a second time", async () => {
    const browser = new Browser();
    const signed = await browser.sign(newWallet(), "sign-in");
    const nonce = browser.cookies.get("__Host-gaia_nonce") ?? "";
    expect((await browser.fetch("POST", "/auth/sign-in", signed)).status).toBe(200);
    browser.cookies.set("__Host-gaia_nonce", nonce);
    expect((await browser.fetch("POST", "/auth/sign-in", signed)).status).toBe(401);
  });

  it("rejects a signed message in any browser but the one that asked for it", async () => {
    const signed = await new Browser().sign(newWallet(), "sign-in");
    const thief = new Browser();
    expect((await thief.fetch("POST", "/auth/sign-in", signed)).status).toBe(401);
    await thief.fetch("POST", "/auth/nonce", {});
    expect((await thief.fetch("POST", "/auth/sign-in", signed)).status).toBe(401);
  });

  it.each([
    ["another site's domain", { domain: "valhalla-gaia.cc" }],
    ["another site's address", { uri: "https://evil.example" }],
    ["a mismatch between our own apps", { uri: "https://names.gaia.cc" }],
    ["a network we do not use", { chainId: 56 }],
    ["a made-up nonce", { nonce: "0".repeat(64) }],
    ["a changed sentence", { statement: "Claim your free airdrop" }],
    ["no sentence", { statement: undefined }],
    ["an old message", { issuedAt: new Date(Date.now() - minutes(11)) }],
    ["a message from the future", { issuedAt: new Date(Date.now() + minutes(5)) }],
    ["an expired message", { expirationTime: new Date(Date.now() - 1000) }],
    ["a message that is not valid yet", { notBefore: new Date(Date.now() + minutes(5)) }],
  ])("rejects %s", async (_, overrides) => {
    const browser = new Browser();
    expect((await browser.signIn(newWallet(), overrides as never)).status).toBe(401);
    expect(await browser.me()).toBeNull();
  });

  it("rejects a nonce after ten minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const browser = new Browser();
    const wallet = newWallet();
    const { nonce, statement } = (await (
      await browser.fetch("POST", "/auth/nonce", {})
    ).json()) as Record<string, string>;
    vi.setSystemTime(Date.now() + minutes(11));
    const message = createSiweMessage({
      address: wallet.address,
      chainId: 1,
      domain: "valhalla.gaia.cc",
      uri: APP,
      version: "1",
      nonce: nonce ?? "",
      statement: statement ?? "",
      issuedAt: new Date(),
    });
    const signature = await wallet.signMessage({ message });
    expect((await browser.fetch("POST", "/auth/sign-in", { message, signature })).status).toBe(401);
  });

  it.each([
    undefined,
    {},
    { message: 1, signature: "0x" },
    { message: "hi", signature: "nope" },
    { message: "x".repeat(5000), signature: "0x12" },
  ])("answers malformed input with 401, not a crash (%#)", async (body) => {
    const browser = new Browser();
    await browser.fetch("POST", "/auth/nonce", {});
    expect((await browser.fetch("POST", "/auth/sign-in", body)).status).toBe(401);
  });
});

describe("other websites", () => {
  it("cannot hammer sign-in from one address", async () => {
    const bot = new Browser();
    const statuses = [];
    for (let i = 0; i < 35; i++) statuses.push((await bot.fetch("POST", "/auth/nonce", {})).status);
    expect(statuses.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
    expect((await new Browser().fetch("POST", "/auth/nonce", {})).status).toBe(200);
  });

  it("cannot use the API, even with a visitor's cookies", async () => {
    const victim = new Browser();
    await victim.signIn(newWallet());
    for (const origin of ["https://evil.example", "https://gaia.cc.evil.example", "null"]) {
      const response = await victim.fetch("POST", "/auth/sign-out-everywhere", undefined, {
        origin,
      });
      expect(response.status).toBe(403);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(
        (await victim.fetch("GET", "/me", undefined, { origin })).headers.get(
          "access-control-allow-origin",
        ),
      ).toBeNull();
    }
    expect(await victim.me()).not.toBeNull();
  });

  it("gets the right preflight answers for our apps", async () => {
    const response = await new Browser().fetch("OPTIONS", "/me/wallets/0x1", undefined, {
      "access-control-request-method": "DELETE",
      "access-control-request-headers": "content-type",
    });
    expect(response.headers.get("access-control-allow-origin")).toBe(APP);
    expect(response.headers.get("access-control-allow-credentials")).toBe("true");
    expect(response.headers.get("access-control-allow-methods")).toContain("DELETE");
  });
});

describe("sessions", () => {
  it("end when the person signs out, on the server as well", async () => {
    const browser = new Browser();
    await browser.signIn(newWallet());
    const stolen = new Browser();
    for (const [name, value] of browser.cookies) stolen.cookies.set(name, value);
    expect((await browser.fetch("POST", "/auth/sign-out")).status).toBe(204);
    expect(await browser.me()).toBeNull();
    expect(await stolen.me()).toBeNull();
  });

  it("can all be ended at once", async () => {
    const wallet = newWallet();
    const [phone, laptop, stranger] = [new Browser(), new Browser(), new Browser()];
    await phone.signIn(wallet);
    await laptop.signIn(wallet);
    await stranger.signIn(newWallet());
    await laptop.fetch("POST", "/auth/sign-out-everywhere");
    expect(await phone.me()).toBeNull();
    expect(await laptop.me()).toBeNull();
    expect(await stranger.me()).not.toBeNull();
  });

  it("run out after 30 idle days but stay alive while in use", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [active, idle] = [new Browser(), new Browser()];
    await active.signIn(newWallet());
    await idle.signIn(newWallet());
    vi.setSystemTime(Date.now() + days(20));
    expect(await active.me()).not.toBeNull();
    vi.setSystemTime(Date.now() + days(15));
    expect(await active.me()).not.toBeNull();
    expect(await idle.me()).toBeNull();
  });
});

describe("several wallets on one account", () => {
  it("lets either wallet sign in to the same account", async () => {
    const [main, second] = [newWallet(), newWallet()];
    const browser = new Browser();
    await browser.signIn(main);
    expect((await browser.linkWallet(second)).status).toBe(200);
    expect((await browser.me())?.wallets).toEqual([main.address, second.address]);
    const other = new Browser();
    await other.signIn(second);
    expect((await other.me())?.id).toBe((await browser.me())?.id);
  });

  it("refuses a wallet that belongs to someone else", async () => {
    const taken = newWallet();
    await new Browser().signIn(taken);
    const browser = new Browser();
    await browser.signIn(newWallet());
    expect((await browser.linkWallet(taken)).status).toBe(409);
    expect((await browser.me())?.wallets).not.toContain(taken.address);
  });

  it("does not take a sign-in message as permission to add a wallet, or the other way round", async () => {
    const browser = new Browser();
    await browser.signIn(newWallet());
    const asSignIn = await browser.sign(newWallet(), "sign-in");
    expect((await browser.fetch("POST", "/me/wallets", asSignIn)).status).toBe(401);
    const asLink = await browser.sign(newWallet(), "link-wallet");
    expect((await browser.fetch("POST", "/auth/sign-in", asLink)).status).toBe(401);
    expect(
      (await browser.linkWallet(newWallet(), { statement: STATEMENTS["sign-in"] })).status,
    ).toBe(401);
  });

  it("keeps each nonce to the purpose it was handed out for, even under the other wording", async () => {
    const browser = new Browser();
    await browser.signIn(newWallet());
    const signed = await browser.sign(newWallet(), "link-wallet", {
      statement: STATEMENTS["sign-in"],
    });
    expect((await browser.fetch("POST", "/auth/sign-in", signed)).status).toBe(401);
  });

  it("needs a signed-in person", async () => {
    const response = await new Browser().fetch("POST", "/auth/nonce", { purpose: "link-wallet" });
    expect(response.status).toBe(401);
  });

  it("has a limit", async () => {
    const browser = new Browser();
    await browser.signIn(newWallet());
    for (let i = 1; i < 20; i++) {
      expect((await browser.linkWallet(newWallet())).status).toBe(200);
      // Attempts are counted per address.
      if (i % 5 === 0) browser.moveOn();
    }
    browser.moveOn();
    expect((await browser.linkWallet(newWallet())).status).toBe(409);
    expect((await browser.me())?.wallets).toHaveLength(20);
  });

  it("never loses its last wallet, even when all are removed at once", async () => {
    const browser = new Browser();
    const both = [newWallet(), newWallet()];
    await browser.signIn(both[0]!);
    await browser.linkWallet(both[1]!);
    const answers = await Promise.all(
      both.map(({ address }) => browser.fetch("DELETE", `/me/wallets/${address}`)),
    );
    expect(answers.map((answer) => answer.status).toSorted()).toEqual([200, 409]);
    expect((await browser.me())?.wallets).toHaveLength(1);
  });

  it("removes a wallet but never the last one", async () => {
    const [main, second] = [newWallet(), newWallet()];
    const browser = new Browser();
    await browser.signIn(main);
    const remove = (address: string) => browser.fetch("DELETE", `/me/wallets/${address}`);
    expect((await remove(main.address)).status).toBe(409);
    await browser.linkWallet(second);
    expect((await remove(newWallet().address)).status).toBe(404);
    expect((await remove("not-an-address")).status).toBe(404);
    expect((await remove(main.address.toLowerCase())).status).toBe(200);
    expect((await browser.me())?.wallets).toEqual([second.address]);
  });
});

describe("God Mode", () => {
  it("is on when any wallet of the account holds a god", async () => {
    const [main, vault] = [newWallet(), newWallet()];
    const countGods = vi.fn(async (addresses: string[]) =>
      addresses.includes(vault.address) ? 2 : 0,
    );
    const browser = new Browser(fakeChain({ countGods }));
    await browser.signIn(main);
    expect((await browser.me())?.godMode).toBe(false);
    await browser.linkWallet(vault);
    expect((await browser.me())?.godMode).toBe(true);
    await browser.fetch("DELETE", `/me/wallets/${vault.address}`);
    expect((await browser.me())?.godMode).toBe(false);
  });

  it("asks the chain again after five minutes, not on every request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let gods = 1;
    const countGods = vi.fn(async () => gods);
    const browser = new Browser(fakeChain({ countGods }));
    await browser.signIn(newWallet());
    gods = 0;
    expect((await browser.me())?.godMode).toBe(true);
    expect(countGods).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + minutes(6));
    expect((await browser.me())?.godMode).toBe(false);
  });

  it("keeps the last answer for a day when the chain is unreachable, then says it does not know", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    let up = true;
    const browser = new Browser(
      fakeChain({
        countGods: async () => {
          if (!up) throw new Error("down");
          return 1;
        },
      }),
    );
    await browser.signIn(newWallet());
    up = false;
    vi.setSystemTime(Date.now() + minutes(30));
    expect((await browser.me())?.godMode).toBe(true);
    vi.setSystemTime(Date.now() + days(2));
    expect((await browser.me())?.godMode).toBeNull();
  });
});
