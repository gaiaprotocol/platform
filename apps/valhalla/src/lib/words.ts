import type { Message, Person, Room } from "@gaiaprotocol/valhalla";

/** How people are called. */
export const nameOf = (person: Person | undefined): string =>
  !person || person.erased
    ? "Someone who left"
    : person.name === null
      ? `God #${person.god}`
      : `${person.name}.gaia`;

/** Without the ending, where there is little room. */
export const shortNameOf = (person: Person | undefined): string =>
  person?.name && !person.erased ? person.name : nameOf(person);

/** What there is to say about someone besides what they are called. */
export const aboutOf = ({ god, element, name }: Person): string =>
  name === null ? element : `God #${god}, ${element}`;

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number.toLocaleString("en")} ${number === 1 ? one : many}`;

/** The app speaks English, but its clock is the one that people have on their phones. */
const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
const clock = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
  hourCycle: hourCycle ?? "h23",
});
export const timeOf = (at: number) => clock.format(at);

const startOfDay = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const isSameDay = (a: number, b: number) => startOfDay(a) === startOfDay(b);

/** Rounded, because days in spring and autumn can have 23 or 25 hours. */
const daysAgo = (at: number, now: number) =>
  Math.round((startOfDay(now) - startOfDay(at)) / 86_400_000);

export function dayOf(at: number, now = Date.now()): string {
  const days = daysAgo(at, now);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const date = new Date(at);
  if (days < 7) return date.toLocaleDateString("en", { weekday: "long" });
  const year =
    date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" as const };
  return date.toLocaleDateString("en", { month: "long", day: "numeric", ...year });
}

/** When something was said, for lists. */
export function whenOf(at: number, now = Date.now()): string {
  const days = daysAgo(at, now);
  if (days <= 0) return timeOf(at);
  if (days < 7) return dayOf(at, now);
  return new Date(at).toLocaleDateString("en", { month: "short", day: "numeric" });
}

/** When something ends that is still going on. */
export function endOf(at: number, now = Date.now()): string {
  const days = -daysAgo(at, now);
  const day =
    days <= 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : new Date(at).toLocaleDateString(
            "en",
            days < 7 ? { weekday: "long" } : { month: "long", day: "numeric" },
          );
  return `${day} at ${timeOf(at)}`;
}

/** Where a link leads, or undefined when it leads nowhere. */
export function addressIn(link: string): URL | undefined {
  try {
    return new URL(link);
  } catch {
    return undefined;
  }
}

export type Part = { text: string } | { link: string };

/** Splits off the links in a text. Only those that say where they lead count as links. */
export function partsOf(text: string): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const { 0: found, index } of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const link = withoutEnd(found);
    if (!addressIn(link)) continue;
    if (index > from) parts.push({ text: text.slice(from, index) });
    parts.push({ link });
    from = index + link.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** What ends a sentence is not part of the link in it, nor is a bracket that opened before it. */
function withoutEnd(link: string): string {
  const end = link.at(-1) ?? "";
  const opened = end === ")" && link.split("(").length >= link.split(")").length;
  return /[.,;:!?'")\]}*_]/.test(end) && !opened ? withoutEnd(link.slice(0, -1)) : link;
}

const EMOJI =
  /^(?:(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*)\s*){1,3}$/u;

/** A few emoji and nothing else. They show larger. */
export const isOnlyEmoji = (text: string) => text.length < 60 && EMOJI.test(text);

export const titleOf = (room: Room, other: Person | undefined): string =>
  room.kind === "hall"
    ? "Great Hall"
    : room.kind === "direct"
      ? nameOf(other)
      : (room.title ?? `Group of ${room.people.length}`);

/** Something that happened in a group. */
export function eventOf({ event, from }: Message, nameIn: (id: number) => string): string {
  const who = nameIn(from);
  switch (event?.kind) {
    case "created":
      return `${who} made the group`;
    case "renamed":
      return `${who} gave the group a new name`;
    case "left":
      return `${who} left`;
    case "added":
      return `${who} added ${nameIn(event.who)}`;
    case "removed":
      return `${who} took out ${nameIn(event.who)}`;
    default:
      return "Something happened that this version of the app does not know";
  }
}

/** A message in one line. */
export function lineOf(message: Pick<Message, "text" | "photo" | "god" | "gone">): string {
  switch (message.gone) {
    case "unsent":
      return "Message taken back";
    case "hidden":
      return "Message hidden after reports";
    case "blocked":
      return "Message from someone you blocked";
  }
  if (message.text !== undefined) return message.text.replace(/\s+/g, " ");
  if (message.photo) return "Photo";
  return message.god === undefined ? "Message" : `God #${message.god}`;
}
