import type { RateLimit } from "@cloudflare/workers-types";

export interface Env {
  DB: D1Database;
  /** The god-images bucket, served at god-images.gaia.cc: god images, thumbnails and the part layers. */
  IMAGES: R2Bucket;
  /** Sign-in attempts per client. Counts live in memory at the edge, not in our database. */
  AUTH_LIMIT: RateLimit;
  /** Look changes per account. */
  SAVE_LIMIT: RateLimit;
  /** Origins of the Gaia apps that may sign people in, separated by commas. */
  APP_ORIGINS: string;
  /** Optional secret. When set, OpenSea is asked to reload a god's metadata after its look changes. */
  OPENSEA_API_KEY?: string;
}
