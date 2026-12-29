import { reset, runDurableObjectAlarm } from "cloudflare:test";
import type { PageOf } from "@gaiaprotocol/personas";
import type { Actor, BareAlert, BareEntry } from "@gaiaprotocol/personas/backstage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fallAsleep,
  get,
  inside,
  person,
  read,
  say,
  setUp,
  stage,
  timeline,
  visitor,
} from "./people.ts";
import { listen } from "./photo.ts";

beforeEach(() => setUp());
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const marked = async (who: Actor, code: string) =>
  (await get(stage().conversation(who, code, null))).post;
const alertsOf = async (who: Actor) => (await get(stage().alerts(who, "all", null))).items;

describe("laurels, encores and bookmarks", () => {
  it("count once for each person, and can be taken back", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const { code } = await say(ana, "Hello");
    for (const mark of ["laurel", "encore", "bookmark"] as const)
      for (let i = 0; i < 2; i++) await get(stage().mark(ben, code, mark, true));
    await get(stage().mark(cy, code, "laurel", true));
    expect(await marked(ben, code)).toMatchObject({
      laurels: 2,
      encores: 1,
      yours: { laurel: true, encore: true, bookmark: true },
    });
    expect(await marked(ana, code)).not.toHaveProperty("yours");
    for (const mark of ["laurel", "encore", "bookmark"] as const)
      for (let i = 0; i < 2; i++) await get(stage().mark(ben, code, mark, false));
    expect(await marked(ben, code)).toMatchObject({ laurels: 1, encores: 0 });
    expect(await marked(ben, code)).not.toHaveProperty("yours");
  });

  it("cannot be a laurel for oneself", async () => {
    const ana = person();
    const { code } = await say(ana, "Hello");
    await expect(get(stage().mark(ana, code, "laurel", true))).rejects.toThrow("crowns themselves");
    await get(stage().mark(ana, code, "encore", true));
  });

  it("add up for whoever wrote the posts, as long as everyone sees them", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const [one, two] = [await say(ana, "One"), await say(ana, "Two")];
    for (const who of [ben, cy])
      for (const { code } of [one, two]) await get(stage().mark(who, code, "laurel", true));
    const total = async () => (await get(stage().dossier(visitor(), ana.account))).laurels;
    expect(await total()).toBe(4);
    await get(stage().mark(cy, one.code, "laurel", false));
    expect(await total()).toBe(3);
    await get(stage().hide(two.code, true));
    expect(await total()).toBe(1);
    await get(stage().hide(two.code, false));
    expect(await total()).toBe(3);
    await stage().erase(ben.account);
    await runDurableObjectAlarm(timeline());
    expect(await total()).toBe(1);
    await get(stage().takeBack(ana, two.code));
    expect(await total()).toBe(0);
  });

  it("keep posts to find again, the last one first", async () => {
    const [ana, ben] = [person(), person()];
    const codes = [];
    for (const text of ["One", "Two", "Three"]) codes.push((await say(ana, text)).code);
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const i of [2, 0]) {
      vi.setSystemTime(Date.now() + 1_000);
      await get(stage().mark(ben, codes[i] ?? "", "bookmark", true));
    }
    const { items } = await get(stage().bookmarks(ben, null));
    expect(items.map(({ post }) => post.text)).toEqual(["One", "Three"]);
    expect((await get(stage().bookmarks(ana, null))).items).toEqual([]);
  });

  it("are not taken from those whom the writer blocked", async () => {
    const [ana, ben] = [person(), person()];
    await say(ben, "Hi");
    const { code } = await say(ana, "Hello");
    await get(stage().block(ana, ben.account, true));
    for (const mark of ["laurel", "encore"] as const)
      await expect(get(stage().mark(ben, code, mark, true))).rejects.toThrow("cannot do this");
    await expect(say(ben, "But", { answers: code })).rejects.toThrow("cannot do this");
    await expect(say(ben, "But", { quotes: code })).rejects.toThrow("cannot do this");
  });
});

describe("following", () => {
  it("fills a timeline with what those people write and pass on", async () => {
    const [ana, ben, cy, dee] = [person(), person(), person(), person()];
    for (const who of [ana, ben, cy, dee]) await say(who, `First of ${who.god.id}`);
    await get(stage().follow(ana, ben.account, true));
    await say(ben, "From Ben");
    const other = await say(cy, "From Cy");
    await say(dee, "From Dee");
    await get(stage().mark(ben, other.code, "encore", true));
    const { items } = await get(stage().timeline(ana, "following", null));
    expect(items.map(({ post, encoredBy }) => [post.text, encoredBy?.account])).toEqual([
      ["From Cy", ben.account],
      ["From Ben", undefined],
      [`First of ${ben.god.id}`, undefined],
      [`First of ${ana.god.id}`, undefined],
    ]);
    await get(stage().follow(ana, ben.account, false));
    expect(await read(ana, "following")).toEqual([`First of ${ana.god.id}`]);
    expect(await read(visitor(), "following")).toEqual([]);
  });

  /** A lot by someone else, straight into the table. */
  const drown = (loud: Actor, count: number) =>
    inside((it) => {
      const { id } = it["store"].arrive(loud, Date.now());
      const first = it["store"].nextId();
      it["store"]["run"](
        `WITH RECURSIVE n (i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO posts (id, code, person, length, proclaimed, audience)
         SELECT ? + i, 'code-' || i, ?, 0, 0, 'all' FROM n`,
        count,
        first,
        id,
      );
    });

  it("finds the few whom someone follows at once, however much others write", async () => {
    const [ana, quiet] = [person(), person()];
    await say(quiet, "Far down");
    await say(ana, "Hi");
    await get(stage().follow(ana, quiet.account, true));
    await drown(person(), 1_000);
    const { items, next } = await get(stage().timeline(ana, "following", null));
    expect(items.map(({ post }) => post.text)).toEqual(["Hi", "Far down"]);
    expect(next).toBeNull();
  });

  it("goes on for as long as there is something, when they are many", async () => {
    const ana = person();
    await say(ana, "Hi");
    for (let i = 0; i < 25; i++) {
      const quiet = person();
      await say(quiet, `Far down ${i}`);
      await get(stage().follow(ana, quiet.account, true));
    }
    await drown(person(), 1_000);
    const seen: (string | undefined)[] = [];
    let pages = 0;
    for (let after: string | null = null; pages === 0 || after; pages++) {
      const page: PageOf<BareEntry> = await get(stage().timeline(ana, "following", after));
      // The first ones are all by someone else, and it says so instead of looking on and on.
      if (!pages) expect(page).toEqual({ items: [], next: expect.any(String) });
      seen.push(...page.items.map(({ post }) => post.text));
      after = page.next;
    }
    expect(new Set(seen).size).toBe(26);
    expect(seen).toHaveLength(26);
  });

  it("is counted, and ends when one blocks the other", async () => {
    const [ana, ben] = [person(), person()];
    await say(ana, "Hi");
    await say(ben, "Hi");
    await get(stage().follow(ana, ben.account, true));
    await get(stage().follow(ana, ben.account, true));
    await get(stage().follow(ben, ana.account, true));
    expect(await get(stage().dossier(ana, ben.account))).toMatchObject({
      followers: 1,
      following: 1,
      posts: 1,
      yours: { follows: true, blocked: false },
      isYou: false,
    });
    const refs = async (which: "following" | "followers") =>
      (await get(stage().circle(ana, ben.account, which, null))).items.map((ref) => ref.account);
    expect([await refs("following"), await refs("followers")]).toEqual([
      [ana.account],
      [ana.account],
    ]);
    await get(stage().block(ben, ana.account, true));
    expect(await get(stage().dossier(ben, ana.account))).toMatchObject({
      followers: 0,
      following: 0,
      yours: { follows: false, blocked: true },
    });
    await expect(get(stage().follow(ana, ben.account, true))).rejects.toThrow("cannot follow them");
    await expect(get(stage().follow(ben, ana.account, true))).rejects.toThrow("cannot follow them");
    // Whoever blocks someone does not see them any more.
    expect(await read(ben)).toEqual(["Hi"]);
    expect((await get(stage().blocked(ben))).map((ref) => ref.account)).toEqual([ana.account]);
    await get(stage().block(ben, ana.account, false));
    expect(await read(ben)).toHaveLength(2);
  });

  it("ends for good with whoever is blocked, and can go on once they are not", async () => {
    const [ana, ben] = [person(), person()];
    for (const who of [ana, ben]) await say(who, "Hi");
    await get(stage().setUp(ben, { about: "Words about Ben" }));
    await get(stage().block(ana, ben.account, true));
    expect(await get(stage().dossier(ana, ben.account))).toMatchObject({
      about: null,
      yours: { blocked: true },
    });
    // Ben leaves, and nothing leads to him any more but his number.
    await stage().erase(ben.account);
    await runDurableObjectAlarm(timeline());
    const [blocked] = await get(stage().blocked(ana));
    expect(blocked).toMatchObject({ id: expect.any(Number), account: null });
    await get(stage().unblock({ ...ana, inside: false }, blocked?.id ?? 0));
    expect(await get(stage().blocked(ana))).toEqual([]);
  });

  it("is not possible with oneself, nor with someone who is not here", async () => {
    const ana = person();
    await say(ana, "Hi");
    await expect(get(stage().follow(ana, ana.account, true))).rejects.toThrow("This is you");
    await expect(get(stage().follow(ana, "nobody", true))).rejects.toThrow("not said anything");
  });

  it("is suggested with people whom others like", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    for (const who of [ana, ben, cy]) await say(who, "Hi");
    await get(stage().follow(cy, ben.account, true));
    const names = async (who: Actor) =>
      (await get(stage().suggestions(who))).map(({ account }) => account);
    expect((await names(ana))[0]).toBe(ben.account);
    expect(await names(cy)).toEqual([ana.account]);
    // The list is a little old, but nobody is on it who has left.
    await stage().erase(ben.account);
    expect(await names(ana)).toEqual([cy.account]);
  });
});

describe("alerts", () => {
  it("tell what others did, together where it belongs together", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const { code } = await say(ana, "Hello");
    await say(ben, "Hi");
    await say(cy, "Hi");
    await get(stage().mark(ben, code, "laurel", true));
    await get(stage().mark(cy, code, "laurel", true));
    await get(stage().mark(cy, code, "encore", true));
    await get(stage().follow(ben, ana.account, true));
    await say(ben, "Well said", { answers: code });
    await say(cy, "Look", { quotes: code });
    await say(cy, { text: "@ana hello", names: [ana.account] });
    // What people do with their own posts is no news to them.
    await get(stage().mark(ana, code, "encore", true));
    await say(ana, "And", { answers: code });

    const alerts = await alertsOf(ana);
    expect(alerts.map(({ kind }) => kind).sort()).toEqual([
      "encore",
      "follow",
      "laurel",
      "name",
      "quote",
      "reply",
    ]);
    const laurel = alerts.find(({ kind }) => kind === "laurel");
    expect(laurel).toMatchObject({ count: 2, fresh: true, post: { text: "Hello" } });
    const { you } = await get(stage().standing(ana));
    expect(you?.alerts).toBe(7);

    await get(stage().sawAlerts(ana));
    expect((await get(stage().standing(ana))).you?.alerts).toBe(0);
    expect((await alertsOf(ana)).every(({ fresh }) => !fresh)).toBe(true);
    await get(stage().mark(ben, code, "encore", true));
    expect((await get(stage().standing(ana))).you?.alerts).toBe(1);
  });

  it("can be only what others said to them", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const { code } = await say(ana, "Hello");
    await say(ben, "Hello to you", { answers: code });
    await say(cy, { text: "Have you seen this?", names: [ana.account] });
    for (const mark of ["laurel", "encore"] as const)
      await get(stage().mark(ben, code, mark, true));
    await get(stage().follow(cy, ana.account, true));
    await get(stage().hide(code, true));
    const kinds = async (which: "all" | "words") =>
      (await get(stage().alerts(ana, which, null))).items.map(({ kind }) => kind);
    expect(await kinds("words")).toEqual(["name", "reply"]);
    expect((await kinds("all")).toSorted()).toEqual(
      ["encore", "follow", "hidden", "laurel", "name", "reply"].toSorted(),
    );
  });

  it("have one line for a post, however many give it a laurel", async () => {
    const ana = person();
    await say(ana, "Hello");
    await inside((it) => {
      const { store } = it as unknown as { store: { run: (query: string) => void } };
      store.run(`WITH RECURSIVE n (i) AS (SELECT 10 UNION ALL SELECT i + 1 FROM n WHERE i < 309)
        INSERT INTO people (id, account, god, official, covered, since)
        SELECT i, 'account-' || i, i, 0, 0, 1 FROM n`);
      store.run(
        "INSERT INTO laurels SELECT people.id, posts.id, people.id, 1 FROM people, posts WHERE people.id >= 10",
      );
    });
    const { items, next } = await get(stage().alerts(ana, "all", null));
    expect(items).toMatchObject([{ kind: "laurel", count: 300 }]);
    expect(next).toBeNull();
  });

  it("do not count what is gone by now", async () => {
    const [ana, ben] = [person(), person()];
    const top = await say(ana, "Top");
    const answer = await say(ben, "An answer", { answers: top.code });
    await get(stage().mark(ben, top.code, "laurel", true));
    const count = async () => (await get(stage().standing(ana))).you?.alerts;
    expect(await count()).toBe(2);
    await get(stage().takeBack(ben, answer.code));
    expect(await count()).toBe(1);
    await get(stage().takeBack(ana, top.code));
    expect(await count()).toBe(0);
  });

  it("leave out what is gone, and people who are blocked", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const { code } = await say(ana, "Hello");
    const answer = await say(ben, "Hm", { answers: code });
    await say(cy, "Rude", { answers: code });
    await get(stage().mark(cy, code, "laurel", true));
    await get(stage().takeBack(ben, answer.code));
    await get(stage().block(ana, cy.account, true));
    expect(await alertsOf(ana)).toEqual([]);
    // And later ones do not even come.
    await say(cy, { text: "@ana", names: [ana.account] });
    await get(stage().block(ana, cy.account, false));
    expect((await alertsOf(ana)).map(({ kind }) => kind).sort()).toEqual(["laurel", "reply"]);
  });

  it("come in pages without losing any", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = person();
    const start = Date.now();
    const codes: string[] = [];
    for (let i = 0; i < 30; i++) {
      vi.setSystemTime(start + i * 60_000);
      codes.push((await say(ana, `Post ${i}`)).code);
    }
    await inside((it) => {
      const store = it["store"];
      const rows = codes.map((code) => store.postCalled(code));
      for (let n = 0; n < 4; n++) {
        const { id } = store.arrive(person(), Date.now());
        for (const row of rows)
          if (row) {
            vi.setSystemTime(Date.now() + 1_000);
            store.giveLaurel(id, row, true);
          }
      }
    });
    let next: string | null = null;
    const counts = new Map<string, number>();
    do {
      const page: PageOf<BareAlert> = await get(stage().alerts(ana, "all", next));
      for (const alert of page.items)
        if (alert.kind === "laurel" && alert.post)
          counts.set(alert.post.code, (counts.get(alert.post.code) ?? 0) + alert.count);
      ({ next } = page);
    } while (next);
    expect([...counts.values()].reduce((sum, count) => sum + count, 0)).toBe(120);
    expect(counts.size).toBe(30);
  });
});

describe("someone's app that is open", () => {
  it("hears that there is something, and never what", async () => {
    const [ana, ben, cy, dee] = [person(), person(), person(), person()];
    for (const who of [ana, ben, cy, dee]) await say(who, "Hi");
    await get(stage().follow(ben, ana.account, true));
    await get(stage().block(dee, ana.account, true));
    const [anas, bens, cys] = [await listen(ana), await listen(ben), await listen(cy)];
    const dees = await listen(dee);
    const { code } = await say(ana, "Secret words");
    expect(await anas.rest()).toEqual([]);
    expect(await bens.rest()).toEqual([{ t: "post", god: ana.god, followed: true }]);
    expect(await cys.rest()).toEqual([{ t: "post", god: ana.god, followed: false }]);
    // Not that there is something by someone whom they do not want to see.
    expect(await dees.rest()).toEqual([]);
    await say(ben, "An answer", { answers: code });
    await get(stage().mark(cy, code, "laurel", true));
    expect(await anas.rest()).toEqual([{ t: "alert" }, { t: "alert" }]);
    expect(await cys.rest()).toEqual([]);
  });

  it("hears first what came while the line was down", async () => {
    const [ana, ben, cy, dee] = [person(), person(), person(), person()];
    for (const who of [ana, ben, cy, dee]) await say(who, "Hi");
    await get(stage().follow(ana, ben.account, true));
    await get(stage().block(ana, dee.account, true));
    // Posts that come at once are numbered a little ahead of the clock.
    await new Promise((later) => setTimeout(later, 20));
    const { at, ...first } = await (await listen(ana)).hello();
    expect(first).toEqual({ t: "hello", alerts: 0, posts: 0, followed: 0 });
    const { code } = await say(ben, "One");
    for (const who of [ben, cy, dee]) await say(who, "More");
    const mine = await say(ana, "Mine");
    await say(cy, "An answer", { answers: code });
    await get(stage().mark(cy, mine.code, "laurel", true));
    const missed = await (await listen(ana, "first", at)).hello();
    expect(missed).toMatchObject({ alerts: 1, posts: 3, followed: 2 });
    const other = await (await listen(person(), "first", at)).hello();
    expect(other).toMatchObject({ alerts: 0, posts: 5, followed: 0 });
  });

  it("knows who someone is from their first post on", async () => {
    const [ana, ben] = [person(), person()];
    await say(ben, "Hi");
    const line = await listen(ana);
    const { code } = await say(ana, "My first one");
    // The app opens a new one as soon as this one ends.
    await vi.waitFor(() => expect(line.isOpen()).toBe(false));
    const next = await listen(ana);
    await say(ben, "Welcome", { answers: code });
    expect(await next.rest()).toEqual([{ t: "alert" }]);
    next.close();
  });

  it("is not taken from others by one who opens many", async () => {
    const [ana, ben] = [person(), person()];
    const bens = await listen(ben);
    const all: Awaited<ReturnType<typeof listen>>[] = [];
    for (let i = 0; i < 12; i++) all.push(await listen(ana, `session ${i}`));
    await vi.waitFor(() => expect(all.filter((line) => line.isOpen())).toHaveLength(8));
    expect(bens.isOpen()).toBe(true);
    expect(await inside((_, state) => state.getWebSockets().length)).toBeLessThanOrEqual(9);
  });

  it("is hung up on once the sign-in has ended", async () => {
    const ana = person();
    await say(ana, "Hi");
    const [phone, laptop] = [await listen(ana, "phone"), await listen(ana, "laptop")];
    await stage().signOut(ana.account, "phone");
    await phone.rest();
    expect([phone.isOpen(), laptop.isOpen()]).toEqual([false, true]);
    const madeAt = Date.now() + 5 * 60_000;
    await stage().compare({ madeAt, ours: [], sessions: ["another"], rehearsal: false });
    await laptop.rest();
    expect(laptop.isOpen()).toBe(false);
  });

  it("needs someone who is signed in", async () => {
    const nobody = await listen(visitor());
    await nobody.rest();
    expect(nobody.isOpen()).toBe(false);
  });
});

describe("someone's page", () => {
  it("has what they wrote, passed on and pinned", async () => {
    const [ana, ben] = [person(), person()];
    const pinned = await say(ana, "Pinned");
    const other = await say(ben, "Ben's");
    await get(stage().mark(ana, other.code, "encore", true));
    await say(ana, "An answer", { answers: other.code });
    await say(ana, "Latest");
    await get(stage().pin(ana, pinned.code, true));
    await expect(get(stage().pin(ana, other.code, true))).rejects.toThrow("not your post");
    const shelf = async (which: "posts" | "replies" | "photos") =>
      (await get(stage().shelf(visitor(), ana.account, which, null))).items.map(
        (entry) => `${entry.post.text}${entry.pinned ? " (pinned)" : ""}`,
      );
    expect(await shelf("posts")).toEqual(["Pinned (pinned)", "Latest", "Ben's"]);
    expect(await shelf("replies")).toEqual(["An answer"]);
    expect(await shelf("photos")).toEqual([]);
    await get(stage().pin(ana, pinned.code, false));
    expect(await shelf("posts")).toEqual(["Latest", "Ben's", "Pinned"]);
  });

  it("says what they say about themselves, once the AI has looked at it", async () => {
    const ana = person();
    await say(ana, "Hi");
    await get(stage().setUp(ana, { about: "  Keeps a list\nof questions " }));
    const about = async () => (await get(stage().dossier(visitor(), ana.account))).about;
    expect(await about()).toBe("Keeps a list of questions");
    await setUp({ text: async () => "bad" });
    await expect(get(stage().setUp(ana, { about: "Something cruel" }))).rejects.toThrow("rules");
    await expect(get(stage().setUp(ana, { about: "x".repeat(161) }))).rejects.toThrow("room for");
    expect(await about()).toBe("Keeps a list of questions");
    await get(stage().setUp(ana, { about: "" }));
    expect(await about()).toBeNull();
  });

  it("is empty for those who never did anything here", async () => {
    expect(await get(stage().dossier(visitor(), "someone"))).toMatchObject({
      ref: { id: 0, account: "someone" },
      posts: 0,
      since: null,
    });
    const page = await get(stage().shelf(visitor(), "someone", "posts", null));
    expect(page).toEqual({ items: [], next: null });
  });
});

describe("tags", () => {
  it("lead to all posts with them", async () => {
    const ana = person();
    await say(ana, "One #Olive");
    await say(ana, "Two #olive and #fig");
    await say(ana, "Three");
    const tagged = async (tag: string) =>
      (await get(stage().tagged(visitor(), tag, null))).items.map(({ post }) => post.text);
    expect(await tagged("OLIVE")).toEqual(["Two #olive and #fig", "One #Olive"]);
    expect(await tagged("fig")).toHaveLength(1);
    expect(await tagged("oliv")).toEqual([]);
  });

  it("trend once several people use them, and not for one who repeats them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const people = [person(), person(), person()];
    for (const who of people) await say(who, "#olive");
    for (let i = 0; i < 4; i++) await say(people[0] as Actor, `#me ${i}`);
    expect(await get(stage().trends(visitor()))).toEqual([{ tag: "olive", posts: 3 }]);
    vi.setSystemTime(Date.now() + 4 * 24 * 60 * 60_000);
    await fallAsleep();
    expect(await get(stage().trends(visitor()))).toEqual([]);
  });
});
