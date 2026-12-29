import { reset } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fallAsleep, get, person, read, say, setUp, stage, visitor } from "./people.ts";

beforeEach(() => setUp());
afterEach(reset);

describe("a post", () => {
  it("is there for everyone, with who wrote it", async () => {
    const ana = person();
    const post = await say(ana, "Hello from the temple");
    expect(post).toEqual({
      code: expect.stringMatching(/^[a-z\d]{10}$/),
      by: { id: expect.any(Number), account: ana.account },
      at: expect.any(Number),
      text: "Hello from the temple",
      replies: 0,
      laurels: 0,
      encores: 0,
      audience: "all",
      answerable: true,
    });
    expect(Math.abs(post.at - Date.now())).toBeLessThan(2_000);
    expect(await read(visitor())).toEqual(["Hello from the temple"]);
    const {
      post: same,
      above,
      below,
    } = await get(stage().conversation(visitor(), post.code, null));
    expect(same).toEqual(post);
    expect([above, below]).toEqual([[], { items: [], next: null }]);
  });

  it("is made once, however often an app sends it", async () => {
    const [ana, ben] = [person(), person()];
    const draft = { id: "the same draft", text: "Only once" };
    const [one, two] = await Promise.all([say(ana, draft), say(ana, draft)]);
    expect((await say(ana, draft)).code).toBe(one.code);
    expect(two.code).toBe(one.code);
    // Another person can have a draft with the same name.
    expect((await say(ben, draft)).code).not.toBe(one.code);
    expect(await read(visitor())).toHaveLength(2);
  });

  it("is cleaned, and has its limits", async () => {
    const ana = person();
    expect((await say(ana, "  a\r\nb\n\n\n\n\nc\u202E  ")).text).toBe("a\nb\n\n\nc");
    await expect(say(ana, " \n ")).rejects.toThrow("nothing in this post");
    await expect(say(ana, "x".repeat(281))).rejects.toThrow("at most 280");
    expect((await say(ana, "신".repeat(280))).text).toHaveLength(280);
  });

  it("can be proclaimed by a god, in one short line and with nothing else", async () => {
    const ana = person();
    const post = await say(ana, "Does the crown\never get heavy?", { proclaimed: true });
    expect(post).toMatchObject({ text: "Does the crown ever get heavy?", proclaimed: true });
    await expect(say(ana, "x".repeat(81), { proclaimed: true })).rejects.toThrow("at most 80");
    await expect(say(ana, "Look", { proclaimed: true, god: 7 })).rejects.toThrow("nothing else");
    await expect(say(ana, "", { proclaimed: true })).rejects.toThrow("nothing else");
  });

  it("can show a god", async () => {
    expect(await say(person(), { god: 0 })).toMatchObject({ god: 0 });
  });

  it("goes when its writer takes it back, and only then", async () => {
    const [ana, ben] = [person(), person()];
    const post = await say(ana, "I should not have said this");
    await expect(get(stage().takeBack(ben, post.code))).rejects.toThrow("not there");
    await expect(get(stage().takeBack(visitor(), post.code))).rejects.toThrow("not there");
    // It takes no god, only the account that wrote it.
    const sold = visitor({ account: ana.account });
    await get(stage().takeBack(sold, post.code));
    await get(stage().takeBack(sold, post.code));
    expect(await read(visitor())).toEqual([]);
    const { post: gone } = await get(stage().conversation(visitor(), post.code, null));
    expect(gone).toMatchObject({ gone: "taken back", answerable: false });
    expect(gone).not.toHaveProperty("text");
    await expect(say(ben, "About that", { answers: post.code })).rejects.toThrow("not there");
  });

  it("has something in it that one can see", async () => {
    const ana = person();
    for (const text of ["", "  \n ", "\u200b", "\u3164\u3164", "\u2800", "\ufe0f"])
      await expect(say(ana, text), JSON.stringify(text)).rejects.toThrow("nothing in this post");
    for (const text of ["❤️", "ㅎ", "é", ".", "1️⃣", "𓀀"]) await say(ana, text);
  });

  it("does not come from someone who has used up their day", async () => {
    const ana = person();
    for (let i = 0; i < 6; i++) await say(ana, `Post ${i}`);
    await expect(say(ana, "One too many at once")).rejects.toMatchObject({
      status: 429,
      wait: expect.any(Number),
    });
    const { inside } = await import("./people.ts");
    const id = await inside((it) => it["store"].personWith(ana.account)?.id ?? 0);
    await inside((it) => it["store"].spend(id, new Date().toISOString().slice(0, 10), "posts", 60));
    await fallAsleep();
    await expect(say(ana, "One too many today")).rejects.toThrow("Try again tomorrow");
  });
});

describe("a conversation", () => {
  it("goes on below each answer", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const top = await say(ana, "What would you ask your god?");
    const first = await say(ben, "Where he was before he was mine", { answers: top.code });
    const second = await say(cy, "Nothing", { answers: top.code });
    const reply = await say(ana, "I knew it", { answers: first.code });
    expect(reply.answers).toEqual({ code: first.code, by: first.by });

    const { post, below } = await get(stage().conversation(visitor(), top.code, null));
    expect(post.replies).toBe(2);
    expect(below.items.map((entry) => [entry.post.text, entry.answer?.text])).toEqual([
      [first.text, "I knew it"],
      [second.text, undefined],
    ]);
    const { above } = await get(stage().conversation(visitor(), reply.code, null));
    expect(above.map(({ text }) => text)).toEqual([top.text, first.text]);
    // Answers are not in the timeline.
    expect(await read(visitor())).toEqual([top.text]);
  });

  it("keeps its shape when something in it is gone", async () => {
    const [ana, ben] = [person(), person()];
    const top = await say(ana, "Top");
    const middle = await say(ben, "Middle", { answers: top.code });
    const lonely = await say(ben, "Lonely", { answers: top.code });
    await say(ana, "Bottom", { answers: middle.code });
    await get(stage().takeBack(ben, middle.code));
    await get(stage().takeBack(ben, lonely.code));
    const { post, below } = await get(stage().conversation(visitor(), top.code, null));
    expect(post.replies).toBe(0);
    expect(below.items.map((entry) => [entry.post.gone, entry.answer?.text])).toEqual([
      ["taken back", "Bottom"],
    ]);
  });

  it("puts the writer's own answers first, and then what people like", async () => {
    const [ana, ben, cy, dee] = [person(), person(), person(), person()];
    const top = await say(ana, "Top");
    await say(ben, "Plain", { answers: top.code });
    const liked = await say(cy, "Liked", { answers: top.code });
    await say(ana, "Mine", { answers: top.code });
    await get(stage().mark(dee, liked.code, "laurel", true));
    const { below } = await get(stage().conversation(visitor(), top.code, null));
    expect(below.items.map(({ post }) => post.text)).toEqual(["Mine", "Liked", "Plain"]);
  });

  it("shows what someone did with each post in it", async () => {
    const [ana, ben] = [person(), person()];
    const top = await say(ana, "Top");
    const middle = await say(ana, "Middle", { answers: top.code });
    const last = await say(ana, "Last", { answers: middle.code });
    for (const { code } of [top, middle, last])
      for (const mark of ["laurel", "bookmark"] as const)
        await get(stage().mark(ben, code, mark, true));
    const { above, post } = await get(stage().conversation(ben, last.code, null));
    for (const { yours } of [...above, post])
      expect(yours).toEqual({ laurel: true, bookmark: true });
  });

  it("comes in pages", async () => {
    const ana = person();
    const top = await say(ana, "Top");
    for (let i = 0; i < 5; i++) {
      const one = person();
      for (let n = 0; n < 5; n++) await say(one, `${i}${n}`, { answers: top.code });
    }
    const first = await get(stage().conversation(ana, top.code, null));
    expect(first.below.items).toHaveLength(20);
    const more = await get(stage().conversation(ana, top.code, first.below.next));
    expect(more.below.items).toHaveLength(5);
    expect(more.below.next).toBeNull();
    const all = [...first.below.items, ...more.below.items].map(({ post }) => post.code);
    expect(new Set(all).size).toBe(25);
  });

  it("is only for those whom the writer wants in it", async () => {
    const [ana, friend, stranger] = [person(), person(), person()];
    await say(friend, "Hi");
    await say(ana, "Hi");
    await get(stage().follow(ana, friend.account, true));
    const some = await say(ana, "For friends", { audience: "followed" });
    const none = await say(ana, "For nobody", { audience: "nobody" });
    const may = async (who: typeof ana, code: string) =>
      (await get(stage().conversation(who, code, null))).post.answerable;
    expect([await may(friend, some.code), await may(stranger, some.code)]).toEqual([true, false]);
    await say(friend, "Thanks", { answers: some.code });
    await expect(say(stranger, "Me too", { answers: some.code })).rejects.toThrow("do not take");
    await expect(say(friend, "Hm", { answers: none.code })).rejects.toThrow("do not take");
    // Writers can always go on themselves.
    await say(ana, "And another thing", { answers: none.code });

    await get(stage().setUp(ana, { audience: "nobody" }));
    expect((await say(ana, "From now on")).audience).toBe("nobody");
  });

  it("can be tidied by whoever began it", async () => {
    const [ana, ben] = [person(), person()];
    const top = await say(ana, "Top");
    const answer = await say(ben, "Off topic", { answers: top.code });
    await expect(get(stage().sweep(ben, answer.code, true))).rejects.toThrow("Only whoever wrote");
    await get(stage().sweep(ana, answer.code, true));
    const { below } = await get(stage().conversation(visitor(), top.code, null));
    expect(below.items).toEqual([]);
    // It is still theirs, on their own page.
    const { items } = await get(stage().shelf(visitor(), ben.account, "replies", null));
    expect(items.map(({ post }) => post.text)).toEqual(["Off topic"]);
  });
});

describe("a quote", () => {
  it("shows the post it is about, but not what that one quotes", async () => {
    const [ana, ben, cy] = [person(), person(), person()];
    const one = await say(ana, "One");
    const two = await say(ben, "Two", { quotes: one.code });
    const three = await say(cy, "Three", { quotes: two.code });
    expect(three.quote).toMatchObject({ text: "Two", by: two.by });
    expect(three.quote).not.toHaveProperty("quote");
    expect((await get(stage().conversation(ana, one.code, null))).post.encores).toBe(1);
    await get(stage().takeBack(ben, two.code));
    expect((await get(stage().conversation(ana, one.code, null))).post.encores).toBe(0);
    const { post } = await get(stage().conversation(ana, three.code, null));
    expect(post.quote).toMatchObject({ gone: "taken back" });
    expect(post.quote).not.toHaveProperty("text");
  });
});

describe("the timeline", () => {
  it("goes on where someone was, also when a post before that is gone", async () => {
    const posts = [];
    for (let i = 0; i < 45; i++) posts.push(await say(person(), `Post ${i}`));
    const first = await get(stage().timeline(visitor(), "for-you", null));
    const seen = first.items.map(({ post }) => post.text);
    // The first one that they saw is taken back, so everything moves up.
    const gone = first.items[0]?.post.code ?? "";
    await get(stage().hide(gone, true));
    const rest: (string | undefined)[] = [];
    for (let { next } = first; next;) {
      const page = await get(stage().timeline(visitor(), "for-you", next));
      rest.push(...page.items.map(({ post }) => post.text));
      next = page.next;
    }
    expect(new Set([...seen, ...rest]).size).toBe(45);
    expect(rest).toHaveLength(25);
  });
});
