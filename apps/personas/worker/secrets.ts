import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { Seal } from "@gaiaprotocol/social/seal";

/** Letters and digits that nobody takes for one another. */
const LETTERS = "23456789abcdefghjkmnpqrstuvwxyz";
const CODE = 10;

/** Everything that needs the key: what people write is sealed, and what leads to it is a fingerprint. */
export class Secrets {
  private readonly seal: Seal;
  private readonly key: Buffer;

  constructor(key: string | undefined) {
    this.seal = new Seal(key, "POST_KEY");
    this.key = Buffer.from(key ?? "", "base64");
  }

  close = (content: string | Uint8Array, place: string) => this.seal.close(content, place);
  open = (sealed: ArrayBuffer | Uint8Array, place: string) => this.seal.open(sealed, place);
  openText = (sealed: ArrayBuffer | Uint8Array, place: string) => this.seal.openText(sealed, place);

  private fingerprint = (of: string) => createHmac("sha256", this.key).update(of).digest();

  /**
   * What the address of something ends with. It says nothing about it, but the same thing always
   * gets the same one, so an app that sends a post twice makes only one.
   */
  codeFor = (kind: "post" | "claim", ...what: (string | number)[]) =>
    [...this.fingerprint(`${kind}:${what.join(":")}`).subarray(0, CODE)]
      .map((byte) => LETTERS[byte % LETTERS.length])
      .join("");

  /** How a tag is found without its name. */
  tagFor = (name: string) => this.fingerprint(`tag:${name}`).subarray(0, 12).toString("base64url");

  /** Tells apart those who report a post, without saying who they are. */
  reporter = (account: string) =>
    this.fingerprint(`reporter:${account}`).subarray(0, 12).toString("base64url");

  /** Tells apart where requests come from, for one day alone. */
  placeOn = (day: string, place: string) =>
    this.fingerprint(`place:${day}:${place}`).subarray(0, 9).toString("base64url");
}
