import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import { isAddress, isHex } from "viem";
import { consumeNonce, issueNonce } from "../auth/nonce.ts";
import { currentUserId, endAllSessions, endSession, startSession } from "../auth/session.ts";
import { type Purpose, STATEMENTS, verifySignedMessage } from "../auth/signed-message.ts";
import type { ChainReader } from "../chain.ts";
import type { Env } from "../env.ts";
import { forgetCached } from "../cache.ts";
import type { ImageMaker } from "../gods/images.ts";
import { myGods, refreshOpenSea, saveLook } from "../gods/looks.ts";
import { godRecord } from "../gods/routes.ts";
import { addWallet, findOrCreateUser, getAccount, removeWallet } from "./accounts.ts";

type AppContext = Context<{ Bindings: Env }>;

const appOrigins = (env: Env) => env.APP_ORIGINS.split(",").map((origin) => origin.trim());

/** Only our own apps may change anything. Browsers always send Origin with these requests. */
const fromOurApps = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const origin = c.req.header("origin");
  if (c.req.method !== "GET" && (!origin || !appOrigins(c.env).includes(origin))) {
    return c.json({ error: "This site may not use Gaia accounts" }, 403);
  }
  await next();
});

const limitAttempts = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const { success } = await c.env.AUTH_LIMIT.limit({
    key: c.req.header("cf-connecting-ip") ?? "unknown",
  });
  if (!success) return c.json({ error: "Too many attempts. Try again in a minute." }, 429);
  await next();
});

/** Runs work after the answer has gone out, or right away where there is no request context. */
const later = async (c: AppContext, work: Promise<unknown>) => {
  try {
    c.executionCtx.waitUntil(work);
  } catch {
    await work;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const db = (c: AppContext) => drizzle(c.env.DB);
const signInFirst = (c: AppContext) => c.json({ error: "Sign in first" }, 401);

/** Sign-in, sign-out and the signed-in person's own account. See apps/api/README.md. */
export function accountRoutes(chain: ChainReader, imagesFor: (env: Env) => ImageMaker) {
  /** The wallet that signed the request, or undefined when the signature does not hold up. */
  const signer = async (c: AppContext, purpose: Purpose, userId?: string) => {
    const body: unknown = await c.req.json().catch(() => undefined);
    const nonce = await consumeNonce(c, db(c), purpose);
    if (!nonce || (userId && nonce.userId !== userId)) return;
    if (typeof body !== "object" || body === null || !("message" in body) || !("signature" in body))
      return;
    const { message, signature } = body;
    if (
      typeof message !== "string" ||
      message.length > 4000 ||
      !isHex(signature) ||
      signature.length > 20_000
    )
      return;
    return verifySignedMessage({
      message,
      signature,
      purpose,
      nonce: nonce.nonce,
      origins: appOrigins(c.env),
      chain,
      now: new Date(),
    });
  };

  const rejected = (c: AppContext) =>
    c.json(
      { error: "The signature could not be verified. Ask for a new message and sign it again." },
      401,
    );

  const guards = [
    cors({
      origin: (origin, c: AppContext) => (appOrigins(c.env).includes(origin) ? origin : null),
      allowMethods: ["GET", "POST", "PUT", "DELETE"],
      allowHeaders: ["content-type"],
      credentials: true,
      maxAge: 600,
    }),
    fromOurApps,
    createMiddleware<{ Bindings: Env }>(async (c, next) => {
      await next();
      c.header("Cache-Control", "no-store");
    }),
  ] as const;

  return new Hono<{ Bindings: Env }>()
    .use("/auth/*", ...guards)
    .use("/me/*", ...guards)
    .post("/auth/nonce", limitAttempts, async (c) => {
      const body: unknown = await c.req.json().catch(() => ({}));
      const linking =
        typeof body === "object" &&
        body !== null &&
        "purpose" in body &&
        body.purpose === "link-wallet";
      const purpose: Purpose = linking ? "link-wallet" : "sign-in";
      const userId = linking ? await currentUserId(c, db(c)) : undefined;
      if (linking && !userId) return signInFirst(c);
      const { nonce, expiresAt } = await issueNonce(c, db(c), purpose, userId);
      return c.json({ nonce, statement: STATEMENTS[purpose], expiresAt: expiresAt.toISOString() });
    })
    .post("/auth/sign-in", limitAttempts, async (c) => {
      const address = await signer(c, "sign-in");
      if (!address) return rejected(c);
      const userId = await findOrCreateUser(db(c), address);
      await endSession(c, db(c));
      await startSession(c, db(c), userId);
      return c.json(await getAccount(db(c), chain, userId));
    })
    .post("/auth/sign-out", async (c) => {
      await endSession(c, db(c));
      return c.body(null, 204);
    })
    .post("/auth/sign-out-everywhere", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      await endAllSessions(c, db(c), userId);
      return c.body(null, 204);
    })
    .get("/me", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      return c.json(await getAccount(db(c), chain, userId));
    })
    .post("/me/wallets", limitAttempts, async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const address = await signer(c, "link-wallet", userId);
      if (!address) return rejected(c);
      if (!(await addWallet(db(c), userId, address))) {
        return c.json({ error: "This wallet already belongs to another account" }, 409);
      }
      return c.json(await getAccount(db(c), chain, userId));
    })
    .delete("/me/wallets/:address", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const address = c.req.param("address");
      const result = isAddress(address, { strict: false })
        ? await removeWallet(db(c), userId, address)
        : "not-found";
      if (result === "not-found")
        return c.json({ error: "This wallet is not on your account" }, 404);
      if (result === "last-wallet")
        return c.json({ error: "Add another wallet before removing this one" }, 409);
      return c.json(await getAccount(db(c), chain, userId));
    })
    .get("/me/gods", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      return c.json({ gods: (await myGods(db(c), userId)).map(godRecord) });
    })
    .put("/me/gods/:id{[0-9]{1,4}}", async (c) => {
      const userId = await currentUserId(c, db(c));
      if (!userId) return signInFirst(c);
      const { success } = await c.env.SAVE_LIMIT.limit({ key: userId });
      if (!success) return c.json({ error: "Too many changes. Try again in a minute." }, 429);
      const body: unknown = await c.req.json().catch(() => undefined);
      if (!isRecord(body) || !isRecord(body.parts)) {
        return c.json({ error: "Send the parts to wear as { parts: { category: part } }" }, 400);
      }
      const tokenId = Number(c.req.param("id"));
      const result = await saveLook({
        db: db(c),
        bucket: c.env.GOD_IMAGES,
        chain,
        images: imagesFor(c.env),
        userId,
        tokenId,
        requested: body.parts,
      });
      switch (result.kind) {
        case "not-found":
          return c.json({ error: "Not found" }, 404);
        case "not-yours":
          return c.json({ error: "This god is not in your wallets" }, 403);
        case "chain-down":
          return c.json({ error: "Could not reach Ethereum to check the holder. Try again." }, 503);
        case "invalid":
          return c.json({ error: result.error }, 400);
        case "limited":
          return c.json({ error: result.error }, 429);
        case "images-down":
          return c.json({ error: "Could not make the new image. Try again later." }, 503);
      }
      if (result.changed) {
        await later(c, forgetCached("/gods", "/gods/traits"));
        const apiKey = c.env.OPENSEA_API_KEY;
        if (apiKey) await later(c, refreshOpenSea(apiKey, tokenId));
      }
      return c.json(godRecord(result.god));
    });
}
