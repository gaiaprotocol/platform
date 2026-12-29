import { describe, expect, it } from "vitest";
import { aboutOf, endOf, languageOf, nameOf, short, whenOf } from "../../src/lib/words.ts";

const NOW = new Date(2027, 0, 5, 12).getTime();
const HOUR = 3_600_000;
const god = { id: 48, type: "Water", gender: "Woman", parts: {}, image: "" } as const;

describe("what people read", () => {
  it("says who someone is", () => {
    expect(nameOf({ god, name: "tideborn" })).toBe("tideborn.gaia");
    expect(nameOf({ god, name: null })).toBe("God #48");
    expect(nameOf({ god: null, name: null })).toBe("Someone without a god");
    expect(aboutOf({ god, name: "tideborn" })).toBe("God #48, Water");
    // Their number is their name already.
    expect(aboutOf({ god, name: null })).toBe("Water");
  });

  it("says when something was", () => {
    expect(whenOf(NOW - 20_000, NOW)).toBe("now");
    expect(whenOf(NOW + 5_000, NOW)).toBe("now");
    expect(whenOf(NOW - 5 * 60_000, NOW)).toBe("5m");
    expect(whenOf(NOW - 3 * HOUR, NOW)).toBe("3h");
    expect(whenOf(NOW - 3 * 24 * HOUR, NOW)).toBe("Jan 2");
    expect(whenOf(NOW - 10 * 24 * HOUR, NOW)).toBe("Dec 26, 2026");
  });

  it("says when something ends", () => {
    expect(endOf(NOW + HOUR, NOW)).toMatch(/^today at /);
    expect(endOf(NOW + 20 * HOUR, NOW)).toMatch(/^tomorrow at /);
    expect(endOf(NOW + 23 * 24 * HOUR, NOW)).toBe("January 28");
  });

  it("makes large numbers short, and never larger than they are", () => {
    expect([0, 999, 2_870, 9_999].map(short)).toEqual(["0", "999", "2,870", "9,999"]);
    expect([10_000, 12_390, 999_999].map(short)).toEqual(["10K", "12.3K", "999.9K"]);
    expect(short(1_250_000)).toBe("1.2M");
  });

  it("knows Korean, which breaks its lines between words", () => {
    expect(languageOf("대리석도 겨울엔 춥다")).toBe("ko");
    expect(languageOf("Hello")).toBeUndefined();
  });
});
