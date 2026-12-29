import { createHash } from "node:crypto";
import { WorkerEntrypoint } from "cloudflare:workers";
import type { Env } from "../worker/env.ts";
import { Timeline as RealTimeline } from "../worker/timeline.ts";

export { default, Stage } from "../worker/index.ts";

/** How far the clock of the timeline is from the real one, in milliseconds. */
let ahead = 0;
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...when: [] | [number]) {
    super(...((when.length ? when : [RealDate.now() + ahead]) as [number]));
  }
  static override now = () => RealDate.now() + ahead;
} as DateConstructor;

/** Lets the people of the demo post last week. */
export class Clock extends WorkerEntrypoint {
  set(milliseconds: number) {
    ahead = milliseconds;
  }
}

/** Stands in for the AI: only what mentions a seed phrase breaks the rules, once it is reported. */
const judge = {
  run: async (_model: string, { messages }: { messages: { content: unknown }[] }) => {
    const asked = String(messages.at(-1)?.content);
    const isBad = /seed phrase/.test(asked) && ahead === 0;
    return { choices: [{ message: { content: isBad ? "BAD" : "OK" } }] };
  },
};

/** The key is one that everyone can make: nothing in the demo is a secret. */
export class Timeline extends RealTimeline {
  constructor(ctx: DurableObjectState, env: Env) {
    const POST_KEY = createHash("sha256").update("demo").digest("base64");
    super(ctx, { ...env, POST_KEY, AI: judge as unknown as Ai });
  }
}
