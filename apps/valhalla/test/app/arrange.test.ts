import type { Message } from "@gaiaprotocol/valhalla";
import { describe, expect, it } from "vitest";
import { arrange, keyOf, type Shown, withWaiting } from "../../src/lib/arrange.ts";

const NOON = new Date(2026, 11, 27, 12).getTime();
const MINUTE = 60_000;
const ME = 1;

let seq = 0;
const say = (from: number, minutes: number, more: Partial<Message> = {}): Shown => ({
  room: 1,
  seq: ++seq,
  from,
  at: NOON + minutes * MINUTE,
  text: "Hello",
  ...more,
});
const lay = (
  messages: Shown[],
  { readUpTo = Infinity, since = Infinity, blocked = [] as number[] } = {},
) =>
  arrange(messages, {
    me: ME,
    blocked: new Set(blocked),
    look: { since, readUpTo },
  }).map((item) =>
    item.kind === "turn"
      ? `${item.from}×${item.messages.length}`
      : item.kind === "note"
        ? `note×${item.count}`
        : item.kind,
  );

describe("a conversation", () => {
  it("keeps together what someone says without a pause", () => {
    const messages = [say(2, 0), say(2, 1), say(3, 2), say(2, 3), say(2, 20)];
    expect(lay(messages)).toEqual(["day", "2×2", "3×1", "2×1", "2×1"]);
  });

  it("is divided into days", () => {
    expect(lay([say(2, -13 * 60), say(2, 0)])).toEqual(["day", "2×1", "day", "2×1"]);
  });

  it("marks where the new messages begin, once", () => {
    const messages = [say(2, 0), say(2, 1), say(2, 2), say(3, 3)];
    const read = messages[1]?.seq ?? 0;
    expect(lay(messages, { readUpTo: read })).toEqual(["day", "2×2", "new", "2×1", "3×1"]);
    expect(lay(messages, { readUpTo: messages[3]?.seq ?? 0 })).not.toContain("new");
    // There is nothing before them that they could be divided from.
    expect(lay(messages, { readUpTo: 0 })).not.toContain("new");
  });

  it("does not mark what comes while someone looks", () => {
    const messages = [say(2, 0), say(2, 1), say(3, 2)];
    const readUpTo = messages[0]?.seq ?? 0;
    const cameAt = NOON + 0.5 * MINUTE;
    expect(lay(messages, { readUpTo, since: cameAt })).not.toContain("new");
    // One was there before, so the mark stands before both.
    const later = NOON + 1.5 * MINUTE;
    expect(lay(messages, { readUpTo, since: later })).toEqual(["day", "2×1", "new", "2×1", "3×1"]);
  });

  it("does not call one's own messages new", () => {
    const messages = [say(2, 0), say(ME, 1), say(2, 2)];
    expect(lay(messages, { readUpTo: messages[0]?.seq ?? 0 })).toEqual([
      "day",
      "2×1",
      "1×1",
      "new",
      "2×1",
    ]);
  });

  it("counts what was taken back, instead of saying it each time", () => {
    const gone = { gone: "unsent" } as const;
    const messages = [say(2, 0, gone), say(2, 1, gone), say(3, 2, gone), say(3, 3)];
    expect(lay(messages)).toEqual(["day", "note×2", "note×1", "3×1"]);
  });

  it("leaves out those who are blocked", () => {
    const messages = [say(2, 0), say(3, 1), say(2, 2), say(4, 3, { gone: "blocked" })];
    expect(lay(messages, { blocked: [3] })).toEqual(["day", "2×2"]);
    // What they did in a group still shows, or nobody would understand it.
    const event = say(3, 4, { event: { kind: "left" } });
    expect(lay([event], { blocked: [3] })).toEqual(["day", "note×1"]);
  });
});

describe("what waits to be sent", () => {
  it("comes last, and keeps its key when it arrives", () => {
    const outgoing = { id: "a", to: { room: 1 }, at: NOON, text: "Mine" };
    const shown = withWaiting([say(2, 0)], [outgoing], ME);
    expect(shown.at(-1)).toMatchObject({ from: ME, text: "Mine", outgoing });
    const [last] = shown.slice(-1);
    expect(last && keyOf(last)).toBe(keyOf(say(ME, 1, { id: "a" })));
  });
});
