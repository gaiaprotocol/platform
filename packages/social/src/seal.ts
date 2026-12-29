import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = 1;
const IV = 12;
const TAG = 16;

/**
 * Encrypts what people write before it is stored (AES-256-GCM), so that whoever looks into the
 * database sees no words. `place` says where something belongs, and it opens nowhere else.
 */
export class Seal {
  private readonly key: Buffer;

  /** `name` is what the secret is called, for whoever forgot to set it. */
  constructor(base64: string | undefined, name: string) {
    this.key = Buffer.from(base64 ?? "", "base64");
    if (this.key.length !== 32) throw new Error(`${name} has to be 32 bytes in base64`);
  }

  close(content: string | Uint8Array, place: string): Uint8Array {
    const iv = randomBytes(IV);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv).setAAD(Buffer.from(place));
    const bytes = typeof content === "string" ? Buffer.from(content) : content;
    const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
    return Buffer.concat([Uint8Array.of(VERSION), iv, cipher.getAuthTag(), body]);
  }

  open(sealed: ArrayBuffer | Uint8Array, place: string): Buffer<ArrayBuffer> {
    const bytes = sealed instanceof Uint8Array ? Buffer.from(sealed) : Buffer.from(sealed);
    if (bytes[0] !== VERSION) throw new Error("Sealed in a way we do not know");
    const iv = bytes.subarray(1, 1 + IV);
    const tag = bytes.subarray(1 + IV, 1 + IV + TAG);
    const opener = createDecipheriv("aes-256-gcm", this.key, iv)
      .setAAD(Buffer.from(place))
      .setAuthTag(tag);
    return Buffer.concat([opener.update(bytes.subarray(1 + IV + TAG)), opener.final()]);
  }

  openText = (sealed: ArrayBuffer | Uint8Array, place: string) =>
    this.open(sealed, place).toString("utf8");
}
