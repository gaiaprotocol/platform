import { lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { createApp } from "./app.ts";
import { nonces, sessions } from "./db/schema.ts";
import type { Env } from "./env.ts";

const app = createApp();

export default {
  fetch: app.fetch,
  /** Once a day: drop sessions and nonces that have expired. */
  async scheduled(_controller, env) {
    const db = drizzle(env.DB);
    const now = new Date();
    await db.batch([
      db.delete(sessions).where(lt(sessions.expiresAt, now)),
      db.delete(nonces).where(lt(nonces.expiresAt, now)),
    ]);
  },
} satisfies ExportedHandler<Env>;
