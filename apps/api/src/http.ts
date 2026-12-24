import { drizzle } from "drizzle-orm/d1";
import type { Context } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env.ts";

export type AppContext = Context<{ Bindings: Env }>;

export const db = (c: AppContext) => drizzle(c.env.DB);

export const signInFirst = (c: AppContext) => c.json({ error: "Sign in first" }, 401);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** For public data: any site may read it, without cookies. */
export const readableAnywhere = cors({ origin: "*", allowMethods: ["GET"] });
