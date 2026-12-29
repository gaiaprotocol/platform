import type { Start } from "@gaiaprotocol/personas";
import type { Actor, Viewer } from "@gaiaprotocol/personas/backstage";
import { eq, sql } from "drizzle-orm";
import { getCookie, setCookie } from "hono/cookie";
import { getAccount } from "../account/accounts.ts";
import { type Session, sessionOf } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import { gods, wallets } from "../db/schema.ts";
import { type AppContext, db } from "../http.ts";
import { isCoveredBrowser, isOperator, isOurs, operatorWallets } from "../ours.ts";
import { namesFor } from "../valhalla/door.ts";
import { facesOf } from "./faces.ts";
import { borrowersOf, isInvited, isRehearsal } from "./guests.ts";

/*
 * Nobody gets what others write by accident: a browser gets it only after someone lifted the mask
 * there, which takes a moment of holding a button. That is remembered for a month, so that nobody
 * comes across it on a link long after they forgot. Someone can also leave the mask on for good.
 */
const MASK = "gaia_mask";
const DAY = 24 * 60 * 60;
const LIFTED = "lifted";
/** Lifted while only the people who run Gaia could come in. Once others can, it is on again. */
const LIFTED_BEFORE = "lifted-before";
const LEFT_ON = "left-on";

function setMask(c: AppContext, value: string, days: number) {
  setCookie(c, MASK, value, {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge: days * DAY,
  });
}

/** Whoever asks for something, and what they may have. */
export interface Visit {
  session: Session | undefined;
  /** All of their wallets, in lowercase. */
  wallets: string[];
  viewer: Viewer;
  /** Whether they can come in at all. */
  open: boolean;
  mask: Start["mask"];
  liftable: boolean;
}

/** Whether Personas can open for anyone: without the list of operators, they would not be covered. */
export const isReady = (c: AppContext) => Boolean(c.env.PERSONAS && operatorWallets(c.env));

/** Finds out who asks, with one query for the sign-in and one for what they hold. */
export async function visitOf(c: AppContext, known?: Session): Promise<Visit> {
  const session = known ?? (await sessionOf(c, db(c)));
  const theirs = session ? await holdingsOf(c, session.userId) : { wallets: [], holdsGod: false };
  const inside =
    theirs.holdsGod || borrowersOf(c.env).some(({ wallet }) => theirs.wallets.includes(wallet));
  const rehearsal = isRehearsal(c.env);
  const covered = isCoveredBrowser(c) || isOurs(c.env, theirs.wallets);
  const cookie = getCookie(c, MASK, "host");
  const isLifted = cookie === LIFTED || (rehearsal && cookie === LIFTED_BEFORE);
  const isCovered = covered && !rehearsal;
  return {
    session,
    wallets: theirs.wallets,
    viewer: { account: session?.userId ?? null, covered, rehearsal, inside },
    open: isInvited(c.env, theirs.wallets, inside),
    mask: isCovered ? "covered" : isLifted ? "lifted" : "on",
    liftable: !isCovered && cookie !== LEFT_ON,
  };
}

/** Their wallets, and whether our copy of the holders has a god in one of them. */
async function holdingsOf(c: AppContext, userId: string) {
  const rows = await db(c)
    .select({
      address: wallets.address,
      holds: sql<number>`EXISTS (SELECT 1 FROM ${gods} WHERE ${gods.owner} = ${wallets.address})`,
    })
    .from(wallets)
    .where(eq(wallets.userId, userId));
  return {
    wallets: rows.map(({ address }) => address.toLowerCase()),
    holdsGod: rows.some(({ holds }) => holds),
  };
}

/** Browsers forget any cookie after a while. For good means for as long as someone comes here. */
export function renewMask(c: AppContext) {
  if (getCookie(c, MASK, "host") === LEFT_ON) setMask(c, LEFT_ON, 400);
}

/** Lifts the mask in this browser, puts it on again, or leaves it on for good. */
export function moveMask(c: AppContext, { liftable, viewer }: Visit, to: "lifted" | "on" | "left") {
  if (to === "lifted") {
    if (!liftable) return false;
    setMask(c, viewer.rehearsal ? LIFTED_BEFORE : LIFTED, 30);
  } else if (to === "left") setMask(c, LEFT_ON, 400);
  // Whoever left it on for good does not lift it by putting it on again.
  else if (getCookie(c, MASK, "host") !== LEFT_ON) setMask(c, "on", 0);
  return true;
}

/**
 * Someone who does something, or why they cannot. Ethereum has the last word on whether they hold a
 * god, and it is asked every few minutes at most.
 */
export async function actorFrom(
  c: AppContext,
  chain: ChainReader,
  { session, wallets: theirs, viewer }: Visit,
): Promise<Actor | "signed-out" | "no-god" | "god-on-its-way" | "not-now"> {
  if (!session) return "signed-out";
  const { godMode } = await getAccount(db(c), chain, session.userId);
  const borrows = borrowersOf(c.env).some(({ wallet }) => theirs.includes(wallet));
  if (godMode === null && !borrows) return "not-now";
  if (!godMode && !borrows) return "no-god";
  const face = (await facesOf(c.env, [session.userId])).get(session.userId);
  if (!face?.god) return godMode ? "god-on-its-way" : "no-god";
  const { id, image } = face.god;
  return {
    ...viewer,
    account: session.userId,
    inside: true,
    wallets: await namesFor(theirs),
    god: { id, image },
    official: isOperator(c.env, theirs),
  };
}
