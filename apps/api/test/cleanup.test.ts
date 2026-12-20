import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { expect, it } from "vitest";
import { lookCounts } from "../src/db/schema.ts";
import worker from "../src/index.ts";

const db = drizzle(env.DB);

it("drops look counts of earlier months every day", async () => {
  const month = new Date().toISOString().slice(0, 7);
  await db.insert(lookCounts).values([
    { period: "2000-01", scope: "all", count: 5 },
    { period: "2000-01-31", scope: "42", count: 2 },
    { period: month, scope: "all", count: 3 },
    { period: `${month}-01`, scope: "42", count: 1 },
  ]);
  const controller = { cron: "17 3 * * *", scheduledTime: Date.now(), noRetry() {} };
  await worker.scheduled(controller, env);
  const left = await db.select({ period: lookCounts.period }).from(lookCounts);
  expect(left.map((row) => row.period).toSorted()).toEqual([month, `${month}-01`]);
});
