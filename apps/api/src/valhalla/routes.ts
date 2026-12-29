import { CLOSED } from "@gaiaprotocol/valhalla";
import { type Caller, type Visitor, withCaller } from "@gaiaprotocol/valhalla/visitor";
import { Hono } from "hono";
import { getAccount } from "../account/accounts.ts";
import { sessionOf } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import type { Env } from "../env.ts";
import { type AppContext, db, forOurApps, isFromOurApps, signInFirst } from "../http.ts";
import { walletsOf } from "../names/store.ts";
import { isCoveredBrowser, isOperator, isOurs, operatorWallets } from "../ours.ts";
import { borrowedFace, faceOf, namesFor } from "./door.ts";
import { isInvited, isRehearsal } from "./guests.ts";

/** Browsers do not tell an app why a socket was refused, but they do tell why one was closed. */
function hangUp(why: keyof typeof CLOSED): Response {
  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  ours.close(CLOSED[why]);
  return new Response(null, { status: 101, webSocket: theirs });
}

/**
 * Hands a request on to the hall, with who it is from and without their cookie. Answers nothing
 * when the hall is not there.
 */
async function passOn(c: AppContext, caller: Caller | Visitor): Promise<Response | undefined> {
  const headers = withCaller(new Headers(c.req.raw.headers), caller);
  headers.delete("cookie");
  try {
    return await c.env.VALHALLA?.fetch(new Request(c.req.raw, { headers }));
  } catch (error) {
    logFailure(error);
  }
}

/** Its name alone. What an error says could quote what people wrote. */
const logFailure = (error: unknown) =>
  console.error(`Valhalla: ${error instanceof Error ? error.name : "failed"}`);

/** Without the list of operators, their own accounts would get what others write. */
const isOpen = (env: Env) => Boolean(env.VALHALLA && operatorWallets(env));

const closed = (c: AppContext) => c.json({ error: "Valhalla is closed at the moment" }, 503);

/**
 * The door of Valhalla. This API knows who someone is and what they hold, and the hall in
 * apps/valhalla believes what it is told here. Nobody can reach it in another way.
 */
export function valhallaRoutes(chain: ChainReader) {
  const visitorFrom = async (c: AppContext): Promise<Visitor | keyof typeof CLOSED> => {
    if (!isOpen(c.env)) return "notNow";
    const session = await sessionOf(c, db(c));
    if (!session) return "signedOut";
    const { wallets, godMode } = await getAccount(db(c), chain, session.userId);
    if (godMode === null || !isInvited(c.env, wallets)) return "notNow";
    const face =
      (godMode ? await faceOf(db(c), session.userId) : undefined) ??
      (await borrowedFace(c.env, wallets));
    if (!face) return godMode ? "godOnItsWay" : "noGod";
    return {
      account: session.userId,
      session: session.name,
      covered: isOurs(c.env, wallets) || isCoveredBrowser(c),
      rehearsal: isRehearsal(c.env),
      wallets: await namesFor(wallets),
      official: isOperator(c.env, wallets),
      ...face,
    };
  };

  const callerFrom = async (c: AppContext): Promise<Caller | undefined> => {
    const session = await sessionOf(c, db(c));
    if (!session) return;
    const covered = isCoveredBrowser(c) || isOurs(c.env, await walletsOf(db(c), session.userId));
    return { account: session.userId, session: session.name, covered };
  };

  /** The hall itself knows whether someone has a seat. */
  const photos = async (c: AppContext) => {
    if (!isOpen(c.env)) return closed(c);
    const caller = await callerFrom(c);
    if (!caller) return signInFirst(c);
    return (await passOn(c, caller)) ?? closed(c);
  };

  return (
    new Hono<{ Bindings: Env }>()
      .get("/valhalla/socket", async (c) => {
        if (c.req.header("upgrade")?.toLowerCase() !== "websocket")
          return c.json({ error: "Connect with a WebSocket" }, 426);
        // Other sites can open sockets too, and nothing but this stops them from reading along.
        if (!isFromOurApps(c)) return c.json({ error: "This site may not use Gaia accounts" }, 403);
        const visitor = await visitorFrom(c);
        if (typeof visitor === "string") return hangUp(visitor);
        const seat = await passOn(c, visitor);
        if (!seat) return hangUp("notNow");
        // While the chain took its time, they may have signed out, or become one of Gaia's
        // accounts. The hall heard of that before they came in, so it did not help.
        const now = await callerFrom(c);
        if (now?.covered === visitor.covered) return seat;
        seat.webSocket?.accept();
        seat.webSocket?.close(1000);
        return hangUp(now ? "startAgain" : "signedOut");
      })
      .use("/valhalla/me", ...forOurApps)
      // Whoever has sold their god cannot come in any more, but what they wrote is still theirs.
      .delete("/valhalla/me", async (c) => {
        if (!c.env.VALHALLA) return closed(c);
        const session = await sessionOf(c, db(c));
        if (!session) return signInFirst(c);
        try {
          await c.env.VALHALLA.erase(session.userId);
        } catch (error) {
          logFailure(error);
          return closed(c);
        }
        return c.body(null, 204);
      })
      .use("/valhalla/photos/*", ...forOurApps)
      .post("/valhalla/photos", photos)
      .get("/valhalla/photos/:id", photos)
  );
}
