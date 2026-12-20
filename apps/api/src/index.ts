import { lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createApp } from "./app.ts";
import { chainReader } from "./chain.ts";
import { nonces, sessions } from "./db/schema.ts";
import type { Env } from "./env.ts";
import { followTransfers } from "./gods/owners.ts";
import { photonImages } from "./gods/photon.ts";

const app = createApp(chainReader, photonImages);
const DAILY = "17 3 * * *";

export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    const db = drizzle(env.DB);
    if (controller.cron === DAILY) {
      // Drop sessions and nonces that have expired.
      const now = new Date();
      await db.batch([
        db.delete(sessions).where(lt(sessions.expiresAt, now)),
        db.delete(nonces).where(lt(nonces.expiresAt, now)),
      ]);
    } else {
      // Every ten minutes: copy new holders from the chain.
      await followTransfers(env.DB, chainReader);
    }
  },
} satisfies ExportedHandler<Env>;
