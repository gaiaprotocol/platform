import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { play } from "./random-names.ts";

beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

describe("whatever people do, a name ends up with one of them, here and on ENS", () => {
  it.each([1, 2, 3])("one after another (%i)", async (seed) => {
    const { broken, log } = await play(seed, 60, 1);
    expect(broken, log.join("\n")).toEqual([]);
  });

  it.each([4, 5, 6])("all at once (%i)", async (seed) => {
    const { broken, log } = await play(seed, 60, 3);
    expect(broken, log.join("\n")).toEqual([]);
  });
});
