import { MARK, markOf } from "@gaiaprotocol/social/mark";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { Session } from "./session.ts";
import { SESSION_LIFETIME_MS } from "./session.ts";

/** This API answers next to our apps on both. The second one is for trying an app before it opens. */
const SITES = ["gaia.cc", "gaiaprotocol.workers.dev"];

const optionsFor = (c: Context) => {
  const { hostname } = new URL(c.req.url);
  const site = SITES.find((name) => hostname.endsWith(`.${name}`));
  return {
    path: "/",
    secure: true,
    sameSite: "Strict",
    // On a computer of ours, the apps and the API are on the same host.
    ...(site ? { domain: site } : {}),
  } as const;
};

/** Tells the apps in this browser who is signed in. See MARK in packages/social. */
export const markBrowser = (c: Context, { name }: Session, covered: boolean) =>
  setCookie(c, MARK, markOf(name, covered), {
    ...optionsFor(c),
    maxAge: SESSION_LIFETIME_MS / 1_000,
  });

export const unmarkBrowser = (c: Context) => deleteCookie(c, MARK, optionsFor(c));
