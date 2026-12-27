import type { Message, Person, Room } from "@gaiaprotocol/valhalla";
import { describe, expect, it } from "vitest";
import {
  addressIn,
  dayOf,
  endOf,
  eventOf,
  isOnlyEmoji,
  lineOf,
  nameOf,
  partsOf,
  shortNameOf,
  titleOf,
  whenOf,
} from "../../src/lib/words.ts";

const person: Person = {
  id: 1,
  god: 110,
  image: "",
  element: "Stone",
  name: "aurumvale",
  gods: [],
  held: 1,
  official: false,
  inside: true,
};

describe("what people are called", () => {
  it("is their .gaia name, or else their god", () => {
    expect(nameOf(person)).toBe("aurumvale.gaia");
    expect(shortNameOf(person)).toBe("aurumvale");
    expect(nameOf({ ...person, name: null })).toBe("God #110");
    expect(shortNameOf({ ...person, name: null })).toBe("God #110");
  });

  it("is forgotten once they have left", () => {
    for (const gone of [undefined, { ...person, erased: true }] as const) {
      expect(nameOf(gone)).toBe("Someone who left");
      expect(shortNameOf(gone)).toBe("Someone who left");
    }
  });
});

describe("days", () => {
  const now = new Date(2026, 11, 27, 9, 30).getTime();

  it("are called what people call them", () => {
    expect(dayOf(new Date(2026, 11, 27, 0, 0).getTime(), now)).toBe("Today");
    expect(dayOf(new Date(2026, 11, 26, 23, 59).getTime(), now)).toBe("Yesterday");
    expect(dayOf(new Date(2026, 11, 22, 12).getTime(), now)).toBe("Tuesday");
    expect(dayOf(new Date(2026, 11, 20, 12).getTime(), now)).toBe("December 20");
    expect(dayOf(new Date(2025, 11, 20, 12).getTime(), now)).toBe("December 20, 2025");
  });

  it("do not begin in the future when a clock is a little fast", () => {
    expect(dayOf(now + 60_000, now)).toBe("Today");
    expect(dayOf(new Date(2026, 11, 28, 0, 1).getTime(), now)).toBe("Today");
  });

  it("are said in another way when something ends then", () => {
    expect(endOf(new Date(2026, 11, 27, 18, 5).getTime(), now)).toMatch(/^today at 0?6:05/);
    expect(endOf(new Date(2026, 11, 28, 8).getTime(), now)).toMatch(/^tomorrow at 0?8:00/);
    expect(endOf(new Date(2026, 11, 30, 8).getTime(), now)).toMatch(/^Wednesday at 0?8:00/);
    expect(endOf(new Date(2027, 0, 3, 8).getTime(), now)).toMatch(/^January 3 at 0?8:00/);
  });

  it("are shorter in lists", () => {
    expect(whenOf(new Date(2026, 11, 27, 9, 5).getTime(), now)).toMatch(/^0?9:05/);
    expect(whenOf(new Date(2026, 11, 26, 9).getTime(), now)).toBe("Yesterday");
    expect(whenOf(new Date(2026, 10, 2, 9).getTime(), now)).toBe("Nov 2");
  });
});

describe("links", () => {
  const linksIn = (text: string) =>
    partsOf(text).flatMap((part) => ("link" in part ? part.link : []));

  it("are found in what people write, and nothing gets lost", () => {
    const text = "Look at https://gods.gaia.cc/god/110, and (https://names.gaia.cc)!";
    expect(linksIn(text)).toEqual(["https://gods.gaia.cc/god/110", "https://names.gaia.cc"]);
    expect(
      partsOf(text)
        .map((part) => ("link" in part ? part.link : part.text))
        .join(""),
    ).toBe(text);
  });

  it("can have brackets in them", () => {
    expect(linksIn("https://example.com/Odin_(god)")).toEqual(["https://example.com/Odin_(god)"]);
    expect(linksIn("(see https://example.com/Odin_(god))")).toEqual([
      "https://example.com/Odin_(god)",
    ]);
  });

  it("lead nowhere when they are none", () => {
    expect(addressIn("https://gaia.cc/a")?.hostname).toBe("gaia.cc");
    expect(addressIn("https://")).toBeUndefined();
  });

  it("have to say where they lead", () => {
    for (const text of ["gods.gaia.cc", "javascript:alert(1)", "https://", "data:text/html,hi"])
      expect(linksIn(text)).toEqual([]);
  });

  it("are found quickly, whatever someone writes", () => {
    const text = `https://example.com/${")".repeat(1_900)}`;
    const start = performance.now();
    partsOf(text);
    isOnlyEmoji("👍".repeat(1_000));
    expect(performance.now() - start).toBeLessThan(500);
  });
});

it("shows only a few emoji larger", () => {
  for (const text of ["😍", "😍🔥", "👍🏽", "🇰🇷", "👨‍👩‍👧‍👦", "❤️ 🔥 😂"])
    expect(isOnlyEmoji(text), text).toBe(true);
  for (const text of ["", "ok", "3", "#", "😍!", "😍😍😍😍", "©x"])
    expect(isOnlyEmoji(text), text).toBe(false);
});

describe("a message in one line", () => {
  it("says what is in it", () => {
    expect(lineOf({ text: "Two\nlines" })).toBe("Two lines");
    expect(lineOf({ text: "Rome", photo: { id: "x", width: 1, height: 1 } })).toBe("Rome");
    expect(lineOf({ photo: { id: "x", width: 1, height: 1 } })).toBe("Photo");
    expect(lineOf({ god: 0 })).toBe("God #0");
  });

  it("says nothing of what is gone", () => {
    for (const gone of ["unsent", "hidden", "blocked"] as const)
      expect(lineOf({ text: "Secret", gone })).not.toContain("Secret");
  });
});

describe("rooms", () => {
  const room = { id: 2, kind: "group", title: "Fire Circle", people: [1, 2] } as unknown as Room;

  it("have a title", () => {
    expect(titleOf(room, undefined)).toBe("Fire Circle");
    expect(titleOf({ ...room, kind: "hall" }, undefined)).toBe("Great Hall");
    expect(titleOf({ ...room, kind: "direct" }, person)).toBe("aurumvale.gaia");
    // Accounts of Gaia do not get the names of groups.
    expect(titleOf({ ...room, title: null }, undefined)).toBe("Group of 2");
  });

  it("tell what happened in them", () => {
    const say = (event: Message["event"]) =>
      eventOf({ room: 2, seq: 1, from: 1, at: 0, ...(event ? { event } : {}) }, (id) => `#${id}`);
    expect(say({ kind: "created" })).toBe("#1 made the group");
    expect(say({ kind: "added", who: 5 })).toBe("#1 added #5");
    expect(say({ kind: "from the future" } as never)).toContain("does not know");
  });
});
