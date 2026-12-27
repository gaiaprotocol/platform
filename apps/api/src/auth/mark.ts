import { MARK, markOf } from "@gaiaprotocol/valhalla";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { Session } from "./session.ts";
import { SESSION_LIFETIME_MS } from "./session.ts";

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

/** Tells the apps in this browser who is signed in. See MARK in packages/valhalla. */
export const markBrowser = (c: Context, { name }: Session, covered: boolean) =>
  setCookie(c, MARK, markOf(name, covered), {
    ...optionsFor(c),
    maxAge: SESSION_LIFETIME_MS / 1_000,
  });

export const unmarkBrowser = (c: Context) => deleteCookie(c, MARK, optionsFor(c));
