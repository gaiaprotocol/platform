/** Why something does not work, in words for the person. Never has anything in it that people wrote. */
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
 * Control characters, and the marks that turn text around: with those a text can look like
 * something else, such as a link to another site.
 */
// oxlint-disable-next-line no-control-regex
const UNWANTED = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

/** How many characters a text has. An emoji may count as more than one, but never as half of one. */
export const lengthOf = (text: string) => [...text].length;

/** Anything that one can see: no space, no letter that looks like nothing, no mark for another one. */
const VISIBLE = /[^\s\p{Cc}\p{Cf}\p{M}\p{Z}\u115F\u1160\u2800\u3164\uFFA0]/u;
/** Whether there is nothing to see in a text, though there may be something in it. */
export const isBlank = (text: string) => !VISIBLE.test(text);

/** What someone wrote, as we keep it. It can have several lines, and may turn out empty. */
export const cleanLines = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(UNWANTED, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();

/** The same for what has one line, such as a name. */
export const cleanLine = (text: string) => text.replace(/\s+/g, " ").replace(UNWANTED, "").trim();
