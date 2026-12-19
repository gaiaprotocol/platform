import { and, eq, gt } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { nonces } from "../db/schema.ts";
import { randomToken } from "./session.ts";
import { NONCE_LIFETIME_MS, type Purpose } from "./signed-message.ts";

const COOKIE = "gaia_nonce";
const cookieOptions = {
  prefix: "host",
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "Strict",
} as const;

/**
 * Hands out a one-time number for a message to sign. The browser also keeps it
 * in a cookie, so a signature only works in the browser that asked for it. A
 * message signed on a phishing page is worthless elsewhere.
 */
export async function issueNonce(
  c: Context,
  db: DrizzleD1Database,
  purpose: Purpose,
  userId?: string,
) {
  const nonce = randomToken();
  const expiresAt = new Date(Date.now() + NONCE_LIFETIME_MS);
  await db.insert(nonces).values({ nonce, purpose, userId: userId ?? null, expiresAt });
  setCookie(c, COOKIE, nonce, { ...cookieOptions, maxAge: NONCE_LIFETIME_MS / 1000 });
  return { nonce, expiresAt };
}

/** Takes the browser's nonce out of circulation. Every nonce works at most once. */
export async function consumeNonce(c: Context, db: DrizzleD1Database, purpose: Purpose) {
  const nonce = getCookie(c, COOKIE, "host");
  if (!nonce) return;
  deleteCookie(c, COOKIE, cookieOptions);
  return db
    .delete(nonces)
    .where(
      and(eq(nonces.nonce, nonce), eq(nonces.purpose, purpose), gt(nonces.expiresAt, new Date())),
    )
    .returning()
    .get();
}
