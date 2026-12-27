import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { Session } from "./session.ts";
import { SESSION_LIFETIME_MS } from "./session.ts";

/*
 * One sign-in covers all of our apps, and no app can read its cookie. So an app that keeps
 * something on the device cannot tell, when it opens, whether it still belongs to whoever is
 * signed in. This cookie tells: the apps can read it, and it changes whenever someone else signs
 * in, or when Valhalla covers them from now on. It gives nobody anything but that.
 */
const COOKIE = "gaia_seat";
const SITE = "gaia.cc";

const optionsFor = (c: Context) => {
  const { hostname } = new URL(c.req.url);
  return {
    path: "/",
    secure: true,
    sameSite: "Strict",
    // On a computer of ours, the apps and the API are on the same host.
    ...(hostname.endsWith(`.${SITE}`) ? { domain: SITE } : {}),
  } as const;
};

export const markBrowser = (c: Context, { name }: Session, covered: boolean) =>
  setCookie(c, COOKIE, covered ? `${name}-covered` : name, {
    ...optionsFor(c),
    maxAge: SESSION_LIFETIME_MS / 1_000,
  });

export const unmarkBrowser = (c: Context) => deleteCookie(c, COOKIE, optionsFor(c));
