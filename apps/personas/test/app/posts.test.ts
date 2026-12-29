import type { Post } from "@gaiaprotocol/personas";
import { beforeEach, describe, expect, it } from "vitest";
import { forgetAll } from "../../src/lib/forget.ts";
import { change, keep, marked, postAt, putMark } from "../../src/lib/posts.ts";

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

  it("are all gone once they are forgotten", () => {
    keep(post());
    forgetAll();
    expect(postAt("aaaaaaaaaa")).toBeUndefined();
    change("aaaaaaaaaa", { text: "Back again" });
    putMark("aaaaaaaaaa", "laurel", true);
    expect(postAt("aaaaaaaaaa")).toBeUndefined();
  });
});
