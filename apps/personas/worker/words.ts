import { LIMITS } from "@gaiaprotocol/personas";
import { cleanLine, cleanLines, isBlank, lengthOf } from "@gaiaprotocol/social/words";

/** Something does not work, and the person can hear why. Never has anything in it that people wrote. */
export class Problem extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503 | 507 = 400,
    /** It only came too soon, by so many milliseconds. */
    readonly wait?: number,
  ) {
    super(message);
  }
}

/** The text of a post as we keep it. */
export function cleanPost(text: string, proclaimed: boolean): string {
  const clean = proclaimed ? cleanLine(text) : cleanLines(text);
  if (isBlank(clean)) return "";
  const most = proclaimed ? LIMITS.proclaim : LIMITS.text;
  if (lengthOf(clean) > most)
    throw new Problem(
      proclaimed
        ? `A god proclaims at most ${most} characters.`
        : `A post has at most ${most} characters.`,
    );
  return clean;
}

export function cleanAbout(text: string): string {
  const clean = cleanLine(text);
  if (isBlank(clean)) return "";
  if (lengthOf(clean) > LIMITS.about)
    throw new Problem(`There is room for ${LIMITS.about} characters about you.`);
  return clean;
}
