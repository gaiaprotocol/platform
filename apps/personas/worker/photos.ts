import { Buffer } from "node:buffer";
import { createCipheriv, randomBytes } from "node:crypto";

const IV = 12;
/** A bucket deletes this many at a time. */
const AT_ONCE = 1_000;
/** A photo never changes, but it may go, and then nobody should have it for long. */
const HALF_A_DAY = 12 * 60 * 60;

/**
 * The photos that people post. Anyone can download the files, so that they need no Worker, but
 * each is locked with a key of its own, which only goes out with the post. Whoever looks into the
 * bucket sees noise.
 */
export class Photos {
  constructor(private readonly bucket: R2Bucket) {}

  /** Locks a photo and stores it. Answers its key. */
  async put(id: string, jpeg: Uint8Array): Promise<Uint8Array> {
    const [key, iv] = [randomBytes(32), randomBytes(IV)];
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    // The way browsers want it: what is locked, and then what tells that nobody changed it.
    const file = Buffer.concat([iv, cipher.update(jpeg), cipher.final(), cipher.getAuthTag()]);
    await this.bucket.put(id, file, {
      httpMetadata: {
        contentType: "application/octet-stream",
        cacheControl: `public, max-age=${HALF_A_DAY}`,
      },
    });
    return key;
  }

  async open(id: string, key: Uint8Array): Promise<Uint8Array | undefined> {
    const object = await this.bucket.get(id);
    if (!object) return;
    const file = new Uint8Array(await object.arrayBuffer());
    const unlock = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["decrypt"]);
    const iv = file.subarray(0, IV);
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv }, unlock, file.subarray(IV)),
    );
  }

  async delete(ids: readonly string[]) {
    for (let from = 0; from < ids.length; from += AT_ONCE)
      await this.bucket.delete(ids.slice(from, from + AT_ONCE));
  }
}
