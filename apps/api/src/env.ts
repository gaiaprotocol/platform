import type { RateLimit } from "@cloudflare/workers-types";
import type { Doorkeeper } from "@gaiaprotocol/valhalla/visitor";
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
  /** The hall of Valhalla, in the Worker gaia-valhalla. This API decides who gets in. */
  VALHALLA?: Fetcher & Doorkeeper;
  /** Origins of the Gaia apps that may sign people in, separated by commas. */
  APP_ORIGINS: string;
  /**
   * Secret: where an app is tried before it opens, such as https://….gaiaprotocol.workers.dev.
   * APP_ORIGINS is no place for that, because everyone can read it.
   */
  PREVIEW_ORIGIN?: string;
  /**
   * Secret: the wallets of the people who run Gaia, separated by commas. Valhalla never sends
   * them what others write, and without this secret it lets nobody in.
   */
  OPERATOR_WALLETS?: string;
  /**
   * Secret: whose wallets can come into Valhalla besides the operators', separated by commas.
   * "0x…=1234" also lends that wallet the god #1234 of an operator, "ours:0x…" is another wallet
   * of someone who runs Gaia, and "everyone" opens Valhalla for all who hold a god.
   */
  VALHALLA_GUESTS?: string;
  /** Secret: the private key that signs vouchers for ENS. Without it, names cannot be put on ENS. */
  NAMES_SIGNER_KEY?: Hex;
  /** Optional secret. When set, OpenSea is asked to reload a god's metadata after its look changes. */
  OPENSEA_API_KEY?: string;
}
