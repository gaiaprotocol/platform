import type { Post } from "@gaiaprotocol/personas";
import { beforeEach, describe, expect, it } from "vitest";
import { forgetAll } from "../../src/lib/forget.ts";
import {
  change,
  keep,
  keepOnly,
  marked,
  postAt,
  putMark,
  withoutWords,
} from "../../src/lib/posts.ts";

const post = (more: Partial<Post> = {}): Post => ({
  code: "aaaaaaaaaa",
  by: { id: 1, god: null, name: null, official: false },
  at: 1,
  text: "Hello",
  replies: 0,
  laurels: 3,
  encores: 0,
  audience: "all",
  answerable: true,
  ...more,
});

beforeEach(forgetAll);

describe("a mark on a post", () => {
  it("counts once, however often it is put there", () => {
    const once = marked(post(), "laurel", true);
    expect(once).toMatchObject({ laurels: 4, yours: { laurel: true } });
    expect(marked(once, "laurel", true)).toBe(once);
    expect(marked(once, "laurel", false)).toMatchObject({ laurels: 3, yours: {} });
  });

  it("is nobody else's business when it is a bookmark", () => {
    const kept = marked(post(), "bookmark", true);
    expect(kept).toMatchObject({ laurels: 3, encores: 0, yours: { bookmark: true } });
  });
});

describe("a post that was taken back", () => {
  it("is gone from those that quote it, too", () => {
    const quoted = post({ text: "Secret words" });
    keep(quoted);
    keep(post({ code: "bbbbbbbbbb", text: "Look at this", quote: quoted }));
    withoutWords(({ code }) => code === "aaaaaaaaaa", "taken back");
    expect(postAt("aaaaaaaaaa")).toMatchObject({ gone: "taken back", answerable: false });
    expect(postAt("bbbbbbbbbb")).toMatchObject({ text: "Look at this" });
    expect(JSON.stringify([postAt("aaaaaaaaaa"), postAt("bbbbbbbbbb")])).not.toContain("Secret");
  });
});

describe("the posts that the app has", () => {
  it("are the same in every list", () => {
    keep(post());
    putMark("aaaaaaaaaa", "encore", true);
    change("aaaaaaaaaa", { replies: 1 });
    expect(postAt("aaaaaaaaaa")).toMatchObject({ encores: 1, replies: 1, yours: { encore: true } });
    // The server knows better.
    keep(post({ encores: 9 }));
    expect(postAt("aaaaaaaaaa")).toMatchObject({ encores: 9, replies: 0 });
  });

  it("go once they are in no list any more", () => {
    keep(post());
    keep(post({ code: "bbbbbbbbbb" }));
    keepOnly(new Set(["bbbbbbbbbb"]));
    expect([postAt("aaaaaaaaaa"), postAt("bbbbbbbbbb")?.code]).toEqual([undefined, "bbbbbbbbbb"]);
  });

  it("are all gone once they are forgotten", () => {
    keep(post());
    forgetAll();
    expect(postAt("aaaaaaaaaa")).toBeUndefined();
    change("aaaaaaaaaa", { text: "Back again" });
    putMark("aaaaaaaaaa", "laurel", true);
    expect(postAt("aaaaaaaaaa")).toBeUndefined();
  });
});
