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
 * Posts are public: whoever opens Personas gets them. Someone can put the mask on in a browser,
 * though, when nobody should come across them there. Then nothing that people wrote goes to it any
 * more, until someone lifts the mask by holding a button for a moment, or for good.
 */
const MASK = "gaia_mask";
const ON = "on";
const FOR_GOOD = "left-on";
/** As long as browsers keep a cookie. Every visit starts it over. */
const LIFETIME = 400 * 24 * 60 * 60;

const setMask = (c: AppContext, value: string, maxAge = LIFETIME) =>
  setCookie(c, MASK, value, {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    maxAge,
  });
const maskIn = (c: AppContext) =>
  [ON, FOR_GOOD].find((mask) => mask === getCookie(c, MASK, "host"));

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
  const isCovered = covered && !rehearsal;
  const mask = maskIn(c);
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
    mask: isCovered ? "covered" : mask ? "on" : "off",
    liftable: !isCovered && mask !== FOR_GOOD,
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

/** Browsers forget any cookie after a while. The mask stays on for as long as someone comes here. */
export function renewMask(c: AppContext) {
  const mask = maskIn(c);
  if (mask) setMask(c, mask);
}

/** Puts the mask on in this browser, for good if someone wants that, or takes it off. */
export function moveMask(c: AppContext, { liftable }: Visit, to: "off" | "on" | "for-good") {
  if (to === "off") {
    if (!liftable) return false;
    setMask(c, "", 0);
  } else setMask(c, to === "for-good" || maskIn(c) === FOR_GOOD ? FOR_GOOD : ON);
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
