import type { Start } from "@gaiaprotocol/personas";
import type { Actor, Viewer } from "@gaiaprotocol/personas/backstage";
import { eq, sql } from "drizzle-orm";
import { getCookie, setCookie } from "hono/cookie";
import { getAccount } from "../account/accounts.ts";
import { type Session, sessionOf } from "../auth/session.ts";
import type { ChainReader } from "../chain.ts";
import { gods, wallets } from "../db/schema.ts";
import { type AppContext, db, isFromPreview } from "../http.ts";
import { Guests, isCoveredBrowser, isOperator, isOurs, knowsOurs } from "../ours.ts";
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
  /** The first of the gods that they hold or borrow. When people report a post, each god counts once. */
  voice: number | null;
  /** Whether they can come in at all. */
  open: boolean;
  /** Whether they can do more here than read, once they hold a god. */
  invited: boolean;
  mask: Start["mask"];
  liftable: boolean;
}

/** Whether Personas can open for anyone: without the lists of our wallets, they would not be covered. */
export const isReady = ({ env }: AppContext) =>
  Boolean(env.PERSONAS && knowsOurs(env)) &&
  ![env.VALHALLA_GUESTS, env.PERSONAS_GUESTS].some((list) => new Guests(list).hasMistake);

/** Finds out who asks, with one query for the sign-in and one for what they hold. */
export async function visitOf(c: AppContext, known?: Session): Promise<Visit> {
  const session = known ?? (await sessionOf(c, db(c)));
  const theirs = session ? await holdingsOf(c, session.userId) : { wallets: [], god: null };
  const loan = borrowersOf(c.env).find(({ wallet }) => theirs.wallets.includes(wallet));
  const voice = theirs.god ?? loan?.god ?? null;
  const inside = voice !== null;
  const rehearsal = isRehearsal(c.env);
  const covered = isCoveredBrowser(c) || isOurs(c.env, theirs.wallets);
  const cookie = getCookie(c, MASK, "host");
  const isLifted = cookie === LIFTED || (rehearsal && cookie === LIFTED_BEFORE);
  const isCovered = covered && !rehearsal;
  const invited = isInvited(c.env, theirs.wallets, inside);
  return {
    session,
    wallets: theirs.wallets,
    viewer: { account: session?.userId ?? null, covered, rehearsal, inside },
    voice,
    // Whoever has the address where Personas is being tried can read there, as everyone will later.
    // Nobody else can write by then, so all that there is to read is our own.
    open: invited || (rehearsal && isFromPreview(c)),
    invited,
    mask: isCovered ? "covered" : isLifted ? "lifted" : "on",
    liftable: !isCovered && cookie !== LEFT_ON,
  };
}

/** Their wallets, and the first god that our copy of the holders has in one of them. */
async function holdingsOf(c: AppContext, userId: string) {
  const rows = await db(c)
    .select({
      address: wallets.address,
      god: sql<
        number | null
      >`(SELECT min(${gods.tokenId}) FROM ${gods} WHERE ${gods.owner} = ${wallets.address})`,
    })
    .from(wallets)
    .where(eq(wallets.userId, userId));
  const held = rows.flatMap(({ god }) => god ?? []);
  return {
    wallets: rows.map(({ address }) => address.toLowerCase()),
    god: held.length ? Math.min(...held) : null,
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
  { session, wallets: theirs, viewer, invited }: Visit,
): Promise<Actor | "signed-out" | "too-early" | "no-god" | "god-on-its-way" | "not-now"> {
  if (!session) return "signed-out";
  if (!invited) return "too-early";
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
