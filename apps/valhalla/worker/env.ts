import type { Hall } from "./hall.ts";

export interface Env {
  /** The app itself. */
  ASSETS: Fetcher;
  /** There is one hall, and it has every room in it. */
  HALL: DurableObjectNamespace<Hall>;
  /** Photos that people sent, encrypted. */
  PHOTOS: R2Bucket;
  /** Looks at reported messages and at photos, so that nobody at Gaia has to. */
  AI: Ai;
  /** The address of the app, for what notifications open. */
  APP_URL: string;
  /** Secret: where the app is instead, while it is tried before it opens. */
  PREVIEW_ORIGIN?: string;
  /** Secret: 32 random bytes in base64. Everything people write is encrypted with it before it is stored. */
  MESSAGE_KEY?: string;
  /** Secret: the private key that signs push messages, a P-256 key as JWK. */
  PUSH_KEY?: string;
}
