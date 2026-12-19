import type { RateLimit } from "@cloudflare/workers-types";

export interface Env {
  DB: D1Database;
  /** Sign-in attempts per client. Counts live in memory at the edge, not in our database. */
  AUTH_LIMIT: RateLimit;
  /** Origins of the Gaia apps that may sign people in, separated by commas. */
  APP_ORIGINS: string;
}
