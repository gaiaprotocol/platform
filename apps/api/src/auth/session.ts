import { and, eq, gt } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sessions } from "../db/schema.ts";

const COOKIE = "gaia_session";
const DAY_MS = 24 * 60 * 60 * 1000;
const LIFETIME_MS = 30 * DAY_MS;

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

const hash = async (token: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

const writeCookie = (c: Context, token: string) =>
  setCookie(c, COOKIE, token, { ...cookieOptions, maxAge: LIFETIME_MS / 1000 });

export async function startSession(c: Context, db: DrizzleD1Database, userId: string) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + LIFETIME_MS);
  await db.insert(sessions).values({ tokenHash: await hash(token), userId, expiresAt });
  writeCookie(c, token);
}

/** The signed-in person's id. Sessions in use keep renewing themselves. */
export async function currentUserId(
  c: Context,
  db: DrizzleD1Database,
): Promise<string | undefined> {
  const token = getCookie(c, COOKIE, "host");
  if (!token) return;
  const tokenHash = await hash(token);
  const now = new Date();
  const session = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
    .get();
  if (!session) return;
  if (session.expiresAt.getTime() - now.getTime() < LIFETIME_MS / 2) {
    const expiresAt = new Date(now.getTime() + LIFETIME_MS);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.tokenHash, tokenHash));
    writeCookie(c, token);
  }
  return session.userId;
}

export async function endSession(c: Context, db: DrizzleD1Database) {
  const token = getCookie(c, COOKIE, "host");
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, await hash(token)));
  deleteCookie(c, COOKIE, cookieOptions);
}

export async function endAllSessions(c: Context, db: DrizzleD1Database, userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
  deleteCookie(c, COOKIE, cookieOptions);
}
