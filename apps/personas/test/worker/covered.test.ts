import { reset } from "cloudflare:test";
import type { Actor, Viewer } from "@gaiaprotocol/personas/backstage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fallAsleep, get, inside, person, say, setUp, stage, visitor } from "./people.ts";
import { listen, send } from "./photo.ts";

beforeEach(() => setUp());
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

/** Everything in the test that somebody wrote. None of it may reach a covered account. */
const WORDS = {
  post: "Words of a post",
  proclaimed: "Words a god proclaims",
  answer: "Words that answer",
  quote: "Words about words",
  to: "Words to Gaia",
  caption: "Words under a photo",
  tag: "wordytag",
  about: "Words about themselves",
};

/** Everything that the server answers to someone who looks at all there is. */
async function lookAround(who: Viewer | Actor, others: Actor[], codes: string[]) {
  const all: unknown[] = [];
  const add = async (answer: Promise<unknown>) => void all.push(await answer);
  await add(stage().standing(who));
  for (const feed of ["for-you", "following"] as const)
    await add(stage().timeline(who, feed, null));
  await add(stage().timeline(who, "for-you", `t${Date.now() + 1_000}`));
  await add(stage().trends(who));
  for (const tag of [WORDS.tag, "x"]) await add(stage().tagged(who, tag, null));
  await add(stage().bookmarks(who, null));
  await add(stage().alerts(who, null));
  await add(stage().suggestions(who));
  await add(stage().blocked(who));
  await add(stage().numbers());
  for (const { account } of others) {
    await add(stage().dossier(who, account));
    for (const shelf of ["posts", "replies", "photos"] as const)
      await add(stage().shelf(who, account, shelf, null));
    for (const which of ["following", "followers"] as const)
      await add(stage().circle(who, account, which, null));
  }
  for (const code of codes) await add(stage().conversation(who, code, null));
  return JSON.stringify(all);
}

/** People who write in every way there is, and what they wrote. */
async function busy(gaia: Actor) {
  const [ana, ben, cy] = [person(), person(), person()];
  const own = await say(gaia, "Hello from Gaia");
  await get(stage().setUp(ana, { about: WORDS.about }));
  const first = await say(ana, `${WORDS.post} #${WORDS.tag}`);
  await inside((it) => {
    const id = it["store"].personWith(ana.account)?.id ?? 0;
    it["store"]["run"]("UPDATE people SET wrote_at = 1 WHERE id = ?", id);
  });
  const photo = await send(ana);
  const posts = [
    first,
    await say(ana, WORDS.caption, { photo }),
    await say(ben, WORDS.answer, { answers: first.code }),
    await say(ben, WORDS.quote, { quotes: first.code }),
    await say(cy, `${WORDS.proclaimed}`, { proclaimed: true }),
    await say(cy, { text: `${WORDS.to} @gaia`, names: [gaia.account] }),
    await say(ben, `#${WORDS.tag}`),
    await say(cy, `#${WORDS.tag}`),
  ];
  await get(stage().pin(ana, first.code, true));
  await get(stage().mark(ben, own.code, "laurel", true));
  await get(stage().mark(ben, own.code, "encore", true));
  await get(stage().mark(cy, first.code, "encore", true));
  await get(stage().follow(cy, gaia.account, true));
  await get(stage().follow(gaia, ana.account, true));
  return { people: [ana, ben, cy], own, posts, photo };
}

const expectNoWords = (all: string, photo: string) => {
  for (const words of Object.values(WORDS)) expect(all).not.toContain(words);
  // Nor what leads to a photo.
  expect(all).not.toContain(photo);
  expect(all).not.toContain("personas-photos");
};

describe("a covered account", () => {
  it("never gets what others write, whichever way it asks", async () => {
    const gaia = person({ official: true, covered: true });
    const live = await listen(gaia);
    const { people, own, posts, photo } = await busy(gaia);
    const codes = [own, ...posts].map(({ code }) => code);
    const look = () => lookAround(gaia, people, codes);

    const all = await look();
    expectNoWords(all, photo);
    expect(all).toContain("Hello from Gaia");
    // The same after the timeline has slept, and from a device that was not covered so far.
    await fallAsleep();
    expectNoWords(await look(), photo);
    expectNoWords(await lookAround({ ...gaia, covered: false }, people, codes), photo);
    // Nor does it hear any.
    expectNoWords(live.heard.join(), photo);

    // It does see that something is going on.
    const { items } = await get(stage().shelf(gaia, people[0]?.account ?? "", "posts", null));
    const { post } = items.find(({ post: { covered } }) => covered?.photo) ?? {};
    expect(post).toMatchObject({ covered: { length: WORDS.caption.length, photo: true } });
    const dossier = await get(stage().dossier(gaia, people[0]?.account ?? ""));
    expect(dossier).toMatchObject({ about: null, aboutLength: WORDS.about.length });

    // Everyone else gets all of it.
    const seen = await lookAround(visitor(), people, codes);
    for (const words of Object.values(WORDS)) expect(seen).toContain(words);
    expect(seen).toContain(`personas-photos.gaia.cc/${photo}`);
  });

  it("gets nothing on a covered browser either, whoever is signed in there", async () => {
    const gaia = person({ official: true, covered: true });
    const { people, own, posts, photo } = await busy(gaia);
    const codes = [own, ...posts].map(({ code }) => code);
    expectNoWords(await lookAround(visitor({ covered: true }), people, codes), photo);
    const other = person({ covered: true });
    expectNoWords(await lookAround(other, people, codes), photo);
  });

  it("cannot do anything with what it cannot see", async () => {
    const gaia = person({ official: true, covered: true });
    const ana = person();
    const { code } = await say(ana, WORDS.post);
    for (const mark of ["laurel", "encore", "bookmark"] as const)
      await expect(get(stage().mark(gaia, code, mark, true))).rejects.toThrow("not there");
    await expect(get(stage().report(gaia, code, "hate"))).rejects.toThrow("not there");
    await expect(say(gaia, "About that", { quotes: code })).rejects.toThrow("cannot do this");
    await expect(say(gaia, "About that", { answers: code })).rejects.toThrow("cannot do this");
  });

  it("takes no answers and no quotes, because it could not read them", async () => {
    const gaia = person({ official: true, covered: true });
    const ana = person();
    const own = await say(gaia, "News", { audience: "all" });
    expect(own.audience).toBe("nobody");
    const { post } = await get(stage().conversation(ana, own.code, null));
    expect(post.answerable).toBe(false);
    await expect(say(ana, "Hi", { answers: own.code })).rejects.toThrow("do not take answers");
    await expect(say(ana, "Look", { quotes: own.code })).rejects.toThrow("cannot be quoted");
    await get(stage().mark(ana, own.code, "laurel", true));
    await say(gaia, "More news", { answers: own.code });
  });

  it("stays covered with another account that has a wallet of it", async () => {
    const gaia = person({ covered: true });
    await say(gaia, "Hello from Gaia");
    const { code } = await say(person(), WORDS.post);
    const back = person({ wallets: ["a new one", ...gaia.wallets] });
    await say(back, "It is me");
    const answer = JSON.stringify(await stage().conversation(back, code, null));
    expect(answer).not.toContain(WORDS.post);
  });

  it("stays covered in every browser, also when it never did anything but read", async () => {
    const ana = person();
    await say(ana, WORDS.post);
    const reader = person();
    const line = await listen(reader);
    expect(JSON.stringify(await get(stage().timeline(reader, "for-you", null)))).toContain(
      WORDS.post,
    );
    // Someone who runs Gaia was signed in on this browser once.
    expect(await get(stage().standing({ ...reader, covered: true }))).toMatchObject({
      covered: true,
    });
    await stage().cover(reader.account);
    await fallAsleep();
    // And this is another one.
    expect(await get(stage().standing(reader))).toMatchObject({ covered: true });
    expect(await stage().timeline(reader, "for-you", null)).toMatchObject({ covered: true });
    expect(JSON.stringify(await get(stage().timeline(reader, "for-you", null)))).not.toContain(
      WORDS.post,
    );
    await say(reader, "My own words");
    expect(await inside((it) => it["store"].personWith(reader.account)?.covered)).toBe(1);
    line.close();
  });

  it("is covered from the moment that one of its wallets turns out to be Gaia's", async () => {
    const census = { madeAt: Date.now(), sessions: ["first"], rehearsal: false };
    for (const tell of [
      (account: string) => stage().cover(account),
      // And should that get lost on the way, ten minutes later.
      (account: string) => stage().compare({ ...census, ours: [account] }),
    ]) {
      const one = person();
      await say(one, "Hello");
      const { code } = await say(person(), WORDS.post);
      const live = await listen(one);
      await tell(one.account);
      expect(await live.rest()).toEqual([{ t: "again" }]);
      expect(live.isOpen()).toBe(false);
      const answer = JSON.stringify(await stage().conversation(one, code, null));
      expect(answer).not.toContain(WORDS.post);
      await tell(one.account);
    }
    await stage().cover("nobody");
  });
});

describe("the database and the bucket", () => {
  it("have nothing in them that anyone could read", async () => {
    const { photo } = await busy(person({ official: true, covered: true }));
    const everything = await inside((_, { storage: { sql } }) =>
      sql
        .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'")
        .toArray()
        .filter(({ name }) => !name.startsWith("_cf_"))
        .flatMap(({ name }) => [...sql.exec(`SELECT * FROM "${name}"`).raw()].flat())
        .map((value) =>
          value instanceof ArrayBuffer ? new TextDecoder("latin1").decode(value) : String(value),
        )
        .join("\n"),
    );
    for (const words of Object.values(WORDS)) expect(everything).not.toContain(words);
    const { env } = await import("cloudflare:workers");
    const file = await (await env.PHOTOS.get(photo))?.arrayBuffer();
    expect(file?.byteLength).toBeGreaterThan(30);
    expect(new TextDecoder("latin1").decode(file)).not.toContain("pixels");
  });
});

describe("the log", () => {
  it("never says what people wrote, whatever goes wrong", async () => {
    const said: unknown[] = [];
    for (const how of ["log", "info", "warn", "error"] as const)
      vi.spyOn(console, how).mockImplementation((...args: unknown[]) => void said.push(args));
    const boom = async () => {
      throw new Error(`Could not judge "${WORDS.post}"`);
    };
    await setUp({ text: boom, photo: boom });
    await expect(say(person(), WORDS.post)).rejects.toThrow("does not work at the moment");
    await setUp();
    const { code } = await say(person(), WORDS.post);
    await inside((it) =>
      it["store"]["run"]("UPDATE posts SET body = x'01ff' WHERE code = ?", code),
    );
    const { post } = await get(stage().conversation(visitor(), code, null));
    expect(post.text).toBe("This post cannot be read any more.");
    vi.restoreAllMocks();
    expect(said.length).toBeGreaterThan(0);
    expect(JSON.stringify(said)).not.toContain(WORDS.post);
  });
});

describe("the rehearsal", () => {
  const ours = () => person({ rehearsal: true, covered: true, official: true });

  it("covers nothing while only Gaia's own people can come in", async () => {
    const [ana, ben] = [ours(), ours()];
    const { code } = await say(ana, WORDS.post);
    const { post } = await get(stage().conversation(ben, code, null));
    expect(post).toMatchObject({ text: WORDS.post, answerable: true });
    await say(ben, WORDS.answer, { answers: code });
    expect(await get(stage().standing(ben))).toMatchObject({ covered: false });
  });

  it("ends for good when anyone else looks", async () => {
    const [ana, ben] = [ours(), ours()];
    const { code } = await say(ana, WORDS.post);
    await say(ben, "Hello");
    const live = await listen(ben);
    await get(stage().standing(visitor()));
    expect(await live.rest()).toEqual([{ t: "again" }]);
    for (let i = 0; i < 2; i++) {
      const answer = JSON.stringify(await stage().conversation(ben, code, null));
      expect(answer).not.toContain(WORDS.post);
      await fallAsleep();
    }
  });
});
