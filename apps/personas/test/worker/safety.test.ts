import { env } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import type { Actor, Answer } from "@gaiaprotocol/personas/backstage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fallAsleep,
  get,
  inside,
  person,
  read,
  report,
  say,
  setUp,
  stage,
  timeline,
  visitor,
} from "./people.ts";
import { jpeg, send, upload } from "./photo.ts";

const DAY = 24 * 60 * 60_000;

beforeEach(() => setUp());
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const ring = () => runDurableObjectAlarm(timeline());
const stateOf = async (code: string, who: Parameters<ReturnType<typeof stage>["report"]>[0]) =>
  (await get(stage().conversation(who, code, null))).post.gone;
/** Someone who posted for the first time long ago, and can post photos. */
async function regular(about: Partial<Actor> = {}) {
  const who = person(about);
  await say(who, "Hi");
  await inside((it) =>
    it["store"]["run"]("UPDATE people SET wrote_at = 1 WHERE account = ?", who.account),
  );
  return who;
}

describe("the AI", () => {
  it("keeps what breaks the rules from being posted", async () => {
    await setUp({ text: async (text) => (text.includes("cruel") ? "bad" : "ok") });
    const ana = person();
    await expect(say(ana, "Something cruel")).rejects.toMatchObject({ status: 422 });
    await say(ana, "Something kind");
    expect(await read(visitor())).toEqual(["Something kind"]);
    const everything = await inside((it) => it["store"].countPosts(0));
    expect(everything).toBe(1);
  });

  it("has to answer, or nothing is posted", async () => {
    await setUp({ text: () => Promise.reject(new Error("down")) });
    await expect(say(person(), "Hello")).rejects.toMatchObject({ status: 503 });
    expect(await read(visitor())).toEqual([]);
  });

  it("does not bring back someone who left while it was looking", async () => {
    const ana = person();
    await say(ana, "Hi");
    const leave = async () => {
      await stage().erase(ana.account);
      await ring();
      return "ok" as const;
    };
    await setUp({ text: leave });
    await expect(say(ana, "One last thing")).rejects.toMatchObject({ status: 409 });
    expect(await read(visitor())).toEqual([]);
    // The same for what they say about themselves.
    await setUp();
    await say(ana, "Here again");
    await setUp({ text: leave });
    await expect(get(stage().setUp(ana, { about: "Me" }))).rejects.toMatchObject({ status: 409 });
    expect(await inside((it) => it["store"].personWith(ana.account))).toMatchObject({
      about: null,
      erased_at: expect.any(Number),
    });
  });

  it("does not let anything through that changed in the meantime", async () => {
    const [ana, ben] = [person(), person()];
    const top = await say(ana, "Top");
    await setUp({
      text: async () => {
        await get(stage().takeBack(ana, top.code));
        return "ok";
      },
    });
    await expect(say(ben, "An answer", { answers: top.code })).rejects.toThrow("not there");
  });
});

describe("photos", () => {
  it("are locked in the bucket, and their key comes with the post", async () => {
    const ana = await regular();
    const photo = await send(ana, jpeg(1_000, 500, "what is in it"));
    const post = await say(ana, "Look", { photo });
    expect(post.photo).toMatchObject({
      url: `https://personas-photos.gaia.cc/${photo}`,
      width: 1_000,
      height: 500,
    });
    // The way the app opens it.
    const file = new Uint8Array((await (await env.PHOTOS.get(photo))?.arrayBuffer()) ?? []);
    const raw = Uint8Array.from(
      atob((post.photo?.key ?? "").replaceAll("-", "+").replaceAll("_", "/")),
      (letter) => letter.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: file.subarray(0, 12) },
      key,
      file.subarray(12),
    );
    expect(new TextDecoder().decode(opened)).toContain("what is in it");
    const { items } = await get(stage().shelf(visitor(), ana.account, "photos", null));
    expect(items.map((entry) => entry.post.code)).toEqual([post.code]);

    await get(stage().takeBack(ana, post.code));
    await vi.waitFor(async () => expect(await env.PHOTOS.get(photo)).toBeNull());
    expect(await inside((it) => it["store"].photoBytes())).toBe(0);
  });

  it("belong to one post of whoever sent them", async () => {
    const [ana, ben] = [await regular(), await regular()];
    const photo = await send(ana);
    await expect(say(ben, "Mine", { photo })).rejects.toThrow("not there any more");
    await say(ana, "Mine", { photo });
    await expect(say(ana, "Again", { photo })).rejects.toThrow("not there any more");
  });

  it("are for those who have been here for a day", async () => {
    const ana = person();
    expect((await get(stage().standing(ana))).you?.photosFrom).toBeNull();
    expect((await upload(ana)).status).toBe(403);
    await say(ana, "Hi");
    expect((await upload(ana)).status).toBe(403);
    const { you } = await get(stage().standing(ana));
    expect(you?.photosFrom).toBeGreaterThan(Date.now() + 0.9 * DAY);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + DAY + 1_000);
    expect((await upload(ana)).status).toBe(200);
    // Gaia itself does not have to wait.
    const gaia = person({ official: true, covered: true });
    await say(gaia, "Hi");
    expect((await upload(gaia)).status).toBe(200);
  });

  it("are refused when they are no photos, too large, or against the rules", async () => {
    const ana = await regular();
    expect((await upload(ana, new TextEncoder().encode("not a photo"))).status).toBe(415);
    expect((await upload(ana, jpeg(2_000, 100))).status).toBe(415);
    expect((await upload(ana, new Uint8Array(600_001))).status).toBe(413);
    await setUp({ photo: async () => "bad" });
    expect((await upload(ana)).status).toBe(422);
    await setUp({ photo: () => Promise.reject(new Error("down")) });
    expect((await upload(ana)).status).toBe(503);
    expect((await env.PHOTOS.list()).objects).toEqual([]);
    await setUp();
    for (let i = 0; i < 5; i++) await upload(ana);
    expect((await upload(ana)).status).toBe(429);
  });

  it("are deleted at night when the bucket did not do it at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await regular();
    const photo = await send(ana);
    const { code } = await say(ana, "Look", { photo });
    await inside((it) => {
      const { photos } = it as unknown as { photos: { delete: () => Promise<void> } };
      photos.delete = () => Promise.reject(new Error("down"));
    });
    await get(stage().takeBack(ana, code));
    expect(await inside((it) => it["store"].undeleted())).toMatchObject([{ ids: [photo] }]);
    expect(await env.PHOTOS.get(photo)).not.toBeNull();
    await fallAsleep();
    vi.setSystemTime(Date.now() + DAY);
    await ring();
    expect(await env.PHOTOS.get(photo)).toBeNull();
    expect(await inside((it) => it["store"].undeleted())).toEqual([]);
  });

  it("go after a day when nobody posts them", async () => {
    const ana = await regular();
    const [left, used] = [await send(ana), await send(ana)];
    await say(ana, "Look", { photo: used });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * DAY);
    await ring();
    await vi.waitFor(async () => expect(await env.PHOTOS.get(left)).toBeNull());
    expect(await env.PHOTOS.get(used)).not.toBeNull();
  });
});

describe("a report", () => {
  it("has the AI look at the post again, and hides it when it breaks the rules", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "Something cruel");
    await say(ben, "Hi");
    await setUp({ text: async () => "bad" });
    await report(ben, code, "hate");
    expect(await stateOf(code, visitor())).toBeUndefined();
    await ring();
    expect(await stateOf(code, visitor())).toBe("hidden");
    expect(await read(visitor())).toEqual(["Hi"]);
    // Its writer still sees it, and hears why.
    const { post } = await get(stage().conversation(ana, code, null));
    expect(post).toMatchObject({ text: "Something cruel", gone: "hidden" });
    const { items } = await get(stage().alerts(ana, "all", null));
    expect(items.map(({ kind }) => kind)).toEqual(["hidden"]);
  });

  it("changes nothing when the post is fine, however often it comes", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const { code } = await say(ana, "Something odd");
    for (const who of [ben, cy]) await say(who, "Hi");
    const text = vi.fn(async () => "ok" as const);
    await setUp({ text });
    await report(ben, code, "other");
    await ring();
    await report(visitor(), code, "other");
    await report(cy, code, "other");
    await ring();
    expect(text).toHaveBeenCalledTimes(1);
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("of three people who hold a god hides a post without the AI, and without blame", async () => {
    const ana = person();
    const { code } = await say(ana, "Unpopular");
    const others = [person(), person(), person()];
    for (const who of others) await say(who, "Hi");
    for (const who of others.slice(0, 2)) await report(who, code, "other");
    // Those without a god can be anyone, any number of times.
    for (let i = 0; i < 5; i++) await report(visitor(), code, "other");
    expect(await stateOf(code, visitor())).toBeUndefined();
    await report(others[2] as Actor, code, "other");
    expect(await stateOf(code, visitor())).toBe("hidden");
    await say(ana, "I can still post");
  });

  it("counts for those who hold a god and never did anything else here", async () => {
    const { code } = await say(person(), "Unpopular");
    const readers = [person(), person(), person()];
    for (const who of readers.slice(0, 2)) {
      await report(who, code, "other");
      await report(who, code, "hate");
    }
    expect(await stateOf(code, visitor())).toBeUndefined();
    await report(readers[2] as Actor, code, "other");
    expect(await stateOf(code, visitor())).toBe("hidden");
    // Who they were is not written down.
    const kept = await inside((it) => JSON.stringify(it["store"]["all"]("SELECT * FROM reports")));
    for (const { account } of readers) expect(kept).not.toContain(account);
  });

  it("counts once for each god, whoever has it, and not for those whom Gaia shut out", async () => {
    const { code } = await say(person(), "Unpopular");
    const god = person().god;
    for (let i = 0; i < 4; i++) await report(person({ god }), code);
    expect(await stateOf(code, visitor())).toBeUndefined();
    const out = [person(), person(), person()];
    for (const who of out) {
      await say(who, "Hi");
      await get(stage().shutOut((await get(stage().dossier(who, who.account))).ref.id, true));
      await report(who, code);
    }
    expect(await stateOf(code, visitor())).toBeUndefined();
    await report(person(), code);
    await report(person(), code);
    expect(await stateOf(code, visitor())).toBe("hidden");
  });

  it("waits for the next day once the share of the AI is used up", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { code } = await say(person(), "Something cruel");
    const text = vi.fn(async () => "bad" as const);
    await setUp({ text });
    await inside((it) => it.meter["count"]("ai", 5_000));
    await report(person(), code, "hate");
    await ring();
    expect(text).not.toHaveBeenCalled();
    vi.setSystemTime(Date.now() + DAY);
    await ring();
    expect(await stateOf(code, visitor())).toBe("hidden");
  });

  it("by just anyone takes no more than half of the AI from those who write", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await regular();
    const { code } = await say(ana, "Look", { photo: await send(ana) });
    const { code: other } = await say(ana, "Fine");
    await inside((it) => it.meter["count"]("ai", 2_600));
    const text = vi.fn(async () => "ok" as const);
    await setUp({ text });
    // It does not hide a photo for a whole day either.
    await report(visitor(), code, "sexual");
    expect(await stateOf(code, visitor())).toBeUndefined();
    await ring();
    expect(text).not.toHaveBeenCalled();
    await report(person(), other);
    await ring();
    expect(text).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + DAY);
    await ring();
    expect(text).toHaveBeenCalledTimes(2);
  });

  it("puts a photo out of sight until the AI has looked at it", async () => {
    const ana = await regular();
    const { code } = await say(ana, "Look", { photo: await send(ana) });
    await report(visitor(), code, "sexual");
    expect(await stateOf(code, visitor())).toBe("hidden");
    await ring();
    expect(await stateOf(code, visitor())).toBeUndefined();
    await report(visitor(), code, "sexual");
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("waits while the AI does not answer, and is dropped in the end", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await regular();
    const { code } = await say(ana, "Look", { photo: await send(ana) });
    const photo = vi.fn(() => Promise.reject(new Error("down")));
    await setUp({ photo });
    await report(visitor(), code, "sexual");
    for (let i = 0; i < 6; i++) {
      await ring();
      vi.setSystemTime(Date.now() + 2 * DAY);
      if (i < 5) expect(await stateOf(code, visitor())).toBe("hidden");
    }
    expect(photo).toHaveBeenCalledTimes(6);
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("silences whoever breaks the rules three times in a week, for a week", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [person(), person()];
    await say(ben, "Hi");
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await say(ana, `Cruel ${i}`)).code);
    await setUp({ text: async (text) => (text.includes("Cruel") ? "bad" : "ok") });
    for (const code of codes) {
      await report(ben, code, "hate");
      await ring();
    }
    await expect(say(ana, "Sorry")).rejects.toThrow("cannot post for now");
    expect((await get(stage().standing(ana))).you?.mutedUntil).toBeGreaterThan(Date.now());
    // A new account with an old wallet is no way around it.
    const again = person({ wallets: ["another", ...ana.wallets] });
    await expect(say(again, "Me again")).rejects.toThrow("cannot post for now");
    vi.setSystemTime(Date.now() + 8 * DAY);
    await say(ana, "I am back");
  });
});

describe("a claim", () => {
  const claim = (code: string, place = "2001:db8::1") => stage().claim(code, "private", place);

  it("hides a post at once, for a month at most, and tells its writer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = person();
    const { code } = await say(ana, "She lives at…");
    const ticket = await get(claim(code));
    expect(await stateOf(code, visitor())).toBe("hidden");
    expect(await read(visitor())).toEqual([]);
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "held" });
    const { post } = await get(stage().conversation(ana, code, null));
    expect(post.held?.until).toBeGreaterThan(Date.now() + 29 * DAY);
    const { items } = await get(stage().alerts(ana, "all", null));
    expect(items.map(({ kind }) => kind)).toEqual(["held"]);
    // Nobody objects, so it does not come back.
    vi.setSystemTime(Date.now() + 31 * DAY);
    await ring();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "gone" });
    expect(await stateOf(code, visitor())).toBe("hidden");
  });

  it("ends when the writer objects and the AI agrees, and cannot be made again", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "Fair criticism");
    await say(ben, "Hi");
    const ticket = await get(claim(code));
    await expect(get(stage().object(ben, code))).rejects.toThrow("not there");
    await get(stage().object(ana, code));
    expect((await get(stage().conversation(ana, code, null))).post.held?.objected).toBe(true);
    await ring();
    expect(await stateOf(code, visitor())).toBeUndefined();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
    const second = await get(claim(code, "another place"));
    expect(await get(stage().claimed(second))).toMatchObject({ state: "kept" });
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("does not lose the objection when the AI has the post before it already", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "Fair criticism");
    await say(ben, "Hi");
    await report(ben, code, "other");
    const ticket = await get(claim(code));
    await get(stage().object(ana, code));
    await ring();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("that waits for the AI has its answer once that looked, for whatever reason", async () => {
    const people = Array.from({ length: 21 }, () => person());
    const codes = [];
    for (const [i, who] of people.entries()) codes.push((await say(who, `Post ${i}`)).code);
    for (const [i, code] of codes.slice(0, 20).entries()) await get(claim(code, `place ${i}`));
    const last = codes[20] ?? "";
    const text = vi.fn(async () => "ok" as const);
    await setUp({ text });
    await report(person(), last);
    const ticket = await get(claim(last, "somewhere"));
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "waiting" });
    await ring();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
    // And the AI does not look at the same post for everyone who says so.
    for (const place of ["here", "there"]) {
      const again = await get(claim(last, place));
      expect(await get(stage().claimed(again))).toMatchObject({ state: "kept" });
    }
    await ring();
    expect(text).toHaveBeenCalledTimes(1);
    // One that is hidden for someone already is so for the next one too.
    const joined = await get(claim(codes[0] ?? "", "somewhere else"));
    expect(await get(stage().claimed(joined))).toMatchObject({ state: "held" });
  });

  it("is answered anew when Gaia shows the post again", async () => {
    const { code } = await say(person(), "Fair criticism");
    const ticket = await get(claim(code));
    await get(stage().hide(code, true));
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "gone" });
    await get(stage().hide(code, false));
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("does not end by itself while the AI has not answered an objection", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = person();
    const { code } = await say(ana, "Fair criticism");
    const ticket = await get(claim(code));
    await setUp({ text: () => Promise.reject(new Error("down")) });
    await get(stage().object(ana, code));
    await ring();
    vi.setSystemTime(Date.now() + 31 * DAY);
    await setUp();
    await ring();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
    expect(await stateOf(code, visitor())).toBeUndefined();
  });

  it("stays when the AI sees it the same way", async () => {
    const ana = person();
    const { code } = await say(ana, "Her number is…");
    const ticket = await get(claim(code));
    await setUp({ text: async () => "bad" });
    await get(stage().object(ana, code));
    await ring();
    expect(await stateOf(code, visitor())).toBe("hidden");
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "gone" });
  });

  it("cannot be used to take everything away", async () => {
    const people = Array.from({ length: 6 }, () => person());
    const codes: string[] = [];
    for (const who of people)
      for (let i = 0; i < 4; i++) codes.push((await say(who, `Post ${i}`)).code);
    // Three a day from one place.
    for (const code of codes.slice(0, 3)) await get(claim(code));
    await expect(get(claim(codes[3] ?? ""))).rejects.toMatchObject({ status: 429 });
    for (const [i, code] of codes.slice(3, 20).entries()) await get(claim(code, `place ${i}`));
    // From here on the AI looks first.
    const ticket = await get(claim(codes[20] ?? "", "one more place"));
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "waiting" });
    expect(await stateOf(codes[20] ?? "", visitor())).toBeUndefined();
    await ring();
    expect(await get(stage().claimed(ticket))).toMatchObject({ state: "kept" });
  });

  it("needs a post", async () => {
    await expect(get(claim("nothing"))).rejects.toThrow("no such post");
    await expect(get(stage().claimed("nothing"))).rejects.toThrow("no such claim");
  });

  it("does not keep where it came from", async () => {
    const { code } = await say(person(), "Hello");
    await get(claim(code, "2001:db8::77"));
    const kept = await inside((_, { storage: { sql } }) =>
      JSON.stringify([...sql.exec("SELECT * FROM kept").raw()]),
    );
    expect(kept).not.toContain("2001:db8");
  });
});

describe("leaving", () => {
  it("takes back everything at once, and deletes it soon after", async () => {
    const [ana, ben] = [await regular(), person()];
    const photo = await send(ana);
    const { code } = await say(ana, "Mine", { photo });
    const other = await say(ben, "Ben's");
    await say(ana, "An answer", { answers: other.code });
    for (const mark of ["laurel", "encore"] as const)
      await get(stage().mark(ana, other.code, mark, true));
    await get(stage().follow(ana, ben.account, true));
    await get(stage().follow(ben, ana.account, true));
    await get(stage().setUp(ana, { about: "About me" }));

    await stage().erase(ana.account);
    expect(await read(visitor())).toEqual(["Ben's"]);
    expect(await stateOf(code, visitor())).toBe("taken back");
    expect(await get(stage().dossier(ben, ben.account))).toMatchObject({
      followers: 0,
      following: 0,
    });
    // Until that is done they cannot come back, or it would come back with them.
    await expect(say(ana, "Me again")).rejects.toThrow("still being deleted");
    await ring();
    const { post } = await get(stage().conversation(visitor(), other.code, null));
    expect(post).toMatchObject({ laurels: 0, encores: 0, replies: 0 });
    const left = await inside((it) =>
      it["store"]["all"]("SELECT body FROM posts WHERE body IS NOT NULL"),
    );
    expect(left).toHaveLength(1);
    await vi.waitFor(async () => expect(await env.PHOTOS.get(photo)).toBeNull());

    await say(ana, "A new beginning");
    expect(await get(stage().dossier(visitor(), ana.account))).toMatchObject({
      posts: 1,
      about: null,
      followers: 0,
    });
  });

  it("leaves no #tag that nobody else uses", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "#mine and #ours");
    await say(ben, "#ours");
    const names = () => inside((it) => it["store"]["count"]("SELECT count(*) AS n FROM tag_names"));
    expect(await names()).toBe(2);
    await get(stage().takeBack(ana, code));
    expect(await names()).toBe(1);
    await stage().erase(ben.account);
    await ring();
    expect(await names()).toBe(0);
  });

  it("takes back what they did a little at a time, and hides them at once", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "Hello");
    await say(ben, "Hi");
    await get(stage().mark(ben, code, "laurel", true));
    await inside((it) => {
      const { store } = it as unknown as { store: { run: (query: string) => void } };
      store.run(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 250)
        INSERT INTO posts (id, code, person, length, proclaimed, audience, laurels)
        SELECT i, 'code-' || i, 1, 0, 0, 'all', 1 FROM n`);
      store.run("INSERT INTO laurels SELECT 2, id, id, 1 FROM posts WHERE id <= 250");
      store.run("UPDATE people SET laurels = 251 WHERE id = 1");
    });
    await stage().erase(ben.account);
    expect((await get(stage().alerts(ana, "all", null))).items).toEqual([]);
    const total = async () => (await get(stage().dossier(visitor(), ana.account))).laurels;
    for (const left of [151, 51, 0]) {
      await expect(say(ben, "Me again")).rejects.toThrow("still being deleted");
      await ring();
      expect(await total()).toBe(left);
    }
    await say(ben, "Me again");
  });

  it("does not use up what others need for the day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = person();
    await say(ana, "Mine");
    await inside((it) => it.meter["count"]("written", 40_000));
    await stage().erase(ana.account);
    await ring();
    const left = "SELECT count(*) AS n FROM posts WHERE body IS NOT NULL";
    expect(await inside((it) => it["store"]["count"](left))).toBe(1);
    expect(await read(visitor())).toEqual([]);
    vi.setSystemTime(Date.now() + DAY);
    await ring();
    expect(await inside((it) => it["store"]["count"](left))).toBe(0);
  });

  it("goes on when Cloudflare has given up on the alarm", async () => {
    const ana = person();
    await say(ana, "Mine");
    await stage().erase(ana.account);
    await vi.waitFor(() =>
      inside(async (_, { storage }) => expect(await storage.getAlarm()).not.toBeNull()),
    );
    await inside((_, { storage }) => storage.deleteAlarm());
    await fallAsleep();
    // Anyone who looks at anything sets it again.
    await read(visitor());
    await vi.waitFor(async () => expect(await ring()).toBe(true));
    const left = "SELECT count(*) AS n FROM posts WHERE body IS NOT NULL";
    expect(await inside((it) => it["store"]["count"](left))).toBe(0);
  });

  it("leaves no trace of them after a while, unless something was decided about them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, cy, ben] = [person(), person(), person()];
    for (const who of [ana, cy, ben]) await say(who, "Hi");
    await get(stage().block(ben, cy.account, true));
    for (const who of [ana, cy]) await stage().erase(who.account);
    await ring();
    vi.setSystemTime(Date.now() + 91 * DAY);
    await ring();
    const everything = await inside((_, { storage: { sql } }) =>
      ["people", "wallets", "spending"].flatMap((table) =>
        [...sql.exec(`SELECT * FROM ${table}`).raw()].flat(),
      ),
    );
    expect(everything).not.toContain(ana.account);
    expect(everything).not.toContain(ana.wallets[0]);
    expect(everything).toContain(cy.account);
  });
});

describe("Gaia", () => {
  it("shuts someone out with every account they have, and lets them in again", async () => {
    const [ana, ben] = [person(), person()];
    await say(ana, "Hello");
    await say(ben, "Hi");
    const id = (await get(stage().dossier(visitor(), ana.account))).ref.id;
    await get(stage().shutOut(id, true));
    await ring();
    expect(await read(visitor())).toEqual(["Hi"]);
    await expect(say(ana, "But")).rejects.toThrow("shut this account out");
    const again = person({ wallets: ["another", ...ana.wallets] });
    await expect(say(again, "Me again")).rejects.toThrow("shut this account out");
    expect((await get(stage().standing(ana))).you?.shutOut).toBe(true);
    expect((await stage().numbers()).shutOut).toContainEqual({
      id,
      god: ana.god.id,
      at: expect.any(Number),
    });
    await get(stage().shutOut(id, false));
    await say(ana, "Thank you");
    await expect(get(stage().shutOut(9_999, true))).rejects.toThrow("nobody with this number");
  });

  it("can say that a post was hidden wrongly, and then nobody pays for it", async () => {
    const [ana, ben] = [person(), person()];
    const posts = [await say(ana, "One"), await say(ana, "Two"), await say(ana, "Three")];
    await say(ben, "Hi");
    await setUp({ text: async () => "bad" });
    for (const { code } of posts) await report(ben, code, "hate");
    await ring();
    await setUp();
    await expect(say(ana, "But")).rejects.toMatchObject({ status: 403 });
    await get(stage().hide(posts[0]?.code ?? "", false));
    await say(ana, "Thank you");
    expect((await stage().numbers()).hidden).toBe(2);
  });

  it("is not overruled by those who had a post hidden before", async () => {
    const { code } = await say(person(), "Unpopular");
    const others = [person(), person(), person()];
    const after = async (who: Actor) => {
      await report(who, code);
      return stateOf(code, visitor());
    };
    for (const who of others) await after(who);
    expect(await stateOf(code, visitor())).toBe("hidden");
    await get(stage().hide(code, false));
    for (const who of [...others, person(), person()]) expect(await after(who)).toBeUndefined();
    expect(await after(person())).toBe("hidden");
  });

  it("hides a post once, however often it is told to", async () => {
    const ana = person();
    const { code } = await say(ana, "Hello");
    for (let i = 0; i < 3; i++) await get(stage().hide(code, true));
    expect((await get(stage().alerts(ana, "all", null))).items).toHaveLength(1);
  });

  it("has posts that stay hidden deleted after a month, however many there are", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = person();
    await say(ana, "Hi");
    await inside((it) => {
      const { store } = it as unknown as { store: { run: (query: string) => void } };
      store.run(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 450)
        INSERT INTO posts (id, code, person, body, length, proclaimed, audience, state)
        SELECT i, 'code' || i, 1, x'00', 1, 0, 'all', 'hidden' FROM n`);
      store.run("INSERT INTO strikes SELECT id, 1, 1, 0 FROM posts WHERE state = 'hidden'");
    });
    const left = () =>
      inside((it) =>
        it["store"]["count"]("SELECT count(*) AS n FROM posts WHERE state = 'hidden'"),
      );
    for (const expected of [250, 50, 0]) {
      vi.setSystemTime(Date.now() + DAY);
      await ring();
      expect(await left()).toBe(expected);
    }
    vi.setSystemTime(Date.now() + DAY);
    await ring();
    expect(await inside((it) => it["store"]["count"]("SELECT count(*) AS n FROM strikes"))).toBe(0);
  });

  it("hides a post by its address, and shows it again", async () => {
    const { code } = await say(person(), "Hello");
    await get(stage().hide(code, true));
    expect(await stateOf(code, visitor())).toBe("hidden");
    await get(stage().hide(code, false));
    expect(await read(visitor())).toEqual(["Hello"]);
    await expect(get(stage().hide("nothing", true))).rejects.toThrow("no such post");
  });

  it("can close it for those without a god, or for new posts", async () => {
    const ana = person();
    await say(ana, "Hello");
    await stage().setSwitch("reading", false);
    await fallAsleep();
    await expect(read(visitor())).rejects.toMatchObject({ status: 503 });
    expect(await read(ana)).toEqual(["Hello"]);
    expect(await get(stage().standing(visitor()))).toMatchObject({ reading: false });
    await stage().setSwitch("reading", true);
    await stage().setSwitch("writing", false);
    await expect(say(ana, "More")).rejects.toThrow("no new posts at the moment");
    expect(await read(visitor())).toEqual(["Hello"]);
    await stage().setSwitch("writing", true);
    await say(ana, "More");
  });
});

describe("a day", () => {
  const useUp = (what: "written" | "read" | "ai", amount: number) =>
    inside((it) => it.meter["count"](what, amount));

  it("has a share for Personas, and what is left after it is for our other apps", async () => {
    const [ana, ben] = [person(), person()];
    const { code } = await say(ana, "Hello");
    await say(ben, "Hi");
    await useUp("written", 40_000);
    // It is written down, or sleep would be a way to get more.
    await fallAsleep();
    await expect(say(ana, "More")).rejects.toThrow("used up what it has for one day");
    await expect(get(stage().mark(ben, code, "laurel", true))).rejects.toThrow("used up");
    expect((await get(stage().standing(ana))).writing).toBe(false);
    // People can still read, take back what they wrote, report and block.
    expect(await read(visitor())).toHaveLength(2);
    await report(ben, code, "hate");
    await get(stage().block(ben, ana.account, true));
    await get(stage().takeBack(ana, code));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + DAY);
    await say(ana, "A new day");
  });

  it("ends for reading too, and for the AI", async () => {
    const ana = person();
    await say(ana, "Hello");
    await useUp("ai", 5_000);
    await expect(say(ana, "More")).rejects.toThrow("used up what it has for one day");
    await useUp("read", 2_000_000);
    await expect(read(visitor())).rejects.toMatchObject({ status: 503 });
  });

  it("takes as much to read once there is a lot as it does at first", async () => {
    const [me, busy] = [person(), person()];
    const { code } = await say(me, "Top");
    await say(busy, "Hi");
    await inside((it) => {
      const { store } = it as unknown as { store: { run: (query: string) => void } };
      // 1,000 people with 20,000 posts, some of them answers, and one who only answers.
      store.run(`WITH RECURSIVE n (i) AS (SELECT 10 UNION ALL SELECT i + 1 FROM n WHERE i < 1009)
        INSERT INTO people (id, account, god, official, covered, since, posts, followers)
        SELECT i, 'account-' || i, i, 0, 0, 1, 20, i % 97 FROM n`);
      store.run(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
        INSERT INTO posts (id, code, person, length, proclaimed, parent, audience)
        SELECT i * 100, 'code-' || i, 10 + i * 7 % 1000, 0, 0,
          iif(i % 3 = 0, i * 100 - 100, NULL), 'all' FROM n`);
      store.run(`WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
        INSERT INTO posts (id, code, person, length, proclaimed, parent, audience)
        SELECT i * 100 + 7, 'busy-' || i, people.id, 0, 0, i * 100, 'all'
        FROM n JOIN people ON account = '${busy.account}'`);
      store.run(`INSERT INTO follows SELECT 1, id, id FROM people WHERE id BETWEEN 10 AND 109`);
      Object.assign(it["store"].used, { read: 0, written: 0 });
    });
    await setUp();
    const cost = async (work: () => Promise<Answer<unknown>>) => {
      const read = () => inside((it) => it["store"].used.read);
      const before = await read();
      await get(work());
      return (await read()) - before;
    };
    // What only one of many pays for: these lists are kept for a while.
    await get(stage().timeline(me, "for-you", null));
    await get(stage().suggestions(me));
    const read = {
      start: await cost(() => stage().standing(me)),
      forYou: await cost(() => stage().timeline(me, "for-you", null)),
      following: await cost(() => stage().timeline(me, "following", null)),
      post: await cost(() => stage().conversation(me, code, null)),
      suggestions: await cost(() => stage().suggestions(me)),
      person: await cost(() => stage().dossier(me, busy.account)),
      posts: await cost(() => stage().shelf(me, busy.account, "posts", null)),
      replies: await cost(() => stage().shelf(me, busy.account, "replies", null)),
      photos: await cost(() => stage().shelf(me, busy.account, "photos", null)),
    };
    console.info(JSON.stringify(read));
    for (const [what, rows] of Object.entries(read))
      expect(rows, what).toBeLessThan(what === "following" ? 600 : 200);
  });

  it("costs about what the plan says", async () => {
    const [ana, ben] = [person(), person()];
    for (const who of [ana, ben]) await say(who, "Hi");
    const { code } = await say(ana, "Top");
    const cost = async (work: () => Promise<unknown>) => {
      const used = () => inside((it) => ({ ...it["store"].used }));
      const before = await used();
      await work();
      const after = await used();
      return { read: after.read - before.read, written: after.written - before.written };
    };
    const written = {
      post: (await cost(() => say(ana, "Another"))).written,
      answer: (await cost(() => say(ben, "An answer", { answers: code }))).written,
      laurel: (await cost(() => get(stage().mark(ben, code, "laurel", true)))).written,
      encore: (await cost(() => get(stage().mark(ben, code, "encore", true)))).written,
      follow: (await cost(() => get(stage().follow(ben, ana.account, true)))).written,
    };
    console.info(JSON.stringify(written));
    expect(written.post).toBeLessThanOrEqual(9);
    expect(written.answer).toBeLessThanOrEqual(11);
    expect(written.laurel).toBeLessThanOrEqual(5);
    expect(written.encore).toBeLessThanOrEqual(7);
    expect(written.follow).toBeLessThanOrEqual(6);
  });
});
