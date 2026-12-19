import { applyD1Migrations, env } from "cloudflare:test";
import type { Env as ApiEnv } from "../src/env.ts";

declare global {
  namespace Cloudflare {
    interface Env extends ApiEnv {
      MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
    }
  }
}

await applyD1Migrations(env.DB, env.MIGRATIONS);
