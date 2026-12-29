import type { Timeline } from "./timeline.ts";

export interface Env {
  /** The app itself. */
  ASSETS: Fetcher;
  /** There is one timeline, and it has every post in it. */
  TIMELINE: DurableObjectNamespace<Timeline>;
  /** Photos that people posted, encrypted. Anyone can download them from PHOTOS_URL. */
  PHOTOS: R2Bucket;
  PHOTOS_URL: string;
  /** Looks at everything before it is posted, so that nobody at Gaia has to. */
  AI: Ai;
  /** Secret: 32 random bytes in base64. Everything people write is encrypted with it before it is stored. */
  POST_KEY?: string;
}
