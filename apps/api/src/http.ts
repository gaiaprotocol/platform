import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { createMiddleware } from "hono/factory";
import type { Env } from "./env.ts";

export type AppContext = Context<{ Bindings: Env }>;

export const db = (c: AppContext) => drizzle(c.env.DB);

export const signInFirst = (c: AppContext) => c.json({ error: "Sign in first" }, 401);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** For public data: any site may read it, without cookies. */
export const readableAnywhere = cors({ origin: "*", allowMethods: ["GET"] });

const originsIn = (list: string) => list.split(",").map((origin) => origin.trim());

/** Where our own apps are, and those that are being tried before they open. */
export const appOrigins = ({ APP_ORIGINS, PREVIEW_ORIGIN = "" }: Env) => [
  ...originsIn(APP_ORIGINS),
  // Anything else than an address here must not let anyone in.
  ...originsIn(PREVIEW_ORIGIN).filter((origin) => /^https:\/\/[\w.-]+$/.test(origin)),
];

/** Whether a page of one of our own apps sent this. Browsers do not let a page lie about it. */
export const isFromOurApps = (c: AppContext) =>
  appOrigins(c.env).includes(c.req.header("origin") ?? "");

/**
 * For what belongs to one person: only our own apps may read it with their cookie, only they may
 * change anything, and nothing keeps a copy. Browsers always say where a change comes from.
 */
export const forOurApps = [
  cors({
    origin: (origin, c: AppContext) => (appOrigins(c.env).includes(origin) ? origin : null),
    allowMethods: ["GET", "POST", "PUT", "DELETE"],
    allowHeaders: ["content-type"],
    credentials: true,
    maxAge: 600,
  }),
  createMiddleware<{ Bindings: Env }>(async (c, next) => {
    if (c.req.method !== "GET" && !isFromOurApps(c))
      return c.json({ error: "This site may not use Gaia accounts" }, 403);
    await next();
  }),
  createMiddleware<{ Bindings: Env }>(async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  }),
] as const;
