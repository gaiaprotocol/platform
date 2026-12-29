import type { Buffer } from "node:buffer";
import { Seal } from "@gaiaprotocol/social/seal";
import type { Env } from "./env.ts";

const placeOf = (id: string) => `photo:${id}`;
/** A bucket deletes this many at a time. */
const AT_ONCE = 1_000;

/** The photos that people sent. They are sealed before they go into the bucket. */
export class Photos {
  private readonly bucket: R2Bucket;
  private readonly seal: Seal;

  constructor({ PHOTOS, MESSAGE_KEY }: Pick<Env, "PHOTOS" | "MESSAGE_KEY">) {
    this.bucket = PHOTOS;
    this.seal = new Seal(MESSAGE_KEY, "MESSAGE_KEY");
  }

  put = (id: string, jpeg: Uint8Array) => this.bucket.put(id, this.seal.close(jpeg, placeOf(id)));

  async open(id: string): Promise<Buffer<ArrayBuffer> | undefined> {
    const object = await this.bucket.get(id);
    return object ? this.seal.open(await object.arrayBuffer(), placeOf(id)) : undefined;
  }

  async delete(ids: readonly string[]) {
    for (let from = 0; from < ids.length; from += AT_ONCE)
      await this.bucket.delete(ids.slice(from, from + AT_ONCE));
  }
}
