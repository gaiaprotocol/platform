import type { Message } from "@gaiaprotocol/valhalla";
import type { Outgoing } from "./outgoing.ts";
import { isSameDay } from "./words.ts";

/** A message, or something that is still on its way to be one. */
export type Shown = Message & { outgoing?: Outgoing };

/** What people say within this time of each other belongs together. */
const PAUSE = 5 * 60 * 1_000;

export type Item =
  | { kind: "day"; key: string; at: number }
  /** What follows came before someone looked, and they have not read it. */
  | { kind: "new"; key: string }
  /** Something that happened, or messages that are gone, in place of words. */
  | { kind: "note"; key: string; message: Shown; count: number }
  /** What one person said without a pause. */
  | { kind: "turn"; key: string; from: number; messages: Shown[] };

/** A sender's own name for a message stays the same when it arrives, and so does what shows it. */
export const keyOf = (message: Shown) => message.id ?? String(message.seq);

/** Puts what waits to be sent after what was sent. */
export const withWaiting = (
  messages: readonly Message[],
  waiting: readonly Outgoing[],
  me: number,
): readonly Shown[] =>
  waiting.length
    ? [
        ...messages,
        ...waiting.map((outgoing, i): Shown => {
          const { id, at, text, god, reply } = outgoing;
          return {
            room: messages.at(-1)?.room ?? 0,
            seq: (messages.at(-1)?.seq ?? 0) + 1 + i,
            from: me,
            at,
            id,
            outgoing,
            ...(text === undefined ? {} : { text }),
            ...(god === undefined ? {} : { god }),
            ...(reply === undefined ? {} : { reply }),
          };
        }),
      ]
    : messages;

/** Since when someone looks at a conversation, and how much of it they had read by then. */
export interface Look {
  since: number;
  readUpTo: number;
}

/** Lays out a conversation: days, who speaks, and what is new. */
export function arrange(
  messages: readonly Shown[],
  { me, blocked, look }: { me: number; blocked: ReadonlySet<number>; look: Look },
): Item[] {
  const items: Item[] = [];
  let before: Shown | undefined;
  let marked = false;

  for (const message of messages) {
    if (message.gone === "blocked" || (blocked.has(message.from) && !message.event)) continue;
    const key = keyOf(message);
    if (!before || !isSameDay(before.at, message.at))
      items.push({ kind: "day", key: `day ${key}`, at: message.at });
    if (!marked && message.seq > look.readUpTo && message.from !== me) {
      marked = true;
      // What comes while someone looks needs no mark. Neither does what has nothing before it.
      if (before && message.at < look.since) items.push({ kind: "new", key: "new" });
    }
    const last = items.at(-1);
    if (message.event || message.gone) {
      const more =
        last?.kind === "note" &&
        !message.event &&
        last.message.gone === message.gone &&
        last.message.from === message.from;
      if (more) items[items.length - 1] = { ...last, message, count: last.count + 1 };
      else items.push({ kind: "note", key, message, count: 1 });
    } else if (
      last?.kind === "turn" &&
      last.from === message.from &&
      message.at - (before?.at ?? 0) < PAUSE
    )
      last.messages.push(message);
    else items.push({ kind: "turn", key, from: message.from, messages: [message] });
    before = message;
  }
  return items;
}
