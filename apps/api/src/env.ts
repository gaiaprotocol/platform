import type { RateLimit } from "@cloudflare/workers-types";
import type { Backstage } from "@gaiaprotocol/personas/backstage";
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
  /** Everything that people post in Personas, in the Worker gaia-personas. */
  PERSONAS?: Fetcher & Backstage;
  /** Reports and claims per client, also of people who are not signed in. */
  REPORT_LIMIT: RateLimit;
  /** Origins of the Gaia apps that may sign people in, separated by commas. */
  APP_ORIGINS: string;
  /**
   * Secret: where apps are tried before they open, such as https://….gaiaprotocol.workers.dev,
   * separated by commas. APP_ORIGINS is no place for that, because everyone can read it. As long
   * as nobody but the people who run Gaia can write in Personas, whoever comes from there can read
   * it without a wallet.
   */
  PREVIEW_ORIGIN?: string;
  /**
   * Secret: the wallets of the people who run Gaia, separated by commas. Valhalla and Personas
   * never send them what others write, and without this secret they let nobody in.
   */
  OPERATOR_WALLETS?: string;
  /**
   * Secret: more wallets of the same people, separated by commas. They are covered in the same way,
   * but nobody can tell that they are Gaia's. Unlike "ours:" in a list of guests, they stay here
   * when an app opens for everyone.
   */
  OUR_WALLETS?: string;
  /**
   * Secret: whose wallets can come into Valhalla besides the operators', separated by commas.
   * "0x…=1234" also lends that wallet the god #1234 of an operator, "ours:0x…" is another wallet
   * of someone who runs Gaia, and "everyone" opens Valhalla for all who hold a god.
   */
  VALHALLA_GUESTS?: string;
  /**
   * Secret: the same for Personas. There "holders" lets in everyone who holds a god, and
   * "everyone" those who only want to read too.
   */
  PERSONAS_GUESTS?: string;
  /** Secret: the private key that signs vouchers for ENS. Without it, names cannot be put on ENS. */
  NAMES_SIGNER_KEY?: Hex;
  /** Optional secret. When set, OpenSea is asked to reload a god's metadata after its look changes. */
  OPENSEA_API_KEY?: string;
}
