import { env } from "cloudflare:test";
import { drizzle } from "drizzle-orm/d1";
import { expect, it, vi } from "vitest";
import { chainReader } from "../src/chain.ts";
import { jobs } from "../src/db/schema.ts";
import { OWNERS_JOB } from "../src/gods/owners.ts";
import worker from "../src/index.ts";
import config from "../wrangler.jsonc?raw";
import { fakeHall, fakeStage } from "./browser.ts";

const { binding } = fakeHall();
const stage = fakeStage();
const run = (cron: string) =>
  worker.scheduled(
    { cron, scheduledTime: Date.now(), noRetry() {} },
    { ...env, VALHALLA: binding as never, PERSONAS: stage as never },
  );

it("has a job for every time in wrangler.jsonc, and for no other", async () => {
  const crons = JSON.parse(/"crons":\s*(\[[^\]]*\])/.exec(config)?.[1] ?? "[]") as string[];
  expect(crons).toHaveLength(4);
  await drizzle(env.DB).insert(jobs).values({ name: OWNERS_JOB, block: 5, finishedAt: new Date() });
  const transfersAfter = vi.spyOn(chainReader, "transfersAfter");
  transfersAfter.mockResolvedValue({ transfers: [], block: 5n });
  for (const cron of crons) await run(cron);
  expect(transfersAfter).toHaveBeenCalledOnce();
  expect(binding.compare).toHaveBeenCalledOnce();
  expect(stage.compare).toHaveBeenCalledOnce();
  await expect(run("0 0 1 1 *")).rejects.toThrow("No job");
});
