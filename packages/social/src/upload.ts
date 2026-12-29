/** Why something was not taken. With `wait`, the same works after so many milliseconds. */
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
