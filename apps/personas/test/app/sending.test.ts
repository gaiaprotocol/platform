import type { Post, Start } from "@gaiaprotocol/personas";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { follow, mark } from "../../src/lib/acts.ts";
import { Paper } from "../../src/lib/draft.ts";
import { followsNow, heardFollows } from "../../src/lib/follows.ts";
import { forgetAll } from "../../src/lib/forget.ts";
import { app } from "../../src/lib/personas.ts";
import { keep, postAt } from "../../src/lib/posts.ts";

const god = { id: 44, type: "Stone", gender: "Man", parts: {}, image: "" } as const;
const me = { id: 1, god, name: null, official: false };
const post: Post = {
  code: "aaaaaaaaaa",
  by: { id: 2, god: { ...god, id: 45 }, name: null, official: false },
  at: 1,
  text: "Hello",
  replies: 0,
  laurels: 3,
  encores: 0,
  audience: "all",
  answerable: true,
};

/** What the app sent, and a way to answer each. */
let sent: { what: string; body: Record<string, unknown>; answer: (as?: Response) => void }[];
const later = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  sent = [];
  forgetAll();
  const you = { id: 1, person: me, alerts: 0, photosFrom: 0 };
  app.set({ start: { open: true, mask: "lifted", you } as unknown as Start });
  keep(post);
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    const what = `${url.searchParams.get("as") ?? init.method} ${url.pathname}`;
    return new Promise((done) => {
      const answer = (as = new Response(null, { status: 204 })) => done(as);
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      sent.push({ what, body, answer });
    });
  });
});
afterEach(() => vi.unstubAllGlobals());

const no = () => Response.json({ error: "No" }, { status: 429 });
const [ON, OFF] = ["PUT", "DELETE"].map((how) => `${how} /personas/posts/aaaaaaaaaa/laurel`);

describe("a laurel", () => {
  const here = () => [postAt("aaaaaaaaaa")?.laurels, postAt("aaaaaaaaaa")?.yours?.laurel];

  it("is taken back after it was given, and not before", async () => {
    mark("aaaaaaaaaa", "laurel", true);
    expect(here()).toEqual([4, true]);
    mark("aaaaaaaaaa", "laurel", false);
    expect(here()).toEqual([3, undefined]);
    expect(sent.map(({ what }) => what)).toEqual([ON]);
    sent[0]?.answer();
    await later();
    expect(sent.map(({ what }) => what)).toEqual([ON, OFF]);
    sent[1]?.answer();
    await later();
    expect(here()).toEqual([3, undefined]);
  });

  it("is sent once when someone ends where they began", async () => {
    for (const on of [true, false, true]) mark("aaaaaaaaaa", "laurel", on);
    sent[0]?.answer();
    await later();
    expect(sent).toHaveLength(1);
    expect(here()).toEqual([4, true]);
  });

  it("is on the screen the way it is on the server when that says no", async () => {
    mark("aaaaaaaaaa", "laurel", true);
    mark("aaaaaaaaaa", "laurel", false);
    sent[0]?.answer(no());
    await later();
    expect(here()).toEqual([3, undefined]);
    expect(sent).toHaveLength(1);
    mark("aaaaaaaaaa", "laurel", true);
    sent[1]?.answer(no());
    await later();
    expect(here()).toEqual([3, undefined]);
  });
});

describe("following someone", () => {
  it("does not end with an answer from before", async () => {
    const before = performance.now();
    follow(post.by, true);
    heardFollows(45, false, before);
    expect(followsNow(45)).toBe(true);
    // This one was asked for while the server had not heard of it yet.
    const meanwhile = performance.now();
    sent[0]?.answer();
    await later();
    heardFollows(45, false, meanwhile);
    expect(followsNow(45)).toBe(true);
    await later();
    heardFollows(45, false, performance.now());
    expect(followsNow(45)).toBe(false);
  });
});

describe("what someone writes", () => {
  const photo = { jpeg: new Uint8Array(), width: 1, height: 1 } as never;

  it("goes out once, whoever closes and opens it in the meantime", async () => {
    const paper = new Paper({});
    paper.change({ text: "Hello" });
    void paper.post();
    void paper.post();
    await later();
    expect(sent.map(({ what }) => what)).toEqual(["POST /personas/posts"]);
    expect(paper.get()).toMatchObject({ busy: true, posted: 0, sketch: { text: "Hello" } });
    sent[0]?.answer(Response.json({ ...post, code: "bbbbbbbbbb", by: me }));
    await later();
    await later();
    expect(paper.get()).toMatchObject({ busy: false, posted: 1, sketch: { text: "" } });
  });

  it("stays when it does not get through, and is the same post the next time", async () => {
    const paper = new Paper({ answers: "aaaaaaaaaa" });
    paper.change({ text: "Hello" });
    for (const again of [0, 1]) {
      void paper.post();
      await later();
      sent[again]?.answer(no());
      await later();
    }
    expect(paper.get()).toMatchObject({ busy: false, error: "No", sketch: { text: "Hello" } });
    // They closed it, so nothing else would tell them.
    expect(app.get().notice?.text).toBe("Your answer did not go out. No");
    paper.change({ text: "Hello again" });
    void paper.post();
    await later();
    const [first, second, third] = sent.map(({ body }) => body["id"]);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("does not lose words that come while a photo is made smaller", () => {
    const paper = new Paper({});
    paper.change({ text: "Look" });
    paper.change({ text: "Look at this" });
    paper.add(photo);
    expect(paper.get().sketch).toMatchObject({ text: "Look at this", photo });
    // A god proclaims words, and nothing else.
    paper.change({ proclaimed: true, photo: undefined });
    paper.add(photo);
    expect(paper.get().sketch.photo).toBeUndefined();
  });
});
