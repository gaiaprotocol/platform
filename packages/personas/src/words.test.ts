import { describe, expect, it } from "vitest";
import { namesIn, partsOf, tagsIn } from "./words.ts";

const kinds = (text: string) =>
  partsOf(text)
    .filter(({ kind }) => kind !== "text")
    .map(({ kind, text: found }) => `${kind}:${found}`);

describe("partsOf", () => {
  it("finds links, tags and names, and loses nothing", () => {
    const text = "Look (https://gods.gaia.cc/god/48), @tideborn.gaia! #NightMarket #야시장, a@b.c";
    expect(kinds(text)).toEqual([
      "link:https://gods.gaia.cc/god/48",
      "name:@tideborn.gaia",
      "tag:#NightMarket",
      "tag:#야시장",
    ]);
    expect(
      partsOf(text)
        .map((part) => part.text)
        .join(""),
    ).toBe(text);
  });

  it("leaves alone what only looks like one", () => {
    for (const text of ["#1", "God #48", "a#b", "##", "@", "me@home", "&#39;", "http://", "50%#"])
      expect(kinds(text), text).toEqual([]);
    // Nothing inside a link is a tag or a name.
    expect(kinds("https://example.com/@me#part")).toEqual(["link:https://example.com/@me#part"]);
  });

  it("knows where a name ends when Korean goes on after it", () => {
    expect(namesIn("@한글이름.gaia에게 물어봐", 5)).toEqual(["한글이름"]);
    expect(namesIn("@marble-hand, hi", 5)).toEqual(["marble-hand"]);
    expect(namesIn("@tide.gaiaverse", 5)).toEqual(["tide"]);
  });
});

describe("tagsIn", () => {
  it("calls the same tag the same", () => {
    expect(tagsIn("#Olive #olive #ＯＬＩＶＥ #2027 #2027년", 5)).toEqual(["olive", "2027년"]);
  });

  it("counts the first few", () => {
    expect(tagsIn("#a #b #c", 2)).toEqual(["a", "b"]);
    expect(tagsIn(`#${"a".repeat(51)} #b`, 5)).toEqual(["b"]);
  });
});
