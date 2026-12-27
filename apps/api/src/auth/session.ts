import { and, eq, gt, sql } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sessions } from "../db/schema.ts";

const COOKIE = "gaia_session";
const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME_MS = 30 * DAY_MS;

/*
 * The cookie belongs to the API host alone (the __Host- prefix). Every app under
 * gaia.cc is on the same site, so the browser sends it with their API calls and
 * one sign-in covers them all, while no app or script can read it.
 */
const cookieOptions = {
  prefix: "host",
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Strict",
} as const;

export const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export interface Session {
  userId: string;
  /** Tells this sign-in from the person's others. It gives nothing away about the cookie. */
  name: string;
}

const NAME_LENGTH = 16;
const nameOf = (tokenHash: string) => tokenHash.slice(0, NAME_LENGTH);

export const hash = async (words: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(words));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const writeCookie = (c: Context, token: string) =>
  setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: SESSION_LIFETIME_MS / 1000 });

export async function startSession(
  c: Context,
  db: DrizzleD1Database,
  userId: string,
): Promise<Session> {
  const token = randomToken();
  const tokenHash = await hash(token);
  const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
  await db.insert(sessions).values({ tokenHash, userId, expiresAt });
  writeCookie(c, token);
  return { userId, name: nameOf(tokenHash) };
}

async function findSession(c: Context, db: DrizzleD1Database) {
  const token = getCookie(c, COOKIE, "host");
  if (!token) return;
  const tokenHash = await hash(token);
  const found = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
    .get();
  return found && { ...found, token };
}

/**
 * The sign-in of this browser, for answers that cannot carry a cookie, such as those of a
 * WebSocket. Renewing it there would leave the browser with a cookie that ends before it does.
 */
export async function sessionOf(c: Context, db: DrizzleD1Database): Promise<Session | undefined> {
  const found = await findSession(c, db);
  return found && { userId: found.userId, name: nameOf(found.tokenHash) };
}

/**
 * The sign-in of this browser. Sessions in use renew themselves once a day. That is more often
 * than they need, because some browsers keep a cookie for a week at most, and because an answer
 * with a new one can get lost.
 */
export async function currentSession(
  c: Context,
  db: DrizzleD1Database,
): Promise<Session | undefined> {
  const found = await findSession(c, db);
  if (!found) return;
  const { userId, token, tokenHash } = found;
  const now = Date.now();
  if (found.expiresAt.getTime() - now < SESSION_LIFETIME_MS - DAY_MS) {
    const expiresAt = new Date(now + SESSION_LIFETIME_MS);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.tokenHash, tokenHash));
    writeCookie(c, token);
  }
  return { userId, name: nameOf(tokenHash) };
}

/** The names of all sign-ins that have not ended. */
export const liveSessions = (db: DrizzleD1Database) =>
  db
    .select({ name: sql<string>`substr(${sessions.tokenHash}, 1, ${NAME_LENGTH})` })
    .from(sessions)
    .where(gt(sessions.expiresAt, new Date()));

/** The signed-in person's id. */
export const currentUserId = async (c: Context, db: DrizzleD1Database) =>
  (await currentSession(c, db))?.userId;

/** Signs this browser out. Answers the sign-in that ended, if there was one. */
export async function endSession(c: Context, db: DrizzleD1Database): Promise<Session | undefined> {
  const token = getCookie(c, COOKIE, "host");
  deleteCookie(c, COOKIE, cookieOptions);
  if (!token) return;
  const tokenHash = await hash(token);
  const [ended] = await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).returning();
  return ended && { userId: ended.userId, name: nameOf(tokenHash) };
}

export async function endAllSessions(c: Context, db: DrizzleD1Database, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
  deleteCookie(c, COOKIE, cookieOptions);
}
