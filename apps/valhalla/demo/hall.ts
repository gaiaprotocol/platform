import { createECDH, createHash } from "node:crypto";
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "../worker/env.ts";
import { Hall as RealHall } from "../worker/hall.ts";
import { Messenger as RealMessenger } from "../worker/index.ts";

export { default } from "../worker/index.ts";

/** How far the clock of the hall is from the real one, in milliseconds. */
let ahead = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...when: [] | [number]) {
    super(...((when.length ? when : [RealDate.now() + ahead]) as [number]));
  }
  static override now = () => RealDate.now() + ahead;
} as DateConstructor;

/** Lets the people of the demo talk yesterday. */
export class Clock extends WorkerEntrypoint {
  set(milliseconds: number) {
    ahead = milliseconds;
  }
}

/** Keys that everyone can make: nothing in the demo is a secret. */
function keys(): Pick<Env, "MESSAGE_KEY" | "PUSH_KEY"> {
  const seed = createHash("sha256").update("demo").digest();
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(seed);
  const [x, y] = [1, 33].map((from) => pair.getPublicKey().subarray(from, from + 32));
  const url64 = (bytes: Buffer | undefined) => bytes?.toString("base64url");
  const jwk = { kty: "EC", crv: "P-256", x: url64(x), y: url64(y), d: url64(seed) };
  return { MESSAGE_KEY: seed.toString("base64"), PUSH_KEY: JSON.stringify(jwk) };
}

/** Stands in for the AI: only what mentions a seed phrase breaks the rules. */
const judge = {
  run: async (_model: string, { messages }: { messages: { content: unknown }[] }) => ({
    choices: [
      { message: { content: /seed phrase/.test(String(messages.at(-1)?.content)) ? "BAD" : "OK" } },
    ],
  }),
};

/** Opens photos by itself, so it needs the key as well. */
export class Messenger extends RealMessenger {
  constructor(ctx: ExecutionContext, env: Env) {
    super(ctx, { ...env, ...keys() });
  }
}

export class Hall extends RealHall {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, { ...env, ...keys(), AI: judge as unknown as Ai });
  }
}
