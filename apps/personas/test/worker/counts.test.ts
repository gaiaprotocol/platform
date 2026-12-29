import { env } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import type { Actor, Viewer } from "@gaiaprotocol/personas/backstage";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fallAsleep,
  get,
  inside,
  person,
  report,
  setUp,
  stage,
  timeline,
  visitor,
} from "./people.ts";
import { jpeg, upload } from "./photo.ts";

/*
 * The server counts as it goes, because counting anew would read too much. So here people do
 * whatever comes to mind, in an order that nobody would think of, and after each step everything is
 * counted anew. A run is always the same for its number. To look for longer, raise these two.
 */
const RUNS = 12;
const STEPS = 250;

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

/** What should be empty, always. */
const WRONG = {
  replies: `SELECT id, replies, (SELECT count(*) FROM posts AS a WHERE a.parent = p.id AND a.state = '')
    AS n FROM posts AS p WHERE replies <> n`,
  encores: `SELECT id, encores, (SELECT count(*) FROM encores WHERE post = p.id)
    + (SELECT count(*) FROM posts AS q WHERE q.quote = p.id AND q.state = '') AS n
    FROM posts AS p WHERE encores <> n`,
  laurels: `SELECT id, laurels, (SELECT count(*) FROM laurels WHERE post = p.id) AS n
    FROM posts AS p WHERE laurels <> n`,
  "laurels of someone": `SELECT id, laurels,
    (SELECT coalesce(sum(laurels), 0) FROM posts WHERE person = p.id AND state = '') AS n
    FROM people AS p WHERE laurels <> n AND erased_at IS NULL`,
  followers: `SELECT id, followers, (SELECT count(*) FROM follows WHERE followed = p.id) AS n
    FROM people AS p WHERE followers <> n`,
  following: `SELECT id, following, (SELECT count(*) FROM follows WHERE person = p.id) AS n
    FROM people AS p WHERE following <> n`,
  posts: `SELECT id, posts, (SELECT count(*) FROM posts WHERE person = p.id AND state <> 'gone') AS n
    FROM people AS p WHERE posts <> n AND erased_at IS NULL`,
  "bytes of photos": `SELECT value, (SELECT coalesce(sum(bytes), 0) FROM photos) AS n
    FROM kept WHERE key = 'photo-bytes' AND value <> n`,
  "something of a post that is gone": `SELECT id FROM posts WHERE state = 'gone'
    AND (body IS NOT NULL OR photo IS NOT NULL OR quote IS NOT NULL OR length > 0)`,
  "tags of a post that is gone": `SELECT * FROM tags JOIN posts ON posts.id = tags.post
    WHERE posts.state = 'gone'`,
  "names of tags that nobody uses":
    "SELECT * FROM tag_names WHERE tag NOT IN (SELECT tag FROM tags)",
  "cases about nothing": `SELECT * FROM cases JOIN posts ON posts.id = cases.post
    WHERE posts.state = 'gone'`,
  "posts held for no reason": `SELECT id FROM posts WHERE state = 'held'
    AND id NOT IN (SELECT post FROM cases)
    AND id NOT IN (SELECT post FROM claims WHERE state = 'held')`,
  "claims that wait for nothing": `SELECT * FROM claims WHERE state = 'waiting'
    AND post NOT IN (SELECT post FROM cases)`,
  "claims that hold nothing": `SELECT * FROM claims JOIN posts ON posts.id = claims.post
    WHERE claims.state = 'held' AND posts.state <> 'held'`,
};

const countAnew = () =>
  inside((_, { storage: { sql } }) =>
    Object.entries(WRONG).flatMap(([what, query]) => {
      const rows = [...sql.exec(query)];
      return rows.length ? [`${what}: ${JSON.stringify(rows[0])}`] : [];
    }),
  );

/** What someone may do, and how often it comes up. */
const DEEDS = {
  post: 2,
  answer: 2,
  quote: 1,
  "quote in an answer": 1,
  "take back": 1,
  laurel: 1,
  "no laurel": 1,
  encore: 1,
  "no encore": 1,
  bookmark: 1,
  follow: 1,
  unfollow: 1,
  block: 1,
  report: 2,
  hide: 1,
  show: 1,
  claim: 1,
  object: 1,
  leave: 1,
  "shut out": 1,
  "let in": 1,
  photo: 1,
  about: 1,
  pin: 1,
  sweep: 1,
  cover: 1,
  // These happen by themselves.
  alarm: 2,
  "a day": 1,
  sleep: 1,
};
type Deed = keyof typeof DEEDS;
const LIKELY = (Object.entries(DEEDS) as [Deed, number][]).flatMap(([deed, often]) =>
  Array<Deed>(often).fill(deed),
);

async function run(seed: number) {
  let state = seed;
  const chance = () => (state = (state * 1_664_525 + 1_013_904_223) % 2 ** 32) / 2 ** 32;
  const pick = <T>(list: readonly T[]): T => list[Math.floor(chance() * list.length)] as T;

  const judge = {
    text: async (text: string) => (text.includes("BAD") ? "bad" : "ok") as "ok" | "bad",
  };
  await setUp(judge);
  vi.useFakeTimers({ toFake: ["Date"] });
  let now = Date.now();
  const gaia = person();
  const everyone = [gaia, ...Array.from({ length: 6 }, () => person())];
  const posts: { code: string; by: Actor }[] = [];
  /** Those that are in no post so far, by who sent them, and all that others than Gaia sent. */
  const photos = new Map<string, string[]>();
  const photosOfOthers: string[] = [];
  let isCovered = false;
  /** Most of what they try is not possible, and that is fine. */
  const attempt = (work: Promise<unknown>) => work.catch(() => undefined);

  const deed = async (what: Deed, step: number) => {
    const who = pick(everyone);
    const some = posts.length ? pick(posts) : undefined;
    const mark = who === gaia ? "OWN" : "MARK";
    const write = async (more: object) => {
      const theirs = photos.get(who.account) ?? [];
      const photo = chance() < 0.4 ? theirs.pop() : undefined;
      const text = `${mark} ${chance() < 0.15 ? "BAD" : ""} ${step} #${mark}tag${step % 5}`;
      const draft = { id: crypto.randomUUID(), text, ...(photo ? { photo } : {}), ...more };
      const actor = { ...who, covered: who === gaia && isCovered };
      // What breaks the rules only shows later, as if the AI had been wrong at first.
      await setUp();
      const answer = await stage().write(actor, draft, [pick(everyone).account]);
      if (answer.ok) posts.push({ code: answer.value.code, by: who });
      await setUp(judge);
    };
    switch (what) {
      case "post":
        return write({});
      case "photo": {
        // Nobody has to wait for a day here.
        await inside((it) =>
          it["store"]["run"]("UPDATE people SET wrote_at = 1 WHERE wrote_at IS NOT NULL"),
        );
        const { id } = (await (await upload(who, jpeg())).json()) as { id?: string };
        if (!id) return;
        photos.set(who.account, [...(photos.get(who.account) ?? []), id]);
        if (who !== gaia) photosOfOthers.push(id);
        return;
      }
      case "about":
        return attempt(get(stage().setUp(who, { about: `${mark}about` })));
      case "follow":
      case "unfollow":
        return attempt(get(stage().follow(who, pick(everyone).account, what === "follow")));
      case "block":
        return attempt(get(stage().block(who, pick(everyone).account, chance() < 0.3)));
      case "leave":
        return chance() < 0.1 ? stage().erase(who.account) : undefined;
      case "shut out":
      case "let in":
        if (chance() < 0.12)
          await attempt(get(stage().shutOut(1 + Math.floor(chance() * 7), what === "shut out")));
        return;
      case "alarm":
        return runDurableObjectAlarm(timeline());
      case "a day":
        now += DAY * (chance() < 0.1 ? 31 : 1);
        vi.setSystemTime(now);
        return runDurableObjectAlarm(timeline());
      case "sleep":
        return fallAsleep(judge);
      case "cover":
        if (chance() > 0.2) return;
        isCovered = true;
        return stage().cover(gaia.account);
    }
    if (!some) return;
    switch (what) {
      case "answer":
        return write({ answers: some.code });
      case "quote":
        return write({ quotes: some.code });
      case "quote in an answer":
        return write({ quotes: some.code, answers: pick(posts).code });
      case "take back":
        return attempt(get(stage().takeBack(some.by, some.code)));
      case "laurel":
      case "encore":
      case "bookmark":
        return attempt(get(stage().mark(who, some.code, what, true)));
      case "no laurel":
        return attempt(get(stage().mark(who, some.code, "laurel", false)));
      case "no encore":
        return attempt(get(stage().mark(who, some.code, "encore", false)));
      case "report":
        return attempt(report(who, some.code));
      case "hide":
      case "show":
        return chance() < 0.4 ? attempt(get(stage().hide(some.code, what === "hide"))) : undefined;
      case "claim":
        return attempt(get(stage().claim(some.code, "private", `place ${step}`)));
      case "object":
        return attempt(get(stage().object(some.by, some.code)));
      case "pin":
        return attempt(get(stage().pin(some.by, some.code, true)));
      case "sweep":
        return attempt(get(stage().sweep(who, some.code, true)));
    }
  };

  for (let step = 0; step < STEPS; step++) {
    now += Math.floor(chance() * HOUR);
    vi.setSystemTime(now);
    const what = pick(LIKELY);
    await deed(what, step);
    expect(await countAnew(), `run ${seed}, step ${step}: ${what}`).toEqual([]);
  }

  // The bucket has the files of the photos that there are, and no others.
  const rows = await inside((it) =>
    it["store"]["all"]<{ id: string }>("SELECT id FROM photos ORDER BY id").map(({ id }) => id),
  );
  await vi.waitFor(async () =>
    expect((await env.PHOTOS.list()).objects.map(({ key }) => key).toSorted()).toEqual(rows),
  );

  // And whatever happened, whoever is covered gets no word of others.
  const lookAround = async (viewer: Viewer) => {
    const all: unknown[] = [
      await stage().timeline(viewer, "for-you", null),
      await stage().timeline(viewer, "for-you", `t${now + 1_000}`),
      await stage().timeline(viewer, "following", null),
      await stage().trends(viewer),
      await stage().tagged(viewer, "MARKtag1", null),
      await stage().bookmarks(viewer, null),
      await stage().alerts(viewer, "all", null),
    ];
    for (const { account } of everyone) {
      all.push(await stage().dossier(viewer, account));
      for (const shelf of ["posts", "replies", "photos"] as const)
        all.push(await stage().shelf(viewer, account, shelf, null));
    }
    for (const { code } of posts) all.push(await stage().conversation(viewer, code, null));
    return JSON.stringify(all);
  };
  const seen = await lookAround({ ...visitor({ covered: true }), account: gaia.account });
  expect(seen).not.toMatch(/MARK|marktag/);
  for (const id of photosOfOthers) expect(seen).not.toContain(id);
  // The browser is covered for whoever sits there, so it does not get the words of Gaia either.
  expect(await lookAround(visitor({ covered: true }))).not.toMatch(/OWN|MARK|personas-photos/);
  return { posts: posts.length, isSeen: (await lookAround(visitor())).includes("MARK") };
}

describe("whatever people do", () => {
  it.each(Array.from({ length: RUNS }, (_, n) => n + 1))(
    "leaves every count right, and no word where it does not belong (run %i)",
    async (seed) => {
      const { posts, isSeen } = await run(seed);
      expect(posts).toBeGreaterThan(5);
      expect(isSeen).toBe(true);
    },
    30_000,
  );
});
