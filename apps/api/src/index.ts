import { lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { numberToHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { createApp } from "./app.ts";
import { chainReader } from "./chain.ts";
import { givenUpNames, lookCounts, nonces, sessions } from "./db/schema.ts";
import type { Env } from "./env.ts";
import { cloudflareImages } from "./gods/cloudflare-images.ts";
import { followTransfers } from "./gods/owners.ts";
import { followEns } from "./names/ens.ts";

/*
 * Checking or making a signature needs a table that takes over 20 ms to build. A request may use
 * 10 ms of CPU on the Workers Free plan, while starting up has a second of its own: build it then.
 */
privateKeyToAccount(numberToHex(1, { size: 32 }));

const app = createApp(chainReader, (env) => cloudflareImages(env.IMAGES));
const DAILY = "17 3 * * *";

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    const db = drizzle(env.DB);
    if (controller.cron === DAILY) {
      // Drop what has expired: sessions, nonces, the rest of given-up names, and look counts
      // of earlier months.
      const now = new Date();
      await db.batch([
        db.delete(sessions).where(lt(sessions.expiresAt, now)),
        db.delete(nonces).where(lt(nonces.expiresAt, now)),
        db.delete(givenUpNames).where(lt(givenUpNames.freeAt, now)),
        db.delete(lookCounts).where(lt(lookCounts.period, now.toISOString().slice(0, 7))),
      ]);
    } else {
      // Every ten minutes: copy new holders from the chain, and names that changed hands on ENS.
      await followTransfers(env.DB, chainReader);
      await followEns(db, chainReader);
    }
  },
} satisfies ExportedHandler<Env>;
