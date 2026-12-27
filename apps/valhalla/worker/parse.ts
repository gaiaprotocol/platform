import {
  type Command,
  type Draft,
  LIMITS,
  NOTIFY,
  type PushDevice,
  REACTIONS,
} from "@gaiaprotocol/valhalla";

/** Four bytes for every character of the longest message, and room for the rest. */
const LONGEST_FRAME = LIMITS.text * 4 + 4_000;

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;
const isCounts = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= LIMITS.group && value.every(isCount);
const isText = (value: unknown, longest: number): value is string =>
  typeof value === "string" && value.length <= longest;
const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[\w-]{16,64}$/.test(value);
const isOneOf = <T extends string>(value: unknown, options: readonly T[]): value is T =>
  options.includes(value as T);
/** The app looks the god up, and shows nothing for one that does not exist. */
const isGod = (value: unknown): value is number =>
  value === 0 || (isCount(value) && value < 10_000);
/** Left out, or what it should be. */
const maybe = <T>(value: unknown, is: (value: unknown) => value is T): value is T | undefined =>
  value === undefined || is(value);

function draftOf(value: unknown): Draft | undefined {
  if (!isRecord(value)) return;
  const { id, text, photo, god, reply } = value;
  if (!isId(id) || !maybe(photo, isId) || !maybe(reply, isCount)) return;
  if (!(text === undefined || isText(text, LONGEST_FRAME))) return;
  if (!maybe(god, isGod)) return;
  return {
    id,
    ...(text === undefined ? {} : { text }),
    ...(photo === undefined ? {} : { photo }),
    ...(god === undefined ? {} : { god }),
    ...(reply === undefined ? {} : { reply }),
  };
}

function deviceOf(value: unknown): PushDevice | undefined {
  if (!isRecord(value)) return;
  const { endpoint, p256dh, auth } = value;
  if (isText(endpoint, 2_000) && isText(p256dh, 200) && isText(auth, 100))
    return { endpoint, p256dh, auth };
}

/** The command in a frame, or undefined when it makes no sense. */
export function parseCommand(frame: string | ArrayBuffer): Command | undefined {
  if (typeof frame !== "string" || frame.length > LONGEST_FRAME) return;
  let said: unknown;
  try {
    said = JSON.parse(frame);
  } catch {
    // The error quotes what the person wrote, so it stays here.
    return;
  }
  if (!isRecord(said)) return;
  const { t, n, room, seq, who } = said;

  switch (t) {
    case "read":
      return isCount(room) && isCount(seq) ? { t, room, seq } : undefined;
    case "typing":
      return isCount(room) ? { t, room } : undefined;
    case "away":
      return typeof said.on === "boolean" ? { t, on: said.on } : undefined;
  }

  if (!isCount(n)) return;
  switch (t) {
    case "send": {
      const draft = draftOf(said.draft);
      if (!draft) return;
      if (isCount(room)) return { t, n, room, draft };
      return isCount(said.to) ? { t, n, to: said.to, draft } : undefined;
    }
    case "history": {
      const { before } = said;
      if (!isCount(room) || !maybe(before, isCount)) return;
      return { t, n, room, ...(before === undefined ? {} : { before }) };
    }
    case "react": {
      const { emoji } = said;
      if (!isCount(room) || !isCount(seq)) return;
      return emoji === null || isOneOf(emoji, REACTIONS) ? { t, n, room, seq, emoji } : undefined;
    }
    case "unsend":
    case "report":
      return isCount(room) && isCount(seq) ? { t, n, room, seq } : undefined;
    case "accept":
    case "leave":
      return isCount(room) ? { t, n, room } : undefined;
    case "group":
      return isId(said.id) && isText(said.title, 1_000) && isCounts(said.people)
        ? { t, n, id: said.id, title: said.title, people: said.people }
        : undefined;
    case "add":
      return isCount(room) && isCounts(said.people)
        ? { t, n, room, people: said.people }
        : undefined;
    case "remove":
      return isCount(room) && isCount(who) ? { t, n, room, who } : undefined;
    case "rename":
      return isCount(room) && isText(said.title, 1_000)
        ? { t, n, room, title: said.title }
        : undefined;
    case "notify":
      return isCount(room) && isOneOf(said.to, NOTIFY) ? { t, n, room, to: said.to } : undefined;
    case "block":
    case "shut-out":
      return isCount(who) && typeof said.on === "boolean" ? { t, n, who, on: said.on } : undefined;
    case "push": {
      const device = deviceOf(said.device);
      return device ? { t, n, device } : undefined;
    }
    case "unpush":
      return isText(said.endpoint, 2_000) ? { t, n, endpoint: said.endpoint } : undefined;
    default:
      return;
  }
}

/** The number of a frame that made no sense, so that the app still gets an answer. */
export function numberOf(frame: string | ArrayBuffer): number | undefined {
  // One that is far too long is not worth reading, not even for that.
  if (typeof frame !== "string" || frame.length > LONGEST_FRAME) return;
  try {
    const said: unknown = JSON.parse(frame);
    return isRecord(said) && isCount(said.n) ? said.n : undefined;
  } catch {
    return;
  }
}
