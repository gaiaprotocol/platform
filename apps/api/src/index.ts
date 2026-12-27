import { lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { numberToHex, zeroAddress } from "viem";
import { normalize } from "viem/ens";
import { createApp } from "./app.ts";
import { chainReader } from "./chain.ts";
import { givenUpNames, lookCounts, nonces, sessions } from "./db/schema.ts";
import type { Env } from "./env.ts";
import { cloudflareImages } from "./gods/cloudflare-images.ts";
import { followTransfers } from "./gods/owners.ts";
import { followEns, signVoucher } from "./names/ens.ts";
import { keepSeats } from "./valhalla/door.ts";

/*
 * Two things take long the first time: checking or making a signature, and reading a name with
 * more than plain letters. Both build large tables. A request may use 10 ms of CPU on the
 * Workers Free plan, while starting up has a second of its own, so do them once now. The key
 * here is the number one, which nobody trusts.
 */
await signVoucher(numberToHex(1, { size: 32 }), { label: "", holder: zeroAddress, deadline: 0n });
normalize("신");

const app = createApp(chainReader, (env) => cloudflareImages(env.IMAGES));

/** The times in wrangler.jsonc. Each run has 10 ms of CPU, so every job has a time of its own. */
const HOLDERS = "*/10 * * * *";
const NAMES = "5,15,25,35,45,55 * * * *";
const SEATS = "2,12,22,32,42,52 * * * *";
const DAILY = "17 3 * * *";

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    const db = drizzle(env.DB);
    switch (controller.cron) {
      case HOLDERS:
        await followTransfers(env.DB, chainReader);
        break;
      case NAMES:
        await followEns(db, chainReader);
        break;
      case SEATS:
        await keepSeats(env);
        break;
      case DAILY: {
        // Drop what has expired: sessions, nonces, the rest of given-up names, and look counts
        // of earlier months.
        const now = new Date();
        await db.batch([
          db.delete(sessions).where(lt(sessions.expiresAt, now)),
          db.delete(nonces).where(lt(nonces.expiresAt, now)),
          db.delete(givenUpNames).where(lt(givenUpNames.freeAt, now)),
          db.delete(lookCounts).where(lt(lookCounts.period, now.toISOString().slice(0, 7))),
        ]);
        break;
      }
      default:
        throw new Error(`No job runs at ${controller.cron}`);
    }
  },
} satisfies ExportedHandler<Env>;
