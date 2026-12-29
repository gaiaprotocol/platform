import { describe, expect, it } from "vitest";
import { pathOf, type Route, routeAt } from "../../src/lib/route.ts";

describe("the address of a screen", () => {
  it("leads back to the same screen", () => {
    const routes: Route[] = [
      { at: "home" },
      { at: "explore" },
      { at: "alerts" },
      { at: "bookmarks" },
      { at: "settings" },
      { at: "god", god: 0 },
      { at: "god", god: 48, circle: "followers" },
      { at: "name", name: "한글이름" },
      { at: "post", code: "abc123def4" },
      { at: "tag", tag: "야시장_2" },
      { at: "claims" },
      { at: "claims", code: "abc123def4" },
    ];
    for (const route of routes)
      expect(routeAt(new URL(pathOf(route), "https://personas.gaia.cc").pathname)).toEqual(route);
  });

  it("is forgiving where people write it themselves", () => {
    expect(routeAt("/god/48/")).toEqual({ at: "god", god: 48 });
    expect(routeAt("/@tideborn.gaia")).toEqual({ at: "name", name: "tideborn" });
    expect(routeAt("/tag/NightMarket")).toEqual({ at: "tag", tag: "nightmarket" });
  });

  it("leads nowhere when it makes no sense", () => {
    for (const path of ["/god/12345", "/god/x", "/p/short", "/home", "/%E0%A4%A", "/@", "/a/b"])
      expect(routeAt(path)).toEqual({ at: "lost" });
  });
});
