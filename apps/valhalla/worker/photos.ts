import type { Buffer } from "node:buffer";
import type { Env } from "./env.ts";
import { Seal } from "./seal.ts";

const placeOf = (id: string) => `photo:${id}`;
/** A bucket deletes this many at a time. */
const AT_ONCE = 1_000;

/** The photos that people sent. They are sealed before they go into the bucket. */
export class Photos {
  private readonly bucket: R2Bucket;
  private readonly seal: Seal;

  constructor({ PHOTOS, MESSAGE_KEY }: Pick<Env, "PHOTOS" | "MESSAGE_KEY">) {
    this.bucket = PHOTOS;
    this.seal = new Seal(MESSAGE_KEY);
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

/** Why there is no photo. With `wait`, the same works after so many milliseconds. */
export const problem = (error: string, status: number, wait?: number) =>
  Response.json({ error, ...(wait === undefined ? {} : { wait }) }, { status });

/**
 * The body of a request, or the status to answer with when it is larger than allowed or takes too
 * long.
 */
export async function readUpTo(
  request: Request,
  most: number,
  patience: number,
): Promise<Uint8Array | 408 | 413> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let isLate = false;
  const clock = setTimeout(() => {
    isLate = true;
    void reader.cancel().catch(() => undefined);
  }, patience);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (isLate) return 408;
      if (done) break;
      size += value.length;
      if (size > most) {
        void reader.cancel().catch(() => undefined);
        return 413;
      }
      chunks.push(value);
    }
  } finally {
    clearTimeout(clock);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
