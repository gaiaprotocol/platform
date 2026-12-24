import type { RateLimit } from "@cloudflare/workers-types";
import type { Hex } from "viem";

export interface Env {
  DB: D1Database;
  /** The god-images bucket, served at god-images.gaia.cc: god images, thumbnails and the part layers. */
  GOD_IMAGES: R2Bucket;
  /** Cloudflare Images, which stacks a god's layers when its holder saves a new look. */
  IMAGES: ImagesBinding;
  /** Sign-in attempts per client. Counts live in memory at the edge, not in our database. */
  AUTH_LIMIT: RateLimit;
  /** Look changes per account. */
  SAVE_LIMIT: RateLimit;
  /** Origins of the Gaia apps that may sign people in, separated by commas. */
  APP_ORIGINS: string;
  /** Secret: the private key that signs vouchers for ENS. Without it, names cannot be put on ENS. */
  NAMES_SIGNER_KEY?: Hex;
  /** Optional secret. When set, OpenSea is asked to reload a god's metadata after its look changes. */
  OPENSEA_API_KEY?: string;
}
