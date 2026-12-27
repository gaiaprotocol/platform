import { LIMITS } from "@gaiaprotocol/valhalla";

/** Why a command does not work, in words for the person. Never has anything in it that people wrote. */
export class Refused extends Error {
  constructor(
    message: string,
    /** It only came too soon, by so many milliseconds. */
    readonly wait?: number,
  ) {
    super(message);
  }
}

/*
 * Control characters, and the marks that turn text around: with those a message can look like
 * something else, such as a link to another site.
 */
// oxlint-disable-next-line no-control-regex
const UNWANTED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

const lengthOf = (text: string) => [...text].length;

/** The text of a message as we keep it, or undefined when nothing is left. */
export function cleanText(text: string): string | undefined {
  const clean = text
    .replace(/\r\n?/g, "\n")
    .replace(UNWANTED, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  if (lengthOf(clean) > LIMITS.text)
    throw new Refused(`A message has at most ${LIMITS.text.toLocaleString("en")} characters.`);
  return clean || undefined;
}

export function cleanTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").replace(UNWANTED, "").trim();
  if (!clean) throw new Refused("Give the group a name.");
  if (lengthOf(clean) > LIMITS.title)
    throw new Refused(`The name of a group has at most ${LIMITS.title} characters.`);
  return clean;
}

const LINE = 32;

/** About how many lines a text takes on a phone, for the bars that stand in for it. */
export const linesOf = (text: string | undefined) =>
  text === undefined
    ? 1
    : Math.min(
        6,
        text
          .split("\n")
          .reduce((lines, line) => lines + Math.max(1, Math.ceil(lengthOf(line) / LINE)), 0),
      );
