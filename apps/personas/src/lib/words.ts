import type { God, Person, You } from "@gaiaprotocol/personas";

export const nameOf = (person: Pick<Person, "god" | "name">): string =>
  person.name !== null
    ? `${person.name}.gaia`
    : person.god
      ? `God #${person.god.id}`
      : "Someone without a god";
/** Without the ending, where there is little room. */
export const shortNameOf = (person: Pick<Person, "god" | "name">): string =>
  person.name ?? nameOf(person);

/** Why someone who is signed in can read, but not speak. */
export const whyOnlyReading = ({ early }: Pick<You, "early">): string =>
  early
    ? "You can read, but only a few people can speak here so far."
    : "None of your wallets holds a god, so you can read, but not speak.";

/** What there is to say about someone besides what they are called. */
export const aboutOf = ({ god, name }: Pick<Person, "god" | "name">): string =>
  !god ? "" : name === null ? god.type : kindOfGod(god);

export const kindOfGod = (god: God) => `God #${god.id}, ${god.type}`;

/** 2,870 or 12.4K, as it fits under a post. */
export function short(count: number): string {
  if (count < 10_000) return count.toLocaleString("en");
  const [size, letter] = count < 1_000_000 ? [1_000, "K"] : [1_000_000, "M"];
  return `${(Math.floor(count / (size / 10)) / 10).toLocaleString("en")}${letter}`;
}

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number.toLocaleString("en")} ${number === 1 ? one : many}`;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const isThisYear = (at: number, now: number) =>
  new Date(at).getFullYear() === new Date(now).getFullYear();

/** When something was, in as few letters as it takes. */
export function whenOf(at: number, now = Date.now()): string {
  const ago = now - at;
  if (ago < MINUTE) return "now";
  if (ago < HOUR) return `${Math.floor(ago / MINUTE)}m`;
  if (ago < DAY) return `${Math.floor(ago / HOUR)}h`;
  return new Date(at).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    ...(isThisYear(at, now) ? {} : { year: "numeric" }),
  });
}

/** The app speaks English, but its clock is the one that people have on their devices. */
const { hourCycle } = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
const clock = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
  hourCycle: hourCycle ?? "h23",
});
export const timeOf = (at: number) => clock.format(at);

export const dateOf = (at: number) =>
  new Date(at).toLocaleDateString("en", { month: "short", day: "numeric", year: "numeric" });

export const momentOf = (at: number) => `${timeOf(at)} · ${dateOf(at)}`;

export const monthOf = (at: number) =>
  new Date(at).toLocaleDateString("en", { month: "long", year: "numeric" });

/** When something ends that is still going on. */
export function endOf(at: number, now = Date.now()): string {
  const day = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((day(at) - day(now)) / DAY);
  if (days <= 0) return `today at ${timeOf(at)}`;
  if (days === 1) return `tomorrow at ${timeOf(at)}`;
  return new Date(at).toLocaleDateString("en", { month: "long", day: "numeric" });
}

const WIDE =
  /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}\u{20000}-\u{3FFFD}]/u;
/** About how much room a text takes, where a small letter takes one. */
export const roomFor = (text: string) =>
  [...text].reduce((sum, letter) => {
    if (WIDE.test(letter)) return sum + 2;
    return sum + (/[A-Zmw@%&]/.test(letter) ? 1.4 : 1);
  }, 0);

/** Korean breaks its lines between words, which browsers only do when they know that it is Korean. */
export const languageOf = (text: string) => (/[\uAC00-\uD7A3]/.test(text) ? "ko" : undefined);

export const sizeOf = (bytes: number) =>
  bytes < 1_000_000_000
    ? `${Math.round(bytes / 1_000_000)} MB`
    : `${(bytes / 1_000_000_000).toFixed(1)} GB`;
